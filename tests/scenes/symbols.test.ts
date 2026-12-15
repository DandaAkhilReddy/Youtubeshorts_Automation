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
 *    layouts make, with texts that fill it every way a box's text can, in everything a box can be doing and every
 *    state a step can put it in (changed, failed, highlighted, dimmed), and every stroke, dot and patch it draws
 *    (transforms included) is held inside the box and `CLEAR` px of clean board from the ink of the label and the
 *    second line, but the red scribble of a box that is down, which crosses it by design. So a symbol never moves an
 *    arrow's end, never reaches a badge, a row, a mark or a neighbour, and never runs through a letter. The flicks of
 *    a changed value start inside both passes round the symbol's own outline, never on the bare board.
 *  - What each state draws on a symbol: no cross of NodeCard's, a worried person rather than a scribbled one, a ring
 *    round a person's head, the highlight's colour on the second pass, the emblem where NodeCard keeps its square.
 *  - A person moves of itself by the video's clock, and keeps its boil on the scene's frame: two scenes that draw it
 *    at one moment draw one pose. Its hourglass sits top left, never vanishes while it turns over, and keeps time
 *    from a moment of its own. A model's sparkle never turns into an X, and every machine moves on twos.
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
import {CLEAR, FIRST_PASS, FLICK_BEND, FLICK_GAP, SECOND_LIT, SECOND_PASS, WASH_REST, flickStrokes, keepOut, shellStrokes, tone} from '../../src/video/design/sketch/Shell';
import {handDash} from '../../src/video/design/sketch/hand';
import {SPARKLE_ROCK, personPlace, symbolOf, type Mark} from '../../src/video/design/sketch/symbols/kinds';
import {armSize, headMotion} from '../../src/video/design/sketch/symbols/Person';
import {flickCorner, symbolContext, symbolPasses, textInkOf} from '../../src/video/design/sketch/symbols/Symbol';
import {IDLE, type Activity} from '../../src/video/design/types';
import {fitCardText} from '../../src/video/kit/card';
import {StatusMark} from '../../src/video/kit/icons';
import type {Box, Point} from '../../src/video/kit/geometry';
import {NodeCard, nodeCardText} from '../../src/video/kit/NodeCard';
import {seedOf} from '../../src/video/kit/seed';
import {DiagramScene} from '../../src/video/scenes/diagram/DiagramScene';
import {layoutDiagram} from '../../src/video/scenes/diagram/layout';
import {computeDiagramState} from '../../src/video/scenes/diagram/state';
import {COLOR_HEX, STAGE, applyTemplate, dimTo, theme} from '../../src/video/theme';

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
    // A 59-second Short is handed no waiting: the resolver carries waits from scene to scene only for a storyboard of
    // version 2, so its props are as they were (tests/core/short59-unchanged.test.ts; every 59-second storyboard is
    // checked in tests/scenes/acting.test.ts).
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
type Inked = {what: string; points: Point[]; half: number; stroked: boolean; stroke: string | undefined};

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
    out.push({what: `${tag} ${(attr('d') ?? '').slice(0, 40)}`, points: points.map((p) => apply(matrix, p)), half: width / 2, stroked, stroke});
  }
  return out;
}

const distanceToBox = (p: Point, b: Box): number => Math.hypot(Math.max(b.cx - b.w / 2 - p.x, 0, p.x - b.cx - b.w / 2), Math.max(b.cy - b.h / 2 - p.y, 0, p.y - b.cy - b.h / 2));

/** Rounding of the numbers written into the markup (a tenth of a pixel) and of the sampling. */
const SLACK = 0.25;

/**
 * The states a step can put a box in besides what it is doing, at their strongest: changed, highlighted and down at
 * once (the flicks, the underline and the wider second pass, and the red scribble, or a worried person, drawn
 * together), and dimmed (a person faded as one drawing).
 */
const STATES: Array<Partial<React.ComponentProps<typeof NodeCard>>> = [{changed: 1, glow: 1, failed: 1}, {dim: 1}];

describe('a symbol never draws outside its rectangle', () => {
  it.each(kinds)(`%s stays inside its box and ${CLEAR} px clear of its text, at every size, with every text, in everything it does and every state`, (kind) => {
    let checked = 0;
    const failures: string[] = [];
    for (const [w, h, scale] of SIZES) {
      for (const {label, sub} of TEXTS) {
        if (!fitCardText(label, w, sub, {height: h}).fits) continue;
        const text = nodeCardText({w, h, scale, label, sub, kind, seed: seedOf(kind)}).place;
        const words = text.ink.filter((box) => box.w > 0 && box.h > 0);
        const acting = kind === 'user' || kind === 'agent' ? ACTING : [IDLE, BUSY];
        const drawings: Array<{activity: Activity; frame: number; state: Partial<React.ComponentProps<typeof NodeCard>>}> = [
          ...acting.flatMap((activity) => [0, 4, 37, 66].map((frame) => ({activity, frame, state: {}}))),
          ...STATES.flatMap((state) => [4, 37].map((frame) => ({activity: IDLE, frame, state}))),
        ];
        for (const {activity, frame, state} of drawings) {
          clock.frame = frame;
          const html = renderToStaticMarkup(
            React.createElement(NodeCard, {box: {cx: w / 2, cy: h / 2, w, h}, id: kind, scale, kind, label, sub, color: COLOR_HEX.blue, appear: 1, glow: 0, glowColor: COLOR_HEX.amber, pulse: 1, activity, ...state}),
          );
          const what = `${kind} ${w}x${h} "${label}${sub ? ` / ${sub}` : ''}" ${JSON.stringify(activity)} ${JSON.stringify(state)} at ${frame}`;
          for (const shape of inkedIn(html)) {
            // The red scribble of a box that is down goes across it, text and all, as on the plain box: inside it, it may.
            const scribble = shape.stroke === theme.fail && Math.abs(shape.half - 1.7) < 0.01;
            let edge = {by: Infinity, at: ''};
            let near = {by: Infinity, at: ''};
            for (const p of shape.points) {
              const inside = Math.min(p.x, w - p.x, p.y, h - p.y) - shape.half;
              const clear = shape.stroked && !scribble ? Math.min(...words.map((box) => distanceToBox(p, box))) - shape.half : Infinity;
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

/** The whole element of some markup that holds `attribute`, from its `<` to its `>`; empty when there is none. */
const elementWith = (html: string, attribute: string): string => {
  const at = html.indexOf(attribute);
  return at < 0 ? '' : html.slice(html.lastIndexOf('<', at), html.indexOf('>', at) + 1);
};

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

/** The least distance between two curves given as points along them: 0 where they cross. */
const gapBetween = (a: readonly Point[], b: readonly Point[]): number => {
  const cross = (o: Point, p: Point, q: Point): number => (p.x - o.x) * (q.y - o.y) - (p.y - o.y) * (q.x - o.x);
  const [x0, x1, y0, y1] = [Math.min(...a.map((p) => p.x)) - 12, Math.max(...a.map((p) => p.x)) + 12, Math.min(...a.map((p) => p.y)) - 12, Math.max(...a.map((p) => p.y)) + 12];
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

describe('the flicks of a changed value on a symbol', () => {
  it.each(kinds.filter((each) => each !== 'user'))("%s: they start inside both passes round its own outline and keep clear of them and of the text, at every size: never on bare board", (kind) => {
    const failures: string[] = [];
    let drawn = 0;
    {
      for (const [w, h, scale] of SIZES) {
        for (const {label, sub} of TEXTS) {
          if (!fitCardText(label, w, sub, {height: h}).fits) continue;
          const seed = seedOf(kind);
          const set = nodeCardText({w, h, scale, label, sub, kind, seed});
          const emblem = set.icon > 0 ? {cx: w / 2, cy: set.place.top + set.icon / 2, w: set.icon, h: set.icon} : null;
          const text = {...set.place, ink: textInkOf(set.place)};
          for (const boil of [0, 2]) {
            const c = symbolContext({w, h, scale, seed, text: set.place, emblem}, boil * 8);
            const {first, second} = symbolPasses(c, symbolOf(kind)!, keepOut(w, h, text, c.border));
            const widths = [c.border * FIRST_PASS.width, c.border * (SECOND_PASS.width + SECOND_LIT)] as const;
            // The middle of each pass as drawn, a pixel apart at most: what the flicks are fitted to.
            const outline = [first.line!, second.line!];
            for (const reach of [0.4, 1]) {
              for (const flick of flickStrokes({w, h, seed, boil: c.boil, reach, width: c.border, passes: [first, second], passWidths: widths, text, from: flickCorner(first)})) {
                drawn++;
                const what = `${kind} ${w}x${h} "${label}${sub ? ` / ${sub}` : ''}" on boil ${boil}, reach ${reach}`;
                const ink = samplePath(handDash(flick.from, flick.to, FLICK_BEND));
                if (!around(first.line!, ink[0]!) || !around(second.line!, ink[0]!)) failures.push(`${what}: starts at ${ink[0]!.x.toFixed(1)},${ink[0]!.y.toFixed(1)}, outside the outline`);
                for (const p of ink) {
                  if (Math.min(p.x, w - p.x, p.y, h - p.y) - c.border / 2 < -SLACK) failures.push(`${what}: leaves the box at ${p.x.toFixed(1)},${p.y.toFixed(1)}`);
                  if (text.ink.some((box) => distanceToBox(p, box) - c.border / 2 < CLEAR - SLACK)) failures.push(`${what}: comes within ${CLEAR} px of the text at ${p.x.toFixed(1)},${p.y.toFixed(1)}`);
                }
                outline.forEach((pass, k) => {
                  const gap = gapBetween(ink, pass) - c.border / 2 - widths[k]! / 2;
                  if (gap < FLICK_GAP - SLACK) failures.push(`${what}: ${gap.toFixed(2)} px from pass ${k + 1}`);
                });
              }
            }
          }
        }
      }
    }
    expect(failures.length, `${failures.length} failures, the first:\n${failures.slice(0, 20).join('\n')}`).toBe(0);
    // Every kind gets its flicks somewhere, a padlock at the sizes whose label leaves the top of its body free.
    expect(drawn, kind).toBeGreaterThan(kind === 'lock' ? 10 : 100);
  });

  it('are the ones the shell draws, three of them wherever the corner of the symbol is free of text', () => {
    for (const kind of kinds.filter((each) => each !== 'user')) {
      const {c, text} = handed(kind, 41);
      const plain = {...text, ink: textInkOf(text)};
      const {first, second} = symbolPasses(c, symbolOf(kind)!, keepOut(BOX.w, BOX.h, plain, c.border));
      const flicks = flickStrokes({w: BOX.w, h: BOX.h, seed: seedOf('node'), boil: c.boil, reach: 1, width: c.border, passes: [first, second], passWidths: [c.border * FIRST_PASS.width, c.border * (SECOND_PASS.width + SECOND_LIT)], text: plain, from: flickCorner(first)});
      const html = card(kind, 41, IDLE, {changed: 1});
      for (const flick of flicks) expect(html, kind).toContain(`d="${handDash(flick.from, flick.to, FLICK_BEND)}"`);
      // A padlock's label stands right under the top of its body, where the flicks would go: it gets none rather than
      // flicks on the board beside it.
      expect(flicks.length, kind).toBe(kind === 'lock' ? 0 : 3);
    }
  });
});

describe('the flicks of a changed value', () => {
  it('leave out a flick whose way in crosses no pass near the corner it is aimed from, rather than start it on bare board', () => {
    // An outline that keeps away from the top left of its box: a loop round its bottom right.
    const loop = Array.from({length: 241}, (_, k): Point => {
      const a = (k / 240) * 2 * Math.PI;
      return {x: 230 + 40 * Math.cos(a), y: 150 + 30 * Math.sin(a)};
    });
    const pass = {d: '', length: 0, line: loop};
    const text = {top: 140, bottom: 160, ink: [{cx: 230, cy: 150, w: 30, h: 12}]};
    const flicks = (from?: Point) => flickStrokes({w: 300, h: 200, seed: 7, boil: 0, reach: 1, width: 4, passes: [pass, pass], passWidths: [4, 3.6], text, ...(from ? {from} : {})});
    expect(flicks()).toEqual([]);
    // Aimed from that outline's own corner, they start inside it.
    const from = {x: 187, y: 117};
    const drawn = flicks(from);
    expect(drawn.length).toBeGreaterThan(0);
    for (const flick of drawn) expect(around(loop, flick.from)).toBe(true);
  });
});

describe('what a step does to a symbol', () => {
  it("adds no cross of NodeCard's to a symbol that is down: a machine is scribbled out, a person looks worried instead", () => {
    const icon = nodeCardText({w: BOX.w, h: BOX.h, scale: BOX.scale, ...LABEL, kind: 'box', seed: seedOf('node')}).icon;
    const cross = renderToStaticMarkup(React.createElement(StatusMark, {type: 'fail', size: Math.round(icon * 1.15), color: theme.fail}));
    expect(card('box', 41, IDLE, {failed: 1})).toContain(cross);
    for (const kind of kinds) expect(card(kind, 41, IDLE, {failed: 1}), kind).not.toContain(cross);
    const SCRIBBLE = 'stroke-width="3.4"';
    expect(card('server', 41, IDLE, {failed: 1})).toContain(SCRIBBLE);
    expect(card('user', 41, IDLE, {failed: 1})).not.toContain(SCRIBBLE);
    // Down, in any scene, whatever the scene says it is doing: as worried as a person a message of its own failed.
    expect(card('user', 41, IDLE, {failed: 1})).toBe(card('user', 41, {...IDLE, worried: 1}, {failed: 1}));
  });

  it('flicks no change into a person, where it would cross its face: its wash shows it', () => {
    const paths = (html: string): number => (html.match(/<path/g) ?? []).length;
    expect(paths(card('server', 41, IDLE, {changed: 1}))).toBeGreaterThan(paths(card('server', 41)));
    expect(paths(card('user', 41, IDLE, {changed: 1}))).toBe(paths(card('user', 41)));
  });

  it("rings a person's head when a message reaches it, not its chest", () => {
    const {c} = handed('user', 41);
    const p = personPlace(c);
    const rings = inkedIn(card('user', 41, IDLE, {pulse: 1, glowColor: COLOR_HEX.amber})).filter((shape) => shape.stroke === COLOR_HEX.amber);
    expect(rings).toHaveLength(1);
    expect(Math.max(...rings[0]!.points.map((q) => Math.hypot(q.x - p.hx, q.y - p.hy)))).toBeLessThan(1.6 * p.r);
  });

  it('goes over its second pass in the colour of a highlight', () => {
    for (const kind of kinds) {
      const {c, text} = handed(kind, 41);
      const {second} = symbolPasses(c, symbolOf(kind)!, keepOut(BOX.w, BOX.h, {...text, ink: textInkOf(text)}, c.border));
      expect(elementWith(card(kind, 41, IDLE, {glow: 1, glowColor: COLOR_HEX.amber}), `d="${second.d}"`), kind).toContain(`stroke="${tone(COLOR_HEX.blue, COLOR_HEX.amber, 1)}"`);
    }
  });

  it('is handed the square NodeCard keeps for the icon, and draws its emblem there', () => {
    const svg = (html: string): string => html.slice(html.indexOf('<svg'), html.indexOf('</svg>') + 6);
    for (const kind of ['service', 'loadbalancer', 'cdn', 'broker', 'worker', 'key', 'llm', 'client'] as NodeKind[]) {
      clock.frame = 41;
      const seed = seedOf('node');
      const set = nodeCardText({w: BOX.w, h: BOX.h, scale: BOX.scale, ...LABEL, kind, seed});
      const shell = (emblem: Box | null): string =>
        renderToStaticMarkup(
          React.createElement(design().CardShell, {w: BOX.w, h: BOX.h, scale: BOX.scale, color: COLOR_HEX.blue, glowColor: COLOR_HEX.blue, glow: 0, pulse: 0, changed: 0, energy: 0, failed: 0, dim: 0, appear: 1, clip: undefined, seed, text: set.place, kind, emblem, children: null}),
        );
      const square = {cx: BOX.w / 2, cy: set.place.top + set.icon / 2, w: set.icon, h: set.icon};
      expect(svg(card(kind, 41)), kind).toBe(svg(shell(square)));
      expect(svg(shell(square)), kind).not.toBe(svg(shell(null)));
    }
  });

  it('draws a person in layers, faded as one: its arms behind its body, the wash, the outline, its body clipped clear of its head', () => {
    const talking: Activity = {...IDLE, sending: 1, toward: {x: 1, y: 0}};
    const {c, text} = handed('user', 52, talking);
    const p = personPlace(c);
    const size = armSize(c, p);
    const {first} = symbolPasses(c, symbolOf('user')!, keepOut(BOX.w, BOX.h, {...text, ink: textInkOf(text)}, c.border));
    const white = `cx="${p.hx.toFixed(1)}" cy="${p.hy.toFixed(1)}" r="${p.r.toFixed(1)}" fill="${theme.panel}"`;
    const html = card('user', 52, talking);
    const order = [`stroke-width="${(size.sleeve + 2 * size.line).toFixed(2)}"`, `fill="${tone(tone(theme.panel, COLOR_HEX.blue, WASH_REST), tone(theme.panel, theme.neutral, 0.08), 0)}"`, `d="${first.d}"`, white].map((attribute) => html.indexOf(attribute));
    expect(order.every((at) => at >= 0), JSON.stringify(order)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    // Dimmed, it is one group faded as a whole, inside which its outline is drawn at full strength and the white of its
    // head whole.
    const dimmed = card('user', 52, IDLE, {dim: 1});
    expect(dimmed).toContain(`<g opacity="${dimTo(1, 0.68)}">`);
    expect(elementWith(dimmed, `d="${first.d}"`)).toContain('opacity="1"');
    expect(elementWith(dimmed, white)).not.toContain('opacity');
    // The line of its neck runs inside its head. Its body (arms, wash, outline, marks) is clipped to everything but
    // its head, where the head has moved to: so the neck never shows through its face, however faint the head is.
    for (const [activity, drawn] of [[talking, html], [IDLE, dimmed]] as const) {
      const {c: at} = handed('user', 52, activity);
      const clip = /<clipPath id="([^"]*-head)"><path d="([^"]*)" clip-rule="evenodd"><\/path><\/clipPath>/.exec(drawn);
      expect(clip, 'the head clip').not.toBeNull();
      const hole = /M (-?[\d.]+) (-?[\d.]+) A ([\d.]+) [\d.]+ 0 1 0 (-?[\d.]+) (-?[\d.]+) A/.exec(clip![2]!)!;
      const [x0, y0, r, x1] = [Number(hole[1]), Number(hole[2]), Number(hole[3]), Number(hole[4])];
      expect(r).toBeCloseTo(p.r, 1);
      const motion = headMotion(at);
      const angle = (motion.tilt * Math.PI) / 180;
      const centre = {x: (x0 + x1) / 2, y: y0};
      expect(centre.x).toBeCloseTo(p.hx - (p.hy - p.shoulders) * Math.sin(angle) + motion.dx, 0);
      expect(centre.y).toBeCloseTo(p.shoulders + (p.hy - p.shoulders) * Math.cos(angle) + motion.dy, 0);
      // The neck (the top of its outline, half a head wide) lies inside the hole with the marker's width to spare.
      const width = at.border * FIRST_PASS.width;
      for (const side of [-1, 1]) expect(Math.hypot(p.hx + side * 0.5 * p.r - centre.x, p.hy + 0.45 * p.r - centre.y) + width).toBeLessThan(r);
      const outline = drawn.indexOf(`d="${first.d}"`);
      const clipped = drawn.lastIndexOf(`<g clip-path="url(#${clip![1]})">`, outline);
      expect(clipped).toBeGreaterThan(0);
      expect(drawn.indexOf(white)).toBeGreaterThan(outline);
    }
    // Coming in, the white of its head fades in with its face: it is drawn first inside the group its ink fades in by,
    // so no bare white disc stands on the board before the person is drawn, or after it has gone.
    for (const appear of [0.3, 0.05]) {
      const coming = card('user', 52, IDLE, {appear});
      expect(coming.indexOf(white)).toBeGreaterThan(0);
      const before = coming.slice(0, coming.lastIndexOf('<', coming.indexOf(white)));
      const group = before.slice(before.lastIndexOf('<'));
      expect(group).toMatch(/^<g opacity="[^"]*">$/);
      expect(Number(/opacity="([^"]*)"/.exec(group)![1])).toBeLessThan(1);
    }
  });

  it("keeps clear of an icon's square only where an icon is drawn in it", () => {
    const words = {cx: 100, cy: 80, w: 60, h: 20};
    const keep = keepOut(200, 150, {top: 40, bottom: 90, ink: [{cx: 100, cy: 50, w: 0, h: 0}, words]}, 4);
    expect(keep.filter((box) => box.w <= 0 || box.h <= 0)).toEqual([]);
    expect(keep).toContainEqual(words);
  });
});

describe('a person in a diagram', () => {
  it('raises its hand on the side of the box it talks to: its diagram hands it the way there', () => {
    for (const [row, side] of [[['you', 'srv'], 1], [['srv', 'you'], -1]] as const) {
      const visual = {
        type: 'diagram',
        rows: [row],
        nodes: [
          {id: 'you', kind: 'user', label: 'You'},
          {id: 'srv', kind: 'server', label: 'Server'},
        ],
        edges: [{from: 'you', to: 'srv'}],
        steps: [{do: 'send', path: ['you', 'srv'], frame: 30}],
      } as unknown as ResolvedDiagram;
      const layout = layoutDiagram(visual, STAGE);
      const box = layout.boxes.you!;
      const set = nodeCardText({w: box.w, h: box.h, scale: layout.scale, label: 'You', labelMax: layout.labelSize, kind: 'user', seed: seedOf('you')});
      const c = symbolContext({w: box.w, h: box.h, scale: layout.scale, seed: seedOf('you'), text: set.place, emblem: null}, 0);
      const p = personPlace(c);
      // Talking at its fullest as its message crosses the arrow.
      clock.frame = 34;
      const html = renderToStaticMarkup(React.createElement(DiagramScene, {visual, stage: STAGE}));
      const hands = [...html.matchAll(new RegExp(`<circle cx="([-\\d.]+)" cy="[-\\d.]+" r="${armSize(c, p).hand.toFixed(1)}" fill="${theme.panel}"`, 'g'))].map((match) => Number(match[1]));
      expect(hands, row.join(' ')).toHaveLength(1);
      expect(Math.sign(hands[0]! - p.hx), row.join(' ')).toBe(side);
    }
  });
});

describe('a person, moving of itself', () => {
  it("is drawn from the video's clock and what it is doing, and boils on its scene's frame: one pose for one moment in any scene", () => {
    for (const activity of ACTING) {
      // Frames 3 and 27 of two scenes are on the same boil.
      expect(card('user', 27, activity, {clock: 1000}), JSON.stringify(activity)).toBe(card('user', 3, activity, {clock: 1000}));
      expect(card('user', 3, activity, {clock: 1010}), JSON.stringify(activity)).not.toBe(card('user', 3, activity, {clock: 1000}));
    }
  });

  it('is handed the clock by its diagram: the frame of the video the scene is drawn at', () => {
    const story = storyboardV2Schema.parse(JSON.parse(fs.readFileSync('content/shorts3/what-is-mcp.json', 'utf8')));
    const props = resolveStoryboard(story, estimateTiming(story, 'en', 0.9), {brand: {...DEFAULT_BRAND, template: 'sketch'}, episode: 1});
    const scene = props.scenes.find((each) => each.id === 'answer')!;
    const visual = scene.visual as ResolvedDiagram;
    clock.frame = 60;
    const at = (origin: number): string => renderToStaticMarkup(React.createElement(DiagramScene, {visual, stage: STAGE, sceneFrames: scene.durationInFrames, origin}));
    // Two frames apart on the video's clock, the people have moved; what is drawn of the rest is the same.
    expect(at(102)).not.toBe(at(100));
    expect(at(100)).toBe(at(100));
  });

  it('keeps its hourglass top left, turns it over end over end without letting it vanish, and from a moment of its own', () => {
    const waiting = (toward: Point | null): Activity => ({...IDLE, waiting: 1, toward});
    const glassOf = (html: string): {x: number; angle: number; scale: number} | null => {
      const match = /translate\(([-\d.]+) ([-\d.]+)\) rotate\(([-\d.]+)\) scale\(([-\d.]+)\)/.exec(html);
      return match ? {x: Number(match[1]), angle: Number(match[3]), scale: Number(match[4])} : null;
    };
    const {c} = handed('user', 0);
    const p = personPlace(c);
    for (const toward of [{x: 1, y: 0}, {x: -1, y: 0}, null]) expect(glassOf(card('user', 0, waiting(toward)))!.x).toBeLessThan(p.hx - p.r);
    // Over a whole run of its sand and its turn, on every drawing: it is there, never shrunk out of sight.
    const turnOf = (id: string): number[] =>
      Array.from({length: 34}, (_, k) => {
        clock.frame = 2 * k;
        const glass = glassOf(renderToStaticMarkup(React.createElement(NodeCard, {box: {cx: BOX.w / 2, cy: BOX.h / 2, w: BOX.w, h: BOX.h}, id, scale: BOX.scale, kind: 'user', ...LABEL, color: COLOR_HEX.blue, appear: 1, activity: waiting(null), clock: 2 * k})));
        expect(glass, `${id} at ${2 * k}`).not.toBeNull();
        expect(glass!.scale, `${id} at ${2 * k}`).toBeGreaterThanOrEqual(0.6);
        return glass!.angle;
      });
    const customer = turnOf('customer');
    const you = turnOf('you');
    expect(customer.filter((angle) => angle !== 0).length).toBeGreaterThan(1);
    expect(you).not.toEqual(customer);
  });

  it("rocks a model's sparkle no more than about 15 degrees either way, so it never reads as an X", () => {
    const {c} = handed('llm', 0, BUSY);
    let checked = 0;
    for (let t = 0; t < 600; t += 2) {
      const stars = symbolOf('llm')!.marks!({...c, frame: t, t}).filter((mark): mark is Extract<Mark, {kind: 'line'}> => mark.kind === 'line' && mark.closed === true && mark.sharp === true && mark.points.length === 8);
      const star = stars.sort((a, b) => Math.hypot(b.points[0]!.x - b.points[4]!.x, b.points[0]!.y - b.points[4]!.y) - Math.hypot(a.points[0]!.x - a.points[4]!.x, a.points[0]!.y - a.points[4]!.y))[0]!;
      const centre = {x: (star.points[0]!.x + star.points[4]!.x) / 2, y: (star.points[0]!.y + star.points[4]!.y) / 2};
      const turn = Math.atan2(star.points[0]!.y - centre.y, star.points[0]!.x - centre.x) + Math.PI / 2;
      expect(Math.abs(Math.atan2(Math.sin(turn), Math.cos(turn))), `at ${t}`).toBeLessThanOrEqual(SPARKLE_ROCK + 1e-9);
      checked++;
    }
    expect(checked).toBe(300);
  });

  it('moves every machine on twos too: a light, a blink, a cog', () => {
    for (const kind of kinds) for (const frame of [0, 4, 36, 62, 130, 262]) expect(card(kind, frame + 1, BUSY), `${kind} ${frame}`).toBe(card(kind, frame, BUSY));
    for (const kind of ['server', 'agent'] as NodeKind[]) for (let frame = 0; frame < 240; frame += 2) expect(card(kind, frame + 1, BUSY), `${kind} ${frame}`).toBe(card(kind, frame, BUSY));
  });
});
