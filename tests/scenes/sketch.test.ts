/**
 * The drawing code of the "sketch" design (src/video/design/sketch). A design draws what the layout hands it,
 * where it hands it: these tests render its pieces as they are drawn and hold every stroke, every patch and every
 * letter to the box the layout measured for that piece, which is the box the layout checks test.
 */
import fs from 'node:fs';
import zlib from 'node:zlib';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {afterAll, beforeAll, beforeEach, describe, expect, it, vi} from 'vitest';
import {DEFAULT_BRAND} from '../../src/core/brand';
import {DRAWABLE_CHARS} from '../../src/core/glyphs.gen';
import {resolveStoryboard} from '../../src/core/resolve';
import type {NodeKind} from '../../src/core/storyboard';
import {estimateTiming} from '../../src/core/timing';
import {validateStoryboard} from '../../src/core/validate';
import {design} from '../../src/video/design';
import {sketchHeaderLayout} from '../../src/video/design/sketch/Header';
import {HAND_LEAST, handSetting} from '../../src/video/design/sketch/faces';
import {SketchGroupFrame, groupTab, sketchGroupTitle} from '../../src/video/design/sketch/GroupFrame';
import {BOIL_FRAMES, EASE, EASE_BEND, ROOM_SLACK, WAVER_REACH, boilOf, easedPush, handDash, handLoop, type Stroke} from '../../src/video/design/sketch/hand';
import {ICON_PASSES} from '../../src/video/design/sketch/Icon';
import {CLEAR, FIRST_PASS, FLICK_BEND, FLICK_GAP, HIT_RING, OUTLINE_BAND, SECOND_LIT, SECOND_PASS, SketchShell, UNDERLINE, flickStrokes, keepOut, shellStrokes, underlineAt, underlineBox, washPatch} from '../../src/video/design/sketch/Shell';
import {LIT_HEAD, barbs, headLength, headSideReach} from '../../src/video/design/sketch/Wire';
import {labelLoop} from '../../src/video/design/sketch/Writing';
import type {CardShellProps} from '../../src/video/design/types';
import {BADGE, CARD, ROW_SIZE, badgeBox, cardIconSize, fitCardText, markSize} from '../../src/video/kit/card';
import {arrowHeadCorners, route, type Box, type Point} from '../../src/video/kit/geometry';
import {FACE_INK, INK_ROUNDING, NodeCard, labelSetting, lineInk, nodeCardText} from '../../src/video/kit/NodeCard';
import {ICON_LINES, KindIcon} from '../../src/video/kit/icons';
import {seedOf, unit} from '../../src/video/kit/seed';
import {CALLOUT_CHROME, calloutFontSize, calloutMaxWidth, textWidth, type FontName} from '../../src/video/kit/text';
import {ARROW_HEAD, GROUP_TITLE_SPACING, dataRowBox, edgeLabelBox, groupTitleBox, layoutDiagram, messageLabelBox, nodeTexts, noteBox} from '../../src/video/scenes/diagram/layout';
import {LaneLabel, laneText} from '../../src/video/scenes/log/LaneLabel';
import {layoutLog} from '../../src/video/scenes/log/layout';
import {layoutRing} from '../../src/video/scenes/ring/layout';
import {layoutSequence} from '../../src/video/scenes/sequence/layout';
import {STAGE, TYPE, applyTemplate, theme} from '../../src/video/theme';

// The pieces read the frame to boil their strokes; outside a video it is whatever the test says it is.
const clock = vi.hoisted(() => ({frame: 0}));
vi.mock('remotion', async (importOriginal) => ({...(await importOriginal<typeof import('remotion')>()), useCurrentFrame: () => clock.frame}));

beforeAll(() => applyTemplate('sketch'));
afterAll(() => applyTemplate(DEFAULT_BRAND.template));
beforeEach(() => {
  clock.frame = 0;
});

/** One frame of each of the drawings every stroke takes turns at. */
const BOILS = [0, BOIL_FRAMES, 2 * BOIL_FRAMES];

const render = (element: React.ReactElement): string => renderToStaticMarkup(element);

// ---------------------------------------------------------------------------
// Reading what is drawn: path data, attributes and styles out of the markup.
// ---------------------------------------------------------------------------

/** Points along SVG path data made of absolute M, L, Q and C commands, as the hand writes them. */
function samplePath(d: string, steps = 10): Point[] {
  const tokens = d.match(/[MLQCZ]|-?\d*\.?\d+(?:e-?\d+)?/gi) ?? [];
  const points: Point[] = [];
  let i = 0;
  let cur: Point = {x: 0, y: 0};
  let start: Point = cur;
  let cmd = '';
  const num = (): number => Number(tokens[i++]);
  while (i < tokens.length) {
    if (/^[MLQCZ]$/i.test(tokens[i]!)) cmd = tokens[i++]!.toUpperCase();
    if (cmd === 'M') {
      cur = {x: num(), y: num()};
      start = cur;
      points.push(cur);
      cmd = 'L';
    } else if (cmd === 'L') {
      const p = {x: num(), y: num()};
      for (let k = 1; k <= steps; k++) points.push({x: cur.x + ((p.x - cur.x) * k) / steps, y: cur.y + ((p.y - cur.y) * k) / steps});
      cur = p;
    } else if (cmd === 'Q') {
      const c = {x: num(), y: num()};
      const p = {x: num(), y: num()};
      for (let k = 1; k <= steps; k++) {
        const t = k / steps;
        const u = 1 - t;
        points.push({x: u * u * cur.x + 2 * u * t * c.x + t * t * p.x, y: u * u * cur.y + 2 * u * t * c.y + t * t * p.y});
      }
      cur = p;
    } else if (cmd === 'C') {
      const a = {x: num(), y: num()};
      const b = {x: num(), y: num()};
      const p = {x: num(), y: num()};
      for (let k = 1; k <= steps; k++) {
        const t = k / steps;
        const u = 1 - t;
        points.push({x: u * u * u * cur.x + 3 * u * u * t * a.x + 3 * u * t * t * b.x + t * t * t * p.x, y: u * u * u * cur.y + 3 * u * u * t * a.y + 3 * u * t * t * b.y + t * t * t * p.y});
      }
      cur = p;
    } else if (cmd === 'Z') {
      points.push(start);
      cur = start;
      cmd = '';
    } else i++;
  }
  return points;
}

type Drawn = {d: string; width: number};

/** Every path in some markup, with the width of its stroke (0 for a filled shape). */
const pathsIn = (html: string): Drawn[] =>
  Array.from(html.matchAll(/<path ([^>]*?)\/?>/g), (match) => {
    const attrs = match[1]!;
    const d = /\bd="([^"]*)"/.exec(attrs)![1]!;
    const stroke = /\bstroke="([^"]*)"/.exec(attrs)?.[1];
    const width = stroke && stroke !== 'none' ? Number(/stroke-width="([\d.]+)"/.exec(attrs)?.[1] ?? 1) : 0;
    return {d, width};
  });

/** How far the ink of these paths reaches past the box 0..w x 0..h, round caps included; at most 0 when all of it is inside. */
const reachPast = (paths: readonly Drawn[], w: number, h: number): number =>
  Math.max(...paths.flatMap(({d, width}) => samplePath(d).map((p) => Math.max(-p.x, p.x - w, -p.y, p.y - h) + width / 2)));

type Written = {text: string; family: string; size: number; x: number; y: number};

/** Every line of SVG text in some markup. */
const textsIn = (html: string): Written[] =>
  Array.from(html.matchAll(/<text ([^>]*)>([^<]*)<\/text>/g), (match) => {
    const attrs = match[1]!;
    const attr = (name: string): string => new RegExp(`\\b${name}="([^"]*)"`).exec(attrs)![1]!;
    return {text: match[2]!.replace(/&amp;/g, '&').replace(/&#x27;/g, "'").replace(/&quot;/g, '"'), family: attr('font-family').replace(/&quot;/g, '"'), size: Number(attr('font-size')), x: Number(attr('x')), y: Number(attr('y'))};
  });

/** The metrics a face is measured with. */
const metricsOf = (family: string): FontName => (family === theme.display?.family ? theme.display.metrics : family === theme.fontMono ? 'mono' : 'latin');

/** Size and place of handwriting in the display face: its capitals reach 0.70 em above the baseline, its descenders 0.32 em below. */
const CAP = 0.7;
const DESCENDER = 0.32;

/**
 * A line of text centred in a box w x h: whether all of its ink is inside the box, across and up and down, and no
 * wider than `room`.
 */
function expectInside(line: Written, w: number, h: number, room: number, what: string): void {
  const width = textWidth(line.text, line.size, metricsOf(line.family));
  expect(width, `${what}: width`).toBeLessThanOrEqual(room + 0.01);
  expect(line.x - width / 2, `${what}: left`).toBeGreaterThanOrEqual(-0.01);
  expect(line.x + width / 2, `${what}: right`).toBeLessThanOrEqual(w + 0.01);
  expect(line.y - CAP * line.size, `${what}: top`).toBeGreaterThanOrEqual(0);
  expect(line.y + DESCENDER * line.size, `${what}: bottom`).toBeLessThanOrEqual(h);
}

// ---------------------------------------------------------------------------

/** Texts of the kinds the pieces are given: short and long, lower case, capitals, digits, punctuation. */
const TEXTS = ['tools/list', 'req 1', 'MCP', 'AWS', 'prompts', 'refund #42', 'get_weather(Paris)', 'cancel_order', 'v2', '200 OK', 'WWWWWW', 'run 4 pass', 'health?', 'i'];
const COLORS = ['cyan', 'violet', 'amber', 'green', 'red', 'pink', 'blue', 'slate'] as const;

describe('the sketch box', () => {
  /** Points along SVG path data made of absolute M, L, Q and C commands, no more than `spacing` px apart. */
  function sampleFine(d: string, spacing = 0.4): Point[] {
    const tokens = d.match(/[MLQCZ]|-?\d*\.?\d+(?:e-?\d+)?/gi) ?? [];
    const points: Point[] = [];
    let i = 0;
    let cur: Point = {x: 0, y: 0};
    let cmd = '';
    const num = (): number => Number(tokens[i++]);
    const steps = (...hull: Point[]): number => Math.max(2, Math.ceil(hull.slice(1).reduce((sum, p, k) => sum + Math.hypot(p.x - hull[k]!.x, p.y - hull[k]!.y), 0) / spacing));
    while (i < tokens.length) {
      if (/^[MLQCZ]$/i.test(tokens[i]!)) cmd = tokens[i++]!.toUpperCase();
      if (cmd === 'M') {
        cur = {x: num(), y: num()};
        points.push(cur);
        cmd = 'L';
      } else if (cmd === 'L') {
        const p = {x: num(), y: num()};
        const n = steps(cur, p);
        for (let k = 1; k <= n; k++) points.push({x: cur.x + ((p.x - cur.x) * k) / n, y: cur.y + ((p.y - cur.y) * k) / n});
        cur = p;
      } else if (cmd === 'Q') {
        const c = {x: num(), y: num()};
        const p = {x: num(), y: num()};
        const n = steps(cur, c, p);
        for (let k = 1; k <= n; k++) {
          const [t, u] = [k / n, 1 - k / n];
          points.push({x: u * u * cur.x + 2 * u * t * c.x + t * t * p.x, y: u * u * cur.y + 2 * u * t * c.y + t * t * p.y});
        }
        cur = p;
      } else if (cmd === 'C') {
        const a = {x: num(), y: num()};
        const b = {x: num(), y: num()};
        const p = {x: num(), y: num()};
        const n = steps(cur, a, b, p);
        for (let k = 1; k <= n; k++) {
          const [t, u] = [k / n, 1 - k / n];
          points.push({x: u * u * u * cur.x + 3 * u * u * t * a.x + 3 * u * t * t * b.x + t * t * t * p.x, y: u * u * u * cur.y + 3 * u * u * t * a.y + 3 * u * t * t * b.y + t * t * t * p.y});
        }
        cur = p;
      } else i++;
    }
    return points;
  }

  /** How far a point is from a box: 0 on it or inside it. */
  const away = (p: Point, b: Box): number => Math.hypot(Math.max(b.cx - b.w / 2 - p.x, 0, p.x - b.cx - b.w / 2), Math.max(b.cy - b.h / 2 - p.y, 0, p.y - b.cy - b.h / 2));

  /**
   * A box as a layout makes it, the text in it as NodeCard (or, for the block of a lane without an icon, LaneLabel)
   * hands it to the shell, and a seed.
   */
  type Case = {what: string; id: string; scene: string; lane: boolean; w: number; h: number; scale: number; seed: number; text: CardShellProps['text']; label: string; sub?: string; labelMax?: number; kind?: NodeKind};

  /** Every box the layouts make for the committed storyboards and the fixtures, with every text it shows, at the seed it is drawn with. */
  let layoutCases: Case[] | null = null;
  const LAYOUT_CASES_OF = (): Case[] => (layoutCases ??= collectLayoutCases());
  const collectLayoutCases = (): Case[] => {
    const files = [...fs.readdirSync('content/storyboards').map((file) => `content/storyboards/${file}`), ...fs.readdirSync('tests/fixtures').filter((file) => file.endsWith('.json')).map((file) => `tests/fixtures/${file}`)];
    const cases = new Map<string, Case>();
    const add = (file: string, scene: string, id: string, box: Box, scale: number, label: string, sub: string | undefined, labelMax: number, kind: NodeKind | null): void => {
      const what = `${id} "${label}${sub ? ` / ${sub}` : ''}" ${box.w.toFixed(0)}x${box.h.toFixed(0)}@${scale.toFixed(2)} in ${file}`;
      // As NodeCard sets it: the ink of its icon where the design draws an icon of its kind, with its seed.
      const text = kind ? nodeCardText({w: box.w, h: box.h, scale, label, sub, labelMax, kind, seed: seedOf(id)}).place : laneText(box.w, box.h, label, labelMax).place;
      cases.set(what, {what, id, scene, lane: !kind, w: box.w, h: box.h, scale, seed: seedOf(id), text, label, sub, labelMax, ...(kind ? {kind} : {})});
    };
    for (const file of files) {
      const storyboard = validateStoryboard(JSON.parse(fs.readFileSync(file, 'utf8'))).storyboard;
      if (!storyboard) continue;
      for (const {visual} of resolveStoryboard(storyboard, estimateTiming(storyboard, 'en'), {brand: DEFAULT_BRAND, episode: 1}).scenes) {
        if (visual.type === 'diagram') {
          const layout = layoutDiagram(visual, STAGE);
          const kinds = new Map(visual.nodes.map((node) => [node.id, node.kind]));
          for (const t of nodeTexts(visual)) if (layout.boxes[t.id]) add(file, 'diagram', t.id, layout.boxes[t.id]!, layout.scale, t.label, t.sub, layout.labelSize, kinds.get(t.id)!);
        } else if (visual.type === 'sequence') {
          const layout = layoutSequence(visual, STAGE);
          for (const actor of visual.actors) if (layout.boxes[actor.id]) add(file, 'sequence', actor.id, layout.boxes[actor.id]!, layout.cardScale, actor.label, undefined, layout.labelSize, actor.kind);
        } else if (visual.type === 'ring') {
          // RingScene draws every node as a server.
          const layout = layoutRing(visual, STAGE);
          for (const node of visual.nodes) if (layout.nodes[node.id]) add(file, 'ring', node.id, layout.nodes[node.id]!, layout.cardScale, node.label, undefined, layout.labelSize, 'server');
        } else {
          const layout = layoutLog(visual, STAGE);
          visual.lanes.forEach((lane, index) => {
            if (layout.cards[index]) add(file, 'log', lane.id, layout.cards[index]!, layout.scale, lane.label, undefined, layout.labelSize, lane.kind ?? null);
          });
        }
      }
    }
    return [...cases.values()];
  };

  /** Boxes from smaller than the smallest a layout makes to the largest, and texts that fill them every way a box's text can. */
  const SIZES = [[150, 96, 0.6], [156, 122, 0.62], [176, 141, 0.7], [206, 137, 0.7], [220, 108, 0.55], [248, 200, 1], [270, 212, 1.08], [310, 243, 1.24]] as const;
  const CARD_TEXTS = [{label: 'MCP'}, {label: 'Load Balancer'}, {label: 'WWWWWWWWWWWWWW'}, {label: 'gypsy jquery', sub: 'owned by host'}, {label: 'MCP', sub: 'WWWWWWWWWWWWWWWW'}, {label: 'jq', sub: 'v2'}];
  /**
   * Those boxes with those of the texts that fit them (the validator turns down a label that does not fit its box),
   * and as the block of a lane without an icon, with its name as large as it fits (as the log layout sets it, and
   * makes the block wide and tall enough for it), each at `seeds` seeds.
   */
  const LANE_NAME = 'Follower 2';
  const sweep = (seeds: number, sizes: ReadonlyArray<readonly [number, number, number]> = SIZES): Case[] =>
    sizes.flatMap(([w, h, scale]) =>
      [
        ...CARD_TEXTS.filter(({label, sub}) => fitCardText(label, w, sub, {height: h}).fits).map(({label, sub}) => ({label, sub, lane: false, text: nodeCardText({w, h, scale, label, sub}).place})),
        ...[fitCardText(LANE_NAME, w).label.fontSize]
          .filter((size) => {
            const name = fitCardText(LANE_NAME, w, undefined, {labelMax: size});
            return name.fits && name.height + CARD.chrome <= h;
          })
          .map((size) => ({label: LANE_NAME, sub: undefined, lane: true, text: laneText(w, h, LANE_NAME, size).place})),
      ].flatMap(({label, sub, lane, text}) =>
        Array.from({length: seeds}, (_, k) => ({what: `${w}x${h}@${scale} "${label}${sub ? ` / ${sub}` : ''}"${lane ? ' (lane)' : ''} #${k}`, id: `made up ${k}`, scene: 'made up', lane, w, h, scale, seed: Math.floor(unit(k + 1, 5) * 100000), text, label, sub})),
      ),
    );

  type Drawn = {name: string; d: string; width: number};
  /** What the shell draws over a box on a boil, as drawn at its widest: both passes (the second as wide as a highlight makes it), the ring of a hit and the flicks of a change. */
  const drawnOver = (c: Case, boil: number, reach = 1): {strokes: Drawn[]; border: number; passes: Stroke[]} => {
    const s = shellStrokes({w: c.w, h: c.h, scale: c.scale, seed: c.seed, boil, text: c.text});
    const passWidths = [s.border * FIRST_PASS.width, s.border * (SECOND_PASS.width + SECOND_LIT)];
    const flicks = flickStrokes({w: c.w, h: c.h, seed: c.seed, boil, reach, width: s.border, passes: [s.first, s.second], passWidths, text: c.text});
    return {
      border: s.border,
      passes: [s.first, s.second],
      strokes: [
        {name: 'first pass', d: s.first.d, width: passWidths[0]!},
        {name: 'second pass', d: s.second.d, width: passWidths[1]!},
        {name: 'ring', d: s.ring!.d, width: s.border},
        ...flicks.map(({from, to}, index) => ({name: `flick ${index}`, d: handDash(from, to, FLICK_BEND), width: s.border})),
      ],
    };
  };

  /** The least clean board between the ink of these strokes and the box's edges, and between it and what it keeps clear of. */
  const margins = (c: Case, strokes: readonly Drawn[], border: number): {inside: number; clear: number; where: string} => {
    const keep = keepOut(c.w, c.h, c.text, border);
    let inside = Infinity;
    let clear = Infinity;
    let where = '';
    for (const {name, d, width} of strokes) {
      for (const p of sampleFine(d)) {
        const edge = Math.min(p.x, c.w - p.x, p.y, c.h - p.y) - width / 2;
        if (edge < inside) inside = edge;
        for (const box of keep) {
          const gap = away(p, box) - width / 2;
          if (gap < clear) [clear, where] = [gap, `${name} at ${p.x.toFixed(1)},${p.y.toFixed(1)}`];
        }
      }
    }
    return {inside, clear, where};
  };

  it(`draws its outline, the ring of a hit and the flicks of a change inside the box the layout measured, ${CLEAR} px clear of the ink of its icon and text`, () => {
    expect(CLEAR).toBeGreaterThanOrEqual(3);
    expect(LAYOUT_CASES_OF().length).toBeGreaterThan(100);
    for (const c of [...LAYOUT_CASES_OF(), ...sweep(10)]) {
      for (const frame of BOILS) {
        const {strokes, border} = drawnOver(c, boilOf(frame));
        const {inside, clear, where} = margins(c, strokes, border);
        expect(inside, `${c.what} at ${frame}`).toBeGreaterThanOrEqual(0);
        expect(clear, `${c.what} at ${frame}: ${where}`).toBeGreaterThanOrEqual(CLEAR);
      }
    }
  });

  it('keeps its widest second pass, a highlight\'s, out of the text and its wash inside the box, at hundreds of seeds', () => {
    // 300 seeds on each of the smallest box, a crowded one and the largest, each seed with another of the texts.
    const cases = ([[150, 96, 0.6], [206, 137, 0.7], [310, 243, 1.24]] as const).flatMap((size) => {
      const texts = sweep(1, [size]);
      return Array.from({length: 300}, (_, k) => ({...texts[k % texts.length]!, seed: Math.floor(unit(k + 1, 6) * 100000), what: `${texts[k % texts.length]!.what} seed ${k}`}));
    });
    expect(cases.length).toBe(900);
    for (const c of cases) {
      for (const frame of BOILS) {
        const boil = boilOf(frame);
        const s = shellStrokes({w: c.w, h: c.h, scale: c.scale, seed: c.seed, boil, text: c.text, ring: false});
        const {inside, clear, where} = margins(c, [{name: 'second pass', d: s.second.d, width: s.border * (SECOND_PASS.width + SECOND_LIT)}], s.border);
        expect(inside, `${c.what} at ${frame}`).toBeGreaterThanOrEqual(0);
        expect(clear, `${c.what} at ${frame}: ${where}`).toBeGreaterThanOrEqual(CLEAR);
        const wash = sampleFine(washPatch({w: c.w, h: c.h, scale: c.scale, seed: c.seed, boil}));
        expect(Math.min(...wash.map((p) => Math.min(p.x, c.w - p.x, p.y, c.h - p.y))), `wash of ${c.what} at ${frame}`).toBeGreaterThanOrEqual(0);
      }
    }
  });

  it('draws exactly those strokes, a highlight moving none of them, and draws everything else it draws inside the box too', () => {
    for (const [index, c] of [...LAYOUT_CASES_OF().filter((_, k) => k % 4 === 0), ...sweep(2)].entries()) {
      clock.frame = BOILS[index % 3]!;
      const boil = boilOf(clock.frame);
      const shell = (glow: number): string =>
        render(
          React.createElement(SketchShell, {w: c.w, h: c.h, scale: c.scale, color: theme.colors.cyan, glowColor: theme.colors.green, glow, pulse: 1, changed: 1, energy: 1, failed: index % 2, dim: 0, appear: 1, seed: c.seed, clip: undefined, text: c.text, children: null}),
        );
      const lit = shell(1);
      const {strokes} = drawnOver(c, boil);
      for (const {name, d} of strokes) expect(lit, `${name} of ${c.what}`).toContain(`d="${d}"`);
      for (const {name, d} of strokes.slice(0, 3)) expect(shell(0), `${name} of ${c.what} without a highlight`).toContain(`d="${d}"`);
      // The wash, the scribble of a failed box and the underline as well.
      expect(reachPast(pathsIn(lit), c.w, c.h), c.what).toBeLessThanOrEqual(0);
    }
  });

  /**
   * How much of the length of the stroke `d` (drawn `width` px wide) is drawn clear of the strokes `others`, by a pixel
   * or more of clean board.
   */
  const shareClear = (d: string, width: number, others: ReadonlyArray<{d: string; width: number}>): number => {
    // The others' points, in cells of 8 px, so that only those near a point of the stroke are measured against it.
    const cells = new Map<string, Array<{p: Point; reach: number}>>();
    for (const other of others) {
      const reach = width / 2 + other.width / 2 + 1;
      for (const p of sampleFine(other.d, 0.5)) {
        const key = `${Math.floor(p.x / 8)},${Math.floor(p.y / 8)}`;
        cells.set(key, [...(cells.get(key) ?? []), {p, reach}]);
      }
    }
    const clear = (p: Point): boolean => {
      for (let i = -1; i <= 1; i++) {
        for (let j = -1; j <= 1; j++) {
          for (const q of cells.get(`${Math.floor(p.x / 8) + i},${Math.floor(p.y / 8) + j}`) ?? []) if (Math.hypot(q.p.x - p.x, q.p.y - p.y) < q.reach) return false;
        }
      }
      return true;
    };
    const points = sampleFine(d, 0.5);
    const shown = points.map(clear);
    let all = 0;
    let apart = 0;
    for (let i = 1; i < points.length; i++) {
      const length = Math.hypot(points[i]!.x - points[i - 1]!.x, points[i]!.y - points[i - 1]!.y);
      all += length;
      if (shown[i] && shown[i - 1]) apart += length;
    }
    return apart / all;
  };
  /** The boxes of the storyboards and fixtures by kind: a box of a diagram, an actor of a sequence, a node of a ring, the block of a log lane with an icon and without one. */
  const kindOf = (c: Case): string => (c.lane ? 'lane' : c.scene);

  it('scribbles the ring of a hit in a lane of its own, inside the outline: in the box\'s own colour it still reads as a ring', () => {
    // How much of the ring's length is drawn clear of both passes, by a pixel or more of clean board, on a box that
    // is not highlighted: its second pass as thin as it is at rest.
    const apart = (c: Case, boil: number): number => {
      const {strokes, border} = drawnOver(c, boil);
      return shareClear(strokes[2]!.d, strokes[2]!.width, [
        {d: strokes[0]!.d, width: border * FIRST_PASS.width},
        {d: strokes[1]!.d, width: border * SECOND_PASS.width},
      ]);
    };
    const shares = new Map<string, number[]>();
    for (const c of LAYOUT_CASES_OF()) {
      for (const frame of BOILS) {
        // The small nodes of a crowded ring, as well as every ring node.
        for (const kind of [kindOf(c), ...(c.scene === 'ring' && c.w < 160 ? ['small ring'] : [])]) shares.set(kind, [...(shares.get(kind) ?? []), apart(c, boilOf(frame))]);
      }
    }
    // On every kind of box, at its least and on average. It eases out to the outline only where the ink of the icon or
    // of the text comes within reach of it: never down the sides, which a card's text leaves to it (see the next test),
    // and at the top and the bottom where the column of icon and text fills the card, as the icon and a second line do
    // when they come to 14 px of its top and 14 px of its bottom, and on the small nodes of a crowded ring. In
    // the look the owner chose, whose outline ran along the very edge of the box (and partly past it), the least and
    // the average were 0.25 and 0.59 on a diagram's boxes, 0.33 and 0.68 on a sequence's actors, 0.41 and 0.74 on a
    // log's blocks and 0.48 and 0.73 on a ring's nodes (0.52 and 0.71 on the small ones), measured the same way at
    // 6f0a81f.
    const FLOORS: Record<string, readonly [number, number]> = {diagram: [0.3, 0.78], sequence: [0.55, 0.85], ring: [0.55, 0.85], 'small ring': [0.6, 0.8], log: [0.55, 0.85], lane: [0.75, 0.88]};
    expect([...shares.keys()].sort()).toEqual(Object.keys(FLOORS).sort());
    for (const [kind, [least, mean]] of Object.entries(FLOORS)) {
      const of = shares.get(kind)!;
      expect(of.length, kind).toBeGreaterThan(10);
      expect(Math.min(...of), `least on the ${kind} boxes`).toBeGreaterThanOrEqual(least);
      expect(of.reduce((sum, share) => sum + share, 0) / of.length, `average on the ${kind} boxes`).toBeGreaterThanOrEqual(mean);
    }
  });

  it('keeps the text of every box out of the lane the ring of a hit runs in down both of its sides', () => {
    // From either side the ring needs as much room as its wavering takes it in, half its width, and the clean board it
    // keeps from the text. A card's text keeps half of CARD.inset from each side, less the rounding of its ink.
    const needs = HIT_RING.inset + WAVER_REACH * HIT_RING.jitter + theme.card.border / 2 + CLEAR + ROOM_SLACK;
    expect(CARD.inset / 2 - INK_ROUNDING).toBeGreaterThanOrEqual(needs);
    // And it does on every box the layouts make, and every box a text that fits can be in: no line of a label or of a
    // second line, however long, reaches into the lane, where the ring would have to ease out to the outline.
    for (const c of [...LAYOUT_CASES_OF(), ...sweep(1)]) {
      for (const ink of c.text.ink) {
        expect(ink.cx - ink.w / 2, `${c.what}: left`).toBeGreaterThanOrEqual(needs);
        expect(c.w - ink.cx - ink.w / 2, `${c.what}: right`).toBeGreaterThanOrEqual(needs);
      }
    }
  });

  it('draws its two passes parting as often as in the look the owner chose, on boxes of every size', () => {
    // How much of the second pass's length is drawn clear of the first by a pixel or more of clean board, at rest: in
    // the look the owner chose, 0.185 over the boxes of the storyboards and fixtures, measured the same way at 6f0a81f.
    const shares = new Map<string, number[]>();
    for (const c of LAYOUT_CASES_OF()) {
      for (const frame of BOILS) {
        const s = shellStrokes({w: c.w, h: c.h, scale: c.scale, seed: c.seed, boil: boilOf(frame), text: c.text, ring: false});
        const share = shareClear(s.second.d, s.border * SECOND_PASS.width, [{d: s.first.d, width: s.border * FIRST_PASS.width}]);
        // A full-size box, and a smaller one drawn with a thinner marker.
        for (const key of ['all', c.scale >= 0.875 ? 'full' : 'smaller']) shares.set(key, [...(shares.get(key) ?? []), share]);
      }
    }
    const mean = (key: string): number => shares.get(key)!.reduce((sum, share) => sum + share, 0) / shares.get(key)!.length;
    expect(mean('all')).toBeGreaterThanOrEqual(0.16);
    expect(mean('full')).toBeGreaterThanOrEqual(0.15);
    expect(mean('smaller')).toBeGreaterThanOrEqual(0.15);
  });

  it('flicks a changed value into the box from inside both passes of its top left corner, short of its icon and text, at every size the layouts make', () => {
    /** Whether a loop drawn through `points` goes round `p`. */
    const around = (points: readonly Point[], p: Point): boolean => {
      let turn = 0;
      for (let i = 1; i < points.length; i++) {
        const a = Math.atan2(points[i - 1]!.y - p.y, points[i - 1]!.x - p.x);
        const b = Math.atan2(points[i]!.y - p.y, points[i]!.x - p.x);
        turn += ((b - a + 3 * Math.PI) % (2 * Math.PI)) - Math.PI;
      }
      return Math.abs(turn) > Math.PI;
    };
    /** How far `p` is from the segment `a` to `b`. */
    const toSegment = (p: Point, a: Point, b: Point): number => {
      const [dx, dy] = [b.x - a.x, b.y - a.y];
      const t = dx || dy ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy))) : 0;
      return Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy);
    };
    const cross = (o: Point, a: Point, b: Point): number => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
    /**
     * The least distance between two curves, each given as points along it, exactly between the straight pieces that
     * join them: 0 where two pieces cross, else the least distance from an end of one piece to the other piece.
     */
    const gapBetween = (a: readonly Point[], b: readonly Point[]): number => {
      const xs = a.map((p) => p.x);
      const ys = a.map((p) => p.y);
      const [x0, x1, y0, y1] = [Math.min(...xs) - 12, Math.max(...xs) + 12, Math.min(...ys) - 12, Math.max(...ys) + 12];
      let least = Infinity;
      for (let j = 1; j < b.length; j++) {
        const [q0, q1] = [b[j - 1]!, b[j]!];
        if (Math.max(q0.x, q1.x) < x0 || Math.min(q0.x, q1.x) > x1 || Math.max(q0.y, q1.y) < y0 || Math.min(q0.y, q1.y) > y1) continue;
        for (let i = 1; i < a.length; i++) {
          const [p0, p1] = [a[i - 1]!, a[i]!];
          if (cross(p0, p1, q0) * cross(p0, p1, q1) < 0 && cross(q0, q1, p0) * cross(q0, q1, p1) < 0) return 0;
          least = Math.min(least, toSegment(p0, q0, q1), toSegment(p1, q0, q1), toSegment(q0, p0, p1), toSegment(q1, p0, p1));
        }
      }
      return least;
    };
    let drawn = 0;
    let asked = 0;
    for (const c of [...LAYOUT_CASES_OF(), ...sweep(4)]) {
      for (const frame of BOILS) {
        for (const reach of [0.4, 1]) {
          const {strokes, border, passes} = drawnOver(c, boilOf(frame), reach);
          const flicks = strokes.slice(3);
          asked += 3;
          drawn += flicks.length;
          const {inside, clear, where} = margins(c, flicks, border);
          expect(inside, `${c.what} at ${frame}`).toBeGreaterThanOrEqual(0);
          expect(clear, `${c.what} at ${frame}: ${where}`).toBeGreaterThanOrEqual(CLEAR);
          for (const flick of flicks) {
            // Straight pieces half a pixel long stray from these curves by about a hundredth of a pixel at most.
            const ink = sampleFine(flick.d, 0.5);
            // It starts inside both loops of the outline and touches neither.
            for (const pass of passes) expect(around(pass.line!, ink[0]!), `${flick.name} of ${c.what} at ${frame}`).toBe(true);
            strokes.slice(0, 2).forEach((pass) => {
              const gap = gapBetween(ink, sampleFine(pass.d, 0.5)) - flick.width / 2 - pass.width / 2;
              expect(gap, `${flick.name} and the ${pass.name} of ${c.what} at ${frame}`).toBeGreaterThanOrEqual(FLICK_GAP);
            });
          }
        }
      }
    }
    // Where a box's text leaves its corner free, as it nearly always does, all three are drawn: where no ink of its
    // icon or text is within 45 px of the corner, as far as a flick reaches and the room it keeps from them.
    expect(drawn / asked).toBeGreaterThan(0.85);
    const free = LAYOUT_CASES_OF().filter((c) => c.text.ink.every((box) => away({x: 0, y: 0}, box) > 45));
    expect(free.length).toBeGreaterThan(100);
    for (const c of free) expect(drawnOver(c, 0).strokes.length, c.what).toBe(6);
  });

  it('is handed the boxes the ink of its icon and text reaches, where NodeCard and LaneLabel draw them', () => {
    let checked = 0;
    let lanes = 0;
    for (const c of LAYOUT_CASES_OF()) {
      // NodeCard's column, worked out again: the icon, the label's lines and the second line, 4 px apart, centred. The
      // block of a lane without an icon centres its label alone, fitted as the log layout measured it.
      const fitted = c.lane ? fitCardText(c.label, c.w, undefined, {labelMax: c.labelMax}) : fitCardText(c.label, c.w, c.sub, {labelMax: c.labelMax, height: c.h});
      const icon = c.lane ? 0 : cardIconSize(c.h, fitted.height, c.scale);
      const setting = labelSetting(fitted.label.lines, fitted.label.fontSize);
      const face: FontName = theme.labelFace && setting.fontFamily === theme.labelFace.family ? theme.labelFace.metrics : 'latin';
      const line = fitted.label.fontSize * CARD.lineHeight;
      const column = fitted.height + (icon > 0 ? icon + 4 : 0) + (c.sub ? 4 : 0);
      let y = (c.h - column) / 2;
      expect(c.text.top, c.what).toBeCloseTo(y, 9);
      expect(c.text.bottom, c.what).toBeCloseTo(y + column, 9);
      const expected: Box[] = [];
      if (icon > 0) {
        // Where the design says the ink of its icon reaches in the square the icon is drawn in, centred across the card.
        const drawn = design().iconInk!(c.kind!, icon, c.seed);
        expected.push({cx: (c.w - icon) / 2 + drawn.cx, cy: y + drawn.cy, w: drawn.w, h: drawn.h});
        y += icon + 4;
      }
      for (const text of fitted.label.lines) {
        expected.push(lineInk(text, face, setting.fontSize, c.w, y, line));
        y += line;
      }
      if (c.sub) expected.push(lineInk(c.sub, 'mono', fitted.subSize, c.w, y + 4, fitted.subSize * CARD.subLineHeight));
      expect(c.text.ink.length, c.what).toBe(expected.length);
      c.text.ink.forEach((box, index) => {
        for (const key of ['cx', 'cy', 'w', 'h'] as const) expect(box[key], `${c.what}: ${key} of box ${index}`).toBeCloseTo(expected[index]![key], 9);
      });
      checked++;
    }
    expect(checked).toBeGreaterThan(100);
    // And it is what they hand the shell: the strokes drawn round each box are the ones worked out for that text. A kind
    // the design draws as a symbol is drawn round its symbol's outline instead (tests/scenes/symbols.test.ts).
    clock.frame = 0;
    const plain = LAYOUT_CASES_OF().filter((c) => c.lane || !design().symbol?.(c.kind!));
    expect(plain.length).toBeGreaterThan(20);
    for (const c of plain.filter((c, k) => c.lane || k % 3 === 0)) {
      const common = {box: {cx: 400, cy: 600, w: c.w, h: c.h}, id: c.id, scale: c.scale, label: c.label, color: theme.colors.cyan, appear: 1, pulse: 1};
      const html = render(
        c.lane
          ? React.createElement(LaneLabel, {...common, kind: null, labelMax: c.labelMax!, failed: 0, shake: 0, glow: 0, glowColor: theme.colors.green})
          : React.createElement(NodeCard, {...common, kind: c.kind!, sub: c.sub, labelMax: c.labelMax}),
      );
      const {first, second, ring} = shellStrokes({w: c.w, h: c.h, scale: c.scale, seed: c.seed, boil: 0, text: c.text});
      for (const stroke of [first, second, ring!]) expect(html, c.what).toContain(`d="${stroke.d}"`);
      if (c.lane) lanes++;
    }
    expect(lanes).toBeGreaterThan(3);
  });

  it('underlines a highlighted box under its text, or not at all: never through a letter or the outline', () => {
    const files = fs.readdirSync('content/storyboards').map((file) => `content/storyboards/${file}`);
    let drawnUnder = 0;
    let left = 0;
    for (const file of files) {
      const storyboard = validateStoryboard(JSON.parse(fs.readFileSync(file, 'utf8'))).storyboard!;
      for (const scene of resolveStoryboard(storyboard, estimateTiming(storyboard, 'en'), {brand: DEFAULT_BRAND, episode: 1}).scenes) {
        if (scene.visual.type !== 'diagram') continue;
        const layout = layoutDiagram(scene.visual, STAGE);
        for (const text of nodeTexts(scene.visual)) {
          const box = layout.boxes[text.id];
          if (!box) continue;
          const fitted = fitCardText(text.label, box.w, text.sub, {labelMax: layout.labelSize, height: box.h});
          const icon = cardIconSize(box.h, fitted.height, layout.scale);
          const column = fitted.height + (icon > 0 ? icon + 4 : 0) + (text.sub ? 4 : 0);
          const below = (box.h + column) / 2;
          const width = theme.card.border * Math.max(0.7, Math.min(1, layout.scale)) * UNDERLINE;
          const y = underlineAt(box.h, below, width);
          if (y === null) {
            left++;
            continue;
          }
          drawnUnder++;
          // Its ink: up by its rise, waver, half its bend and half its width; down by its waver and half its width.
          expect(y - 1 - 0.8 - 0.8 - width / 2, `${text.label} in ${file}`).toBeGreaterThanOrEqual(below + 6 - 1e-9);
          expect(y + 0.8 + width / 2, `${text.label} in ${file}`).toBeLessThanOrEqual(box.h - OUTLINE_BAND + 1e-9);
          // That is the box the strokes over the box keep clear of (see the first test), and the line drawn is in it.
          const under = underlineBox(box.w, box.h, below, width)!;
          expect(under.cy - under.h / 2).toBeCloseTo(y - 1 - 0.8 - 0.8 - width / 2, 9);
          expect(under.cy + under.h / 2).toBeCloseTo(y + 0.8 + width / 2, 9);
          for (const frame of BOILS) {
            clock.frame = frame;
            const html = render(React.createElement(SketchShell, {w: box.w, h: box.h, scale: layout.scale, color: '#0B7A84', glowColor: '#1D7A33', glow: 1, pulse: 0, changed: 0, energy: 1, failed: 0, dim: 0, appear: 1, seed: seedOf(text.id), clip: undefined, text: {top: (box.h - column) / 2, bottom: below, ink: nodeCardText({w: box.w, h: box.h, scale: layout.scale, label: text.label, sub: text.sub, labelMax: layout.labelSize}).place.ink}, children: null}));
            const line = pathsIn(html).find((path) => Math.abs(path.width - width) < 0.01)!;
            for (const p of sampleFine(line.d)) {
              expect(away(p, under) - width / 2, `${text.label} in ${file}`).toBeLessThanOrEqual(1e-9);
            }
          }
        }
      }
    }
    // A box with a second line has no room for one; a box with a label alone has.
    expect(drawnUnder).toBeGreaterThan(20);
    expect(left).toBeGreaterThan(5);
  });

  it('is drawn from its id, so that a box whose label changes keeps its outline', () => {
    const box = {cx: 300, cy: 600, w: 248, h: 200};
    const outline = (label: string, id?: string): string[] =>
      pathsIn(render(React.createElement(NodeCard, {box, id, scale: 1, kind: 'database', label, color: '#6A3BC2', appear: 1}))).map((path) => path.d);
    expect(outline('Primary', 'backup')).toEqual(outline('Backup', 'backup'));
    expect(outline('Backup', 'backup')).not.toEqual(outline('Backup', 'other'));
    // A box drawn without an id is drawn from its label, as before.
    expect(outline('Backup')).not.toEqual(outline('Primary'));
  });

  it('comes out the same every time the same frame is drawn', () => {
    const element = React.createElement(NodeCard, {box: {cx: 300, cy: 600, w: 248, h: 200}, id: 'n', scale: 1, kind: 'server', label: 'Server', sub: 'v2', color: '#0B7A84', appear: 1, glow: 1, pulse: 0.5, changed: 0.5, badge: {text: 'leader', color: '#1D7A33', appear: 1}, rows: [{text: 'k=v', appear: 1}], mark: {type: 'ok', strength: 1}});
    clock.frame = 17;
    const once = render(element);
    clock.frame = 17;
    expect(render(element)).toBe(once);
    clock.frame = 17 + BOIL_FRAMES;
    expect(render(element)).not.toBe(once);
  });
});

describe('a stroke of the sketch design that makes way for what it keeps clear of', () => {
  /**
   * How far over `EASE` and `EASE_BEND` the slopes and bends between the points a push is worked out at can come out
   * (see `easedPush`): a twentieth and a tenth at most over 2,000 made-up stretches, and a little more room here.
   */
  const SLOPE_OVER = 1.08;
  const BEND_OVER = 1.15;

  it('moves each point at least as far as it has to, rising and falling no faster than EASE and bending no more sharply than EASE_BEND', () => {
    // Needs as the room makes them along a stroke sampled a pixel or so apart, and a few px apart where nothing is
    // near: plateaus over a line of text or an icon, steep shoulders at their ends, narrow peaks, two close together.
    let checked = 0;
    for (let k = 1; k <= 300; k++) {
      const along: number[] = [];
      for (let s = 0; s < 400; s += unit(k, 1) < 0.3 ? 3 : 0.6 + 0.8 * unit(k + along.length, 2)) along.push(s);
      const hills = Array.from({length: 1 + Math.floor(unit(k, 3) * 3)}, (_, j) => ({at: 40 + 320 * unit(k, 10 + j), half: 1 + 60 * unit(k, 20 + j) ** 2, height: 0.5 + 11 * unit(k, 30 + j), round: 4.7 * unit(k, 40 + j)}));
      const need = along.map((s) => Math.max(0, ...hills.map(({at, half, height, round}) => {
        const out = Math.abs(s - at) - half;
        return out <= 0 ? height : out < round ? height - round + Math.sqrt(round * round - out * out) : 0;
      })));
      const push = easedPush(along, need);
      push.forEach((p, i) => expect(p, `sample ${i} of profile ${k}`).toBeGreaterThanOrEqual(need[i]! - 1e-9));
      for (let i = 1; i < along.length; i++) {
        const slope = (push[i]! - push[i - 1]!) / (along[i]! - along[i - 1]!);
        expect(Math.abs(slope), `slope at ${along[i]} of profile ${k}`).toBeLessThanOrEqual(EASE * SLOPE_OVER);
        if (i > 1) {
          const before = (push[i - 1]! - push[i - 2]!) / (along[i - 1]! - along[i - 2]!);
          // The slope changes by no more than the bend allows over the distance between the middles of the two pieces.
          expect(Math.abs(slope - before), `bend at ${along[i - 1]} of profile ${k}`).toBeLessThanOrEqual(((EASE_BEND * (along[i]! - along[i - 2]!)) / 2) * BEND_OVER);
        }
      }
      // Nothing moves where no need is within reach of it.
      const reach = Math.max(...need) / EASE + EASE / EASE_BEND;
      push.forEach((p, i) => {
        if (need.every((n, j) => n <= 0 || Math.abs(along[j]! - along[i]!) > reach)) expect(p, `sample ${i} of profile ${k}`).toBe(0);
      });
      checked++;
    }
    expect(checked).toBe(300);
  });

  it('swings a straight side round a box it keeps clear of, without a corner', () => {
    /** The largest turn of the line through these points within any 3 px of it, in radians. */
    const sharpest = (line: readonly Point[]): number => {
      const at: number[] = [0];
      for (let i = 1; i < line.length; i++) at.push(at[i - 1]! + Math.hypot(line[i]!.x - line[i - 1]!.x, line[i]!.y - line[i - 1]!.y));
      const pointAt = (s: number): Point => {
        let i = 1;
        while (i < line.length - 1 && at[i]! < s) i++;
        const t = (s - at[i - 1]!) / Math.max(1e-9, at[i]! - at[i - 1]!);
        return {x: line[i - 1]!.x + (line[i]!.x - line[i - 1]!.x) * t, y: line[i - 1]!.y + (line[i]!.y - line[i - 1]!.y) * t};
      };
      let most = 0;
      for (let s = 1.5; s <= at[at.length - 1]! - 1.5; s += 0.25) {
        const [a, b, c] = [pointAt(s - 1.5), pointAt(s), pointAt(s + 1.5)];
        let turn = Math.atan2(c.y - b.y, c.x - b.x) - Math.atan2(b.y - a.y, b.x - a.x);
        turn = Math.abs(((turn + 3 * Math.PI) % (2 * Math.PI)) - Math.PI);
        most = Math.max(most, turn);
      }
      return most;
    };
    // A loop with straight sides and no waver round a 300 x 200 box: its top side runs 14 px in, along y = 14.
    const loop = (keep: Box[]): Stroke => handLoop(300, 200, {inset: 14, radius: 16, seed: 5, boil: 0, start: 0.6, overshoot: 0, drift: 0, lead: 0, bow: 0, jitter: 0, room: {w: 300, h: 200, keep, clear: CLEAR, half: 2}});
    // Its top side, away from the corners (the spline through the corners' points curves it by a hair next to them).
    const top = (stroke: Stroke): Point[] => stroke.line!.filter((p) => p.y < 40 && p.x > 40 && p.x < 260);
    for (const [keep, move] of [
      // A line of text whose ink comes up to the top side: the side has to move 7.3 px out round it.
      [[{cx: 150, cy: 22, w: 90, h: 20}], 7.3],
      // A narrow one, and an icon beside a line 20 px apart along the side.
      [[{cx: 120, cy: 25, w: 6, h: 20}], 4.3],
      [[{cx: 110, cy: 30, w: 40, h: 30}, {cx: 175, cy: 26, w: 50, h: 22}], 4.3],
    ] as const) {
      const kept = top(loop([...keep]));
      // It moves out of their way as far as it has to: its ink keeps CLEAR px of clean board from them.
      for (const p of kept) for (const box of keep) expect(Math.hypot(Math.max(0, Math.abs(p.x - box.cx) - box.w / 2), Math.max(0, Math.abs(p.y - box.cy) - box.h / 2)), `${p.x},${p.y}`).toBeGreaterThanOrEqual(2 + CLEAR);
      expect(Math.max(...kept.map((p) => 14 - p.y))).toBeGreaterThan(move - 0.01);
      // And bends no more sharply than EASE_BEND lets it: within 3 px, by 3 px times it at most.
      expect(sharpest(kept)).toBeLessThanOrEqual(3 * EASE_BEND * BEND_OVER + 0.01);
      expect(sharpest(kept)).toBeGreaterThan(EASE_BEND);
    }
    // A side that keeps clear of nothing stays as straight as it was.
    expect(sharpest(top(loop([])))).toBeLessThan(0.01);
  });
});

describe('the ink of a box\'s icon, as NodeCard hands it to the shell', () => {
  /** Points along the lines of an icon's SVG, on its 48 grid: circles, ellipses, rects and paths, arcs included. */
  function iconLines(markup: string): Point[] {
    const points: Point[] = [];
    const attr = (attrs: string, name: string): number => Number(new RegExp(`\\b${name}="([^"]*)"`).exec(attrs)?.[1] ?? 0);
    for (const [, tag, attrs] of markup.matchAll(/<(circle|ellipse|rect|path) ([^>]*?)\/?>/g) as Iterable<[string, string, string]>) {
      if (tag === 'circle' || tag === 'ellipse') {
        const [cx, cy] = [attr(attrs, 'cx'), attr(attrs, 'cy')];
        const [rx, ry] = tag === 'circle' ? [attr(attrs, 'r'), attr(attrs, 'r')] : [attr(attrs, 'rx'), attr(attrs, 'ry')];
        for (let k = 0; k < 720; k++) points.push({x: cx + rx * Math.cos((k * Math.PI) / 360), y: cy + ry * Math.sin((k * Math.PI) / 360)});
      } else if (tag === 'rect') {
        const [x, y, w, h] = [attr(attrs, 'x'), attr(attrs, 'y'), attr(attrs, 'width'), attr(attrs, 'height')];
        points.push({x, y}, {x: x + w, y}, {x: x + w, y: y + h}, {x, y: y + h});
      } else points.push(...pathLines(/\bd="([^"]*)"/.exec(attrs)![1]!));
    }
    return points;
  }
  /** Points along SVG path data of any commands, relative or absolute: lines, cubics, smooth cubics and arcs. */
  function pathLines(d: string): Point[] {
    const tokens = d.match(/[a-zA-Z]|-?\d*\.?\d+(?:e-?\d+)?/g) ?? [];
    const points: Point[] = [];
    let [i, cmd, cur, start, control] = [0, '', {x: 0, y: 0} as Point, {x: 0, y: 0} as Point, null as Point | null];
    const num = (): number => Number(tokens[i++]);
    while (i < tokens.length) {
      if (/^[a-zA-Z]$/.test(tokens[i]!)) cmd = tokens[i++]!;
      const relative = cmd === cmd.toLowerCase();
      const at = (x: number, y: number): Point => (relative ? {x: cur.x + x, y: cur.y + y} : {x, y});
      const kind = cmd.toUpperCase();
      if (kind === 'M') {
        cur = start = at(num(), num());
        points.push(cur);
        cmd = relative ? 'l' : 'L';
      } else if (kind === 'L') points.push((cur = at(num(), num())));
      else if (kind === 'H') points.push((cur = {x: relative ? cur.x + num() : num(), y: cur.y}));
      else if (kind === 'V') points.push((cur = {x: cur.x, y: relative ? cur.y + num() : num()}));
      else if (kind === 'C' || kind === 'S') {
        const a = kind === 'C' ? at(num(), num()) : control ? {x: 2 * cur.x - control.x, y: 2 * cur.y - control.y} : cur;
        const b = at(num(), num());
        const p = at(num(), num());
        for (let k = 1; k <= 200; k++) {
          const [t, u] = [k / 200, 1 - k / 200];
          points.push({x: u * u * u * cur.x + 3 * u * u * t * a.x + 3 * u * t * t * b.x + t * t * t * p.x, y: u * u * u * cur.y + 3 * u * u * t * a.y + 3 * u * t * t * b.y + t * t * t * p.y});
        }
        [control, cur] = [b, p];
        continue;
      } else if (kind === 'A') {
        // From the endpoints to the centre, as the SVG specification does it (no icon turns its ellipses).
        let [rx, ry] = [Math.abs(num()), Math.abs(num())];
        num();
        const [large, sweep] = [num(), num()];
        const p = at(num(), num());
        const [x1, y1] = [(cur.x - p.x) / 2, (cur.y - p.y) / 2];
        const lambda = (x1 * x1) / (rx * rx) + (y1 * y1) / (ry * ry);
        if (lambda > 1) [rx, ry] = [rx * Math.sqrt(lambda), ry * Math.sqrt(lambda)];
        const root = (large !== sweep ? 1 : -1) * Math.sqrt(Math.max(0, (rx * rx * ry * ry - rx * rx * y1 * y1 - ry * ry * x1 * x1) / (rx * rx * y1 * y1 + ry * ry * x1 * x1)));
        const [cx, cy] = [(root * rx * y1) / ry + (cur.x + p.x) / 2, (-root * ry * x1) / rx + (cur.y + p.y) / 2];
        const from = Math.atan2((cur.y - cy) / ry, (cur.x - cx) / rx);
        let turn = Math.atan2((p.y - cy) / ry, (p.x - cx) / rx) - from;
        if (sweep && turn < 0) turn += 2 * Math.PI;
        if (!sweep && turn > 0) turn -= 2 * Math.PI;
        for (let k = 1; k <= 400; k++) points.push({x: cx + rx * Math.cos(from + (turn * k) / 400), y: cy + ry * Math.sin(from + (turn * k) / 400)});
        cur = p;
      } else if (kind === 'Z') points.push((cur = start));
      else throw new Error(`no ${cmd} in ${d}`);
      control = null;
    }
    return points;
  }
  const KINDS = Object.keys(ICON_LINES) as NodeKind[];

  it('reads how far the lines of every icon reach from the shapes the kit draws', () => {
    expect(KINDS.length).toBe(31);
    for (const kind of KINDS) {
      const points = iconLines(render(React.createElement(KindIcon, {kind, size: 48, color: '#000'})));
      const [xs, ys] = [points.map((p) => p.x), points.map((p) => p.y)];
      const lines = ICON_LINES[kind];
      // Every point of every line inside, and the extent as close as a hundredth of the grid.
      for (const [said, found, outward] of [
        [lines.x0, Math.min(...xs), -1],
        [lines.y0, Math.min(...ys), -1],
        [lines.x1, Math.max(...xs), 1],
        [lines.y1, Math.max(...ys), 1],
      ] as const) {
        expect((said - found) * outward, kind).toBeGreaterThanOrEqual(-1e-9);
        expect((said - found) * outward, kind).toBeLessThan(0.01);
      }
    }
  });

  it('takes in all the ink the sketch draws an icon with: both passes, askew, on every boil', () => {
    // The icon as SketchIcon draws it: how far it is turned and where its faint pass sits, read from the markup. Only a
    // kind the design draws as a plain box has one; every other is drawn as a symbol, whose square stays empty.
    const drawn = KINDS.filter((kind) => !design().symbol?.(kind));
    expect(drawn).toEqual(['box']);
    for (const kind of KINDS.filter((kind) => design().symbol?.(kind))) {
      expect(design().iconInk!(kind, 53, 1), kind).toEqual({cx: 26.5, cy: 26.5, w: 0, h: 0});
      expect(render(React.createElement(design().CardIcon, {kind, size: 53, color: '#000', boxColor: '#000', seed: 1})), kind).not.toContain('<svg');
    }
    let checked = 0;
    for (const kind of drawn) {
      const lines = iconLines(render(React.createElement(KindIcon, {kind, size: 48, color: '#000'})));
      for (const size of [36, 53, 60, 86]) {
        for (let seed = 0; seed < 12; seed++) {
          const ink = design().iconInk!(kind, size, seed * 7919);
          const [x0, x1, y0, y1] = [ink.cx - ink.w / 2, ink.cx + ink.w / 2, ink.cy - ink.h / 2, ink.cy + ink.h / 2];
          for (const frame of BOILS) {
            clock.frame = frame;
            const html = render(React.createElement(design().CardIcon, {kind, size, color: '#000', boxColor: '#000', seed: seed * 7919}));
            const tilt = (Number(/rotate\((-?[\d.]+)deg\)/.exec(html)![1]) * Math.PI) / 180;
            const [dx, dy] = /translate\((-?[\d.]+)px, (-?[\d.]+)px\)/.exec(html)!.slice(1).map(Number) as [number, number];
            const widths = [...html.matchAll(/stroke-width="([\d.]+)"/g)].map((match) => Number(match[1]));
            expect(widths).toEqual([ICON_PASSES.faint, ICON_PASSES.firm]);
            for (const [width, offset] of [
              [ICON_PASSES.firm, {x: 0, y: 0}],
              [ICON_PASSES.faint, {x: dx, y: dy}],
            ] as const) {
              const half = (width * size) / 48 / 2;
              for (const p of lines) {
                // On the square, the pass's offset, then the whole set turned about the middle of the square.
                const [x, y] = [(p.x * size) / 48 + offset.x - size / 2, (p.y * size) / 48 + offset.y - size / 2];
                const turned = {x: size / 2 + x * Math.cos(tilt) - y * Math.sin(tilt), y: size / 2 + x * Math.sin(tilt) + y * Math.cos(tilt)};
                expect(Math.min(turned.x - half - x0, x1 - turned.x - half, turned.y - half - y0, y1 - turned.y - half), `${kind} ${size} #${seed} at ${frame}`).toBeGreaterThanOrEqual(-1e-6);
              }
            }
            checked++;
          }
        }
      }
    }
    expect(checked).toBe(drawn.length * 4 * 12 * 3);
    clock.frame = 0;
    // A box's lines leave a tenth of its square empty above them: its ink stands that far in, less how far the faint
    // pass and the tilt take it.
    const box = design().iconInk!('box', 53, 1);
    expect(box.cy - box.h / 2).toBeGreaterThan(1.5);
    expect(box.cy - box.h / 2).toBeLessThan((5 * 53) / 48);
  });
});

describe('the ink of a box\'s text, as NodeCard hands it to the shell', () => {
  /** The tables of one face in a bundled WOFF 1.0 file, read the way scripts/gen-fonts.mjs reads them. */
  function fontTables(file: string): Record<string, Buffer> {
    const buf = fs.readFileSync(file);
    const tables: Record<string, Buffer> = {};
    for (let i = 0; i < buf.readUInt16BE(12); i++) {
      const at = 44 + i * 20;
      const offset = buf.readUInt32BE(at + 4);
      const compressed = buf.readUInt32BE(at + 8);
      const raw = buf.subarray(offset, offset + compressed);
      tables[buf.toString('latin1', at, at + 4)] = compressed < buf.readUInt32BE(at + 12) ? zlib.inflateSync(raw) : raw;
    }
    return tables;
  }
  /** Character to glyph, from a format 4 or 12 Unicode cmap. */
  function glyphs(cmap: Buffer): Map<number, number> {
    let best: {offset: number; format: number} | null = null;
    for (let i = 0; i < cmap.readUInt16BE(2); i++) {
      const platform = cmap.readUInt16BE(4 + i * 8);
      const offset = cmap.readUInt32BE(8 + i * 8);
      const format = cmap.readUInt16BE(offset);
      if ((platform === 0 || platform === 3) && (format === 12 || (format === 4 && best?.format !== 12))) best = {offset, format};
    }
    const map = new Map<number, number>();
    const o = best!.offset;
    if (best!.format === 4) {
      const segments = cmap.readUInt16BE(o + 6) / 2;
      const [ends, starts] = [o + 14, o + 16 + segments * 2];
      const [deltas, offsets] = [starts + segments * 2, starts + segments * 4];
      for (let s = 0; s < segments; s++) {
        const [start, end, delta, rangeOffset] = [cmap.readUInt16BE(starts + s * 2), cmap.readUInt16BE(ends + s * 2), cmap.readInt16BE(deltas + s * 2), cmap.readUInt16BE(offsets + s * 2)];
        for (let code = start; code <= end && code !== 0xffff; code++) {
          let glyph = (code + delta) & 0xffff;
          if (rangeOffset !== 0) {
            const listed = cmap.readUInt16BE(offsets + s * 2 + rangeOffset + (code - start) * 2);
            glyph = listed === 0 ? 0 : (listed + delta) & 0xffff;
          }
          if (glyph !== 0) map.set(code, glyph);
        }
      }
    } else {
      for (let g = 0; g < cmap.readUInt32BE(o + 12); g++) {
        const [start, end, glyph] = [cmap.readUInt32BE(o + 16 + g * 12), cmap.readUInt32BE(o + 20 + g * 12), cmap.readUInt32BE(o + 24 + g * 12)];
        for (let code = start; code <= end; code++) map.set(code, glyph + (code - start));
      }
    }
    return map;
  }

  it('reads how far the letters of every face reach, for every character text may use, from the font files', () => {
    const faces: Array<[FontName, string, number[]]> = [['shantell', 'shantell-sans', [700]], ['latin', 'anek-latin', [700]], ['heavy', 'anek-latin', [800]], ['mono', 'jetbrains-mono', [500, 700]]];
    expect(Object.keys(FACE_INK).sort()).toEqual(faces.map(([name]) => name).sort());
    for (const [name, pkg, weights] of faces) {
      const ink = FACE_INK[name];
      // How far below the baseline each character reaches, at the lowest of the weights; the letters not listed as low.
      const depth = new Map<string, number>();
      for (const weight of weights) {
        const files = ['latin', 'latin-ext'].map((subset) => `node_modules/@fontsource/${pkg}/files/${pkg}-${subset}-${weight}-normal.woff`).filter((file) => fs.existsSync(file)).map(fontTables);
        const head = files[0]!;
        const em = head.head!.readUInt16BE(18);
        expect(head.hhea!.readInt16BE(4) / em, `${name} ${weight} ascent`).toBe(ink.ascent);
        expect(-head.hhea!.readInt16BE(6) / em, `${name} ${weight} descent`).toBe(ink.descent);
        for (const char of DRAWABLE_CHARS) {
          const tables = files.find((t) => glyphs(t.cmap!).has(char.codePointAt(0)!));
          expect(tables, `${name} ${weight} draws ${char}`).toBeDefined();
          const glyph = glyphs(tables!.cmap!).get(char.codePointAt(0)!)!;
          const units = tables!.head!.readUInt16BE(18);
          const at = tables!.head!.readInt16BE(50) === 0 ? (g: number): number => tables!.loca!.readUInt16BE(g * 2) * 2 : (g: number): number => tables!.loca!.readUInt32BE(g * 4);
          if (at(glyph) === at(glyph + 1)) continue;
          const glyf = tables!.glyf!;
          const [xMin, yMin, xMax, yMax] = [2, 4, 6, 8].map((k) => glyf.readInt16BE(at(glyph) + k) / units) as [number, number, number, number];
          const advance = tables!.hmtx!.readUInt16BE(Math.min(glyph, tables!.hhea!.readUInt16BE(34) - 1) * 4) / units;
          expect(ink.top, `${name} ${weight}: ${char} up`).toBeGreaterThanOrEqual(yMax - 1e-9);
          expect(ink.bottom, `${name} ${weight}: ${char} down`).toBeGreaterThanOrEqual(-yMin - 1e-9);
          expect(ink.low[char] ?? ink.flat, `${name} ${weight}: ${char} down, as listed`).toBeGreaterThanOrEqual(-yMin - 1e-9);
          depth.set(char, Math.max(depth.get(char) ?? -Infinity, -yMin));
          expect(ink.left[char] ?? 0, `${name} ${weight}: ${char} left`).toBeGreaterThanOrEqual(-xMin - 1e-9);
          expect(ink.right[char] ?? 0, `${name} ${weight}: ${char} right`).toBeGreaterThanOrEqual(xMax - advance - 1e-9);
        }
      }
      // And not by much more: the letters not listed reach to within a thousandth of an em of `flat`, every one listed
      // to within one of its own depth, which is more than `flat`; the lowest of them is `bottom`.
      const unlisted = [...depth].filter(([char]) => ink.low[char] === undefined).map(([, d]) => d);
      expect(ink.flat - Math.max(...unlisted), name).toBeLessThan(0.001 + 1e-9);
      for (const [char, low] of Object.entries(ink.low)) {
        expect(low - depth.get(char)!, `${name}: ${char}`).toBeLessThan(0.001 + 1e-9);
        expect(low, `${name}: ${char}`).toBeGreaterThan(ink.flat);
      }
      expect(Math.max(...Object.values(ink.low)), name).toBe(ink.bottom);
    }
  });

  it('takes in a line\'s letters: their reach above its baseline and past its ends, as low as its lowest letter goes, and the browser\'s rounding', () => {
    // A handwritten label: line height 1.08 of the size it was fitted at, drawn up to 1.08 times that.
    const box = lineInk('jumpy q', 'shantell', 45.36, 248, 100, 42 * CARD.lineHeight);
    const baseline = 100 + (42 * CARD.lineHeight) / 2 + ((1.02 - 0.32) / 2) * 45.36;
    // Its lowest letters are the p and the y.
    expect(box.cy + box.h / 2).toBeCloseTo(baseline + 0.261 * 45.36 + INK_ROUNDING, 9);
    expect(box.cy - box.h / 2).toBeCloseTo(baseline - 1.016 * 45.36 - INK_ROUNDING, 9);
    const across = textWidth('jumpy q', 45.36, 'shantell');
    expect(box.cx - box.w / 2).toBeCloseTo((248 - across) / 2 - 0.035 * 45.36 - INK_ROUNDING, 9);
    expect(box.cx + box.w / 2).toBeCloseTo((248 + across) / 2 + 0.077 * 45.36 + INK_ROUNDING, 9);
    // A name with no letter that goes below the line ends just under its baseline, well above the bottom of its line.
    const name = lineInk('node-A-1', 'shantell', 26, 156, 100, 26 * CARD.lineHeight);
    const under = 100 + (26 * CARD.lineHeight) / 2 + ((1.02 - 0.32) / 2) * 26;
    expect(name.cy + name.h / 2).toBeCloseTo(under + FACE_INK.shantell.flat * 26 + INK_ROUNDING, 9);
    expect(name.cy + name.h / 2).toBeLessThan(100 + 26 * CARD.lineHeight);
    expect(lineInk('node-g-1', 'shantell', 26, 156, 100, 26 * CARD.lineHeight).h - name.h).toBeCloseTo((0.26 - FACE_INK.shantell.flat) * 26, 9);
  });
});

describe('the title of a sketch group', () => {
  const frame = {cx: 400, cy: 700, w: 520, h: 330};
  const titleStyle = (label: string): string => {
    const html = render(React.createElement(SketchGroupFrame, {box: frame, label, color: '#5A6670', glow: 0, dim: 0, appear: 1, seed: 1}));
    return new RegExp(`<div style="([^"]*)">${label.replace(/[()]/g, '\\$&')}</div>`).exec(html)![1]!;
  };
  const px = (style: string, name: string): number => Number(new RegExp(`(?:^|;)${name}:([\\d.]+)px`).exec(style)![1]);

  it('is handwritten where the layout measured it, no smaller than TYPE.small and no wider than its room', () => {
    for (const label of ['Host: your AI app', 'Server', 'Database', 'Region B', 'Payments team']) {
      const title = groupTitleBox(frame, label);
      // On a title tab (a look that fills its pictures) the handwriting may be a little smaller, to keep clear of its ends.
      const setting = theme.fills ? groupTab(frame, label).setting : sketchGroupTitle(frame, label);
      expect(setting.fontFamily, label).toBe(theme.display!.family);
      expect(setting.fontSize, label).toBeGreaterThanOrEqual(TYPE.small);
      expect(textWidth(label, setting.fontSize, 'shantell'), label).toBeLessThanOrEqual(title.w + 1e-9);
      const style = titleStyle(label);
      expect(frame.cx - frame.w / 2 + px(style, 'left'), label).toBeCloseTo(title.cx - title.w / 2);
      expect(frame.cy - frame.h / 2 + px(style, 'top'), label).toBeCloseTo(title.cy - title.h / 2);
      expect(px(style, 'height'), label).toBeCloseTo(title.h);
      expect(px(style, 'font-size'), label).toBeCloseTo(setting.fontSize);
    }
  });

  it('is written as the layout measured it when the handwriting would be smaller than TYPE.small: capitals such as "AWS"', () => {
    for (const label of ['AWS', 'MCP', 'DMZ', 'EMEA', 'WAN', 'VPN', 'GCP', 'EU']) {
      const title = groupTitleBox(frame, label);
      const setting = sketchGroupTitle(frame, label);
      expect(setting, label).toEqual({fontFamily: theme.fontMono, fontWeight: 700, fontSize: TYPE.small, letterSpacing: GROUP_TITLE_SPACING, textTransform: 'uppercase'});
      // That fills the room exactly.
      expect(textWidth(label.toUpperCase(), TYPE.small, 'mono') + Array.from(label).length * GROUP_TITLE_SPACING, label).toBeCloseTo(title.w);
      const style = titleStyle(label);
      expect(style, label).toContain('text-transform:uppercase');
      expect(px(style, 'font-size'), label).toBe(TYPE.small);
      expect(px(style, 'letter-spacing'), label).toBe(GROUP_TITLE_SPACING);
    }
  });
});

describe('the sketch arrowhead', () => {
  /** How far a point is past the line through `a` and `b`, on the side away from `c`: negative on `c`'s side. */
  const past = (p: Point, a: Point, b: Point, c: Point): number => {
    const [nx, ny] = [-(b.y - a.y), b.x - a.x];
    const length = Math.hypot(nx, ny);
    const side = ((p.x - a.x) * nx + (p.y - a.y) * ny) / length;
    return ((c.x - a.x) * nx + (c.y - a.y) * ny) / length > 0 ? -side : side;
  };

  it('keeps every stroke of a head, its round caps included, behind the back of the triangle the layout checks measure, and within headSideReach of its sides', () => {
    const width = theme.stroke.width;
    const size = headLength(width);
    // The stated reach: half the width, where the strokes meet at the point and along a side at the widest spread, and the bow.
    expect(headSideReach(width)).toBeCloseTo(width / 2 + 0.9, 9);
    for (const strokeWidth of [width, width * LIT_HEAD]) {
      // The black head, and the bolder one in a message's colour that goes over it while a message runs.
      const worst = {back: -Infinity, sides: -Infinity, seed: {back: -1, sides: -1}};
      for (let seed = 0; seed < 20000; seed++) {
        const tip = {x: 100 + 800 * unit(seed, 1), y: 400 + 900 * unit(seed, 2)};
        const angle = 360 * unit(seed, 3);
        const [point, left, right] = arrowHeadCorners(tip, angle, ARROW_HEAD);
        for (const {d} of barbs(tip, angle, size, seed, seed % 3, strokeWidth, width)) {
          // The whole stroke as drawn, every tenth of a pixel or so: its body and its round cap at each end, as discs.
          const n = d.match(/-?\d*\.?\d+/g)!.map(Number) as [number, number, number, number, number, number];
          for (let k = 0; k <= 160; k++) {
            const [t, u] = [k / 160, 1 - k / 160];
            const p = {x: u * u * n[0] + 2 * u * t * n[2] + t * t * n[4], y: u * u * n[1] + 2 * u * t * n[3] + t * t * n[5]};
            const back = past(p, left, right, point) + strokeWidth / 2;
            const sides = Math.max(past(p, point, left, right), past(p, point, right, left)) + strokeWidth / 2;
            if (back > worst.back) [worst.back, worst.seed.back] = [back, seed];
            if (sides > worst.sides) [worst.sides, worst.seed.sides] = [sides, seed];
          }
        }
      }
      expect(worst.back, `${strokeWidth} px, past the back at seed ${worst.seed.back}`).toBeLessThanOrEqual(0);
      expect(worst.sides, `${strokeWidth} px, past a side at seed ${worst.seed.sides}`).toBeLessThanOrEqual(headSideReach(strokeWidth));
      // And that is what the reach is: a head comes within a few hundredths of a pixel of it, and close to the back.
      expect(worst.sides).toBeGreaterThan(headSideReach(strokeWidth) - 0.15);
      expect(worst.back).toBeGreaterThan(-0.3);
    }
  });

  it('draws the bolder head over the black one, ending where it ends', () => {
    const width = theme.stroke.width;
    for (let seed = 0; seed < 500; seed++) {
      const tip = {x: 500, y: 900};
      const black = barbs(tip, 37, headLength(width), seed, 0, width, width);
      const lit = barbs(tip, 37, headLength(width), seed, 0, width * LIT_HEAD, width);
      black.forEach(({end}, index) => {
        const reach = (p: Point, w: number): number => Math.hypot(p.x - tip.x, p.y - tip.y) + w / 2;
        expect(reach(lit[index]!.end, width * LIT_HEAD)).toBeCloseTo(reach(end, width), 9);
      });
    }
  });
});

describe('the sketch header', () => {
  /**
   * The first design holds every title of the curriculum to 56 px or more (tests/scenes/chrome.test.ts), in Anek
   * Latin 800, whose capitals are 0.639 em tall. The handwriting's capitals are 0.700 em tall (both from the OS/2
   * tables of the bundled font files), so its letters are as tall as that at 56 x 0.639 / 0.700 = 51.1 px. Sizes in
   * the header are whole pixels, rounded down: 51 px is the handwriting's equal of the first design's floor. Its
   * small letters are then 26 px tall (an x-height of 0.509 em), and the title stays the largest text on the board.
   */
  const FLOOR = Math.floor((56 * 0.639) / 0.7);
  const curriculum = JSON.parse(fs.readFileSync('content/curriculum.json', 'utf8')) as {topics: Array<{title: string; kicker: string | null}>};

  it(`writes every title of the curriculum at ${FLOOR} px or more, at its episode number`, () => {
    expect(FLOOR).toBe(51);
    expect(curriculum.topics.length).toBeGreaterThan(100);
    curriculum.topics.forEach((topic, index) => {
      for (const language of ['en', 'hi', 'te'] as const) {
        const layout = sketchHeaderLayout({title: topic.title, kicker: topic.kicker, episode: index + 1, watermark: 'Akhilreddydanda', language});
        expect(layout.title.size, `#${index + 1} ${topic.title}`).toBeGreaterThanOrEqual(FLOOR);
      }
    });
  });
});

describe('the written pieces of the sketch design', () => {
  it('handwrites a text only where the handwriting fits its measured room at TYPE.small or more, never larger than it was measured', () => {
    for (const text of TEXTS) {
      for (const [size, font] of [[TYPE.small, 'mono'], [TYPE.technical, 'mono'], [TYPE.callout, 'latin']] as const) {
        const set = handSetting(text, size, font, 700);
        expect(set.size, text).toBeLessThanOrEqual(size);
        expect(textWidth(text, set.size, set.metrics), text).toBeLessThanOrEqual(textWidth(text, size, font) + 0.01);
        if (set.hand) expect(set.size, text).toBeGreaterThanOrEqual(HAND_LEAST);
        else expect(set, text).toMatchObject({size, metrics: font});
      }
    }
    // Capitals are wider in the handwriting than in the technical font: those few are written as they were measured.
    expect(handSetting('MCP', TYPE.small, 'mono', 700).hand).toBe(false);
    expect(handSetting('tools/list', TYPE.small, 'mono', 700).hand).toBe(true);
    // Rows that are shown together are set alike: one that cannot be handwritten keeps all of them as they were measured.
    expect(handSetting('tools', ROW_SIZE, 'mono', 500, ['tools', 'MCP']).hand).toBe(false);
  });

  const messageBox = (text: string): Box => {
    const layout = layoutDiagram({rows: [['a'], ['b']]}, STAGE);
    return messageLabelBox(route(layout.boxes.a!, layout.boxes.b!, layout.routeStyle), 0.5, text, STAGE);
  };

  it('draws the label of a message inside its box, its words in the handwriting where it fits', () => {
    const drawing = design();
    for (const text of TEXTS) {
      const box = messageBox(text);
      for (const frame of BOILS) {
        clock.frame = frame;
        const html = render(React.createElement('svg', null, React.createElement(drawing.MessageLabel, {box, text, color: theme.colors.pink, opacity: 1, seed: 7})));
        expect(html, text).toContain(`translate(${(box.cx - box.w / 2).toFixed(1)}, ${(box.cy - box.h / 2).toFixed(1)})`);
        expect(html, text).not.toMatch(/box-shadow|filter/);
        expect(reachPast(pathsIn(html), box.w, box.h), text).toBeLessThanOrEqual(0);
        const [line] = textsIn(html);
        expect(line!.text).toBe(text);
        expect(line!.size).toBeLessThanOrEqual(TYPE.technical);
        expectInside(line!, box.w, box.h, textWidth(text, TYPE.technical, 'mono'), text);
      }
    }
  });

  it('draws the label of an arrow inside its box', () => {
    const drawing = design();
    const layout = layoutDiagram({rows: [['a', 'b']]}, STAGE);
    const curve = route(layout.boxes.a!, layout.boxes.b!, layout.routeStyle);
    for (const text of TEXTS) {
      const box = edgeLabelBox(curve, text);
      const html = render(React.createElement('svg', null, React.createElement(drawing.ArrowLabel, {box, text, seed: 3})));
      expect(reachPast(pathsIn(html), box.w, box.h), text).toBeLessThanOrEqual(0);
      const [line] = textsIn(html);
      expect(line!.size).toBeLessThanOrEqual(TYPE.small);
      expectInside(line!, box.w, box.h, textWidth(text, TYPE.small, 'mono'), text);
    }
  });

  it('draws the label of a message in a sequence inside its pill, at every size the layout sets it', () => {
    const drawing = design();
    for (const size of [TYPE.small, 28, TYPE.technical]) {
      for (const h of [size + 11, size + 18]) {
        for (const text of TEXTS) {
          const box = {cx: 500, cy: 800, w: textWidth(text, size, 'mono') + size * 1.1, h};
          for (const fresh of [0, 1]) {
            const html = render(React.createElement('svg', null, React.createElement(drawing.SequenceLabel, {box, text, color: theme.colors.violet, fontSize: size, appear: 1, fresh, seed: 5})));
            expect(reachPast(pathsIn(html), box.w, box.h), `${text} at ${size}`).toBeLessThanOrEqual(0);
            const [line] = textsIn(html);
            expectInside(line!, box.w, box.h, textWidth(text, size, 'mono'), `${text} at ${size} in ${h}`);
          }
        }
      }
    }
    // A label set close to its pill's edges gets a thinner loop, or none, rather than a loop through its letters.
    const standard = labelLoop(48, 30);
    const thin = labelLoop(41, 30);
    expect(standard).not.toBeNull();
    expect(thin).not.toBeNull();
    expect(thin!.width).toBeLessThan(standard!.width);
    expect(labelLoop(36, 30)).toBeNull();
  });

  it('draws a badge inside the box the layout gives it on its card, in white handwriting on its colour', () => {
    const drawing = design();
    const card = {cx: 400, cy: 700, w: 248, h: 200};
    for (const text of TEXTS) {
      const absolute = badgeBox(text, card);
      const box = {...absolute, cx: absolute.cx - (card.cx - card.w / 2), cy: absolute.cy - (card.cy - card.h / 2)};
      for (const appear of [0.3, 1]) {
        const html = render(React.createElement(drawing.Badge, {box, text, color: theme.colors.green, appear, dim: 0, seed: 11}));
        expect(html, text).toContain(`left:${box.cx - box.w / 2}px;top:${box.cy - box.h / 2}px`);
        expect(html, text).not.toContain('box-shadow');
        expect(reachPast(pathsIn(html), box.w, box.h), text).toBeLessThanOrEqual(0);
        // It grows into place about its middle, never past full size.
        const grow = Number(/scale\(([\d.]+)\)/.exec(html)![1]);
        expect(grow).toBeLessThanOrEqual(1);
        const [line] = textsIn(html);
        expect(line!.size).toBeLessThanOrEqual(BADGE.fontSize);
        expectInside(line!, box.w, box.h, textWidth(text, BADGE.fontSize, 'mono'), text);
      }
    }
  });

  it('draws rows of stored data inside their boxes, and sets the rows of a box alike', () => {
    const drawing = design();
    const card = {cx: 400, cy: 700, w: 248, h: 200};
    const texts = ['tools', 'resources', 'prompts'];
    const local = (b: Box): Box => ({...b, cx: b.cx - (card.cx - card.w / 2), cy: b.cy - (card.cy - card.h / 2)});
    const rows = texts.map((text, index) => ({text, appear: 1, box: local(dataRowBox(card, text, index))}));
    const html = render(React.createElement(drawing.DataRows, {rows, texts, color: theme.colors.cyan, card: {w: card.w, h: card.h}, dim: 0, seed: 4}));
    expect(html).not.toContain('box-shadow');
    const groups = Array.from(html.matchAll(/<g transform="translate\(([-\d.]+), ([-\d.]+)\)"[^>]*>(.*?)<\/g>/g));
    expect(groups.length).toBe(rows.length);
    groups.forEach((group, index) => {
      const box = rows[index]!.box;
      expect(Number(group[1])).toBeCloseTo(box.cx - box.w / 2, 1);
      expect(Number(group[2])).toBeCloseTo(box.cy - box.h / 2, 1);
      expect(reachPast(pathsIn(group[3]!), box.w, box.h), texts[index]).toBeLessThanOrEqual(0);
      const [line] = textsIn(group[3]!);
      expectInside(line!, box.w, box.h, textWidth(texts[index]!, ROW_SIZE, 'mono'), texts[index]!);
    });
    // All three in one face: "prompts" is a little wider in the handwriting, so none of them is handwritten.
    expect(new Set(textsIn(html).map((line) => line.family)).size).toBe(1);
  });

  it('draws a tick or a cross inside the square it is given at every size it lands at', () => {
    const drawing = design();
    for (const type of ['ok', 'fail'] as const) {
      for (const strength of [0.2, 0.5, 0.8, 1]) {
        const size = markSize(strength);
        const box = {cx: -8, cy: 208, w: size, h: size};
        for (const frame of BOILS) {
          clock.frame = frame;
          const html = render(React.createElement(drawing.Mark, {type, strength, box, seed: 21}));
          expect(html).toContain(`left:${box.cx - size / 2}px;top:${box.cy - size / 2}px`);
          expect(html).not.toContain('box-shadow');
          expect(reachPast(pathsIn(html), size, size), `${type} ${strength}`).toBeLessThanOrEqual(0);
        }
      }
    }
  });

  it('draws a note inside the box the layout gives it, handwritten no wider and no larger than it was measured', () => {
    const drawing = design();
    const maxWidth = calloutMaxWidth(STAGE);
    for (const text of ['Single point of failure', 'Host to LLM: not defined by MCP', 'Server only sees tools/call', 'The model stays in the host', 'WWWWWWWWWWWWWWWWWWWW', 'ok']) {
      const anchor = {cx: 500, cy: 900, w: 248, h: 200};
      for (const box of [noteBox(text, anchor, STAGE), noteBox(text, undefined, STAGE)]) {
        const html = render(React.createElement(drawing.Note, {text, box, color: theme.colors.amber, appear: 1, maxWidth, seed: 9}));
        expect(html, text).toContain(`left:${box.cx - box.w / 2}px;top:${box.cy - box.h / 2}px;width:${box.w}px;height:${box.h}px`);
        expect(html, text).not.toContain('box-shadow');
        expect(reachPast(pathsIn(html), box.w, box.h), text).toBeLessThanOrEqual(0);
        const style = /<div style="([^"]*padding:[^"]*)">/.exec(html)![1]!;
        const size = Number(/font-size:([\d.]+)px/.exec(style)![1]);
        const family = /font-family:([^;]*)/.exec(style)![1]!.replace(/&quot;/g, '"');
        const measured = calloutFontSize(text, maxWidth);
        expect(size, text).toBeLessThanOrEqual(measured);
        if (family === theme.display!.family) {
          expect(size, text).toBeGreaterThanOrEqual(HAND_LEAST);
          expect(textWidth(text, size, 'shantell'), text).toBeLessThanOrEqual(Math.min(textWidth(text, measured, 'latin'), box.w - CALLOUT_CHROME) + 0.01);
          // One line of it fits the height too.
          expect(size * 1.15, text).toBeLessThanOrEqual(box.h);
        }
      }
    }
  });

  it('keeps every text it writes legible on what it is written on', () => {
    const channels = (hex: string): number[] => [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16) / 255);
    const luminance = (hex: string): number => {
      const [r, g, b] = channels(hex).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)) as [number, number, number];
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    const contrast = (a: string, b: string): number => {
      const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
      return (light + 0.05) / (dark + 0.05);
    };
    // Notes, message labels and their loops are written in their colour on clean board (`chip`), badges in white on
    // their colour, rows in ink on clean board, arrow labels in quiet grey on the board.
    for (const name of COLORS) {
      const color = theme.colors[name];
      expect(contrast(color, theme.chip), `${name} writing on clean board`).toBeGreaterThanOrEqual(4.5);
      expect(contrast(theme.onColor, color), `white on a ${name} badge`).toBeGreaterThanOrEqual(4.5);
    }
    expect(contrast(theme.text, theme.chip)).toBeGreaterThanOrEqual(7);
    expect(contrast(theme.textDim, theme.bg)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(theme.textCalm, theme.chip)).toBeGreaterThanOrEqual(4.5);
    // What each piece writes in is what this checks.
    const drawing = design();
    const svg = (element: React.ReactElement): string => render(React.createElement('svg', null, element));
    expect(textsIn(svg(React.createElement(drawing.ArrowLabel, {box: {cx: 100, cy: 100, w: 120, h: 42}, text: 'hello', seed: 1})))[0]).toBeDefined();
    expect(svg(React.createElement(drawing.ArrowLabel, {box: {cx: 100, cy: 100, w: 120, h: 42}, text: 'hello', seed: 1}))).toContain(`fill="${theme.textDim}"`);
    expect(svg(React.createElement(drawing.MessageLabel, {box: {cx: 100, cy: 100, w: 160, h: 48}, text: 'hello', color: theme.colors.amber, opacity: 1, seed: 1}))).toContain(`fill="${theme.colors.amber}"`);
    expect(render(React.createElement(drawing.Badge, {box: {cx: 100, cy: 100, w: 120, h: 39}, text: 'hello', color: theme.colors.amber, appear: 1, dim: 0, seed: 1}))).toContain(`fill="${theme.onColor}"`);
  });
});
