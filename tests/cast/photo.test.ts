/**
 * The photo design (src/video/cast/photo) draws what the engine hands it from its pictures: the mouth's patch follows
 * the lip sync (shut in silence, open in speech, graded with the opening, lips pressed for m, b and p) and the blink
 * patch shows for a blink alone; both his arms go up while he says "subscribe", one lifts on a point, and they are
 * hidden otherwise; the plush raises its arms with him and reaches the button on the press; the bust glides with
 * him, inside the lane and under the ceiling, turned and squashed a little but never mirrored; the plush, about 40% of
 * his height, comes on only for the subscribe button (which it presses), the recap and the outro. Checked on the
 * states of a whole video, without a browser.
 */
import {execFileSync} from 'node:child_process';
import fs from 'node:fs';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {beforeAll, describe, expect, it, vi} from 'vitest';
import {DEFAULT_BRAND} from '../../src/core/brand';
import {resolveStoryboard} from '../../src/core/resolve';
import {storyboardV2Schema} from '../../src/core/storyboard';
import {estimateTiming} from '../../src/core/timing';
import {CASTS} from '../../src/video/cast';
import {actingFor, castAt, liftedPoints, silentAt} from '../../src/video/cast/engine';
import {PhotoCast, contactShadow} from '../../src/video/cast/photo/Cast';
import {ARM, ARM_ANGLES, ARM_CUT_ROW, ARM_UNDERSIDE, ARMPIT_ROW, BLINK_PATCH, coatAt, MOUTH_PATCH, MOUTH_PATCHES, PICTURE, POINT_CUFF, SHOULDER_MOVES, SHOULDER_PICTURES, SHOULDER_ROOM, SHOULDERS, apply, blinking, mouthPatchOf, partOf, placeDoctor, placePlush, shoulderTurns, type Affine} from '../../src/video/cast/photo/pose';
import type {CastState, MouthShape} from '../../src/video/cast/types';
import {planBoard, type BoardPlan} from '../../src/video/scenes/board';
import {CAST_LANE, STAGE_WITH_CAST, applyTemplate, theme} from '../../src/video/theme';

vi.mock('remotion', async (importOriginal) => {
  const remotion = await importOriginal<typeof import('remotion')>();
  const {createElement} = await import('react');
  return {...remotion, Img: (props: Record<string, unknown>) => createElement('img', props), staticFile: (name: string) => `/${name}`};
});

const design = CASTS.photo;
let plan: BoardPlan;
let states: CastState[];

beforeAll(() => {
  applyTemplate('sketch', 'short3');
  const storyboard = storyboardV2Schema.parse(JSON.parse(fs.readFileSync('tests/fixtures/shorts3/handed-over/what-is-mcp.json', 'utf8')));
  const props = resolveStoryboard(storyboard, estimateTiming(storyboard, 'en', 0.9), {brand: {...DEFAULT_BRAND, template: 'sketch', cast: {design: 'photo'}}, episode: 1});
  plan = planBoard(props, {stage: STAGE_WITH_CAST, lane: CAST_LANE, tempo: theme.tempo});
  states = Array.from({length: plan.frames}, (_, frame) => castAt(plan, design.rig, frame));
});

/** Frames in a hands-up window, so the drawn markup is checked with his arms up. */
const state0 = (frame: number): boolean => (states[frame]?.doctor.handsUp ?? 0) > 0;

const inside = (box: {cx: number; cy: number; w: number; h: number}, margin: number): boolean =>
  box.cx - box.w / 2 >= CAST_LANE.x + margin &&
  box.cx + box.w / 2 <= CAST_LANE.x + CAST_LANE.width - margin &&
  box.cy - box.h / 2 >= CAST_LANE.y + margin &&
  box.cy + box.h / 2 <= CAST_LANE.y + CAST_LANE.height - margin;

describe('the photo doctor', () => {
  it('shows the patch of each mouth, and the blink patch only for a blink', () => {
    const base = states[1000]!.doctor.face;
    const expected: Record<MouthShape, string | null> = {closed: null, smile: null, half: 'eh', ee: 'ee', open: 'aa', oo: 'oo'};
    for (const [shape, name] of Object.entries(expected) as Array<[MouthShape, string | null]>) {
      const patch = mouthPatchOf({...base, blink: 0, mouth: {shape, open: 0.5, viseme: 'EH'}});
      if (name === null) expect(patch, shape).toBeNull();
      else expect(patch, shape).toMatch(new RegExp(`^${name}-[1-6]$`));
    }
    expect(mouthPatchOf({...base, mouth: {shape: 'closed', open: 0, viseme: 'MBP'}})).toBe('mbp');
    expect(mouthPatchOf({...base, mouth: {shape: 'half', open: 0.3, viseme: 'FV'}})).toBe('fv');
    expect(blinking({...base, blink: 0.3})).toBe(false);
    expect(blinking({...base, blink: 0.6})).toBe(true);
    for (const state of states) expect(placeDoctor(state).blink, `frame ${state.frame}`).toBe(state.doctor.face.blink >= 0.5);
  });

  it('keeps the mouth shut in silence and open in speech, pressed for m, b and p', () => {
    const acting = actingFor(plan, design.rig);
    let silent = 0;
    let openInSilence = 0;
    let talking = 0;
    let shutInSpeech = 0;
    let pressed = 0;
    for (const state of states) {
      const mouth = placeDoctor(state).mouth;
      const open = mouth !== null && mouth !== 'mbp';
      if (mouth === 'mbp') pressed++;
      if (silentAt(acting, state.frame)) {
        silent++;
        if (open) openInSilence++;
      } else if (state.doctor.face.mouth.open > 0) {
        talking++;
        if (!open) shutInSpeech++;
      }
    }
    expect(silent).toBeGreaterThan(300);
    expect(openInSilence).toBe(0);
    expect(talking).toBeGreaterThan(1500);
    expect(shutInSpeech / talking).toBeLessThan(0.05);
    expect(pressed).toBeGreaterThan(30);
  });

  it('opens the mouth wide enough to read on a phone, graded with the opening, round for "oo" and spread for "ee"', () => {
    const base = states[1000]!;
    const drawn = (shape: MouthShape, open: number) => design.mouthOf({...base, doctor: {...base.doctor, face: {...base.doctor.face, blink: 0, mouth: {shape, open, viseme: 'EH'}}}});
    expect(drawn('closed', 0).h).toBe(0);
    expect(drawn('smile', 0).h).toBe(0);
    for (const shape of ['open', 'half', 'oo', 'ee'] as const) {
      let last = 0;
      const steps = new Set<number>();
      for (const open of [0.12, 0.25, 0.4, 0.55, 0.7, 0.85, 1]) {
        const h = drawn(shape, open).h;
        expect(h, `${shape} ${open}`).toBeGreaterThanOrEqual(last);
        last = h;
        steps.add(Math.round(h * 10));
      }
      // Several openings, not one.
      expect(steps.size, shape).toBeGreaterThanOrEqual(4);
    }
    // A wide-open vowel opens at least 14 px on screen; the rounded one is narrow, the spread one wide.
    expect(drawn('open', 0.6).h).toBeGreaterThanOrEqual(14);
    expect(drawn('open', 1).h).toBeGreaterThan(18);
    expect(drawn('oo', 0.6).w).toBeLessThan(0.6 * drawn('ee', 0.6).w);
    expect(drawn('oo', 0.6).h).toBeGreaterThan(drawn('ee', 0.6).h);
    // Every patch the design names has a picture's measures.
    for (const name of Object.keys(MOUTH_PATCHES)) expect(fs.existsSync(`public/cast/photo/mouth-${name}.webp`), name).toBe(true);
  });

  it('moves the jaw smoothly: the drawn opening changes by little more than half the widest from one frame to the next', () => {
    const widest = Math.max(...states.map((state) => design.mouthOf(state).h));
    for (let f = 1; f < states.length; f++) {
      const a = design.mouthOf(states[f - 1]!).h;
      const b = design.mouthOf(states[f]!).h;
      expect(Math.abs(a - b), `frame ${f}`).toBeLessThanOrEqual(0.55 * widest);
    }
  });

  it('raises both hands while he says "subscribe", lifts one on a point, and keeps them down otherwise', () => {
    const acting = actingFor(plan, design.rig);
    // Both subscribe moments: the ask in the middle and the outro's.
    expect(acting.handsUp.length).toBe(2);
    const outro = plan.scenes.find((scene) => scene.role === 'outro')!;
    expect(acting.handsUp[1]!.from).toBeGreaterThanOrEqual(outro.from);
    expect(acting.handsUp[0]!.to).toBeLessThan(outro.from);
    let up = 0;
    for (const state of states) {
      const {arms} = placeDoctor(state);
      const hands = state.doctor.handsUp ?? 0;
      const pointing = (['L', 'R'] as const).some((side) => (state.doctor.lift?.[side].amount ?? 0) > 0);
      const window = acting.handsUp.find((w) => state.frame > w.from && state.frame < w.to);
      expect(hands > 0, `frame ${state.frame}`).toBe(window !== undefined);
      if (arms.L || arms.R) expect(hands > 0 || pointing, `frame ${state.frame}`).toBe(true);
      if (window && state.frame >= window.up && state.frame < window.down) {
        up++;
        // Both up beside his head: above his shoulders, the hands higher than his mouth.
        for (const side of ['L', 'R'] as const) {
          const arm = arms[side]!;
          expect(arm.amount, `frame ${state.frame}`).toBeGreaterThanOrEqual(1);
          expect(arm.palm.y, `frame ${state.frame}`).toBeLessThan(placeDoctor(state).bust.cy - 0.1 * placeDoctor(state).bust.h);
        }
        expect(arms.L!.palm.x).toBeLessThan(arms.R!.palm.x);
      }
      // Never mirrored.
      for (const arm of [arms.L, arms.R]) {
        if (!arm) continue;
        for (const m of [arm.upper, arm.fore]) expect(m[0] * m[3] - m[1] * m[2], `frame ${state.frame}`).toBeGreaterThan(0);
      }
    }
    expect(up).toBeGreaterThan(30);
  });

  it('raises the hands smoothly: no arm turns more than 30 degrees from one frame to the next', () => {
    for (let f = 1; f < states.length; f++) {
      for (const side of ['L', 'R'] as const) {
        const a = placeDoctor(states[f - 1]!).arms[side];
        const b = placeDoctor(states[f]!).arms[side];
        expect(Math.abs((a?.angle ?? 0) - (b?.angle ?? 0)) - (a && b ? 0 : 30), `frame ${f} ${side}`).toBeLessThanOrEqual(30);
      }
    }
  });

  it('glides with him inside the lane and under the ceiling, about 290 px tall, never mirrored nor narrowed past 0.92', () => {
    for (const state of states) {
      const {m, ink, bust} = placeDoctor(state);
      expect(inside(ink, 4), `frame ${state.frame}`).toBe(true);
      expect(ink.cy - ink.h / 2, `frame ${state.frame}`).toBeGreaterThanOrEqual(state.ceiling);
      expect(ink.cy - ink.h / 2, `frame ${state.frame}`).toBeGreaterThanOrEqual(state.ceiling);
      const k = state.doctor.scale;
      const [a, b, c, d] = m;
      // The determinant keeps its sign (no mirror), and the picture's rows are drawn at 0.92 of his size at least.
      expect(a * d - b * c, `frame ${state.frame}`).toBeGreaterThan(0);
      expect(a, `frame ${state.frame}`).toBeGreaterThan(0);
      expect(Math.hypot(a, b) / k, `frame ${state.frame}`).toBeGreaterThanOrEqual(0.92 - 1e-9);
      expect(Math.hypot(a, b) / k, `frame ${state.frame}`).toBeLessThanOrEqual(1.05);
      // Turned at most 8 degrees.
      expect(Math.abs(Math.atan2(b, a)) * (180 / Math.PI), `frame ${state.frame}`).toBeLessThanOrEqual(8 + 1e-9);
      expect(bust.h).toBeGreaterThan(270);
    }
    // He follows the engine across the lane: the bust's middle tracks his pelvis.
    const xs = states.map((state) => placeDoctor(state).bust.cx);
    expect(Math.max(...xs) - Math.min(...xs)).toBeGreaterThan(200);
    for (const state of states) expect(Math.abs(placeDoctor(state).bust.cx - state.doctor.at.x), `frame ${state.frame}`).toBeLessThan(40);
  });

  it('moves smoothly: the bust never jumps more than 12 px from one frame to the next', () => {
    for (let f = 1; f < states.length; f++) {
      const a = placeDoctor(states[f - 1]!).bust;
      const b = placeDoctor(states[f]!).bust;
      expect(Math.hypot(a.cx - b.cx, a.cy - b.cy), `frame ${f}`).toBeLessThan(12);
    }
  });
});

describe('the photo plush', () => {
  it('is drawn only at the subscribe button, in the recap and in the outro', () => {
    let shown = 0;
    for (const state of states) {
      const plush = placePlush(state);
      const moment = (state.prop && state.prop.kind === 'subscribe') || state.scene?.role === 'recap' || state.scene?.role === 'outro';
      if (!moment) expect(plush, `frame ${state.frame} (${state.scene?.role})`).toBeNull();
      if (plush) shown++;
    }
    // In each of its moments, and not in the rest of the video.
    expect(shown).toBeGreaterThan(200);
    expect(shown).toBeLessThan(states.length / 2);
    const roles = new Set(states.filter((state) => placePlush(state)).map((state) => (state.prop ? 'subscribe' : state.scene?.role)));
    expect([...roles].sort()).toEqual(['outro', 'recap', 'subscribe']);
  });

  it('hops in and out over eight to ten frames, never popping', () => {
    for (let f = 1; f < states.length; f++) {
      const a = placePlush(states[f - 1]!)?.opacity ?? 0;
      const b = placePlush(states[f]!)?.opacity ?? 0;
      expect(Math.abs(a - b), `frame ${f}`).toBeLessThanOrEqual(0.2);
    }
    // It hops: whole through the middle of each hop, so it is seen to leave rather than fade.
    for (let f = 0; f < states.length; f++) {
      const plush = placePlush(states[f]!);
      if (plush && plush.opacity < 1) expect(placePlush(states[f - 6]!) === null || placePlush(states[f + 6]!) === null, `frame ${f}`).toBe(true);
    }
  });

  it('is about 40% of his height, and stays in the lane and clear of him but in the hug', () => {
    for (const state of states) {
      const plush = placePlush(state);
      if (!plush) continue;
      const doctor = placeDoctor(state);
      // Once it has hopped in (it grows from 85% as it comes).
      if (plush.opacity === 1 && placePlush(states[state.frame - 9]!) !== null && (state.frame + 9 >= states.length || placePlush(states[state.frame + 9]!) !== null)) {
        expect(plush.body.h / doctor.bust.h, `frame ${state.frame}`).toBeGreaterThan(0.36);
        expect(plush.body.h / doctor.bust.h, `frame ${state.frame}`).toBeLessThan(0.5);
      }
      expect(inside(plush.ink, 4), `frame ${state.frame}`).toBe(true);
      if (state.order === 'hug') continue;
      // Its body clear of his bust (a raised arm of either may pass in front of the other).
      const gap = Math.abs(plush.body.cx - doctor.bust.cx) - (plush.body.w + doctor.bust.w) / 2;
      expect(gap, `frame ${state.frame}`).toBeGreaterThan(-14);
    }
  });

  it('presses the subscribe button: its ink on the button\'s near end on the press frame, and off it before and after', () => {
    const acting = actingFor(plan, design.rig);
    expect(acting.buttons.length).toBeGreaterThan(0);
    for (const button of acting.buttons) {
      const on = (frame: number): boolean => {
        const ink = placePlush(states[frame]!)!.ink;
        return Math.abs(ink.cx - button.tap.x) <= ink.w / 2 && Math.abs(ink.cy - button.tap.y) <= ink.h / 2;
      };
      expect(on(button.press)).toBe(true);
      expect(on(button.press - 12)).toBe(false);
      expect(on(button.press + 12)).toBe(false);
      // It stands on his button's side, between him and the button.
      const plush = placePlush(states[button.press]!)!.ink;
      const doctor = placeDoctor(states[button.press]!).ink;
      expect(Math.sign(plush.cx - doctor.cx)).toBe(Math.sign(button.tap.x - doctor.cx));
    }
  });
});

describe('the photo plush\'s arms', () => {
  it('raises both arms with him while he says "subscribe", whenever it is there', () => {
    let seen = 0;
    for (const state of states) {
      const plush = placePlush(state);
      if (!plush) continue;
      const hands = state.doctor.handsUp ?? 0;
      if (hands >= 1) {
        seen++;
        expect(plush.arms.L.angle, `frame ${state.frame}`).toBeGreaterThan(120);
        expect(plush.arms.R.angle, `frame ${state.frame}`).toBeLessThan(-120);
      }
      if (hands === 0 && !(state.prop && state.prop.kind === 'subscribe')) {
        expect(Math.abs(plush.arms.L.angle), `frame ${state.frame}`).toBeLessThan(1e-9);
        expect(Math.abs(plush.arms.R.angle), `frame ${state.frame}`).toBeLessThan(1e-9);
      }
      for (const side of ['L', 'R'] as const) {
        const m = plush.arms[side].m;
        expect(m[0] * m[3] - m[1] * m[2], `frame ${state.frame}`).toBeGreaterThan(0);
      }
    }
    // In both moments: the ask in the middle (the button's window) and the outro.
    expect(seen).toBeGreaterThan(30);
  });

  it('reaches for the button with the arm on its side on the press', () => {
    const acting = actingFor(plan, design.rig);
    for (const button of acting.buttons) {
      const plush = placePlush(states[button.press]!)!;
      const side = button.tap.x > plush.ink.cx ? 'R' : 'L';
      expect(Math.abs(plush.arms[side].angle)).toBeGreaterThan(20);
    }
  });
});

describe('the photo arms, turning', () => {
  it('turns the plush\'s arms no faster than his: at most 30 degrees from one frame to the next', () => {
    for (let f = 1; f < states.length; f++) {
      const a = placePlush(states[f - 1]!);
      const b = placePlush(states[f]!);
      if (!a || !b) continue;
      for (const side of ['L', 'R'] as const) expect(Math.abs(a.arms[side].angle - b.arms[side].angle), `frame ${f} ${side}`).toBeLessThanOrEqual(30);
    }
  });

  it('reaches out for the button on its own side, never across its face', () => {
    for (const state of states) {
      const plush = placePlush(state);
      if (!plush) continue;
      // Screen-left's arm turns clockwise (positive) to go out and up; screen-right's the other way.
      expect(plush.arms.L.angle, `frame ${state.frame}`).toBeGreaterThanOrEqual(0);
      expect(plush.arms.R.angle, `frame ${state.frame}`).toBeLessThanOrEqual(0);
    }
  });

  it('lifts an arm for only some of his points, lower than both hands up, and keeps them clear of the subscribe moments', () => {
    const acting = actingFor(plan, design.rig);
    const lifted = liftedPoints(acting);
    expect(lifted.length).toBeGreaterThan(0);
    expect(lifted.length).toBeLessThan(acting.points.length);
    for (let i = 1; i < lifted.length; i++) expect(lifted[i]!.frame - lifted[i - 1]!.frame).toBeGreaterThanOrEqual(240);
    for (const state of states) {
      if ((state.doctor.handsUp ?? 0) > 0) continue;
      const {arms} = placeDoctor(state);
      for (const side of ['L', 'R'] as const) {
        const arm = arms[side];
        // The forearm's direction from straight down: no higher than a raised point allows.
        if (arm) expect(Math.abs(arm.angle + arm.elbow), `frame ${state.frame}`).toBeLessThanOrEqual(ARM_ANGLES.pointMost + 10); // and its small overshoot
      }
    }
  });
});

describe('the photo arms, as a macaque\'s', () => {
  /** A frame's point in the bust's own pixels. */
  const inBust = (m: Affine, p: {x: number; y: number}): {x: number; y: number} => {
    const [a, b, c, d, e, f] = m;
    const det = a * d - b * c;
    return {x: (d * (p.x - e) - c * (p.y - f)) / det, y: (-b * (p.x - e) + a * (p.y - f)) / det};
  };
  /** The inverse of a matrix. */
  const invert = (m: Affine): Affine => {
    const [a, b, c, d, e, f] = m;
    const det = a * d - b * c;
    return [d / det, -b / det, -c / det, a / det, (c * f - d * e) / det, (b * e - a * f) / det];
  };
  /** The point lies inside the bust's ink, `margin` of its pixels in from the edge of its band. */
  const behindCoat = (m: Affine, p: {x: number; y: number}, margin: number): boolean => {
    const q = inBust(m, p);
    const band = PICTURE.doctor.outline.find(([y0, y1]) => q.y >= y0 && q.y < y1);
    return band !== undefined && q.x >= band[2] + margin && q.x <= band[3] - margin;
  };
  /** The palm is not seen: behind the coat, or `margin` of the bust's pixels under the row his arms are cut off at. */
  const hidden = (m: Affine, p: {x: number; y: number}, margin: number): boolean => behindCoat(m, p, margin) || inBust(m, p).y >= ARM_CUT_ROW + margin;

  it('has the pictures it draws: an upper sleeve, the open hand and the pointing one, each side', () => {
    for (const name of ['upper', 'fore', 'point'] as const) {
      for (const side of ['L', 'R']) expect(fs.existsSync(`public/cast/photo/arm-${name}-${side}.webp`), `${name} ${side}`).toBe(true);
      const pic = ARM[name];
      expect(pic.joint.x).toBeGreaterThan(0);
      expect(pic.joint.x).toBeLessThan(pic.w);
      expect(pic.outline.length).toBeGreaterThan(3);
    }
    // The hand is a hand's size next to his head: about a third of the bust's height, from the elbow to the palm.
    for (const name of ['fore', 'point'] as const) {
      const reach = ARM[name].palm.y - ARM[name].joint.y;
      expect(reach, name).toBeGreaterThan(0.15 * PICTURE.doctor.h);
      expect(reach, name).toBeLessThan(0.4 * PICTURE.doctor.h);
    }
  });

  it('shows the open hand for both hands up and the pointing one on a point', () => {
    let open = 0;
    let pointing = 0;
    for (const state of states) {
      const {arms} = placeDoctor(state);
      for (const arm of [arms.L, arms.R]) {
        if (!arm) continue;
        if ((state.doctor.handsUp ?? 0) > 0) {
          expect(arm.hand, `frame ${state.frame}`).toBe('fore');
          open++;
        } else {
          expect(arm.hand, `frame ${state.frame}`).toBe('point');
          pointing++;
        }
      }
    }
    expect(open).toBeGreaterThan(60);
    expect(pointing).toBeGreaterThan(60);
  });

  it('brings the hands out from behind his coat: on the first and last frames of every raise and lift the hand is hidden', () => {
    let ends = 0;
    for (let f = 1; f < states.length - 1; f++) {
      const before = placeDoctor(states[f - 1]!).arms;
      const now = placeDoctor(states[f]!);
      const after = placeDoctor(states[f + 1]!).arms;
      for (const side of ['L', 'R'] as const) {
        const arm = now.arms[side];
        if (!arm || (before[side] && after[side])) continue;
        ends++;
        // The palm, and the forearm's joint, inside the coat: nothing of the hand shows yet (or any more).
        expect(hidden(now.m, arm.palm, 30), `frame ${f} ${side}`).toBe(true);
      }
    }
    expect(ends).toBeGreaterThan(20);
  });

  it('never makes a hand in sight vanish or appear from one frame to the next: it goes behind the coat first', () => {
    let seen = 0;
    for (let f = 1; f < states.length; f++) {
      const a = placeDoctor(states[f - 1]!);
      const b = placeDoctor(states[f]!);
      for (const side of ['L', 'R'] as const) {
        const pa = a.arms[side];
        const pb = b.arms[side];
        const inSightA = pa !== null && !hidden(a.m, pa.palm, 0);
        const inSightB = pb !== null && !hidden(b.m, pb.palm, 0);
        if (inSightA) seen++;
        // In sight on one frame: drawn on the next and the one before, within reach of where it was.
        if (inSightA) expect(pb, `frame ${f} ${side} vanished`).not.toBeNull();
        if (inSightB) expect(pa, `frame ${f} ${side} appeared`).not.toBeNull();
        if ((inSightA || inSightB) && pa && pb) expect(Math.hypot(pa.palm.x - pb.palm.x, pa.palm.y - pb.palm.y), `frame ${f} ${side}`).toBeLessThanOrEqual(60);
      }
    }
    expect(seen).toBeGreaterThan(60);
  });

  it('raises both hands together: every frame of a raise shows both or neither, give or take a frame', () => {
    for (let f = 0; f < states.length; f++) {
      if ((states[f]!.doctor.handsUp ?? 0) <= 0) continue;
      const d = placeDoctor(states[f]!);
      const shown = (['L', 'R'] as const).map((side) => d.arms[side] !== null && !hidden(d.m, d.arms[side]!.palm, 0));
      if (shown[0] === shown[1]) continue;
      // One side may come out of the coat a frame before the other (the bust is not quite even), never more.
      const near = [f - 1, f + 1].some((g) => {
        const e = states[g] && placeDoctor(states[g]!);
        return e && (['L', 'R'] as const).every((side) => e.arms[side] !== null && !hidden(e.m, e.arms[side]!.palm, 0)) === true;
      });
      const none = [f - 1, f + 1].some((g) => {
        const e = states[g] && placeDoctor(states[g]!);
        return e && (['L', 'R'] as const).every((side) => e.arms[side] === null || hidden(e.m, e.arms[side]!.palm, 0));
      });
      expect(near && none, `frame ${f}`).toBe(true);
    }
  });

  it('bends the arm at the elbow on a point: never a straight bar out to the side', () => {
    for (const state of states) {
      if ((state.doctor.handsUp ?? 0) > 0) continue;
      for (const arm of Object.values(placeDoctor(state).arms)) {
        if (!arm || Math.abs(arm.angle) < 30) continue;
        expect(Math.abs(arm.elbow), `frame ${state.frame}`).toBeGreaterThanOrEqual(15);
        // The upper arm goes out no further than a point's upper arm, plus its small overshoot.
        expect(Math.abs(arm.angle), `frame ${state.frame}`).toBeLessThanOrEqual(ARM_ANGLES.point.upper * 1.05 + 1);
      }
    }
  });

  it('moves the hands without a jump: a hand in sight moves at most 60 px from one frame to the next, and little once raised', () => {
    let seen = 0;
    for (let f = 1; f < states.length; f++) {
      const a = placeDoctor(states[f - 1]!);
      const b = placeDoctor(states[f]!);
      for (const side of ['L', 'R'] as const) {
        const pa = a.arms[side];
        const pb = b.arms[side];
        if (!pa || !pb) continue;
        // Behind his coat or his head it is not seen: it may travel there as fast as the raise needs, and comes out
        // from behind them (the first and last frames of a raise or a lift are hidden, above).
        if (hidden(a.m, pa.palm, 0) || hidden(b.m, pb.palm, 0)) continue;
        seen++;
        const moved = Math.hypot(pa.palm.x - pb.palm.x, pa.palm.y - pb.palm.y);
        expect(moved, `frame ${f} ${side}`).toBeLessThanOrEqual(60);
        if (pa.amount >= 0.98 && pb.amount >= 0.98) expect(moved, `frame ${f} ${side}`).toBeLessThanOrEqual(12);
      }
    }
    expect(seen).toBeGreaterThan(200);
  });

  /**
   * Where an arm's ink shows outside his coat, in the bust's pixels: the left and right ends of every band of its two
   * pictures' outlines (each side's own, the right turned over), placed, that lie outside the coat's sides and above
   * the row the arms are cut off at.
   */
  const outsideCoat = (m: Affine, arm: NonNullable<ReturnType<typeof placeDoctor>['arms']['L']>, side: 'L' | 'R'): {x: number; y: number}[] => {
    const out: {x: number; y: number}[] = [];
    for (const [pic, placed] of [[ARM.upper, arm.upper], [ARM[arm.hand], arm.fore]] as const) {
      for (const [y0, y1, x0, x1] of pic.outline) {
        for (const x of side === 'L' ? [x0, x1] : [pic.w - x1, pic.w - x0]) {
          const [a, b, c, d, e, f] = placed;
          const q = inBust(m, {x: a * x + c * ((y0 + y1) / 2) + e, y: b * x + d * ((y0 + y1) / 2) + f});
          if (q.y >= ARM_CUT_ROW) continue;
          const coat = coatAt(q.y);
          if (!coat || q.x < coat.left || q.x > coat.right) out.push(q);
        }
      }
    }
    return out;
  };

  it('hangs every arm from his shoulder: nothing of it outside the coat below his armpits, never a hand at his waist or hem', () => {
    let seen = 0;
    for (const state of states) {
      const placed = placeDoctor(state);
      for (const side of ['L', 'R'] as const) {
        const arm = placed.arms[side];
        if (!arm) continue;
        const outside = outsideCoat(placed.m, arm, side);
        if (outside.length > 0) seen++;
        // The sleeve's underside may hang a little under the armpit, as an arm held out from the shoulder does.
        const low = outside.filter((q) => q.y > ARMPIT_ROW + ARM_UNDERSIDE);
        expect(low.map((q) => `${Math.round(q.x)},${Math.round(q.y)}`), `frame ${state.frame} ${side}`).toEqual([]);
        // The hand in sight only above the armpits: below them its middle is behind the coat.
        const palm = inBust(placed.m, arm.palm);
        const coat = coatAt(palm.y);
        if (palm.y > ARMPIT_ROW && palm.y < ARM_CUT_ROW) expect(coat !== null && palm.x >= coat.left + 20 && palm.x <= coat.right - 20, `frame ${state.frame} ${side} palm ${Math.round(palm.x)},${Math.round(palm.y)}`).toBe(true);
      }
    }
    expect(seen).toBeGreaterThan(100);
  });

  it('holds a point from the shoulder: the elbow out past the coat\'s side, no lower than the armpit, the sleeve in sight', () => {
    let seen = 0;
    for (const state of states) {
      if ((state.doctor.handsUp ?? 0) > 0) continue;
      const placed = placeDoctor(state);
      for (const side of ['L', 'R'] as const) {
        const arm = placed.arms[side];
        if (!arm || arm.amount < 0.98 || hidden(placed.m, arm.palm, 0)) continue;
        seen++;
        // The elbow: where the forearm turns, the forearm picture's joint.
        const elbow = inBust(placed.m, apply(arm.fore, {x: side === 'L' ? ARM[arm.hand].joint.x : ARM[arm.hand].w - ARM[arm.hand].joint.x, y: ARM[arm.hand].joint.y}));
        expect(elbow.y, `frame ${state.frame} ${side}`).toBeLessThanOrEqual(ARMPIT_ROW);
        const coat = coatAt(elbow.y);
        expect(coat === null || elbow.x < coat.left || elbow.x > coat.right, `frame ${state.frame} ${side} elbow ${Math.round(elbow.x)},${Math.round(elbow.y)}`).toBe(true);
      }
    }
    expect(seen).toBeGreaterThan(60);
  });

  it('holds a pointing arm on to his coat: its cuff comes out from behind the coat\'s side, never floating beside it', () => {
    let seen = 0;
    for (const state of states) {
      if ((state.doctor.handsUp ?? 0) > 0) continue;
      const placed = placeDoctor(state);
      for (const side of ['L', 'R'] as const) {
        const arm = placed.arms[side];
        if (!arm || arm.hand !== 'point' || arm.amount < 0.98 || hidden(placed.m, arm.palm, 0)) continue;
        seen++;
        const F = ARM.point;
        // The cuff's sides, band by band, back where the shoulder it lies against came from: the deepest
        // of them is that far in behind the coat's edge.
        const back = invert(placed.shoulders[side].turn.m);
        let deepest = -Infinity;
        for (const [y0, y1, x0, x1] of F.outline) {
          if (y1 > POINT_CUFF.y + 12) continue;
          for (const x of side === 'L' ? [x0, x1] : [F.w - x1, F.w - x0]) {
            const q = apply(back, inBust(placed.m, apply(arm.fore, {x, y: (y0 + y1) / 2})));
            const band = PICTURE.doctor.outline.find(([b0, b1]) => q.y >= b0 && q.y < b1);
            if (band) deepest = Math.max(deepest, side === 'L' ? q.x - band[2] : band[3] - q.x);
          }
        }
        expect(deepest, `frame ${state.frame} ${side}`).toBeGreaterThanOrEqual(10);
      }
    }
    expect(seen).toBeGreaterThan(60);
  });

  it('holds a pointing elbow just past the coat\'s side, as close on the right as on the left: its cuff never hangs out past the shoulder', () => {
    // The elbow is the top of the cuff: the cuff's underside lies further out than it. So the further out past the coat's
    // side the elbow is, the further the cuff hangs out beside his shoulder with background under it. Measured where
    // the shoulder it hangs from came from, against the coat's sides (COAT_SIDES).
    const most: Record<'L' | 'R', number> = {L: -Infinity, R: -Infinity};
    for (const state of states) {
      if ((state.doctor.handsUp ?? 0) > 0) continue;
      const placed = placeDoctor(state);
      for (const side of ['L', 'R'] as const) {
        const arm = placed.arms[side];
        if (!arm || arm.hand !== 'point' || arm.amount < 0.98 || hidden(placed.m, arm.palm, 0)) continue;
        const F = ARM.point;
        const back = invert(placed.shoulders[side].turn.m);
        const elbow = apply(back, inBust(placed.m, apply(arm.fore, {x: side === 'L' ? F.joint.x : F.w - F.joint.x, y: F.joint.y})));
        const coat = coatAt(elbow.y);
        if (coat === null) continue;
        most[side] = Math.max(most[side], side === 'L' ? coat.left - elbow.x : elbow.x - coat.right);
      }
    }
    expect(most.L).toBeGreaterThan(0);
    expect(most.R).toBeGreaterThan(0);
    expect(most.L).toBeLessThanOrEqual(26);
    expect(most.R).toBeLessThanOrEqual(26);
    expect(Math.abs(most.L - most.R)).toBeLessThanOrEqual(4);
  });

  it('never shows a pointing hand out of his coat without its sleeve: until the cuff is out too, the arm is half faded or less', () => {
    let seen = 0;
    for (const state of states) {
      const placed = placeDoctor(state);
      for (const side of ['L', 'R'] as const) {
        const arm = placed.arms[side];
        if (!arm || arm.hand !== 'point' || hidden(placed.m, arm.palm, 0)) continue;
        const cuff = apply(arm.fore, {x: side === 'L' ? POINT_CUFF.x : ARM.point.w - POINT_CUFF.x, y: POINT_CUFF.y});
        if (!hidden(placed.m, cuff, 0)) continue;
        seen++;
        expect(arm.opacity, `frame ${state.frame} ${side}`).toBeLessThanOrEqual(0.5);
      }
    }
    expect(seen).toBeGreaterThan(10);
  });

  it('fades an arm in and out over two frames or more as it comes out from behind his shoulder, and holds it whole', () => {
    let faded = 0;
    for (let f = 1; f < states.length; f++) {
      const a = placeDoctor(states[f - 1]!).arms;
      const b = placeDoctor(states[f]!).arms;
      for (const side of ['L', 'R'] as const) {
        const arm = b[side];
        if (arm && arm.opacity > 0 && arm.opacity < 1) faded++;
        // Not drawn counts as faded out: it may only be so where it is behind the coat (checked above).
        expect(Math.abs((arm?.opacity ?? 0) - (a[side]?.opacity ?? 0)), `frame ${f} ${side}`).toBeLessThanOrEqual(0.6);
        if (arm && arm.amount >= 0.98) expect(arm.opacity, `frame ${f} ${side}`).toBe(1);
      }
    }
    expect(faded).toBeGreaterThan(40);
  });

  it('brings a pointing hand out from behind his shoulder unhurried: in sight, it moves at most 25 px from one frame to the next', () => {
    let seen = 0;
    for (let f = 1; f < states.length; f++) {
      const a = placeDoctor(states[f - 1]!);
      const b = placeDoctor(states[f]!);
      for (const side of ['L', 'R'] as const) {
        const pa = a.arms[side];
        const pb = b.arms[side];
        if (!pa || !pb || pb.hand !== 'point' || hidden(a.m, pa.palm, 0) || hidden(b.m, pb.palm, 0)) continue;
        seen++;
        expect(Math.hypot(pa.palm.x - pb.palm.x, pa.palm.y - pb.palm.y), `frame ${f} ${side}`).toBeLessThanOrEqual(25);
      }
    }
    expect(seen).toBeGreaterThan(200);
  });

  it('holds the raised hands beside his head, palms up, never over the stage above the lane', () => {
    for (const state of states) {
      const placed = placeDoctor(state);
      for (const arm of [placed.arms.L, placed.arms.R]) {
        if (!arm) continue;
        expect(arm.ink.cy - arm.ink.h / 2, `frame ${state.frame}`).toBeGreaterThanOrEqual(Math.max(CAST_LANE.y, state.ceiling));
        if (arm.amount >= 1 && (state.doctor.handsUp ?? 0) >= 1) {
          // Fingers up: the hand above the elbow, the forearm within 10 degrees of upright.
          const up = Math.abs(Math.abs(arm.angle + arm.elbow) - 180);
          expect(up, `frame ${state.frame}`).toBeLessThanOrEqual(10);
        }
      }
    }
  });
});

describe('the photo design drawn', () => {
  const markup = (state: CastState): string => renderToStaticMarkup(React.createElement(PhotoCast, {state}));

  it('shows his bust, the mouth patch the face asks for, his arms when they are up, and the plush only at its moments', () => {
    for (const state of states.filter((_, i) => i % 17 === 0 || (state0(i) && i % 3 === 0))) {
      const html = markup(state);
      const shown = [...html.matchAll(/<img[^>]*>/g)].map((m) => m[0]).filter((tag) => /opacity:(1|0\.\d+)\b/.test(tag) && !/opacity:0\b(?!\.)/.test(tag));
      const doctor = placeDoctor(state);
      expect(shown.filter((tag) => tag.includes('doctor-body.webp')).length, `frame ${state.frame}`).toBe(1);
      for (const side of ['L', 'R'] as const) expect(shown.filter((tag) => tag.includes(`shoulder-${side}-`)).length, `frame ${state.frame}`).toBe(SHOULDER_PICTURES[side].pieces.length);
      const mouths = shown.filter((tag) => tag.includes('mouth-'));
      expect(mouths.length, `frame ${state.frame}`).toBe(doctor.mouth === null ? 0 : 1);
      if (doctor.mouth) expect(mouths[0], `frame ${state.frame}`).toContain(`mouth-${doctor.mouth}.webp`);
      expect(shown.some((tag) => tag.includes('eyes-blink')), `frame ${state.frame}`).toBe(doctor.blink);
      expect(html.includes('arm-upper-L'), `frame ${state.frame}`).toBe(doctor.arms.L !== null);
      expect(html.includes('arm-upper-R'), `frame ${state.frame}`).toBe(doctor.arms.R !== null);
      for (const side of ['L', 'R'] as const) {
        const arm = doctor.arms[side];
        if (!arm) continue;
        const forearms = shown.filter((tag) => tag.includes(`arm-fore-${side}`) || tag.includes(`arm-point-${side}`));
        expect(forearms.length, `frame ${state.frame}`).toBe(1);
        expect(forearms[0], `frame ${state.frame}`).toContain(`arm-${arm.hand}-${side}.webp`);
        // The upper sleeve, for both hands up and on a point: it joins the cuff to his coat's shoulder.
        expect(shown.some((tag) => tag.includes(`arm-upper-${side}`)), `frame ${state.frame}`).toBe(true);
      }
      expect(html.includes('plush-body.webp'), `frame ${state.frame}`).toBe(placePlush(state) !== null);
      expect(html).not.toMatch(/filter|blur|scale\(-|NaN|Infinity/);
    }
  });

  it('draws the same frame the same, whatever was drawn before', () => {
    const order = [3000, 10, 1700, 10, 3000, 4500];
    const first = order.map((frame) => markup(castAt(plan, design.rig, frame)));
    const again = order.map((frame) => markup(castAt(plan, design.rig, frame)));
    expect(again).toEqual(first);
    expect(first[1]).toBe(first[3]);
    expect(first[0]).toBe(first[4]);
  });
});

describe('the photo shoulders', () => {
  /** How far a shoulder's joint (where the arm hangs from) is lifted, in the bust's pixels (less than 0: lowered). */
  const lift = (side: 'L' | 'R', m: Affine): number => SHOULDERS[side].y - apply(m, SHOULDERS[side]).y;
  const H = PICTURE.doctor.h;
  const amounts = Array.from({length: 23}, (_, i) => i * 0.05);

  it('keeps both shoulders in their place at rest', () => {
    const rest = shoulderTurns(0, {L: 0, R: 0});
    for (const side of ['L', 'R'] as const) expect(rest[side].m).toEqual([1, 0, 0, 1, 0, 0]);
    let resting = 0;
    for (const state of states) {
      const doctor = placeDoctor(state);
      if (doctor.arms.L || doctor.arms.R) continue;
      resting++;
      for (const side of ['L', 'R'] as const) {
        expect(lift(side, doctor.shoulders[side].turn.m), `frame ${state.frame} ${side}`).toBeCloseTo(0, 9);
        for (const piece of doctor.shoulders[side].pieces) expect(piece.map((v, i) => v - doctor.m[i]!).every((v) => Math.abs(v) < 1e-9), `frame ${state.frame}`).toBe(true);
      }
    }
    expect(resting).toBeGreaterThan(1000);
  });

  it('lifts a shoulder more the higher its arm goes: both for both hands up, about 3 to 5% of the bust; on a point the pointing side, the other settling', () => {
    for (const side of ['L', 'R'] as const) {
      const other = side === 'L' ? 'R' : 'L';
      let up = -1;
      let point = -1;
      let settle = 1;
      for (const a of amounts) {
        const both = lift(side, shoulderTurns(a, {L: 0, R: 0})[side].m);
        const turns = shoulderTurns(0, {L: 0, R: 0, [side]: a} as {L: number; R: number});
        const own = lift(side, turns[side].m);
        const down = lift(other, turns[other].m);
        // Growing with the arm (strictly while it rises, held as it overshoots).
        if (a > 0 && a <= 1) {
          expect(both, `${side} ${a}`).toBeGreaterThan(up);
          expect(own, `${side} ${a}`).toBeGreaterThan(point);
          expect(down, `${side} ${a}`).toBeLessThan(settle);
        } else {
          expect(both).toBeGreaterThanOrEqual(up);
          expect(own).toBeGreaterThanOrEqual(point);
          expect(down).toBeLessThanOrEqual(settle);
        }
        [up, point, settle] = [both, own, down];
      }
      expect(up / H, side).toBeGreaterThanOrEqual(0.03);
      expect(up / H, side).toBeLessThanOrEqual(0.05);
      expect(point / H, side).toBeGreaterThanOrEqual(0.02);
      expect(point, side).toBeLessThan(up);
      // Rolled back: narrowed about its pivot. The other settles, never further than the body has room for.
      expect(shoulderTurns(0, {L: 0, R: 0, [side]: 1} as {L: number; R: number})[side].back).toBeLessThan(1);
      expect(settle).toBeLessThan(0);
      expect(-settle).toBeLessThanOrEqual(SHOULDER_ROOM);
      expect(-SHOULDER_MOVES.settle.rise).toBeLessThanOrEqual(SHOULDER_ROOM);
    }
  });

  it('lifts both shoulders on "subscribe" and the pointing side\'s on a point, in the video, never jumping', () => {
    let both = 0;
    let pointed = 0;
    for (let f = 0; f < states.length; f++) {
      const state = states[f]!;
      const doctor = placeDoctor(state);
      const up = state.doctor.handsUp ?? 0;
      if (up >= 1) {
        both++;
        for (const side of ['L', 'R'] as const) expect(lift(side, doctor.shoulders[side].turn.m) / H, `frame ${f} ${side}`).toBeGreaterThan(0.03);
      } else if (up === 0) {
        for (const side of ['L', 'R'] as const) {
          const arm = doctor.arms[side];
          if (arm && arm.amount >= 1) {
            pointed++;
            expect(lift(side, doctor.shoulders[side].turn.m) / H, `frame ${f} ${side}`).toBeGreaterThan(0.02);
          }
        }
      }
      if (f === 0) continue;
      // From one frame to the next a shoulder moves no more than its arm's raise allows (the steepest of its easing),
      // and never more than 4 px on screen.
      const before = placeDoctor(states[f - 1]!);
      const raise = (s: CastState): number => Math.max(s.doctor.handsUp ?? 0, s.doctor.lift?.L?.amount ?? 0, s.doctor.lift?.R?.amount ?? 0);
      const step = Math.abs(Math.min(1, raise(state)) - Math.min(1, raise(states[f - 1]!)));
      for (const side of ['L', 'R'] as const) {
        const a = apply(before.m, apply(before.shoulders[side].turn.m, SHOULDERS[side]));
        const b = apply(doctor.m, apply(doctor.shoulders[side].turn.m, SHOULDERS[side]));
        const moved = Math.abs(lift(side, doctor.shoulders[side].turn.m) - lift(side, before.shoulders[side].turn.m));
        expect(moved, `frame ${f} ${side}`).toBeLessThanOrEqual(1.5 * (SHOULDER_MOVES.up.rise + 10) * step + 1e-6);
        // On screen, beyond where the bust itself carries it.
        const a0 = apply(before.m, SHOULDERS[side]);
        const b0 = apply(doctor.m, SHOULDERS[side]);
        expect(Math.hypot(b.x - b0.x - (a.x - a0.x), b.y - b0.y - (a.y - a0.y)), `frame ${f} ${side}`).toBeLessThanOrEqual(4);
      }
    }
    expect(both).toBeGreaterThan(20);
    expect(pointed).toBeGreaterThan(20);
  });

  it('hangs each arm from its shoulder: the joint moves with the shoulder\'s top piece', () => {
    let held = 0;
    for (const state of states) {
      const doctor = placeDoctor(state);
      for (const side of ['L', 'R'] as const) {
        const arm = doctor.arms[side];
        if (!arm) continue;
        const U = ARM.upper;
        // The upper sleeve's joint is the arm's joint, wherever it is.
        const sleeve = apply(arm.upper, {x: side === 'L' ? U.joint.x : U.w - U.joint.x, y: U.joint.y});
        expect(Math.hypot(sleeve.x - arm.joint.x, sleeve.y - arm.joint.y), `frame ${state.frame} ${side}`).toBeLessThan(1e-6);
        if (arm.amount < 1) continue;
        // Raised, it is the shoulder's own point, moved as the shoulder's whole piece moves it.
        held++;
        const pieces = doctor.shoulders[side].pieces;
        const top = apply(pieces[pieces.length - 1]!, SHOULDERS[side]);
        expect(Math.hypot(top.x - arm.joint.x, top.y - arm.joint.y), `frame ${state.frame} ${side}`).toBeLessThan(1e-6);
        expect(lift(side, doctor.shoulders[side].turn.m), `frame ${state.frame} ${side}`).toBeGreaterThan(10);
      }
    }
    expect(held).toBeGreaterThan(40);
  });

  describe('as pictures', () => {
    /** A picture's pixels, RGBA, decoded the way a browser does lossless WebP: exactly. */
    const pixels = (file: string): {w: number; h: number; data: Buffer} => {
      const probe = execFileSync('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height', '-of', 'csv=p=0', file]).toString().trim();
      const [w, h] = probe.split(',').map(Number) as [number, number];
      return {w, h, data: execFileSync('ffmpeg', ['-v', 'error', '-i', file, '-f', 'rawvideo', '-pix_fmt', 'rgba', '-'], {maxBuffer: 64 << 20})};
    };
    const W = PICTURE.doctor.w;
    /** The bust's alpha with the shoulders moved: the body, then each piece placed with its share (nearest pixel). */
    const composite = (turns: ReturnType<typeof shoulderTurns>): Float64Array => {
      const body = pixels('public/cast/photo/doctor-body.webp');
      const out = new Float64Array(W * H);
      for (let i = 0; i < W * H; i++) out[i] = body.data[4 * i + 3]! / 255;
      for (const side of ['L', 'R'] as const) {
        SHOULDER_PICTURES[side].pieces.forEach((piece, n) => {
          const pic = pixels(`public/cast/photo/shoulder-${side}-${n + 1}.webp`);
          expect([pic.w, pic.h]).toEqual([piece.w, piece.h]);
          const [a, b, c, d, e, f] = partOf(turns[side].m, piece.weight);
          const det = a * d - b * c;
          for (let y = 0; y < H; y++) {
            for (let x = 0; x < W; x++) {
              // The bust's pixel back into the piece's.
              const u = Math.round((d * (x - e) - c * (y - f)) / det - piece.x);
              const v = Math.round((-b * (x - e) + a * (y - f)) / det - piece.y);
              if (u < 0 || v < 0 || u >= piece.w || v >= piece.h) continue;
              const al = pic.data[4 * (v * piece.w + u) + 3]! / 255;
              out[y * W + x] = al + out[y * W + x]! * (1 - al);
            }
          }
        });
      }
      return out;
    };
    const original = (): Buffer => pixels('public/cast/photo/doctor.webp').data;

    it('leaves no hole in his coat: with the shoulders at their highest, lowest and rolled back, everything inside the bust is still covered', () => {
      const src = original();
      // Inside: opaque in doctor.webp, three pixels in from its edge.
      const solid = (x: number, y: number): boolean => {
        for (let dy = -3; dy <= 3; dy++) for (let dx = -3; dx <= 3; dx++) {
          const xx = x + dx;
          const yy = y + dy;
          if (xx < 0 || yy < 0 || xx >= W || yy >= H || src[4 * (yy * W + xx) + 3]! < 250) return false;
        }
        return true;
      };
      for (const turns of [shoulderTurns(1.1, {L: 0, R: 0}), shoulderTurns(0, {L: 1.1, R: 0}), shoulderTurns(0, {L: 0, R: 1.1})]) {
        const alpha = composite(turns);
        let holes = 0;
        for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (solid(x, y) && alpha[y * W + x]! < 0.98) holes++;
        expect(holes).toBe(0);
      }
    });

    it('is doctor.webp again at rest: the body with every piece over it in its place, its soft coat edge no darker or harder', () => {
      // Copies of one half-clear edge pixel drawn over each other grow darker with every copy: the pieces share the edge.
      const src = original();
      const body = pixels('public/cast/photo/doctor-body.webp').data;
      // Premultiplied, 0..255: the body, then each piece over it where it sits, unmoved.
      const rgba = new Float64Array(4 * W * H);
      for (let i = 0; i < W * H; i++) {
        const al = body[4 * i + 3]! / 255;
        for (let c = 0; c < 3; c++) rgba[4 * i + c] = body[4 * i + c]! * al;
        rgba[4 * i + 3] = al;
      }
      for (const side of ['L', 'R'] as const) {
        SHOULDER_PICTURES[side].pieces.forEach((piece, n) => {
          const pic = pixels(`public/cast/photo/shoulder-${side}-${n + 1}.webp`).data;
          for (let v = 0; v < piece.h; v++) {
            for (let u = 0; u < piece.w; u++) {
              const j = 4 * (v * piece.w + u);
              const al = pic[j + 3]! / 255;
              if (al === 0) continue;
              const i = 4 * ((piece.y + v) * W + piece.x + u);
              for (let c = 0; c < 3; c++) rgba[i + c] = pic[j + c]! * al + rgba[i + c]! * (1 - al);
              rgba[i + 3] = al + rgba[i + 3]! * (1 - al);
            }
          }
        });
      }
      // Its soft edge exactly (to the 8 bits of each layer), anything all but opaque at most a few levels more so, and its
      // colours as doctor.webp's (lossy: its decoders differ by up to 30 levels, 0.86 on average over the whole bust, so
      // on average).
      let edge = 0;
      let worstEdge = 0;
      let worstAlpha = 0;
      let colour = 0;
      for (let i = 0; i < W * H; i++) {
        const a8 = src[4 * i + 3]!;
        const d = Math.abs(rgba[4 * i + 3]! * 255 - a8);
        worstAlpha = Math.max(worstAlpha, d);
        if (a8 >= 6 && a8 < 249) {
          edge++;
          worstEdge = Math.max(worstEdge, d);
        }
        for (let c = 0; c < 3; c++) colour += Math.abs(rgba[4 * i + c]! - src[4 * i + c]! * (a8 / 255));
      }
      expect(edge).toBeGreaterThan(2000);
      expect(worstEdge).toBeLessThanOrEqual(4);
      expect(worstAlpha).toBeLessThanOrEqual(7);
      expect(colour / (3 * W * H)).toBeLessThan(1.25);
    });

    it('has no see-through haze at the sides of his neck: his cheek fur meets the background in a soft edge, not a wide veil', () => {
      // The rows from his cheeks down to the coat's shoulders. A fur edge is a few px of partly clear pixels against
      // the clear background; a veil (the lab-coat portrait's cut-out had two, about 20,000 px) is wide, and the
      // background shows through it far in from any clear pixel.
      const src = original();
      const alphaAt = (x: number, y: number): number => src[4 * (y * W + x) + 3]!;
      const R = 8;
      let partly = 0;
      let deep = 0;
      for (let y = 260; y < 450; y++) {
        for (let x = 0; x < W; x++) {
          const al = alphaAt(x, y);
          if (al < 20 || al > 200) continue;
          partly++;
          let near = false;
          for (let dy = -R; dy <= R && !near; dy++) {
            for (let dx = -R; dx <= R && !near; dx++) {
              const u = x + dx;
              const v = y + dy;
              if (dx * dx + dy * dy > R * R || u < 0 || u >= W || v < 0 || v >= H) continue;
              if (alphaAt(u, v) < 20) near = true;
            }
          }
          if (!near) deep++;
        }
      }
      expect(partly).toBeLessThanOrEqual(5000);
      expect(deep).toBeLessThanOrEqual(300);
    });

    it('never touches his face: no shoulder pixel on the mouth or the eyes, and the body there is doctor.webp exactly', () => {
      // The mouth patches' and the blink's boxes: everything they draw over, and the face round them.
      const boxes = [MOUTH_PATCH, BLINK_PATCH];
      const onFace = (x: number, y: number): boolean => boxes.some((r) => x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h);
      for (const side of ['L', 'R'] as const) {
        SHOULDER_PICTURES[side].pieces.forEach((piece, n) => {
          const pic = pixels(`public/cast/photo/shoulder-${side}-${n + 1}.webp`);
          for (let v = 0; v < piece.h; v++) for (let u = 0; u < piece.w; u++) if (pic.data[4 * (v * piece.w + u) + 3]! > 0) expect(onFace(piece.x + u, piece.y + v), `${side}-${n + 1} at ${piece.x + u},${piece.y + v}`).toBe(false);
        });
      }
      // doctor.webp is lossy: its decoders differ by a few levels, so the body is held to it closely, its alpha exactly.
      const src = original();
      const body = pixels('public/cast/photo/doctor-body.webp').data;
      let sum = 0;
      let n = 0;
      for (const r of boxes) {
        for (let y = r.y; y < r.y + r.h; y++) {
          for (let x = r.x; x < r.x + r.w; x++) {
            const i = 4 * (y * W + x);
            expect(body[i + 3], `${x},${y}`).toBe(src[i + 3]);
            for (let c = 0; c < 3; c++) sum += Math.abs(body[i + c]! - src[i + c]!);
            n += 3;
          }
        }
      }
      expect(sum / n).toBeLessThan(2);
    });
  });
});

describe('the photo doctor over a photo (tools/cast/photo_clean.py)', () => {
  /** A picture's pixels, RGBA, decoded the way a browser does lossless WebP: exactly. */
  const rgba = (file: string): {w: number; h: number; data: Buffer} => {
    const probe = execFileSync('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height', '-of', 'csv=p=0', file]).toString().trim();
    const [w, h] = probe.split(',').map(Number) as [number, number];
    return {w, h, data: execFileSync('ffmpeg', ['-v', 'error', '-i', file, '-f', 'rawvideo', '-pix_fmt', 'rgba', '-'], {maxBuffer: 64 << 20})};
  };
  /** His face, the mouth patches' box and the blink's: the pixels the cleaning never touches. */
  const kept = (x: number, y: number): boolean =>
    [
      {x: PICTURE.doctor.face[2], y: PICTURE.doctor.face[0], w: PICTURE.doctor.face[3] - PICTURE.doctor.face[2], h: PICTURE.doctor.face[1] - PICTURE.doctor.face[0]},
      MOUTH_PATCH,
      BLINK_PATCH,
    ].some((r) => x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h);

  it('has no pale fringe: no edge pixel of the bust or his arms is much lighter than the opaque pixels beside it', () => {
    for (const file of ['doctor.webp', 'arm-upper-L.webp', 'arm-fore-L.webp', 'arm-point-L.webp', 'arm-fore-R.webp']) {
      const {w, h, data} = rgba(`public/cast/photo/${file}`);
      const alpha = (x: number, y: number): number => data[4 * (y * w + x) + 3]!;
      const light = (x: number, y: number): number => 0.299 * data[4 * (y * w + x)]! + 0.587 * data[4 * (y * w + x) + 1]! + 0.114 * data[4 * (y * w + x) + 2]!;
      const R = 4;
      let edge = 0;
      let glowing = 0;
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          const al = alpha(x, y);
          if (al < 30 || al > 220 || (file === 'doctor.webp' && kept(x, y))) continue;
          let best = -1;
          for (let dy = -R; dy <= R; dy++) {
            for (let dx = -R; dx <= R; dx++) {
              const u = x + dx;
              const v = y + dy;
              if (dx * dx + dy * dy > R * R || u < 0 || v < 0 || u >= w || v >= h || alpha(u, v) < 250) continue;
              best = Math.max(best, light(u, v));
            }
          }
          if (best < 0) continue;
          edge++;
          if (light(x, y) - best > 30) glowing++;
        }
      }
      expect(edge, file).toBeGreaterThan(300);
      // Before the cleaning the bust had 1,089 such pixels round his head and ears (a quarter of its edge); now none to speak of.
      expect(glowing / edge, file).toBeLessThan(0.01);
    }
  });

  it('is whole cloth below his shoulders: nothing of his coat lets the background through, but its soft outline', () => {
    const {w, h, data} = rgba('public/cast/photo/doctor.webp');
    const alpha = (x: number, y: number): number => data[4 * (y * w + x) + 3]!;
    let veiled = 0;
    // From his shoulders to where the coat starts to fade at the bottom.
    for (let y = 440; y < 600; y++) {
      for (let x = 12; x < w - 12; x++) {
        const al = alpha(x, y);
        if (al < 20 || al > 235) continue;
        // Partly clear, and far from anything clear: a veil, not an edge.
        let near = false;
        for (let d = -4; d <= 4 && !near; d++) if (alpha(Math.min(w - 1, Math.max(0, x + d)), y) < 20 || alpha(x, Math.min(h - 1, Math.max(0, y + d))) < 20) near = true;
        if (!near) veiled++;
      }
    }
    expect(veiled).toBeLessThan(150);
  });

  it('fades his coat out at the bottom over its last rows, smoothly, instead of a hard cut', () => {
    const {w, data} = rgba('public/cast/photo/doctor.webp');
    const middle = (y: number): number => {
      let sum = 0;
      for (let x = 150; x < 450; x++) sum += data[4 * (y * w + x) + 3]!;
      return sum / 300;
    };
    expect(middle(600)).toBeGreaterThan(250);
    expect(middle(PICTURE.doctor.floorRow)).toBeLessThan(20);
    let last = 256;
    let biggest = 0;
    for (let y = 600; y < PICTURE.doctor.h; y++) {
      const now = middle(y);
      expect(now, `row ${y}`).toBeLessThanOrEqual(last + 0.5);
      biggest = Math.max(biggest, last === 256 ? 0 : last - now);
      last = now;
    }
    // Spread over 140 rows (about 50 px on screen): no row drops by more than a few levels.
    expect(biggest).toBeLessThan(4);
    expect(PICTURE.doctor.ink.y1).toBeLessThanOrEqual(PICTURE.doctor.floorRow);
  });

  it('lays a soft contact shadow under him, in the look\'s colour, that goes with him', () => {
    const state = states[1500]!;
    const html = renderToStaticMarkup(React.createElement(PhotoCast, {state}));
    expect(html).toContain('data-contact-shadow="true"');
    expect(html).toContain(`rgba(${theme.cast.contact.rgb}, ${theme.cast.contact.strength})`);
    expect(html).not.toMatch(/blur\(/);
    // Drawn first, under the arms and the bust (past the pictures React lists to preload).
    expect(html.indexOf('data-contact-shadow')).toBeLessThan(html.search(/<img[^>]*doctor-body\.webp/));
    const {m} = placeDoctor(state);
    const shadow = contactShadow(m);
    const base = apply(m, {x: PICTURE.doctor.pivot.x, y: PICTURE.doctor.floorRow});
    expect(Math.abs(shadow.x - base.x)).toBeLessThan(12);
    expect(Math.abs(shadow.y - base.y)).toBeLessThan(12);
    expect(shadow.w).toBeGreaterThan(0.8 * PICTURE.doctor.w * state.doctor.scale);
    expect(shadow.h).toBeLessThan(shadow.w / 5);
  });
});

describe('a pointing arm over a photo', () => {
  /** A picture's alpha (0..1), decoded with ffmpeg, read at its nearest pixel. */
  const alphaOf = (file: string): ((x: number, y: number) => number) => {
    const probe = execFileSync('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height', '-of', 'csv=p=0', file]).toString().trim();
    const [w, h] = probe.split(',').map(Number) as [number, number];
    const data = execFileSync('ffmpeg', ['-v', 'error', '-i', file, '-f', 'rawvideo', '-pix_fmt', 'rgba', '-'], {maxBuffer: 64 << 20});
    return (x, y) => {
      const i = Math.floor(x);
      const j = Math.floor(y);
      return i < 0 || j < 0 || i >= w || j >= h ? 0 : data[4 * (j * w + i) + 3]! / 255;
    };
  };
  const inverse = (m: Affine): Affine => {
    const [a, b, c, d, e, f] = m;
    const det = a * d - b * c;
    return [d / det, -b / det, -c / det, a / det, (c * f - d * e) / det, (b * e - a * f) / det];
  };
  const offset = (m: Affine, x: number, y: number): Affine => [m[0], m[1], m[2], m[3], m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];

  it('is whole from the hand to the coat: nothing of the background shows between its sleeve and his shoulder', () => {
    // Drawn as Cast.tsx draws it over a dark photo, from the pictures' own alpha: the body and the shoulders' pieces,
    // the upper sleeve and the pointing forearm. Every point of the band along the arm, from the elbow to where it
    // turns at the shoulder, has to be covered: a gap there is the photo seen between the sleeve and the coat.
    const body = alphaOf('public/cast/photo/doctor-body.webp');
    const pieces = {L: SHOULDER_PICTURES.L.pieces.map((_, i) => alphaOf(`public/cast/photo/shoulder-L-${i + 1}.webp`)), R: SHOULDER_PICTURES.R.pieces.map((_, i) => alphaOf(`public/cast/photo/shoulder-R-${i + 1}.webp`))};
    const upper = {L: alphaOf('public/cast/photo/arm-upper-L.webp'), R: alphaOf('public/cast/photo/arm-upper-R.webp')};
    const point = {L: alphaOf('public/cast/photo/arm-point-L.webp'), R: alphaOf('public/cast/photo/arm-point-R.webp')};
    let seen = 0;
    const gaps: string[] = [];
    states.forEach((state, frame) => {
      if (frame % 3 !== 0 || (state.doctor.handsUp ?? 0) > 0) return;
      const placed = placeDoctor(state);
      for (const side of ['L', 'R'] as const) {
        const arm = placed.arms[side];
        if (!arm || arm.hand !== 'point' || arm.amount < 0.98 || arm.opacity < 1) continue;
        seen++;
        const layers: Array<[Affine, (x: number, y: number) => number, boolean]> = [
          [inverse(placed.m), body, true],
          ...SHOULDER_PICTURES[side].pieces.map((piece, i) => [inverse(offset(placed.shoulders[side].pieces[i]!, piece.x, piece.y)), pieces[side][i]!, true] as [Affine, (x: number, y: number) => number, boolean]),
          ...(arm.sleeve ? [[inverse(arm.upper), upper[side], false] as [Affine, (x: number, y: number) => number, boolean]] : []),
          [inverse(arm.fore), point[side], false],
        ];
        const F = ARM.point;
        const elbow = apply(arm.fore, {x: side === 'L' ? F.joint.x : F.w - F.joint.x, y: F.joint.y});
        const joint = arm.joint;
        const len = Math.hypot(elbow.x - joint.x, elbow.y - joint.y);
        const across = {x: -(elbow.y - joint.y) / len, y: (elbow.x - joint.x) / len};
        for (let t = 0; t <= 1.0001; t += 0.05) {
          for (const off of [-3, 0, 3]) {
            const p = {x: joint.x + (elbow.x - joint.x) * t + across.x * off, y: joint.y + (elbow.y - joint.y) * t + across.y * off};
            let clear = 1;
            for (const [inv, alpha] of layers) {
              const q = apply(inv, p);
              clear *= 1 - alpha(q.x, q.y);
            }
            if (1 - clear < 0.9) gaps.push(`frame ${frame} ${side} at ${t.toFixed(2)} ${off}: ${(1 - clear).toFixed(2)}`);
          }
        }
      }
    });
    expect(seen).toBeGreaterThan(20);
    expect(gaps.slice(0, 12)).toEqual([]);
  });

  it('has no ragged tuft of fur sticking out of his head: nothing a disc of 10 px cannot reach is bigger than a wisp', () => {
    // tools/cast/photo_tufts.py: over a photo a spike at his ear's tip and along his jaw showed as a ragged tuft.
    const W = PICTURE.doctor.w;
    const ROWS = 430;
    const R = 10;
    const probe = execFileSync('ffmpeg', ['-v', 'error', '-i', 'public/cast/photo/doctor.webp', '-f', 'rawvideo', '-pix_fmt', 'rgba', '-'], {maxBuffer: 64 << 20});
    const solid = new Uint8Array(W * ROWS);
    for (let i = 0; i < W * ROWS; i++) solid[i] = probe[4 * i + 3]! > 0.15 * 255 ? 1 : 0;
    const disc: Array<[number, number]> = [];
    for (let dy = -R; dy <= R; dy++) for (let dx = -R; dx <= R; dx++) if (dx * dx + dy * dy <= R * R) disc.push([dx, dy]);
    // The opening: the pixels some disc that lies wholly in the silhouette covers (out of the picture counts as clear).
    const eroded = new Uint8Array(W * ROWS);
    for (let y = 0; y < ROWS; y++) for (let x = 0; x < W; x++) eroded[y * W + x] = disc.every(([dx, dy]) => { const u = x + dx; const v = y + dy; return u >= 0 && u < W && v >= 0 && (v >= ROWS || solid[v * W + u] === 1); }) ? 1 : 0;
    const opened = new Uint8Array(W * ROWS);
    for (let y = 0; y < ROWS; y++) for (let x = 0; x < W; x++) if (eroded[y * W + x]) for (const [dx, dy] of disc) { const u = x + dx; const v = y + dy; if (u >= 0 && u < W && v >= 0 && v < ROWS) opened[v * W + u] = 1; }
    // What it leaves out, in connected parts: none as big as a tuft. His face (and the mouth patches' box) is as it was
    // cut, and lies on its patches: what of it is narrow is his chin, not a tuft.
    const [f0, f1, g0, g1] = PICTURE.doctor.face;
    const inFace = (x: number, y: number): boolean => (y >= f0 && y < f1 && x >= g0 && x < g1) || (y >= MOUTH_PATCH.y && y < MOUTH_PATCH.y + MOUTH_PATCH.h && x >= MOUTH_PATCH.x && x < MOUTH_PATCH.x + MOUTH_PATCH.w);
    const seen = new Uint8Array(W * ROWS);
    const tufts: string[] = [];
    for (let i = 0; i < W * ROWS; i++) {
      if (!solid[i] || opened[i] || seen[i]) continue;
      let area = 0;
      let face = false;
      const stack = [i];
      seen[i] = 1;
      while (stack.length > 0) {
        const j = stack.pop()!;
        area++;
        const x = j % W;
        if (inFace(x, Math.floor(j / W))) face = true;
        for (const k of [j - W, j + W, x > 0 ? j - 1 : -1, x < W - 1 ? j + 1 : -1]) if (k >= 0 && k < W * ROWS && solid[k] && !opened[k] && !seen[k]) { seen[k] = 1; stack.push(k); }
      }
      if (area >= 40 && !face) tufts.push(`${i % W},${Math.floor(i / W)}: ${area} px`);
    }
    expect(tufts).toEqual([]);
  });
});
