import fs from 'node:fs';
import path from 'node:path';
import {describe, expect, it} from 'vitest';
import {DEFAULT_BRAND} from '../../src/core/brand';
import {resolveStoryboard, type ResolvedRing} from '../../src/core/resolve';
import {estimateTiming} from '../../src/core/timing';
import {validateStoryboard} from '../../src/core/validate';
import type {Box} from '../../src/video/kit/geometry';
import {calloutFontSize} from '../../src/video/kit/text';
import {arcPath, layoutRing} from '../../src/video/scenes/ring/layout';
import {
  ADD_DELAY,
  KEY_STAGGER,
  REMOVE_DELAY,
  unownedColor,
  WALK_DELAY,
  clockwise,
  computeRingState,
  keySwell,
  mixHex,
  ownerOf,
  walkFrames,
  type RingState,
} from '../../src/video/scenes/ring/state';
import {COLOR_HEX, STAGE, STAGE_WITH_CAPTIONS, TYPE, type Rect} from '../../src/video/theme';

type Step = ResolvedRing['steps'][number];

const nodes: ResolvedRing['nodes'] = [
  {id: 'a', label: 'Cache A', pos: 40, color: 'cyan'},
  {id: 'b', label: 'Cache B', pos: 160, color: 'violet'},
  {id: 'c', label: 'Cache C', pos: 280, color: 'amber'},
  {id: 'd', label: 'Cache D', pos: 100, color: 'green', hidden: true},
];

const keys: NonNullable<ResolvedRing['keys']> = [
  {id: 'k1', label: 'user:7', pos: 10},
  {id: 'k2', label: 'cart:3', pos: 75},
  {id: 'k3', label: 'img:42', pos: 120},
  {id: 'k4', label: 'sess:9', pos: 200},
  {id: 'k5', label: 'feed:1', pos: 245},
  {id: 'k6', label: 'user:8', pos: 320},
];
const allKeys = keys.map((key) => key.id);

const ring = (steps: Step[], overrides: Partial<ResolvedRing> = {}): ResolvedRing => ({type: 'ring', nodes, keys, steps, ...overrides});

const keyOf = (state: RingState, id: string) => state.keys.find((key) => key.id === id)!;
const nodeOf = (state: RingState, id: string) => state.nodes.find((node) => node.id === id)!;

/** Every number anywhere in a state, to check none of them is NaN or infinite. */
const numbersIn = (value: unknown): number[] => {
  if (typeof value === 'number') return [value];
  if (Array.isArray(value)) return value.flatMap(numbersIn);
  if (value && typeof value === 'object') return Object.values(value).flatMap(numbersIn);
  return [];
};

const edges = (box: Box) => ({left: box.cx - box.w / 2, right: box.cx + box.w / 2, top: box.cy - box.h / 2, bottom: box.cy + box.h / 2});
const intersect = (a: Box, b: Box): boolean => Math.abs(a.cx - b.cx) < (a.w + b.w) / 2 && Math.abs(a.cy - b.cy) < (a.h + b.h) / 2;
const within = (box: Box, stage: Rect): boolean => {
  const e = edges(box);
  return e.left >= stage.x && e.right <= stage.x + stage.width && e.top >= stage.y && e.bottom <= stage.y + stage.height;
};

/** The most the schema allows: 8 nodes and 10 keys with 8-character labels, 14 steps of every kind. */
const largest: ResolvedRing = {
  type: 'ring',
  nodes: [
    {id: 'n1', label: 'shard-01', pos: 0},
    {id: 'n2', label: 'shard-02', pos: 45},
    {id: 'n3', label: 'Cache-EU', pos: 90},
    {id: 'n4', label: 'shard-04', pos: 135, hidden: true},
    {id: 'n5', label: 'shard-05', pos: 180},
    {id: 'n6', label: 'shard-06', pos: 225},
    {id: 'n7', label: 'shard-07', pos: 270, hidden: true},
    {id: 'n8', label: 'shard-08', pos: 315},
  ],
  keys: [
    {id: 'k1', label: 'user:417', pos: 12},
    {id: 'k2', label: 'cart:992', pos: 20},
    {id: 'k3', label: 'sess:a1f', pos: 28},
    {id: 'k4', label: 'img:0042', pos: 62},
    {id: 'k5', label: 'feed:tl9', pos: 105},
    {id: 'k6', label: 'order:77', pos: 118},
    {id: 'k7', label: 'geo:IN-5', pos: 200},
    {id: 'k8', label: 'tok:9f2c', pos: 248},
    {id: 'k9', label: 'page:idx', pos: 262},
    {id: 'k10', label: 'cfg:prod', pos: 338},
  ],
  steps: [
    {frame: 20, do: 'place', keys: ['k1', 'k2', 'k3', 'k4', 'k5', 'k6', 'k7', 'k8']},
    {frame: 80, do: 'place', keys: ['k9', 'k10']},
    {frame: 130, do: 'arc', from: 225, to: 315, color: 'pink'},
    {frame: 130, do: 'highlight', ids: ['k8', 'k9', 'n8'], color: 'pink'},
    {frame: 180, do: 'clear'},
    {frame: 180, do: 'add', node: 'n7'},
    {frame: 180, do: 'note', text: 'A note at the longest length allowed'},
    {frame: 260, do: 'add', node: 'n4'},
    {frame: 330, do: 'remove', node: 'n1'},
    {frame: 330, do: 'note', text: 'Its keys walk on to the next shard!!', color: 'red'},
    {frame: 400, do: 'highlight', ids: ['k1', 'k2', 'k3', 'k4', 'k5', 'k6', 'k7', 'k10']},
    {frame: 450, do: 'clear'},
    {frame: 450, do: 'remove', node: 'n5'},
    {frame: 500, do: 'place', keys: ['k1', 'k5', 'k9']},
  ],
};

describe('ring ownership', () => {
  it('gives a position to the first node at or after it, clockwise', () => {
    const members = nodes.filter((node) => !node.hidden);
    expect(ownerOf(10, members)?.id).toBe('a');
    expect(ownerOf(40, members)?.id).toBe('a');
    expect(ownerOf(41, members)?.id).toBe('b');
    expect(ownerOf(160, members)?.id).toBe('b');
    expect(ownerOf(200, members)?.id).toBe('c');
  });

  it('wraps past the top of the ring', () => {
    expect(ownerOf(320, nodes.filter((node) => !node.hidden))?.id).toBe('a');
    expect(clockwise(320, 40)).toBe(80);
    expect(clockwise(40, 320)).toBe(280);
    expect(clockwise(90, 90)).toBe(0);
  });

  it('has no owner on an empty ring', () => {
    expect(ownerOf(10, [])).toBeNull();
  });

  it('walks short distances in about one arrow-crossing and caps long ones', () => {
    expect(walkFrames(20)).toBeGreaterThanOrEqual(14);
    expect(walkFrames(20)).toBeLessThanOrEqual(18);
    expect(walkFrames(350)).toBeLessThanOrEqual(44);
    expect(walkFrames(200)).toBeGreaterThan(walkFrames(60));
  });

  it('blends colours into a hex string', () => {
    expect(mixHex('#000000', '#FFFFFF', 0)).toBe('#000000');
    expect(mixHex('#000000', '#FFFFFF', 1)).toBe('#FFFFFF');
    expect(mixHex('#000000', '#FFFFFF', 0.5)).toBe('#808080');
    expect(mixHex('#102030', '#102030', 0.3)).toMatch(/^#[0-9A-F]{6}$/);
  });
});

describe('ring entrance', () => {
  const visual = ring([]);

  it('starts empty without a lead and fills in within a second', () => {
    const first = computeRingState(visual, 0);
    expect(first.ringDraw).toBe(0);
    expect(first.nodes.every((node) => node.appear === 0)).toBe(true);
    const settled = computeRingState(visual, 40);
    expect(settled.ringDraw).toBe(1);
    for (const id of ['a', 'b', 'c']) expect(nodeOf(settled, id).appear).toBeCloseTo(1, 1);
  });

  it('is already on screen at frame 0 when given an entrance lead', () => {
    const first = computeRingState(visual, 0, {entranceLead: 9});
    expect(first.ringDraw).toBeGreaterThan(0.5);
    expect(nodeOf(first, 'a').appear).toBeGreaterThan(0.5);
  });

  it('keeps hidden nodes and unplaced keys invisible', () => {
    const state = computeRingState(visual, 200);
    expect(nodeOf(state, 'd').appear).toBe(0);
    expect(nodeOf(state, 'd').member).toBe(false);
    expect(state.keys.every((key) => key.appear === 0 && key.owner === null)).toBe(true);
    expect(state.walks).toEqual([]);
    expect(state.tally).toBeNull();
  });

  it('tints each stretch of the ring in the colour of the visible node that owns it', () => {
    const state = computeRingState(visual, 60);
    const byEnd = Object.fromEntries(state.ownedArcs.map((arc) => [arc.key, arc]));
    expect(byEnd['piece-a']).toMatchObject({from: 280, span: 120, owner: 'a', color: COLOR_HEX.cyan, sweep: 1});
    // The hidden node cuts the ring too, but both pieces belong to the next visible node.
    expect(byEnd['piece-d']).toMatchObject({from: 40, span: 60, owner: 'b', color: COLOR_HEX.violet});
    expect(byEnd['piece-b']).toMatchObject({from: 100, span: 60, owner: 'b'});
    expect(state.ownedArcs.reduce((sum, arc) => sum + arc.span, 0)).toBe(360);
  });
});

describe('place', () => {
  const visual = ring([{frame: 30, do: 'place', keys: ['k2', 'k4']}]);
  const walk = walkFrames(clockwise(75, 160));

  it('does nothing before its frame', () => {
    const state = computeRingState(visual, 29);
    expect(keyOf(state, 'k2').appear).toBe(0);
    expect(keyOf(state, 'k2').owner).toBeNull();
  });

  it('drops the key in white, then sends a dot clockwise to the owner', () => {
    const dropping = computeRingState(visual, 34);
    expect(keyOf(dropping, 'k2').appear).toBeGreaterThan(0);
    expect(keyOf(dropping, 'k2').seat).toBeGreaterThan(0);
    expect(keyOf(dropping, 'k2').seat).toBeLessThan(1);
    expect(keyOf(dropping, 'k2').color).toBe(unownedColor());
    expect(keyOf(dropping, 'k2').owner).toBe('b');
    expect(dropping.walks).toEqual([]);

    const start = 30 + WALK_DELAY;
    const early = computeRingState(visual, start + 3).walks.find((w) => w.keyId === 'k2')!;
    const late = computeRingState(visual, start + walk - 3).walks.find((w) => w.keyId === 'k2')!;
    expect(early).toMatchObject({from: 75, span: 85, to: 'b', color: COLOR_HEX.violet});
    expect(early.t).toBeGreaterThan(0);
    expect(late.t).toBeGreaterThan(early.t);
    expect(late.t).toBeLessThan(1);
    expect(keyOf(computeRingState(visual, start + walk - 1), 'k2').color).toBe(unownedColor());
  });

  it('takes the owner colour once the dot arrives and the dot is gone', () => {
    const arrival = 30 + WALK_DELAY + walk;
    const after = computeRingState(visual, arrival + 20);
    expect(keyOf(after, 'k2').color).toBe(COLOR_HEX.violet);
    expect(keyOf(after, 'k2').seat).toBe(1);
    expect(after.walks.filter((w) => w.keyId === 'k2')).toEqual([]);
    // The owner acknowledges the arrival.
    expect(nodeOf(computeRingState(visual, arrival + 5), 'b').pulse).toBeGreaterThan(0);
  });

  it('staggers the keys of one step', () => {
    const state = computeRingState(visual, 30 + KEY_STAGGER);
    expect(keyOf(state, 'k2').appear).toBeGreaterThan(0);
    expect(keyOf(state, 'k4').appear).toBe(0);
    expect(keyOf(computeRingState(visual, 30 + KEY_STAGGER + 3), 'k4').appear).toBeGreaterThan(0);
  });

  it('treats a second place of the same key as a lookup: a new walk, no drop, no recolour', () => {
    const again = ring([
      {frame: 30, do: 'place', keys: ['k2']},
      {frame: 200, do: 'place', keys: ['k2']},
    ]);
    const state = computeRingState(again, 205);
    expect(keyOf(state, 'k2').seat).toBe(1);
    expect(keyOf(state, 'k2').color).toBe(COLOR_HEX.violet);
    expect(state.walks.filter((w) => w.keyId === 'k2')).toHaveLength(1);
    expect(keyOf(computeRingState(again, 199), 'k2').flash).toBe(0);
    expect(keyOf(state, 'k2').flash).toBeGreaterThan(0);
  });

  it('shows keys placed on the first frame as already owned, with no drop and no walk', () => {
    const seated = ring([{frame: 0, do: 'place', keys: allKeys}]);
    for (const frame of [0, 5, 20, 60]) expect(computeRingState(seated, frame).walks).toEqual([]);
    const state = computeRingState(seated, 60);
    expect(keyOf(state, 'k2')).toMatchObject({seat: 1, color: COLOR_HEX.violet, owner: 'b'});
    expect(keyOf(state, 'k6')).toMatchObject({seat: 1, color: COLOR_HEX.cyan, owner: 'a'});
    expect(keyOf(state, 'k2').appear).toBeCloseTo(1, 1);
    // With a lead they are part of the opening picture.
    expect(keyOf(computeRingState(seated, 0, {entranceLead: 9}), 'k1').appear).toBeGreaterThan(0);
  });
});

describe('add', () => {
  const visual = ring([
    {frame: 0, do: 'place', keys: allKeys},
    {frame: 100, do: 'add', node: 'd'},
  ]);
  const arrival = 100 + ADD_DELAY + walkFrames(clockwise(75, 100));

  it('pops the node in with a badge and makes it a member at once', () => {
    expect(nodeOf(computeRingState(visual, 99), 'd')).toMatchObject({appear: 0, member: false, badge: null});
    const state = computeRingState(visual, 115);
    expect(nodeOf(state, 'd').member).toBe(true);
    expect(nodeOf(state, 'd').appear).toBeGreaterThan(0.8);
    expect(nodeOf(state, 'd').badge).toMatchObject({text: 'new'});
    expect(nodeOf(computeRingState(visual, 320), 'd').badge).toBeNull();
  });

  it('moves only the keys in the new arc, and leaves every other key untouched', () => {
    const before = computeRingState(visual, 99);
    const after = computeRingState(visual, arrival + 40);
    expect(keyOf(after, 'k2')).toMatchObject({owner: 'd', color: COLOR_HEX.green});
    for (const id of ['k1', 'k3', 'k4', 'k5', 'k6']) {
      expect(keyOf(after, id).owner).toBe(keyOf(before, id).owner);
      expect(keyOf(after, id).color).toBe(keyOf(before, id).color);
      expect(keyOf(after, id).pos).toBe(keyOf(before, id).pos);
    }
  });

  it('sends one dot, from the moved key to the new node', () => {
    for (let frame = 100; frame < arrival + 30; frame++) {
      const state = computeRingState(visual, frame);
      expect(state.walks.every((w) => w.keyId === 'k2' && w.to === 'd')).toBe(true);
    }
    const walking = computeRingState(visual, 100 + ADD_DELAY + 4);
    expect(walking.walks).toHaveLength(1);
    expect(walking.walks[0]).toMatchObject({from: 75, span: 25, color: COLOR_HEX.green});
    // It keeps its old colour until the dot lands.
    expect(keyOf(walking, 'k2').color).toBe(COLOR_HEX.violet);
  });

  it('pushes the untouched keys into the background while the move happens, then restores them', () => {
    const during = computeRingState(visual, 100 + ADD_DELAY + 8);
    expect(keyOf(during, 'k2').dim).toBe(0);
    for (const id of ['k1', 'k3', 'k4', 'k5', 'k6']) expect(keyOf(during, id).dim).toBeGreaterThan(0.8);
    expect(keyOf(computeRingState(visual, 98), 'k1').dim).toBe(0);
    expect(computeRingState(visual, arrival + 60).keys.every((key) => key.dim === 0)).toBe(true);
  });

  it('flashes the moved key and counts it', () => {
    expect(keyOf(computeRingState(visual, 100 + ADD_DELAY + 2), 'k2').flash).toBeGreaterThan(0.3);
    expect(keyOf(computeRingState(visual, 100 + ADD_DELAY + 2), 'k1').flash).toBe(0);
    expect(computeRingState(visual, 100 + ADD_DELAY + 20).tally).toMatchObject({moved: 1, total: 6, color: COLOR_HEX.green});
    expect(computeRingState(visual, 99).tally).toBeNull();
    expect(computeRingState(visual, 400).tally).toBeNull();
  });

  it('sweeps the new colour over the arc the node took', () => {
    const piece = (frame: number) => computeRingState(visual, frame).ownedArcs.find((arc) => arc.key === 'piece-d')!;
    expect(piece(99)).toMatchObject({owner: 'b', sweep: 1});
    expect(piece(100 + ADD_DELAY)).toMatchObject({owner: 'd', color: COLOR_HEX.green, prevColor: COLOR_HEX.violet, sweep: 0});
    expect(piece(100 + ADD_DELAY + 9).sweep).toBeGreaterThan(0);
    expect(piece(100 + ADD_DELAY + 9).sweep).toBeLessThan(1);
    expect(piece(160).sweep).toBe(1);
    // The rest of the ring does not change hands.
    const others = (frame: number) => computeRingState(visual, frame).ownedArcs.filter((arc) => arc.key !== 'piece-d').map((arc) => arc.owner);
    expect(others(160)).toEqual(others(99));
  });

  it('ignores a node that is already on the ring', () => {
    const repeated = ring([
      {frame: 0, do: 'place', keys: allKeys},
      {frame: 100, do: 'add', node: 'a'},
    ]);
    const state = computeRingState(repeated, 130);
    expect(state.tally).toBeNull();
    expect(state.walks).toEqual([]);
    expect(nodeOf(state, 'a').badge).toBeNull();
  });
});

describe('remove', () => {
  const visual = ring([
    {frame: 0, do: 'place', keys: allKeys},
    {frame: 100, do: 'remove', node: 'c'},
  ]);

  it('marks the node with a red cross, then fades it out', () => {
    const struck = computeRingState(visual, 112);
    expect(nodeOf(struck, 'c')).toMatchObject({member: false, appear: 1});
    expect(nodeOf(struck, 'c').failed).toBeGreaterThan(0.9);
    expect(nodeOf(computeRingState(visual, 104), 'c').shake).not.toBe(0);
    expect(nodeOf(computeRingState(visual, 160), 'c').appear).toBe(0);
  });

  it('sends only that node’s keys on to the next node clockwise', () => {
    const before = computeRingState(visual, 99);
    const after = computeRingState(visual, 220);
    for (const id of ['k4', 'k5']) {
      expect(keyOf(before, id)).toMatchObject({owner: 'c', color: COLOR_HEX.amber});
      expect(keyOf(after, id)).toMatchObject({owner: 'a', color: COLOR_HEX.cyan});
    }
    for (const id of ['k1', 'k2', 'k3', 'k6']) {
      expect(keyOf(after, id).owner).toBe(keyOf(before, id).owner);
      expect(keyOf(after, id).color).toBe(keyOf(before, id).color);
    }
    const walking = computeRingState(visual, 100 + REMOVE_DELAY + 6);
    expect(walking.walks.map((w) => w.keyId).sort()).toEqual(['k4', 'k5']);
    expect(walking.walks.every((w) => w.to === 'a' && w.color === COLOR_HEX.cyan)).toBe(true);
    expect(walking.tally).toMatchObject({moved: 2, total: 6});
  });

  it('lets a removed node join again', () => {
    const rejoin = ring([
      {frame: 0, do: 'place', keys: allKeys},
      {frame: 100, do: 'remove', node: 'c'},
      {frame: 250, do: 'add', node: 'c'},
    ]);
    const state = computeRingState(rejoin, 340);
    expect(nodeOf(state, 'c')).toMatchObject({member: true, failed: 0});
    expect(nodeOf(state, 'c').appear).toBeCloseTo(1, 1);
    expect(keyOf(state, 'k4')).toMatchObject({owner: 'c', color: COLOR_HEX.amber});
  });

  it('leaves keys without an owner, and without a tally, when the last node goes', () => {
    const empty = ring(
      [
        {frame: 0, do: 'place', keys: ['k1', 'k4']},
        {frame: 50, do: 'remove', node: 'a'},
        {frame: 120, do: 'remove', node: 'b'},
      ],
      {nodes: nodes.slice(0, 2)},
    );
    const half = computeRingState(empty, 110);
    expect(keyOf(half, 'k1')).toMatchObject({owner: 'b', color: COLOR_HEX.violet});
    const state = computeRingState(empty, 200);
    for (const id of ['k1', 'k4']) {
      expect(keyOf(state, id)).toMatchObject({owner: null, color: unownedColor()});
      expect(keyOf(state, id).appear).toBeCloseTo(1, 1);
    }
    expect(state.tally).toBeNull();
    expect(state.walks).toEqual([]);
    expect(state.ownedArcs.every((arc) => arc.owner === null && arc.color === null)).toBe(true);
  });
});

describe('highlight, arc, note and clear', () => {
  it('keeps a highlight on nodes and keys until clear', () => {
    const visual = ring([
      {frame: 0, do: 'place', keys: allKeys},
      {frame: 50, do: 'highlight', ids: ['k2', 'b'], color: 'pink'},
      {frame: 150, do: 'clear'},
    ]);
    expect(keyOf(computeRingState(visual, 49), 'k2').glow).toBe(0);
    const lit = computeRingState(visual, 120);
    expect(keyOf(lit, 'k2')).toMatchObject({glow: 1, glowColor: COLOR_HEX.pink});
    expect(nodeOf(lit, 'b')).toMatchObject({glow: 1, glowColor: COLOR_HEX.pink});
    expect(keyOf(lit, 'k1').glow).toBe(0);
    expect(nodeOf(lit, 'a').glow).toBe(0);
    const cleared = computeRingState(visual, 170);
    expect(keyOf(cleared, 'k2').glow).toBe(0);
    expect(nodeOf(cleared, 'b').glow).toBe(0);
  });

  it('draws the label of a highlighted key at its own size, and lets it swell only for the moment of a flash', () => {
    const visual = ring([
      {frame: 0, do: 'place', keys: allKeys},
      {frame: 50, do: 'highlight', ids: ['k2']},
    ]);
    // A highlight can outlast its scene: a label that is larger in one of two scenes that share a ring shows twice while they dissolve.
    const lit = keyOf(computeRingState(visual, 120), 'k2');
    expect(lit.glow).toBe(1);
    expect(keySwell(lit)).toBe(1);
    expect(keySwell({flash: 1, glow: 0})).toBeCloseTo(1.1);
    expect(keySwell({flash: 0.5, glow: 1})).toBe(keySwell({flash: 0.5, glow: 0}));
  });

  it('glows in the item’s own colour when none is given', () => {
    const visual = ring([{frame: 10, do: 'highlight', ids: ['a']}]);
    expect(nodeOf(computeRingState(visual, 40), 'a')).toMatchObject({glow: 1, glowColor: COLOR_HEX.cyan});
  });

  it('draws an arc clockwise and holds it until clear', () => {
    const visual = ring([
      {frame: 20, do: 'arc', from: 300, to: 40, color: 'green'},
      {frame: 120, do: 'clear'},
    ]);
    expect(computeRingState(visual, 19).litArcs).toEqual([]);
    const growing = computeRingState(visual, 27).litArcs[0]!;
    expect(growing).toMatchObject({from: 300, span: 100, color: COLOR_HEX.green, opacity: 1});
    expect(growing.draw).toBeGreaterThan(0);
    expect(growing.draw).toBeLessThan(1);
    expect(computeRingState(visual, 100).litArcs[0]).toMatchObject({draw: 1, opacity: 1});
    expect(computeRingState(visual, 140).litArcs).toEqual([]);
  });

  it('reads an arc that ends where it starts as the whole ring', () => {
    const visual = ring([{frame: 0, do: 'arc', from: 90, to: 90}]);
    expect(computeRingState(visual, 30).litArcs[0]).toMatchObject({from: 90, span: 360, color: COLOR_HEX.amber});
  });

  it('shows one note at a time and lets it expire', () => {
    const visual = ring([
      {frame: 10, do: 'note', text: 'first'},
      {frame: 40, do: 'note', text: 'second', color: 'red'},
    ]);
    expect(computeRingState(visual, 30).notes.map((note) => note.text)).toEqual(['first']);
    const both = computeRingState(visual, 60).notes;
    expect(both.map((note) => note.text)).toEqual(['second']);
    expect(both[0]!.color).toBe(COLOR_HEX.red);
    expect(computeRingState(visual, 200).notes).toEqual([]);
  });
});

describe('steps on the same frame apply in order', () => {
  it('clear then note keeps the note; note then clear removes it', () => {
    const kept = ring([
      {frame: 50, do: 'clear'},
      {frame: 50, do: 'note', text: 'stays'},
    ]);
    const dropped = ring([
      {frame: 50, do: 'note', text: 'goes'},
      {frame: 50, do: 'clear'},
    ]);
    expect(computeRingState(kept, 70).notes.map((note) => note.text)).toEqual(['stays']);
    for (const frame of [50, 52, 55, 70]) expect(computeRingState(dropped, frame).notes).toEqual([]);
  });

  it('clear then highlight keeps the highlight; highlight then clear never shows it', () => {
    const kept = ring([
      {frame: 50, do: 'clear'},
      {frame: 50, do: 'highlight', ids: ['a']},
    ]);
    const dropped = ring([
      {frame: 50, do: 'highlight', ids: ['a']},
      {frame: 50, do: 'clear'},
    ]);
    expect(nodeOf(computeRingState(kept, 80), 'a').glow).toBe(1);
    for (const frame of [50, 54, 58, 80]) expect(nodeOf(computeRingState(dropped, frame), 'a').glow).toBe(0);
  });

  it('arc then clear never shows the arc, and a clear right after an add hides the count', () => {
    const visual = ring([
      {frame: 0, do: 'place', keys: allKeys},
      {frame: 50, do: 'arc', from: 0, to: 90},
      {frame: 50, do: 'add', node: 'd'},
      {frame: 50, do: 'clear'},
    ]);
    for (const frame of [50, 53, 60, 70, 90]) {
      const state = computeRingState(visual, frame);
      expect(state.litArcs).toEqual([]);
      expect(state.tally).toBeNull();
    }
    // The move itself is not undone by the clear.
    expect(keyOf(computeRingState(visual, 120), 'k2').owner).toBe('d');
  });

  it('add then place sends the key straight to the new node', () => {
    const visual = ring([
      {frame: 50, do: 'add', node: 'd'},
      {frame: 50, do: 'place', keys: ['k2']},
    ]);
    for (let frame = 50; frame < 130; frame++) {
      expect(computeRingState(visual, frame).walks.every((w) => w.to === 'd')).toBe(true);
    }
    expect(keyOf(computeRingState(visual, 130), 'k2')).toMatchObject({owner: 'd', color: COLOR_HEX.green});
  });

  it('place then add redirects the dot that has not set off yet, instead of walking twice', () => {
    const visual = ring([
      {frame: 50, do: 'place', keys: ['k2']},
      {frame: 50, do: 'add', node: 'd'},
    ]);
    const walkers = new Set<string>();
    for (let frame = 50; frame < 130; frame++) {
      for (const w of computeRingState(visual, frame).walks) walkers.add(`${w.key}>${w.to}`);
    }
    expect([...walkers]).toHaveLength(1);
    expect([...walkers][0]).toMatch(/>d$/);
    const state = computeRingState(visual, 130);
    expect(keyOf(state, 'k2')).toMatchObject({owner: 'd', color: COLOR_HEX.green});
    // The viewer only ever saw it arrive at d, so nothing is reported as moved.
    for (let frame = 50; frame < 200; frame++) expect(computeRingState(visual, frame).tally).toBeNull();
  });

  it('a later change of owner wins even if an earlier, longer walk lands after it', () => {
    // k6 sets off on the long way round to c, then a appears right in front of it.
    const visual = ring(
      [
        {frame: 10, do: 'place', keys: ['k6']},
        {frame: 22, do: 'add', node: 'a'},
      ],
      {nodes: [{...nodes[0]!, hidden: true}, nodes[2]!, nodes[1]!]},
    );
    const slow = 10 + WALK_DELAY + walkFrames(clockwise(320, 280));
    const fast = 22 + ADD_DELAY + walkFrames(clockwise(320, 40));
    expect(fast).toBeLessThan(slow);
    expect(keyOf(computeRingState(visual, slow + 30), 'k6')).toMatchObject({owner: 'a', color: COLOR_HEX.cyan});
  });
});

describe('keys that are still arriving when the ring changes', () => {
  // Four keys open the scene on the ring; k2 and k3 land just as d joins and takes k2.
  const visual = ring([
    {frame: 0, do: 'place', keys: ['k1', 'k4', 'k5', 'k6']},
    {frame: 60, do: 'place', keys: ['k2', 'k3']},
    {frame: 62, do: 'add', node: 'd'},
  ]);

  it('sends each one straight to the right node, once', () => {
    const walkers = new Set<string>();
    for (let frame = 60; frame < 160; frame++) {
      for (const w of computeRingState(visual, frame).walks) walkers.add(`${w.keyId}>${w.to}`);
    }
    expect([...walkers].sort()).toEqual(['k2>d', 'k3>b']);
    expect(keyOf(computeRingState(visual, 160), 'k2')).toMatchObject({owner: 'd', color: COLOR_HEX.green});
  });

  it('counts only keys that had settled, and never pushes an arriving key into the background', () => {
    expect(computeRingState(visual, 62 + ADD_DELAY + 20).tally).toMatchObject({moved: 0, total: 4});
    for (let frame = 60; frame < 160; frame++) {
      const state = computeRingState(visual, frame);
      expect(keyOf(state, 'k2').dim).toBe(0);
      expect(keyOf(state, 'k3').dim).toBe(0);
    }
  });

  it('shows no count at all when every key was still arriving', () => {
    const all = ring([
      {frame: 31, do: 'place', keys: allKeys},
      {frame: 31, do: 'add', node: 'd'},
    ]);
    for (let frame = 0; frame < 300; frame += 3) {
      const state = computeRingState(all, frame);
      expect(state.tally).toBeNull();
      expect(state.keys.every((key) => key.dim === 0)).toBe(true);
    }
  });

  it('gives a key that landed on an empty ring its first walk when a node joins in time', () => {
    const empty = ring(
      [
        {frame: 20, do: 'remove', node: 'a'},
        {frame: 20, do: 'remove', node: 'b'},
        {frame: 50, do: 'place', keys: ['k1']},
        {frame: 53, do: 'add', node: 'b'},
      ],
      {nodes: [nodes[0]!, nodes[1]!]},
    );
    const setOff = computeRingState(empty, 50 + WALK_DELAY + 2);
    expect(setOff.walks).toHaveLength(1);
    expect(setOff.walks[0]).toMatchObject({keyId: 'k1', to: 'b'});
    expect(keyOf(computeRingState(empty, 200), 'k1').color).toBe(COLOR_HEX.violet);
    for (let frame = 0; frame < 200; frame += 2) expect(computeRingState(empty, frame).tally).toBeNull();
  });
});

describe('a ring that changes while a dot is walking', () => {
  // k4 (200) belongs to c (280). c leaves, so it sets off for a (40); then a leaves too while the dot is on its way.
  const leave = 100;
  const again = leave + REMOVE_DELAY + 12;
  const visual = ring([
    {frame: 0, do: 'place', keys: ['k4']},
    {frame: leave, do: 'remove', node: 'c'},
    {frame: again, do: 'remove', node: 'a'},
  ]);
  const firstArrival = leave + REMOVE_DELAY + walkFrames(clockwise(200, 40));
  const secondArrival = again + REMOVE_DELAY + walkFrames(clockwise(200, 160));

  it('fades the dot out where it is instead of letting it arrive', () => {
    const before = computeRingState(visual, again - 1).walks;
    expect(before).toHaveLength(1);
    expect(before[0]).toMatchObject({to: 'a', head: 1});
    const fading = computeRingState(visual, again + 3).walks.find((w) => w.to === 'a')!;
    expect(fading.head).toBeGreaterThan(0);
    expect(fading.head).toBeLessThan(1);
    expect(computeRingState(visual, again + 12).walks.some((w) => w.to === 'a')).toBe(false);
  });

  it('never gives the key the colour of the node that left, and never pulses that node', () => {
    for (let frame = leave; frame <= secondArrival + 40; frame++) {
      const state = computeRingState(visual, frame);
      const color = keyOf(state, 'k4').color;
      expect(color).not.toBe(COLOR_HEX.cyan);
      if (frame < secondArrival) expect(color).toBe(COLOR_HEX.amber);
      if (frame >= again) expect(nodeOf(state, 'a').pulse).toBe(0);
    }
    expect(firstArrival).toBeGreaterThan(again);
    expect(keyOf(computeRingState(visual, secondArrival + 20), 'k4')).toMatchObject({owner: 'b', color: COLOR_HEX.violet});
  });

  it('shows at most one live dot per key', () => {
    for (let frame = 0; frame <= secondArrival + 40; frame++) {
      const live = computeRingState(visual, frame).walks.filter((w) => w.head >= 1);
      expect(live.length).toBeLessThanOrEqual(1);
    }
  });
});

describe('details of a join or a leave', () => {
  it('sweeps the new colour across a run of pieces as one stroke, not piece by piece', () => {
    // b owns two pieces, cut at hidden d: 40..100 and 100..160. When b leaves both go to c.
    const visual = ring([{frame: 50, do: 'remove', node: 'b'}]);
    const at = (frame: number) => {
      const arcs = computeRingState(visual, frame).ownedArcs;
      return {first: arcs.find((arc) => arc.key === 'piece-d')!, second: arcs.find((arc) => arc.key === 'piece-b')!};
    };
    const start = 50 + REMOVE_DELAY;
    expect(at(start)).toMatchObject({first: {owner: 'c', prevColor: COLOR_HEX.violet, sweep: 0}, second: {owner: 'c', sweep: 0}});
    const early = at(start + 6);
    expect(early.first.sweep).toBeGreaterThan(0);
    expect(early.first.sweep).toBeLessThan(1);
    expect(early.second.sweep).toBe(0);
    const late = at(start + 12);
    expect(late.first.sweep).toBe(1);
    expect(late.second.sweep).toBeGreaterThan(0);
    expect(late.second.sweep).toBeLessThan(1);
    expect(at(start + 30)).toMatchObject({first: {sweep: 1}, second: {sweep: 1}});
  });

  it('sweeps the whole ring towards the node that takes all of it', () => {
    const visual = ring(
      [
        {frame: 10, do: 'remove', node: 'a'},
        {frame: 10, do: 'remove', node: 'b'},
        {frame: 60, do: 'add', node: 'b'},
      ],
      {nodes: [nodes[0]!, nodes[1]!]},
    );
    // Pieces: 40..160 ends at b, 160..40 ends at a. The sweep starts just after b and ends on it.
    const mid = computeRingState(visual, 60 + ADD_DELAY + 9).ownedArcs;
    expect(mid.find((arc) => arc.key === 'piece-a')!.sweep).toBeGreaterThan(mid.find((arc) => arc.key === 'piece-b')!.sweep);
    const done = computeRingState(visual, 200).ownedArcs;
    expect(done.every((arc) => arc.owner === 'b' && arc.sweep === 1)).toBe(true);
  });

  it('does not call it a move when keys find their first node or lose their last', () => {
    const visual = ring(
      [
        {frame: 0, do: 'place', keys: allKeys},
        {frame: 20, do: 'remove', node: 'a'},
        {frame: 60, do: 'remove', node: 'b'},
        {frame: 120, do: 'add', node: 'a'},
      ],
      {nodes: [nodes[0]!, nodes[1]!]},
    );
    expect(computeRingState(visual, 20 + REMOVE_DELAY + 20).tally).toMatchObject({moved: 4, total: 6});
    for (let frame = 60; frame < 400; frame += 2) expect(computeRingState(visual, frame).tally).toBeNull();
    expect(computeRingState(visual, 300).keys.every((key) => key.owner === 'a' && key.color === COLOR_HEX.cyan)).toBe(true);
  });

  it('takes the count away when keys are placed or looked up next', () => {
    const visual = ring([
      {frame: 0, do: 'place', keys: allKeys},
      {frame: 100, do: 'add', node: 'd'},
      {frame: 150, do: 'place', keys: ['k1']},
    ]);
    expect(computeRingState(visual, 149).tally).not.toBeNull();
    expect(computeRingState(visual, 150 + 12).tally).toBeNull();
  });

  it('badges a first join "new" and a return "back"', () => {
    const visual = ring([
      {frame: 10, do: 'add', node: 'd'},
      {frame: 100, do: 'remove', node: 'd'},
      {frame: 200, do: 'add', node: 'd'},
    ]);
    expect(nodeOf(computeRingState(visual, 30), 'd').badge?.text).toBe('new');
    expect(nodeOf(computeRingState(visual, 220), 'd').badge?.text).toBe('back');
    expect(nodeOf(computeRingState(visual, 400), 'd').badge).toBeNull();
  });

  it('keeps a glow steady when the same thing is highlighted again', () => {
    const visual = ring([
      {frame: 10, do: 'highlight', ids: ['a', 'b']},
      {frame: 60, do: 'highlight', ids: ['a'], color: 'pink'},
    ]);
    for (let frame = 30; frame < 90; frame++) expect(nodeOf(computeRingState(visual, frame), 'a').glow).toBe(1);
    expect(nodeOf(computeRingState(visual, 61), 'a').glowColor).toBe(COLOR_HEX.pink);
    expect(nodeOf(computeRingState(visual, 61), 'b').glowColor).toBe(COLOR_HEX.violet);
  });
});

describe('determinism and bounds', () => {
  it('returns the same state for the same frame, whatever was computed before', () => {
    const forwards = [0, 25, 133, 186, 190, 265, 337, 345, 404, 455, 470, 520, 600].map((frame) => computeRingState(largest, frame, {entranceLead: 9}));
    const backwards = [600, 520, 470, 455, 404, 345, 337, 265, 190, 186, 133, 25, 0].map((frame) => computeRingState(largest, frame, {entranceLead: 9})).reverse();
    expect(backwards).toEqual(forwards);
    expect(JSON.stringify(computeRingState(largest, 337))).toBe(JSON.stringify(computeRingState(largest, 337)));
  });

  it('does not mutate the visual', () => {
    const snapshot = JSON.stringify(largest);
    for (const frame of [0, 100, 300, 600]) computeRingState(largest, frame);
    expect(JSON.stringify(largest)).toBe(snapshot);
  });

  it('stays finite and in range on every frame of the largest ring', () => {
    for (let frame = 0; frame <= 640; frame++) {
      const state = computeRingState(largest, frame, {entranceLead: 9});
      expect(numbersIn(state).every(Number.isFinite)).toBe(true);
      expect(state.nodes).toHaveLength(8);
      expect(state.keys).toHaveLength(10);
      for (const node of state.nodes) {
        expect(node.appear).toBeGreaterThanOrEqual(0);
        expect(node.appear).toBeLessThan(1.3);
        for (const value of [node.failed, node.glow, node.pulse]) {
          expect(value).toBeGreaterThanOrEqual(0);
          expect(value).toBeLessThanOrEqual(1);
        }
      }
      for (const key of state.keys) {
        expect(key.color).toMatch(/^#[0-9A-F]{6}$/);
        for (const value of [key.seat, key.glow, key.flash, key.dim]) {
          expect(value).toBeGreaterThanOrEqual(0);
          expect(value).toBeLessThanOrEqual(1);
        }
      }
      for (const walk of state.walks) {
        expect(walk.t).toBeGreaterThanOrEqual(0);
        expect(walk.t).toBeLessThanOrEqual(1);
        expect(walk.span).toBeLessThan(360);
      }
      expect(state.notes.length).toBeLessThanOrEqual(2);
      if (state.tally) expect(state.tally.moved).toBeLessThanOrEqual(state.tally.total);
    }
  });

  it('ends the largest ring with every key owned by a node that is still there', () => {
    const state = computeRingState(largest, 640);
    const members = state.nodes.filter((node) => node.member);
    expect(members.map((node) => node.id)).toEqual(['n2', 'n3', 'n4', 'n6', 'n7', 'n8']);
    for (const key of state.keys) {
      const owner = ownerOf(key.pos, members)!;
      expect(key.owner).toBe(owner.id);
      expect(key.color).toBe(owner.color);
    }
    expect(state.walks).toEqual([]);
    expect(state.keys.every((key) => key.dim === 0 && key.glow === 0)).toBe(true);
  });

  it('never moves a key: only its owner changes', () => {
    for (const frame of [0, 150, 300, 450, 640]) {
      expect(computeRingState(largest, frame).keys.map((key) => key.pos)).toEqual(largest.keys!.map((key) => key.pos));
    }
  });
});

describe('ring layout', () => {
  const smallest: ResolvedRing = {type: 'ring', nodes: [{id: 'x', label: 'X', pos: 90}, {id: 'y', label: 'Y', pos: 270}], steps: []};
  const spread: ResolvedRing = {
    type: 'ring',
    nodes: [0, 45, 90, 135, 180, 225, 270, 315].map((pos, i) => ({id: `n${i}`, label: `Node ${i}`, pos, hidden: i % 3 === 0 && i > 0})),
    keys: [10, 30, 60, 100, 120, 150, 200, 250, 290, 340].map((pos, i) => ({id: `k${i}`, label: `key:${i}`, pos})),
    steps: [],
  };
  const cases: Array<[string, ResolvedRing]> = [
    ['basic', ring([])],
    ['largest', largest],
    ['spread', spread],
    ['smallest', smallest],
  ];
  const stages: Array<[string, Rect]> = [
    ['stage', STAGE],
    ['stage with captions', STAGE_WITH_CAPTIONS],
  ];

  for (const [stageName, stage] of stages) {
    for (const [name, visual] of cases) {
      it(`keeps ${name} inside the ${stageName}, with no label on a node or on another label`, () => {
        const layout = layoutRing(visual, stage);
        const cards = Object.values(layout.nodes);
        const pills = Object.values(layout.keys).map((key) => key.pill);
        expect(layout.radius).toBeGreaterThan(200);
        expect(cards).toHaveLength(visual.nodes.length);
        expect(pills).toHaveLength(visual.keys?.length ?? 0);
        for (const box of [...cards, ...pills]) expect(within(box, stage)).toBe(true);
        for (let i = 0; i < pills.length; i++) {
          for (const card of cards) expect(intersect(pills[i]!, card)).toBe(false);
          for (let j = i + 1; j < pills.length; j++) expect(intersect(pills[i]!, pills[j]!)).toBe(false);
        }
        // Room for the "new" badge that overhangs the top of a card.
        for (const card of cards) expect(edges(card).top - stage.y).toBeGreaterThanOrEqual(22);
      });
    }
  }

  it('puts nodes on the ring line at their position, clockwise from the top', () => {
    const layout = layoutRing(ring([]), STAGE);
    const {centre, radius} = layout;
    expect(centre.x).toBe(STAGE.x + STAGE.width / 2);
    for (const node of nodes) {
      const box = layout.nodes[node.id]!;
      expect(Math.hypot(box.cx - centre.x, box.cy - centre.y)).toBeCloseTo(radius, 5);
    }
    const top = layoutRing({nodes: [{id: 't', label: 'T', pos: 0}, {id: 'r', label: 'R', pos: 90}]}, STAGE);
    expect(top.nodes.t!.cy).toBeCloseTo(top.centre.y - top.radius, 5);
    expect(top.nodes.r!.cx).toBeCloseTo(top.centre.x + top.radius, 5);
  });

  it('keeps key markers on the ring and clear of every node card', () => {
    for (const visual of [largest, spread, ring([])]) {
      const layout = layoutRing(visual, STAGE);
      for (const key of visual.keys ?? []) {
        const place = layout.keys[key.id]!;
        expect(Math.hypot(place.dot.x - layout.centre.x, place.dot.y - layout.centre.y)).toBeCloseTo(layout.radius, 5);
        for (const card of Object.values(layout.nodes)) {
          const e = edges(card);
          const inside = place.dot.x > e.left && place.dot.x < e.right && place.dot.y > e.top && place.dot.y < e.bottom;
          expect(inside).toBe(false);
        }
        // A marker is only ever nudged a little, and never past the node it sits beside.
        expect(Math.abs(place.angle - key.pos)).toBeLessThan(12);
      }
    }
  });

  it('draws a key at its true position when no card is in the way', () => {
    const layout = layoutRing(ring([]), STAGE);
    for (const key of keys) expect(layout.keys[key.id]!.angle).toBe(key.pos);
  });

  it('never sets key labels below the smallest readable size', () => {
    expect(layoutRing(largest, STAGE).keyFontSize).toBeGreaterThanOrEqual(TYPE.small);
    expect(layoutRing(ring([]), STAGE).keyFontSize).toBeGreaterThanOrEqual(TYPE.small);
  });

  it('is deterministic', () => {
    const snapshot = (): string => {
      const layout = layoutRing(largest, STAGE);
      const angles = Array.from({length: 72}, (_, i) => layout.angleOf(i * 5));
      return JSON.stringify([layout, angles, layout.arcOf(300, 120), layout.walkOf('k1', 'n2', 33)]);
    };
    expect(snapshot()).toBe(snapshot());
  });

  it('describes arcs as SVG paths, including a full circle', () => {
    const centre = {x: 100, y: 100};
    expect(arcPath(centre, 50, 0, 0)).toBe('');
    expect(arcPath(centre, 50, 0, 90)).toBe('M 100.00 50.00 A 50.00 50.00 0 0 1 150.00 100.00');
    expect(arcPath(centre, 50, 0, 270)).toContain(' 0 1 1 ');
    expect(arcPath(centre, 50, 0, 360).match(/A /g)).toHaveLength(2);
  });
});

describe('ring layout when positions crowd', () => {
  const cardsOf = (visual: Pick<ResolvedRing, 'nodes' | 'keys'>, stage: Rect = STAGE) => Object.values(layoutRing(visual, stage).nodes);
  const node = (id: string, pos: number, hidden = false) => ({id, label: 'shard-00', pos, hidden});
  const between = (from: number, angle: number, to: number): boolean => clockwise(from, angle) <= clockwise(from, to) + 1e-6;

  it('eases apart two nodes that hash close together, wherever on the ring they are', () => {
    for (const stage of [STAGE, STAGE_WITH_CAPTIONS]) {
      for (let pos = 0; pos < 360; pos += 15) {
        for (const gap of [0.5, 5, 12, 20]) {
          const [first, second] = cardsOf({nodes: [node('a', pos), node('b', (pos + gap) % 360)]}, stage);
          expect(intersect(first!, second!)).toBe(false);
          expect(within(first!, stage) && within(second!, stage)).toBe(true);
        }
      }
    }
  });

  it('leaves well-spaced nodes exactly where they hash', () => {
    const layout = layoutRing(ring([]), STAGE);
    for (let degrees = 0; degrees < 360; degrees += 7) expect(layout.angleOf(degrees)).toBeCloseTo(degrees, 9);
    expect(layout.arcOf(300, 120)).toEqual({from: 300, span: 120});
  });

  it('fits eight bunched nodes on the ring without an overlap, in their true order', () => {
    const bunched = {nodes: [350, 355, 0, 8, 20, 31, 40, 60].map((pos, i) => node(`n${i}`, pos, i === 2))};
    for (const stage of [STAGE, STAGE_WITH_CAPTIONS]) {
      const layout = layoutRing(bunched, stage);
      const cards = Object.values(layout.nodes);
      for (let i = 0; i < cards.length; i++) {
        expect(within(cards[i]!, stage)).toBe(true);
        for (let j = i + 1; j < cards.length; j++) expect(intersect(cards[i]!, cards[j]!)).toBe(false);
      }
      // Going once round from the first node meets the others in the order of their positions.
      const turns = bunched.nodes.map((n) => clockwise(layout.angleOf(350), layout.angleOf(n.pos)));
      expect(turns).toEqual([...turns].sort((x, y) => x - y));
    }
  });

  it('copes with nodes on the very same position', () => {
    const layout = layoutRing({nodes: [node('a', 90), node('b', 90), node('c', 90)], keys: [{id: 'k', label: 'k', pos: 90}, {id: 'j', label: 'j', pos: 200}]}, STAGE);
    const cards = Object.values(layout.nodes);
    for (let i = 0; i < cards.length; i++) for (let j = i + 1; j < cards.length; j++) expect(intersect(cards[i]!, cards[j]!)).toBe(false);
    expect(numbersIn([layout.keys, layout.entries, layout.arcOf(0, 180), layout.walkOf('j', 'a', 250)]).every(Number.isFinite)).toBe(true);
    // The first of them is the owner, so it is the first one a dot walking clockwise reaches.
    expect(layout.nodes.a!.cy).toBeLessThan(layout.nodes.b!.cy);
    expect(layout.nodes.b!.cy).toBeLessThan(layout.nodes.c!.cy);
  });

  it('never changes the order of anything round the ring', () => {
    const bunched = {nodes: [350, 355, 0, 8, 20, 31, 40, 60].map((pos, i) => node(`n${i}`, pos))};
    const layout = layoutRing(bunched, STAGE);
    let previous = 0;
    for (let degrees = 0.5; degrees < 360; degrees += 0.5) {
      const span = layout.arcOf(350, degrees).span;
      expect(span).toBeGreaterThanOrEqual(previous);
      previous = span;
    }
    expect(layout.arcOf(350, 360).span).toBe(360);
    expect(layout.arcOf(350, 0).span).toBe(0);
  });

  it('keeps every key between the two nodes it is really between', () => {
    const visual = {
      nodes: [node('a', 80), node('b', 100), node('c', 200, true), node('d', 300)],
      keys: [10, 60, 79, 80, 81, 88, 99, 150, 250, 299].map((pos, i) => ({id: `k${i}`, label: `key:${i}`, pos})),
    };
    for (const stage of [STAGE, STAGE_WITH_CAPTIONS]) {
      const layout = layoutRing(visual, stage);
      const sorted = [...visual.nodes].sort((x, y) => x.pos - y.pos);
      for (const key of visual.keys) {
        const next = sorted.find((n) => n.pos >= key.pos) ?? sorted[0]!;
        const before = sorted[(sorted.indexOf(next) - 1 + sorted.length) % sorted.length]!;
        const marker = layout.keys[key.id]!.angle;
        expect(between(layout.angleOf(before.pos), marker, layout.angleOf(next.pos))).toBe(true);
        // Clear of both cards, so it is plain which side of each node the key is on.
        for (const card of Object.values(layout.nodes)) {
          const e = edges(card);
          const dot = layout.keys[key.id]!.dot;
          expect(dot.x > e.left && dot.x < e.right && dot.y > e.top && dot.y < e.bottom).toBe(false);
        }
      }
    }
  });

  it('spaces out the markers of keys that hash almost together', () => {
    const visual = {nodes: [node('a', 0), node('b', 180)], keys: [90, 90.5, 91, 91.2].map((pos, i) => ({id: `k${i}`, label: 'k', pos}))};
    const layout = layoutRing(visual, STAGE);
    const dots = visual.keys.map((key) => layout.keys[key.id]!.dot);
    for (let i = 1; i < dots.length; i++) {
      expect(Math.hypot(dots[i]!.x - dots[i - 1]!.x, dots[i]!.y - dots[i - 1]!.y)).toBeGreaterThan(22);
      expect(layout.keys[`k${i}`]!.angle).toBeGreaterThan(layout.keys[`k${i - 1}`]!.angle);
    }
  });

  it('walks a dot only as far as the edge of its node, even across the top of the ring', () => {
    // A key at 359 belongs to the node at 0. Its marker sits beside the card, so the walk is a short hop, not a lap.
    const visual = {nodes: [node('a', 0), node('b', 180)], keys: [{id: 'near', label: 'k', pos: 359}, {id: 'far', label: 'k', pos: 181}, {id: 'mid', label: 'k', pos: 270}]};
    const layout = layoutRing(visual, STAGE);
    const near = layout.walkOf('near', 'a', 1);
    expect(near.span).toBeGreaterThan(0);
    expect(near.span).toBeLessThan(15);
    const mid = layout.walkOf('mid', 'a', 90);
    expect(mid.from).toBe(270);
    expect(mid.span).toBeGreaterThan(60);
    expect(mid.span).toBeLessThan(90);
    // Just past b, a key walks nearly half the ring to reach a.
    const far = layout.walkOf('far', 'a', 179);
    expect(far.span).toBeGreaterThan(130);
    expect(far.span).toBeLessThan(180);
    expect(layout.walkOf('missing', 'a', 10).span).toBe(0);
    expect(layout.walkOf('near', 'missing', 10).span).toBe(0);
  });

  it('maps arcs across the top of the ring and round all of it', () => {
    const layout = layoutRing(ring([]), STAGE);
    expect(layout.arcOf(300, 100)).toEqual({from: 300, span: 100});
    expect(layout.arcOf(10, 360)).toEqual({from: 10, span: 360});
    expect(layout.arcOf(10, 0).span).toBe(0);
  });

  it('sizes a callout by how wide its letters really are', () => {
    const width = STAGE.width - 24;
    expect(calloutFontSize('Round robin', width)).toBe(TYPE.callout);
    expect(calloutFontSize('Its keys walk on to the next node', width)).toBe(TYPE.callout);
    const capitals = calloutFontSize('WARM CACHE MISSES OVERWHELM DATABASE', width);
    expect(capitals).toBeLessThan(TYPE.callout);
    expect(capitals).toBeGreaterThanOrEqual(34);
    expect(calloutFontSize('W'.repeat(36), width)).toBe(34);
  });
});

describe('ring fixtures', () => {
  const dir = path.resolve(__dirname, '../fixtures');
  const files = fs.readdirSync(dir).filter((file) => /^ring-.*\.json$/.test(file));

  it('has at least two', () => {
    expect(files.length).toBeGreaterThanOrEqual(2);
  });

  for (const file of files) {
    it(`${file} is a valid storyboard that renders on every step frame`, () => {
      const result = validateStoryboard(JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8')));
      expect(result.issues.filter((issue) => issue.level === 'error')).toEqual([]);
      if (!result.ok) return;
      const props = resolveStoryboard(result.storyboard, estimateTiming(result.storyboard, 'en'), {brand: DEFAULT_BRAND});
      const rings = props.scenes.filter((scene) => scene.visual.type === 'ring');
      expect(rings.length).toBeGreaterThan(0);
      for (const scene of rings) {
        const visual = scene.visual as ResolvedRing;
        const layout = layoutRing(visual, STAGE);
        expect(Object.keys(layout.nodes)).toHaveLength(visual.nodes.length);
        for (let frame = 0; frame < scene.durationInFrames; frame += 7) {
          expect(numbersIn(computeRingState(visual, frame)).every(Number.isFinite)).toBe(true);
        }
        // By the end of the scene every placed key has settled on a current member, or on nobody.
        const last = computeRingState(visual, scene.durationInFrames + 200);
        const members = last.nodes.filter((node) => node.member);
        for (const key of last.keys.filter((k) => k.appear > 0)) {
          expect(key.owner).toBe(ownerOf(key.pos, members)?.id ?? null);
        }
      }
    });
  }
});
