/**
 * The photo design (src/video/cast/photo) draws what the engine hands it from its pictures: the mouth's frame follows
 * the lip sync (shut in silence, open in speech) and the blink picture shows for a blink alone; the bust glides with
 * him, inside the lane and under the ceiling, turned and squashed a little but never mirrored; the plush, about 40% of
 * his height, comes on only for the subscribe button (which it presses), the recap and the outro. Checked on the
 * states of a whole video, without a browser.
 */
import fs from 'node:fs';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {beforeAll, describe, expect, it, vi} from 'vitest';
import {DEFAULT_BRAND} from '../../src/core/brand';
import {resolveStoryboard} from '../../src/core/resolve';
import {storyboardV2Schema} from '../../src/core/storyboard';
import {estimateTiming} from '../../src/core/timing';
import {CASTS} from '../../src/video/cast';
import {actingFor, castAt, silentAt} from '../../src/video/cast/engine';
import {PhotoCast} from '../../src/video/cast/photo/Cast';
import {MOUTH, frameOf, placeDoctor, placePlush} from '../../src/video/cast/photo/pose';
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
  const storyboard = storyboardV2Schema.parse(JSON.parse(fs.readFileSync('content/shorts3/what-is-mcp.json', 'utf8')));
  const props = resolveStoryboard(storyboard, estimateTiming(storyboard, 'en', 0.9), {brand: {...DEFAULT_BRAND, template: 'sketch', cast: {design: 'photo'}}, episode: 1});
  plan = planBoard(props, {stage: STAGE_WITH_CAST, lane: CAST_LANE, tempo: theme.tempo});
  states = Array.from({length: plan.frames}, (_, frame) => castAt(plan, design.rig, frame));
});

const inside = (box: {cx: number; cy: number; w: number; h: number}, margin: number): boolean =>
  box.cx - box.w / 2 >= CAST_LANE.x + margin &&
  box.cx + box.w / 2 <= CAST_LANE.x + CAST_LANE.width - margin &&
  box.cy - box.h / 2 >= CAST_LANE.y + margin &&
  box.cy + box.h / 2 <= CAST_LANE.y + CAST_LANE.height - margin;

describe('the photo doctor', () => {
  it('shows the frame of each mouth, and the blink picture only for a blink', () => {
    const base = states[1000]!.doctor.face;
    const expected: Record<MouthShape, string> = {closed: 'closed', smile: 'closed', half: 'half', ee: 'half', open: 'open', oo: 'oo'};
    for (const [shape, frame] of Object.entries(expected) as Array<[MouthShape, string]>) {
      expect(frameOf({...base, blink: 0, mouth: {shape, open: 0.5}}), shape).toBe(frame);
      expect(frameOf({...base, blink: 1, mouth: {shape, open: 0.5}}), shape).toBe('blink');
    }
    expect(frameOf({...base, blink: 0.3, mouth: {shape: 'closed', open: 0}})).toBe('closed');
    for (const state of states) if (frameOf(state.doctor.face) === 'blink') expect(state.doctor.face.blink, `frame ${state.frame}`).toBeGreaterThanOrEqual(0.5);
  });

  it('keeps the mouth shut in silence and open in speech', () => {
    const acting = actingFor(plan, design.rig);
    let silent = 0;
    let openInSilence = 0;
    let talking = 0;
    let shutInSpeech = 0;
    for (const state of states) {
      const frame = placeDoctor(state).frame;
      const open = frame !== 'closed' && frame !== 'blink';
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
  });

  it('opens the mouth as far as its pictures do: wider from half to "oo" to open, shut when closed', () => {
    const base = states[1000]!;
    const drawn = (shape: MouthShape) => design.mouthOf({...base, doctor: {...base.doctor, face: {...base.doctor.face, blink: 0, mouth: {shape, open: 0.5}}}}).h;
    expect(drawn('closed')).toBe(0);
    expect(drawn('smile')).toBe(0);
    expect(drawn('half')).toBeGreaterThan(3.5);
    expect(drawn('oo')).toBeGreaterThan(drawn('half'));
    expect(drawn('open')).toBeGreaterThan(drawn('oo'));
    expect(MOUTH.open.h * placeDoctor(base).m[3]).toBeGreaterThan(7);
  });

  it('glides with him inside the lane and under the ceiling, about 290 px tall, never mirrored nor narrowed past 0.92', () => {
    for (const state of states) {
      const {m, ink} = placeDoctor(state);
      expect(inside(ink, 4), `frame ${state.frame}`).toBe(true);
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
      expect(ink.h).toBeGreaterThan(270);
    }
    // He follows the engine across the lane: the bust's middle tracks his pelvis.
    const xs = states.map((state) => placeDoctor(state).ink.cx);
    expect(Math.max(...xs) - Math.min(...xs)).toBeGreaterThan(200);
    for (const state of states) expect(Math.abs(placeDoctor(state).ink.cx - state.doctor.at.x), `frame ${state.frame}`).toBeLessThan(40);
  });

  it('moves smoothly: the bust never jumps more than 12 px from one frame to the next', () => {
    for (let f = 1; f < states.length; f++) {
      const a = placeDoctor(states[f - 1]!).ink;
      const b = placeDoctor(states[f]!).ink;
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
  });

  it('is about 40% of his height, and stays in the lane and clear of him but in the hug', () => {
    for (const state of states) {
      const plush = placePlush(state);
      if (!plush) continue;
      const doctor = placeDoctor(state);
      // Once it has hopped in (it grows from 85% as it comes).
      if (plush.opacity === 1) {
        expect(plush.ink.h / doctor.ink.h, `frame ${state.frame}`).toBeGreaterThan(0.36);
        expect(plush.ink.h / doctor.ink.h, `frame ${state.frame}`).toBeLessThan(0.5);
      }
      expect(inside(plush.ink, 4), `frame ${state.frame}`).toBe(true);
      if (state.order === 'hug') continue;
      const gap = Math.abs(plush.ink.cx - doctor.ink.cx) - (plush.ink.w + doctor.ink.w) / 2;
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

describe('the photo design drawn', () => {
  const markup = (state: CastState): string => renderToStaticMarkup(React.createElement(PhotoCast, {state}));

  it('shows one picture of him, the frame the face asks for, and the plush only at its moments', () => {
    for (const state of states.filter((_, i) => i % 17 === 0)) {
      const html = markup(state);
      const shown = [...html.matchAll(/<img[^>]*>/g)].map((m) => m[0]).filter((tag) => /opacity:1\b/.test(tag));
      const frame = placeDoctor(state).frame;
      expect(shown.some((tag) => tag.includes(`doctor-${frame}.webp`)), `frame ${state.frame}`).toBe(true);
      expect(shown.filter((tag) => tag.includes('doctor-')).length, `frame ${state.frame}`).toBe(1);
      expect(html.includes('plush.webp'), `frame ${state.frame}`).toBe(placePlush(state) !== null);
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
