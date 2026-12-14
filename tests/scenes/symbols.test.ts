/**
 * The symbols of the "sketch" design (src/video/design/sketch/symbols): a box of every kind but `box` is drawn as the
 * thing it is, inside the box the layout gave it. These tests render every symbol as NodeCard draws it, at the sizes
 * the layouts make, with texts that fill it every way a box's text can, in everything a box can be doing, and hold
 * every stroke, dot and patch it draws (transforms included) to the box and to the text: inside the box, and `CLEAR`
 * px of clean board from the ink of the label and the second line. So a symbol never moves an arrow's end, never
 * reaches a badge, a row, a mark or a neighbour, and never runs through a letter.
 */
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {beforeAll, describe, expect, it, vi} from 'vitest';
import {NODE_KINDS, type NodeKind} from '../../src/core/storyboard';
import {CLEAR} from '../../src/video/design/sketch/Shell';
import {symbolOf} from '../../src/video/design/sketch/symbols/kinds';
import {IDLE, type Activity} from '../../src/video/design/types';
import {fitCardText} from '../../src/video/kit/card';
import type {Box, Point} from '../../src/video/kit/geometry';
import {NodeCard, nodeCardText} from '../../src/video/kit/NodeCard';
import {seedOf} from '../../src/video/kit/seed';
import {COLOR_HEX, applyTemplate} from '../../src/video/theme';

const clock = vi.hoisted(() => ({frame: 0}));
vi.mock('remotion', async (importOriginal) => ({...(await importOriginal<typeof import('remotion')>()), useCurrentFrame: () => clock.frame}));

beforeAll(() => applyTemplate('sketch', 'short3'));

/** Boxes from the smallest a layout makes to the largest, video 1's on both stages among them. */
const SIZES = [
  [150, 96, 0.6],
  [176, 141, 0.7],
  [206, 137, 0.7],
  [220, 108, 0.55],
  [248, 200, 1],
  [264, 149, 0.76],
  [270, 149, 0.76],
  [264, 207, 1.06],
  [270, 212, 1.08],
  [310, 243, 1.24],
] as const;
const TEXTS = [{label: 'MCP'}, {label: 'Load Balancer'}, {label: 'Orders DB', sub: 'order 42'}, {label: 'WWWWWWWWWWWWWW'}, {label: 'You', sub: 'shop owner'}];
const BUSY: Activity = {...IDLE, busy: 1, sending: 1, receiving: 1, toward: {x: 1, y: 0}};
const ACTING: Activity[] = [
  IDLE,
  {...IDLE, sending: 1, toward: {x: 1, y: 0}},
  {...IDLE, waiting: 1, toward: {x: -1, y: 0}},
  {...IDLE, receiving: 1, toward: {x: 0, y: -1}},
  {...IDLE, happy: 1},
  {...IDLE, worried: 1},
  BUSY,
];

type Matrix = [number, number, number, number, number, number];
const IDENTITY: Matrix = [1, 0, 0, 1, 0, 0];
const multiply = (m: Matrix, n: Matrix): Matrix => [m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1], m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3], m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5]];
const apply = (m: Matrix, p: Point): Point => ({x: m[0] * p.x + m[2] * p.y + m[4], y: m[1] * p.x + m[3] * p.y + m[5]});

/** An SVG transform list as a matrix: translate, rotate (about a point) and scale, in the order written. */
function parseTransform(text: string): Matrix {
  let m = IDENTITY;
  for (const [, name, args] of text.matchAll(/(\w+)\(([^)]*)\)/g)) {
    const v = args!.split(/[ ,]+/).filter(Boolean).map(Number);
    if (name === 'translate') m = multiply(m, [1, 0, 0, 1, v[0]!, v[1] ?? 0]);
    else if (name === 'scale') m = multiply(m, [v[0]!, 0, 0, v[1] ?? v[0]!, 0, 0]);
    else if (name === 'rotate') {
      const a = (v[0]! * Math.PI) / 180;
      const [cx, cy] = [v[1] ?? 0, v[2] ?? 0];
      m = multiply(multiply(multiply(m, [1, 0, 0, 1, cx, cy]), [Math.cos(a), Math.sin(a), -Math.sin(a), Math.cos(a), 0, 0]), [1, 0, 0, 1, -cx, -cy]);
    }
  }
  return m;
}

/** Points along SVG path data of absolute M, L, Q, C and Z commands, a few tenths of a pixel apart at most. */
function samplePath(d: string): Point[] {
  const tokens = d.match(/[MLQCZ]|-?\d*\.?\d+(?:e-?\d+)?/gi) ?? [];
  const points: Point[] = [];
  let i = 0;
  let cur: Point = {x: 0, y: 0};
  let start = cur;
  let cmd = '';
  const num = (): number => Number(tokens[i++]);
  const steps = (...hull: Point[]): number => Math.max(2, Math.ceil(hull.slice(1).reduce((sum, p, k) => sum + Math.hypot(p.x - hull[k]!.x, p.y - hull[k]!.y), 0) / 0.4));
  while (i < tokens.length) {
    if (/^[MLQCZ]$/i.test(tokens[i]!)) cmd = tokens[i++]!.toUpperCase();
    if (cmd === 'M') {
      cur = {x: num(), y: num()};
      start = cur;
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
    } else if (cmd === 'Z') {
      points.push(start);
      cur = start;
      cmd = '';
    } else i++;
  }
  return points;
}

/** What a shape of the markup inks: its points in the box's coordinates, how wide its stroke is, and whether it is the wash. */
type Inked = {what: string; points: Point[]; half: number; stroked: boolean};

/** Every path, circle and ellipse of some SVG markup that is drawn (not one that only clips), with the transforms over it applied. */
function inkedIn(html: string): Inked[] {
  const out: Inked[] = [];
  const stack: Array<{matrix: Matrix; tag: string}> = [{matrix: IDENTITY, tag: 'root'}];
  let clipping = 0;
  for (const match of html.matchAll(/<(\/?)([a-zA-Z]+)([^>]*?)(\/?)>/g)) {
    const [, closing, tag, attrs, selfClosing] = match as unknown as [string, string, string, string, string];
    const top = stack[stack.length - 1]!;
    if (closing) {
      if (tag === 'clipPath') clipping--;
      if (stack.length > 1 && stack[stack.length - 1]!.tag === tag) stack.pop();
      continue;
    }
    const attr = (name: string): string | undefined => new RegExp(`\\b${name}="([^"]*)"`).exec(attrs)?.[1];
    if (tag === 'clipPath' && !selfClosing) clipping++;
    const matrix = attr('transform') ? multiply(top.matrix, parseTransform(attr('transform')!)) : top.matrix;
    if (!selfClosing && tag !== 'path' && tag !== 'circle' && tag !== 'ellipse') {
      stack.push({matrix, tag});
      continue;
    }
    if (clipping > 0 || (tag !== 'path' && tag !== 'circle' && tag !== 'ellipse')) continue;
    const stroke = attr('stroke');
    const stroked = stroke !== undefined && stroke !== 'none';
    const width = stroked ? Number(attr('stroke-width') ?? 1) : 0;
    let points: Point[];
    if (tag === 'path') points = samplePath(attr('d')!);
    else {
      const [cx, cy] = [Number(attr('cx')), Number(attr('cy'))];
      const [rx, ry] = tag === 'circle' ? [Number(attr('r')), Number(attr('r'))] : [Number(attr('rx')), Number(attr('ry'))];
      points = Array.from({length: 48}, (_, k) => ({x: cx + rx * Math.cos((k / 48) * 2 * Math.PI), y: cy + ry * Math.sin((k / 48) * 2 * Math.PI)}));
    }
    out.push({what: `${tag} ${(attr('d') ?? '').slice(0, 40)}`, points: points.map((p) => apply(matrix, p)), half: width / 2, stroked});
  }
  return out;
}

const distanceToBox = (p: Point, b: Box): number => Math.hypot(Math.max(b.cx - b.w / 2 - p.x, 0, p.x - b.cx - b.w / 2), Math.max(b.cy - b.h / 2 - p.y, 0, p.y - b.cy - b.h / 2));

/** Rounding of the numbers written into the markup (a tenth of a pixel) and of the sampling. */
const SLACK = 0.25;

describe('a symbol of the sketch design', () => {
  const kinds = NODE_KINDS.filter((kind) => symbolOf(kind) !== null);

  it('is drawn for every kind but box', () => {
    expect(kinds).toHaveLength(NODE_KINDS.length - 1);
    expect(symbolOf('box')).toBeNull();
  });

  it(`stays inside its box and ${CLEAR} px clear of its text, at every size, with every text, in everything it does`, async () => {
    let checked = 0;
    const failures: string[] = [];
    for (const kind of kinds) {
      for (const [w, h, scale] of SIZES) {
        for (const {label, sub} of TEXTS) {
          if (!fitCardText(label, w, sub, {height: h}).fits) continue;
          const text = nodeCardText({w, h, scale, label, sub, kind, seed: seedOf(kind)}).place;
          const words = text.ink.filter((box) => box.w > 0 && box.h > 0);
          const acting = kind === 'user' || kind === 'agent' ? ACTING : [IDLE, BUSY];
          for (const activity of acting) {
            for (const frame of [0, 37, 66]) {
              clock.frame = frame;
              const html = renderToStaticMarkup(
                React.createElement(NodeCard, {box: {cx: w / 2, cy: h / 2, w, h}, id: kind, scale, kind, label, sub, color: COLOR_HEX.blue, appear: 1, glow: 0, glowColor: COLOR_HEX.amber, pulse: 1, activity}),
              );
              const what = `${kind} ${w}x${h} "${label}${sub ? ` / ${sub}` : ''}" ${JSON.stringify(activity)} at ${frame}`;
              for (const shape of inkedIn(html)) {
                let edge = {by: Infinity, at: ''};
                let near = {by: Infinity, at: ''};
                for (const p of shape.points) {
                  const inside = Math.min(p.x, w - p.x, p.y, h - p.y) - shape.half;
                  const clear = shape.stroked ? Math.min(...words.map((box) => distanceToBox(p, box))) - shape.half : Infinity;
                  if (inside < edge.by) edge = {by: inside, at: `${p.x.toFixed(1)},${p.y.toFixed(1)}`};
                  if (clear < near.by) near = {by: clear, at: `${p.x.toFixed(1)},${p.y.toFixed(1)}`};
                }
                if (edge.by < -SLACK) failures.push(`${what}: ${shape.what}: leaves the box by ${(-edge.by).toFixed(2)} at ${edge.at}`);
                if (near.by < CLEAR - SLACK) failures.push(`${what}: ${shape.what}: ${near.by.toFixed(2)} from the text at ${near.at}`);
              }
              checked++;
            }
          }
        }
      }
    }
    expect(checked).toBeGreaterThan(1000);
    if (process.env.SYMBOLS_DUMP) (await import('node:fs')).writeFileSync(process.env.SYMBOLS_DUMP, failures.join('\n'));
    expect(failures.length, `${failures.length} shapes, the first: \n${failures.slice(0, 25).join('\n')}`).toBe(0);
  });

  it('comes out the same every time the same frame is drawn', () => {
    for (const kind of kinds) {
      clock.frame = 41;
      const draw = (): string => renderToStaticMarkup(React.createElement(NodeCard, {box: {cx: 135, cy: 106, w: 270, h: 212}, id: kind, scale: 1.08, kind: kind as NodeKind, label: 'Orders DB', sub: 'order 42', color: COLOR_HEX.blue, appear: 1, activity: BUSY}));
      expect(draw(), kind).toBe(draw());
    }
  });
});
