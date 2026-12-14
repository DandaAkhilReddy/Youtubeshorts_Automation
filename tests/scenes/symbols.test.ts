/**
 * The symbols of the "sketch" design (src/video/design/sketch/symbols): a box of every kind but `box` is drawn as the
 * thing it is, inside the box the layout gave it.
 *
 *  - Each kind draws its own symbol: the marker runs round that kind's outline, not round the plain box, the icon's
 *    square is left to the symbol, and no two kinds come out alike.
 *  - A person acts from the frame and from what its box is doing, which the diagram's state works out from the
 *    scene's messages, and from nothing else: any frame comes out the same whatever was worked out or drawn before
 *    it, and each drawing is held for two frames.
 *  - A symbol never draws outside its rectangle. Every symbol is rendered as NodeCard draws it, at the sizes the
 *    layouts make, with texts that fill it every way a box's text can, in everything a box can be doing, and every
 *    stroke, dot and patch it draws (transforms included) is held inside the box and `CLEAR` px of clean board from
 *    the ink of the label and the second line. So a symbol never moves an arrow's end, never reaches a badge, a row,
 *    a mark or a neighbour, and never runs through a letter.
 */
import fs from 'node:fs';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {beforeAll, describe, expect, it, vi} from 'vitest';
import {DEFAULT_BRAND} from '../../src/core/brand';
import {resolveStoryboard, type ResolvedDiagram} from '../../src/core/resolve';
import {NODE_KINDS, storyboardSchema, storyboardV2Schema, type NodeKind} from '../../src/core/storyboard';
import {estimateTiming} from '../../src/core/timing';
import {design} from '../../src/video/design';
import {boilOf} from '../../src/video/design/sketch/hand';
import {CLEAR, keepOut, shellStrokes} from '../../src/video/design/sketch/Shell';
import {personPlace, symbolOf} from '../../src/video/design/sketch/symbols/kinds';
import {armSize} from '../../src/video/design/sketch/symbols/Person';
import {symbolContext, symbolPasses, textInkOf} from '../../src/video/design/sketch/symbols/Symbol';
import {IDLE, type Activity} from '../../src/video/design/types';
import {fitCardText} from '../../src/video/kit/card';
import type {Box, Point} from '../../src/video/kit/geometry';
import {NodeCard, nodeCardText} from '../../src/video/kit/NodeCard';
import {seedOf} from '../../src/video/kit/seed';
import {DiagramScene} from '../../src/video/scenes/diagram/DiagramScene';
import {layoutDiagram} from '../../src/video/scenes/diagram/layout';
import {computeDiagramState} from '../../src/video/scenes/diagram/state';
import {COLOR_HEX, STAGE, applyTemplate, theme} from '../../src/video/theme';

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
/** Everything a person or a robot can be doing, one at a time, and a machine at work. */
const ACTING: Activity[] = [
  IDLE,
  {...IDLE, sending: 1, toward: {x: 1, y: 0}},
  {...IDLE, sending: 1, toward: {x: -1, y: 0}},
  {...IDLE, waiting: 1, toward: {x: -1, y: 0}},
  {...IDLE, receiving: 1, toward: {x: 0, y: -1}},
  {...IDLE, happy: 1},
  {...IDLE, worried: 1},
  {...IDLE, sending: 0.5, waiting: 0.5, toward: {x: 1, y: 0}},
  BUSY,
];

const kinds = NODE_KINDS.filter((kind) => symbolOf(kind) !== null);

/** One box as NodeCard draws it, 270 x 212 as in video 1, at `frame`. */
const BOX = {w: 270, h: 212, scale: 1.08};
const LABEL = {label: 'Orders DB', sub: 'order 42'};
function card(kind: NodeKind, frame: number, activity: Activity = IDLE, extra: Partial<React.ComponentProps<typeof NodeCard>> = {}): string {
  clock.frame = frame;
  return renderToStaticMarkup(
    React.createElement(NodeCard, {box: {cx: BOX.w / 2, cy: BOX.h / 2, w: BOX.w, h: BOX.h}, id: 'node', scale: BOX.scale, kind, ...LABEL, color: COLOR_HEX.blue, appear: 1, activity, ...extra}),
  );
}
/** What the shell of that box is handed, worked out as NodeCard works it out. */
function handed(kind: NodeKind, frame: number, activity: Activity = IDLE): {c: ReturnType<typeof symbolContext>; text: ReturnType<typeof nodeCardText>['place']} {
  const seed = seedOf('node');
  const set = nodeCardText({w: BOX.w, h: BOX.h, scale: BOX.scale, ...LABEL, kind, seed});
  const emblem = set.icon > 0 ? {cx: BOX.w / 2, cy: set.place.top + set.icon / 2, w: set.icon, h: set.icon} : null;
  return {c: symbolContext({w: BOX.w, h: BOX.h, scale: BOX.scale, seed, text: set.place, emblem, activity}, frame), text: set.place};
}

describe('each kind of box on the whiteboard', () => {
  it('is drawn as a symbol, but box', () => {
    expect(kinds).toHaveLength(NODE_KINDS.length - 1);
    expect(symbolOf('box')).toBeNull();
    for (const kind of NODE_KINDS) expect(design().symbol?.(kind), kind).toBe(kind !== 'box');
  });

  it('is drawn round its own outline, not round the plain box, with nothing in the icon\'s square but what the symbol puts there', () => {
    const frame = 41;
    const plain = (kind: NodeKind): string => shellStrokes({w: BOX.w, h: BOX.h, scale: BOX.scale, seed: seedOf('node'), boil: boilOf(frame), text: handed(kind, frame).text}).first.d;
    const outlines = new Map<NodeKind, string>();
    for (const kind of kinds) {
      const {c, text} = handed(kind, frame);
      const {first, second} = symbolPasses(c, symbolOf(kind)!, keepOut(BOX.w, BOX.h, {...text, ink: textInkOf(text)}, c.border));
      outlines.set(kind, first.d);
      const html = card(kind, frame);
      expect(html, kind).toContain(`d="${first.d}"`);
      expect(html, kind).toContain(`d="${second.d}"`);
      expect(html, kind).not.toContain(`d="${plain(kind)}"`);
      // The icon's square is kept, empty: the label stands where it always did, and the symbol fills the square.
      expect(renderToStaticMarkup(React.createElement(design().CardIcon, {kind, size: 93, color: '#000', boxColor: '#000', seed: 1})), kind).not.toContain('<svg');
    }
    // No kind is drawn round another's outline, but the four drawn as a card with a large emblem on it.
    const cards: NodeKind[] = ['loadbalancer', 'cdn', 'broker', 'worker'];
    for (const kind of kinds) {
      const html = card(kind, frame);
      for (const [other, d] of outlines) if (other !== kind && d !== outlines.get(kind)) expect(html, `${kind} has the outline of ${other}`).not.toContain(`d="${d}"`);
    }
    expect(new Set(kinds.filter((kind) => !cards.includes(kind)).map((kind) => outlines.get(kind))).size).toBe(kinds.length - cards.length);
    // The plain box is still the whiteboard's box, with its icon.
    const box = card('box', frame);
    expect(box).toContain(`d="${plain('box')}"`);
    expect(renderToStaticMarkup(React.createElement(design().CardIcon, {kind: 'box', size: 93, color: '#000', boxColor: '#000', seed: 1}))).toContain('<svg');
  });

  it('comes out as a drawing of its own: no two kinds alike, and none the plain box', () => {
    const drawings = new Map<string, NodeKind>();
    for (const kind of NODE_KINDS) {
      const html = card(kind, 41, BUSY);
      expect(drawings.get(html), `${kind} is drawn as ${drawings.get(html)}`).toBeUndefined();
      drawings.set(html, kind);
    }
  });

  it('draws a person with a head as large as the room over its label', () => {
    const {c} = handed('user', 41);
    const p = personPlace(c);
    expect(card('user', 41)).toContain(`cx="${p.hx.toFixed(1)}" cy="${p.hy.toFixed(1)}" r="${p.r.toFixed(1)}"`);
    // On video 1's box the head is as large as a sixth of the box's width allows.
    expect(p.r).toBeCloseTo(0.16 * BOX.w, 1);
  });
});

describe('a person', () => {
  const story = storyboardV2Schema.parse(JSON.parse(fs.readFileSync('content/shorts3/what-is-mcp.json', 'utf8')));
  const props = resolveStoryboard(story, estimateTiming(story, 'en', 0.9), {brand: {...DEFAULT_BRAND, template: 'sketch'}, episode: 1});
  const sceneOf = (id: string) => props.scenes.find((scene) => scene.id === id)!;
  const visualOf = (id: string): ResolvedDiagram => {
    const visual = sceneOf(id).visual;
    if (visual.type !== 'diagram') throw new Error(`${id} is not a diagram`);
    return visual;
  };
  /** What every box of a scene is doing at `frame`, as the scene works it out. */
  const acting = (id: string, frame: number): Array<{id: string} & Record<string, unknown>> =>
    computeDiagramState(visualOf(id), frame, {sceneFrames: sceneOf(id).durationInFrames, tempo: theme.tempo}).nodes.map((node) => ({id: node.id, ...node.activity}));
  const framesOf = (id: string, step = 1): number[] => Array.from({length: Math.ceil(sceneOf(id).durationInFrames / step)}, (_, k) => k * step);
  const SCENES = ['shop', 'request', 'answer'];

  it('does what video 1 has its customer do: asks in the shop, waits from scene to scene, cheers at the answer', () => {
    const customer = (id: string, frame: number) => acting(id, frame).find((node) => node.id === 'customer')!;
    const shop = framesOf('shop').map((frame) => customer('shop', frame));
    expect(Math.max(...shop.map((a) => a.sending as number))).toBe(1);
    expect(shop[0]!.waiting).toBe(0);
    expect(shop[shop.length - 1]!.waiting).toBe(1);
    // Waiting as each scene in between starts and ends, as the resolver hands it over.
    const order = props.scenes.map((scene) => scene.id);
    for (const scene of props.scenes.slice(order.indexOf('shop') + 1, order.indexOf('answer') + 1)) {
      if (scene.visual.type !== 'diagram' || !scene.visual.nodes.some((node) => node.id === 'customer')) continue;
      expect(scene.visual.waiting?.start, scene.id).toContain('customer');
    }
    expect(visualOf('shop').waiting?.end).toContain('customer');
    const answer = framesOf('answer').map((frame) => customer('answer', frame));
    expect(answer[0]!.waiting).toBe(1);
    expect(Math.max(...answer.map((a) => a.happy as number))).toBe(1);
    expect(answer[answer.length - 1]!.waiting).toBe(0);
    for (const scene of props.scenes.slice(order.indexOf('answer') + 1)) {
      if (scene.visual.type === 'diagram') expect(scene.visual.waiting?.start ?? [], scene.id).not.toContain('customer');
    }
    // A 59-second Short is handed no waiting: its props are as they were (tests/core/short59-unchanged.test.ts).
    const short = storyboardSchema.parse(JSON.parse(fs.readFileSync('content/storyboards/load-balancing.json', 'utf8')));
    const shortProps = resolveStoryboard(short, estimateTiming(short, 'en'), {brand: {...DEFAULT_BRAND, template: 'sketch'}, episode: 1});
    for (const scene of shortProps.scenes) expect(Object.keys(scene.visual), scene.id).not.toContain('waiting');
  });

  it('does it as a pure function of the frame: the same whatever frames were worked out before, in whatever order', () => {
    for (const id of SCENES) {
      const frames = framesOf(id, 3);
      const forward = new Map(frames.map((frame) => [frame, acting(id, frame)]));
      const backward = new Map([...frames].reverse().map((frame) => [frame, acting(id, frame)]));
      // Shuffled by a fixed rule, so the test is the same every run.
      const shuffled = [...frames].sort((a, b) => ((a * 7919) % 101) - ((b * 7919) % 101) || a - b);
      const mixed = new Map(shuffled.map((frame) => [frame, acting(id, frame)]));
      for (const frame of frames) {
        expect(backward.get(frame), `${id} ${frame}`).toEqual(forward.get(frame));
        expect(mixed.get(frame), `${id} ${frame}`).toEqual(forward.get(frame));
      }
    }
  });

  it('acts on twos: what it does is held for two frames, in the state and in the drawing', () => {
    for (const id of SCENES) {
      for (const frame of framesOf(id, 2)) expect(acting(id, frame + 1), `${id} ${frame}`).toEqual(acting(id, frame));
    }
    for (const activity of ACTING) {
      for (const frame of [0, 4, 36, 62, 130, 262]) expect(card('user', frame + 1, activity), `${JSON.stringify(activity)} ${frame}`).toBe(card('user', frame, activity));
    }
  });

  it('is drawn the same at a frame whatever was drawn before it', () => {
    const once = ACTING.map((activity) => card('user', 52, activity));
    for (const frame of [3, 17, 200, 1001]) for (const activity of ACTING) card('user', frame, activity);
    expect(ACTING.map((activity) => card('user', 52, activity))).toEqual(once);
  });

  it('is alive: it is drawn differently for everything it does, and moves while it does nothing', () => {
    const drawings = ACTING.slice(0, 7).map((activity) => card('user', 52, activity));
    expect(new Set(drawings).size).toBe(drawings.length);
    // At rest it breathes and sways.
    const idle = [0, 24, 48, 72].map((frame) => card('user', frame));
    expect(new Set(idle).size).toBe(idle.length);
    // Its arms come up only when it does something with them: they are drawn behind its body, a sleeve and a hand each.
    const {c} = handed('user', 52);
    const sleeve = (armSize(c, personPlace(c)).sleeve + 2 * armSize(c, personPlace(c)).line).toFixed(2);
    const arms = (activity: Activity): number => card('user', 52, activity).split(`stroke-width="${sleeve}"`).length - 1;
    expect(arms(IDLE)).toBe(0);
    expect(arms({...IDLE, waiting: 1})).toBe(0);
    expect(arms({...IDLE, sending: 1, toward: {x: 1, y: 0}})).toBe(1);
    expect(arms({...IDLE, receiving: 1, toward: {x: -1, y: 0}})).toBe(1);
    expect(arms({...IDLE, happy: 1})).toBe(2);
    expect(arms({...IDLE, worried: 1})).toBe(2);
  });

  it('is handed what its box is doing by the diagram it is drawn in', () => {
    const id = 'shop';
    const visual = visualOf(id);
    const frames = framesOf(id, 2);
    const at = (pick: (a: Record<string, unknown>) => boolean): number => frames.find((frame) => pick(acting(id, frame).find((node) => node.id === 'customer')!))!;
    // The customer's box, and the arms a person is drawn with in it.
    const layout = layoutDiagram(visual, STAGE);
    const box = layout.boxes.customer!;
    const node = visual.nodes.find((each) => each.id === 'customer')!;
    expect(node.kind).toBe('user');
    const set = nodeCardText({w: box.w, h: box.h, scale: layout.scale, label: node.label, sub: node.sub, labelMax: layout.labelSize, kind: 'user', seed: seedOf('customer')});
    const c = symbolContext({w: box.w, h: box.h, scale: layout.scale, seed: seedOf('customer'), text: set.place, emblem: null}, 0);
    const size = armSize(c, personPlace(c));
    const sleeve = `stroke-width="${(size.sleeve + 2 * size.line).toFixed(2)}"`;
    const scene = (frame: number): string => {
      clock.frame = frame;
      return renderToStaticMarkup(React.createElement(DiagramScene, {visual, stage: STAGE, sceneFrames: sceneOf(id).durationInFrames}));
    };
    // Its hand is up while it asks, and down again once it waits for the answer.
    const asking = at((a) => (a.sending as number) >= 1);
    const waiting = at((a) => (a.waiting as number) >= 1 && (a.sending as number) === 0);
    expect(scene(asking)).toContain(sleeve);
    expect(scene(waiting)).not.toContain(sleeve);
  });
});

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

/** What a shape of the markup inks: its points in the box's coordinates, how wide its stroke is, and whether it is stroked. */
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

describe('a symbol never draws outside its rectangle', () => {
  it.each(kinds)(`%s stays inside its box and ${CLEAR} px clear of its text, at every size, with every text, in everything it does`, (kind) => {
    let checked = 0;
    const failures: string[] = [];
    for (const [w, h, scale] of SIZES) {
      for (const {label, sub} of TEXTS) {
        if (!fitCardText(label, w, sub, {height: h}).fits) continue;
        const text = nodeCardText({w, h, scale, label, sub, kind, seed: seedOf(kind)}).place;
        const words = text.ink.filter((box) => box.w > 0 && box.h > 0);
        const acting = kind === 'user' || kind === 'agent' ? ACTING : [IDLE, BUSY];
        for (const activity of acting) {
          for (const frame of [0, 4, 37, 66]) {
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
    expect(checked).toBeGreaterThan(100);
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
