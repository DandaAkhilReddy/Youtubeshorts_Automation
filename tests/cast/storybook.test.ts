/**
 * The storybook design (src/video/cast/storybook) draws what the engine hands it, with its own bones and face: a
 * hand reaches the point it is sent to, a pointing finger lies on the line to the box it names, a planted foot stands
 * on its sole, the eyes stay open and warm in any blend of faces with no flush round them, the brows never scowl, the
 * mouth opens wide enough to read on a phone, an arm raised high goes behind his head with only its hand in front and
 * never over his face, an open hand and a wave show the palm with the fingers apart, the plush rests its mitts within
 * its own width, keeps them off its face and out of the floor, waves its mitt out beside its head, and in the hug his hand rests on it in front while its
 * mitt shows at his far side. Checked on the states of a whole video, without a browser.
 */
import fs from 'node:fs';
import {beforeAll, describe, expect, it} from 'vitest';
import {DEFAULT_BRAND} from '../../src/core/brand';
import {resolveStoryboard} from '../../src/core/resolve';
import {storyboardV2Schema} from '../../src/core/storyboard';
import {estimateTiming} from '../../src/core/timing';
import {CASTS} from '../../src/video/cast';
import {actingFor, castAt} from '../../src/video/cast/engine';
import {castMarkup} from '../../src/video/cast/storybook/Cast';
import {DR, POINT_KNUCKLE, POINT_TIP, doctorLayers, doctorSkeleton, handOverFace, handParts, handPoint} from '../../src/video/cast/storybook/doctor';
import {CHEEK, HEAD, browLine} from '../../src/video/cast/storybook/head';
import {mat} from '../../src/video/cast/storybook/kit';
import {PL, plushParts, plushSkeleton} from '../../src/video/cast/storybook/plush';
import {RIG, doctorPose, faceOf, plushPose} from '../../src/video/cast/storybook/pose';
import type {CastState, Expression, MouthShape, Side} from '../../src/video/cast/types';
import {planBoard, type BoardPlan} from '../../src/video/scenes/board';
import {CAST_LANE, STAGE_WITH_CAST, applyTemplate, theme} from '../../src/video/theme';

const design = CASTS.storybook;
const EXPRESSIONS: Expression[] = ['happy', 'joy', 'proud', 'surprised', 'curious', 'worried', 'content', 'cool'];
const DEG = 180 / Math.PI;
let plan: BoardPlan;
let states: CastState[];

beforeAll(() => {
  applyTemplate('sketch', 'short3');
  const storyboard = storyboardV2Schema.parse(JSON.parse(fs.readFileSync('tests/fixtures/shorts3/handed-over/what-is-mcp.json', 'utf8')));
  const props = resolveStoryboard(storyboard, estimateTiming(storyboard, 'en', 0.9), {brand: {...DEFAULT_BRAND, template: 'sketch', cast: {design: 'storybook'}}, episode: 1});
  plan = planBoard(props, {stage: STAGE_WITH_CAST, lane: CAST_LANE, tempo: theme.tempo});
  states = Array.from({length: Math.ceil(plan.frames / 3)}, (_, i) => castAt(plan, design.rig, i * 3));
});

describe('the storybook face', () => {
  it('keeps the eyes open and warm in any blend of faces: the upper lid never drops, the lower lid never closes', () => {
    const base = castAt(plan, design.rig, 1000);
    for (const a of EXPRESSIONS) {
      for (const b of EXPRESSIONS) {
        const expression = {[a]: 1, [b]: 1};
        const face = faceOf({...base, doctor: {...base.doctor, face: {...base.doctor.face, expression, accent: {brow: 1, bob: 0, knit: 1}}}});
        expect(face.top, `${a} with ${b}`).toBeGreaterThanOrEqual(0.95);
        expect(face.bottom, `${a} with ${b}`).toBeLessThanOrEqual(0.62);
        expect(face.brow, `${a} with ${b}`).toBeLessThanOrEqual(1.55);
      }
    }
  });

  it('never scowls: in any face, with any knit of speech, a brow\'s inner end is not below its outer end', () => {
    const base = castAt(plan, design.rig, 1000);
    for (const name of [...EXPRESSIONS, null]) {
      for (const knit of [0, 0.3, 0.6, 1]) {
        const expression = name ? {[name]: name === 'joy' ? 0.6 : name === 'content' ? 0.4 : 1} : {};
        const face = faceOf({...base, doctor: {...base.doctor, face: {...base.doctor.face, expression, accent: {brow: 0, bob: 0, knit}}}});
        for (const side of [-1, 1]) {
          const [inner, , outer] = browLine(face, side, 0);
          // Latitude grows downward: the inner end sits no more than a degree lower than the outer one.
          expect(inner![1] - outer![1], `${name ?? 'neutral'} with a knit of ${knit}`).toBeLessThanOrEqual(1);
        }
      }
    }
    // Worry lifts the inner ends well above the outer ones, far enough to read on a phone.
    const worried = faceOf({...base, doctor: {...base.doctor, face: {...base.doctor.face, expression: {worried: 1}, accent: {brow: 0, bob: 0, knit: 0}}}});
    const [inner, , outer] = browLine(worried, 1, 0);
    expect(outer![1] - inner![1]).toBeGreaterThanOrEqual(12);
  });

  it('blushes low on the cheeks and lightly: no flush round the eyes', () => {
    // The blush's top edge sits a few degrees below the eye's lowest edge, even wide open.
    const eyeBottom = HEAD.EYE_V + ((HEAD.EYE_R * 1.25) / HEAD.R) * DEG;
    const blushTop = CHEEK.v - (CHEEK.ry / HEAD.R) * DEG;
    expect(blushTop - eyeBottom).toBeGreaterThanOrEqual(4);
    expect(CHEEK.alpha + CHEEK.smile).toBeLessThanOrEqual(0.35);
  });

  it('opens the mouth wide enough to read on a phone from the smallest opening, wider as it opens, shut when closed', () => {
    const base = castAt(plan, design.rig, 1000);
    const drawn = (shape: MouthShape, open: number) => design.mouthOf({...base, doctor: {...base.doctor, face: {...base.doctor.face, mouth: {shape, open}}}});
    for (const shape of ['half', 'open', 'oo', 'ee'] as const) {
      // The lip sync's smallest opening is 0.12.
      expect(drawn(shape, 0.12).h, shape).toBeGreaterThanOrEqual(8);
      let last = 0;
      for (const open of [0.12, 0.3, 0.5, 0.75, 1]) {
        const h = drawn(shape, open).h;
        expect(h, `${shape} at ${open}`).toBeGreaterThan(last);
        last = h;
      }
      expect(drawn(shape, 1).w, shape).toBeGreaterThan(8);
    }
    expect(drawn('closed', 0).h).toBe(0);
    expect(drawn('smile', 0).h).toBe(0);
  });
});

describe('the storybook hands', () => {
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
    expect(checked).toBeGreaterThan(150);
  });

  it('lays the pointing finger on the line from its tip to the box it names, its tip on its target', () => {
    let checked = 0;
    for (const state of states) {
      const T = doctorPose(state);
      const sk = doctorSkeleton(T);
      for (const side of ['L', 'R'] as const) {
        const arm = state.doctor.arms[side];
        const u = arm.unroll;
        if (arm.shape !== 'point' || !arm.aim || !arm.target || Math.abs(u.upper - 1) > 1e-6 || Math.abs(u.fore - 1) > 1e-6 || Math.abs(u.hand - 1) > 1e-6) continue;
        const shoulder = sk.shoulder[side];
        // A hand on its way down from a point, far off the line to what it named, no longer aims.
        const off = Math.abs(Math.atan2(arm.target.x - shoulder[0], arm.target.y - shoulder[1]) - Math.atan2(arm.aim.x - shoulder[0], arm.aim.y - shoulder[1])) * DEG;
        if (off > 30) continue;
        const mx = side === 'R' ? 1 : -1;
        const tip = mat.apply(sk.hand[side], [POINT_TIP[0] * DR.handScale * mx, POINT_TIP[1] * DR.handScale]);
        const knuckle = mat.apply(sk.hand[side], [POINT_KNUCKLE[0] * DR.handScale * mx, POINT_KNUCKLE[1] * DR.handScale]);
        const finger = Math.atan2(tip[0] - knuckle[0], tip[1] - knuckle[1]);
        const toAim = Math.atan2(arm.aim.x - tip[0], arm.aim.y - tip[1]);
        expect(Math.abs(Math.atan2(Math.sin(toAim - finger), Math.cos(toAim - finger))) * DEG, `frame ${state.frame}, ${side}`).toBeLessThan(2);
        expect(Math.hypot(tip[0] - arm.target.x, tip[1] - arm.target.y), `frame ${state.frame}, ${side}`).toBeLessThan(1);
        checked++;
      }
    }
    expect(checked).toBeGreaterThan(80);
  });

  it('points with one finger out of a fist, its thumb tucked; opens a hand and waves with the palm and the fingers apart', () => {
    const point = handParts('point');
    expect(point.view).toBe('side');
    const index = point.front[point.front.length - 1]!;
    // The index finger is straight along the hand; every other finger is curled back into the fist.
    expect(index.pts[0]![0]).toBeCloseTo(index.pts[index.pts.length - 1]![0], 6);
    for (const f of [...point.back, point.front[0]!]) {
      const tip = f.pts[f.pts.length - 1]!;
      expect(Math.hypot(tip[0], tip[1] - 22), 'a curled finger').toBeLessThan(26);
    }
    // The thumb lies across the fist, square to the finger, never out beside it.
    const thumb = point.thumb.pts;
    const along = Math.abs(Math.atan2(thumb[thumb.length - 1]![0] - thumb[0]![0], thumb[thumb.length - 1]![1] - thumb[0]![1])) * DEG;
    expect(along).toBeGreaterThan(60);
    expect(Math.max(...thumb.map((p) => p[1]))).toBeLessThan(POINT_KNUCKLE[1]);
    for (const grip of ['open', 'wave'] as const) {
      const hand = handParts(grip);
      expect(hand.view, grip).toBe('palm');
      expect(hand.front.length, grip).toBe(4);
      const angles = hand.front.map((f) => Math.atan2(f.pts[f.pts.length - 1]![0] - f.pts[0]![0], f.pts[f.pts.length - 1]![1] - f.pts[0]![1]) * DEG);
      expect(Math.max(...angles) - Math.min(...angles), grip).toBeGreaterThanOrEqual(grip === 'wave' ? 35 : 20);
    }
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
    expect(held).toBeGreaterThan(150);
  });
});

describe('the storybook figures', () => {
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

  it('draws an arm raised high behind his head with its hand in front, never over his face; a lower hand in front of him', () => {
    let raisedHigh = 0;
    for (const state of states) {
      const T = doctorPose(state);
      const sk = doctorSkeleton(T);
      const layers = doctorLayers(T).arms;
      for (const side of ['L', 'R'] as const) {
        const parts = layers.filter((arm) => arm.side === side);
        if (state.doctor.arms[side].z === 'back') {
          // The sleeve behind his head (and behind his body when it is the far arm), the hand in front of the head.
          expect(parts.map((part) => part.layer).sort(), `frame ${state.frame}, ${side}`).toEqual([handOverFace(T, side) ? 'handUnder' : 'handOver', ...(parts.some((part) => part.layer === 'behind') ? ['behind'] : ['sleeveBack'])].sort());
          raisedHigh++;
          continue;
        }
        expect(parts.length).toBe(1);
        const layer = parts[0]!.layer;
        if (layer === 'behind') continue;
        const above = sk.wrist[side][1] < sk.neck[1] - 6 * T.p.s;
        expect(layer, `frame ${state.frame}, ${side}`).toBe(above ? 'raised' : 'front');
      }
    }
    expect(raisedHigh).toBeGreaterThan(100);
  }, 180_000); // it lays out every frame of a whole video: under a full parallel run it needs more than the default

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

  it('waves the plush\'s mitt up and out beside its head at the end: the mitt and the forearm clear of its head', () => {
    const waving = states.filter((state) => state.plush.arms.L.mode === 'posed' && actingFor(plan, design.rig).plush.moves.some((move) => move.kind === 'wave' && state.frame >= move.from));
    expect(waving.length).toBeGreaterThan(10);
    /** How far a point is from the segment a to b. */
    const fromSegment = (p: number[], a: number[], b: number[]): number => {
      const dx = b[0]! - a[0]!;
      const dy = b[1]! - a[1]!;
      const t = Math.max(0, Math.min(1, ((p[0]! - a[0]!) * dx + (p[1]! - a[1]!) * dy) / (dx * dx + dy * dy)));
      return Math.hypot(p[0]! - a[0]! - t * dx, p[1]! - a[1]! - t * dy);
    };
    for (const state of waving) {
      const Q = plushPose(state);
      const ps = plushSkeleton(Q);
      const k = Q.q.s * PL.size;
      // Out from its head by more than the head's round and a mitt: it reads as a wave, not a hand to the head.
      expect(Math.hypot(ps.mitt.L[0]! - ps.head[0]!, ps.mitt.L[1]! - ps.head[1]!) / k, `frame ${state.frame}`).toBeGreaterThan(PL.headR + PL.mitt);
      // Its forearm stands beside the head, never across its cheek and ear.
      expect(fromSegment(ps.head, ps.elbow.L, ps.wrist.L) / k, `frame ${state.frame}`).toBeGreaterThan(PL.headR + 40);
      // Raised: the mitt above its shoulder.
      expect(ps.mitt.L[1]!, `frame ${state.frame}`).toBeLessThan(ps.shoulder.L[1]!);
    }
  });

  it('rests the plush\'s free mitts by its hips, within the width it gives the engine, and never jumps a mitt', () => {
    let resting = 0;
    let last: Record<Side, number[]> | null = null;
    for (const state of states) {
      const mitts = plushSkeleton(plushPose(state)).mitt;
      if (last) for (const side of ['L', 'R'] as Side[]) expect(Math.hypot(mitts[side][0] - last[side]![0]!, mitts[side][1] - last[side]![1]!), `frame ${state.frame}, ${side}`).toBeLessThan(3 * 40);
      last = {L: [...mitts.L], R: [...mitts.R]};
      // At rest: both arms free and hanging still (an arm just let go swings out a little before it settles). Its
      // elbows, wrists and mitts, outlines included, lie within the width it gives the engine.
      if ((['L', 'R'] as Side[]).some((side) => state.plush.arms[side].mode !== 'free' || Math.abs(state.plush.arms[side].swing) > 2)) continue;
      const Q = plushPose(state);
      const ps = plushSkeleton(Q);
      const k = Q.q.s * PL.size;
      const half = (RIG.plush.width * state.plush.scale) / 2;
      for (const side of ['L', 'R'] as Side[]) {
        const corners = ([[-40, -20], [48, -20], [48, 78], [-40, 78]] as const).map(([x, y]) => mat.apply(ps.mittFrame[side], [x, y])[0]);
        const xs = [ps.elbow[side][0] + 72 * k, ps.elbow[side][0] - 72 * k, ps.wrist[side][0] + 66 * k, ps.wrist[side][0] - 66 * k, ...corners];
        for (const x of xs) expect(Math.abs(x - state.plush.at.x), `frame ${state.frame}, ${side}`).toBeLessThanOrEqual(half);
      }
      resting++;
    }
    expect(resting).toBeGreaterThan(50);
  });

  it('hugs with his hand on the plush in front of it, its mitt showing at his far side over his body', () => {
    const hugs = states.filter((state) => state.order === 'hug');
    expect(hugs.length).toBeGreaterThan(3);
    for (const state of hugs) {
      const T = doctorPose(state);
      const Q = plushPose(state, T);
      const markup = castMarkup(state);
      const doctor = doctorLayers(T);
      const plush = plushParts(Q);
      const hand = doctor.arms.find((arm) => arm.side === 'L')!;
      expect(markup.indexOf(hand.svg), `frame ${state.frame}`).toBeGreaterThan(markup.indexOf(plush.head));
      expect(markup.indexOf(plush.mitt.R), `frame ${state.frame}`).toBeGreaterThan(markup.indexOf(doctor.body));
      expect(markup.indexOf(plush.mitt.R), `frame ${state.frame}`).toBeLessThan(markup.indexOf(doctor.face));
    }
  });
});
