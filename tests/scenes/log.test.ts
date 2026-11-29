import fs from 'node:fs';
import path from 'node:path';
import {describe, expect, it} from 'vitest';
import {DEFAULT_BRAND} from '../../src/core/brand';
import {resolveStoryboard, type ResolvedLog} from '../../src/core/resolve';
import type {ColorName} from '../../src/core/storyboard';
import {estimateTiming} from '../../src/core/timing';
import {validateStoryboard} from '../../src/core/validate';
import {CARD, fitCardText} from '../../src/video/kit/card';
import {textWidth} from '../../src/video/kit/text';
import {DEFAULT_CAPACITY, MARKER_HALF, boundaryX, cellCentre, copyRun, layoutLog} from '../../src/video/scenes/log/layout';
import {
  ENTRANCE_SETTLE,
  ENTRANCE_STAGGER,
  HOP_FRAMES,
  LAND_EARLY,
  MISS_FRAMES,
  MOVE_FRAMES,
  NOTE_FRAMES,
  REPLICATE_STAGGER,
  SOURCE_SETTLE,
  TRUNCATE_HOLD,
  TRUNCATE_STAGGER,
  TRUNCATE_VANISH,
  computeLogState,
  type LogState,
} from '../../src/video/scenes/log/state';
import {COLOR_HEX, STAGE, STAGE_WITH_CAPTIONS, theme, type Rect} from '../../src/video/theme';

type Step = ResolvedLog['steps'][number];
type Lanes = ResolvedLog['lanes'];

const three: Lanes = [
  {id: 'a', kind: 'database', label: 'Leader', color: 'cyan'},
  {id: 'b', kind: 'database', label: 'Follower 1'},
  {id: 'c', label: 'Follower 2', color: 'pink'},
];

const visual = (steps: Step[], lanes: Lanes = three, capacity?: number): ResolvedLog => ({
  type: 'log',
  lanes,
  ...(capacity === undefined ? {} : {capacity}),
  steps,
});

const append = (frame: number, lane: string, text: string, color?: ColorName): Step =>
  color ? {frame, do: 'append', lane, text, color} : {frame, do: 'append', lane, text};

/** `a` holds x, y, z and `b` holds x from the first frame. */
const seeded: Step[] = [append(0, 'a', 'x'), append(0, 'a', 'y'), append(0, 'a', 'z'), append(0, 'b', 'x')];

const lane = (state: LogState, id: string) => state.lanes.find((l) => l.id === id)!;
const texts = (state: LogState, id: string): Array<string | null> => lane(state, id).cells.map((cell) => cell.entry?.text ?? null);
const at = (v: ResolvedLog, frame: number) => computeLogState(v, frame);

describe('computeLogState: append', () => {
  const v = visual([append(30, 'a', 'x=1'), append(60, 'a', 'y=2', 'amber'), append(90, 'c', 'q')]);

  it('starts with every cell of every lane empty', () => {
    const state = at(v, 29);
    expect(state.capacity).toBe(DEFAULT_CAPACITY);
    for (const l of state.lanes) {
      expect(l.cells).toHaveLength(DEFAULT_CAPACITY);
      expect(l.cells.map((cell) => cell.index)).toEqual([1, 2, 3, 4, 5, 6]);
      expect(l.cells.every((cell) => cell.entry === null && cell.ghost === null)).toBe(true);
      expect(l.length).toBe(0);
    }
  });

  it('lands at zero size on the firing frame and is visibly popping one frame later', () => {
    expect(lane(at(v, 30), 'a').cells[0]!.entry).toMatchObject({text: 'x=1', appear: 0, committed: 0});
    expect(lane(at(v, 30), 'a').length).toBe(1);
    expect(lane(at(v, 31), 'a').cells[0]!.entry!.appear).toBeGreaterThan(0);
    expect(lane(at(v, 34), 'a').cells[0]!.entry!.flash).toBeGreaterThan(0.3);
  });

  it('settles: fully in and no longer flashing', () => {
    const entry = lane(at(v, 80), 'a').cells[0]!.entry!;
    expect(entry.appear).toBeCloseTo(1, 2);
    expect(entry.flash).toBe(0);
  });

  it('fills the tail cell of its own lane only', () => {
    const state = at(v, 200);
    expect(texts(state, 'a')).toEqual(['x=1', 'y=2', null, null, null, null]);
    expect(texts(state, 'b')).toEqual([null, null, null, null, null, null]);
    expect(texts(state, 'c')).toEqual(['q', null, null, null, null, null]);
  });

  it('takes the lane colour unless the step names one', () => {
    const state = at(v, 200);
    expect(lane(state, 'a').cells[0]!.entry!.color).toBe(COLOR_HEX.cyan);
    expect(lane(state, 'a').cells[1]!.entry!.color).toBe(COLOR_HEX.amber);
    expect(lane(state, 'c').cells[0]!.entry!.color).toBe(COLOR_HEX.pink);
  });

  it('colours a lane by its kind, or cyan when it has neither kind nor colour', () => {
    const state = at(visual([], [{id: 'k', kind: 'database', label: 'DB'}, {id: 'n', label: 'Plain'}]), 0);
    expect(lane(state, 'k')).toMatchObject({color: COLOR_HEX.violet, kind: 'database'});
    expect(lane(state, 'n')).toMatchObject({color: COLOR_HEX.cyan, kind: null});
  });

  it('refuses an append to a full lane and flashes instead', () => {
    const full = visual([append(0, 'a', '1'), append(0, 'a', '2'), append(0, 'a', '3'), append(0, 'a', '4'), append(50, 'a', '5')], three, 4);
    expect(lane(at(full, 49), 'a').overflow).toBe(0);
    expect(lane(at(full, 58), 'a').overflow).toBeGreaterThan(0.5);
    expect(lane(at(full, 80), 'a').overflow).toBe(0);
    expect(texts(at(full, 80), 'a')).toEqual(['1', '2', '3', '4']);
  });

  it('ignores a step that names a lane that does not exist', () => {
    expect(() => at(visual([append(0, 'ghost', 'x'), {frame: 1, do: 'replicate', from: 'ghost', to: ['a', 'nobody']}]), 50)).not.toThrow();
  });
});

describe('computeLogState: replicate', () => {
  const F = 100;
  const v = visual([...seeded, {frame: F, do: 'replicate', from: 'a', to: ['b', 'c']}]);

  it('sends nothing before it fires', () => {
    const state = at(v, F - 1);
    expect(state.packets).toHaveLength(0);
    expect(state.links).toHaveLength(0);
  });

  it('sends one copy per missing entry, to the same cell of the target', () => {
    const state = at(v, F + REPLICATE_STAGGER * 2 + 1);
    const flights = state.packets.map((p) => `${p.from}>${p.to}@${p.slot}`).sort();
    // b already has x, so it gets cells 1 and 2; c is empty and gets all three.
    expect(flights).toEqual(['0>1@1', '0>1@2', '0>2@0', '0>2@1', '0>2@2']);
  });

  it('staggers the copies and moves each from 0 to 1 in HOP_FRAMES', () => {
    const first = (frame: number) => at(v, frame).packets.find((p) => p.to === 1 && p.slot === 1);
    const second = (frame: number) => at(v, frame).packets.find((p) => p.to === 1 && p.slot === 2);
    expect(first(F)).toMatchObject({t: 0, opacity: 0});
    expect(first(F + HOP_FRAMES / 2)!.t).toBeCloseTo(0.5, 5);
    expect(first(F + HOP_FRAMES / 2)!.opacity).toBe(1);
    expect(first(F + HOP_FRAMES - 1)!.t).toBeGreaterThan(0.95);
    expect(first(F + HOP_FRAMES)).toBeUndefined();
    expect(second(F + REPLICATE_STAGGER - 1)).toBeUndefined();
    expect(second(F + REPLICATE_STAGGER)).toMatchObject({t: 0});
    expect(second(F + REPLICATE_STAGGER + HOP_FRAMES)).toBeUndefined();
  });

  it('fills the target cell as the copy lands, never leaving a frame with neither on screen', () => {
    const landing = F + HOP_FRAMES - LAND_EARLY;
    expect(lane(at(v, landing - 1), 'b').cells[1]!.entry).toBeNull();
    expect(lane(at(v, landing), 'b').cells[1]!.entry).toMatchObject({text: 'y', appear: 0});
    for (let frame = F; frame < F + HOP_FRAMES + 4; frame++) {
      const state = at(v, frame);
      const inFlight = state.packets.some((p) => p.to === 1 && p.slot === 1);
      expect(inFlight || lane(state, 'b').cells[1]!.entry !== null).toBe(true);
    }
  });

  it('ends with the targets holding exactly what the source holds, in the source colours', () => {
    const state = at(v, F + 80);
    expect(texts(state, 'b').slice(0, 3)).toEqual(['x', 'y', 'z']);
    expect(texts(state, 'c').slice(0, 3)).toEqual(['x', 'y', 'z']);
    expect(lane(state, 'c').cells[2]!.entry!.color).toBe(COLOR_HEX.cyan);
    expect(lane(state, 'c').length).toBe(3);
    expect(state.packets).toHaveLength(0);
  });

  it('keeps the path lit during the trip and fades it within ten frames', () => {
    const link = (frame: number) => at(v, frame).links.find((l) => l.to === 1 && l.slot === 1);
    expect(link(F + 5)!.strength).toBe(1);
    expect(link(F + HOP_FRAMES + 5)!.strength).toBeCloseTo(0.5, 5);
    expect(link(F + HOP_FRAMES + 10)).toBeUndefined();
  });

  it('pings the sender while sending and the receiver on arrival', () => {
    expect(lane(at(v, F + 6), 'a').pulse).toBeGreaterThan(0.2);
    expect(lane(at(v, F + HOP_FRAMES + 5), 'b').pulse).toBeGreaterThan(0.5);
    expect(lane(at(v, F + 80), 'a').pulse).toBe(0);
    expect(lane(at(v, F + 80), 'b').pulse).toBe(0);
  });

  it('does nothing when the targets already have everything', () => {
    const again = visual([...v.steps, {frame: 300, do: 'replicate', from: 'a', to: ['b', 'c']}]);
    const state = at(again, 305);
    expect(state.packets).toHaveLength(0);
    expect(state.links).toHaveLength(0);
    expect(lane(state, 'a').pulse).toBe(0);
  });

  it('never copies backwards or onto itself', () => {
    const state = at(visual([...seeded, {frame: F, do: 'replicate', from: 'b', to: ['a', 'b']}]), F + 60);
    expect(texts(state, 'a').slice(0, 4)).toEqual(['x', 'y', 'z', null]);
    expect(texts(state, 'b').slice(0, 2)).toEqual(['x', null]);
  });

  it('lets an entry appended on the same cue settle before it is copied', () => {
    const same = visual([append(F, 'a', 'x'), {frame: F, do: 'replicate', from: 'a', to: ['b']}]);
    expect(at(same, F + SOURCE_SETTLE - 1).packets).toHaveLength(0);
    expect(at(same, F + SOURCE_SETTLE).packets).toHaveLength(1);
    expect(lane(at(same, F + SOURCE_SETTLE + HOP_FRAMES), 'b').cells[0]!.entry).not.toBeNull();
  });

  it('chains: a copy that is still landing can already be passed on', () => {
    const chain = visual([append(0, 'a', 'x'), {frame: F, do: 'replicate', from: 'a', to: ['b']}, {frame: F, do: 'replicate', from: 'b', to: ['c']}]);
    const landedOnB = F + HOP_FRAMES - LAND_EARLY;
    const onward = (frame: number) => at(chain, frame).packets.find((p) => p.from === 1 && p.to === 2);
    expect(onward(landedOnB + SOURCE_SETTLE - 1)).toBeUndefined();
    expect(onward(landedOnB + SOURCE_SETTLE)).toBeDefined();
    expect(texts(at(chain, F + 80), 'c')[0]).toBe('x');
  });

  describe('to a lane that is down', () => {
    const down = visual([...seeded, {frame: 50, do: 'fail', lane: 'c'}, {frame: F, do: 'replicate', from: 'a', to: ['b', 'c']}, {frame: 200, do: 'recover', lane: 'c'}, {frame: 230, do: 'replicate', from: 'a', to: ['c']}]);
    const toC = (frame: number) => at(down, frame).packets.find((p) => p.to === 2 && p.slot === 0)!;

    it('sets off in its own colour, turns red and fades before it arrives', () => {
      expect(toC(F + 4)).toMatchObject({color: COLOR_HEX.cyan, opacity: 1});
      expect(toC(F + 11).color).toBe(theme.fail);
      expect(toC(F + HOP_FRAMES - 1).opacity).toBeLessThan(0.3);
    });

    it('leaves the dead lane empty, flashes the cells that missed out, and still fills the live one', () => {
      expect(lane(at(down, F + HOP_FRAMES + 6), 'c').cells[0]!.miss).toBeGreaterThan(0.5);
      // The cross is up for as long as a failed delivery is in the diagram scene, then gone.
      const lastMiss = F + 2 * REPLICATE_STAGGER + HOP_FRAMES - 2;
      expect(lane(at(down, lastMiss + MISS_FRAMES - 1), 'c').cells[2]!.miss).toBeGreaterThan(0);
      expect(lane(at(down, lastMiss + MISS_FRAMES), 'c').cells.every((cell) => cell.miss === 0)).toBe(true);
      const state = at(down, 190);
      expect(texts(state, 'c')).toEqual([null, null, null, null, null, null]);
      expect(lane(state, 'c').cells.every((cell) => cell.miss === 0)).toBe(true);
      expect(texts(state, 'b').slice(0, 3)).toEqual(['x', 'y', 'z']);
    });

    it('catches up once it has recovered', () => {
      expect(texts(at(down, 300), 'c').slice(0, 3)).toEqual(['x', 'y', 'z']);
    });
  });

  it('loses the whole batch when the target fails before the first copy lands', () => {
    const mid = visual([...seeded, {frame: F, do: 'replicate', from: 'a', to: ['c']}, {frame: F + 10, do: 'fail', lane: 'c'}]);
    // Decided at send time, from the future failure: the state before the failure must not show entries landing.
    expect(texts(at(mid, F + 9), 'c')).toEqual([null, null, null, null, null, null]);
    expect(texts(at(mid, F + 60), 'c')).toEqual([null, null, null, null, null, null]);
  });

  describe('to a lane that fails part of the way through the batch', () => {
    // Copies land at F+16, F+19 and F+22. The lane goes down at F+18 and is back at F+21.
    const failAt = F + HOP_FRAMES + 2;
    const part = visual([
      ...seeded,
      {frame: F, do: 'replicate', from: 'a', to: ['c']},
      {frame: failAt, do: 'fail', lane: 'c'},
      {frame: failAt + 3, do: 'recover', lane: 'c'},
      {frame: 200, do: 'replicate', from: 'a', to: ['c']},
    ]);
    const cells = (frame: number) => lane(at(part, frame), 'c').cells;

    it('keeps the copy that landed while the lane was still up, and never shows it turning red', () => {
      const first = (frame: number) => at(part, frame).packets.find((p) => p.slot === 0)!;
      for (let frame = F; frame < F + HOP_FRAMES; frame++) expect(first(frame)).toMatchObject({color: COLOR_HEX.cyan});
      expect(first(F + HOP_FRAMES - 1).opacity).toBe(1);
      expect(cells(failAt - 1)[0]!.entry).toMatchObject({text: 'x'});
      expect(cells(F + 60)[0]!.entry).toMatchObject({text: 'x', appear: expect.closeTo(1, 2)});
      for (let frame = F; frame < F + 60; frame++) expect(cells(frame)[0]!.miss).toBe(0);
    });

    it('loses the copy that finds the lane down, and every copy after it even though the lane is back', () => {
      expect(texts(at(part, F + 60), 'c')).toEqual(['x', null, null, null, null, null]);
      expect(cells(F + HOP_FRAMES + REPLICATE_STAGGER + 6)[1]!.miss).toBeGreaterThan(0.5);
      expect(cells(F + HOP_FRAMES + 2 * REPLICATE_STAGGER + 6)[2]!.miss).toBeGreaterThan(0.5);
      const third = at(part, F + 2 * REPLICATE_STAGGER + HOP_FRAMES - 1).packets.find((p) => p.slot === 2)!;
      expect(third.color).toBe(theme.fail);
      expect(third.opacity).toBeLessThan(0.3);
    });

    it('never leaves a hole: the next replicate sends exactly the rest', () => {
      const resent = at(part, 200 + REPLICATE_STAGGER + 1).packets.map((p) => p.slot).sort();
      expect(resent).toEqual([1, 2]);
      expect(texts(at(part, 260), 'c').slice(0, 4)).toEqual(['x', 'y', 'z', null]);
    });
  });

  it('sends nothing from a lane that is down', () => {
    const dead = visual([...seeded, {frame: 50, do: 'fail', lane: 'a'}, {frame: F, do: 'replicate', from: 'a', to: ['b', 'c']}]);
    const state = at(dead, F + 8);
    expect(state.packets).toHaveLength(0);
    expect(state.links).toHaveLength(0);
    expect(texts(at(dead, F + 60), 'c')[0]).toBeNull();
  });
});

describe('computeLogState: commit', () => {
  const F = 100;
  const filled: Step[] = [...seeded, append(0, 'b', 'y'), append(0, 'c', 'x'), {frame: 20, do: 'fail', lane: 'c'}];
  const v = visual([...filled, {frame: F, do: 'commit', index: 2}, {frame: 200, do: 'commit', index: 3}]);

  it('has no marker and no committed cell before the first commit', () => {
    const state = at(v, F - 1);
    expect(state.commit).toBeNull();
    expect(state.lanes.every((l) => l.cells.every((cell) => (cell.entry?.committed ?? 0) === 0))).toBe(true);
  });

  it('sweeps in from the left edge and stands just after the index MOVE_FRAMES later', () => {
    expect(at(v, F).commit).toMatchObject({position: 0, index: 2, appear: 0});
    expect(at(v, F + MOVE_FRAMES / 2).commit!.position).toBeCloseTo(1, 5);
    expect(at(v, F + MOVE_FRAMES).commit).toMatchObject({position: 2, index: 2, appear: 1});
  });

  it('turns cells green as the marker passes them', () => {
    const half = lane(at(v, F + MOVE_FRAMES / 2), 'a').cells;
    expect(half[0]!.entry!.committed).toBe(1);
    expect(half[1]!.entry!.committed).toBe(0);
    const done = lane(at(v, F + MOVE_FRAMES), 'a').cells;
    expect(done.map((cell) => cell.entry?.committed ?? null)).toEqual([1, 1, 0, null, null, null]);
  });

  it('commits the same positions in every lane, including one that is down', () => {
    const state = at(v, F + MOVE_FRAMES);
    expect(lane(state, 'b').cells.map((cell) => cell.entry?.committed ?? null)).toEqual([1, 1, null, null, null, null]);
    expect(lane(state, 'c').cells[0]!.entry!.committed).toBe(1);
  });

  it('moves on from where it stood', () => {
    expect(at(v, 199).commit).toMatchObject({position: 2, index: 2});
    expect(at(v, 200).commit).toMatchObject({position: 2, index: 3});
    expect(at(v, 200 + MOVE_FRAMES / 2).commit!.position).toBeCloseTo(2.5, 5);
    expect(at(v, 200 + MOVE_FRAMES).commit!.position).toBe(3);
    expect(lane(at(v, 200 + MOVE_FRAMES), 'a').cells[2]!.entry!.committed).toBe(1);
  });

  it('never jumps when a second commit interrupts the first', () => {
    const quick = visual([...filled, {frame: F, do: 'commit', index: 2}, {frame: F + 5, do: 'commit', index: 6}]);
    let previous = 0;
    for (let frame = F; frame <= F + 5 + MOVE_FRAMES; frame++) {
      const position = at(quick, frame).commit!.position;
      expect(position).toBeGreaterThanOrEqual(previous);
      expect(position - previous).toBeLessThan(1.2);
      previous = position;
    }
    expect(previous).toBe(6);
  });

  it('can move back, and the cells behind it lose their green', () => {
    const back = visual([...filled, {frame: F, do: 'commit', index: 3}, {frame: 200, do: 'commit', index: 1}]);
    expect(lane(at(back, 199), 'a').cells[2]!.entry!.committed).toBe(1);
    expect(lane(at(back, 200 + MOVE_FRAMES), 'a').cells.map((cell) => cell.entry?.committed ?? null).slice(0, 3)).toEqual([1, 0, 0]);
  });

  it('never goes past the last cell', () => {
    const over = visual([{frame: F, do: 'commit', index: 8}], three, 4);
    expect(at(over, F + MOVE_FRAMES).commit).toMatchObject({position: 4, index: 4});
  });

  it('shows an entry that lands behind the marker as committed straight away', () => {
    const late = visual([...filled, {frame: F, do: 'commit', index: 3}, {frame: 200, do: 'recover', lane: 'c'}, {frame: 220, do: 'replicate', from: 'a', to: ['c']}]);
    const cells = lane(at(late, 220 + HOP_FRAMES + REPLICATE_STAGGER + 6), 'c').cells;
    expect(cells[1]!.entry).toMatchObject({text: 'y', committed: 1});
    expect(cells[2]!.entry).toMatchObject({text: 'z', committed: 1});
  });
});

describe('computeLogState: read', () => {
  const v = visual([...seeded, {frame: 50, do: 'read', lane: 'a', index: 1}, {frame: 100, do: 'read', lane: 'a', index: 3}, {frame: 120, do: 'read', lane: 'b', index: 6}]);

  it('has no pointer until a lane is read', () => {
    expect(lane(at(v, 49), 'a').pointer).toBeNull();
    expect(lane(at(v, 119), 'b').pointer).toBeNull();
    expect(lane(at(v, 400), 'c').pointer).toBeNull();
  });

  it('pops in under the cell it reads', () => {
    expect(lane(at(v, 50), 'a').pointer).toMatchObject({slot: 0, index: 1, appear: 0});
    expect(lane(at(v, 51), 'a').pointer!.appear).toBeGreaterThan(0);
    expect(lane(at(v, 60), 'a').pointer!.pulse).toBeGreaterThan(0.5);
    expect(lane(at(v, 99), 'a').pointer).toMatchObject({slot: 0, index: 1, pulse: 0});
  });

  it('slides to the next position instead of appearing again', () => {
    expect(lane(at(v, 100), 'a').pointer).toMatchObject({slot: 0, index: 3});
    expect(lane(at(v, 100 + MOVE_FRAMES / 2), 'a').pointer!.slot).toBeCloseTo(1, 5);
    expect(lane(at(v, 100 + MOVE_FRAMES), 'a').pointer!.slot).toBe(2);
    expect(lane(at(v, 100 + MOVE_FRAMES), 'a').pointer!.appear).toBeCloseTo(1, 2);
  });

  it('keeps one pointer per lane', () => {
    const state = at(v, 200);
    expect(lane(state, 'a').pointer).toMatchObject({slot: 2, index: 3});
    expect(lane(state, 'b').pointer).toMatchObject({slot: 5, index: 6});
  });

  it('stays inside the lane when the index is past its capacity', () => {
    const over = visual([{frame: 10, do: 'read', lane: 'a', index: 8}], three, 5);
    expect(lane(at(over, 60), 'a').pointer).toMatchObject({slot: 4, index: 5});
  });
});

describe('computeLogState: truncate', () => {
  const F = 100;
  const v = visual([append(0, 'a', '1'), append(0, 'a', '2'), append(0, 'a', '3'), append(0, 'a', '4'), {frame: F, do: 'truncate', lane: 'a', count: 2}]);
  const cell = (frame: number, slot: number) => lane(at(v, frame), 'a').cells[slot]!;

  it('leaves the lane alone until it fires', () => {
    expect(texts(at(v, F - 1), 'a')).toEqual(['1', '2', '3', '4', null, null]);
    expect(lane(at(v, F - 1), 'a').cells.every((c) => c.ghost === null)).toBe(true);
  });

  it('hands the last cells over to ghosts that still look like the entries', () => {
    const state = at(v, F);
    expect(texts(state, 'a')).toEqual(['1', '2', null, null, null, null]);
    expect(lane(state, 'a').length).toBe(2);
    expect(cell(F, 2).ghost).toMatchObject({text: '3', red: 0, vanish: 0});
    expect(cell(F, 3).ghost).toMatchObject({text: '4', red: 0, vanish: 0});
    expect(cell(F, 1).ghost).toBeNull();
  });

  it('turns them red and shakes them', () => {
    expect(cell(F + 5, 2).ghost!.red).toBe(1);
    expect(Math.abs(cell(F + 1, 3).ghost!.shake)).toBeGreaterThan(0.5);
    expect(cell(F + TRUNCATE_HOLD + 2, 3).ghost!.shake).toBe(0);
  });

  it('makes them vanish tail first', () => {
    const during = F + TRUNCATE_HOLD + TRUNCATE_VANISH / 2;
    expect(cell(F + TRUNCATE_HOLD, 3).ghost!.vanish).toBe(0);
    expect(cell(during, 3).ghost!.vanish).toBeGreaterThan(cell(during, 2).ghost!.vanish);
    expect(cell(F + TRUNCATE_HOLD + TRUNCATE_VANISH, 3).ghost).toBeNull();
    expect(cell(F + TRUNCATE_HOLD + TRUNCATE_VANISH, 2).ghost).not.toBeNull();
    expect(cell(F + TRUNCATE_HOLD + TRUNCATE_VANISH + TRUNCATE_STAGGER, 2).ghost).toBeNull();
  });

  it('drops at most what the lane holds', () => {
    const all = visual([append(0, 'a', '1'), append(0, 'a', '2'), {frame: F, do: 'truncate', lane: 'a', count: 8}]);
    expect(lane(at(all, F), 'a').cells.filter((c) => c.ghost !== null)).toHaveLength(2);
    expect(texts(at(all, F + 60), 'a')).toEqual([null, null, null, null, null, null]);
    expect(lane(at(all, F + 60), 'a').cells.every((c) => c.ghost === null)).toBe(true);
  });

  it('makes a new entry wait until the old one has left its cell', () => {
    const refill = visual([...v.steps, append(F + 3, 'a', 'new')]);
    const free = F + TRUNCATE_STAGGER + TRUNCATE_HOLD + TRUNCATE_VANISH;
    const third = (frame: number) => lane(at(refill, frame), 'a').cells[2]!;
    expect(third(free - 1).entry).toBeNull();
    expect(third(free - 1).ghost).not.toBeNull();
    expect(third(free).entry).toMatchObject({text: 'new', appear: 0});
    expect(third(free).ghost).toBeNull();
  });

  it('keeps a committed entry green until the red takes over, instead of flashing back to its own colour', () => {
    const committed = visual([...v.steps.slice(0, 4), {frame: 40, do: 'commit', index: 3}, {frame: F, do: 'truncate', lane: 'a', count: 2}]);
    const ghosts = lane(at(committed, F), 'a').cells.map((c) => c.ghost);
    expect(ghosts[2]).toMatchObject({text: '3', committed: 1, red: 0});
    expect(ghosts[3]).toMatchObject({text: '4', committed: 0, red: 0});
    // One frame earlier the same cell was a committed entry: no change of face across the step.
    expect(lane(at(committed, F - 1), 'a').cells[2]!.entry).toMatchObject({text: '3', committed: 1});
  });

  it('lets a replica take the right entries afterwards', () => {
    const repair = visual([append(0, 'a', 'x'), append(0, 'a', 'y'), append(0, 'b', 'x'), append(0, 'b', 'bad'), append(0, 'b', 'bad'), {frame: F, do: 'truncate', lane: 'b', count: 2}, {frame: 150, do: 'replicate', from: 'a', to: ['b']}]);
    expect(texts(at(repair, 220), 'b')).toEqual(['x', 'y', null, null, null, null]);
  });
});

describe('computeLogState: fail and recover', () => {
  const v = visual([...seeded, {frame: 100, do: 'fail', lane: 'b'}, {frame: 200, do: 'recover', lane: 'b'}]);

  it('is up until it fails', () => {
    expect(lane(at(v, 100), 'b')).toMatchObject({failed: 0, shake: 0});
  });

  it('goes down with a shake and stays down', () => {
    expect(Math.abs(lane(at(v, 102), 'b').shake)).toBeGreaterThan(0.2);
    expect(lane(at(v, 108), 'b').failed).toBe(1);
    expect(lane(at(v, 199), 'b')).toMatchObject({failed: 1, shake: 0});
    expect(lane(at(v, 150), 'a').failed).toBe(0);
  });

  it('keeps its entries while it is down', () => {
    expect(texts(at(v, 150), 'b')[0]).toBe('x');
  });

  it('comes back with a ping', () => {
    expect(lane(at(v, 205), 'b').failed).toBeLessThan(0.5);
    expect(lane(at(v, 210), 'b').failed).toBe(0);
    expect(lane(at(v, 212), 'b').pulse).toBeGreaterThan(0.5);
    expect(lane(at(v, 260), 'b')).toMatchObject({failed: 0, pulse: 0, shake: 0});
  });
});

describe('computeLogState: fail and recover that change nothing', () => {
  it('ignores a recover on a lane that never failed', () => {
    const v = visual([...seeded, {frame: 100, do: 'recover', lane: 'b'}]);
    for (let frame = 95; frame < 130; frame++) {
      expect(lane(at(v, frame), 'b')).toMatchObject({failed: 0, shake: 0, pulse: 0});
    }
  });

  it('does not shake or fade a lane again when it fails twice', () => {
    const once = visual([...seeded, {frame: 100, do: 'fail', lane: 'b'}]);
    const twice = visual([...seeded, {frame: 100, do: 'fail', lane: 'b'}, {frame: 150, do: 'fail', lane: 'b'}]);
    for (let frame = 148; frame < 170; frame++) {
      expect(lane(at(twice, frame), 'b')).toMatchObject({failed: 1, shake: 0});
      expect(at(twice, frame)).toEqual(at(once, frame));
    }
  });

  it('does not ping a lane again when it recovers twice', () => {
    const v = visual([...seeded, {frame: 100, do: 'fail', lane: 'b'}, {frame: 150, do: 'recover', lane: 'b'}, {frame: 200, do: 'recover', lane: 'b'}]);
    for (let frame = 198; frame < 230; frame++) {
      expect(lane(at(v, frame), 'b')).toMatchObject({failed: 0, pulse: 0});
    }
  });

  it('still lets a copy through after a redundant recover', () => {
    const v = visual([...seeded, {frame: 90, do: 'recover', lane: 'c'}, {frame: 100, do: 'replicate', from: 'a', to: ['c']}]);
    expect(texts(at(v, 160), 'c').slice(0, 3)).toEqual(['x', 'y', 'z']);
  });
});

describe('computeLogState: highlight, clear and note', () => {
  const v = visual([
    {frame: 100, do: 'highlight', lanes: ['a', 'b'], color: 'green'},
    {frame: 120, do: 'highlight', lanes: ['c']},
    {frame: 130, do: 'note', text: 'first'},
    {frame: 160, do: 'note', text: 'second', color: 'red'},
    {frame: 200, do: 'clear'},
  ]);

  it('glows from the step until clear, in the given colour or the lane colour', () => {
    expect(lane(at(v, 100), 'a').glow).toBe(0);
    expect(lane(at(v, 108), 'a')).toMatchObject({glow: 1, glowColor: COLOR_HEX.green});
    expect(lane(at(v, 108), 'c').glow).toBe(0);
    expect(lane(at(v, 199), 'c')).toMatchObject({glow: 1, glowColor: COLOR_HEX.pink});
    expect(lane(at(v, 199), 'b').glow).toBe(1);
    expect(lane(at(v, 204), 'b').glow).toBeLessThan(0.5);
    expect(at(v, 208).lanes.every((l) => l.glow === 0)).toBe(true);
  });

  it('does not blink when a lane that already glows is highlighted again, and takes the new colour', () => {
    const again = visual([
      {frame: 100, do: 'highlight', lanes: ['a']},
      {frame: 150, do: 'highlight', lanes: ['a', 'b'], color: 'amber'},
    ]);
    for (let frame = 149; frame < 160; frame++) expect(lane(at(again, frame), 'a').glow).toBe(1);
    expect(lane(at(again, 149), 'a').glowColor).toBe(COLOR_HEX.cyan);
    expect(lane(at(again, 150), 'a').glowColor).toBe(COLOR_HEX.amber);
    // The lane that joins fades in as usual.
    expect(lane(at(again, 150), 'b').glow).toBe(0);
    expect(lane(at(again, 158), 'b')).toMatchObject({glow: 1, glowColor: COLOR_HEX.amber});
  });

  it('fades in afresh when a lane is highlighted again after a clear', () => {
    const again = visual([
      {frame: 100, do: 'highlight', lanes: ['a']},
      {frame: 150, do: 'clear'},
      {frame: 200, do: 'highlight', lanes: ['a']},
    ]);
    expect(lane(at(again, 199), 'a').glow).toBe(0);
    expect(lane(at(again, 200), 'a').glow).toBe(0);
    expect(lane(at(again, 204), 'a').glow).toBeGreaterThan(0.5);
    expect(lane(at(again, 208), 'a').glow).toBe(1);
  });

  it('shows one note at a time: a newer note replaces the older one', () => {
    expect(at(v, 130).notes).toHaveLength(0);
    expect(at(v, 140).notes).toMatchObject([{text: 'first', color: COLOR_HEX.amber}]);
    expect(at(v, 180).notes).toMatchObject([{text: 'second', color: COLOR_HEX.red}]);
  });

  it('removes the note on clear', () => {
    expect(at(v, 199).notes).toHaveLength(1);
    expect(at(v, 208).notes).toHaveLength(0);
  });

  it('takes a note down by itself after NOTE_FRAMES', () => {
    const lone = visual([{frame: 10, do: 'note', text: 'hello'}]);
    expect(at(lone, 10 + NOTE_FRAMES - 1).notes).toHaveLength(1);
    expect(at(lone, 10 + NOTE_FRAMES + 8).notes).toHaveLength(0);
  });
});

describe('computeLogState: steps on the same frame apply in the order they are written', () => {
  const F = 60;

  it('appends land left to right in step order', () => {
    expect(texts(at(visual([append(F, 'a', 'one'), append(F, 'a', 'two')]), F + 30), 'a').slice(0, 2)).toEqual(['one', 'two']);
    expect(texts(at(visual([append(F, 'a', 'two'), append(F, 'a', 'one')]), F + 30), 'a').slice(0, 2)).toEqual(['two', 'one']);
  });

  it('replicate copies only what was appended before it', () => {
    const before = visual([append(F, 'a', 'x'), {frame: F, do: 'replicate', from: 'a', to: ['b']}]);
    const after = visual([{frame: F, do: 'replicate', from: 'a', to: ['b']}, append(F, 'a', 'x')]);
    expect(texts(at(before, F + 60), 'b')[0]).toBe('x');
    expect(texts(at(after, F + 60), 'b')[0]).toBeNull();
  });

  it('truncate before replicate repairs the lane; replicate before truncate empties it', () => {
    const base: Step[] = [append(0, 'a', 'x'), append(0, 'a', 'y'), append(0, 'b', 'x'), append(0, 'b', 'bad')];
    const repair = visual([...base, {frame: F, do: 'truncate', lane: 'b', count: 1}, {frame: F, do: 'replicate', from: 'a', to: ['b']}]);
    const wipe = visual([...base, {frame: F, do: 'replicate', from: 'a', to: ['b']}, {frame: F, do: 'truncate', lane: 'b', count: 1}]);
    expect(texts(at(repair, F + 80), 'b').slice(0, 2)).toEqual(['x', 'y']);
    expect(texts(at(wipe, F + 80), 'b').slice(0, 2)).toEqual(['x', null]);
  });

  it('the last of fail and recover wins', () => {
    const up = visual([{frame: F, do: 'fail', lane: 'a'}, {frame: F, do: 'recover', lane: 'a'}]);
    const down = visual([{frame: F, do: 'recover', lane: 'a'}, {frame: F, do: 'fail', lane: 'a'}]);
    expect(lane(at(up, F + 30), 'a').failed).toBe(0);
    expect(lane(at(down, F + 30), 'a').failed).toBe(1);
  });

  it('except that a fail or a recover holds for the whole frame, so a replicate written before it is still caught by it', () => {
    const replicate: Step = {frame: F, do: 'replicate', from: 'a', to: ['b', 'c']};
    const fail: Step = {frame: F, do: 'fail', lane: 'b'};
    // The guide says so: the copies to a lane that fails at the same moment are lost, whichever is listed first.
    for (const steps of [
      [...seeded, replicate, fail],
      [...seeded, fail, replicate],
    ]) {
      const state = at(visual(steps), F + 80);
      expect(texts(state, 'b').slice(0, 3)).toEqual(['x', null, null]);
      expect(lane(state, 'b').failed).toBe(1);
      expect(texts(state, 'c').slice(0, 3)).toEqual(['x', 'y', 'z']);
    }
    // And a lane that comes back at that moment takes them, whichever is listed first.
    const down: Step = {frame: 10, do: 'fail', lane: 'b'};
    const recover: Step = {frame: F, do: 'recover', lane: 'b'};
    for (const steps of [
      [...seeded, down, replicate, recover],
      [...seeded, down, recover, replicate],
    ]) {
      expect(texts(at(visual(steps), F + 80), 'b').slice(0, 3)).toEqual(['x', 'y', 'z']);
    }
  });

  it('clear removes what came before it on the frame and spares what comes after', () => {
    const kept = visual([{frame: F, do: 'clear'}, {frame: F, do: 'highlight', lanes: ['a']}, {frame: F, do: 'note', text: 'kept'}]);
    const gone = visual([{frame: F, do: 'highlight', lanes: ['a']}, {frame: F, do: 'note', text: 'gone'}, {frame: F, do: 'clear'}]);
    expect(lane(at(kept, F + 20), 'a').glow).toBe(1);
    expect(at(kept, F + 20).notes).toMatchObject([{text: 'kept'}]);
    expect(lane(at(gone, F + 20), 'a').glow).toBe(0);
    expect(at(gone, F + 20).notes).toHaveLength(0);
  });

  it('the last commit and the last read on a frame decide where the marker and pointer go', () => {
    const v = visual([{frame: F, do: 'commit', index: 5}, {frame: F, do: 'commit', index: 2}, {frame: F, do: 'read', lane: 'a', index: 6}, {frame: F, do: 'read', lane: 'a', index: 4}]);
    const state = at(v, F + MOVE_FRAMES);
    expect(state.commit).toMatchObject({position: 2, index: 2});
    expect(lane(state, 'a').pointer).toMatchObject({slot: 3, index: 4});
  });
});

/** Every number in a state, however deeply nested. */
const numbers = (value: unknown, out: number[] = []): number[] => {
  if (typeof value === 'number') out.push(value);
  else if (Array.isArray(value)) for (const item of value) numbers(item, out);
  else if (value && typeof value === 'object') for (const item of Object.values(value)) numbers(item, out);
  return out;
};

const deepFreeze = <T>(value: T): T => {
  if (value && typeof value === 'object') {
    Object.freeze(value);
    for (const item of Object.values(value)) deepFreeze(item);
  }
  return value;
};

/** The most a log scene can hold: 4 lanes, 8 cells, 16 steps, every text at its longest. */
const largestLanes: Lanes = [
  {id: 'p0', kind: 'queue', label: 'orders-eu-p0'},
  {id: 'p1', kind: 'broker', label: 'Partition 01', color: 'violet'},
  {id: 'p2', label: 'Replica us-2', color: 'blue'},
  {id: 'p3', kind: 'storage', label: 'Follower two', color: 'amber'},
];
const largest = visual(
  [
    ...Array.from({length: 8}, (_, i) => append(10 + i * 10, 'p0', `ord-${i + 1}`)),
    {frame: 100, do: 'replicate', from: 'p0', to: ['p1', 'p2', 'p3']},
    {frame: 160, do: 'commit', index: 8},
    {frame: 180, do: 'read', lane: 'p0', index: 1},
    {frame: 190, do: 'read', lane: 'p1', index: 8},
    {frame: 200, do: 'fail', lane: 'p3'},
    {frame: 200, do: 'truncate', lane: 'p2', count: 8},
    {frame: 240, do: 'highlight', lanes: ['p0', 'p1', 'p2', 'p3'], color: 'pink'},
    {frame: 240, do: 'note', text: 'High watermark = last safe offset!!!', color: 'green'},
  ],
  largestLanes,
  8,
);

describe('computeLogState: determinism', () => {
  it('returns the same state for the same frame, whatever was computed before', () => {
    const first = at(largest, 215);
    for (const frame of [0, 400, 108, 214, 216]) at(largest, frame);
    expect(at(largest, 215)).toEqual(first);
    expect(computeLogState(largest, 215, {entranceLead: 0})).toEqual(first);
  });

  it('does not touch its input', () => {
    const frozen = deepFreeze(structuredClone(largest));
    expect(() => {
      for (let frame = 0; frame < 320; frame += 7) computeLogState(frozen, frame, {entranceLead: 9});
    }).not.toThrow();
    expect(frozen).toEqual(largest);
  });

  it('ignores steps that have not fired yet, apart from knowing a target is about to fail', () => {
    const future = visual([...seeded, {frame: 500, do: 'truncate', lane: 'a', count: 3}, {frame: 500, do: 'commit', index: 3}, {frame: 500, do: 'note', text: 'later'}]);
    expect(at(future, 120)).toEqual(at(visual(seeded), 120));
  });

  it('only ever produces finite numbers', () => {
    for (let frame = -5; frame < 330; frame++) {
      for (const n of numbers(computeLogState(largest, frame, {entranceLead: 9}))) expect(Number.isFinite(n)).toBe(true);
    }
  });
});

describe('computeLogState: entrance', () => {
  it('pops the lanes in one after another, cells fading in left to right', () => {
    const v = visual([]);
    const start = at(v, 0);
    expect(start.lanes.map((l) => l.appear)).toEqual([0, 0, 0]);
    const early = at(v, ENTRANCE_STAGGER + 1);
    expect(early.lanes[0]!.appear).toBeGreaterThan(early.lanes[1]!.appear);
    expect(early.lanes[1]!.appear).toBeGreaterThan(0);
    expect(early.lanes[2]!.appear).toBe(0);
    expect(early.lanes[0]!.cells[0]!.appear).toBeGreaterThan(early.lanes[0]!.cells[5]!.appear);
    const late = at(v, 45);
    for (const l of late.lanes) {
      expect(l.appear).toBeCloseTo(1, 2);
      expect(l.cells.every((cell) => cell.appear === 1)).toBe(true);
    }
  });

  it('starts early by entranceLead so frame 0 already shows the lanes', () => {
    const v = visual([]);
    const lead = computeLogState(v, 0, {entranceLead: 9});
    expect(lead.lanes[0]!.appear).toBeGreaterThan(0.8);
    expect(lead.lanes.every((l) => l.appear > 0)).toBe(true);
    expect(lead.lanes[0]!.cells.every((cell) => cell.appear > 0.5)).toBe(true);
    // The first lane is simply that many frames ahead.
    expect(computeLogState(v, 3, {entranceLead: 9}).lanes[0]).toEqual(computeLogState(v, 12, {entranceLead: 0}).lanes[0]);
  });

  it('has every lane nearly in at frame 0 of the video, however many there are', () => {
    for (const count of [1, 2, 3, 4]) {
      const v = visual([], largestLanes.slice(0, count), 8);
      const start = computeLogState(v, 0, {entranceLead: 9});
      for (const l of start.lanes) {
        expect(l.appear).toBeGreaterThan(0.85);
        expect(l.cells.every((cell) => cell.appear > 0.5)).toBe(true);
      }
      // The last lane has been popping for at least ENTRANCE_SETTLE frames by then.
      expect(computeLogState(v, -ENTRANCE_SETTLE + 1, {entranceLead: 9}).lanes[count - 1]!.appear).toBeGreaterThan(0);
    }
    // Four lanes do not fit the usual stagger into nine frames: they still come one after another, only closer together.
    const four = (frame: number) => computeLogState(visual([], largestLanes, 8), frame, {entranceLead: 9}).lanes.map((l) => l.appear);
    expect(four(-ENTRANCE_SETTLE)[3]).toBe(0);
    const early = four(-ENTRANCE_SETTLE + 1);
    expect(early[0]!).toBeGreaterThan(early[1]!);
    expect(early[1]!).toBeGreaterThan(early[2]!);
    expect(early[2]!).toBeGreaterThan(early[3]!);
  });

  it('keeps the usual stagger when the head start is long enough for it, and without a head start', () => {
    const v = visual([], largestLanes, 8);
    const long = computeLogState(v, 0, {entranceLead: 30});
    const none = computeLogState(v, 30, {entranceLead: 0});
    expect(long).toEqual(none);
    expect(computeLogState(v, 3 * ENTRANCE_STAGGER, {}).lanes[3]!.appear).toBe(0);
    expect(computeLogState(v, 3 * ENTRANCE_STAGGER + 1, {}).lanes[3]!.appear).toBeGreaterThan(0);
  });
});

describe('computeLogState: the largest scene the schema allows', () => {
  it('fills four lanes of eight cells from one replicate', () => {
    const state = at(largest, 159);
    expect(state.capacity).toBe(8);
    for (const id of ['p0', 'p1', 'p2', 'p3']) {
      expect(texts(state, id)).toEqual(['ord-1', 'ord-2', 'ord-3', 'ord-4', 'ord-5', 'ord-6', 'ord-7', 'ord-8']);
    }
    expect(state.packets).toHaveLength(0);
  });

  it('has 24 copies on their way at the busiest moment, none of them out of range', () => {
    let most = 0;
    for (let frame = 100; frame < 160; frame++) {
      const packets = at(largest, frame).packets;
      most = Math.max(most, packets.length);
      for (const p of packets) {
        expect(p.t).toBeGreaterThanOrEqual(0);
        expect(p.t).toBeLessThanOrEqual(1);
        expect(p.slot).toBeLessThan(8);
        expect(p.from).toBe(0);
      }
      expect(new Set(packets.map((p) => p.key)).size).toBe(packets.length);
    }
    expect(most).toBeGreaterThanOrEqual(12);
    expect(most).toBeLessThanOrEqual(24);
  });

  it('ends committed to the last cell, with a whole lane truncated and one lane down', () => {
    const state = at(largest, 320);
    expect(state.commit).toMatchObject({position: 8, index: 8});
    expect(lane(state, 'p0').cells.every((cell) => cell.entry?.committed === 1)).toBe(true);
    expect(texts(state, 'p2')).toEqual([null, null, null, null, null, null, null, null]);
    expect(lane(state, 'p2').cells.every((cell) => cell.ghost === null)).toBe(true);
    expect(lane(state, 'p3').failed).toBe(1);
    expect(lane(state, 'p1').pointer).toMatchObject({slot: 7, index: 8});
    expect(state.lanes.every((l) => l.glow === 1)).toBe(true);
    expect(state.notes).toHaveLength(1);
  });
});

/** Lowest pixel a lane draws under its cells: the position numbers, or the read pointer when the scene has one. */
const laneBottom = (layout: ReturnType<typeof layoutLog>, row: number, withPointer: boolean): number =>
  layout.rowY[row]! +
  layout.cell.height / 2 +
  (withPointer ? layout.pointer.offset + layout.pointer.caret + layout.pointer.chipHeight : layout.index.room);

describe('layoutLog', () => {
  const labels = ['orders-eu-p0', 'Partition 01', 'Replica us-2', 'Follower two'];
  const kinds = ['queue', 'broker', undefined, 'storage'] as const;
  const stages: Array<[string, Rect]> = [
    ['stage', STAGE],
    ['stage with captions', STAGE_WITH_CAPTIONS],
  ];

  const scene = (laneCount: number, capacity: number, opts: {long: boolean; chrome: boolean; icons: boolean}): ResolvedLog =>
    visual(
      [
        append(0, 'l0', opts.long ? 'ord-8' : 'A'),
        ...(opts.chrome ? ([{frame: 1, do: 'commit', index: capacity}, {frame: 2, do: 'read', lane: 'l0', index: capacity}] as Step[]) : []),
      ],
      Array.from({length: laneCount}, (_, i) => ({
        id: `l${i}`,
        label: opts.long ? labels[i]! : 'Log',
        ...(opts.icons && kinds[i] ? {kind: kinds[i]} : {}),
      })),
      capacity,
    );

  const cases: Array<[string, Rect, ResolvedLog, boolean]> = [];
  for (const [stageName, stage] of stages) {
    for (const laneCount of [1, 2, 3, 4]) {
      for (const capacity of [4, 5, 6, 7, 8]) {
        for (const long of [false, true]) {
          for (const chrome of [false, true]) {
            for (const icons of [false, true]) {
              const name = `${laneCount} lane(s) x ${capacity} cells, ${long ? 'longest' : 'short'} text, ${chrome ? 'with' : 'no'} marker and pointer, ${icons ? 'icons' : 'no icons'}, ${stageName}`;
              cases.push([name, stage, scene(laneCount, capacity, {long, chrome, icons}), chrome]);
            }
          }
        }
      }
    }
  }

  it.each(cases)('%s: everything stays inside the stage', (_name, stage, v, chrome) => {
    const layout = layoutLog(v, stage);
    const right = stage.x + stage.width;
    const bottom = stage.y + stage.height;
    const eps = 0.01;

    layout.cards.forEach((card, row) => {
      expect(card.cx - card.w / 2).toBeGreaterThanOrEqual(stage.x - eps);
      expect(card.cy - card.h / 2).toBeGreaterThanOrEqual(stage.y - eps);
      expect(card.cy + card.h / 2).toBeLessThanOrEqual(bottom + eps);
      // The tape starts to the right of the label block.
      expect(layout.cell.left - layout.trackPad).toBeGreaterThan(card.cx + card.w / 2 + 4);
      expect(card.cy).toBe(layout.rowY[row]);
      expect(layout.rowY[row]! - layout.cell.height / 2 - layout.trackPad).toBeGreaterThanOrEqual(stage.y - eps);
      expect(laneBottom(layout, row, chrome)).toBeLessThanOrEqual(bottom + eps);
    });

    const tapeRight = cellCentre(layout, 0, layout.capacity - 1).x + layout.cell.width / 2 + layout.trackPad;
    expect(tapeRight).toBeLessThanOrEqual(right + eps);
    if (chrome) {
      // Fully committed, the marker stands clear of the tape and still inside the stage.
      expect(boundaryX(layout, layout.capacity) - MARKER_HALF).toBeGreaterThan(tapeRight);
      expect(boundaryX(layout, layout.capacity) + MARKER_HALF).toBeLessThanOrEqual(right + eps);
      expect(layout.commit.top - 4 - layout.commit.chipHeight).toBeGreaterThanOrEqual(stage.y - eps);
      expect(layout.commit.bottom).toBeLessThanOrEqual(bottom + eps);
      expect(layout.commit.chipWidth).toBeLessThan(stage.width);
    }
  });

  it.each(cases)('%s: nothing overlaps and all text is readable', (_name, stage, v, chrome) => {
    const layout = layoutLog(v, stage);
    const {cell} = layout;

    // Lanes: label blocks stack without touching, and whatever hangs under one row clears the next row.
    for (let row = 1; row < layout.rowY.length; row++) {
      const above = layout.cards[row - 1]!;
      const below = layout.cards[row]!;
      expect(below.cy - below.h / 2).toBeGreaterThan(above.cy + above.h / 2 + 8);
      expect(layout.rowY[row]! - cell.height / 2 - layout.trackPad).toBeGreaterThan(laneBottom(layout, row - 1, chrome) + 4);
    }

    // Cells: evenly spaced, never touching, big enough for their text.
    expect(cell.gap).toBeGreaterThanOrEqual(4);
    expect(cell.pitch).toBeCloseTo(cell.width + cell.gap, 6);
    expect(cell.height).toBeGreaterThanOrEqual(56);
    expect(layout.entryFont).toBeGreaterThanOrEqual(22);
    expect(layout.entryFont).toBeLessThanOrEqual(cell.height * 0.5);
    const longest = v.steps.reduce((max, s) => (s.do === 'append' ? Math.max(max, s.text.length) : max), 0);
    const inked = textWidth('x'.repeat(longest), layout.entryFont, 'mono') + longest * layout.entryTracking;
    // 3 px of border on each side.
    expect(inked).toBeLessThanOrEqual(cell.width - 6);

    expect(layout.index.font).toBeGreaterThanOrEqual(22);
    expect(layout.pointer.font).toBeGreaterThanOrEqual(22);
    expect(layout.commit.font).toBeGreaterThanOrEqual(22);
    expect(layout.packetRadius).toBeLessThan(cell.width / 4);

    // Labels: at the size NodeCard will pick, every line fits between the block's borders.
    for (const [row, def] of v.lanes.entries()) {
      const card = layout.cards[row]!;
      // What is drawn: every lane's label at the size the layout chose for all of them.
      const text = fitCardText(def.label, card.w, undefined, {labelMax: layout.labelSize, height: def.kind ? card.h : undefined});
      expect(text.fits).toBe(true);
      expect(text.label.fontSize).toBeGreaterThanOrEqual(CARD.labelMin);
      expect(card.h).toBeGreaterThanOrEqual(text.height + (def.kind ? CARD.iconMin : 0) + 20);
    }

    // The commit marker between two cells stands in the gap, not on a cell.
    for (let count = 1; count < layout.capacity; count++) {
      const x = boundaryX(layout, count);
      expect(x).toBeGreaterThan(cellCentre(layout, 0, count - 1).x + cell.width / 2 - 0.01);
      expect(x).toBeLessThan(cellCentre(layout, 0, count).x - cell.width / 2 + 0.01);
    }
  });

  it.each(cases)('%s: the path of a copy is drawn only in the gaps between lanes', (_name, stage, v, chrome) => {
    const layout = layoutLog(v, stage);
    const count = v.lanes.length;
    const half = layout.cell.height / 2;
    for (let from = 0; from < count; from++) {
      for (let to = 0; to < count; to++) {
        const slot = layout.capacity - 1;
        const run = copyRun(layout, from, to, slot);
        expect(run.x).toBe(cellCentre(layout, from, slot).x);
        expect(run.pieces).toHaveLength(Math.abs(to - from));
        if (from === to) continue;
        expect(run.down).toBe(to > from);
        expect(run.edge).toBe(layout.rowY[from]! + (run.down ? half : -half));
        run.pieces.forEach((piece, i) => {
          const upper = Math.min(from, to) + (run.down ? i : run.pieces.length - 1 - i);
          const top = Math.min(piece.start, piece.tip);
          const bottom = Math.max(piece.start, piece.tip);
          // Below the position numbers of the lane above the gap, above the tape of the lane below it.
          expect(top).toBeGreaterThan(layout.rowY[upper]! + half + layout.index.room);
          expect(bottom).toBeLessThan(layout.rowY[upper + 1]! - half - layout.trackPad);
          // Room for the line and its arrowhead.
          expect(bottom - top).toBeGreaterThan(30);
          expect((piece.tip - piece.start) * (run.down ? 1 : -1)).toBeGreaterThan(0);
        });
        // The last piece ends at the target.
        const tip = run.pieces[run.pieces.length - 1]!.tip;
        expect(Math.abs(tip - layout.rowY[to]!)).toBeLessThan(half + layout.index.room + 4);
      }
    }
    expect(chrome).toBe(v.steps.some((s) => s.do === 'commit'));
  });

  it('gives one lane of four cells much bigger cells than four lanes of eight', () => {
    const lost = layoutLog(scene(1, 4, {long: false, chrome: false, icons: true}), STAGE);
    const dense = layoutLog(scene(4, 8, {long: true, chrome: true, icons: true}), STAGE);
    expect(lost.cell.width).toBeGreaterThan(dense.cell.width * 1.8);
    expect(lost.cell.height).toBeGreaterThan(dense.cell.height * 1.8);
    expect(lost.entryFont).toBeGreaterThan(dense.entryFont * 1.8);
    // The single lane uses nearly the whole width of the stage.
    const used = cellCentre(lost, 0, 3).x + lost.cell.width / 2 - (lost.cards[0]!.cx - lost.cards[0]!.w / 2);
    expect(used).toBeGreaterThan(STAGE.width * 0.9);
  });

  it('centres the lanes vertically in the stage', () => {
    const layout = layoutLog(scene(3, 6, {long: false, chrome: false, icons: true}), STAGE);
    const top = layout.cards[0]!.cy - layout.cards[0]!.h / 2;
    // The position numbers under the last row hang lower than its label block.
    const bottom = Math.max(layout.cards[2]!.cy + layout.cards[2]!.h / 2, laneBottom(layout, 2, false));
    expect(top - STAGE.y).toBeCloseTo(STAGE.y + STAGE.height - bottom, 0);
  });

  it('uses the default capacity when the scene names none', () => {
    expect(layoutLog(visual([]), STAGE).capacity).toBe(DEFAULT_CAPACITY);
  });

  it('is a pure function of its input', () => {
    const v = scene(4, 8, {long: true, chrome: true, icons: true});
    expect(layoutLog(v, STAGE)).toEqual(layoutLog(structuredClone(v), {...STAGE}));
  });
});

describe('log fixtures', () => {
  const fixtures = ['log-replication.json', 'log-crowded.json', 'log-review.json'];

  const load = (name: string) => {
    const file = path.join(import.meta.dirname, '..', 'fixtures', name);
    const result = validateStoryboard(JSON.parse(fs.readFileSync(file, 'utf8')));
    if (!result.ok) throw new Error(`${name} is not a valid storyboard: ${JSON.stringify(result.issues)}`);
    return resolveStoryboard(result.storyboard, estimateTiming(result.storyboard, 'en'), {brand: DEFAULT_BRAND, episode: 1});
  };

  it.each(fixtures)('%s is a valid storyboard whose every frame can be drawn on its own', (name) => {
    const props = load(name);
    expect(props.scenes.length).toBeGreaterThanOrEqual(2);
    props.scenes.forEach((scene, index) => {
      expect(scene.visual.type).toBe('log');
      if (scene.visual.type !== 'log') return;
      const layout = layoutLog(scene.visual, STAGE);
      expect(layout.rowY).toHaveLength(scene.visual.lanes.length);
      for (let frame = 0; frame < scene.durationInFrames; frame++) {
        const state = computeLogState(scene.visual, frame, {entranceLead: index === 0 ? 9 : 0});
        for (const n of numbers(state)) expect(Number.isFinite(n)).toBe(true);
        for (const l of state.lanes) expect(l.cells).toHaveLength(layout.capacity);
        for (const packet of state.packets) expect(packet.slot).toBeLessThan(layout.capacity);
      }
    });
  });

  it('log-replication.json tells the story it claims to', () => {
    const [write, replicate, failure, conflict] = load('log-replication.json').scenes.map((scene) => {
      if (scene.visual.type !== 'log') throw new Error('expected a log scene');
      return computeLogState(scene.visual, scene.durationInFrames - 1);
    });
    expect(texts(write!, 'leader').slice(0, 3)).toEqual(['x=1', 'y=2', 'z=3']);
    expect(texts(write!, 'f1')[0]).toBeNull();

    for (const id of ['leader', 'f1', 'f2']) {
      expect(lane(replicate!, id).cells.slice(0, 3).map((cell) => cell.entry?.committed)).toEqual([1, 1, 1]);
    }
    expect(lane(replicate!, 'f1').pointer).toMatchObject({slot: 2, index: 3});

    expect(lane(failure!, 'f2').failed).toBe(0);
    expect(texts(failure!, 'f2').slice(0, 4)).toEqual(['x=1', 'y=2', 'z=3', 'x=4']);
    expect(failure!.commit).toMatchObject({position: 4});

    for (const id of ['old', 'new', 'f']) expect(texts(conflict!, id)).toEqual(['x=1', 'y=2', null, null, null, null]);
    expect(conflict!.commit).toMatchObject({position: 2});
  });

  it('log-review.json uses every step type at the limits of the schema, and ends up where it says', () => {
    const scenes = load('log-review.json').scenes;
    const logs = scenes.map((scene) => {
      if (scene.visual.type !== 'log') throw new Error('expected a log scene');
      return {visual: scene.visual, duration: scene.durationInFrames};
    });
    const used = new Set(logs.flatMap(({visual: v}) => v.steps.map((s) => s.do)));
    expect([...used].sort()).toEqual(['append', 'clear', 'commit', 'fail', 'highlight', 'note', 'read', 'recover', 'replicate', 'truncate']);
    expect(logs.map(({visual: v}) => v.lanes.length).sort()).toEqual([1, 2, 3, 4]);
    expect(logs.every(({visual: v}) => v.steps.length >= 15)).toBe(true);
    // A step on the first frame of a scene, two steps on one frame, and a step close to the end of a scene.
    expect(logs[0]!.visual.steps.filter((s) => s.frame === 0)).toHaveLength(2);
    expect(logs.some(({visual: v, duration}) => v.steps.some((s) => duration - s.frame < 30))).toBe(true);

    const end = logs.map(({visual: v, duration}) => computeLogState(v, duration - 1));
    const [store, segment, replica, quorum] = end;
    expect(lane(store!, 'proj').length).toBe(8);
    expect(lane(store!, 'audit').length).toBe(0);
    expect(lane(store!, 'search').failed).toBe(1);
    expect(store!.commit).toMatchObject({position: 8});
    expect(lane(store!, 'audit').pointer).toMatchObject({slot: 7, index: 8});

    expect(texts(segment!, 'seg')).toEqual(['a', 'bb', 'ccc', 'dddd', 'eeeee', 'f2', null, null]);
    expect(lane(segment!, 'seg').pointer).toMatchObject({index: 1});

    // The copy sent while the replica was down is lost; the one after it recovered arrives.
    const lost = logs[2]!.visual.steps.filter((s) => s.do === 'replicate')[1]!.frame;
    const during = computeLogState(logs[2]!.visual, lost + SOURCE_SETTLE + HOP_FRAMES + 4);
    expect(lane(during, 'r').cells[2]).toMatchObject({entry: null});
    expect(lane(during, 'r').cells[2]!.miss).toBeGreaterThan(0.5);
    expect(texts(replica!, 'r')).toEqual(['INS', 'UPD', 'DEL', null, null]);
    expect(lane(replica!, 'r').failed).toBe(0);

    for (const id of ['f1', 'lead', 'f2']) expect(texts(quorum!, id).slice(0, 5)).toEqual(['x=1', 'y=2', 'z=3', 'w=4', null]);
    expect(quorum!.commit).toMatchObject({position: 4});
  });

  it('log-crowded.json reaches every extreme: full lanes, a refused append, a lost copy', () => {
    const scenes = load('log-crowded.json').scenes;
    const end = scenes.map((scene) => {
      if (scene.visual.type !== 'log') throw new Error('expected a log scene');
      return computeLogState(scene.visual, scene.durationInFrames - 1);
    });
    expect(end[0]!.capacity).toBe(8);
    expect(lane(end[0]!, 'p1').length).toBe(8);
    expect(lane(end[0]!, 'p2').length).toBe(5);
    expect(lane(end[0]!, 'p3').failed).toBe(1);
    expect(texts(end[1]!, 'wal')).toEqual(['put A', 'put B', 'del A', 'put C']);
    expect(texts(end[2]!, 'replica').slice(0, 3)).toEqual(['A', 'B', 'C']);
  });
});
