/**
 * The machines of the hardware of a request on the whiteboard of a 3-minute Short (src/video/design/sketch/symbols):
 * a cell tower, a router, a data center, an AI chip, a processor and a stopwatch, the screen of a phone, and a box
 * drawn again when a `set` changes its kind.
 *
 *  - Each new kind is held where tests/scenes/symbols.test.ts holds every symbol, here in everything it can be doing
 *    (waiting, sending and receiving each of the four ways, cheering, busy), lit, changed, down and dimmed, and with a
 *    dial running, at every size the layouts make on the full stage and on the 656 px stage: every stroke, dot and
 *    patch inside its box and `CLEAR` px of clean board from its text.
 *  - What moves of itself moves on twos, by the video's clock, and is held to that through a whole period of each
 *    of its repeating motions, every frame of it drawn and checked.
 *  - A lit machine runs, but only the five machines drawn for the hardware: a server, a model or a worker the videos
 *    before drew lit draws as it did.
 *  - A stopwatch's hand points at 360 degrees times the reading over its `turn`; a phone's screen shows what it is
 *    doing on a board, and its apps in a 59-second Short.
 *  - A box whose kind a `set` changes is drawn again over `REDRAW_FRAMES` on a board: its old body fades as the new
 *    one is drawn in; anywhere else it changes at once, as it always has.
 */
import fs from 'node:fs';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {afterAll, beforeAll, describe, expect, it, vi} from 'vitest';
import {DEFAULT_BRAND} from '../../src/core/brand';
import {resolveStoryboard, type ResolvedDiagram} from '../../src/core/resolve';
import {NODE_KINDS, storyboardV2Schema, type NodeKind} from '../../src/core/storyboard';
import {estimateTiming} from '../../src/core/timing';
import {inspectStoryboard} from '../../src/pipeline/inspect';
import {CLEAR, FIRST_PASS, SECOND_LIT, SECOND_PASS, keepOut, passReach} from '../../src/video/design/sketch/Shell';
import {CPU_CORES, GPU_CORES, RACK_LIGHTS, ROUTER_LIGHTS, SPINNER, STOPWATCH, TOWER_WAVES, dialOf, handAngle, symbolOf, working, type Mark, type SymbolContext} from '../../src/video/design/sketch/symbols/kinds';
import {symbolContext, symbolPasses, textInkOf} from '../../src/video/design/sketch/symbols/Symbol';
import {IDLE, type Activity} from '../../src/video/design/types';
import {fitCardText} from '../../src/video/kit/card';
import type {Box, Point} from '../../src/video/kit/geometry';
import {NodeCard, REDRAW_FADE, REDRAW_SHRINK, nodeCardText} from '../../src/video/kit/NodeCard';
import {CARRY_PRE_ROLL, preRoll, samePicture} from '../../src/video/scenes/carry';
import {seedOf} from '../../src/video/kit/seed';
import {computeDiagramState, REDRAW_FRAMES, type Dial, type Redraw} from '../../src/video/scenes/diagram/state';
import {STEADY_TEMPO} from '../../src/video/templates';
import {COLOR_HEX, STAGE, applyTemplate, theme} from '../../src/video/theme';
import {inkedIn} from './inked';

const clock = vi.hoisted(() => ({frame: 0}));
vi.mock('remotion', async (importOriginal) => ({...(await importOriginal<typeof import('remotion')>()), useCurrentFrame: () => clock.frame}));

beforeAll(() => applyTemplate('sketch', 'short3'));
afterAll(() => applyTemplate(DEFAULT_BRAND.template));

/** The five machines drawn for the hardware of a request, which run while they are lit. */
const MACHINES: NodeKind[] = ['tower', 'router', 'datacenter', 'gpu', 'cpu'];
/** Every kind this vocabulary adds or teaches something new, the phone among them. */
const NEW: NodeKind[] = [...MACHINES, 'stopwatch', 'mobile'];

/** Boxes from the smallest a layout makes to the largest: those of the two hardware videos on the full stage and on the 656 px stage among them. */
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
  [310, 232, 1.184],
  [310, 243, 1.24],
] as const;
const TEXTS = [{label: 'GPU'}, {label: 'Data Center'}, {label: 'Cell Tower', sub: 'order 42'}, {label: 'WWWWWWWWWWWWWW'}, {label: 'Clock', sub: '1.72 s'}];
const WAYS: Point[] = [
  {x: 1, y: 0},
  {x: -1, y: 0},
  {x: 0, y: -1},
  {x: 0, y: 1},
];
/** Everything a box can be doing: waiting, sending and receiving each of the four ways, cheering, and busy. */
const DOING: Activity[] = [
  IDLE,
  {...IDLE, waiting: 1},
  ...WAYS.map((toward) => ({...IDLE, sending: 1, toward})),
  ...WAYS.map((toward) => ({...IDLE, receiving: 1, toward})),
  {...IDLE, happy: 1},
  {...IDLE, busy: 1, sending: 1, receiving: 1, toward: {x: 1, y: 0}},
];
/** The states a step puts a box in besides what it is doing: lit, changed and down at once, down, and dimmed. */
const STATES: Array<Partial<React.ComponentProps<typeof NodeCard>>> = [{glow: 1}, {changed: 1, glow: 1, failed: 1}, {failed: 1}, {dim: 1}];
/** A stopwatch's dial: at rest on zero, just pressed, running, settling, past one turn, and standing at two turns. */
const dials = (): Dial[] => [
  {reading: 0, from: 0, run: 0, turn: 1, color: COLOR_HEX.amber, press: 0},
  {reading: 0.03, from: 0, run: 1, turn: 2, color: COLOR_HEX.amber, press: 1},
  {reading: 0.88, from: 0.03, run: 1, turn: 2, color: COLOR_HEX.violet, press: 0},
  {reading: 1.97, from: 1.2, run: 0.5, turn: 2, color: COLOR_HEX.violet, press: 0},
  {reading: 2.5, from: 1.72, run: 1, turn: 2, color: COLOR_HEX.amber, press: 0},
  {reading: 4, from: 0, run: 0, turn: 2, color: COLOR_HEX.amber, press: 0},
];

const distanceToBox = (p: Point, b: Box): number => Math.hypot(Math.max(b.cx - b.w / 2 - p.x, 0, p.x - b.cx - b.w / 2), Math.max(b.cy - b.h / 2 - p.y, 0, p.y - b.cy - b.h / 2));
/** Rounding of the numbers written into the markup (a tenth of a pixel) and of the sampling. */
const SLACK = 0.25;

type Drawing = {kind: NodeKind; w: number; h: number; scale: number; label: string; sub?: string; activity?: Activity; frame: number; state?: Partial<React.ComponentProps<typeof NodeCard>>};

/** A box as NodeCard draws it at a frame of the scene, its symbol moving by the scene's frame as the video's clock. */
function draw({kind, w, h, scale, label, sub, activity = IDLE, frame, state = {}}: Drawing): string {
  clock.frame = frame;
  return renderToStaticMarkup(React.createElement(NodeCard, {box: {cx: w / 2, cy: h / 2, w, h}, id: kind, scale, kind, label, sub, color: COLOR_HEX.blue, appear: 1, glow: 0, glowColor: COLOR_HEX.amber, pulse: 0, activity, ...state}));
}

/** What of a drawing leaves its box, or comes nearer its text than `CLEAR` px; the red scribble of a box that is down crosses it by design. */
function strays(html: string, {kind, w, h, scale, label, sub}: Drawing, what: string): string[] {
  const text = nodeCardText({w, h, scale, label, sub, kind, seed: seedOf(kind)}).place;
  const words = text.ink.filter((box) => box.w > 0 && box.h > 0);
  const found: string[] = [];
  for (const shape of inkedIn(html)) {
    const scribble = shape.stroke === theme.fail && Math.abs(shape.half - 1.7) < 0.01;
    let edge = {by: Infinity, at: ''};
    let near = {by: Infinity, at: ''};
    for (const p of shape.points) {
      const inside = Math.min(p.x, w - p.x, p.y, h - p.y) - shape.half;
      const clear = shape.stroked && !scribble ? Math.min(...words.map((box) => distanceToBox(p, box))) - shape.half : Infinity;
      if (inside < edge.by) edge = {by: inside, at: `${p.x.toFixed(1)},${p.y.toFixed(1)}`};
      if (clear < near.by) near = {by: clear, at: `${p.x.toFixed(1)},${p.y.toFixed(1)}`};
    }
    if (edge.by < -SLACK) found.push(`${what}: ${shape.what}: leaves the box by ${(-edge.by).toFixed(2)} at ${edge.at}`);
    if (near.by < CLEAR - SLACK) found.push(`${what}: ${shape.what}: ${near.by.toFixed(2)} from the text at ${near.at}`);
  }
  return found;
}

const describeDrawing = (d: Drawing): string => `${d.kind} ${d.w}x${d.h} "${d.label}${d.sub ? ` / ${d.sub}` : ''}" ${JSON.stringify(d.activity ?? IDLE)} ${JSON.stringify(d.state ?? {})} at ${d.frame}`;

/** The context a symbol is handed in a box, as NodeCard and the shell work it out: on the board, at a frame of the video's clock. */
function contextOf(kind: NodeKind, {w = 270, h = 212, scale = 1.08, label = 'Data Center', sub, activity = IDLE, frame = 0, clock: video, glow = 0, failed = 0, dial}: {w?: number; h?: number; scale?: number; label?: string; sub?: string; activity?: Activity; frame?: number; clock?: number; glow?: number; failed?: number; dial?: Dial}): SymbolContext {
  const seed = seedOf(kind);
  const set = nodeCardText({w, h, scale, label, sub, kind, seed});
  const emblem = set.icon > 0 ? {cx: w / 2, cy: set.place.top + set.icon / 2, w: set.icon, h: set.icon} : null;
  return symbolContext({w, h, scale, seed, text: set.place, emblem, activity, ...(video !== undefined ? {clock: video} : {}), glow, failed, ...(dial ? {dial} : {})}, frame);
}
const marksOf = (kind: NodeKind, c: SymbolContext): Mark[] => symbolOf(kind)!.marks?.(c) ?? [];

describe('the machines of the hardware of a request', () => {
  it('are kinds of box, each drawn as a symbol of its own', () => {
    for (const kind of NEW) {
      expect(NODE_KINDS, kind).toContain(kind);
      expect(symbolOf(kind), kind).not.toBeNull();
    }
  });

  it.each(NEW)(`%s stays inside its box and ${CLEAR} px clear of its text, at every size, in everything it can be doing and every state`, (kind) => {
    const failures: string[] = [];
    let checked = 0;
    for (const [w, h, scale] of SIZES) {
      for (const {label, sub} of TEXTS) {
        if (!fitCardText(label, w, sub, {height: h}).fits) continue;
        const drawings: Drawing[] = [
          ...DOING.flatMap((activity) => [0, 6, 23, 41].map((frame) => ({kind, w, h, scale, label, sub, activity, frame}))),
          ...STATES.flatMap((state) => [6, 41].map((frame) => ({kind, w, h, scale, label, sub, frame, state}))),
          ...(kind === 'stopwatch' ? dials().flatMap((dial) => [0, 41].map((frame) => ({kind, w, h, scale, label, sub, frame, state: {dial, reading: true}}))) : []),
        ];
        for (const drawing of drawings) {
          failures.push(...strays(draw(drawing), drawing, describeDrawing(drawing)));
          checked++;
        }
      }
    }
    expect(checked).toBeGreaterThan(400);
    expect(failures.length, `${failures.length} shapes, the first:\n${failures.slice(0, 25).join('\n')}`).toBe(0);
  });

  /**
   * The longest repeating motion of each: a tower's beacon (its waves grow and pulse in less), a router's blinking
   * light, the slowest light of a data center's racks, a chip's glint, a processor's turn round its four cores, a
   * phone's spinner (its typing dots repeat in half of it). A stopwatch moves only with its count.
   */
  const PERIODS: Record<string, number> = {tower: TOWER_WAVES.beacon.every, router: ROUTER_LIGHTS.every, datacenter: RACK_LIGHTS.most, gpu: GPU_CORES.glintEvery, cpu: 4 * CPU_CORES.each, mobile: SPINNER.dots * SPINNER.step, stopwatch: 12};
  const LABELS: Record<string, {label: string; sub: string}> = {
    tower: {label: 'Cell Tower', sub: 'Wi-Fi'},
    router: {label: 'Router', sub: 'next hop'},
    datacenter: {label: 'Data Center', sub: 'Virginia'},
    gpu: {label: 'GPU', sub: 'GPU server'},
    cpu: {label: 'CPU', sub: 'front server'},
    mobile: {label: 'Phone', sub: 'order 42'},
    stopwatch: {label: 'Clock', sub: '0.88 s'},
  };

  it.each(NEW)('%s moves on twos through a whole period of its slowest motion, every frame of it inside its box and clear of its text, on both stages', (kind) => {
    const period = PERIODS[kind]!;
    const failures: string[] = [];
    // Video 1's box on the full stage, and the box of three rows on the 656 px stage, with a label and with a second line.
    const boxes = [
      {w: 270, h: 212, scale: 1.08, label: LABELS[kind]!.label},
      {w: 270, h: 149, scale: 0.76, ...LABELS[kind]!},
    ];
    const doing: Activity[] = [IDLE, {...IDLE, sending: 1, toward: {x: 1, y: 0}}, {...IDLE, receiving: 1, toward: {x: -1, y: 0}}, {...IDLE, waiting: 1}, {...IDLE, busy: 1}];
    const lit = [{}, {glow: 1}];
    let moves = 0;
    for (const box of boxes) {
      for (const activity of doing) {
        for (const state of lit) {
          let before = '';
          for (let frame = 0; frame <= period + 1; frame++) {
            const drawing: Drawing = {kind, ...box, activity, frame, state};
            const html = draw(drawing);
            if (frame % 2 === 1) {
              // Held for two frames: an odd frame is the even one before it.
              expect(html, describeDrawing(drawing)).toBe(before);
              continue;
            }
            if (frame > 0 && html !== before) moves++;
            failures.push(...strays(html, drawing, describeDrawing(drawing)));
            before = html;
          }
        }
      }
    }
    expect(failures.length, `${failures.length} shapes, the first:\n${failures.slice(0, 25).join('\n')}`).toBe(0);
    // It is drawn anew on twos, at least by the boil of the marker.
    expect(moves).toBeGreaterThan(period);
  });

  it('runs each repeating motion round in its period: the drawing that moves of itself at a frame is drawn again a period later', () => {
    // The boil of the marker repeats on a period of its own, so a motion is compared by what the symbol is handed to
    // draw, to a millionth of a pixel (a sine a whole turn on is not the same to the last bit).
    const rounded = (key: string, value: unknown): unknown => (typeof value === 'number' ? Math.round(value * 1e6) / 1e6 + 0 : value);
    const at = (kind: NodeKind, frame: number, activity: Activity, glow: number, part: (mark: Mark) => boolean): string =>
      JSON.stringify(marksOf(kind, contextOf(kind, {label: LABELS[kind]!.label, activity, glow, frame: 0, clock: frame})).filter(part), rounded);
    const repeats = (kind: NodeKind, period: number, activity: Activity = IDLE, glow = 0, part: (mark: Mark) => boolean = () => true): void => {
      const frames = Array.from({length: period / 2}, (_, k) => 2 * k);
      const drawings = frames.map((frame) => at(kind, frame, activity, glow, part));
      for (const [k, frame] of frames.entries()) expect(at(kind, frame + period, activity, glow, part), `${kind} at ${frame}`).toBe(drawings[k]);
      // And it moves within the period.
      expect(new Set(drawings).size, kind).toBeGreaterThan(1);
    };
    // A tower's waves grow out every TOWER_WAVES.grow frames as it sends; its beacon blinks every TOWER_WAVES.beacon.every.
    const waves = (mark: Mark): boolean => mark.kind === 'line' && mark.ink === 'glow';
    repeats('tower', TOWER_WAVES.grow, {...IDLE, sending: 1, toward: {x: 1, y: 0}}, 0, waves);
    repeats('tower', TOWER_WAVES.beacon.every);
    repeats('router', ROUTER_LIGHTS.every);
    repeats('router', 4 * ROUTER_LIGHTS.chase * 5 * 3, IDLE, 1);
    repeats('gpu', GPU_CORES.glintEvery);
    repeats('cpu', 4 * CPU_CORES.each * CPU_CORES.code / 2, IDLE, 1);
    repeats('mobile', SPINNER.dots * SPINNER.step, {...IDLE, waiting: 1});
    repeats('mobile', 16, {...IDLE, sending: 1, toward: {x: 1, y: 0}});
  });

  it('moves of itself by the video\'s clock: two scenes that draw it at one moment of the video hand it one drawing', () => {
    for (const kind of NEW) {
      for (const activity of [IDLE, {...IDLE, sending: 1, toward: {x: 1, y: 0}}, {...IDLE, waiting: 1}]) {
        const one = JSON.stringify(marksOf(kind, contextOf(kind, {activity, frame: 3, clock: 1201})));
        expect(JSON.stringify(marksOf(kind, contextOf(kind, {activity, frame: 77, clock: 1201}))), kind).toBe(one);
        expect(JSON.stringify(marksOf(kind, contextOf(kind, {activity, frame: 3, clock: 1200}))), kind).toBe(one);
      }
    }
  });

  it('is drawn the same at a frame whatever was drawn before it', () => {
    const drawings = (): string[] => NEW.flatMap((kind) => DOING.map((activity) => draw({kind, w: 270, h: 212, scale: 1.08, label: 'Data Center', activity, frame: 52})));
    const once = drawings();
    for (const frame of [3, 17, 200, 1001]) for (const kind of NEW) draw({kind, w: 270, h: 149, scale: 0.76, label: 'GPU', sub: 'GPU server', activity: {...IDLE, busy: 1}, frame});
    expect(drawings()).toEqual(once);
  });
});

describe('a lit machine', () => {
  const FRAMES = [0, 2, 4, 6, 8, 10, 12, 14, 16, 20, 24, 30, 40, 46];

  it('runs: each of the five machines drawn for the hardware works while it is highlighted, with no message', () => {
    for (const kind of MACHINES) {
      expect(working(contextOf(kind, {glow: 1})), kind).toBe(true);
      expect(working(contextOf(kind, {glow: 0.2})), kind).toBe(false);
      const differs = FRAMES.some((frame) => JSON.stringify(marksOf(kind, contextOf(kind, {glow: 1, clock: frame}))) !== JSON.stringify(marksOf(kind, contextOf(kind, {glow: 0, clock: frame}))));
      expect(differs, kind).toBe(true);
    }
  });

  it('is the only kind that does: every other symbol, a server, a model and a worker among them, draws lit as it did unlit', () => {
    const others = NODE_KINDS.filter((kind) => kind !== 'box' && !MACHINES.includes(kind));
    expect(others).toEqual(expect.arrayContaining(['server', 'llm', 'worker']));
    for (const kind of others) {
      for (const activity of [IDLE, {...IDLE, busy: 1}, {...IDLE, sending: 1, toward: {x: 1, y: 0}}]) {
        for (const frame of FRAMES) {
          const unlit = JSON.stringify(marksOf(kind, contextOf(kind, {activity, clock: frame})));
          expect(JSON.stringify(marksOf(kind, contextOf(kind, {activity, glow: 1, clock: frame}))), `${kind} ${JSON.stringify(activity)} at ${frame}`).toBe(unlit);
        }
      }
    }
  });
});

describe('a cell tower', () => {
  it('keeps its radio waves inside its box and clear of its label, at every size, as they grow, pulse or stand', () => {
    for (const [w, h, scale] of SIZES) {
      for (const {label, sub} of TEXTS) {
        if (!fitCardText(label, w, sub, {height: h}).fits) continue;
        for (const [activity, glow] of [[{...IDLE, sending: 1, toward: {x: 1, y: 0}}, 0], [{...IDLE, receiving: 1, toward: {x: 0, y: -1}}, 0], [IDLE, 1]] as const) {
          for (let frame = 0; frame < TOWER_WAVES.pulse; frame += 2) {
            const c = contextOf('tower', {w, h, scale, label, sub, activity, glow, clock: frame});
            const waves = marksOf('tower', c).filter((mark): mark is Extract<Mark, {kind: 'line'}> => mark.kind === 'line' && mark.ink === 'glow');
            for (const wave of waves) {
              for (const p of wave.points) {
                const what = `${w}x${h} "${label}" ${JSON.stringify(activity)} lit ${glow} at ${frame}: a wave at ${p.x.toFixed(1)},${p.y.toFixed(1)}`;
                expect(Math.min(p.x, w - p.x, p.y, h - p.y) - (c.border * wave.width) / 2, what).toBeGreaterThanOrEqual(0);
                expect(p.y, what).toBeLessThan(c.top - CLEAR);
              }
            }
          }
        }
      }
    }
  });

  it('draws its waves round its mast while it is lit or catches a message, growing out while it sends, and none at rest', () => {
    const glowing = (c: SymbolContext): number => marksOf('tower', c).filter((mark) => mark.kind === 'line' && mark.ink === 'glow').length;
    expect(glowing(contextOf('tower', {}))).toBe(0);
    expect(glowing(contextOf('tower', {glow: 1}))).toBe(4);
    expect(glowing(contextOf('tower', {activity: {...IDLE, receiving: 1, toward: {x: 0, y: -1}}}))).toBe(4);
    const radii = new Set<string>();
    for (let frame = 0; frame < TOWER_WAVES.grow; frame += 2) {
      const c = contextOf('tower', {activity: {...IDLE, sending: 1, toward: {x: 1, y: 0}}, clock: frame});
      for (const mark of marksOf('tower', c)) if (mark.kind === 'line' && mark.ink === 'glow') radii.add(Math.hypot(mark.points[0]!.x - c.w / 2, 0).toFixed(1));
    }
    expect(radii.size).toBeGreaterThan(4);
  });
});

describe('a stopwatch', () => {
  /** The hand of a stopwatch as its symbol hands it to be drawn: from the middle of its dial to its tip. */
  const handOf = (c: SymbolContext): {from: Point; to: Point; ink: string | undefined} => {
    const hand = marksOf('stopwatch', c).find((mark): mark is Extract<Mark, {kind: 'line'}> => mark.kind === 'line' && mark.width === 0.85)!;
    return {from: hand.points[0]!, to: hand.points[1]!, ink: hand.ink};
  };
  const angleOf = (hand: {from: Point; to: Point}): number => {
    const a = Math.atan2(hand.to.x - hand.from.x, hand.from.y - hand.to.y);
    return (a + 2 * Math.PI) % (2 * Math.PI);
  };

  it('turns its hand once round for every `turn` of the reading, clockwise from twelve', () => {
    for (const turn of [0.5, 1, 2, 10]) {
      for (const reading of [0, 0.03, 0.25, 0.88, 1, 1.72, 2, 2.5, 7.25]) {
        const dial: Dial = {reading, from: 0, run: 1, turn, color: COLOR_HEX.amber, press: 0};
        const hand = handOf(contextOf('stopwatch', {label: 'Clock', sub: '0.00 s', dial}));
        const expected = handAngle(reading, turn) % (2 * Math.PI);
        const diff = Math.abs(angleOf(hand) - expected);
        expect(Math.min(diff, 2 * Math.PI - diff), `${reading} with a turn of ${turn}`).toBeLessThan(1e-6);
        expect(handAngle(reading, turn)).toBeCloseTo((2 * Math.PI * reading) / turn, 9);
      }
    }
    // No count yet: the hand at twelve.
    expect(angleOf(handOf(contextOf('stopwatch', {label: 'Clock', sub: '0.00 s'})))).toBeCloseTo(0, 9);
  });

  it("shades what it has read, the slice a running count adds in the count's colour, and a whole dial once it has gone round", () => {
    const fills = (dial: Dial): Array<{ink: string; share: number}> =>
      marksOf('stopwatch', contextOf('stopwatch', {label: 'Clock', sub: '0.00 s', dial})).flatMap((mark) => (mark.kind === 'line' && mark.width === 0 && mark.fill ? [{ink: mark.fill.ink, share: mark.fill.share}] : []));
    const amber = COLOR_HEX.amber;
    expect(fills({reading: 0, from: 0, run: 0, turn: 2, color: amber, press: 0})).toEqual([]);
    expect(fills({reading: 0.88, from: 0.03, run: 1, turn: 2, color: amber, press: 0})).toEqual([
      {ink: 'box', share: STOPWATCH.rest},
      {ink: 'dial', share: STOPWATCH.slice},
    ]);
    // Settled: the slice is gone into the wedge.
    expect(fills({reading: 0.88, from: 0.03, run: 0, turn: 2, color: amber, press: 0})).toEqual([{ink: 'box', share: STOPWATCH.rest}]);
    // Past one turn: the whole dial, the part of the second turn stronger over it, the slice from where the turn began.
    expect(fills({reading: 2.5, from: 1.72, run: 1, turn: 2, color: amber, press: 0})).toEqual([
      {ink: 'box', share: STOPWATCH.rest},
      {ink: 'box', share: STOPWATCH.again},
      {ink: 'dial', share: STOPWATCH.slice},
    ]);
  });

  it('presses its crown as a count starts, and draws its hand in the red of failure while it is down', () => {
    const crownTop = (press: number): number => {
      const crown = marksOf('stopwatch', contextOf('stopwatch', {label: 'Clock', sub: '0.00 s', dial: {reading: 0, from: 0, run: 1, turn: 2, color: COLOR_HEX.amber, press}}))[0]!;
      if (crown.kind !== 'line') throw new Error('the crown is a line');
      return Math.min(...crown.points.map((p) => p.y));
    };
    expect(crownTop(1) - crownTop(0)).toBeCloseTo(STOPWATCH.press, 6);
    expect(handOf(contextOf('stopwatch', {label: 'Clock', failed: 1})).ink).toBe('fail');
    expect(handOf(contextOf('stopwatch', {label: 'Clock'})).ink).toBe('text');
  });

  it('puts its dial above its reading, or beside it where a second line leaves no room above, never on it', () => {
    for (const [w, h, scale] of SIZES) {
      for (const sub of [undefined, '0.88 s']) {
        const c = contextOf('stopwatch', {w, h, scale, label: 'Clock', sub});
        const place = dialOf(c);
        if (!place) continue;
        const {centre, radius} = place;
        const words = c.text.filter((box) => box.w > 0 && box.h > 0);
        for (const box of words) expect(distanceToBox(centre, box) - radius, `${w}x${h} ${sub ?? ''}`).toBeGreaterThanOrEqual(CLEAR);
      }
    }
    // On the 656 px stage with its reading the dial stands beside it, larger than it would be above.
    const tight = contextOf('stopwatch', {w: 270, h: 149, scale: 0.76, label: 'Clock', sub: '0.88 s'});
    const place = dialOf(tight)!;
    expect(place.centre.x).toBeLessThan(tight.left);
  });
});

describe("a phone's screen", () => {
  const screenOf = (activity: Activity, frame = 0): Mark[] => marksOf('mobile', contextOf('mobile', {label: 'Phone', activity, clock: frame})).slice(6);

  it('shows on a board what the phone is doing: a bubble it types into, a spinner while it waits, a tick when its answer comes, its apps at rest', () => {
    const apps = JSON.stringify(screenOf(IDLE));
    const typing = screenOf({...IDLE, sending: 1, toward: {x: 1, y: 0}});
    expect(typing[0]).toMatchObject({kind: 'line', closed: true, fill: {ink: 'panel', share: 0}});
    expect(typing.slice(1).map((mark) => mark.kind)).toEqual(['dot', 'dot', 'dot']);
    const answered = screenOf({...IDLE, happy: 1});
    expect(answered[0]).toMatchObject({kind: 'line', closed: true});
    expect(answered[1]).toMatchObject({kind: 'line', ink: 'glow', sharp: true});
    for (const drawing of [typing, answered]) expect(JSON.stringify(drawing)).not.toBe(apps);
    // The spinner: eight dots round the middle of the screen, one lit, the next one every SPINNER.step frames.
    const lit = (frame: number): number => screenOf({...IDLE, waiting: 1}, frame).findIndex((mark) => mark.kind === 'dot' && mark.ink === 'glow');
    for (let frame = 0; frame < SPINNER.dots * SPINNER.step; frame++) {
      const spinner = screenOf({...IDLE, waiting: 1}, frame);
      expect(spinner).toHaveLength(SPINNER.dots);
      expect(spinner.filter((mark) => mark.kind === 'dot' && mark.ink === 'glow')).toHaveLength(1);
      expect(lit(frame)).toBe(Math.floor(Math.floor(frame / 2) * 2 / SPINNER.step) % SPINNER.dots);
    }
  });

  it('shows its apps whatever the phone does in a 59-second Short, as it always has', () => {
    applyTemplate('sketch', 'short59');
    try {
      expect(theme.tempo.board).toBeUndefined();
      const apps = JSON.stringify(screenOf(IDLE));
      for (const activity of DOING) for (const frame of [0, 6, 23]) expect(JSON.stringify(screenOf(activity, frame)), JSON.stringify(activity)).toBe(apps);
    } finally {
      applyTemplate('sketch', 'short3');
    }
  });
});

describe('what a machine draws inside its outline', () => {
  /** The kinds that draw something standing free inside their outline: a chip's cores, racks, a puck and ports, a dial, a phone's screen. */
  const FREE: NodeKind[] = ['gpu', 'cpu', 'datacenter', 'router', 'stopwatch', 'mobile'];
  const toSegment = (p: Point, a: Point, b: Point): number => {
    const [dx, dy] = [b.x - a.x, b.y - a.y];
    const t = dx || dy ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy))) : 0;
    return Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy);
  };
  /** How far a point is from an outline, a loop of points. */
  const toRim = (p: Point, rim: readonly Point[]): number => Math.min(...rim.map((a, k) => toSegment(p, a, rim[(k + 1) % rim.length]!)));
  const insideRim = (p: Point, rim: readonly Point[]): boolean => {
    let inside = false;
    for (let k = 0, j = rim.length - 1; k < rim.length; j = k++) {
      const [a, b] = [rim[k]!, rim[j]!];
      if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
    }
    return inside;
  };
  /** The outline a kind's first pass runs round in a box. */
  const rimOf = (kind: NodeKind, c: SymbolContext): Point[] => symbolOf(kind)!.outline(c, c.inset).map(({x, y}) => ({x, y}));

  /**
   * What a kind draws standing free inside its outline, as against what is fixed to it: everything but a chip's pins
   * and the dot by its first pin (drawn first, as the model's chip draws them), a data center's fans on its roof and
   * the door at its foot, a stopwatch's crown, the stems under it and the button on its shoulder (drawn first), and
   * the camera, bar, buttons and screen edges of a phone (drawn first), whose screen counts only while it shows what
   * the phone does: its apps are drawn as they always were.
   */
  function freeMarks(kind: NodeKind, c: SymbolContext, rest: Mark[] | null): Mark[] {
    const marks = marksOf(kind, c);
    const rim = rimOf(kind, c);
    const roof = Math.min(...rim.map((p) => p.y));
    switch (kind) {
      case 'gpu':
      case 'cpu':
        return marks.slice(marks.findIndex((mark) => mark.kind === 'dot') + 1);
      case 'datacenter':
        // Its fans stand on its roof, over the roof line; its door stands on the ground, both its ends on the outline.
        return marks.filter((mark) => {
          if (mark.kind === 'dot') return true;
          if (mark.points.every((p) => p.y <= roof + 1.01)) return false;
          const ends = [mark.points[0]!, mark.points[mark.points.length - 1]!];
          return mark.closed === true || !ends.every((p) => toRim(p, rim) <= 2.5);
        });
      case 'stopwatch':
        return marks.slice(4);
      case 'mobile': {
        const screen = marks.slice(6);
        return rest && JSON.stringify(screen) === JSON.stringify(rest.slice(6)) ? [] : screen;
      }
      default:
        return marks;
    }
  }

  it.each(FREE)(`%s keeps what stands inside its outline ${CLEAR} px of clean board from wherever either pass can reach, at every size, with every text, in everything it does`, (kind) => {
    const failures: string[] = [];
    let checked = 0;
    const doing: Activity[] = kind === 'mobile' ? [{...IDLE, sending: 1, toward: {x: 1, y: 0}}, {...IDLE, waiting: 1}, {...IDLE, happy: 1}] : [IDLE, ...DOING.slice(-1)];
    for (const [w, h, scale] of SIZES) {
      for (const {label, sub} of [...TEXTS, {label: 'CPU', sub: 'your shop'}, {label: 'AI Chip', sub: 'GPU server'}]) {
        if (!fitCardText(label, w, sub, {height: h}).fits) continue;
        for (const activity of doing) {
          for (const dial of kind === 'stopwatch' ? [undefined, ...dials()] : [undefined]) {
            for (const frame of [0, 6, 23]) {
              const c = contextOf(kind, {w, h, scale, label, sub, activity, clock: frame, ...(dial ? {dial} : {})});
              const rest = kind === 'mobile' ? marksOf(kind, contextOf(kind, {w, h, scale, label, sub, clock: frame})) : null;
              const rim = rimOf(kind, c);
              const need = passReach(c.border) + CLEAR;
              for (const mark of freeMarks(kind, c, rest)) {
                checked++;
                const points = mark.kind === 'dot' ? [mark.c] : mark.points;
                // Its half width, and as far as it wavers on a boil: a dot's middle moves 0.3 px, a line's points as far as its jitter takes them.
                const half = mark.kind === 'dot' ? mark.r + c.border * 0.25 + 0.3 : (c.border * mark.width) / 2 + 1.25 * (mark.jitter ?? 0.5);
                const what = `${kind} ${w}x${h} "${label}${sub ? ` / ${sub}` : ''}" ${JSON.stringify(activity)}${dial ? ` reading ${dial.reading}` : ''} at ${frame}: a ${mark.kind}`;
                for (const p of points) {
                  if (!insideRim(p, rim)) failures.push(`${what} at ${p.x.toFixed(1)},${p.y.toFixed(1)} is outside its outline`);
                  else if (toRim(p, rim) - half < need - SLACK) failures.push(`${what} at ${p.x.toFixed(1)},${p.y.toFixed(1)} is ${(toRim(p, rim) - half).toFixed(2)} px from the outline, under ${need.toFixed(2)}`);
                }
              }
            }
          }
        }
      }
    }
    expect(checked).toBeGreaterThan(kind === 'mobile' ? 100 : 1000);
    expect(failures.length, `${failures.length} points, the first:\n${[...new Set(failures)].slice(0, 25).join('\n')}`).toBe(0);
  });

  it('is clear of every pass as drawn: neither pass reaches further in than passReach, whatever the seed of the box or the boil', () => {
    let worst = 0;
    for (const kind of FREE) {
      for (const [w, h, scale, label, sub] of [[270, 212, 1.08, 'CPU', 'your shop'], [270, 149, 0.76, 'CPU', 'your shop'], [310, 243, 1.24, 'Data Center', undefined], [176, 141, 0.7, 'GPU', undefined]] as const) {
        for (let seed = 1; seed <= 30; seed++) {
          const set = nodeCardText({w, h, scale, label, sub, kind, seed});
          const emblem = set.icon > 0 ? {cx: w / 2, cy: set.place.top + set.icon / 2, w: set.icon, h: set.icon} : null;
          for (const boil of [0, 1, 2]) {
            const c = symbolContext({w, h, scale, seed, text: set.place, emblem, activity: IDLE}, boil * 8);
            const rim = rimOf(kind, c);
            const {first, second} = symbolPasses(c, symbolOf(kind)!, keepOut(w, h, {...set.place, ink: textInkOf(set.place)}, c.border));
            const halves = [(c.border * FIRST_PASS.width) / 2, (c.border * (SECOND_PASS.width + SECOND_LIT)) / 2];
            [first, second].forEach((pass, k) => {
              for (const p of pass.line ?? []) {
                if (!insideRim(p, rim)) continue;
                const reach = toRim(p, rim) + halves[k]!;
                worst = Math.max(worst, reach - passReach(c.border));
                expect(reach, `${kind} ${w}x${h} seed ${seed} boil ${boil}: pass ${k + 1} at ${p.x.toFixed(1)},${p.y.toFixed(1)}`).toBeLessThanOrEqual(passReach(c.border) + SLACK);
              }
            });
          }
        }
      }
    }
    // And the bound is not slack: some pass comes within a couple of pixels of it.
    expect(worst).toBeGreaterThan(-2.5);
  });
});

describe('a box whose kind a set changes', () => {
  const visual = (): ResolvedDiagram => ({
    type: 'diagram',
    rows: [['dc']],
    nodes: [{id: 'dc', kind: 'datacenter', label: 'Data Center'}],
    edges: [],
    steps: [
      {frame: 30, do: 'set', id: 'dc', kind: 'gpu', label: 'Model'},
      {frame: 90, do: 'set', id: 'dc', label: 'Model 2'},
      {frame: 150, do: 'set', id: 'dc', kind: 'gpu', sub: 'busy'},
    ],
  });
  const was = (frame: number, tempo = theme.tempo): Redraw | undefined => computeDiagramState(visual(), frame, {sceneFrames: 300, tempo}).nodes[0]!.was;

  it(`is drawn again on a board for ${REDRAW_FRAMES} frames after its kind changes, and only then`, () => {
    expect(was(29)).toBeUndefined();
    // In the colour it was drawn in: its kind's, the data center's violet.
    for (let elapsed = 0; elapsed < REDRAW_FRAMES; elapsed++) expect(was(30 + elapsed)).toEqual({kind: 'datacenter', label: 'Data Center', sub: undefined, color: COLOR_HEX.violet, elapsed});
    expect(was(30 + REDRAW_FRAMES)).toBeUndefined();
    // A new label, or a set that names the kind it already is, is no change of kind.
    for (const frame of [90, 95, 150, 155]) expect(was(frame)).toBeUndefined();
    // Off a board, it changes at once, as it always has.
    for (const frame of [30, 35, 41]) expect(was(frame, STEADY_TEMPO)).toBeUndefined();
  });

  it('is drawn again only for a change to or from a hardware kind: a program that becomes an MCP server, as in video 1, changes at once', () => {
    const between = (from: NodeKind, to: NodeKind): ResolvedDiagram => ({type: 'diagram', rows: [['srv']], nodes: [{id: 'srv', kind: from, label: 'Program'}], edges: [], steps: [{frame: 30, do: 'set', id: 'srv', kind: to, label: 'Server'}]});
    const drawnAgain = (visual: ResolvedDiagram): boolean => [30, 35, 41].some((frame) => computeDiagramState(visual, frame, {sceneFrames: 300, tempo: theme.tempo}).nodes[0]!.was !== undefined);
    expect(drawnAgain(between('box', 'mcp'))).toBe(false);
    expect(drawnAgain(between('server', 'llm'))).toBe(false);
    expect(computeDiagramState(between('box', 'mcp'), 30, {sceneFrames: 300, tempo: theme.tempo}).nodes[0]!.kind).toBe('mcp');
    for (const [from, to] of [['server', 'cpu'], ['cpu', 'server'], ['mobile', 'cpu'], ['datacenter', 'gpu'], ['router', 'tower'], ['clock', 'stopwatch']] as const) expect(drawnAgain(between(from, to)), `${from} to ${to}`).toBe(true);
  });

  it('is drawn in as its new kind when it is still coming in, or a set of its kind is what brings it in, never as its old kind whole', () => {
    // Built: nothing stands until a step names it, and here the first step that names the data center changes its kind.
    const built: ResolvedDiagram = {...visual(), build: true, kept: [], steps: [{frame: 30, do: 'set', id: 'dc', kind: 'gpu', label: 'Model'}]};
    for (let frame = 28; frame < 30 + REDRAW_FRAMES + 2; frame++) {
      const dc = computeDiagramState(built, frame, {sceneFrames: 300, tempo: theme.tempo}).nodes[0]!;
      expect(dc.was, `${frame}`).toBeUndefined();
      if (frame >= 30) expect(dc.kind, `${frame}`).toBe('gpu');
      expect(dc.appear, `${frame}`).toBe(frame < 30 ? 0 : computeDiagramState(built, frame, {sceneFrames: 300, tempo: theme.tempo}).nodes[0]!.appear);
    }
    expect(computeDiagramState(built, 30, {sceneFrames: 300, tempo: theme.tempo}).nodes[0]!.appear).toBeLessThan(0.01);
    // Still coming in, as the scene opens: changed four frames in, it goes on coming in as the chip.
    const opening: ResolvedDiagram = {...visual(), steps: [{frame: 4, do: 'set', id: 'dc', kind: 'gpu', label: 'Model'}]};
    const coming = computeDiagramState(opening, 4, {sceneFrames: 300, tempo: theme.tempo}).nodes[0]!;
    expect(coming.appear).toBeLessThan(0.99);
    for (let frame = 4; frame < 4 + REDRAW_FRAMES; frame++) expect(computeDiagramState(opening, frame, {sceneFrames: 300, tempo: theme.tempo}).nodes[0]!.was, `${frame}`).toBeUndefined();
  });

  it('fades and shrinks its old body inside its box while the new one is drawn in, and then draws only the new one', () => {
    const [w, h, scale] = [270, 212, 1.08];
    /** The first pass round the body of a kind with its label, as the box of id "dc" draws it at a frame. */
    const outline = (kind: NodeKind, label: string, frame: number): string => {
      const seed = seedOf('dc');
      const set = nodeCardText({w, h, scale, label, kind, seed});
      const emblem = set.icon > 0 ? {cx: w / 2, cy: set.place.top + set.icon / 2, w: set.icon, h: set.icon} : null;
      const c = symbolContext({w, h, scale, seed, text: set.place, emblem, activity: IDLE}, frame);
      return symbolPasses(c, symbolOf(kind)!, keepOut(w, h, {...set.place, ink: textInkOf(set.place)}, c.border)).first.d;
    };
    const card = (frame: number, redraw?: Redraw): string => {
      clock.frame = frame;
      return renderToStaticMarkup(React.createElement(NodeCard, {box: {cx: w / 2, cy: h / 2, w, h}, id: 'dc', scale, kind: 'gpu', label: 'Model', color: COLOR_HEX.violet, appear: 1, activity: IDLE, ...(redraw ? {was: redraw} : {})}));
    };
    let opacity = 2;
    for (let elapsed = 0; elapsed < REDRAW_FRAMES; elapsed++) {
      const html = card(40 + elapsed, {kind: 'datacenter', label: 'Data Center', sub: undefined, color: COLOR_HEX.violet, elapsed});
      // Both bodies, the old under the new, which is drawn in from nothing as an entering box is.
      const old = outline('datacenter', 'Data Center', 40 + elapsed);
      const now = outline('gpu', 'Model', 40 + elapsed);
      expect(html, `${elapsed}`).toContain(`d="${old}"`);
      if (elapsed === 0) expect(html).not.toContain(`d="${now}"`);
      else {
        expect(html, `${elapsed}`).toContain(`d="${now}"`);
        expect(html.indexOf(`d="${old}"`)).toBeLessThan(html.indexOf(`d="${now}"`));
      }
      const style = /opacity:([\d.]+);transform:scale\(([\d.]+)\)/.exec(html)!;
      const [fade, shrink] = [Number(style[1]), Number(style[2])];
      expect(fade, `${elapsed}`).toBeLessThanOrEqual(opacity);
      expect(shrink).toBeGreaterThanOrEqual(1 - REDRAW_SHRINK - 1e-9);
      expect(shrink).toBeLessThanOrEqual(1);
      if (elapsed >= REDRAW_FADE) expect(fade).toBe(0);
      opacity = fade;
      // Everything of both stays inside the box: the old body shrinks towards its middle.
      for (const shape of inkedIn(html)) for (const p of shape.points) expect(Math.min(p.x, w - p.x, p.y, h - p.y) - shape.half, `${elapsed}: ${shape.what}`).toBeGreaterThanOrEqual(-SLACK);
    }
    expect(opacity).toBe(0);
  });

  it('stands as the new kind from the first frame of a carried scene that restates it at "@start": nothing is drawn again', () => {
    // The fixture's recap zooms into the building's chip; the next scene carries the picture on and restates the chip.
    const story = storyboardV2Schema.parse(JSON.parse(fs.readFileSync('tests/fixtures/shorts3/hardware.json', 'utf8')));
    const props = resolveStoryboard(story, estimateTiming(story, 'en', 0.99), {brand: {...DEFAULT_BRAND, template: 'sketch'}, episode: 1});
    const [recap, next] = ['recap', 'next'].map((id) => props.scenes.find((scene) => scene.id === id)!.visual as ResolvedDiagram) as [ResolvedDiagram, ResolvedDiagram];
    expect(samePicture(recap, next, STAGE)).toBe(true);
    const rolled = preRoll(next, CARRY_PRE_ROLL);
    for (const frame of [0, 1, 6, 11]) {
      const dc = computeDiagramState(rolled, CARRY_PRE_ROLL + frame, {sceneFrames: 300, tempo: theme.tempo}).nodes.find((node) => node.id === 'dc')!;
      expect(dc.kind, `${frame}`).toBe('gpu');
      expect(dc.was, `${frame}`).toBeUndefined();
    }
  });
});

describe('the test storyboard of the hardware (tests/fixtures/shorts3/hardware.json)', () => {
  const FIXTURE = 'tests/fixtures/shorts3/hardware.json';
  const read = (): unknown => JSON.parse(fs.readFileSync(FIXTURE, 'utf8'));
  const story = storyboardV2Schema.parse(read());
  const diagrams = story.scenes.flatMap((scene) => (scene.visual.type === 'diagram' ? [scene.visual] : []));
  const steps = diagrams.flatMap((visual) => visual.steps ?? []);

  it('uses every new piece: the six kinds, both media, a locked message and broadcast, every stamp, a reading, a redraw and the phone', () => {
    const kinds = new Set(diagrams.flatMap((visual) => visual.nodes.map((node) => node.kind)));
    for (const kind of ['tower', 'router', 'datacenter', 'gpu', 'cpu', 'stopwatch', 'mobile'] as const) expect(kinds, kind).toContain(kind);
    const media = new Set(diagrams.flatMap((visual) => (visual.edges ?? []).flatMap((edge) => ('medium' in edge && edge.medium ? [edge.medium] : []))));
    expect([...media].sort()).toEqual(['fiber', 'radio']);
    expect(steps.some((step) => step.do === 'send' && step.lock === true)).toBe(true);
    expect(steps.some((step) => step.do === 'broadcast' && step.lock === true)).toBe(true);
    expect(new Set(steps.flatMap((step) => (step.do === 'stamp' ? [step.stamp] : [])))).toEqual(new Set(['ok', 'fail', 'locked', 'unlocked', 'none']));
    const readings = steps.flatMap((step) => (step.do === 'count' && step.where === 'sub' ? [step] : []));
    expect(readings.some((step) => step.decimals === 2 && step.turn === 2 && (step.from ?? 0) < step.to)).toBe(true);
    expect(readings.some((step) => step.from === step.to)).toBe(true);
    expect(steps.some((step) => step.do === 'set' && step.kind !== undefined)).toBe(true);
  });

  it('passes the checks of the channel, at the pace and tempo of its voice, with no error and no warning, on the full stage and on the 656 px stage', () => {
    for (const stage of [undefined, {...STAGE, height: 656}]) {
      const inspection = inspectStoryboard(read(), ['en'], {format: 'short3', voiced: () => false, ...(stage ? {stage} : {})});
      expect(inspection.issues, `stage ${stage?.height ?? 'of the channel'}`).toEqual([]);
      expect(inspection.ok).toBe(true);
    }
  });

  it('draws its phone typing, waiting and cheering, and its boxes lit, as the scenes act it out; each frame a pure function of the frame', () => {
    const props = resolveStoryboard(story, estimateTiming(story, 'en', 0.99), {brand: {...DEFAULT_BRAND, template: 'sketch'}, episode: 1});
    const seen = new Set<string>();
    for (const scene of props.scenes) {
      if (scene.visual.type !== 'diagram') continue;
      const visual = scene.visual;
      const frames = Array.from({length: Math.ceil(scene.durationInFrames / 6)}, (_, k) => 6 * k);
      const states = new Map(frames.map((frame) => [frame, JSON.stringify(computeDiagramState(visual, frame, {sceneFrames: scene.durationInFrames, tempo: theme.tempo}))]));
      for (const frame of [...frames].reverse()) expect(JSON.stringify(computeDiagramState(visual, frame, {sceneFrames: scene.durationInFrames, tempo: theme.tempo})), `${scene.id} ${frame}`).toBe(states.get(frame));
      for (const frame of frames) {
        for (const node of computeDiagramState(visual, frame, {sceneFrames: scene.durationInFrames, tempo: theme.tempo}).nodes) {
          if (node.kind === 'mobile') for (const doing of ['sending', 'waiting', 'happy'] as const) if (node.activity[doing] > 0.3) seen.add(`phone ${doing}`);
          if (node.glow > 0.3 && MACHINES.includes(node.kind)) seen.add(`lit ${node.kind}`);
          if (node.dial && node.dial.run > 0.5) seen.add('dial running');
          if (node.was) seen.add('redraw');
          if (node.mark?.held) seen.add(`stamp ${node.mark.type}`);
        }
      }
    }
    expect([...seen].sort()).toEqual(
      expect.arrayContaining(['dial running', 'lit datacenter', 'lit gpu', 'lit router', 'phone happy', 'phone sending', 'phone waiting', 'redraw', 'stamp fail', 'stamp locked', 'stamp ok', 'stamp unlocked']),
    );
  });
});
