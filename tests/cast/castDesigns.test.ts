/**
 * Every cast design (src/video/cast/index.ts) draws any state the engine can hand it: every expression, every mouth,
 * every hand shape, both drawing orders, frames of a whole video. Its markup has only finite numbers, no text (the
 * cast draws no words), no ids or references (a contact sheet draws many frames in one page), no filter or blur,
 * and none of the words the reference brief keeps out of every pixel, file and identifier. Its reach stays in the
 * lane.
 */
import fs from 'node:fs';
import path from 'node:path';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {beforeAll, describe, expect, it, vi} from 'vitest';
import {CAST_DESIGN_IDS, DEFAULT_BRAND} from '../../src/core/brand';
import {resolveStoryboard} from '../../src/core/resolve';
import {storyboardV2Schema} from '../../src/core/storyboard';
import {estimateTiming} from '../../src/core/timing';
import {CASTS} from '../../src/video/cast';
import {PALETTE} from '../../src/video/cast/placeholder/Cast';
import {pointHand, poseDoctor} from '../../src/video/cast/placeholder/rig';
import {castAt} from '../../src/video/cast/engine';
import type {CastState, Expression, HandShape, MouthShape} from '../../src/video/cast/types';
import {planBoard, type BoardPlan} from '../../src/video/scenes/board';
import {CAST_LANE, STAGE_WITH_CAST, applyTemplate, theme} from '../../src/video/theme';

// A design drawn from pictures uses Remotion's <Img>, which needs a composition to wait in: here it is a plain <img>.
vi.mock('remotion', async (importOriginal) => {
  const remotion = await importOriginal<typeof import('remotion')>();
  const {createElement} = await import('react');
  return {...remotion, Img: (props: Record<string, unknown>) => createElement('img', props), staticFile: (name: string) => `/${name}`};
});

/** The reference brief's list of words that never appear (its section 4.2), encoded so that they appear nowhere here either. */
const BANNED: string[] = JSON.parse(
  Buffer.from(
    'WyJQdW5jaCIsICJQdW5jaC1rdW4iLCAi44OR44Oz44OBIiwgIuODkeODs+ODgeOBj+OCkyIsICJJY2hpa2F3YSIsICLluILlt50iLCAiSWNoaWthd2EgQ2l0eSBab28iLCAi5biC5bed5biC5YuV5qSN54mp5ZySIiwgIklLRUEiLCAi44Kk44Kx44KiIiwgIkRKVU5HRUxTS09HIiwgIk9yYW4tbWFtYSIsICLjgqrjg6njg7Pjg57jg54iLCAiI0hhbmdJblRoZXJlUHVuY2giLCAiI+OBjOOCk+OBsOOCjOODkeODs+ODgSIsICLjgYzjgpPjgbDjgowg44OR44Oz44OBIiwgIk1vbmtleSBQdW5jaCIsICJMdXBpbiJd',
    'base64',
  ).toString('utf8'),
);

const placeholder = CASTS.placeholder;
const EXPRESSIONS: Expression[] = ['happy', 'joy', 'proud', 'surprised', 'curious', 'worried', 'content', 'cool'];
const MOUTHS: MouthShape[] = ['closed', 'half', 'open', 'oo', 'ee', 'smile'];
const HANDS: HandShape[] = ['rest', 'point', 'open', 'wave', 'thumbsUp', 'grip', 'fist', 'pinch'];

let plan: BoardPlan;
beforeAll(() => {
  applyTemplate('sketch', 'short3');
  const storyboard = storyboardV2Schema.parse(JSON.parse(fs.readFileSync('tests/fixtures/shorts3/handed-over/what-is-mcp.json', 'utf8')));
  const props = resolveStoryboard(storyboard, estimateTiming(storyboard, 'en', 0.9), {brand: {...DEFAULT_BRAND, template: 'sketch', cast: {design: CAST_DESIGN_IDS[0]}}, episode: 1});
  plan = planBoard(props, {stage: STAGE_WITH_CAST, lane: CAST_LANE, tempo: theme.tempo});
});

/** States to draw: frames of a whole video, and one frame varied through every face, mouth, hand and order. */
function statesOf(design: (typeof CASTS)[keyof typeof CASTS]): CastState[] {
  const frames = Array.from({length: Math.ceil(plan.frames / 37)}, (_, i) => Math.min(plan.frames - 1, i * 37));
  const states = frames.map((frame) => castAt(plan, design.rig, frame));
  const base = castAt(plan, design.rig, 1000);
  for (const expression of EXPRESSIONS) states.push({...base, doctor: {...base.doctor, face: {...base.doctor.face, expression: {[expression]: expression === 'joy' ? 0.6 : expression === 'content' ? 0.4 : 1}}}});
  for (const shape of MOUTHS) for (const open of [0, 0.12, 0.5, 1]) states.push({...base, doctor: {...base.doctor, face: {...base.doctor.face, mouth: {shape, open: shape === 'closed' || shape === 'smile' ? 0 : open}}}});
  for (const shape of HANDS) {
    const arm = {...base.doctor.arms.R, shape, target: {x: base.doctor.at.x + 60, y: base.doctor.at.y - 120}, unroll: {upper: 1, fore: 1, hand: 1}};
    states.push({...base, doctor: {...base.doctor, arms: {...base.doctor.arms, R: arm}}});
  }
  for (const blink of [0.3, 0.7, 1]) states.push({...base, doctor: {...base.doctor, face: {...base.doctor.face, blink}}});
  for (const mouth of ['smile', 'o', 'glad'] as const) states.push({...base, plush: {...base.plush, face: {...base.plush.face, mouth}}});
  states.push({...base, order: 'hug'});
  return states;
}

describe.each(CAST_DESIGN_IDS)('the cast design "%s"', (id) => {
  const design = CASTS[id];

  it('is registered under its own id, and plans with measures that make sense', () => {
    expect(design.id).toBe(id);
    expect(design.rig.doctor.height).toBeGreaterThan(design.rig.doctor.hip);
    expect(design.rig.doctor.head.r).toBeGreaterThan(0);
    expect(design.rig.plush.seated).toBeGreaterThan(0);
  });

  it('draws every state with finite numbers, no text, no ids, no references, no filters, and keeps it in the lane', () => {
    for (const state of statesOf(design)) {
      const markup = renderToStaticMarkup(React.createElement('svg', {}, React.createElement(design.Cast, {state})));
      expect(markup, `frame ${state.frame}`).not.toMatch(/NaN|Infinity/);
      expect(markup).not.toMatch(/<text|<foreignObject/);
      expect(markup).not.toMatch(/\sid="/);
      expect(markup).not.toMatch(/url\(#/);
      expect(markup).not.toMatch(/filter|blur/);
      for (const word of BANNED) expect(markup.toLowerCase().includes(word.toLowerCase()), word).toBe(false);
      const reach = design.reach(state);
      expect(Number.isFinite(reach.w) && Number.isFinite(reach.h)).toBe(true);
    }
  });

  it.skipIf(design.layer === 'html')('keeps its eyes open in every face: only a blink closes them', () => {
    // A design drawn from pictures shows its blink picture for a blink alone: tests/cast/photo.test.ts.
    const base = castAt(plan, design.rig, 1000);
    const open = renderToStaticMarkup(React.createElement('svg', {}, React.createElement(design.Cast, {state: base})));
    for (const expression of EXPRESSIONS) {
      const state = {...base, doctor: {...base.doctor, face: {...base.doctor.face, blink: 0, expression: {[expression]: 0.6}}}};
      const markup = renderToStaticMarkup(React.createElement('svg', {}, React.createElement(design.Cast, {state})));
      // The eyes are drawn the same: no lid comes down without a blink. They are the circles an eye's size.
      const eyes = (text: string): string[] => (text.match(/<circle[^>]*>/g) ?? []).filter((circle) => {
        const r = Number(/\sr="([\d.]+)"/.exec(circle)?.[1] ?? 0);
        return r >= 5 && r <= 11;
      });
      expect(eyes(open).length, expression).toBeGreaterThanOrEqual(4);
      expect(eyes(markup).length, expression).toBe(eyes(open).length);
    }
  });
});

// The drawn designs: a photographed mouth opens as far as its pictures do (tests/cast/photo.test.ts).
describe.each(CAST_DESIGN_IDS.filter((id) => CASTS[id].layer !== 'html'))('the mouth of the cast design "%s"', (id) => {
  const design = CASTS[id];

  it('draws an opening that reads on a phone at the size the engine draws him: 0.3 at least 8 px, 0.5 at least 16 px, shut at 0', () => {
    const base = castAt(plan, design.rig, 1000);
    const drawn = (shape: MouthShape, open: number) => design.mouthOf({...base, doctor: {...base.doctor, face: {...base.doctor.face, mouth: {shape, open}}}});
    for (const shape of ['half', 'open', 'oo', 'ee'] as const) {
      expect(drawn(shape, 0.3).h, shape).toBeGreaterThanOrEqual(8);
      expect(drawn(shape, 0.5).h, shape).toBeGreaterThanOrEqual(16);
      expect(drawn(shape, 1).h, shape).toBeGreaterThan(drawn(shape, 0.5).h);
    }
    expect(drawn('closed', 0).h).toBe(0);
    expect(drawn('smile', 0).h).toBe(0);
  });
});

describe('the placeholder design', () => {
  it('points with the index finger alone, its tip where the arm ends, turned to what it aims at', () => {
    const base = castAt(plan, placeholder.rig, 1000);
    const aim = {x: base.doctor.at.x + 300, y: base.doctor.at.y - 700};
    const arm = {...base.doctor.arms.R, shape: 'point' as const, target: {x: base.doctor.at.x + 70, y: base.doctor.at.y - 190}, unroll: {upper: 1, fore: 1, hand: 1}, aim};
    const rest = {...base.doctor.arms.L, shape: 'rest' as const, target: null, unroll: {upper: 0, fore: 0, hand: 0}, aim: null};
    // With his eyes open: the lids of a blink are straight strokes too, and the frame may fall on one.
    const state = {...base, doctor: {...base.doctor, face: {...base.doctor.face, blink: 0}, arms: {L: rest, R: arm}}};
    const pose = poseDoctor(state);
    const hand = pointHand(pose.arms.R, pose.scale, aim);
    // The finger lies on the line from its tip to what it aims at.
    const toAim = Math.atan2(aim.x - hand.tip.x, aim.y - hand.tip.y);
    const finger = Math.atan2(hand.tip.x - hand.knuckle.x, hand.tip.y - hand.knuckle.y);
    expect(Math.abs(Math.atan2(Math.sin(toAim - finger), Math.cos(toAim - finger)))).toBeLessThan(0.01);
    // One finger: the point draws one straight stroke from the knuckle to the tip (outline and fill), and no fan of fingers.
    const markup = renderToStaticMarkup(React.createElement('svg', {}, React.createElement(placeholder.Cast, {state})));
    const strokes = markup.match(/<path d="M[\d.,-]+ L[\d.,-]+"[^>]*>/g) ?? [];
    expect(strokes.length).toBe(2);
  });

  it('keeps the plush softer than the board: none of its colours as saturated as the diagram\'s highlights', () => {
    const saturation = (hex: string): number => {
      const [r, g, b] = [1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16) / 255) as [number, number, number];
      const max = Math.max(r, g, b);
      return max === 0 ? 0 : (max - Math.min(r, g, b)) / max;
    };
    for (const key of ['plush', 'plushTip', 'plushDark', 'plushLine', 'plushFace', 'plushMuzzle', 'plushMitt'] as const) expect(saturation(PALETTE[key]), key).toBeLessThanOrEqual(0.45);
  });
});

describe('the cast source', () => {
  it('names nothing the reference brief keeps out of every file and identifier', () => {
    const files = fs.readdirSync('src/video/cast', {recursive: true, encoding: 'utf8'}).filter((name) => /\.tsx?$/.test(name));
    for (const name of files) {
      const source = fs.readFileSync(path.join('src/video/cast', name), 'utf8').toLowerCase();
      for (const word of BANNED) expect(source.includes(word.toLowerCase()), `${name}: ${word}`).toBe(false);
      for (const word of BANNED) expect(name.toLowerCase().includes(word.toLowerCase()), name).toBe(false);
    }
  });
});
