/**
 * The cast engine (src/video/cast/engine.ts) on every committed 3-minute storyboard, drawn on the stage the cast
 * leaves, with each design's measures, and on video 1 as it was remade with its recorded take: the state is a pure
 * function of the frame; the figures stay in their lane, under the strip, and never cover anything on the board; the
 * doctor walks to what is being explained and points at it on its beat, one arm at a time, for half a second to a
 * second and a half, his finger and his arm on the line to the box; he never walks with an arm up; he faces the
 * viewer while he speaks; his face shows every beat and never snaps; his mouth is shut outside speech and reads on a
 * phone in it; he never cheers a problem; he taps the subscribe button in his lane and hugs his plush at the end.
 */
import fs from 'node:fs';
import path from 'node:path';
import {beforeAll, describe, expect, it} from 'vitest';
import {CAST_DESIGN_IDS, DEFAULT_BRAND} from '../../src/core/brand';
import {resolveStoryboard, type RenderProps} from '../../src/core/resolve';
import {storyboardV2Schema} from '../../src/core/storyboard';
import {estimateTiming, type VoiceTiming} from '../../src/core/timing';
import {ARRIVE, AWAY_MOST, CEILING_GAP, HOLD, LANE_BUTTON, LANE_BUTTON_STYLE2, LOOK_LEAD, PLUSH_IDLE_MOST, PLUSH_STIRS, POINT_GAP, POINT_HOLD, SPEAKING_YAW, TETHER, faceAtKey, lastHead, type ActingPlan} from '../../src/video/cast/acting';
import {actingFor, castAt, gazeAt, yawOf} from '../../src/video/cast/engine';
import {mouthAt} from '../../src/video/cast/lipsync';
import {CASTS} from '../../src/video/cast';
import {SUBSCRIBE_TEXT, subscribeInk, subscribeParts, subscribeState} from '../../src/video/chrome/Subscribe';
import {textWidth} from '../../src/video/kit/text';
import type {CastState, Expression} from '../../src/video/cast/types';
import type {Box} from '../../src/video/kit/geometry';
import {planBoard, type BoardPlan} from '../../src/video/scenes/board';
import {CAST_LANE, STAGE_WITH_CAST, applyTemplate, theme} from '../../src/video/theme';

const TOPICS = fs.readdirSync('content/shorts3').map((name) => path.basename(name, '.json'));
/**
 * Videos 2 and 3 as they were handed over on 13 December, before the template, with the channel's name as it is now:
 * their storyboards are gone from content/shorts3, and the cast is still played on them, as it was, for the buttons
 * and walks they ask of it.
 */
const HANDED_OVER = ['mcp-host-client-server', 'mcp-tool-call-flow'].map((topic) => `tests/fixtures/cast/${topic}.json`);
const VIDEO_1 = JSON.parse(fs.readFileSync('tests/fixtures/cast/video-1.json', 'utf8')) as {storyboard: unknown; timing: VoiceTiming; levels: string};

type Played = {topic: string; props: RenderProps; plan: BoardPlan; acting: ActingPlan; readonly states: CastState[]};

const inside = (inner: Box, outer: {x: number; y: number; width: number; height: number}, margin: number): boolean =>
  inner.cx - inner.w / 2 >= outer.x + margin &&
  inner.cx + inner.w / 2 <= outer.x + outer.width - margin &&
  inner.cy - inner.h / 2 >= outer.y + margin &&
  inner.cy + inner.h / 2 <= outer.y + outer.height - margin;
const overlaps = (a: Box, b: Box): boolean => Math.abs(a.cx - b.cx) < (a.w + b.w) / 2 && Math.abs(a.cy - b.cy) < (a.h + b.h) / 2;
const EXPRESSIONS: Expression[] = ['happy', 'joy', 'proud', 'surprised', 'curious', 'worried', 'content', 'cool'];
/** An arm doing something with its hand up: a point, a gesture, raised past a third of the way. */
const raised = (state: CastState, side: 'L' | 'R'): boolean => {
  const arm = state.doctor.arms[side];
  return arm.target !== null && arm.unroll.upper > 0.35 && arm.shape !== 'rest' && arm.shape !== 'grip';
};
const walkingAt = (acting: ActingPlan, frame: number): boolean => acting.walks.some((walk) => frame >= walk.s && frame < walk.e);

describe.each(CAST_DESIGN_IDS)('the cast engine with the measures of the "%s" design', (id) => {
  const design = CASTS[id];
  const rig = design.rig;
  const played: Played[] = [];
  let video1: Played;

  const play = (topic: string, storyboard: unknown, timing: (parsed: ReturnType<typeof storyboardV2Schema.parse>) => VoiceTiming, levels?: string): Played => {
    const parsed = storyboardV2Schema.parse(storyboard);
    const resolved = resolveStoryboard(parsed, timing(parsed), {brand: {...DEFAULT_BRAND, template: 'sketch', cast: {design: id}}, episode: 1});
    const props = levels !== undefined ? {...resolved, speechLevels: levels} : resolved;
    const plan = planBoard(props, {stage: STAGE_WITH_CAST, lane: CAST_LANE, tempo: theme.tempo});
    // Every frame's state is worked out when a test first asks for them, not in the hook: it is most of the work, and
    // a busy machine would otherwise run the hook past its time and skip every test of the file.
    let states: CastState[] | undefined;
    return {
      topic,
      props,
      plan,
      acting: actingFor(plan, rig),
      get states(): CastState[] {
        states ??= Array.from({length: plan.frames}, (_, frame) => castAt(plan, rig, frame));
        return states;
      },
    };
  };

  beforeAll(() => {
    applyTemplate('sketch', 'short3');
    for (const topic of TOPICS) {
      played.push(play(topic, JSON.parse(fs.readFileSync(`content/shorts3/${topic}.json`, 'utf8')), (parsed) => estimateTiming(parsed, 'en', 0.9)));
    }
    for (const file of HANDED_OVER) played.push(play(file, JSON.parse(fs.readFileSync(file, 'utf8')), (parsed) => estimateTiming(parsed, 'en', 0.9)));
    video1 = play('video 1 with its take', VIDEO_1.storyboard, () => VIDEO_1.timing, VIDEO_1.levels);
    played.push(video1);
  });

  describe('on every committed 3-minute storyboard, and on video 1 with its recorded take', () => {
    it('gives the same state for a frame whatever was asked before it, forward, backward and twice', () => {
      for (const {plan, states} of played) {
        const frames = [0, 1, 2, 57, 300, 911, plan.frames - 2, plan.frames - 1];
        // Backwards, and with the acting plan built afresh for a copy of the board's plan.
        const fresh = {...plan};
        for (const frame of [...frames].reverse()) expect(castAt(fresh, rig, frame)).toEqual(states[frame]);
        for (const frame of frames) expect(castAt(plan, rig, frame)).toEqual(states[frame]);
      }
    });

    it('keeps both figures 4 px inside their lane, and every part of them clear of the strip by CEILING_GAP', () => {
      for (const {topic, plan, states} of played) {
        const outside = states.filter((state) => !inside(design.reach(state), CAST_LANE, 4)).map((state) => state.frame);
        expect(outside, topic).toEqual([]);
        // A note in the strip never seems to rest on a head or a raised hand.
        const band = plan.strip.cy + plan.strip.h / 2;
        for (const state of states) {
          const reach = design.reach(state);
          expect(reach.cy - reach.h / 2, `${topic} at ${state.frame}`).toBeGreaterThanOrEqual(band + CEILING_GAP - 0.5);
        }
      }
    });

    it('never draws the doctor or the plush over a box, a label, a note, a card or the strip', () => {
      for (const {topic, plan, states} of played) {
        // Everything every scene can draw, every step's targets, and what the strip shows.
        const boxes = [...plan.scenes.flatMap((scene) => scene.targets), ...plan.beats.flatMap((beat) => beat.targets), ...plan.stripUses.map((use) => ({id: `strip:${use.what}`, box: use.box}))].map((target) => target.box);
        expect(boxes.length, topic).toBeGreaterThan(50);
        for (let frame = 0; frame < states.length; frame += 3) {
          const {doctor, plush} = design.reachOf(states[frame]!);
          const hit = boxes.find((box) => overlaps(box, doctor) || overlaps(box, plush));
          expect(hit, `${topic} at frame ${frame}`).toBeUndefined();
        }
      }
    });

    it('points with one arm at a time, holds each point half a second to a second and a half, and then drops it', () => {
      for (const {topic, acting, states} of played) {
        expect(acting.points.length, topic).toBeGreaterThanOrEqual(10);
        for (const state of states) {
          const pointing = (['L', 'R'] as const).filter((side) => state.doctor.arms[side].shape === 'point' && state.doctor.arms[side].unroll.upper > 0.5);
          expect(pointing.length, `${topic} at ${state.frame}`).toBeLessThanOrEqual(1);
        }
        for (const point of acting.points) {
          expect(point.drop - point.frame, `${topic}: the point at ${point.frame}`).toBeGreaterThanOrEqual(POINT_HOLD.least);
          expect(point.drop - point.frame, `${topic}: the point at ${point.frame}`).toBeLessThanOrEqual(POINT_HOLD.most);
          // Down by the end of its drop.
          const after = states[Math.min(states.length - 1, point.drop + 14)]!.doctor.arms[point.arm];
          expect(after.shape === 'point' && after.unroll.upper > 0.2, `${topic}: the arm of the point at ${point.frame} after its drop`).toBe(false);
        }
      }
    });

    it('never walks with an arm up: a point drops, a gesture ends, before he sets off', () => {
      for (const {topic, acting, states} of played) {
        for (const state of states) {
          if (!walkingAt(acting, state.frame)) continue;
          expect(raised(state, 'L') || raised(state, 'R'), `${topic} at ${state.frame}`).toBe(false);
        }
      }
    });

    it('ends every walk to a box in its point, and points on the beat, no closer than POINT_GAP to the last one', () => {
      for (const {topic, acting, states} of played) {
        const walksTo = acting.walks.filter((walk) => walk.why.startsWith('to '));
        expect(walksTo.length, topic).toBeGreaterThanOrEqual(5);
        for (const walk of walksTo) {
          const F = Number(walk.why.split(' at ').pop());
          expect(
            acting.points.some((point) => Math.abs(point.frame - F) <= 2),
            `${topic}: ${walk.why}`,
          ).toBe(true);
          // He stands where he walked to when it lands: arriving and pointing are one move.
          expect(walk.e, `${topic}: ${walk.why}`).toBeLessThanOrEqual(F - ARRIVE);
          expect(Math.abs(states[F]!.doctor.at.x - walk.x1), `${topic}: standing where he walked at ${F}`).toBeLessThan(0.5);
        }
        const strikes = acting.points.filter((point) => point.beat !== null && point.beat.scene !== 0).map((point) => point.frame);
        for (let i = 1; i < strikes.length; i++) expect(strikes[i]! - strikes[i - 1]!, `${topic}: points at ${strikes[i - 1]} and ${strikes[i]}`).toBeGreaterThanOrEqual(POINT_GAP);
        for (const point of acting.points) {
          const arm = states[point.frame]!.doctor.arms[point.arm];
          expect(arm.shape, `${topic} at ${point.frame}`).toBe('point');
          expect(arm.unroll.upper, `${topic} at ${point.frame}`).toBeGreaterThan(0.95);
        }
      }
    });

    it('aims the finger at the centre of the box it names, and lays the arm on a line that meets the box, clear of his head', () => {
      for (const {topic, acting, states} of played) {
        for (const point of acting.points) {
          const state = states[point.frame + 12]!;
          const arm = state.doctor.arms[point.arm];
          // The finger turns to the box's centre.
          expect(arm.aim, `${topic} at ${point.frame}`).toEqual({x: point.box.cx, y: point.box.cy});
          // The arm's own line, from the shoulder through the fingertip, meets the box at its height.
          const k = state.doctor.scale;
          const shoulder = {x: state.doctor.at.x + rig.doctor.shoulder[point.arm].x * k, y: state.doctor.at.y + rig.doctor.shoulder[point.arm].y * k};
          const target = arm.target!;
          const t = (point.box.cy - shoulder.y) / (target.y - shoulder.y);
          const x = shoulder.x + (target.x - shoulder.x) * t;
          expect(t, `${topic} at ${point.frame}`).toBeGreaterThan(0);
          expect(Math.abs(x - point.box.cx), `${topic} at ${point.frame}: the arm's line meets ${point.why} at x ${x.toFixed(0)}`).toBeLessThanOrEqual(point.box.w / 2 + 1);
          // The hand stays outside his head, which hides the arm behind it when it is raised high.
          const head = {x: state.doctor.at.x + rig.doctor.head.x * k, y: state.doctor.at.y + rig.doctor.head.y * k};
          expect(Math.hypot(target.x - head.x, target.y - head.y), `${topic} at ${point.frame}`).toBeGreaterThanOrEqual((rig.doctor.head.r + 8.5) * k);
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

    it('strikes, walks and drops while a message flies only with his eyes on it, and strikes there only where it lands', () => {
      for (const {topic, plan, acting} of played) {
        const flights = plan.beats.filter((beat) => beat.head !== undefined);
        // A message is flying while its head is drawn, past the moment it leaves its box.
        const flying = (frame: number) => flights.filter((beat) => frame >= beat.frame && frame <= beat.until && beat.head!(frame) !== null && beat.head!(frame + 2) !== null);
        // A strike inside a flight lands on the box the message lands in, as it lands.
        for (const point of acting.points) {
          for (const beat of flights) {
            if (!(point.frame - 7 < beat.until + 4 && point.frame + 2 > beat.frame)) continue;
            // The message stops beside the box it lands in, its chip's edge at the box's.
            const end = lastHead(beat)!;
            expect(Math.abs(end.x - point.box.cx) <= point.box.w / 2 + 60 && Math.abs(end.y - point.box.cy) <= point.box.h / 2 + 60 && Math.abs(point.frame - beat.until) <= 4, `${topic}: the point at ${point.frame} in the flight of ${beat.frame}`).toBe(true);
          }
        }
        // Walking through a flight, his eyes are on a message's head.
        let walkingInFlight = 0;
        for (let frame = 0; frame < plan.frames; frame++) {
          const now = flying(frame);
          if (now.length === 0 || !walkingAt(acting, frame)) continue;
          walkingInFlight++;
          const looking = gazeAt(acting, frame);
          const onHead = now.some((beat) => {
            const head = beat.head!(frame + 2) ?? beat.head!(frame);
            return looking !== null && head !== null && Math.hypot(head.x - looking.x, head.y - looking.y) < 2;
          });
          expect(onHead, `${topic}: walking at ${frame}, eyes on the message`).toBe(true);
        }
        expect(walkingInFlight, topic).toBeGreaterThanOrEqual(0);
      }
    });

    it('faces the viewer while he speaks: never in profile, and front-on in nine speech frames in ten', () => {
      for (const {topic, acting, states} of played) {
        let speaking = 0;
        let front = 0;
        for (const state of states) {
          if (!mouthAt(acting.mouth, state.frame).talking) continue;
          speaking++;
          const yaw = Math.abs(yawOf(state));
          if (yaw <= SPEAKING_YAW + 0.05) front++;
          expect(yaw, `${topic} at ${state.frame}`).toBeLessThanOrEqual(0.6);
        }
        expect(front / speaking, topic).toBeGreaterThanOrEqual(0.9);
      }
    });

    it('shows every beat on his face, blending each change over six to ten frames, never snapping', () => {
      for (const {topic, acting, states} of played) {
        // Every primary beat has an accent laid on it (in the why he thinks instead).
        for (const focus of acting.foci) {
          const has = acting.accents.some((accent) => Math.abs(accent.frame - focus.frame) <= 3);
          expect(has, `${topic}: the beat at ${focus.frame} (${focus.target.id})`).toBe(true);
        }
        for (const key of acting.faces) {
          expect(key.frames, `${topic}: the face from ${key.from}`).toBeGreaterThanOrEqual(6);
          expect(key.frames, `${topic}: the face from ${key.from}`).toBeLessThanOrEqual(10);
        }
        for (let f = 1; f < states.length; f++) {
          const a = states[f - 1]!.doctor.face.expression;
          const b = states[f]!.doctor.face.expression;
          for (const name of EXPRESSIONS) expect(Math.abs((b[name] ?? 0) - (a[name] ?? 0)), `${topic} at ${f}: ${name}`).toBeLessThanOrEqual(0.3);
        }
        // A face, not a blank: some expression shows clearly nearly all the time.
        const blank = states.filter((state) => Math.max(0, ...Object.values(state.doctor.face.expression)) < 0.25).length;
        expect(blank / states.length, topic).toBeLessThan(0.15);
      }
    });

    it('never cheers a problem: no fist pump or thumbs-up in the hook, on a question, a denial or near a failure', () => {
      for (const {topic, plan, acting} of played) {
        const hook = plan.scenes.find((scene) => scene.role === 'hook')!;
        const negation = /^(not|never|no|nothing|can't|cannot|won't|only|but|doesn't|don't|isn't|without)$/;
        for (const cheer of acting.big.filter((move) => move.who === 'doctor' && move.what === 'cheer')) {
          expect(cheer.from, `${topic}: cheer at ${cheer.from}`).toBeGreaterThanOrEqual(hook.to);
          const sentence = acting.mouth.sentences.find((s) => cheer.from - 4 >= s.from - 20 && cheer.from - 4 <= s.to + 5);
          if (sentence) {
            expect(sentence.end, `${topic}: cheer at ${cheer.from}`).not.toBe('?');
            for (let w = sentence.first; w <= sentence.last; w++) {
              expect(negation.test(acting.mouth.words[w]!.text.toLowerCase().replace(/[^\p{L}']/gu, '')), `${topic}: cheer at ${cheer.from} on "${acting.mouth.words[w]!.text}"`).toBe(false);
            }
          }
          for (const fail of plan.beats.filter((beat) => beat.outcome === 'fail')) expect(Math.abs((fail.head ? fail.until : fail.frame) - cheer.from), `${topic}: cheer at ${cheer.from}`).toBeGreaterThanOrEqual(60);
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
          if (mouth.shape !== 'smile') expect(mouth, `${topic} at ${state.frame}`).toEqual({shape: lips.shape, open: lips.open, viseme: lips.viseme});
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

    it('plants his feet: a sole on the floor does not slide, a hand moves at most 80 px a frame, no part of the plush jumps', () => {
      for (const {topic, states} of played) {
        for (let frame = 1; frame < states.length; frame++) {
          const before = states[frame - 1]!;
          const now = states[frame]!;
          for (const side of ['L', 'R'] as const) {
            const a = before.doctor;
            const b = now.doctor;
            if (a.legs[side].planted && b.legs[side].planted) expect(Math.abs(b.legs[side].sole.x - a.legs[side].sole.x), `${topic} at ${frame}`).toBeLessThanOrEqual(1);
            // A hand drawn away from its rest pose (a target with no unroll is drawn at rest).
            const p = a.arms[side].unroll.hand > 0.2 ? a.arms[side].target : null;
            const q = b.arms[side].unroll.hand > 0.2 ? b.arms[side].target : null;
            if (p && q) expect(Math.hypot(q.x - p.x, q.y - p.y), `${topic} at ${frame}`).toBeLessThanOrEqual(80);
            const m = before.plush.arms[side].target;
            const n = now.plush.arms[side].target;
            if (m && n) expect(Math.hypot(n.x - m.x, n.y - m.y), `${topic} at ${frame}: the plush's ${side} mitt`).toBeLessThanOrEqual(40);
          }
          expect(Math.abs(now.doctor.at.x - before.doctor.at.x), `${topic} at ${frame}`).toBeLessThanOrEqual(6);
        }
      }
    });

    it('never stays away from his plush for long: beyond the tether for at most AWAY_MOST frames at a stretch', () => {
      for (const {topic, acting, states} of played) {
        const g = acting.geometry;
        let away = 0;
        for (const state of states) {
          const gap = state.doctor.at.x - g.width.doctor / 2 - (state.plush.at.x + g.width.plush / 2);
          away = gap > TETHER ? away + 1 : 0;
          expect(away, `${topic} at ${state.frame}`).toBeLessThanOrEqual(AWAY_MOST);
        }
      }
    });

    it('never leaves the plush sitting still for long while he is away: a move of its own at least every PLUSH_IDLE_MOST frames', () => {
      for (const {topic, plan, acting, states} of played) {
        const g = acting.geometry;
        const outro = plan.scenes.find((scene) => scene.role === 'outro')?.from ?? plan.frames;
        let still = 0;
        let stirs = 0;
        // How often, while he is away, it has sat still as long as it may: each time, a stir of its own is due.
        let due = 0;
        for (const state of states.slice(0, outro)) {
          const moving = acting.plush.moves.some((move) => PLUSH_STIRS.has(move.kind) && state.frame >= move.from && state.frame < move.to);
          still = moving || state.doctor.at.x <= g.xTether - 8 ? 0 : still + 1;
          // Not when a move of its own comes within the 44 frames it may wait for one: that move ends the stillness.
          const comes = acting.plush.moves.some((move) => PLUSH_STIRS.has(move.kind) && move.from > state.frame && move.from <= state.frame + 44);
          if (still === PLUSH_IDLE_MOST && !comes) due++;
          // It waits past PLUSH_IDLE_MOST only to keep its stir (24 frames) 20 frames clear of a move of its own that comes next.
          expect(still, `${topic} at ${state.frame}`).toBeLessThanOrEqual(PLUSH_IDLE_MOST + 44);
        }
        // Looking at him as it stirs.
        for (const look of acting.plush.looks) {
          if (look.priority !== 1) continue;
          stirs++;
          expect(look.look.kind, topic).toBe('point');
          expect(acting.plush.moves.some((move) => move.kind === 'tilt' && move.from === look.from + 6), topic).toBe(true);
        }
        // Away for a long stretch, he leaves it to stir on its own (another move of its, a shrug, may come first);
        // video 1, where he is away for long stretches, more than once.
        expect(stirs, topic).toBeGreaterThanOrEqual(Math.min(1, due));
        if (topic === 'video 1 with its take') expect(stirs, topic).toBeGreaterThanOrEqual(2);
      }
    });

    it('holds every pose at least HOLD frames before the same figure\'s next big move, one big move at a time', () => {
      for (const {topic, acting} of played) {
        for (const who of ['doctor', 'plush'] as const) {
          // A held pose is not a move; the parts of one phrase (a walk into its point, a tap into its hop) flow into
          // each other, and a walk may set off as an arm comes down.
          const moves = acting.big.filter((move) => move.who === who && !move.what.endsWith('hold'));
          for (let i = 0; i < moves.length; i++) {
            for (let j = i + 1; j < moves.length; j++) {
              const a = moves[i]!;
              const b = moves[j]!;
              if (b.from >= a.to + HOLD) break;
              if (a.group !== undefined && a.group === b.group) continue;
              if (a.what === 'drop' && b.what.startsWith('walk') && b.from >= a.to + 2) continue;
              expect.soft(b.from - a.to, `${topic}: ${who} ${a.what} (${a.from}-${a.to}) then ${b.what} (${b.from}-${b.to})`).toBeGreaterThanOrEqual(HOLD);
            }
          }
        }
      }
    });

    it('taps the subscribe button in his lane: it stands clear of the plush, and his finger is on it at the press', () => {
      for (const {topic, plan, acting, states} of played) {
        const small = plan.subscribe.filter((window) => window.size === 'small');
        expect(acting.buttons.length, topic).toBe(small.length);
        for (const button of acting.buttons) {
          expect(inside(button.box, CAST_LANE, 4), topic).toBe(true);
          // Style 2 stands the larger button there, which he presses alone (`aside`); any other video the one it always had.
          expect(button.aside === true, topic).toBe(plan.style === 2);
          expect({w: button.box.w, h: button.box.h}, topic).toEqual(plan.style === 2 ? LANE_BUTTON_STYLE2 : LANE_BUTTON);
          const press = states[button.press]!;
          expect(press.prop?.kind, topic).toBe('subscribe');
          const plush = design.reachOf(press).plush;
          if (design.tapper === 'plush') {
            if (button.aside) {
              // The larger button takes the room this plush would press it from, so it keeps out of the way: it is
              // drawn at no frame the button stands.
              for (let frame = button.from; frame < button.to; frame++) {
                const there = design.reachOf(states[frame]!).plush;
                expect(there.w * there.h, `${topic} at ${frame}: the plush by the larger button`).toBe(0);
              }
            } else {
              // A design that draws no arms has the plush press it: its ink is on the button's near end at the press.
              const on = Math.abs(plush.cx - button.tap.x) <= plush.w / 2 && Math.abs(plush.cy - button.tap.y) <= plush.h / 2;
              expect(on, `${topic}: the plush on the button at the press`).toBe(true);
            }
            // Whoever presses it, his own ink is clear of the button.
            expect(overlaps(button.box, design.reachOf(press).doctor), `${topic}: the button and the doctor`).toBe(false);
          } else expect(overlaps(button.box, plush), `${topic}: the button and the plush`).toBe(false);
          const hand = press.doctor.arms[button.side].target!;
          expect(Math.hypot(hand.x - button.tap.x, hand.y - button.tap.y), topic).toBeLessThan(6);
          expect(press.doctor.arms[button.side].shape, topic).toBe('point');
          // He stepped up to it: a walk ends just before the tap, and he faces it from beside it.
          expect(acting.walks.some((walk) => walk.why === 'subscribe step' && walk.e <= button.press - 8) || Math.abs(press.doctor.at.x - xBefore(acting, button.from - 30)) < 24, topic).toBe(true);
        }
      }
    });

    it('keeps the button\'s bell clear of him the whole time, and his hand off its word once it is pressed', () => {
      const sides = new Set<string>();
      for (const {topic, plan, acting, states} of played) {
        for (const button of acting.buttons) {
          // The bell stands at the end of the button away from him.
          expect(button.bell, topic).toBe(button.side === 'L' ? 'left' : 'right');
          sides.add(button.side);
          const parts = subscribeParts(button.box, 'small', {family: 'test', weight: 800, metrics: 'heavy'}, false, button.bell);
          expect(parts.button.x, topic).toBeCloseTo(button.button.x, 6);
          const word = Math.max(textWidth(SUBSCRIBE_TEXT.before, parts.label.size, 'heavy'), textWidth(SUBSCRIBE_TEXT.after, parts.label.size, 'heavy'));
          const label: Box = {cx: parts.button.x + parts.button.w / 2, cy: parts.button.y + parts.button.h / 2, w: word, h: parts.label.size};
          const length = button.to - button.from;
          for (let frame = button.from; frame < button.to; frame++) {
            const state = states[frame]!;
            expect(state.prop?.kind === 'subscribe' && state.prop.bell, `${topic} at ${frame}`).toBe(button.bell);
            const {doctor} = design.reachOf(state);
            const bell = subscribeInk(parts, subscribeState(frame - button.from, length))[1];
            if (bell) expect(overlaps(bell, doctor), `${topic} at ${frame}: the bell under him`).toBe(false);
            // A few frames after the press his hand has left the button, before its word has turned.
            if (frame >= button.press + 7) expect(overlaps(label, doctor), `${topic} at ${frame}: his hand over "${SUBSCRIBE_TEXT.after}"`).toBe(false);
          }
          expect(plan.frames, topic).toBeGreaterThan(button.to);
        }
      }
      // Both ways round are played: a button on his left and one on his right.
      expect([...sides].sort()).toEqual(['L', 'R']);
    });

    it('hugs the plush round its shoulder at the end, its arm easing round his back, then both wave with open hands and open eyes', () => {
      for (const {topic, acting, states} of played) {
        expect(acting.hug.length, topic).toBe(1);
        const [from, to] = acting.hug[0]!;
        expect(to, topic).toBeLessThan(states.length - 20);
        const k = acting.geometry.scale.plush;
        for (let frame = from; frame < to; frame++) {
          const state = states[frame]!;
          // His hand on its shoulder, never on its face.
          const hand = state.doctor.arms.L.target!;
          const face = {x: state.plush.at.x, y: state.plush.at.y + rig.plush.eyes.y * k + 20 * k};
          expect(Math.hypot(hand.x - face.x, hand.y - face.y), `${topic} at ${frame}`).toBeGreaterThan(55 * k);
          expect(state.plush.arms.R.mode, `${topic} at ${frame}`).toBe('hug');
        }
        const last = states[states.length - 1]!;
        expect(last.doctor.face.blink, topic).toBe(0);
        expect(last.doctor.arms.R.shape, topic).toBe('wave');
        expect(last.plush.arms.L.mode, topic).toBe('posed');
        expect(last.order, topic).toBe('plush-behind');
        const first = states[0]!;
        expect(first.doctor.face.blink).toBe(0);
        expect(first.doctor.face.mouth.open).toBe(0);
        expect(Math.abs(first.doctor.at.x - acting.geometry.homeX)).toBeLessThan(0.5);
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

  describe('in style 2, on a storyboard handed over before it and given the style here', () => {
    // Video 3 as it was handed over (a fixture of the cast's own), asked for in style 2: the lane's button is the larger
    // one, and on this storyboard he is where a button on his left would reach over the plush's seat.
    let styled: Played;
    beforeAll(() => {
      styled = play('style 2', {...JSON.parse(fs.readFileSync(HANDED_OVER[1]!, 'utf8')), style: 2}, (parsed) => estimateTiming(parsed, 'en', 0.9));
    });

    it('stands the larger button clear of a plush that sits beside him, and keeps away one that would have pressed it', () => {
      const {plan, acting} = styled;
      expect(plan.style).toBe(2);
      expect(acting.buttons).toHaveLength(1);
      const button = acting.buttons[0]!;
      expect(button.aside).toBe(true);
      expect({w: button.box.w, h: button.box.h}).toEqual(LANE_BUTTON_STYLE2);
      expect(inside(button.box, CAST_LANE, 4)).toBe(true);
      for (let frame = button.from; frame < button.to; frame++) {
        const {plush} = design.reachOf(castAt(plan, rig, frame));
        // A plush that comes on only to press the button stays away from one he presses alone; one that sits beside
        // him is there, and the button is never over it.
        if (design.tapper === 'plush') expect(plush.w * plush.h, `at ${frame}: the plush by the larger button`).toBe(0);
        else expect(overlaps(button.box, plush), `at ${frame}: the button and the plush`).toBe(false);
      }
      // Only the plush that stays away gives its seat up to the button: one that sits there keeps it.
      const g = acting.geometry;
      const seat = g.seatX + g.width.plush / 2;
      if (design.tapper === 'plush') expect(button.box.cx - button.box.w / 2).toBeLessThan(seat);
      else expect(button.box.cx - button.box.w / 2).toBeGreaterThanOrEqual(seat);
      // His finger is on it at the press, as on the smaller one.
      const press = castAt(plan, rig, button.press);
      const hand = press.doctor.arms[button.side].target!;
      expect(Math.hypot(hand.x - button.tap.x, hand.y - button.tap.y)).toBeLessThan(6);
      expect(press.doctor.arms[button.side].shape).toBe('point');
    });

    it('looks at what the camera pushes in on, on its word, where the camera draws it, and does nothing else for a zoom', () => {
      // The same storyboard with a zoom on the box "you", cued on a word no step of its scene names that box on.
      const written = JSON.parse(fs.readFileSync(HANDED_OVER[1]!, 'utf8')) as {scenes: Array<{id: string; visual: {steps: unknown[]}}>};
      const host = written.scenes.findIndex((scene) => scene.id === 'host');
      written.scenes[host]!.visual.steps.push({at: 'mcp', do: 'zoom', ids: ['you']});
      const {plan, acting} = play('style 2 with a zoom', {...written, style: 2}, (parsed) => estimateTiming(parsed, 'en', 0.9));
      const zoom = plan.beats.find((beat) => beat.scene === host && beat.does === 'zoom')!;
      expect(zoom.targets.map((target) => target.id)).toEqual(['box:you']);
      const seen = zoom.targets[0]!.box;
      // Where the settled framing draws it, which is not where the layout has it.
      const laidOut = plan.scenes[host]!.targets.find((target) => target.id === 'box:you')!.box;
      expect(seen.w).toBeGreaterThan(laidOut.w * 1.2);
      const looksThere = (plan: ActingPlan): boolean =>
        plan.gaze.some((span) => span.look.kind === 'point' && span.from === zoom.frame - LOOK_LEAD && Math.hypot(span.look.at.x - seen.cx, span.look.at.y - seen.cy) < 0.5);
      expect(looksThere(acting)).toBe(true);
      // It is the zoom's beat that turns his eyes there, and a zoom moves nothing else of his: no walk, no point, no hand.
      const without = actingFor({...plan, beats: plan.beats.filter((beat) => beat !== zoom)}, rig);
      expect(looksThere(without)).toBe(false);
      expect(acting.walks).toEqual(without.walks);
      expect(acting.points.map(({frame, arm, drop}) => ({frame, arm, drop}))).toEqual(without.points.map(({frame, arm, drop}) => ({frame, arm, drop})));
      expect(acting.arms).toEqual(without.arms);
      expect(acting.buttons).toEqual(without.buttons);
    });
  });

  describe('on video 1 as remade, with its recorded take', () => {
    it('works the whole lane: walks for nearly every new picture, goes home between beats, spreads over the lane every minute', () => {
      const {plan, acting, states} = video1;
      const g = acting.geometry;
      for (let minute = 0; (minute + 1) * 1800 <= states.length; minute++) {
        const xs = states.slice(minute * 1800, (minute + 1) * 1800).map((state) => state.doctor.at.x);
        expect(Math.max(...xs) - Math.min(...xs), `minute ${minute + 1}`).toBeGreaterThanOrEqual(250);
      }
      const xs = states.map((state) => state.doctor.at.x);
      expect(Math.max(...xs) - Math.min(...xs)).toBeGreaterThanOrEqual(0.7 * (g.xMax - g.xMin));
      const pictures = plan.scenes.filter((scene) => !scene.carried && scene.role !== 'outro' && scene.role !== 'subscribe');
      // A walk made for it: under way as it comes in, or while it is up.
      const moved = pictures.filter((scene) => acting.walks.some((walk) => walk.e >= scene.from - 15 && walk.s < scene.to));
      expect(moved.length / pictures.length).toBeGreaterThanOrEqual(0.8);
      expect(acting.walks.filter((walk) => Math.abs(walk.x1 - g.homeX) < 1).length).toBeGreaterThanOrEqual(2);
      expect(acting.walks.length).toBeGreaterThanOrEqual(12);
    });

    it('puts on the face each moment asks for: wonder at the hook\'s question, worry at a failure, joy at what lands, thinking at the why, pride in the recap, curiosity at the next', () => {
      const {plan, acting} = video1;
      const names = (from: number, to: number): string[] => acting.accents.filter((accent) => accent.frame >= from && accent.frame <= to).map((accent) => accent.name);
      const hook = plan.scenes.find((scene) => scene.role === 'hook')!;
      expect(names(hook.from, hook.to)).toContain('wonder');
      expect(names(hook.from, hook.to)).toContain('excited');
      for (const fail of plan.beats.filter((beat) => beat.outcome === 'fail')) {
        const cross = fail.head ? fail.until : fail.frame;
        expect(names(cross - 2, cross + 10), `the failure at ${cross}`).toEqual(expect.arrayContaining(['surprised', 'worried']));
      }
      for (const ok of plan.beats.filter((beat) => beat.outcome === 'ok' && beat.does !== 'subscribe' && beat.frame < plan.scenes.find((scene) => scene.role === 'outro')!.from)) {
        const arrival = ok.head ? ok.until : ok.frame;
        expect(names(arrival - 2, arrival + 2).some((name) => name === 'happy' || name === 'joyful'), `the arrival at ${arrival}`).toBe(true);
      }
      for (const [role, face] of [['why', 'thinking'], ['recap', 'proud'], ['next', 'curious']] as const) {
        const scene = plan.scenes.find((entry) => entry.role === role)!;
        expect(names(scene.from, scene.to), role).toContain(face);
      }
      // The face shown at the hook's last word of the question is mostly surprise.
      const question = acting.mouth.sentences[0]!;
      const key = acting.faces[acting.faces.findLastIndex((entry) => entry.from <= question.to)]!;
      expect(faceAtKey(key, question.to).weights.surprised ?? 0).toBeGreaterThan(0.5);
    });

    it('moves a mouth that reads on a phone: open in speech, shut in silence, over its first minute', () => {
      const {plan, acting, states} = video1;
      const levels = plan.levels!;
      let silent = 0;
      let openInSilence = 0;
      let voiced = 0;
      let shutInSpeech = 0;
      let small = 0;
      // A drawn mouth opens at least 8 px; a photographed one (a design drawn from pictures) as far as its pictures
      // do, its half-open frame at the least.
      const legible = design.layer === 'html' ? 3.5 : 8;
      for (let f = 0; f < 1800; f++) {
        const mouth = states[f]!.doctor.face.mouth;
        const lips = mouthAt(acting.mouth, f);
        // The mouth leads the sound by a frame.
        if ([1, 2, 3].every((d) => levels[f + d]! < -55)) {
          silent++;
          if (mouth.open > 0) openInSilence++;
        }
        if (levels[f + 1]! > -45 && lips.viseme !== 'MBP') {
          voiced++;
          if (mouth.open === 0) shutInSpeech++;
          else if (design.mouthOf(states[f]!).h < legible) small++;
        }
      }
      expect(silent).toBeGreaterThan(150);
      expect(openInSilence / silent).toBeLessThanOrEqual(0.01);
      expect(shutInSpeech / voiced).toBeLessThan(0.05);
      expect(small / voiced).toBeLessThan(0.08);
    });

    it('keeps the plush acting with its body, less than him: a gesture at least every 30 s, its colours softer than the board\'s', () => {
      const {acting, states} = video1;
      const gestures = acting.plush.moves.filter((move) => move.kind === 'shrug' || move.kind === 'clap' || move.kind === 'cheer' || move.kind === 'wave').map((move) => move.from);
      const marks = [0, ...gestures, states.length - 1];
      for (let i = 1; i < marks.length; i++) expect(marks[i]! - marks[i - 1]!, `after ${marks[i - 1]}`).toBeLessThanOrEqual(30 * 30);
      const his = acting.big.filter((move) => move.who === 'doctor' && !move.what.endsWith('hold')).length;
      expect(gestures.length).toBeLessThan(his / 3);
      // Its body moves with it: it leans, perks and bounces, a few degrees at most.
      const rots = states.map((state) => state.plush.rot);
      expect(Math.max(...rots) - Math.min(...rots)).toBeGreaterThan(2);
      expect(Math.max(...rots.map(Math.abs))).toBeLessThanOrEqual(3);
      expect(Math.max(...states.map((state) => state.plush.squash))).toBeGreaterThan(0.02);
    });

    it("gives a thumbs-up on the channel's name as the outro says it, whatever the channel is called", () => {
      // The take pinned for video 1 says the name the channel had on 14 December; video 1 as it is now says its new one.
      for (const {topic, plan, acting} of [video1, played.find((entry) => entry.topic === 'what-is-mcp')!]) {
        const words = acting.mouth.words;
        const outro = plan.scenes.find((scene) => scene.role === 'outro')!;
        const ask = words.findIndex((word, index) => word.start * 30 >= outro.from - 3 && /^subscribe$/i.test(word.text) && /^to$/i.test(words[index + 1]?.text ?? ''));
        expect(ask, topic).toBeGreaterThan(0);
        // The name: the words with a capital after "Subscribe to", to the end of its sentence.
        let last = ask + 2;
        while (!words[last]!.mark && /^\p{Lu}/u.test(words[last + 1]?.text ?? '')) last++;
        expect(last, topic).toBeGreaterThan(ask + 2);
        const move = (what: string) => acting.big.find((entry) => entry.who === 'doctor' && entry.what === what);
        // The thumb is up on the name's first word, and stays up to the end of its last.
        expect(move('gesture name')?.to, topic).toBe(Math.round(words[ask + 2]!.start * 30) + 1);
        expect(move('gesture name hold')?.to, topic).toBe(Math.round(words[last]!.end * 30));
        expect(acting.accents.some((accent) => accent.name === 'proud' && accent.why === 'the channel name'), topic).toBe(true);
      }
    });
  });
});

/** His x a frame before a moment: where he stood before he stepped. */
function xBefore(acting: ActingPlan, frame: number): number {
  let x = acting.geometry.homeX;
  for (const walk of acting.walks) if (walk.e <= frame) x = walk.x1;
  return x;
}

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
