/**
 * The cast engine (src/video/cast/engine.ts) on every committed 3-minute storyboard, drawn on the stage the cast
 * leaves, with the placeholder design's measures: the state is a pure function of the frame; the figures stay in
 * their lane and never cover anything on the board; the doctor moves to what is being explained and points at it on
 * its beat; his mouth is shut outside speech; his eyes stay open but for short blinks; his feet do not slide; he
 * never wanders far from his plush.
 */
import fs from 'node:fs';
import path from 'node:path';
import {beforeAll, describe, expect, it} from 'vitest';
import {CAST_DESIGN_IDS, DEFAULT_BRAND} from '../../src/core/brand';
import {resolveStoryboard, type RenderProps} from '../../src/core/resolve';
import {storyboardV2Schema} from '../../src/core/storyboard';
import {estimateTiming} from '../../src/core/timing';
import {BESIDE, HOLD, MOVE_TRIGGER, POINT_GAP, TETHER, type ActingPlan} from '../../src/video/cast/acting';
import {actingFor, castAt} from '../../src/video/cast/engine';
import {mouthAt} from '../../src/video/cast/lipsync';
import {CASTS} from '../../src/video/cast';
import type {CastState} from '../../src/video/cast/types';
import type {Box} from '../../src/video/kit/geometry';
import {planBoard, type BoardPlan} from '../../src/video/scenes/board';
import {CAST_LANE, STAGE_WITH_CAST, applyTemplate, theme} from '../../src/video/theme';

const TOPICS = fs.readdirSync('content/shorts3').map((name) => path.basename(name, '.json'));

type Played = {topic: string; props: RenderProps; plan: BoardPlan; acting: ActingPlan; states: CastState[]};

describe.each(CAST_DESIGN_IDS)('the cast engine with the measures of the "%s" design', (id) => {
const design = CASTS[id];
const rig = design.rig;
const placeholder = design;
const played: Played[] = [];

beforeAll(() => {
  applyTemplate('sketch', 'short3');
  for (const topic of TOPICS) {
    const storyboard = storyboardV2Schema.parse(JSON.parse(fs.readFileSync(`content/shorts3/${topic}.json`, 'utf8')));
    const props = resolveStoryboard(storyboard, estimateTiming(storyboard, 'en', 0.9), {brand: {...DEFAULT_BRAND, template: 'sketch', cast: {design: id}}, episode: 1});
    const plan = planBoard(props, {stage: STAGE_WITH_CAST, lane: CAST_LANE, tempo: theme.tempo});
    const states = Array.from({length: plan.frames}, (_, frame) => castAt(plan, rig, frame));
    played.push({topic, props, plan, acting: actingFor(plan, rig), states});
  }
});

const inside = (inner: Box, outer: {x: number; y: number; width: number; height: number}, margin: number): boolean =>
  inner.cx - inner.w / 2 >= outer.x + margin &&
  inner.cx + inner.w / 2 <= outer.x + outer.width - margin &&
  inner.cy - inner.h / 2 >= outer.y + margin &&
  inner.cy + inner.h / 2 <= outer.y + outer.height - margin;
const overlaps = (a: Box, b: Box): boolean => Math.abs(a.cx - b.cx) < (a.w + b.w) / 2 && Math.abs(a.cy - b.cy) < (a.h + b.h) / 2;

describe('on every committed 3-minute storyboard', () => {
  it('gives the same state for a frame whatever was asked before it, forward, backward and twice', () => {
    for (const {plan, states} of played) {
      const frames = [0, 1, 2, 57, 300, 911, plan.frames - 2, plan.frames - 1];
      // Backwards, and with the acting plan built afresh for a copy of the board's plan.
      const fresh = {...plan};
      for (const frame of [...frames].reverse()) expect(castAt(fresh, rig, frame)).toEqual(states[frame]);
      for (const frame of frames) expect(castAt(plan, rig, frame)).toEqual(states[frame]);
    }
  });

  it('keeps both figures 4 px inside their lane on every frame', () => {
    for (const {topic, states} of played) {
      const outside = states.filter((state) => !inside(placeholder.reach(state), CAST_LANE, 4)).map((state) => state.frame);
      expect(outside, topic).toEqual([]);
    }
  });

  it('never draws the doctor or the plush over a box, a label, a note, a card or the strip', () => {
    for (const {topic, plan, states} of played) {
      // Everything every scene can draw, every step's targets, and what the strip shows.
      const boxes = [...plan.scenes.flatMap((scene) => scene.targets), ...plan.beats.flatMap((beat) => beat.targets), ...plan.stripUses.map((use) => ({id: `strip:${use.what}`, box: use.box}))].map((target) => target.box);
      expect(boxes.length, topic).toBeGreaterThan(50);
      for (let frame = 0; frame < states.length; frame += 3) {
        const {doctor, plush} = placeholder.reachOf(states[frame]!);
        const hit = boxes.find((box) => overlaps(box, doctor) || overlaps(box, plush));
        expect(hit, `${topic} at frame ${frame}`).toBeUndefined();
      }
    }
  });

  it('walks to the side of what is being explained and stands there when its step lands', () => {
    for (const {topic, acting, states} of played) {
      const g = acting.geometry;
      let near = 0;
      let movedTo = 0;
      for (const focus of acting.foci) {
        const box = focus.target.box;
        const x = states[Math.min(states.length - 1, focus.frame + 3)]!.doctor.at.x;
        // As near as his range lets him stand to it: he never walks past the tether, so a box beyond it is pointed at from there.
        const reachable = Math.min(Math.max(box.cx, g.xMin), g.xTether);
        if (Math.abs(x - reachable) <= MOVE_TRIGGER) near++;
        // A move planned for a step ends before it: he is standing, not walking, when it lands.
        const walk = acting.walks.find((entry) => entry.why === `to ${focus.target.id} at ${focus.frame}`);
        if (walk) {
          movedTo++;
          expect(walk.e, `${topic}: the walk to ${focus.target.id} ends before its step at ${focus.frame}`).toBeLessThanOrEqual(focus.frame - 15);
          expect(Math.abs(states[focus.frame]!.doctor.at.x - walk.x1), `${topic}: standing where he walked at ${focus.frame}`).toBeLessThan(0.5);
        }
      }
      expect(near / acting.foci.length, `${topic}: steps he stands near`).toBeGreaterThanOrEqual(0.85);
      expect(movedTo, `${topic}: moves to a step`).toBeGreaterThanOrEqual(4);
      // He stands beside a box he walked to, on its near side, never under the plush or past the tether.
      for (const walk of acting.walks) {
        expect(walk.x1, topic).toBeGreaterThanOrEqual(g.xMin - 0.5);
        expect(walk.x1, topic).toBeLessThanOrEqual(g.xTether + 0.5);
      }
      expect(BESIDE).toBeGreaterThan(0);
    }
  });

  it('points at a step on its frame, never closer than POINT_GAP to the last point, the finger aimed at the box', () => {
    for (const {topic, acting, states} of played) {
      const strikes = acting.points.map((point) => point.frame).sort((a, b) => a - b);
      expect(strikes.length, topic).toBeGreaterThanOrEqual(10);
      for (let i = 1; i < strikes.length; i++) {
        // The subscribe and the hook's reveal may follow a point sooner: they are their own beats.
        if (strikes[i]! - strikes[i - 1]! < POINT_GAP) {
          const late = acting.points.find((point) => point.frame === strikes[i]);
          expect(late?.beat === null || late?.beat?.scene === 0, `${topic}: points at ${strikes[i - 1]} and ${strikes[i]}`).toBe(true);
        }
      }
      for (const point of acting.points) {
        const arm = states[point.frame]!.doctor.arms[point.arm];
        expect(arm.shape, `${topic} at ${point.frame}`).toBe('point');
        expect(arm.unroll.upper, `${topic} at ${point.frame}`).toBeGreaterThan(0.95);
        // The finger lies on the line from the shoulder to the box.
        const state = states[point.frame + 12]!;
        const target = state.doctor.arms[point.arm].target!;
        const shoulder = {x: state.doctor.at.x + rig.doctor.shoulder[point.arm].x * state.doctor.scale, y: state.doctor.at.y + rig.doctor.shoulder[point.arm].y * state.doctor.scale};
        const toFinger = Math.atan2(target.x - shoulder.x, target.y - shoulder.y);
        const toBox = Math.atan2(point.aim.x - shoulder.x, point.aim.y - shoulder.y);
        const off = Math.abs(Math.atan2(Math.sin(toFinger - toBox), Math.cos(toFinger - toBox)));
        // A box straight above him is pointed at with the hand up beside his head, turned out only as far as clears it.
        const head = {x: state.doctor.at.x + rig.doctor.head.x * state.doctor.scale, y: state.doctor.at.y + rig.doctor.head.y * state.doctor.scale};
        const clearOfHead = Math.hypot(target.x - head.x, target.y - head.y) >= (rig.doctor.head.r + 8.5) * state.doctor.scale;
        expect(off < (14 * Math.PI) / 180 || (off < (40 * Math.PI) / 180 && clearOfHead), `${topic} at ${point.frame}: ${((off * 180) / Math.PI).toFixed(1)} degrees off`).toBe(true);
      }
    }
  });

  it('keeps his hands clear of his face: no hand comes within 60 rig units of its middle', () => {
    for (const {topic, states} of played) {
      for (const state of states) {
        const d = state.doctor;
        const face = {x: d.at.x + rig.doctor.eyes.x * d.scale, y: d.at.y + rig.doctor.eyes.y * d.scale};
        for (const side of ['L', 'R'] as const) {
          const arm = d.arms[side];
          if (!arm.target || arm.unroll.upper < 0.5) continue;
          expect(Math.hypot(arm.target.x - face.x, arm.target.y - face.y), `${topic} at ${state.frame}, ${side} hand`).toBeGreaterThanOrEqual(60 * d.scale);
        }
      }
    }
  });

  it('keeps his mouth shut outside speech, and moves it with the words', () => {
    for (const {topic, acting, states} of played) {
      let open = 0;
      for (const state of states) {
        const lips = mouthAt(acting.mouth, state.frame);
        const mouth = state.doctor.face.mouth;
        if (!lips.talking && lips.word === null) {
          expect(mouth.open, `${topic} at ${state.frame}`).toBe(0);
          expect(['closed', 'smile'], `${topic} at ${state.frame}`).toContain(mouth.shape);
        } else if (mouth.open > 0.15) open++;
        // Every open mouth is the lip sync's, exactly.
        if (mouth.shape !== 'smile') expect(mouth, `${topic} at ${state.frame}`).toEqual({shape: lips.shape, open: lips.open});
      }
      expect(open / states.length, topic).toBeGreaterThan(0.3);
    }
  });

  it('closes his eyes only in blinks of six frames at most, never on the first frame or the last twenty', () => {
    for (const {topic, states} of played) {
      let run = 0;
      for (const state of states) {
        run = state.doctor.face.blink > 0 ? run + 1 : 0;
        expect(run, `${topic} at ${state.frame}`).toBeLessThanOrEqual(6);
        expect(state.plush.face.eyes, topic).toBe('open');
        // The faces that close the eyes from below are held well short of it.
        const e = state.doctor.face.expression;
        expect((e.joy ?? 0) + (e.content ?? 0), `${topic} at ${state.frame}`).toBeLessThanOrEqual(0.6 + 1e-9);
      }
      expect(states[0]!.doctor.face.blink).toBe(0);
      for (const state of states.slice(-20)) expect(state.doctor.face.blink, `${topic} at ${state.frame}`).toBe(0);
    }
  });

  it('plants his feet: a sole on the floor does not slide, a hand moves at most 80 px a frame', () => {
    for (const {topic, states} of played) {
      for (let frame = 1; frame < states.length; frame++) {
        const before = states[frame - 1]!.doctor;
        const now = states[frame]!.doctor;
        for (const side of ['L', 'R'] as const) {
          if (before.legs[side].planted && now.legs[side].planted) expect(Math.abs(now.legs[side].sole.x - before.legs[side].sole.x), `${topic} at ${frame}`).toBeLessThanOrEqual(1);
          const a = before.arms[side].target;
          const b = now.arms[side].target;
          if (a && b) expect(Math.hypot(b.x - a.x, b.y - a.y), `${topic} at ${frame}`).toBeLessThanOrEqual(80);
        }
        expect(Math.abs(now.at.x - before.at.x), `${topic} at ${frame}`).toBeLessThanOrEqual(7.5);
      }
    }
  });

  it('never strays from his plush: the gap between them stays within the tether', () => {
    for (const {topic, acting, states} of played) {
      const g = acting.geometry;
      for (const state of states) {
        const gap = state.doctor.at.x - g.width.doctor / 2 - (state.plush.at.x + g.width.plush / 2);
        expect(gap, `${topic} at ${state.frame}`).toBeLessThanOrEqual(TETHER + 0.5);
      }
    }
  });

  it('holds every pose at least HOLD frames before the same figure\'s next big move, one big move at a time', () => {
    for (const {topic, acting} of played) {
      for (const who of ['doctor', 'plush'] as const) {
        // A held pose is not a move; the parts of one phrase (a walk into its point, a tap into its thumbs-up) flow into each other.
        const moves = acting.big.filter((move) => move.who === who && !move.what.endsWith('hold'));
        for (let i = 0; i < moves.length; i++) {
          for (let j = i + 1; j < moves.length; j++) {
            const a = moves[i]!;
            const b = moves[j]!;
            if (b.from >= a.to + HOLD) break;
            if (a.group !== undefined && a.group === b.group) continue;
            expect.soft(b.from - a.to, `${topic}: ${who} ${a.what} (${a.from}-${a.to}) then ${b.what} (${b.from}-${b.to})`).toBeGreaterThanOrEqual(HOLD);
          }
        }
      }
    }
  });

  it('opens whole and still, and ends on an open-eyed wave after the hug', () => {
    for (const {topic, acting, states} of played) {
      const first = states[0]!;
      expect(first.doctor.face.blink).toBe(0);
      expect(first.doctor.face.mouth.open).toBe(0);
      expect(Math.abs(first.doctor.at.x - acting.geometry.homeX)).toBeLessThan(0.5);
      const last = states[states.length - 1]!;
      expect(last.doctor.face.blink, topic).toBe(0);
      expect(last.doctor.arms.R.shape, topic).toBe('wave');
      expect(acting.hug.length, topic).toBe(1);
      expect(acting.hug[0]![1], topic).toBeLessThan(states.length - 20);
      expect(last.order, topic).toBe('plush-behind');
    }
  });

  it('builds its plan of a whole video in well under a second and draws a frame in about a millisecond', () => {
    const {plan} = played[0]!;
    const fresh = {...plan};
    const started = performance.now();
    actingFor(fresh, rig);
    expect(performance.now() - started).toBeLessThan(1000);
    const drawn = performance.now();
    for (let frame = 0; frame < 300; frame++) castAt(fresh, rig, frame);
    expect((performance.now() - drawn) / 300).toBeLessThan(5);
  });
});
});

describe('the cast engine source', () => {
  it('reads no clock, no randomness and no Node API, and sets no filter', () => {
    const files = fs.readdirSync('src/video/cast', {recursive: true, encoding: 'utf8'}).filter((name) => /\.tsx?$/.test(name));
    expect(files.length).toBeGreaterThan(6);
    for (const name of files) {
      const source = fs.readFileSync(path.join('src/video/cast', name), 'utf8');
      for (const banned of [/Math\.random/, /\bDate\b/, /setTimeout|setInterval|requestAnimationFrame/, /performance\.now/, /from ['"]node:/, /\brequire\(/, /\bprocess\./, /filter\s*[:=]|<filter|feGaussianBlur|blur\(/]) {
        expect(banned.test(source), `${name}: ${banned}`).toBe(false);
      }
    }
  });
});
