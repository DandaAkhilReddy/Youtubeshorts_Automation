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
import {estimateTiming} from '../../src/core/timing';
import {validateStoryboard} from '../../src/core/validate';
import {design} from '../../src/video/design';
import {sketchHeaderLayout} from '../../src/video/design/sketch/Header';
import {HAND_LEAST, handSetting} from '../../src/video/design/sketch/faces';
import {SketchGroupFrame, sketchGroupTitle} from '../../src/video/design/sketch/GroupFrame';
import {BOIL_FRAMES, boilOf, handDash, type Stroke} from '../../src/video/design/sketch/hand';
import {CLEAR, FIRST_PASS, FLICK_BEND, FLICK_GAP, OUTLINE_BAND, SECOND_LIT, SECOND_PASS, SketchShell, UNDERLINE, flickStrokes, keepOut, shellStrokes, underlineAt, underlineBox, washPatch} from '../../src/video/design/sketch/Shell';
import {LIT_HEAD, barbs, headLength, headSideReach} from '../../src/video/design/sketch/Wire';
import {labelLoop} from '../../src/video/design/sketch/Writing';
import type {CardShellProps} from '../../src/video/design/types';
import {BADGE, CARD, ROW_SIZE, badgeBox, cardIconSize, fitCardText, markSize} from '../../src/video/kit/card';
import {arrowHeadCorners, route, type Box, type Point} from '../../src/video/kit/geometry';
import {FACE_INK, INK_ROUNDING, NodeCard, labelSetting, lineInk, nodeCardText} from '../../src/video/kit/NodeCard';
import {seedOf, unit} from '../../src/video/kit/seed';
import {CALLOUT_CHROME, calloutFontSize, calloutMaxWidth, textWidth, type FontName} from '../../src/video/kit/text';
import {ARROW_HEAD, GROUP_TITLE_SPACING, dataRowBox, edgeLabelBox, groupTitleBox, layoutDiagram, messageLabelBox, nodeTexts, noteBox} from '../../src/video/scenes/diagram/layout';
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

  /** A box as a layout makes it, the text in it as NodeCard (or LaneLabel) hands it to the shell, and a seed. */
  type Case = {what: string; scene: string; w: number; h: number; scale: number; seed: number; text: CardShellProps['text']; label: string; sub?: string; labelMax?: number};

  /** What LaneLabel hands the shell for a lane without an icon: where its label stands, and no boxes of ink. */
  const laneText = (w: number, h: number, label: string, labelMax: number): CardShellProps['text'] => {
    const fitted = fitCardText(label, w, undefined, {labelMax}).label;
    const lines = fitted.lines.length * fitted.fontSize * CARD.lineHeight;
    return {top: (h - lines) / 2, bottom: (h + lines) / 2};
  };

  /** Every box the layouts make for the committed storyboards and the fixtures, with every text it shows, at the seed it is drawn with. */
  let layoutCases: Case[] | null = null;
  const LAYOUT_CASES_OF = (): Case[] => (layoutCases ??= collectLayoutCases());
  const collectLayoutCases = (): Case[] => {
    const files = [...fs.readdirSync('content/storyboards').map((file) => `content/storyboards/${file}`), ...fs.readdirSync('tests/fixtures').filter((file) => file.endsWith('.json')).map((file) => `tests/fixtures/${file}`)];
    const cases = new Map<string, Case>();
    const add = (file: string, scene: string, id: string, box: Box, scale: number, label: string, sub: string | undefined, labelMax: number, icon: boolean): void => {
      const what = `${id} "${label}${sub ? ` / ${sub}` : ''}" ${box.w.toFixed(0)}x${box.h.toFixed(0)}@${scale.toFixed(2)} in ${file}`;
      const text = icon ? nodeCardText({w: box.w, h: box.h, scale, label, sub, labelMax}).place : laneText(box.w, box.h, label, labelMax);
      cases.set(what, {what, scene, w: box.w, h: box.h, scale, seed: seedOf(id), text, label, sub, labelMax});
    };
    for (const file of files) {
      const storyboard = validateStoryboard(JSON.parse(fs.readFileSync(file, 'utf8'))).storyboard;
      if (!storyboard) continue;
      for (const {visual} of resolveStoryboard(storyboard, estimateTiming(storyboard, 'en'), {brand: DEFAULT_BRAND, episode: 1}).scenes) {
        if (visual.type === 'diagram') {
          const layout = layoutDiagram(visual, STAGE);
          for (const t of nodeTexts(visual)) if (layout.boxes[t.id]) add(file, 'diagram', t.id, layout.boxes[t.id]!, layout.scale, t.label, t.sub, layout.labelSize, true);
        } else if (visual.type === 'sequence') {
          const layout = layoutSequence(visual, STAGE);
          for (const actor of visual.actors) if (layout.boxes[actor.id]) add(file, 'sequence', actor.id, layout.boxes[actor.id]!, layout.cardScale, actor.label, undefined, layout.labelSize, true);
        } else if (visual.type === 'ring') {
          const layout = layoutRing(visual, STAGE);
          for (const node of visual.nodes) if (layout.nodes[node.id]) add(file, 'ring', node.id, layout.nodes[node.id]!, layout.cardScale, node.label, undefined, layout.labelSize, true);
        } else {
          const layout = layoutLog(visual, STAGE);
          visual.lanes.forEach((lane, index) => {
            if (layout.cards[index]) add(file, 'log', lane.id, layout.cards[index]!, layout.scale, lane.label, undefined, layout.labelSize, lane.kind !== undefined);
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
   * and with what a lane without an icon hands over, each at `seeds` seeds.
   */
  const sweep = (seeds: number, sizes: ReadonlyArray<readonly [number, number, number]> = SIZES): Case[] =>
    sizes.flatMap(([w, h, scale]) =>
      [
        ...CARD_TEXTS.filter(({label, sub}) => fitCardText(label, w, sub, {height: h}).fits).map(({label, sub}) => ({label, sub, text: nodeCardText({w, h, scale, label, sub}).place})),
        {label: 'Follower 2', sub: undefined, text: laneText(w, h, 'Follower 2', TYPE.label)},
      ].flatMap(({label, sub, text}) =>
        Array.from({length: seeds}, (_, k) => ({what: `${w}x${h}@${scale} "${label}${sub ? ` / ${sub}` : ''}"${text.ink ? '' : ' (no ink)'} #${k}`, scene: 'made up', w, h, scale, seed: Math.floor(unit(k + 1, 5) * 100000), text, label, sub})),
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

  it('scribbles the ring of a hit in a lane of its own, inside the outline: in the box\'s own colour it still reads as a ring', () => {
    // How much of the ring's length is drawn clear of both passes, by a pixel or more of clean board, on a box that
    // is not highlighted: its second pass as thin as it is at rest.
    const apart = (c: Case, boil: number): number => {
      const {strokes, border} = drawnOver(c, boil);
      const width = strokes[2]!.width;
      // The passes' points, in cells of 8 px, so that only those near a point of the ring are measured against it.
      const cells = new Map<string, Array<{p: Point; reach: number}>>();
      strokes.slice(0, 2).forEach(({d}, index) => {
        const reach = width / 2 + (border * (index === 0 ? FIRST_PASS.width : SECOND_PASS.width)) / 2 + 1;
        for (const p of sampleFine(d, 0.5)) {
          const key = `${Math.floor(p.x / 8)},${Math.floor(p.y / 8)}`;
          cells.set(key, [...(cells.get(key) ?? []), {p, reach}]);
        }
      });
      const clear = (p: Point): boolean => {
        for (let i = -1; i <= 1; i++) {
          for (let j = -1; j <= 1; j++) {
            for (const q of cells.get(`${Math.floor(p.x / 8) + i},${Math.floor(p.y / 8) + j}`) ?? []) if (Math.hypot(q.p.x - p.x, q.p.y - p.y) < q.reach) return false;
          }
        }
        return true;
      };
      const ring = sampleFine(strokes[2]!.d, 0.5);
      const shown = ring.map(clear);
      let all = 0;
      let apartLength = 0;
      for (let i = 1; i < ring.length; i++) {
        const length = Math.hypot(ring[i]!.x - ring[i - 1]!.x, ring[i]!.y - ring[i - 1]!.y);
        all += length;
        if (shown[i] && shown[i - 1]) apartLength += length;
      }
      return apartLength / all;
    };
    // Every actor of a sequence, whose ring is in its own colour: most of the loop shows on its own, all of its corners
    // and its sides; it eases out to the outline only where the icon or the text comes within reach, as they do on
    // "MCP Server", whose icon and two lines of label fill its card from 15 px below its top to 14 px above its bottom.
    const actors = LAYOUT_CASES_OF().filter((c) => c.scene === 'sequence');
    expect(actors.length).toBeGreaterThan(5);
    // (In the look the owner chose, whose outline ran along the very edge of the box, 57 to 85% of it did on the
    // actors of mcp-tool-call-flow, measured the same way at 6f0a81f.)
    const least = Math.min(...actors.flatMap((c) => BOILS.map((frame) => apart(c, boilOf(frame)))));
    expect(least).toBeGreaterThanOrEqual(0.55);
    // Over every box of the storyboards and fixtures, more of it than in that look (56% over the boxes of the five
    // storyboards).
    const shares = LAYOUT_CASES_OF().flatMap((c) => BOILS.map((frame) => apart(c, boilOf(frame))));
    expect(shares.reduce((sum, share) => sum + share, 0) / shares.length).toBeGreaterThanOrEqual(0.62);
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
            const ink = sampleFine(flick.d, 0.5);
            // It starts inside both loops of the outline and touches neither.
            for (const pass of passes) expect(around(pass.line!, ink[0]!), `${flick.name} of ${c.what} at ${frame}`).toBe(true);
            strokes.slice(0, 2).forEach((pass) => {
              const points = sampleFine(pass.d, 0.5);
              const gap = Math.min(...ink.map((p) => Math.min(...points.map((q) => Math.hypot(q.x - p.x, q.y - p.y))))) - flick.width / 2 - pass.width / 2;
              expect(gap, `${flick.name} and the ${pass.name} of ${c.what} at ${frame}`).toBeGreaterThanOrEqual(FLICK_GAP);
            });
          }
        }
      }
    }
    // Where a box's text leaves its corner free, as it nearly always does, all three are drawn.
    expect(drawn / asked).toBeGreaterThan(0.85);
    for (const c of LAYOUT_CASES_OF().filter((c) => c.text.ink && c.text.top > 25)) expect(drawnOver(c, 0).strokes.length, c.what).toBe(6);
  });

  it('is handed the boxes the ink of its icon and text reaches, where NodeCard draws them', () => {
    let checked = 0;
    for (const c of LAYOUT_CASES_OF()) {
      if (!c.text.ink) continue;
      // NodeCard's column, worked out again: the icon, the label's lines and the second line, 4 px apart, centred.
      const fitted = fitCardText(c.label, c.w, c.sub, {labelMax: c.labelMax, height: c.h});
      const icon = cardIconSize(c.h, fitted.height, c.scale);
      const setting = labelSetting(fitted.label.lines, fitted.label.fontSize);
      const face: FontName = theme.labelFace && setting.fontFamily === theme.labelFace.family ? theme.labelFace.metrics : 'latin';
      const line = fitted.label.fontSize * CARD.lineHeight;
      const column = fitted.height + (icon > 0 ? icon + 4 : 0) + (c.sub ? 4 : 0);
      let y = (c.h - column) / 2;
      expect(c.text.top, c.what).toBeCloseTo(y, 9);
      expect(c.text.bottom, c.what).toBeCloseTo(y + column, 9);
      const expected: Box[] = [];
      if (icon > 0) {
        expected.push({cx: c.w / 2, cy: y + icon / 2, w: icon, h: icon});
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
        // Each takes in the box its line is set in.
        expect(box.w, c.what).toBeGreaterThanOrEqual(index === 0 && icon > 0 ? icon : 0);
      });
      checked++;
    }
    expect(checked).toBeGreaterThan(100);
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
            const html = render(React.createElement(SketchShell, {w: box.w, h: box.h, scale: layout.scale, color: '#0B7A84', glowColor: '#1D7A33', glow: 1, pulse: 0, changed: 0, energy: 1, failed: 0, dim: 0, appear: 1, seed: seedOf(text.id), clip: undefined, text: {top: (box.h - column) / 2, bottom: below}, children: null}));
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
          expect(ink.left[char] ?? 0, `${name} ${weight}: ${char} left`).toBeGreaterThanOrEqual(-xMin - 1e-9);
          expect(ink.right[char] ?? 0, `${name} ${weight}: ${char} right`).toBeGreaterThanOrEqual(xMax - advance - 1e-9);
        }
      }
    }
  });

  it('takes in a line\'s box, its letters\' reach above, below and past its ends, and the browser\'s rounding', () => {
    // A handwritten label: line height 1.08 of the size it was fitted at, drawn up to 1.08 times that.
    const box = lineInk('jumpy q', 'shantell', 45.36, 248, 100, 42 * CARD.lineHeight);
    const baseline = 100 + (42 * CARD.lineHeight) / 2 + ((1.02 - 0.32) / 2) * 45.36;
    expect(box.cy + box.h / 2).toBeCloseTo(baseline + 0.269 * 45.36 + INK_ROUNDING, 9);
    expect(box.cy - box.h / 2).toBeCloseTo(baseline - 1.016 * 45.36 - INK_ROUNDING, 9);
    const across = textWidth('jumpy q', 45.36, 'shantell');
    expect(box.cx - box.w / 2).toBeCloseTo((248 - across) / 2 - 0.035 * 45.36 - INK_ROUNDING, 9);
    expect(box.cx + box.w / 2).toBeCloseTo((248 + across) / 2 + 0.077 * 45.36 + INK_ROUNDING, 9);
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
      const setting = sketchGroupTitle(frame, label);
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
        const layout = sketchHeaderLayout({title: topic.title, kicker: topic.kicker, episode: index + 1, watermark: 'agentchains.ai', language});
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
