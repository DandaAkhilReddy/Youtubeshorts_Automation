/**
 * The storybook design (src/video/cast/storybook) draws what the engine hands it, with its own bones and face: a
 * hand reaches the point it is sent to, a planted foot stands on its sole, the eyes stay open in any blend of faces, a
 * hand raised beside his head never covers his face, and the plush's long cloth arms keep off its own face and never
 * sink into the floor. Checked on the states of a whole video, without a browser.
 */
import fs from 'node:fs';
import {beforeAll, describe, expect, it} from 'vitest';
import {DEFAULT_BRAND} from '../../src/core/brand';
import {resolveStoryboard} from '../../src/core/resolve';
import {storyboardV2Schema} from '../../src/core/storyboard';
import {estimateTiming} from '../../src/core/timing';
import {CASTS} from '../../src/video/cast';
import {castAt} from '../../src/video/cast/engine';
import {DR, doctorLayers, doctorSkeleton, handPoint} from '../../src/video/cast/storybook/doctor';
import {mat} from '../../src/video/cast/storybook/kit';
import {PL, plushSkeleton} from '../../src/video/cast/storybook/plush';
import {RIG, doctorPose, faceOf, plushPose} from '../../src/video/cast/storybook/pose';
import type {CastState, Expression, Side} from '../../src/video/cast/types';
import {planBoard, type BoardPlan} from '../../src/video/scenes/board';
import {CAST_LANE, STAGE_WITH_CAST, applyTemplate, theme} from '../../src/video/theme';

const design = CASTS.storybook;
let plan: BoardPlan;
let states: CastState[];

beforeAll(() => {
  applyTemplate('sketch', 'short3');
  const storyboard = storyboardV2Schema.parse(JSON.parse(fs.readFileSync('content/shorts3/what-is-mcp.json', 'utf8')));
  const props = resolveStoryboard(storyboard, estimateTiming(storyboard, 'en', 0.9), {brand: {...DEFAULT_BRAND, template: 'sketch', cast: {design: 'storybook'}}, episode: 1});
  plan = planBoard(props, {stage: STAGE_WITH_CAST, lane: CAST_LANE, tempo: theme.tempo});
  states = Array.from({length: Math.ceil(plan.frames / 3)}, (_, i) => castAt(plan, design.rig, i * 3));
});

describe('the storybook design', () => {
  it('keeps the eyes open and warm in any blend of faces: the upper lid never drops, the lower lid never closes', () => {
    const base = castAt(plan, design.rig, 1000);
    const names: Expression[] = ['happy', 'joy', 'proud', 'surprised', 'curious', 'worried', 'content', 'cool'];
    for (const a of names) {
      for (const b of names) {
        const expression = {[a]: 1, [b]: 1};
        const face = faceOf({...base, doctor: {...base.doctor, face: {...base.doctor.face, expression, accent: {brow: 1, bob: 0, knit: 1}}}});
        expect(face.top, `${a} with ${b}`).toBeGreaterThanOrEqual(0.95);
        expect(face.bottom, `${a} with ${b}`).toBeLessThanOrEqual(0.62);
        expect(face.brow, `${a} with ${b}`).toBeLessThanOrEqual(1.55);
      }
    }
  });

  it('puts the hand\'s working point on the target it is sent to, once the arm has reached', () => {
    let checked = 0;
    for (const state of states) {
      const T = doctorPose(state);
      const sk = doctorSkeleton(T);
      for (const side of ['L', 'R'] as const) {
        const arm = state.doctor.arms[side];
        const u = arm.unroll;
        if (!arm.target || Math.abs(u.upper - 1) > 1e-6 || Math.abs(u.fore - 1) > 1e-6 || Math.abs(u.hand - 1) > 1e-6) continue;
        const shoulder = sk.shoulder[side];
        const grip = (side === 'L' ? T.p.armL : T.p.armR).grip;
        const point = handPoint(grip);
        // As far as this hand reaches: a pointing fingertip is further from the wrist than a gripping palm.
        const reach = (RIG.doctor.arm.upper + RIG.doctor.arm.fore + Math.hypot(point[0], point[1])) * state.doctor.scale;
        if (Math.hypot(arm.target.x - shoulder[0], arm.target.y - shoulder[1]) > 0.97 * reach) continue;
        const at = mat.apply(sk.hand[side], [point[0] * (side === 'R' ? 1 : -1), point[1]]);
        expect(Math.hypot(at[0] - arm.target.x, at[1] - arm.target.y), `frame ${state.frame}, ${side} ${arm.shape}`).toBeLessThan(1);
        checked++;
      }
    }
    expect(checked).toBeGreaterThan(200);
  });

  it('meets the hand that holds the plush\'s mitt: the mitt is in his palm', () => {
    let held = 0;
    for (const state of states) {
      if (state.plush.arms.R.mode !== 'held' || state.doctor.arms.L.shape !== 'grip' || state.doctor.arms.L.unroll.hand < 0.999) continue;
      const T = doctorPose(state);
      const palm = mat.apply(doctorSkeleton(T).hand.L, [-handPoint('grip')[0], handPoint('grip')[1]]);
      const mitt = plushSkeleton(plushPose(state, T)).mitt.R;
      expect(Math.hypot(mitt[0] - palm[0], mitt[1] - palm[1]), `frame ${state.frame}`).toBeLessThan(2);
      held++;
    }
    expect(held).toBeGreaterThan(300);
  });

  it('stands a planted foot on its sole: the ankle is right above where the engine plants it', () => {
    for (const state of states) {
      const sk = doctorSkeleton(doctorPose(state));
      for (const side of ['L', 'R'] as const) {
        const leg = state.doctor.legs[side];
        if (!leg.planted) continue;
        const ankle = sk.ankle[side];
        expect(Math.abs(ankle[0] - leg.sole.x), `frame ${state.frame}, ${side}`).toBeLessThan(0.5);
        // The heel may lift onto the toes when the hips rise, never the other way.
        expect(ankle[1], `frame ${state.frame}, ${side}`).toBeLessThanOrEqual(leg.sole.y - DR.ankle * state.doctor.scale + 0.5);
      }
    }
  });

  it('draws a hand raised above his neck under his face, and a lower hand in front of him', () => {
    let raised = 0;
    for (const state of states) {
      const T = doctorPose(state);
      const sk = doctorSkeleton(T);
      for (const arm of doctorLayers(T).arms) {
        if (arm.layer === 'behind') continue;
        const above = sk.wrist[arm.side][1] < sk.neck[1] - 6 * T.p.s;
        expect(arm.layer, `frame ${state.frame}, ${arm.side}`).toBe(above ? 'raised' : 'front');
        if (above) raised++;
      }
    }
    expect(raised).toBeGreaterThan(100);
  });

  it('keeps the plush\'s mitts off its own face and out of the floor', () => {
    for (const state of states) {
      const Q = plushPose(state);
      const ps = plushSkeleton(Q);
      const k = Q.q.s * PL.size;
      const face = mat.apply(ps.headFrame, [Math.max(-0.6, Math.min(0.6, Q.q.head.turn)) * 46, -PL.headC + 22]);
      for (const side of ['L', 'R'] as Side[]) {
        const arm = state.plush.arms[side];
        const mitt = ps.mitt[side];
        if (arm.mode === 'posed') expect(Math.hypot(mitt[0] - face[0], mitt[1] - face[1]), `frame ${state.frame}, ${side}`).toBeGreaterThan(160 * k);
        expect(mitt[1], `frame ${state.frame}, ${side}`).toBeLessThanOrEqual(state.floor - 18);
      }
    }
  });
});
