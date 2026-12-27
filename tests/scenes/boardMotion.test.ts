/**
 * How the pieces of a 3-minute Short move on the white board and the dark one: the numbers measured from the two
 * reference explainers (the table "Our pieces: the numbers to build to", in docs/DESIGN_3MIN.md), as the state of
 * each piece at given frames. A 59-second Short has none of this: its tempo names no motion of a board, and
 * tests/scenes/tempo.test.ts holds every one of its scenes to what it always drew.
 */
import {afterEach, describe, expect, it, vi} from 'vitest';
import {DEFAULT_BRAND, TEMPLATE_IDS} from '../../src/core/brand';
import type {ResolvedAgenda, ResolvedCode, ResolvedDiagram, ResolvedRecap} from '../../src/core/resolve';
import {partOpenings} from '../../src/video/Short';
import {sectionsAt} from '../../src/video/chrome/sections';
import {enterInk} from '../../src/video/design/sketch/Shell';
import {cssEase, easeIn, easeInOut, easeOut, easeOutQuint, popAt} from '../../src/video/kit/anim';
import {QUIET, computeCardsState} from '../../src/video/scenes/cards/state';
import {computeCodeState} from '../../src/video/scenes/code/state';
import {edgeLabelFade, hopLengths, layoutDiagram} from '../../src/video/scenes/diagram/layout';
import {HOP_FRAMES, computeDiagramState} from '../../src/video/scenes/diagram/state';
import {sceneFade, type SceneRole} from '../../src/video/scenes/transition';
import {BOARD_MOTION, BOARD_TEMPO, STEADY_TEMPO, TEMPLATES} from '../../src/video/templates';
import {STAGE, applyTemplate, dimTo, tempoOf, theme} from '../../src/video/theme';

vi.mock('../../src/video/fonts.gen', () => ({fontsLoaded: Promise.resolve([])}));

afterEach(() => applyTemplate(DEFAULT_BRAND.template));

const tempo = BOARD_TEMPO;
const diagram = (steps: ResolvedDiagram['steps'], more: Partial<ResolvedDiagram> = {}): ResolvedDiagram => ({
  type: 'diagram',
  rows: [['a'], ['b']],
  nodes: [
    {id: 'a', kind: 'client', label: 'A'},
    {id: 'b', kind: 'server', label: 'B'},
  ],
  edges: [{from: 'a', to: 'b'}],
  steps,
  ...more,
});
/** Every arrow as long as this, in px. */
const long = (px: number) => () => px;
const at = (visual: ResolvedDiagram, frame: number, px?: number) => computeDiagramState(visual, frame, {tempo, ...(px === undefined ? {} : {hopLength: long(px)})});
const node = (visual: ResolvedDiagram, id: string, frame: number, px?: number) => at(visual, frame, px).nodes.find((entry) => entry.id === id)!;

describe('the tempo of the boards', () => {
  it('is the tempo of a 3-minute Short on the white board and the dark one, and of no 59-second Short', () => {
    for (const id of ['sketch', 'blackboard'] as const) {
      expect(tempoOf(TEMPLATES[id], 'short3')).toBe(BOARD_TEMPO);
      applyTemplate(id, 'short3');
      expect(theme.tempo.board).toBe(BOARD_MOTION);
    }
    for (const id of TEMPLATE_IDS) {
      expect(tempoOf(TEMPLATES[id], 'short59').board, id).toBeUndefined();
      expect(tempoOf(TEMPLATES[id], undefined).board, id).toBeUndefined();
      applyTemplate(id);
      expect(theme.tempo, id).toBe(STEADY_TEMPO);
    }
  });

  it('holds the numbers of the table', () => {
    expect(BOARD_MOTION).toEqual({
      travel: {speed: 11.3, least: 18, most: 54, short: 28, replyGap: 10, burstGap: 15},
      arrival: {delay: 1, rise: 10, hold: 4, fall: 10},
      ping: {from: 1.55, faint: 0.12, close: 10, hold: 2, open: 10, to: 1.5},
      highlight: {rise: 18, fall: 15},
      line: {labelFrom: 2, label: 3},
      enter: {outline: 12, inkFrom: 4, ink: 4},
      pop: {overshoot: 0.012},
      count: {fade: 4},
      card: {fade: 4, rise: 0.08, riseFrames: 8},
      sweep: {frames: 21, gap: 10},
      tick: {delay: 5, fade: 8, from: 0.63, grow: 3, settle: 0.7, settleFrames: 14, takeaway: 6},
      dim: {level: 0.4, frames: 14},
      change: {emptyAtPart: 15},
      section: {fade: 6, underline: 18},
      code: {panel: 4, line: 11, each: 6, apart: 4, others: 0.34, note: 6},
      underline: 18,
      header: {leave: 15, rise: 24},
    });
    // 338 px a second at 30 frames a second.
    expect(BOARD_MOTION.travel.speed * 30).toBeCloseTo(338, -1);
  });
});

describe('travel: a message on an arrow', () => {
  const visual = diagram([{frame: 40, listed: 0, do: 'send', path: ['a', 'b']}]);

  it('keeps one speed, so the time follows the length of the arrow, held to 18 to 54 frames', () => {
    const lands = (px: number): number => {
      let frame = 40;
      while (at(visual, frame, px).packets.length > 0) frame++;
      return frame - 40;
    };
    expect(lands(226)).toBe(20);
    expect(lands(339)).toBe(30);
    expect(lands(452)).toBe(40);
    expect(lands(60)).toBe(18);
    expect(lands(2000)).toBe(54);
    // Without the length of its arrow it takes what a message always took.
    expect(at(visual, 40 + HOP_FRAMES - 1).packets).toHaveLength(1);
    expect(at(visual, 40 + HOP_FRAMES).packets).toHaveLength(0);
  });

  it('moves the same distance every frame, and stops about its own length short of the box it goes to', () => {
    const steps = Array.from({length: 30}, (_, k) => at(visual, 40 + k, 339).packets[0]!.t);
    expect(steps[0]).toBe(0);
    for (let k = 1; k < 30; k++) expect(steps[k]! - steps[k - 1]!).toBeCloseTo((1 - 28 / 339) / 30, 10);
    // In px: 11.3 a frame less the stretch it does not travel.
    expect((steps[1]! - steps[0]!) * 339).toBeCloseTo((339 - 28) / 30, 6);
    expect(steps[29]! * 339).toBeLessThan(339 - 28);
  });

  it('fades in over 5 frames while it is already moving and out over its last 5', () => {
    const shown = (frame: number): number => at(visual, frame, 339).packets[0]?.opacity ?? 0;
    expect([40, 41, 42, 43, 44, 45].map(shown)).toEqual([0.2, 0.4, 0.6, 0.8, 1, 1]);
    expect([65, 66, 67, 68, 69, 70].map(shown)).toEqual([1, 0.8, 0.6, 0.4, 0.2, 0]);
    expect(shown(39)).toBe(0);
  });

  it('leaves the arrow as it is while a message is on it', () => {
    for (let frame = 30; frame < 90; frame++) expect(at(visual, frame, 339).edges[0]!.active).toBe(0);
    // At the steady tempo the arrow lights up under a message, as it always did.
    expect(computeDiagramState(visual, 48).edges[0]!.active).toBe(1);
  });

  it('sends a reply 10 frames after its request has gone', () => {
    const reply = diagram([{frame: 40, listed: 0, do: 'send', path: ['a', 'b', 'a']}]);
    const going = (frame: number): string[] => at(reply, frame, 226).packets.map((packet) => `${packet.from}>${packet.to}`);
    expect(going(59)).toEqual(['a>b']);
    for (let frame = 60; frame < 70; frame++) expect(going(frame)).toEqual([]);
    expect(going(70)).toEqual(['b>a']);
    expect(going(89)).toEqual(['b>a']);
    expect(going(90)).toEqual([]);
    // A message that goes on to a third box does not wait.
    const on = diagram([{frame: 40, listed: 0, do: 'send', path: ['a', 'b', 'c']}], {
      rows: [['a'], ['b'], ['c']],
      nodes: [
        {id: 'a', kind: 'client', label: 'A'},
        {id: 'b', kind: 'server', label: 'B'},
        {id: 'c', kind: 'database', label: 'C'},
      ],
      edges: [
        {from: 'a', to: 'b'},
        {from: 'b', to: 'c'},
      ],
    });
    expect(at(on, 60, 226).packets.map((packet) => `${packet.from}>${packet.to}`)).toEqual(['b>c']);
  });

  it('sends a stream one message every 15 frames at the same speed, closer when its scene is about to end', () => {
    const stream = diagram([{frame: 40, listed: 0, do: 'send', path: ['a', 'b'], count: 3}]);
    const count = (frame: number): number => at(stream, frame, 339).packets.length;
    expect([40, 54, 55, 69, 70, 84, 85, 99, 100].map(count)).toEqual([1, 1, 2, 2, 2, 2, 1, 1, 0]);
    // With room for only 8 frames between them before the scene leaves, they set off 8 apart and are all on the arrow at once.
    const hurried = computeDiagramState(stream, 57, {tempo, hopLength: long(339), sceneFrames: 40 + 13 + 18 + 2 * 8});
    expect(hurried.packets.map((packet) => packet.key)).toEqual(['0-0-0', '0-1-0', '0-2-0']);
  });

  it('measures an arrow along its curve, the same whichever way round it is asked for', () => {
    const laid = diagram([]);
    const layout = layoutDiagram(laid, STAGE);
    const length = hopLengths(laid, layout);
    expect(length('a', 'b')).toBeGreaterThan(20);
    expect(length('a', 'b')).toBe(length('b', 'a'));
    expect(length('a', 'c')).toBeUndefined();
    // Two boxes one above the other: the arrow is about as long as the gap between them.
    const gap = layout.boxes.b!.cy - layout.boxes.b!.h / 2 - (layout.boxes.a!.cy + layout.boxes.a!.h / 2);
    expect(length('a', 'b')!).toBeGreaterThan(gap - 40);
    expect(length('a', 'b')!).toBeLessThan(gap + 10);
  });
});

describe('arrival: the box a message reaches', () => {
  it('answers with its ring a frame after the message has gone: up over 10 frames easing out, 4 held, down over 10', () => {
    const visual = diagram([{frame: 40, listed: 0, do: 'send', path: ['a', 'b']}]);
    const ring = (frame: number): number => node(visual, 'b', frame, 226).pulse;
    const gone = 60;
    expect(ring(gone)).toBe(0);
    expect(ring(gone + 1)).toBe(0);
    expect(ring(gone + 6)).toBeCloseTo(easeOut(0.5), 10);
    for (const frame of [gone + 11, gone + 13, gone + 15]) expect(ring(frame)).toBe(1);
    expect(ring(gone + 20)).toBeCloseTo(1 - easeIn(0.5), 10);
    expect(ring(gone + 25)).toBe(0);
  });
});

describe('ping ring: a pulse step', () => {
  const visual = diagram([{frame: 30, listed: 0, do: 'pulse', ids: ['a']}]);

  it('closes on the box from 1.55 times its size and 12% strong over 10 frames, holds 2, and opens to 1.5 times over 10 as it fades', () => {
    const ping = (frame: number) => node(visual, 'a', frame).ping;
    expect(ping(29)).toBeUndefined();
    expect(ping(30)).toEqual({scale: 1.55, strength: 0.12});
    expect(ping(35)!.scale).toBeCloseTo(1.55 - 0.55 * easeOut(0.5), 10);
    expect(ping(35)!.strength).toBeCloseTo(0.12 + 0.88 * easeOut(0.5), 10);
    expect(ping(40)).toEqual({scale: 1, strength: 1});
    expect(ping(41)).toEqual({scale: 1, strength: 1});
    expect(ping(47)!.scale).toBeCloseTo(1 + 0.5 * easeIn(0.5), 10);
    expect(ping(47)!.strength).toBeCloseTo(1 - easeIn(0.5), 10);
    expect(ping(51)!.scale).toBeLessThan(1.5);
    // 22 frames in all.
    expect(ping(52)).toBeUndefined();
    // Closing eases out: most of the way in the first half.
    expect(ping(35)!.scale).toBeLessThan(1.1);
  });

  it('is all a pulse draws: the box is not lit and keeps its size, and the other box is left alone', () => {
    for (let frame = 25; frame < 60; frame++) {
      expect(node(visual, 'a', frame).pulse).toBe(0);
      expect(node(visual, 'b', frame).ping).toBeUndefined();
    }
    // At the steady tempo a pulse is one swell, and there is no ring of this kind.
    expect(computeDiagramState(visual, 43).nodes[0]).toMatchObject({pulse: 1});
    expect(computeDiagramState(visual, 43).nodes[0]!.ping).toBeUndefined();
  });
});

describe('highlight and dim', () => {
  const visual = diagram([
    {frame: 30, listed: 0, do: 'highlight', ids: ['a']},
    {frame: 30, listed: 1, do: 'dim', ids: ['b']},
    {frame: 100, listed: 2, do: 'clear'},
  ]);

  it('brings a highlight in over 18 frames easing out and takes it out over 15', () => {
    const glow = (frame: number): number => node(visual, 'a', frame).glow;
    expect(glow(30)).toBe(0);
    expect(glow(39)).toBeCloseTo(easeOut(0.5), 10);
    expect(glow(48)).toBe(1);
    expect(glow(99)).toBe(1);
    expect(glow(105)).toBeCloseTo(1 - easeOut(5 / 15), 10);
    expect(glow(115)).toBe(0);
    // An underline under its words is drawn as far as the highlight has risen: two thirds of it in the first 5 or 6 frames.
    expect(BOARD_MOTION.underline).toBe(BOARD_MOTION.highlight.rise);
    expect(glow(35)).toBeGreaterThan(0.6);
    expect(glow(36)).toBeGreaterThan(0.66);
  });

  it('dims what is not discussed over 14 frames easing out, half of the drop in the first 3, and brings it back the same way', () => {
    const dim = (frame: number): number => node(visual, 'b', frame).dim;
    expect(dim(30)).toBe(0);
    expect(dim(33)).toBeGreaterThan(0.5);
    expect(dim(37)).toBeCloseTo(easeOut(0.5), 10);
    expect(dim(44)).toBe(1);
    expect(dim(107)).toBeCloseTo(1 - easeOut(0.5), 10);
    expect(dim(114)).toBe(0);
    // The box in focus stays at exactly full.
    for (let frame = 0; frame < 130; frame++) expect(node(visual, 'a', frame).dim).toBe(0);
  });

  it('draws what is dimmed at 40% on a board, whatever share each piece used to lose', () => {
    applyTemplate('sketch', 'short3');
    for (const steady of [0, 0.45, 0.5, 0.68, 0.72, 0.75]) {
      expect(dimTo(1, steady)).toBeCloseTo(0.4, 10);
      expect(dimTo(0, steady)).toBe(1);
      expect(dimTo(0.5, steady)).toBeCloseTo(0.7, 10);
    }
    expect(dimTo(1, 0.5)).toBeGreaterThanOrEqual(0.35);
    expect(dimTo(1, 0.5)).toBeLessThanOrEqual(0.44);
    // In a 59-second Short each piece loses what it always lost.
    applyTemplate('sketch');
    expect(dimTo(1, 0.68)).toBe(1 - 0.68 * 1);
    expect(dimTo(0.3, 0.72)).toBe(1 - 0.72 * 0.3);
  });
});

describe('line draw-on and a box that enters', () => {
  it('draws a line over 17 frames along the curve browsers call "ease", and fades its label in over 3 frames from frame 2', () => {
    const visual = diagram([{frame: 30, listed: 0, do: 'show', ids: ['a>b']}], {edges: [{from: 'a', to: 'b', hidden: true, label: 'calls'}]});
    const draw = (frame: number): number => at(visual, frame).edges[0]!.draw;
    expect(draw(30)).toBe(0);
    for (let k = 1; k <= 17; k++) expect(draw(30 + k)).toBeCloseTo(cssEase(k / 17), 10);
    expect(draw(47)).toBe(1);
    // A slow first frame, fastest in the first third, a long settle.
    const speed = (k: number): number => draw(30 + k) - draw(30 + k - 1);
    expect(speed(1)).toBeLessThan(speed(3));
    expect(Math.max(...[1, 2, 3, 4, 5, 6].map(speed))).toBeGreaterThan(Math.max(...[7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17].map(speed)));
    expect(speed(17)).toBeLessThan(0.01);
    const label = (k: number): number => edgeLabelFade(draw(30 + k), tempo.draw, BOARD_MOTION.line);
    expect([0, 1, 2].map(label)).toEqual([0, 0, 0]);
    expect(label(3)).toBeGreaterThan(0.2);
    expect(label(4)).toBeGreaterThan(label(3));
    expect(label(5)).toBe(1);
    expect(label(17)).toBe(1);
  });

  it('draws the outline of a box over 12 frames easing out at the size it has, and fades its icon and label in over 4 frames from frame 4', () => {
    const visual = diagram([{frame: 30, listed: 0, do: 'show', ids: ['b']}], {nodes: [{id: 'a', kind: 'client', label: 'A'}, {id: 'b', kind: 'server', label: 'B', hidden: true}], edges: []});
    const appear = (frame: number): number => node(visual, 'b', frame).appear;
    expect(appear(29)).toBe(0);
    expect(appear(30)).toBeGreaterThan(0);
    expect(appear(30)).toBeLessThan(0.01);
    for (let k = 1; k <= 12; k++) expect(appear(30 + k)).toBeCloseTo(easeOut(k / 12), 10);
    // Never over 1: nothing bounces, so nothing is ever drawn larger than it is.
    for (let frame = 30; frame < 80; frame++) expect(appear(frame)).toBeLessThanOrEqual(1);
    const ink = (k: number): number => enterInk(appear(30 + k), BOARD_MOTION.enter);
    expect([0, 1, 2, 3, 4].map(ink).map((value) => Number(value.toFixed(6)))).toEqual([0, 0, 0, 0, 0]);
    expect(ink(5)).toBeCloseTo(0.25, 6);
    expect(ink(6)).toBeCloseTo(0.5, 6);
    expect(ink(7)).toBeCloseTo(0.75, 6);
    expect(ink(8)).toBeCloseTo(1, 6);
    expect(ink(12)).toBe(1);
  });
});

describe('pop and count', () => {
  it('pops over 7 frames from the middle: 0.90, 1.00, over, over, half over, a quarter over, 1.00', () => {
    for (const o of [0.03, 0.012]) {
      expect([0, 1, 2, 3, 4, 5, 6, 7, 20].map((frame) => popAt(frame, o).scale)).toEqual([0.9, 1, 1 + o, 1 + o, 1 + o / 2, 1 + o / 4, 1, 1, 1]);
      expect([0, 1, 2, 3, 6].map((frame) => popAt(frame, o).opacity)).toEqual([0.4, 0.9, 1, 1, 1]);
      expect(popAt(-1, o).opacity).toBe(0);
    }
  });

  it('pops a badge onto its box, a chip passing its size by 1.2%', () => {
    const visual = diagram([{frame: 30, listed: 0, do: 'badge', id: 'a', text: 'busy'}]);
    const badge = (frame: number) => node(visual, 'a', frame).badge;
    expect(badge(29)).toBeNull();
    for (let k = 0; k < 10; k++) expect(badge(30 + k)!.pop).toEqual(popAt(k, 0.012));
    expect(badge(30)!.appear).toBeGreaterThan(0.01);
    expect(badge(37)!.appear).toBe(1);
    // At the steady tempo a badge springs in and has no pop of this kind.
    expect(computeDiagramState(visual, 34).nodes[0]!.badge!.pop).toBeUndefined();
  });

  it('fades a number in over 4 frames where it stands, then counts it over 66 frames along "ease"; it never moves or scales', () => {
    const count = {from: 100, to: 10000, unit: '/s'};
    const visual = diagram([{frame: 30, listed: 0, do: 'badge', id: 'a', text: '10000/s', count}]);
    const badge = (frame: number) => node(visual, 'a', frame).badge!;
    expect([30, 31, 32, 33, 34].map((frame) => badge(frame).pop)).toEqual([0.25, 0.5, 0.75, 1, 1].map((opacity) => ({scale: 1, opacity})));
    for (let frame = 30; frame <= 34; frame++) expect(badge(frame).says).toBe('  100/s');
    expect(badge(34 + 33).says).toBe(`${Math.round(100 + 9900 * cssEase(0.5))}/s`.padStart(7, ' '));
    expect(badge(34 + 65).says).not.toBe('10000/s');
    expect(badge(34 + 66).says).toBe('10000/s');
    for (let frame = 30; frame < 130; frame++) {
      expect(badge(frame).pop!.scale).toBe(1);
      expect(badge(frame).says).toHaveLength(7);
    }
  });
});

describe('agenda card and sweep', () => {
  const agenda: ResolvedAgenda = {
    type: 'agenda',
    cards: [
      {part: 'p0', number: 1, title: 'One server breaks', tag: 'under load'},
      {part: 'p1', number: 2, title: 'Share the load', tag: 'between copies'},
    ],
    steps: [
      {frame: 30, listed: 0, do: 'card', card: 0},
      {frame: 70, listed: 1, do: 'card', card: 1},
      {frame: 90, listed: 2, do: 'tag', card: 1},
      {frame: 200, listed: 3, do: 'sweep'},
    ],
  };
  const card = (index: number, frame: number) => computeCardsState(agenda, frame, {tempo})[index]!;

  it('brings a card in whole on its cue: its opacity over 4 frames, and a rise of 8% of its height over 8, quick at first', () => {
    expect(card(0, 29).draw).toBe(0);
    expect([30, 31, 32, 33, 34].map((frame) => card(0, frame).whole!.opacity)).toEqual([0.25, 0.5, 0.75, 1, 1]);
    expect(card(0, 30).whole!.rise).toBe(0.08);
    for (let k = 1; k <= 8; k++) expect(card(0, 30 + k).whole!.rise).toBeCloseTo(0.08 * (1 - easeOutQuint(k / 8)), 10);
    expect(card(0, 38).whole!.rise).toBe(0);
    // Half of the rise is over after the first frame or two.
    expect(card(0, 32).whole!.rise).toBeLessThan(0.02);
    // The whole card is there from its first frame: nothing of it is drawn or written in.
    expect(card(0, 30)).toMatchObject({draw: 1, write: 1, second: 1, tick: 0, strength: 1});
  });

  it('moves no other card while one comes in', () => {
    for (let frame = 60; frame < 100; frame++) expect(card(0, frame)).toEqual(card(0, 60));
    expect(card(1, 69).draw).toBe(0);
    expect(card(1, 70).draw).toBe(1);
  });

  it('fades a tag with a cue of its own in where it stands, on that cue', () => {
    expect(card(1, 89).second).toBe(0);
    expect([90, 91, 92, 93].map((frame) => card(1, frame).whole!.second)).toEqual([0.25, 0.5, 0.75, 1]);
    expect(card(1, 90).second).toBe(1);
    expect(card(0, 30).whole!.second).toBe(1);
  });

  it('pulls the highlighter over a title in 21 frames, easing in and out, the next stroke 10 frames after the first', () => {
    expect(card(0, 200).sweep).toBe(0);
    for (const k of [5, 10, 16]) expect(card(0, 200 + k).sweep).toBeCloseTo(easeInOut(k / 21), 10);
    expect(card(0, 221).sweep).toBe(1);
    expect(card(1, 210).sweep).toBe(0);
    expect(card(1, 211).sweep).toBeGreaterThan(0);
    expect(card(1, 231).sweep).toBe(1);
    // Everything but the stroke stands still during a sweep.
    const {sweep: _a, ...before} = card(0, 199);
    const {sweep: _b, ...during} = card(0, 210);
    expect(during).toEqual(before);
  });
});

describe('recap tick', () => {
  const recap: ResolvedRecap = {
    type: 'recap',
    cards: [
      {part: 'p0', number: 1, title: 'One server breaks', takeaway: 'A single point of failure'},
      {part: 'p1', number: 2, title: 'Share the load', takeaway: 'Requests spread over copies'},
    ],
    steps: [
      {frame: 0, listed: 0, do: 'cards'},
      {frame: 50, listed: 1, do: 'tick', card: 0},
      {frame: 110, listed: 2, do: 'tick', card: 1},
    ],
  };
  const card = (index: number, frame: number) => computeCardsState(recap, frame, {tempo})[index]!;

  it('starts the tick 5 frames after its cue: it fades in over 8 frames and grows from 63% of its size in 3, never past it', () => {
    expect(card(0, 54).tick).toBe(0);
    expect(card(0, 55).tick).toBe(1);
    expect(card(0, 55).whole!.tick.opacity).toBeCloseTo(1 / 8, 10);
    expect(card(0, 55).whole!.tick.scale).toBeCloseTo(0.63 + 0.37 / 3, 10);
    expect(card(0, 56).whole!.tick.scale).toBeCloseTo(0.63 + (0.37 * 2) / 3, 10);
    expect(card(0, 57).whole!.tick.scale).toBe(1);
    expect(card(0, 62).whole!.tick.opacity).toBe(1);
    for (let frame = 55; frame < 200; frame++) expect(card(0, frame).whole!.tick.scale).toBeLessThanOrEqual(1);
  });

  it('fades what to remember in whole over 6 frames', () => {
    expect(card(0, 49).second).toBe(0);
    expect([50, 51, 52, 53, 54, 55].map((frame) => card(0, frame).whole!.second)).toEqual([1, 2, 3, 4, 5, 6].map((k) => k / 6));
    expect(card(0, 50).second).toBe(1);
  });

  it('settles a card that is done to 70% over 14 frames once the next one is talked about, and leaves the last one whole', () => {
    expect(card(0, 20).strength).toBe(QUIET);
    expect(card(0, 70).strength).toBe(1);
    expect(card(0, 110).strength).toBe(1);
    expect(card(0, 117).strength).toBeCloseTo(1 - 0.3 * easeOut(0.5), 10);
    expect(card(0, 124).strength).toBeCloseTo(0.7, 10);
    expect(card(0, 400).strength).toBeCloseTo(0.7, 10);
    expect(card(1, 109).strength).toBe(QUIET);
    expect(card(1, 400).strength).toBe(1);
  });

  it('brings every card in as the scene starts, each as an agenda card comes', () => {
    expect(card(0, 0).whole!.opacity).toBe(0.25);
    expect(card(0, 3).whole!.opacity).toBe(1);
    expect(card(1, 3).draw).toBe(0);
    expect(card(1, 4).whole!.opacity).toBe(0.25);
    expect(card(1, 12).whole!.rise).toBe(0);
  });
});

describe('scene change', () => {
  const LENGTH = 120;
  const plain: SceneRole = {isFirst: false, isLast: false, carried: false, continues: false};
  const fade = (frame: number, role: SceneRole = plain) => sceneFade(frame, LENGTH, role, tempo.change, tempo.board);

  it('takes the old picture out by opacity only, over 11 frames easing out', () => {
    expect(fade(LENGTH - 11).opacity).toBe(1);
    expect(fade(LENGTH - 6).opacity).toBeCloseTo(1 - easeOut(5 / 11), 10);
    expect(fade(LENGTH - 1).opacity).toBeLessThan(0.001);
    expect(fade(LENGTH).opacity).toBe(0);
    for (let frame = 0; frame <= LENGTH; frame++) expect(fade(frame).slide).toBe(0);
  });

  it('leaves the board empty for 4 frames inside a part and 15 at a new part, then fades a picture in over 14 frames easing out', () => {
    for (const frame of [0, 2, 4]) expect(fade(frame).opacity).toBe(0);
    expect(fade(5).opacity).toBeGreaterThan(0);
    expect(fade(11).opacity).toBeCloseTo(easeOut(0.5), 10);
    expect(fade(18).opacity).toBe(1);
    const opening = {...plain, newPart: true};
    for (const frame of [0, 8, 15]) expect(fade(frame, opening).opacity).toBe(0);
    expect(fade(16, opening).opacity).toBeGreaterThan(0);
    expect(fade(29, opening).opacity).toBe(1);
  });

  it('does not move a picture that both scenes share, and leaves the first and the last scene whole', () => {
    for (let frame = 0; frame < LENGTH + 8; frame++) {
      expect(fade(frame, {...plain, carried: true, isLast: true}).slide).toBe(0);
      expect(fade(frame, {...plain, isFirst: true, isLast: true})).toEqual({opacity: 1, slide: 0, additive: false});
    }
  });

  it('opens a part at its first teach scene and at the recap, and nowhere in a video without roles', () => {
    const roles = [
      {role: 'hook'},
      {role: 'agenda'},
      {role: 'teach', part: 'one'},
      {role: 'teach', part: 'one'},
      {role: 'subscribe'},
      {role: 'teach', part: 'one'},
      {role: 'teach', part: 'two'},
      {role: 'subscribe', part: 'two'},
      {role: 'teach', part: 'two'},
      {role: 'recap'},
      {role: 'next'},
      {role: 'outro'},
    ];
    expect(partOpenings(roles)).toEqual([false, false, true, false, false, false, true, false, false, true, false, false]);
    expect(partOpenings([{}, {}, {}])).toEqual([false, false, false]);
  });
});

describe('section line', () => {
  const sections = [
    {title: 'One server breaks', from: 300, to: 900},
    {title: 'Share the load', from: 900, to: 1500},
  ];
  const state = (frame: number) => sectionsAt(sections, frame, tempo);

  it('fades its words in place over 6 frames at one rate, whole from their first frame, and draws its underline over 18 easing out', () => {
    expect(state(299).lines[0]).toEqual({opacity: 0, written: 0, under: 0});
    expect([300, 301, 302, 303, 304, 305].map((frame) => state(frame).lines[0]!.opacity)).toEqual([1, 2, 3, 4, 5, 6].map((k) => k / 6));
    for (let frame = 300; frame < 900; frame++) expect(state(frame).lines[0]!.written).toBe(1);
    expect(state(309).lines[0]!.under).toBeCloseTo(easeOut(0.5), 10);
    expect(state(318).lines[0]!.under).toBe(1);
    // Two thirds of the underline in its first 5 or 6 frames.
    expect(state(305).lines[0]!.under).toBeGreaterThan(0.6);
  });

  it('hands over in place: one line out over its last 6 frames, the next in over its first 6, never two at full strength', () => {
    expect(state(893).lines[0]!.opacity).toBe(1);
    expect(state(899).lines[0]!.opacity).toBeCloseTo(1 / 6, 10);
    expect(state(900).lines[0]!.opacity).toBe(0);
    expect(state(900).lines[1]!.opacity).toBeCloseTo(1 / 6, 10);
    // The topic has the line before the first part, and is whole from the first frame of the video.
    expect(state(0).topic).toEqual({opacity: 1, written: 1, under: 1});
    expect(state(299).topic.opacity).toBeCloseTo(1 / 6, 10);
    expect(state(300).topic.opacity).toBe(0);
  });
});

describe('code panel and code mark', () => {
  const code: ResolvedCode = {
    type: 'code',
    title: 'nginx.conf',
    lines: ['upstream app {', '  server app1:8080;', '  server app2:8080;', '}'],
    steps: [
      {frame: 30, listed: 0, do: 'show', lines: [1]},
      {frame: 60, listed: 1, do: 'show', lines: [2, 3, 4]},
      {frame: 100, listed: 2, do: 'mark', lines: [2]},
      {frame: 130, listed: 3, do: 'mark', lines: [3, 4]},
      {frame: 160, listed: 4, do: 'mark', lines: []},
      {frame: 200, listed: 5, do: 'note', text: 'Round robin'},
    ],
  };
  const state = (frame: number) => computeCodeState(code, frame, {tempo});

  it('appears by opacity over 4 frames, whole', () => {
    expect([0, 1, 2, 3, 4].map((frame) => state(frame).panel)).toEqual([0.25, 0.5, 0.75, 1, 1]);
    expect(state(0).whole).toBeDefined();
    // At the steady tempo the panel is drawn in, and nothing says it is whole.
    expect(computeCodeState(code, 5).whole).toBeUndefined();
  });

  it('fades a line in whole over 11 frames easing out, and several at once over 6 frames each, 4 apart', () => {
    expect(state(29).lines[0]).toBe(0);
    for (let k = 0; k < 11; k++) expect(state(30 + k).lines[0]).toBeCloseTo(easeOut((k + 1) / 11), 10);
    expect(state(40).lines[0]).toBe(1);
    for (const [index, from] of [
      [1, 60],
      [2, 64],
      [3, 68],
    ] as const) {
      expect(state(from - 1).lines[index]).toBe(0);
      expect(state(from + 2).lines[index]).toBeCloseTo(easeOut(0.5), 10);
      expect(state(from + 5).lines[index]).toBe(1);
    }
  });

  it('puts the band on in one frame, and drops every other line to 34% in that same frame', () => {
    expect(state(99).band).toBeNull();
    expect(state(99).whole!.others).toEqual([1, 1, 1, 1]);
    expect(state(100).band).toEqual({from: 1, to: 1, pull: 1, shown: 1});
    expect(state(100).whole!.others).toEqual([0.34, 1, 0.34, 0.34]);
  });

  it('moves the band in one frame, with no slide and no cross-fade, and takes it off in one', () => {
    expect(state(129).band).toEqual({from: 1, to: 1, pull: 1, shown: 1});
    expect(state(130).band).toEqual({from: 2, to: 3, pull: 1, shown: 1});
    expect(state(130).whole!.others).toEqual([0.34, 0.34, 1, 1]);
    expect(state(159).band).toEqual({from: 2, to: 3, pull: 1, shown: 1});
    expect(state(160).band).toBeNull();
    expect(state(160).whole!.others).toEqual([1, 1, 1, 1]);
  });

  it('fades a note in whole over 6 frames at one rate', () => {
    expect(state(199).notes).toEqual([]);
    expect([200, 201, 202, 203, 204, 205, 206].map((frame) => state(frame).notes[0]!.appear)).toEqual([1, 2, 3, 4, 5, 6, 6].map((k) => k / 6));
  });

  it('goes on from what the scene before left: its lines whole, its band where it was', () => {
    const kept: ResolvedCode = {...code, steps: [], kept: {lines: [1, 2], mark: [2]}};
    const first = computeCodeState(kept, 0, {tempo});
    expect(first.lines).toEqual([1, 1, 0, 0]);
    expect(first.band).toEqual({from: 1, to: 1, pull: 1, shown: 1});
    expect(first.whole!.others).toEqual([0.34, 1, 0.34, 0.34]);
  });
});
