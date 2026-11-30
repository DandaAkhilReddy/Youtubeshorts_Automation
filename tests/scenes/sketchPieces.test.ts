/**
 * The pieces the "sketch" design draws for the other kinds of scene (src/video/design/sketch/SequenceArrow.tsx,
 * Ring.tsx and Log.tsx): the cross where a failed message stopped, the keys and the count of a hash ring, and the
 * tape, cells, lost copies, commit marker and read pointers of a log. These tests render each piece as it is drawn
 * and hold every stroke, patch and letter to the box the scene hands it, check that its words are handwritten only
 * where they fit as the layout measured them, and that nothing casts a shadow, glows or is set in the first
 * design's chips.
 */
import fs from 'node:fs';
import zlib from 'node:zlib';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {afterAll, beforeAll, beforeEach, describe, expect, it, vi} from 'vitest';
import {DEFAULT_BRAND} from '../../src/core/brand';
import {resolveStoryboard, type ResolvedLog, type ResolvedRing} from '../../src/core/resolve';
import {estimateTiming} from '../../src/core/timing';
import {validateStoryboard} from '../../src/core/validate';
import {design} from '../../src/video/design';
import {HAND_LEAST, INK_REACH, handAlike, handInRoom, handSetting, inkReach} from '../../src/video/design/sketch/faces';
import {BOIL_FRAMES} from '../../src/video/design/sketch/hand';
import {ENTRY_WASH, loopAround} from '../../src/video/design/sketch/Log';
import {KEY_LIT, KEY_LOOP, keyCorner, keyLoop, keyPlace, keyUnderline, tallySetting} from '../../src/video/design/sketch/Ring';
import {cornerRadius, wordsReach} from '../../src/video/design/sketch/Writing';
import type {Box, Point} from '../../src/video/kit/geometry';
import {unit} from '../../src/video/kit/seed';
import {METRIC_CHARS} from '../../src/video/kit/metrics.gen';
import {textWidth, type FontName} from '../../src/video/kit/text';
import {DiagramScene} from '../../src/video/scenes/diagram/DiagramScene';
import {alikeTexts, alikeTextsOverRuns} from '../../src/video/scenes/alike';
import {samePicture} from '../../src/video/scenes/carry';
import {LaneLabel} from '../../src/video/scenes/log/LaneLabel';
import {INDEX_LINE_HEIGHT, MARKER_HALF, layoutLog} from '../../src/video/scenes/log/layout';
import {LogScene} from '../../src/video/scenes/log/LogScene';
import {computeLogState, type CellState} from '../../src/video/scenes/log/state';
import {HUB, layoutRing} from '../../src/video/scenes/ring/layout';
import {RingScene} from '../../src/video/scenes/ring/RingScene';
import {playScene} from '../../src/video/scenes/play';
import {MARK_RADIUS} from '../../src/video/scenes/sequence/layout';
import {SequenceScene} from '../../src/video/scenes/sequence/SequenceScene';
import {CARRY_FRAMES} from '../../src/video/scenes/transition';
import {mix} from '../../src/video/templates/surfaces';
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
const svg = (element: React.ReactElement): string => render(React.createElement('svg', null, element));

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

/** How far the ink of these paths reaches past the box (x0, y0)..(x1, y1), round caps included; at most 0 when all of it is inside. */
const reachPast = (paths: readonly Drawn[], x1: number, y1: number, x0 = 0, y0 = 0): number =>
  Math.max(-Infinity, ...paths.flatMap(({d, width}) => samplePath(d).map((p) => Math.max(x0 - p.x, p.x - x1, y0 - p.y, p.y - y1) + width / 2)));

type Written = {text: string; family: string; size: number; x: number; y: number; fill: string; tracking: number};

/** Every line of SVG text without inner elements in some markup. */
const textsIn = (html: string): Written[] =>
  Array.from(html.matchAll(/<text ([^>]*)>([^<]*)<\/text>/g), (match) => {
    const attrs = match[1]!;
    const attr = (name: string): string => new RegExp(`\\b${name}="([^"]*)"`).exec(attrs)?.[1] ?? '';
    return {
      text: match[2]!.replace(/&amp;/g, '&').replace(/&#x27;/g, "'").replace(/&quot;/g, '"'),
      family: attr('font-family').replace(/&quot;/g, '"'),
      size: Number(attr('font-size')),
      x: Number(attr('x')),
      y: Number(attr('y')),
      fill: attr('fill'),
      tracking: Number(attr('letter-spacing') || 0),
    };
  });

/** The metrics a face is measured with. */
const metricsOf = (family: string): FontName => (family === theme.display?.family ? theme.display.metrics : family === theme.fontMono ? 'mono' : 'latin');

/** The ink box of a line of text centred at its x: as wide as it is set, as tall as its letters can reach in its face. */
const inkBox = (line: Written): {x0: number; x1: number; y0: number; y1: number} => {
  const width = textWidth(line.text, line.size, metricsOf(line.family)) + line.tracking * Math.max(0, Array.from(line.text).length - 1);
  const reach = inkReach([line.text], metricsOf(line.family));
  return {x0: line.x - width / 2, x1: line.x + width / 2, y0: line.y - reach.up * line.size, y1: line.y + reach.down * line.size};
};

/** Whether all of the ink of a line of text centred at its x is inside the box w x h, and no wider than `room`. */
function expectInside(line: Written, w: number, h: number, room: number, what: string): void {
  const ink = inkBox(line);
  expect(ink.x1 - ink.x0, `${what}: width`).toBeLessThanOrEqual(room + 0.01);
  expect(ink.x0, `${what}: left`).toBeGreaterThanOrEqual(-0.01);
  expect(ink.x1, `${what}: right`).toBeLessThanOrEqual(w + 0.01);
  expect(ink.y0, `${what}: top`).toBeGreaterThanOrEqual(0);
  expect(ink.y1, `${what}: bottom`).toBeLessThanOrEqual(h);
}

/** Whether the strokes of some paths keep a pixel clear of a line of text's ink, wherever it can reach. */
function expectClear(paths: readonly Drawn[], line: Written, what: string): void {
  const ink = inkBox(line);
  for (const {d, width} of paths.filter((path) => path.width > 0)) {
    for (const p of samplePath(d)) {
      const gap = Math.max(ink.x0 - p.x, p.x - ink.x1, ink.y0 - p.y, p.y - ink.y1) - width / 2;
      expect(gap, `${what}: a stroke at (${p.x.toFixed(1)}, ${p.y.toFixed(1)})`).toBeGreaterThanOrEqual(1 - 1e-9);
    }
  }
}

/** How far a point is outside a rounded rectangle (negative inside it). */
function outsideRounded(p: Point, x0: number, y0: number, x1: number, y1: number, r: number): number {
  const cx = Math.min(Math.max(p.x, x0 + r), x1 - r);
  const cy = Math.min(Math.max(p.y, y0 + r), y1 - r);
  const inCore = p.x >= x0 + r && p.x <= x1 - r ? Math.max(y0 - p.y, p.y - y1) : p.y >= y0 + r && p.y <= y1 - r ? Math.max(x0 - p.x, p.x - x1) : Math.hypot(p.x - cx, p.y - cy) - r;
  return inCore;
}

// ---------------------------------------------------------------------------
// The bounds of every character of the bundled faces, read from their font files, to hold INK_REACH to them.
// ---------------------------------------------------------------------------

/** The highest and lowest ink, in em, of the characters on-screen text may use, in one bundled face: plain ASCII, and the rest. */
function fontReach(pkg: string, weight: number): {ascii: {up: number; down: number}; other: {up: number; down: number}} {
  const buf = fs.readFileSync(`node_modules/@fontsource/${pkg}/files/${pkg}-latin-${weight}-normal.woff`);
  const tables: Record<string, Buffer> = {};
  for (let i = 0; i < buf.readUInt16BE(12); i++) {
    const at = 44 + i * 20;
    const offset = buf.readUInt32BE(at + 4);
    const length = buf.readUInt32BE(at + 8);
    const raw = buf.subarray(offset, offset + length);
    tables[buf.toString('latin1', at, at + 4)] = length < buf.readUInt32BE(at + 12) ? zlib.inflateSync(raw) : raw;
  }
  const head = tables.head!;
  const cmap = tables.cmap!;
  const unitsPerEm = head.readUInt16BE(18);
  const longOffsets = head.readInt16BE(50) === 1;
  let sub = -1;
  for (let i = 0; i < cmap.readUInt16BE(2); i++) if (cmap.readUInt16BE(4 + i * 8) === 3 && cmap.readUInt16BE(6 + i * 8) === 1) sub = cmap.readUInt32BE(8 + i * 8);
  const segments = cmap.readUInt16BE(sub + 6) / 2;
  const ends = sub + 14;
  const starts = ends + 2 * segments + 2;
  const deltas = starts + 2 * segments;
  const ranges = deltas + 2 * segments;
  const glyphOf = (code: number): number => {
    for (let s = 0; s < segments; s++) {
      if (code > cmap.readUInt16BE(ends + 2 * s)) continue;
      const start = cmap.readUInt16BE(starts + 2 * s);
      if (code < start) return 0;
      const delta = cmap.readInt16BE(deltas + 2 * s);
      const range = cmap.readUInt16BE(ranges + 2 * s);
      if (range === 0) return (code + delta) & 0xffff;
      const glyph = cmap.readUInt16BE(ranges + 2 * s + range + 2 * (code - start));
      return glyph === 0 ? 0 : (glyph + delta) & 0xffff;
    }
    return 0;
  };
  const offsetOf = (glyph: number): number => (longOffsets ? tables.loca!.readUInt32BE(4 * glyph) : tables.loca!.readUInt16BE(2 * glyph) * 2);
  const reach = {ascii: {up: 0, down: 0}, other: {up: 0, down: 0}};
  for (const char of METRIC_CHARS) {
    const code = char.codePointAt(0)!;
    const glyph = glyphOf(code);
    const at = offsetOf(glyph);
    if (glyph === 0 || offsetOf(glyph + 1) === at) continue;
    const kind = code >= 0x20 && code <= 0x7e ? reach.ascii : reach.other;
    kind.up = Math.max(kind.up, tables.glyf!.readInt16BE(at + 8) / unitsPerEm);
    kind.down = Math.max(kind.down, -tables.glyf!.readInt16BE(at + 4) / unitsPerEm);
  }
  return reach;
}

/** The width, height and position of the first absolutely placed SVG in some markup. */
const placed = (html: string): {left: number; top: number; w: number; h: number} => {
  const match = /<svg width="([\d.]+)" height="([\d.]+)" viewBox="0 0 [\d.]+ [\d.]+" style="position:absolute;left:(-?[\d.]+)px;top:(-?[\d.]+)px/.exec(html)!;
  return {w: Number(match[1]), h: Number(match[2]), left: Number(match[3]), top: Number(match[4])};
};

/** Every SVG an HTML piece draws, with the box it is placed at and what is drawn in it. */
const svgsIn = (html: string): Array<{left: number; top: number; w: number; h: number; inner: string}> =>
  Array.from(html.matchAll(/<svg width="([\d.]+)" height="([\d.]+)" viewBox="0 0 [\d.]+ [\d.]+" style="position:absolute;left:(-?[\d.]+)px;top:(-?[\d.]+)px[^"]*">(.*?)<\/svg>/g), (match) => ({
    w: Number(match[1]),
    h: Number(match[2]),
    left: Number(match[3]),
    top: Number(match[4]),
    inner: match[5]!,
  }));

/** No shadow, glow or blur: nothing on the board lifts off it or lights up. */
const expectFlat = (html: string, what: string): void => {
  expect(html, what).not.toMatch(/box-shadow|text-shadow|blur\(|drop-shadow/);
};

const channels = (hex: string): number[] => [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16) / 255);
const luminance = (hex: string): number => {
  const [r, g, b] = channels(hex).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a: string, b: string): number => {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (light + 0.05) / (dark + 0.05);
};

const COLORS = ['cyan', 'violet', 'amber', 'green', 'red', 'pink', 'blue', 'slate'] as const;

// ---------------------------------------------------------------------------
// The scenes of the fixtures, as the layouts and the state functions place them.
// ---------------------------------------------------------------------------

type Scene = ReturnType<typeof resolveStoryboard>['scenes'][number];
// The storyboards among them: tests/fixtures/measured holds the caption widths measured in Chrome.
const FIXTURES = fs.readdirSync('tests/fixtures').filter((file) => file.endsWith('.json')).map((file) => `tests/fixtures/${file}`);
const scenesOf = (file: string): Scene[] => {
  const storyboard = validateStoryboard(JSON.parse(fs.readFileSync(file, 'utf8'))).storyboard!;
  return resolveStoryboard(storyboard, estimateTiming(storyboard, 'en'), {brand: {...DEFAULT_BRAND, template: 'sketch'}, episode: 1}).scenes;
};
const ALL_SCENES = FIXTURES.flatMap(scenesOf);
const LOGS = ALL_SCENES.flatMap((scene) => (scene.visual.type === 'log' ? [{scene, visual: scene.visual}] : []));
const RINGS = ALL_SCENES.flatMap((scene) => (scene.visual.type === 'ring' ? [{scene, visual: scene.visual}] : []));

const entriesOf = (visual: ResolvedLog): string[] => [...new Set(visual.steps.flatMap((step) => (step.do === 'append' ? [step.text] : [])))];
const keysOf = (visual: ResolvedRing): string[] => (visual.keys ?? []).map((key) => key.label);

describe('the cross of a failed message in a sketch sequence', () => {
  it('is drawn inside the square the layout leaves at the end of the line, at every weight a sequence is drawn at', () => {
    const drawing = design();
    for (const weight of [0.82, 0.85, 0.91, 1, 1.26, 1.4]) {
      const size = 2 * MARK_RADIUS * weight;
      const box = {cx: 512.3, cy: 873.7, w: size, h: size};
      for (const head of [0.05, 0.3, 0.6, 1]) {
        for (let seed = 0; seed < 40; seed++) {
          for (const frame of BOILS) {
            clock.frame = frame;
            const html = svg(React.createElement(drawing.FailMark, {box, color: theme.fail, head, impact: 1 - head, shake: 1, fresh: seed % 2, weight, seed: seed * 131}));
            const [x, y] = /translate\((-?[\d.]+), (-?[\d.]+)\)/.exec(html)!.slice(1).map(Number) as [number, number];
            expect(x).toBeCloseTo(box.cx - size / 2, 9);
            expect(y).toBeCloseTo(box.cy - size / 2, 9);
            // The ring and the strokes in the square's own coordinates, the shudder of the moment it lands not added.
            expect(reachPast(pathsIn(html), size, size), `weight ${weight}, head ${head}, #${seed}`).toBeLessThanOrEqual(0);
            expectFlat(html, 'cross');
            expect(html).not.toContain('<circle');
          }
        }
      }
    }
  });

  it('is not drawn before its message has stopped, and comes in as its ring and strokes are drawn', () => {
    const drawing = design();
    const box = {cx: 500, cy: 900, w: 28, h: 28};
    expect(svg(React.createElement(drawing.FailMark, {box, color: theme.fail, head: 0, impact: 0, shake: 0, fresh: 1, weight: 1, seed: 3}))).toBe('<svg></svg>');
    const early = svg(React.createElement(drawing.FailMark, {box, color: theme.fail, head: 0.3, impact: 0, shake: 0, fresh: 1, weight: 1, seed: 3}));
    const late = svg(React.createElement(drawing.FailMark, {box, color: theme.fail, head: 1, impact: 0, shake: 0, fresh: 1, weight: 1, seed: 3}));
    expect(early).toContain('stroke-dasharray');
    expect(late).not.toContain('stroke-dasharray');
    expect(pathsIn(late).length).toBe(4);
  });
});

describe('the keys of a sketch hash ring', () => {
  it('writes a key in its box, handwritten alike with the other keys of its ring or all as measured, its loop clear of the letters however lit', () => {
    const drawing = design();
    for (const {visual} of RINGS) {
      const layout = layoutRing(visual, STAGE);
      const texts = keysOf(visual);
      const sizes = new Set<string>();
      for (const key of visual.keys ?? []) {
        const box = layout.keys[key.id]!.pill;
        for (const energy of [0, 0.4, 1]) {
          for (const frame of BOILS) {
            clock.frame = frame;
            const html = render(React.createElement(drawing.KeyLabel, {box, text: key.label, texts, color: theme.colors.amber, ringColor: theme.colors.pink, energy, flash: energy, appear: 1, opacity: 1, fontSize: layout.keyFontSize, seed: 7}));
            const at = placed(html);
            expect(at).toEqual({left: box.cx - box.w / 2, top: box.cy - box.h / 2, w: box.w, h: box.h});
            expectFlat(html, key.label);
            expect(reachPast(pathsIn(html), box.w, box.h), key.label).toBeLessThanOrEqual(0);
            const [line] = textsIn(html);
            expect(line!.text).toBe(key.label);
            expect(line!.fill).toBe(theme.colors.amber);
            expect(line!.size).toBeLessThanOrEqual(layout.keyFontSize);
            if (line!.family === theme.display!.family) expect(line!.size).toBeGreaterThanOrEqual(HAND_LEAST);
            else expect(line!.size).toBe(layout.keyFontSize);
            expectInside(line!, box.w, box.h, textWidth(key.label, layout.keyFontSize, 'mono'), key.label);
            expectClear(pathsIn(html), line!, key.label);
            sizes.add(`${line!.family} ${line!.size}`);
          }
        }
      }
      // Every key of a ring in one face and at one size.
      expect(sizes.size, texts.join(' ')).toBe(1);
    }
  });

  it('keeps the loop of a key a pixel clear of any letter at its boldest, or leaves the loop out', () => {
    for (const fontSize of [TYPE.small, TYPE.technical]) {
      // The box the ring's layout gives a key at this size.
      const h = fontSize + 18;
      // Handwritten at the size it was measured at, and as measured in the technical font; plain and accented.
      for (const text of ['user:7', 'img:0042', '#[Q$]', 'Ärger:7']) {
        for (const set of [handSetting(text, fontSize, 'mono', 700), {family: theme.fontMono, weight: 700, metrics: 'mono' as const, size: fontSize, hand: false}]) {
          // How far the ink reaches from the middle of the box: from the handwriting's middle line, or centred on the ink of the technical font.
          const ink = inkReach([text], set.metrics);
          const reachOf = set.hand ? Math.max(ink.up - 0.25, ink.down + 0.25) * set.size : ((ink.up + ink.down) / 2) * set.size;
          expect(keyPlace(set, text).reach, `${text} in ${set.family}`).toBeCloseTo(reachOf, 9);
          const loop = keyLoop(h, set, text);
          const what = `${text} in ${set.family} at ${set.size}`;
          // Every key of plain characters gets a loop at either size the layout sets keys at, in either face, and it can go over bolder while lit.
          if (/^[\x20-\x7e]*$/.test(text)) expect(loop?.lit, what).toBe(KEY_LIT);
          if (!loop) continue;
          // Its reach at its boldest, in from the box's edge, against the room the highest and lowest letters leave.
          const style = loop.style;
          const reach = style.width / 2 + style.bow + style.jitter + 0.8 + style.width / 2 + style.bow + style.jitter + style.close + 0.8;
          expect(reach + 1, what).toBeLessThanOrEqual(h / 2 - reachOf + 1e-9);
        }
      }
    }
    // Handwritten at 30 px in its 48 px box, a key's loop can go over bolder while it is lit.
    const lit = keyLoop(48, handSetting('user:7', 30, 'mono', 700), 'user:7')!;
    expect(lit.lit).toBe(KEY_LIT);
    expect(lit.style.width).toBe(KEY_LOOP.width + KEY_LIT);
    expect(keyLoop(30, handSetting('user:7', 26, 'mono', 700), 'user:7')).toBeNull();
    // An accented capital in the handwriting reaches too high for any loop in the layout's boxes: such a key is underlined instead.
    for (const fontSize of [TYPE.small, TYPE.technical]) {
      const set = handSetting('Ärger:7', fontSize, 'mono', 700);
      expect(set.hand).toBe(true);
      expect(keyLoop(fontSize + 18, set, 'Ärger:7')).toBeNull();
      expect(keyUnderline(fontSize + 18, set, 'Ärger:7')).not.toBeNull();
    }
  });

  it('sets a key written as measured on the middle of its ink, and a handwritten one on the handwriting\'s middle line', () => {
    const drawing = design();
    const draw = (text: string, texts: string[], fontSize: number): Written =>
      textsIn(render(React.createElement(drawing.KeyLabel, {box: {cx: 300, cy: 700, w: 151, h: fontSize + 18}, text, texts, color: theme.colors.cyan, ringColor: theme.colors.pink, energy: 0, flash: 0, appear: 1, opacity: 1, fontSize, seed: 4})))[0]!;
    // As measured: its highest and lowest possible ink as far from the top of the box as from the bottom.
    const mono = draw('user:417', ['user:417', 'img:0042'], 26);
    expect(mono.family).toBe(theme.fontMono);
    const ink = inkBox(mono);
    expect(ink.y0).toBeCloseTo(44 - ink.y1, 9);
    // Handwritten: its middle line a quarter of its size above its baseline, in the middle of the box, as every written piece.
    const hand = draw('user:7', ['user:7', 'cart:3'], 30);
    expect(hand.family).toBe(theme.display!.family);
    expect(hand.y).toBeCloseTo(48 / 2 + 0.25 * hand.size, 9);
  });

  it('rounds a key\'s loop as far as its corners keep clear of the letters, whichever way each corner is drawn', () => {
    const drawing = design();
    // The tightest keys the layout makes: as measured at either size, and handwritten in a box no wider than one letter needs.
    const keys = [
      {text: 'user:417', texts: ['user:417', 'img:0042'], fontSize: 26},
      {text: 'cfg:prod', texts: ['cfg:prod', 'img:0042'], fontSize: 30},
      {text: 'user:7', texts: ['user:7'], fontSize: 30},
      {text: 'a', texts: ['a'], fontSize: 30},
      {text: 'key:4', texts: ['key:4'], fontSize: 26},
    ];
    let rounder = 0;
    for (const {text, texts, fontSize} of keys) {
      const box = {cx: 300, cy: 700, w: Math.round(textWidth(text, fontSize, 'mono') + 26), h: fontSize + 18};
      const set = handAlike(text, fontSize, 'mono', 700, texts);
      const loop = keyLoop(box.h, set, text)!;
      const corner = keyCorner(box.w, box.h, textWidth(text, set.size, set.metrics), keyPlace(set, text).reach, loop.style, box.h * 0.32);
      rounder += corner > cornerRadius(box.w, box.h, textWidth(text, set.size, set.metrics), keyPlace(set, text).reach, loop.style, box.h * 0.32) + 2 ? 1 : 0;
      for (let seed = 0; seed < 60; seed++) {
        for (const frame of BOILS) {
          clock.frame = frame;
          const html = render(React.createElement(drawing.KeyLabel, {box, text, texts, color: theme.colors.violet, ringColor: theme.colors.pink, energy: 1, flash: 1, appear: 1, opacity: 1, fontSize, seed: seed * 977}));
          const [line] = textsIn(html);
          expect(reachPast(pathsIn(html), box.w, box.h), `${text} #${seed}`).toBeLessThanOrEqual(0);
          expectClear(pathsIn(html), line!, `${text} #${seed}`);
        }
      }
    }
    // Rounder than the bound every written piece gives its loop's corners, on most of them.
    expect(rounder).toBeGreaterThanOrEqual(4);
  });

  it('shows every key of every ring, and when it lights up: a loop, or a line under it, gone over in the colour it lights up in', () => {
    const drawing = design();
    let keys = 0;
    for (const {scene, visual} of RINGS) {
      const layout = layoutRing(visual, STAGE);
      const texts = keysOf(visual);
      for (const key of visual.keys ?? []) {
        const box = layout.keys[key.id]!.pill;
        const draw = (energy: number, ringColor: string): string =>
          render(React.createElement(drawing.KeyLabel, {box, text: key.label, texts, color: theme.colors.amber, ringColor, energy, flash: energy, appear: 1, opacity: 1, fontSize: layout.keyFontSize, seed: 11}));
        const rest = draw(0, theme.colors.pink);
        const what = `${scene.id} ${key.label}`;
        // A stroke of its own colour round it or under it, besides the patch of clean board.
        expect(pathsIn(rest).filter((path) => path.width > 0).length, what).toBe(1);
        expect(rest, what).toContain(`stroke="${theme.colors.amber}"`);
        // Highlighted: gone over in the highlight's colour. Flashing in its own colour: gone over bolder.
        const highlighted = draw(1, theme.colors.pink);
        expect(highlighted, what).not.toBe(rest);
        expect(highlighted, what).toContain(`stroke="${theme.colors.pink}"`);
        const flashing = draw(1, theme.colors.amber);
        expect(flashing, what).not.toBe(rest);
        const width = (html: string): number => Math.max(...pathsIn(html).map((path) => path.width));
        expect(width(flashing), what).toBeGreaterThan(width(rest));
        keys++;
      }
    }
    // The rings of the fixtures, those whose keys are all written as measured among them.
    expect(RINGS.map(({scene}) => scene.id)).toEqual(expect.arrayContaining(['vnodes', 'cluster']));
    expect(keys).toBeGreaterThan(40);
  });

  it('underlines a key whose letters leave a loop no room, in its box and clear of its letters, and goes over the line when it lights up', () => {
    const drawing = design();
    for (const fontSize of [TYPE.small, TYPE.technical]) {
      const text = 'Ärger:7';
      const box = {cx: 300, cy: 700, w: Math.round(textWidth(text, fontSize, 'mono') + 26), h: fontSize + 18};
      const lines: string[] = [];
      for (const energy of [0, 0.5, 1]) {
        for (let seed = 0; seed < 20; seed++) {
          for (const frame of BOILS) {
            clock.frame = frame;
            const html = render(React.createElement(drawing.KeyLabel, {box, text, texts: [text, 'cart:3'], color: theme.colors.cyan, ringColor: theme.colors.pink, energy, flash: energy, appear: 1, opacity: 1, fontSize, seed: seed * 313}));
            const [line] = textsIn(html);
            expect(line!.family).toBe(theme.display!.family);
            const strokes = pathsIn(html).filter((path) => path.width > 0);
            expect(strokes.length).toBe(1);
            expect(reachPast(strokes, box.w, box.h), `${fontSize} #${seed}`).toBeLessThanOrEqual(0);
            expectClear(strokes, line!, `${fontSize} #${seed}`);
            // Under the words: all of it below their lowest possible ink.
            expect(Math.min(...samplePath(strokes[0]!.d).map((p) => p.y)) - strokes[0]!.width / 2).toBeGreaterThan(inkBox(line!).y1);
            if (seed === 0 && frame === 0) lines.push(html);
          }
        }
      }
      expect(new Set(lines).size, 'at rest, half lit and lit').toBe(3);
      expect(lines[2]).toContain(`stroke="${theme.colors.pink}"`);
    }
  });

  it('reckons with the highest and the lowest ink of the faces, as their font files have it', () => {
    const hand = fontReach('shantell-sans', 700);
    const mono = fontReach('jetbrains-mono', 700);
    for (const [found, said] of [
      [hand.ascii, INK_REACH.hand],
      [mono.ascii, INK_REACH.mono],
      [hand.other, INK_REACH.accented.hand],
      [mono.other, INK_REACH.accented.mono],
    ] as const) {
      expect(found.up).toBeLessThanOrEqual(said.up);
      expect(found.down).toBeLessThanOrEqual(said.down);
      // And not by much more: the room left round a text is no larger than it needs to be.
      expect(said.up - found.up).toBeLessThan(0.02);
    }
    // A text beyond plain ASCII reaches higher.
    expect(inkReach(['user:7'], 'shantell')).toBe(INK_REACH.hand);
    expect(inkReach(['Ärger'], 'shantell')).toBe(INK_REACH.accented.hand);
    expect(inkReach(['x=1', 'Ärger'], 'mono')).toBe(INK_REACH.accented.mono);
  });

  it('shows a lit key by going over its loop in the colour it lights up in, not by growing', () => {
    const drawing = design();
    const box = {cx: 300, cy: 700, w: 134, h: 48};
    const rest = render(React.createElement(drawing.KeyLabel, {box, text: 'user:7', texts: ['user:7'], color: theme.colors.cyan, ringColor: theme.colors.pink, energy: 0, flash: 0, appear: 1, opacity: 1, fontSize: 30, seed: 4}));
    const lit = render(React.createElement(drawing.KeyLabel, {box, text: 'user:7', texts: ['user:7'], color: theme.colors.cyan, ringColor: theme.colors.pink, energy: 1, flash: 1, appear: 1, opacity: 1, fontSize: 30, seed: 4}));
    expect(placed(lit)).toEqual(placed(rest));
    expect(lit).not.toContain('scale(');
    expect(lit).toContain(`stroke="${theme.colors.pink}"`);
    expect(rest).toContain(`stroke="${theme.colors.cyan}"`);
    const width = (html: string): number => Math.max(...pathsIn(html).map((path) => path.width));
    expect(width(lit)).toBeGreaterThan(width(rest));
  });
});

describe('the count of moved keys in a sketch hash ring', () => {
  it('is written inside the middle of the ring that the layout keeps free for it, handwritten no larger than the first design sets it', () => {
    const drawing = design();
    for (const {visual} of RINGS) {
      const layout = layoutRing(visual, STAGE);
      const box = {cx: layout.centre.x, cy: layout.centre.y, ...HUB};
      const total = (visual.keys ?? []).length;
      for (let moved = 0; moved <= total; moved++) {
        for (const frame of BOILS) {
          clock.frame = frame;
          const html = render(React.createElement(drawing.Tally, {box, moved, total, color: theme.colors.green, appear: 1, seed: 5}));
          expectFlat(html, `${moved} / ${total}`);
          expect(placed(html)).toEqual({left: box.cx - box.w / 2, top: box.cy - box.h / 2, w: box.w, h: box.h});
          expect(reachPast(pathsIn(html), box.w, box.h), `${moved} / ${total}`).toBeLessThanOrEqual(0);
          const set = tallySetting(moved, total, box);
          expect(set.hand, `${moved} / ${total}`).toBe(true);
          expect(set.count).toBeLessThanOrEqual(62);
          expect(set.total).toBeLessThanOrEqual(42);
          expect(set.total).toBeGreaterThanOrEqual(HAND_LEAST);
          expect(set.words).toBeLessThanOrEqual(TYPE.small + 2);
          expect(set.words).toBeGreaterThanOrEqual(HAND_LEAST);
          // The count and its total on one line, the words under it: all inside the box, across and up and down.
          const first = /<text x="([\d.]+)" y="([\d.]+)"[^>]*><tspan font-size="([\d.]+)"[^>]*>(\d+)<\/tspan><tspan font-size="([\d.]+)">([^<]*)<\/tspan><\/text>/.exec(html)!;
          const [x, y, countSize] = [Number(first[1]), Number(first[2]), Number(first[3])];
          const across = textWidth(first[4]!, countSize, 'shantell') + textWidth(first[6]!.replace(/&#x27;/g, "'"), Number(first[5]), 'shantell');
          expect(first[4]).toBe(String(moved));
          expect(x).toBeGreaterThanOrEqual(0);
          expect(x + across).toBeLessThanOrEqual(box.w);
          expect(y - INK_REACH.hand.up * countSize).toBeGreaterThanOrEqual(0);
          const [words] = textsIn(html);
          expect(words!.text).toBe(moved === 1 ? 'key moved' : 'keys moved');
          expectInside(words!, box.w, box.h, box.w, words!.text);
          expect(words!.y - INK_REACH.hand.up * words!.size).toBeGreaterThan(y + INK_REACH.hand.down * countSize);
        }
      }
    }
  });

  it('keeps the middle of the ring free of keys, as the count needs', () => {
    for (const {visual} of RINGS) {
      const layout = layoutRing(visual, STAGE);
      for (const key of Object.values(layout.keys)) {
        const apart = Math.abs(key.pill.cx - layout.centre.x) >= (key.pill.w + HUB.w) / 2 || Math.abs(key.pill.cy - layout.centre.y) >= (key.pill.h + HUB.h) / 2;
        expect(apart).toBe(true);
      }
    }
  });
});

/** The props the log scene hands a cell, as it works them out. */
function cellProps(visual: ResolvedLog, lane: number, cell: CellState, overflow: number): React.ComponentProps<ReturnType<typeof design>['LogCell']> {
  const layout = layoutLog(visual, STAGE);
  const {width, height, radius, left, pitch} = layout.cell;
  return {
    box: {cx: left + (cell.index - 1) * pitch + width / 2, cy: layout.rowY[lane]!, w: width, h: height},
    radius,
    cell,
    type: {size: layout.entryFont, tracking: layout.entryTracking},
    texts: entriesOf(visual),
    warn: cell.index === layout.capacity ? overflow : 0,
    number: {size: layout.index.font, offset: layout.index.offset, pointed: cell.index === 2, color: theme.colors.amber},
    seed: Math.floor(unit(cell.index + 7 * lane, 3) * 100000),
  };
}

describe('the cells of a sketch log', () => {
  it('draws every cell of the fixtures, in every state it is in, inside the cell: its loop, dabs, strike and alarm', () => {
    const drawing = design();
    let entries = 0;
    let ghosts = 0;
    let warned = 0;
    for (const {scene, visual} of LOGS) {
      for (let frame = 0; frame < scene.durationInFrames; frame += 9) {
        const state = computeLogState(visual, frame, {entranceLead: 9});
        state.lanes.forEach((lane, index) => {
          for (const cell of lane.cells) {
            if (!cell.entry && !cell.ghost && cell.index !== visual.capacity && frame % 27 !== 0) continue;
            const props = cellProps(visual, index, cell, lane.overflow);
            clock.frame = frame;
            const html = render(React.createElement(drawing.LogCell, props));
            expectFlat(html, `${scene.id} ${frame}`);
            const [own] = svgsIn(html);
            expect(own, `${scene.id} ${frame}`).toMatchObject({left: props.box.cx - props.box.w / 2, top: props.box.cy - props.box.h / 2, w: props.box.w, h: props.box.h});
            expect(reachPast(pathsIn(own!.inner), props.box.w, props.box.h), `${scene.id} ${frame} cell ${cell.index}`).toBeLessThanOrEqual(0);
            // The loops drawn round what the cell holds; the empty cell's faint loop gives way under it.
            const loops = pathsIn(own!.inner.replace(new RegExp(`<path [^>]*stroke="${theme.neutral}"[^>]*></path>`, 'g'), ''));
            for (const line of textsIn(own!.inner)) {
              const measured = textWidth(line.text, props.type.size, 'mono') + props.type.tracking * (line.text.length - 1);
              expectInside(line, props.box.w, props.box.h, measured, `${scene.id} ${frame} ${line.text}`);
              // Its loop, the loop of an empty cell under it and the red loop of a refused append keep clear of it.
              if (!cell.ghost) expectClear(loops, line, `${scene.id} ${frame} ${line.text}`);
            }
            entries += cell.entry ? 1 : 0;
            ghosts += cell.ghost ? 1 : 0;
            warned += props.warn > 0.02 ? 1 : 0;
          }
        });
      }
    }
    // The fixtures hold entries, entries cut off and appends turned away.
    expect(entries).toBeGreaterThan(500);
    expect(ghosts).toBeGreaterThan(10);
    expect(warned).toBeGreaterThan(0);
  });

  it('writes the entries of a scene alike: handwritten at one size where all of them fit as measured, else all as measured', () => {
    for (const {visual} of LOGS) {
      const layout = layoutLog(visual, STAGE);
      const texts = entriesOf(visual);
      const settings = texts.map((text) => handAlike(text, layout.entryFont, 'mono', 700, texts));
      expect(new Set(settings.map((set) => `${set.family} ${set.size}`)).size, texts.join(' ')).toBe(1);
      for (const [index, set] of settings.entries()) {
        const text = texts[index]!;
        expect(set.size).toBeLessThanOrEqual(layout.entryFont);
        expect(textWidth(text, set.size, set.metrics)).toBeLessThanOrEqual(textWidth(text, layout.entryFont, 'mono') + 0.01);
        if (set.hand) expect(set.size).toBeGreaterThanOrEqual(HAND_LEAST);
        else expect(set).toMatchObject({size: layout.entryFont, metrics: 'mono'});
      }
    }
    // The crowded scenes of the fixtures set their entries below TYPE.small, which the handwriting never goes: as measured.
    const crowded = LOGS.filter(({visual}) => layoutLog(visual, STAGE).entryFont < HAND_LEAST);
    expect(crowded.length).toBeGreaterThan(0);
    for (const {visual} of crowded) expect(handAlike(entriesOf(visual)[0]!, layoutLog(visual, STAGE).entryFont, 'mono', 700, entriesOf(visual)).hand).toBe(false);
  });

  it('writes the number under a cell in the handwriting only at the size the layout sets it, when that is TYPE.small or more', () => {
    const drawing = design();
    for (const size of [22, 23, 25, 26, 28]) {
      const cell: CellState = {index: 8, appear: 1, entry: null, ghost: null, miss: 0};
      const box = {cx: 400, cy: 800, w: 75.3, h: 82.9};
      const html = render(React.createElement(drawing.LogCell, {box, radius: 12, cell, type: {size: 22, tracking: -0.4}, texts: [], warn: 0, number: {size, offset: 6, pointed: false, color: theme.colors.amber}, seed: 1}));
      const style = /<div style="([^"]*)">8<\/div>/.exec(html)![1]!.replace(/&quot;/g, '"');
      const family = /font-family:([^;]*)/.exec(style)![1]!;
      expect(Number(/font-size:([\d.]+)px/.exec(style)![1])).toBe(size);
      expect(family).toBe(size >= HAND_LEAST ? theme.display!.family : theme.fontMono);
      // It keeps the line height the layout measured the numbers with.
      expect(style).toContain(`line-height:${(size * INDEX_LINE_HEIGHT).toFixed(2)}px`);
      expect(style).toContain(`top:${box.cy + box.h / 2 + 6}px`);
      expect(handInRoom('8', size, box.w, 'mono', 500).hand).toBe(size >= HAND_LEAST);
    }
  });

  it('circles an entry only with a loop that keeps clear of the widest entry of its scene', () => {
    // "ord-1" as measured at 22 px with its letters drawn closer, in a crowded scene's 75 px cell: 5.4 px each side.
    const reach = wordsReach({...handSetting('ord-1', 22, 'mono', 700), size: 22}, ['ord-1']);
    expect(loopAround(75.3, 82.9, 64.4, reach, [{width: 2.4, bow: 0.6, jitter: 0.45, overshoot: 18, close: 0.4}])).toBeNull();
    const hair = loopAround(75.3, 82.9, 64.4, reach, [
      {width: 2.4, bow: 0.6, jitter: 0.45, overshoot: 18, close: 0.4},
      {width: 1.4, bow: 0.2, jitter: 0.2, overshoot: 12, close: 0.1},
    ]);
    expect(hair?.width).toBe(1.4);
  });

  it('crosses out a cell whose copy was lost inside the cell', () => {
    const drawing = design();
    for (const {visual} of LOGS) {
      const layout = layoutLog(visual, STAGE);
      const box = {cx: 500, cy: 800, w: layout.cell.width, h: layout.cell.height};
      for (const strength of [0.1, 0.5, 1]) {
        for (const frame of BOILS) {
          clock.frame = frame;
          const html = render(React.createElement(drawing.LogMiss, {box, radius: layout.cell.radius, strength, opacity: 1, seed: 9}));
          expectFlat(html, 'miss');
          const [own] = svgsIn(html);
          expect(own).toMatchObject({left: box.cx - box.w / 2, top: box.cy - box.h / 2, w: box.w, h: box.h});
          // The cross is drawn in a square in the middle of the cell: its paths are in that square's coordinates.
          const shift = /<g transform="translate\(([\d.]+), ([\d.]+)\)">(.*?)<\/g>/.exec(own!.inner)!;
          const [dx, dy] = [Number(shift[1]), Number(shift[2])];
          expect(reachPast(pathsIn(shift[3]!), box.w - dx, box.h - dy, -dx, -dy)).toBeLessThanOrEqual(0);
          expect(reachPast(pathsIn(own!.inner.replace(shift[0], '')), box.w, box.h)).toBeLessThanOrEqual(0);
        }
      }
    }
  });

  it('draws a lane\'s tape inside its rect, its loop out of the room of the cells', () => {
    const drawing = design();
    for (const {visual} of LOGS) {
      const layout = layoutLog(visual, STAGE);
      const width = layout.capacity * layout.cell.pitch - layout.cell.gap + 2 * layout.trackPad;
      const rect = {x: layout.cell.left - layout.trackPad, y: 600, width, height: layout.cell.height + 2 * layout.trackPad};
      for (const lit of [0, 1]) {
        const html = render(React.createElement(drawing.LogTape, {rect, pad: layout.trackPad, radius: layout.cell.radius + layout.trackPad, color: theme.colors.cyan, glowColor: theme.colors.amber, lit, seed: 2}));
        expectFlat(html, 'tape');
        expect(placed(html)).toEqual({left: rect.x, top: rect.y, w: rect.width, h: rect.height});
        const strokes = pathsIn(html).filter((path) => path.width > 0);
        expect(strokes.length).toBe(1);
        expect(reachPast(pathsIn(html), rect.width, rect.height)).toBeLessThanOrEqual(0);
        // The loop keeps out of the cells, which fill the tape but for its edge and have corners as round as theirs.
        const pad = layout.trackPad;
        for (const p of samplePath(strokes[0]!.d)) {
          expect(outsideRounded(p, pad, pad, rect.width - pad, rect.height - pad, layout.cell.radius) - strokes[0]!.width / 2, `(${p.x.toFixed(1)}, ${p.y.toFixed(1)})`).toBeGreaterThanOrEqual(0);
        }
      }
    }
  });
});

describe('the commit marker and the read pointers of a sketch log', () => {
  it('draws the commit line inside the line the layout gives it, and its name on a dab inside its chip', () => {
    const drawing = design();
    for (const {visual} of LOGS) {
      const layout = layoutLog(visual, STAGE);
      const {commit} = layout;
      const line = {x: 600 - MARKER_HALF, y: commit.top, width: 2 * MARKER_HALF, height: commit.bottom - commit.top};
      const chip = {x: 600 - commit.chipWidth / 2, y: commit.top - 4 - commit.chipHeight, width: commit.chipWidth, height: commit.chipHeight};
      for (const appear of [0.3, 1]) {
        for (const frame of BOILS) {
          clock.frame = frame;
          const html = render(React.createElement(drawing.CommitMarker, {line, chip, text: 'commit', fontSize: commit.font, pulse: 1 - appear, appear, seed: 4}));
          expectFlat(html, 'commit');
          expect(html).not.toContain('scale(');
          const [stroke, name] = svgsIn(html);
          expect(stroke).toMatchObject({left: line.x, top: line.y, w: line.width, h: line.height});
          expect(reachPast(pathsIn(stroke!.inner), line.width, line.height)).toBeLessThanOrEqual(0);
          expect(name).toMatchObject({left: chip.x, top: chip.y, w: chip.width, h: chip.height});
          expect(reachPast(pathsIn(name!.inner), chip.width, chip.height)).toBeLessThanOrEqual(0);
          const [words] = textsIn(name!.inner);
          expect(words!.fill).toBe(theme.onColor);
          expectInside(words!, chip.width, chip.height, textWidth('commit', commit.font, 'mono'), 'commit');
        }
      }
    }
  });

  it('draws a read pointer: its caret inside the caret\'s box under the cell, its name on a dab inside its chip', () => {
    const drawing = design();
    for (const {visual} of LOGS) {
      const {pointer} = layoutLog(visual, STAGE);
      const tip = {x: 420.5, y: 930.25};
      const chip = {cx: 431, w: pointer.chipWidth, h: pointer.chipHeight};
      for (const frame of BOILS) {
        clock.frame = frame;
        const html = render(React.createElement(drawing.ReadPointer, {tip, caret: pointer.caret, chip, text: 'read', fontSize: pointer.font, color: theme.colors.amber, appear: 1, pulse: 1, opacity: 1, seed: 6}));
        expectFlat(html, 'read');
        expect(html).not.toContain('scale(');
        const [caret, name] = svgsIn(html);
        expect(caret).toMatchObject({left: tip.x - pointer.caret, top: tip.y, w: 2 * pointer.caret, h: pointer.caret});
        expect(reachPast(pathsIn(caret!.inner), 2 * pointer.caret, pointer.caret)).toBeLessThanOrEqual(0);
        expect(name).toMatchObject({left: chip.cx - chip.w / 2, top: tip.y + pointer.caret - 1, w: chip.w, h: chip.h});
        expect(reachPast(pathsIn(name!.inner), chip.w, chip.h)).toBeLessThanOrEqual(0);
        const [words] = textsIn(name!.inner);
        expectInside(words!, chip.w, chip.h, textWidth('read', pointer.font, 'mono'), 'read');
      }
    }
  });
});

describe('a lane without an icon that is down, in the sketch look', () => {
  it('is crossed out by the scribble of its box alone: no cross and no halo round its name', () => {
    const box = {cx: 200, cy: 700, w: 220, h: 140};
    const html = render(React.createElement(LaneLabel, {box, id: 'audit', scale: 0.8, kind: null, label: 'audit-log', labelMax: 40, color: theme.colors.blue, appear: 1, failed: 1, shake: 0, glow: 0, glowColor: theme.colors.blue, pulse: 0}));
    expectFlat(html, 'lane');
    expect(html).toContain(`stroke="${theme.fail}"`);
    // One red scribble, from the box: no straight cross corner to corner.
    expect(html).not.toMatch(/d="M [\d.]+ [\d.]+ L [\d.]+ [\d.]+ M /);
    expect(html).toContain('audit-log');
  });
});

describe('the other scenes of the fixtures in the sketch look', () => {
  it('draw no chip, shadow or glow of the first design: every key, count, cell, marker and pointer is a piece of the design', () => {
    for (const scene of ALL_SCENES) {
      const v = scene.visual;
      if (v.type === 'diagram') continue;
      for (let frame = 0; frame < scene.durationInFrames; frame += 15) {
        clock.frame = frame;
        const element =
          v.type === 'sequence'
            ? React.createElement(SequenceScene, {visual: v, stage: STAGE, entranceLead: 9, sceneFrames: scene.durationInFrames})
            : v.type === 'ring'
              ? React.createElement(RingScene, {visual: v, stage: STAGE, entranceLead: 9, stripBusy: [[0, 60]]})
              : React.createElement(LogScene, {visual: v, stage: STAGE, entranceLead: 9, stripBusy: [[0, 60]]});
        const html = render(element);
        expectFlat(html, `${scene.id} ${frame}`);
        // The first design's chips: rounded boxes with a border of their own, and its gradient blocks.
        expect(html, `${scene.id} ${frame}`).not.toMatch(/border-radius:(999|10|14)px|linear-gradient|border:\d/);
      }
    }
  });

  it('leaves the diagrams of the fixtures as they were', () => {
    // A diagram scene draws none of these pieces; it is here so a change to them that reaches it is seen.
    const diagram = ALL_SCENES.find((scene) => scene.visual.type === 'diagram')!;
    clock.frame = 40;
    const v = diagram.visual;
    if (v.type !== 'diagram') throw new Error('no diagram');
    expectFlat(render(React.createElement(DiagramScene, {visual: v, stage: STAGE, entranceLead: 9, sceneFrames: diagram.durationInFrames, stripBusy: [[0, 60]]})), diagram.id);
  });
});

describe('what the sketch pieces of the other scenes write on', () => {
  it('keeps every text legible: colours on clean board or the board, ink on a dab of a colour, white on a colour', () => {
    for (const name of COLORS) {
      const color = theme.colors[name];
      // A key in its colour on clean board; the count in its colour on the board.
      expect(contrast(color, theme.chip), `${name} key`).toBeGreaterThanOrEqual(4.5);
      expect(contrast(color, theme.bg), `${name} count`).toBeGreaterThanOrEqual(4.5);
      // An entry in ink on a dab of its colour, also under the red of a refused append; white on a colour's dab.
      const dab = mix(theme.panel, color, ENTRY_WASH);
      expect(contrast(theme.text, dab), `ink on a ${name} entry`).toBeGreaterThanOrEqual(7);
      expect(contrast(theme.text, mix(dab, theme.fail, 0.3)), `ink on a refused ${name} entry`).toBeGreaterThanOrEqual(4.5);
      expect(contrast(theme.onColor, color), `white on ${name}`).toBeGreaterThanOrEqual(4.5);
    }
    expect(contrast(theme.onColor, mix(theme.ok, theme.fail, 0.3)), 'white on a refused committed entry').toBeGreaterThanOrEqual(4.5);
    // The count's total and words, and the numbers under the cells, in quiet grey on the board; ink on the board.
    expect(contrast(theme.textDim, theme.bg)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(theme.text, theme.chip)).toBeGreaterThanOrEqual(7);
    // What each piece writes in is what this checks.
    const drawing = design();
    const key = render(React.createElement(drawing.KeyLabel, {box: {cx: 100, cy: 100, w: 134, h: 48}, text: 'user:7', texts: ['user:7'], color: theme.colors.amber, ringColor: theme.colors.pink, energy: 1, flash: 1, appear: 1, opacity: 1, fontSize: 30, seed: 1}));
    expect(textsIn(key)[0]!.fill).toBe(theme.colors.amber);
    expect(key).toContain(`fill="${theme.chip}"`);
    const cell = (committed: number): string =>
      render(
        React.createElement(drawing.LogCell, {
          box: {cx: 100, cy: 100, w: 100, h: 110},
          radius: 16,
          cell: {index: 1, appear: 1, entry: {text: 'x=1', color: theme.colors.violet, appear: 1, flash: 0, committed}, ghost: null, miss: 0},
          type: {size: 40, tracking: 0},
          texts: ['x=1'],
          warn: 0,
          number: {size: 26, offset: 6, pointed: false, color: theme.colors.amber},
          seed: 1,
        }),
      );
    expect(cell(0)).toContain(`fill="${mix(theme.panel, theme.colors.violet, ENTRY_WASH)}"`);
    expect(textsIn(cell(0)).map((line) => line.fill)).toEqual([theme.text]);
    expect(textsIn(cell(1)).map((line) => line.fill)).toEqual([theme.text, theme.onColor]);
    expect(cell(1)).toContain(`fill="${theme.ok}"`);
  });

  it('comes out the same every time the same frame is drawn, and boils', () => {
    const drawing = design();
    const elements = [
      React.createElement('svg', null, React.createElement(drawing.FailMark, {box: {cx: 500, cy: 900, w: 28, h: 28}, color: theme.fail, head: 1, impact: 0, shake: 0, fresh: 1, weight: 1, seed: 3})),
      React.createElement(drawing.KeyLabel, {box: {cx: 100, cy: 100, w: 134, h: 48}, text: 'user:7', texts: ['user:7'], color: theme.colors.amber, ringColor: theme.colors.pink, energy: 0, flash: 0, appear: 1, opacity: 1, fontSize: 30, seed: 1}),
      React.createElement(drawing.Tally, {box: {cx: 500, cy: 900, ...HUB}, moved: 2, total: 6, color: theme.colors.cyan, appear: 1, seed: 2}),
      React.createElement(drawing.LogTape, {rect: {x: 300, y: 500, width: 700, height: 126}, pad: 8, radius: 24, color: theme.colors.cyan, glowColor: theme.colors.amber, lit: 0, seed: 5}),
      React.createElement(drawing.LogMiss, {box: {cx: 400, cy: 600, w: 100, h: 110}, radius: 16, strength: 1, opacity: 1, seed: 6}),
      React.createElement(drawing.CommitMarker, {line: {x: 600, y: 400, width: 5, height: 700}, chip: {x: 560, y: 356, width: 112, height: 37}, text: 'commit', fontSize: 24, pulse: 0, appear: 1, seed: 7}),
      React.createElement(drawing.ReadPointer, {tip: {x: 400, y: 900}, caret: 11, chip: {cx: 400, w: 84, h: 39}, text: 'read', fontSize: 26, color: theme.colors.amber, appear: 1, pulse: 0, opacity: 1, seed: 8}),
    ];
    for (const element of elements) {
      clock.frame = 17;
      const once = render(element);
      clock.frame = 17;
      expect(render(element)).toBe(once);
      clock.frame = 17 + BOIL_FRAMES;
      expect(render(element)).not.toBe(once);
    }
  });
});

/**
 * A log and a ring that are each carried on into a scene which adds one entry or key that is wide in the handwriting
 * (the probe the review of the second round found the cut with).
 */
const CARRIED = {
  schemaVersion: 1,
  topicId: 'carried-pieces',
  title: 'Carried Pieces',
  kicker: 'Probe',
  hook: 'Same picture, next scene',
  youtube: {en: {title: 'Carried pieces', description: 'A carried log and a carried ring.', tags: ['probe'], hashtags: ['#probe']}},
  scenes: [
    {
      id: 'log1',
      visual: {
        type: 'log',
        capacity: 5,
        lanes: [
          {id: 'lead', kind: 'database', label: 'leader'},
          {id: 'f1', kind: 'database', label: 'follower'},
        ],
        steps: [
          {at: '@start', do: 'append', lane: 'lead', text: 'x=1'},
          {at: 'two', do: 'append', lane: 'lead', text: 'y=2'},
          {at: 'copy', do: 'replicate', from: 'lead', to: ['f1']},
        ],
      },
      narration: {en: 'The leader starts with one entry. It writes {two}a second entry to its log, and then it {copy}copies both entries to the follower, which now holds the same two entries in the same order as the leader does.'},
    },
    {
      id: 'log2',
      visual: {
        type: 'log',
        capacity: 5,
        lanes: [
          {id: 'lead', kind: 'database', label: 'leader'},
          {id: 'f1', kind: 'database', label: 'follower'},
        ],
        steps: [
          {at: '@start', do: 'append', lane: 'lead', text: 'x=1'},
          {at: '@start', do: 'append', lane: 'lead', text: 'y=2'},
          {at: '@start', do: 'replicate', from: 'lead', to: ['f1']},
          {at: 'more', do: 'append', lane: 'lead', text: 'WWW'},
        ],
      },
      narration: {en: 'Both logs agree so far. Then a third write {more}arrives at the leader, and for a moment the follower is one entry behind it, until the next copy goes out and the two logs agree again.'},
    },
    {
      id: 'ring1',
      visual: {
        type: 'ring',
        nodes: [
          {id: 'a', label: 'node-A', pos: 10, color: 'cyan'},
          {id: 'b', label: 'node-B', pos: 130, color: 'violet'},
          {id: 'c', label: 'node-C', pos: 250, color: 'amber'},
        ],
        keys: [
          {id: 'k1', label: 'user:7', pos: 60},
          {id: 'k2', label: 'cart:3', pos: 190},
        ],
        steps: [
          {at: '@start', do: 'place', keys: ['k1', 'k2']},
          {at: 'hot', do: 'highlight', ids: ['k1'], color: 'pink'},
        ],
      },
      narration: {en: 'Now a hash ring with three nodes and two keys. Each key belongs to the next node clockwise from it. This {hot}key here belongs to node B, because node B is the first node after it.'},
    },
    {
      id: 'ring2',
      visual: {
        type: 'ring',
        nodes: [
          {id: 'a', label: 'node-A', pos: 10, color: 'cyan'},
          {id: 'b', label: 'node-B', pos: 130, color: 'violet'},
          {id: 'c', label: 'node-C', pos: 250, color: 'amber'},
        ],
        keys: [
          {id: 'k1', label: 'user:7', pos: 60},
          {id: 'k2', label: 'cart:3', pos: 190},
          {id: 'k3', label: 'WWWWWW', pos: 310},
        ],
        steps: [
          {at: '@start', do: 'place', keys: ['k1', 'k2']},
          {at: 'third', do: 'place', keys: ['k3']},
        ],
      },
      narration: {en: 'The same ring, the same two keys. Then a {third}third key drops onto the ring, and it walks clockwise to node A, the first node after it, while the other keys stay where they are.'},
    },
  ],
};

describe('a log or a ring carried on from one scene into the next, in the sketch look', () => {
  it('sets the entries or the keys of a picture alike over every scene that draws it', () => {
    const log = (texts: string[]): ResolvedLog => ({type: 'log', lanes: [{id: 'a', label: 'a'}], steps: texts.map((text, index) => ({frame: index, do: 'append', lane: 'a', text}))});
    const ring = (labels: string[]): ResolvedRing => ({
      type: 'ring',
      nodes: [
        {id: 'n1', label: 'n1', pos: 0},
        {id: 'n2', label: 'n2', pos: 180},
      ],
      keys: labels.map((label, index) => ({id: `k${index}`, label, pos: 20 + 40 * index})),
      steps: [],
    });
    const visuals = [log(['x=1', 'y=2']), log(['x=1', 'WWW', 'x=1']), ring(['user:7']), ring(['cart:3', 'user:7']), ring(['img:42']), log(['z=9'])];
    const run = (texts: string[], length: number): string[][] => Array.from({length}, () => texts);
    expect(alikeTextsOverRuns(visuals, [false, true, false, true, true, false])).toEqual([...run(['x=1', 'y=2', 'WWW'], 2), ...run(['user:7', 'cart:3', 'img:42'], 3), ['z=9']]);
    // Each scene on its own: its own texts, as a scene sets them when it is handed none.
    expect(alikeTextsOverRuns(visuals, visuals.map(() => false))).toEqual(visuals.map(alikeTexts));
    expect(alikeTexts({type: 'sequence', actors: [], messages: []})).toEqual([]);
  });

  it('writes every entry and key the two scenes share in the same face and at the same size on both sides of the cut', () => {
    const storyboard = validateStoryboard(CARRIED).storyboard!;
    const scenes = resolveStoryboard(storyboard, estimateTiming(storyboard, 'en'), {brand: {...DEFAULT_BRAND, template: 'sketch'}, episode: 1}).scenes;
    // As `Short` works them out: which scenes carry the picture on, and what each is handed to set alike.
    const carried = scenes.map((scene, index) => index > 0 && samePicture(scenes[index - 1]!.visual, scene.visual, STAGE));
    expect(scenes.filter((_, index) => carried[index]).map((scene) => scene.id)).toEqual(['log2', 'ring2']);
    const handed = alikeTextsOverRuns(
      scenes.map((scene) => scene.visual),
      carried,
    );
    /** How each text is written in these frames of a scene, drawn as `SceneVisual` draws it. */
    const settings = (index: number, frames: readonly number[], alike: readonly string[] | undefined): Map<string, Set<string>> => {
      const scene = scenes[index]!;
      const play = playScene(scene.visual, scene.durationInFrames, {isFirst: index === 0, isLast: index === scenes.length - 1, carried: carried[index]!});
      const found = new Map<string, Set<string>>();
      for (const frame of frames) {
        clock.frame = frame + play.early;
        const v = play.visual;
        const element =
          v.type === 'log'
            ? React.createElement(LogScene, {visual: v, stage: STAGE, entranceLead: play.entranceLead, alike})
            : v.type === 'ring'
              ? React.createElement(RingScene, {visual: v, stage: STAGE, entranceLead: play.entranceLead, alike})
              : null;
        for (const line of textsIn(render(element!))) {
          const seen = found.get(line.text) ?? new Set<string>();
          found.set(line.text, seen.add(`${line.family} at ${line.size}`));
        }
      }
      return found;
    };
    let shared = 0;
    let jumping = 0;
    carried.forEach((isCarried, index) => {
      if (!isCarried) return;
      const before = scenes[index - 1]!;
      // The scene before stays on for CARRY_FRAMES after its end, while this one dissolves in over it.
      const ending = Array.from({length: CARRY_FRAMES + 1}, (_, k) => before.durationInFrames - 1 + k);
      const opening = Array.from({length: CARRY_FRAMES + 1}, (_, k) => k);
      for (const way of ['handed', 'own'] as const) {
        const one = settings(index - 1, ending, way === 'handed' ? handed[index - 1] : undefined);
        const two = settings(index, opening, way === 'handed' ? handed[index] : undefined);
        for (const [text, setting] of one) {
          if (!two.has(text)) continue;
          const all = new Set([...setting, ...two.get(text)!]);
          if (way === 'own') jumping += all.size > 1 ? 1 : 0;
          else {
            expect([...all], `${before.id} into ${scenes[index]!.id}: ${text}`).toHaveLength(1);
            shared++;
          }
        }
      }
    });
    // x=1 and y=2 in the log, user:7 and cart:3 on the ring; each of them would change at the cut if each scene set only its own.
    expect(shared).toBe(4);
    expect(jumping).toBe(4);
  });
});
