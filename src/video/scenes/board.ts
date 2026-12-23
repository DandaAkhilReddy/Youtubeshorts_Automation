/**
 * What the board of a Short shows, as data for the channel's cast: every scene with its role and its span, every step
 * as a beat (the video frame it happens at, the rectangles it names, the head of a travelling message, how it lands),
 * and when the strip under the stage shows something.
 *
 * It is made from the same pieces the scenes are drawn with: the board's schedule (schedule.ts), each scene as it is
 * played (play.ts), each picture's layout, and its state function where a message's flight is needed. So the cast
 * points where the boxes are drawn, at the frames they are drawn at.
 *
 * `planBoard` lays everything out once, for a whole video: the cast's engine reads only the plan, and a renderer
 * builds it in a `useMemo` from the props, as it builds the scenes' runs. `boardAt` is the exact view at one frame,
 * for tests and debugging: it plays the state functions and is not cheap.
 *
 * Pure: no React, no Node APIs.
 */
import {isBigWord, keyOf, withEnds} from '../../core/build';
import {countFigure, type AnyResolvedVisual, type RenderProps, type ResolvedAgenda, type ResolvedCode, type ResolvedDiagram, type ResolvedLog, type ResolvedRecap, type ResolvedRing, type ResolvedSequence, type SubscribeWindow} from '../../core/resolve';
import type {ColorName, SceneRole} from '../../core/storyboard';
import type {TimedWord} from '../../core/timing';
import {decodeLevels} from '../cast/lipsync';
import {HOOK_FRAMES} from '../chrome/Hook';
import {subscribeBox, tapFrame} from '../chrome/Subscribe';
import {clamp01, cssEase} from '../kit/anim';
import {badgeBox} from '../kit/card';
import {onCircle, pointOn, reverseCurve, type Box, type Curve, type Point} from '../kit/geometry';
import type {Tempo} from '../templates';
import {STRIP_REACH, calloutCentre, type Rect} from '../theme';
import {layoutCards, secondOf} from './cards/layout';
import {SWEEP_FRAMES, TICK_FRAMES, WRITE_AFTER, WRITE_FRAMES} from './cards/state';
import {bandBox, layoutCode} from './code/layout';
import {LINE_STAGGER, spanOf} from './code/state';
import {CAMERA, cameraAt, cameraBounds, cameraPlan, heldBox, heldPoint, type CameraBounds} from './diagram/camera';
import {MAX_DATA_ROWS, bigWordPlace, dataRowBox, hopLengths, layoutDiagram, nearNoteBox, noteBox, type DiagramLayout, curveBetween} from './diagram/layout';
import {computeDiagramState, countValue, edgeKey, type DiagramStateOptions} from './diagram/state';
import {boundaryX, cellCentre, layoutLog} from './log/layout';
import {HOP_FRAMES as LOG_HOP_FRAMES} from './log/state';
import {playScene} from './play';
import {layoutRing} from './ring/layout';
import {clockwise} from './ring/state';
import {coveredFrom, shortSchedule} from './schedule';
import {layoutSequence, orderMessages} from './sequence/layout';
import {computeSequenceState, messageTimings} from './sequence/state';
import {CARRY_FRAMES, DISSOLVE_FRAMES, EXIT_FRAMES, coveredFade, sceneFade} from './transition';

/** A thing on the board that can be looked at or pointed at, where the layout puts it, in px of the 1080x1920 frame. */
export type Target = {
  /**
   * Stable within its scene: "box:db", "arrow:chat>db", "group:host", "badge:db", "row:db:0", "note:12" (the step it
   * is listed as), "actor:client", "pill:3", "node:a", "key:k1", "arc:4", "lane:a", "cell:a:3", "commit", "pointer:b",
   * "card:2", "tick:2", "second:2", "line:4", "band", "strip:hook", "strip:note", "strip:subscribe", "card:subscribe".
   */
  id: string;
  kind: TargetKind;
  /** Its rectangle at rest (no swell, no bounce), as the layout placed it: what the lint checked. */
  box: Box;
};

export type TargetKind =
  | 'box'
  | 'group'
  | 'arrow'
  | 'badge'
  | 'row'
  | 'note'
  | 'actor'
  | 'pill'
  | 'node'
  | 'key'
  | 'arc'
  | 'lane'
  | 'cell'
  | 'commit'
  | 'pointer'
  | 'card'
  | 'tick'
  | 'line'
  | 'band'
  | 'strip'
  | 'subscribe';

/** How a beat lands: badly (a failure, a lost message), well (a recovery, an answer, a tick), or neither. */
export type Outcome = 'ok' | 'fail' | 'none';

/** One step of one scene, as the cast needs it. */
export type Beat = {
  /** The video frame the step happens at: on its cue word. Steps a carried scene already has standing are not beats. */
  frame: number;
  /** The video frame by which what it starts is over: a message's arrival at its last box, a card written, a line drawn; otherwise `frame + 12`. */
  until: number;
  scene: number;
  /** Where the author wrote the step (`listed`), so a finding can point at the storyboard line. */
  listed: number | undefined;
  /** The step's verb as the storyboard has it ('send', 'highlight', 'note', 'card', 'tick', 'mark', 'message', ...), or 'hook' / 'subscribe' for the strip's own beats. */
  does: string;
  /** What it names, the one to point at first; empty for a step that names nothing (hide, dim, clear, a zoom back out). */
  targets: Target[];
  /** A travelling message's head, video frame to point, from `frame` to `until`; null outside its flight. A lookup into a track sampled once. */
  head?: (frame: number) => Point | null;
  outcome: Outcome;
  /** The colour the step names, if it names one: a highlight, a note, a badge, a message. */
  color?: ColorName;
  /** For a number that counts up: the video frames at which the number shown changes. */
  ticks?: number[];
  /** A step of a diagram that names a box or a group itself, not only arrows (a `show` of arrows is a glance). */
  namesBox?: boolean;
};

export type ScenePlan = {
  index: number;
  id: string;
  role: SceneRole | undefined;
  part: string | undefined;
  type: AnyResolvedVisual['type'];
  /** Video frames: the scene's span [from, to), and the span its narration is spoken in. */
  from: number;
  to: number;
  speech: [from: number, to: number];
  carried: boolean;
  continues: boolean;
  /** Style 2: the scene cross-dissolves over the one before it, or is dissolved over by the next (transition.ts). */
  dissolveIn?: true;
  dissolveOut?: true;
  newPart: boolean;
  /**
   * Video frames during which its picture is coming in, and leaving (null when it never leaves, or dissolves into a
   * scene that carries it on), and the frame the closing card starts to cover it, if any. The board is empty between
   * a leave and the next enter: the cast's moment to move.
   */
  enters: [number, number];
  leaves: [number, number] | null;
  coveredFrom: number | null;
  /** Everything the scene can draw that can be pointed at, laid out once. */
  targets: Target[];
  /** How high its camera may show the picture (`ShortSchedule.ceilings`); left out for a scene with no such limit. */
  ceiling?: number;
};

export type StripUse = {from: number; to: number; what: 'hook' | 'note' | 'subscribe'; box: Box};

export type SubscribePlan = SubscribeWindow & {box: Box; press: number};

export type BoardPlan = {
  stage: Rect;
  lane: Rect;
  /**
   * The band of burned-in captions at the bottom of the lane, in a video that has them (`CAST_CAPTION_BAND`), or null.
   * The doctor stands behind it; the plush sits and the lane's subscribe button stands on its top edge (`shelfOf`).
   */
  band: Rect | null;
  /**
   * The furthest right the lane's subscribe button, bell and all, may reach, in px of the board, or null for the lane's
   * own edge: `CAST_SAFE_RIGHT` when the board is drawn scaled (`CAST_BOARD`), so it stays clear of the player's button
   * column.
   */
  reach: number | null;
  /** Style 2: the lane's subscribe button is larger, and the plush keeps out of its way. */
  style?: 2;
  /** The strip band: `calloutCentre(stage)` with `STRIP_REACH` either side. */
  strip: Box;
  frames: number;
  voiceEndFrame: number;
  scenes: ScenePlan[];
  /** Every beat of the video, in the order they happen. */
  beats: Beat[];
  /** When the strip shows something, and where: the hook, notes without `near`, a small subscribe animation. */
  stripUses: StripUse[];
  /** The subscribe windows as drawn, each with its box and the frame its button is pressed (`tapFrame`). */
  subscribe: SubscribePlan[];
  /** `props.speech`, or [] for a video without it. */
  words: TimedWord[];
  /** The voice track's loudness per frame (`props.speechLevels`, decoded), or null for a video made without a voice. */
  levels: Float32Array | null;
};

/** How big the target of an arrow or of an arc is: a square on its middle, about a fingertip's reach. */
const POINT_SIZE = 60;
/** What a step starts is over this long after it, unless it says otherwise. */
const BEAT_FRAMES = 12;
/** How long a note stays up (as the diagram, ring, log and code scenes draw them). */
const NOTE_FRAMES = 84;
/** The longest a message of one step is followed, in frames: past it, a flight that has not ended is taken as ended. */
const LONGEST_FLIGHT = 240;

const square = (at: Point, size = POINT_SIZE): Box => ({cx: at.x, cy: at.y, w: size, h: size});
const rectBox = (r: Rect): Box => ({cx: r.x + r.width / 2, cy: r.y + r.height / 2, w: r.width, h: r.height});

/** A head track sampled once: one point (or none) per frame from `from`. */
const headLookup = (from: number, points: ReadonlyArray<Point | null>): ((frame: number) => Point | null) => (frame) => {
  const index = Math.round(frame) - from;
  return index >= 0 && index < points.length ? points[index]! : null;
};

/** Targets in order, each id once. */
const unique = (targets: ReadonlyArray<Target | null | undefined>): Target[] => {
  const seen = new Set<string>();
  const out: Target[] = [];
  for (const target of targets) {
    if (!target || seen.has(target.id)) continue;
    seen.add(target.id);
    out.push(target);
  }
  return out;
};

type SceneContext = {
  index: number;
  /** The scene's first video frame. */
  from: number;
  durationInFrames: number;
  /** How far the played visual is ahead of the scene: video frame `v` draws frame `v - from + early` of it. */
  early: number;
  entranceLead: number;
  sceneFrames: number | undefined;
  stage: Rect;
  tempo: Tempo;
  /** For the camera of a diagram (style 2), in the frames of the played visual. */
  camera: CameraBounds;
};

type Planned = {beats: Beat[]; targets: Target[]; notes: StripUse[]};

/** The video frame a step of the played visual happens at, or null when the scene starts with it already done. */
const frameOf = (context: SceneContext, stepFrame: number): number | null => (stepFrame < context.early ? null : context.from + stepFrame - context.early);

/** The visual's frame at a video frame. */
const visualFrame = (context: SceneContext, frame: number): number => frame - context.from + context.early;

/** A note in the strip: as long as it stays up, unless another note or a `clear` takes it down first. */
function stripNotes(context: SceneContext, steps: ReadonlyArray<{frame: number; do: string; near?: string; text?: string; big?: boolean}>, box: (text: string) => Box): StripUse[] {
  const uses: StripUse[] = [];
  steps.forEach((step, index) => {
    // A big word is written over the middle of the stage, not in the strip, and takes no strip note down.
    if (step.do !== 'note' || step.near !== undefined || step.text === undefined || isBigWord(step)) return;
    const at = frameOf(context, step.frame);
    if (at === null) return;
    const ends = steps.slice(index + 1).find((later) => (later.do === 'note' && !isBigWord(later)) || later.do === 'clear');
    const end = Math.min(at + NOTE_FRAMES, ends ? context.from + ends.frame - context.early : Infinity, context.from + context.durationInFrames);
    uses.push({from: at, to: end, what: 'note', box: box(step.text)});
  });
  return uses;
}

// ---------------------------------------------------------------------------------------------- diagram

function planDiagram(visual: ResolvedDiagram, context: SceneContext): Planned {
  const layout: DiagramLayout = layoutDiagram(visual, context.stage);
  const edges = visual.edges ?? [];
  const curves = new Map<string, Curve>();
  for (const edge of edges) {
    const curve = curveBetween(layout, edge.from, edge.to);
    if (curve) curves.set(edgeKey(edge.from, edge.to), curve);
  }
  const travelCurve = (from: string, to: string): Curve | null => {
    const forward = curves.get(edgeKey(from, to));
    if (forward) return forward;
    const backward = curves.get(edgeKey(to, from));
    return backward ? reverseCurve(backward) : null;
  };
  const boxTarget = (id: string): Target | null => (layout.boxes[id] ? {id: `box:${id}`, kind: 'box', box: layout.boxes[id]!} : null);
  const groupTarget = (id: string): Target | null => {
    const group = layout.groups.find((entry) => entry.id === id);
    return group ? {id: `group:${id}`, kind: 'group', box: group.box} : null;
  };
  const arrowTarget = (ref: string): Target | null => {
    const key = keyOf(edges, ref);
    const curve = curves.get(key);
    return curve ? {id: `arrow:${key}`, kind: 'arrow', box: square(pointOn(curve, 0.5))} : null;
  };
  const refTarget = (ref: string): Target | null => (ref.includes('>') ? arrowTarget(ref) : (boxTarget(ref) ?? groupTarget(ref)));
  const built = visual.build === true;

  // When a box is down, for a message that arrives at it: its fail and recover steps, in the visual's frames.
  const downAt = (id: string, at: number): boolean => {
    let down = false;
    for (const step of visual.steps) {
      if (step.frame > at) break;
      if ((step.do === 'fail' || step.do === 'recover') && step.ids.includes(id)) down = step.do === 'fail';
    }
    return down;
  };

  const options: DiagramStateOptions = {entranceLead: context.entranceLead, sceneFrames: context.sceneFrames, tempo: context.tempo, hopLength: hopLengths(visual, layout)};
  // What the cast looks and points at is where the board's camera draws it (style 2): a target as the framing of its
  // word has settled, a travelling message as it is drawn at each frame. Its shakes are left out.
  const camera = cameraPlan(visual, layout, context.stage, context.camera, options);
  const shotAt = (frame: number) => cameraAt(camera!, visualFrame(context, frame), true);
  const seen = (target: Target, at: number): Target => (camera && target.kind !== 'strip' ? {...target, box: heldBox(camera, shotAt(at + CAMERA.lead), target.box)} : target);
  /** Where the messages of step `index` are, frame by frame from `at`: the first one's head (all of a broadcast's, averaged). */
  const flight = (index: number, at: number, broadcast: boolean): {points: Array<Point | null>; arrival: number} => {
    const points: Array<Point | null> = [];
    let seen = false;
    for (let frame = at; frame < at + LONGEST_FLIGHT && frame < context.from + context.durationInFrames + CARRY_FRAMES; frame++) {
      const state = computeDiagramState(visual, visualFrame(context, frame), options);
      const heads = state.packets
        .filter((packet) => packet.key.startsWith(`${index}-`) && (broadcast || packet.key.startsWith(`${index}-0-`)))
        .flatMap((packet) => {
          const curve = travelCurve(packet.from, packet.to);
          return curve ? [pointOn(curve, packet.t)] : [];
        });
      if (heads.length === 0) {
        if (seen) return {points, arrival: frame};
        points.push(null);
        continue;
      }
      seen = true;
      points.push({x: heads.reduce((sum, p) => sum + p.x, 0) / heads.length, y: heads.reduce((sum, p) => sum + p.y, 0) / heads.length});
    }
    return {points, arrival: at + points.length};
  };

  const storedSoFar = new Map<string, number>();
  const beats: Beat[] = [];
  const targets: Target[] = [];
  visual.steps.forEach((step, index) => {
    // Stored rows are numbered from the first, whether or not the scene starts with them standing.
    const stored = step.do === 'store' ? (storedSoFar.get(step.id) ?? 0) : 0;
    if (step.do === 'store') storedSoFar.set(step.id, stored + 1);
    const at = frameOf(context, step.frame);
    if (at === null) return;
    const beat = (does: string, named: Array<Target | null>, extra: Partial<Beat> = {}): void => {
      const list = unique(named);
      targets.push(...list);
      beats.push({frame: at, until: at + BEAT_FRAMES, scene: context.index, listed: step.listed, does, targets: list.map((target) => seen(target, at)), outcome: 'none', ...extra});
    };
    switch (step.do) {
      case 'show': {
        const refs = step.ids.flatMap((ref) => (built ? withEnds(ref) : [ref]));
        const drawsArrow = step.ids.some((ref) => ref.includes('>'));
        beat('show', refs.map(refTarget), {namesBox: step.ids.some((ref) => !ref.includes('>')), ...(drawsArrow ? {until: at + Math.max(BEAT_FRAMES, context.tempo.draw)} : {})});
        break;
      }
      case 'hide':
      case 'dim':
      case 'clear':
        beat(step.do, []);
        break;
      case 'highlight':
        beat('highlight', step.ids.map(refTarget), {namesBox: step.ids.some((ref) => !ref.includes('>')), ...(step.color ? {color: step.color} : {})});
        break;
      case 'pulse':
        beat('pulse', step.ids.map(refTarget), {namesBox: step.ids.some((ref) => !ref.includes('>'))});
        break;
      case 'fail':
      case 'recover':
        beat(step.do, step.ids.map(boxTarget), {outcome: step.do === 'fail' ? 'fail' : 'ok', namesBox: true});
        break;
      // The moves of style 2, each on the word it lands on: a box dropped in; a plug, at the box it seats into; an
      // arrow that snaps, at its break.
      case 'drop':
        beat('drop', step.ids.map(boxTarget), {namesBox: true});
        break;
      case 'plug':
        beat('plug', [...step.ids.map((ref) => boxTarget(ref.split('>')[1] ?? ref)), ...step.ids.map(arrowTarget)], {namesBox: true});
        break;
      case 'snap':
        beat('snap', [...step.ids.map(arrowTarget), ...step.ids.flatMap((ref) => ref.split('>').map(boxTarget))], {namesBox: true, outcome: 'fail'});
        break;
      // The camera's push-in of style 2, on its word: the boxes and groups it frames (an arrow is both its boxes, as the
      // camera reads it), each where that framing draws it once it has settled. A zoom that names nothing goes back to
      // the whole picture, and names nothing to look at.
      case 'zoom':
        beat('zoom', step.ids.flatMap((ref) => ref.split('>')).map((id) => boxTarget(id) ?? groupTarget(id)), step.ids.length > 0 ? {namesBox: true} : {});
        break;
      case 'badge': {
        const card = layout.boxes[step.id];
        const badge: Target | null = card && step.text !== '' ? {id: `badge:${step.id}`, kind: 'badge', box: badgeBox(step.text, card)} : null;
        // A number that counts up changes the figure it shows on these frames.
        let ticks: number[] | undefined;
        if (step.count) {
          const board = context.tempo.board;
          const shift = board ? board.count.fade : 0;
          ticks = [];
          let last = '';
          for (let elapsed = 0; elapsed <= shift + context.tempo.count; elapsed++) {
            const value = String(Math.round(step.count.from + (step.count.to - step.count.from) * cssEase(clamp01((elapsed - shift) / Math.max(1, context.tempo.count)))));
            if (value !== last) ticks.push(at + elapsed);
            last = value;
          }
        }
        beat(step.count ? 'count' : 'badge', [boxTarget(step.id), badge], {namesBox: true, ...(step.color ? {color: step.color} : {}), ...(ticks ? {ticks, until: ticks[ticks.length - 1]! + 1} : {})});
        break;
      }
      case 'count': {
        // A reading written as the box's second line: it changes the figure it shows on these frames, with no fade,
        // and one that stands where it is changes nothing.
        const {count} = step;
        const ticks: number[] = [];
        if (count.from !== count.to) {
          let last = '';
          for (let elapsed = 0; elapsed <= context.tempo.count; elapsed++) {
            const value = countFigure(countValue(count, elapsed, context.tempo.count), count);
            if (value !== last) ticks.push(at + elapsed);
            last = value;
          }
        }
        beat('count', [boxTarget(step.id)], {namesBox: true, ...(step.color ? {color: step.color} : {}), ...(ticks.length > 0 ? {ticks, until: ticks[ticks.length - 1]! + 1} : {})});
        break;
      }
      case 'stamp':
        beat('stamp', [boxTarget(step.id)], {namesBox: true, outcome: step.stamp === 'ok' ? 'ok' : step.stamp === 'fail' ? 'fail' : 'none'});
        break;
      case 'set':
        beat('set', [boxTarget(step.id)], {namesBox: true, ...(step.color ? {color: step.color} : {})});
        break;
      case 'store': {
        const card = layout.boxes[step.id];
        const row: Target | null = card ? {id: `row:${step.id}:${Math.min(stored, MAX_DATA_ROWS - 1)}`, kind: 'row', box: dataRowBox(card, step.text, Math.min(stored, MAX_DATA_ROWS - 1))} : null;
        beat('store', [boxTarget(step.id), row], {namesBox: true});
        break;
      }
      case 'note': {
        if ('big' in step && step.big === true) {
          // Written over the picture, outside the camera.
          const word: Target = {id: `note:${step.listed ?? index}`, kind: 'note', box: bigWordPlace(step.text, context.stage).box};
          targets.push(word);
          beats.push({frame: at, until: at + BEAT_FRAMES, scene: context.index, listed: step.listed, does: 'note', targets: [word], outcome: 'none', ...(step.color ? {color: step.color} : {})});
          break;
        }
        const anchor = step.near !== undefined ? layout.boxes[step.near] : undefined;
        // A note near a box is over the stage; one without is in the strip under it.
        const note: Target = anchor
          ? {id: `note:${step.listed ?? index}`, kind: 'note', box: nearNoteBox(step, anchor, context.stage)}
          : {id: `strip:note:${step.listed ?? index}`, kind: 'strip', box: noteBox(step.text, undefined, context.stage)};
        beat('note', anchor ? [note, boxTarget(step.near!)] : [note], {...(step.color ? {color: step.color} : {}), ...(anchor ? {namesBox: true} : {})});
        break;
      }
      case 'send':
      case 'broadcast': {
        const path = step.do === 'send' ? step.path : [step.from, ...step.to];
        const destinations = step.do === 'send' ? [step.path[step.path.length - 1]!] : step.to;
        const source = path[0]!;
        const arrows = step.do === 'send' ? step.path.slice(1).map((to, hop) => `${step.path[hop]!}>${to}`) : step.to.map((to) => `${step.from}>${to}`);
        const {points, arrival} = flight(index, at, step.do === 'broadcast');
        const lost = destinations.some((id) => downAt(id, visualFrame(context, arrival)));
        const drawn = camera ? points.map((point, k) => point && heldPoint(camera, shotAt(at + k), point)) : points;
        beat(step.do, [...destinations.map(boxTarget), boxTarget(source), ...arrows.map(arrowTarget)], {
          until: Math.max(at + 1, arrival),
          head: headLookup(at, drawn),
          outcome: lost || step.outcome === 'fail' ? 'fail' : step.outcome === 'ok' ? 'ok' : 'none',
          ...(step.color ? {color: step.color} : {}),
        });
        break;
      }
    }
  });

  // Everything the scene lays out can be looked at, whether a step names it or not.
  for (const id of Object.keys(layout.boxes)) targets.push(boxTarget(id)!);
  for (const group of layout.groups) targets.push(groupTarget(group.id)!);
  for (const edge of edges) {
    const target = arrowTarget(edgeKey(edge.from, edge.to));
    if (target) targets.push(target);
  }
  return {beats, targets: unique(targets), notes: stripNotes(context, visual.steps, (text) => noteBox(text, undefined, context.stage))};
}

// ---------------------------------------------------------------------------------------------- sequence

function planSequence(visual: ResolvedSequence, context: SceneContext): Planned {
  const layout = layoutSequence(visual, context.stage);
  const messages = orderMessages(visual.messages);
  const timings = messageTimings(visual, {entranceLead: context.entranceLead, sceneFrames: context.sceneFrames});
  const actor = (id: string): Target | null => (layout.boxes[id] ? {id: `actor:${id}`, kind: 'actor', box: layout.boxes[id]!} : null);
  const beats: Beat[] = [];
  const targets: Target[] = Object.keys(layout.boxes).map((id) => actor(id)!);
  messages.forEach((message, index) => {
    const timing = timings[index]!;
    const geometry = layout.messages[index];
    const at = frameOf(context, timing.start);
    if (at === null || !geometry) return;
    const pill: Target = {id: `pill:${index}`, kind: 'pill', box: geometry.pill};
    targets.push(pill);
    // The dot travels the arrow as the scene draws it: at the tip of how much of the arrow is drawn.
    const points: Array<Point | null> = [];
    for (let frame = at; frame <= at + timing.hop; frame++) {
      const state = computeSequenceState(visual, visualFrame(context, frame), {entranceLead: context.entranceLead, sceneFrames: context.sceneFrames}).messages[index];
      points.push(state && state.progress > 0 && state.progress < 1 ? pointOn(geometry.path, state.progress) : null);
    }
    const named = unique([actor(message.to), actor(message.from), pill]);
    beats.push({frame: at, until: at + timing.hop, scene: context.index, listed: message.listed, does: 'message', targets: named, head: headLookup(at, points), outcome: message.kind === 'fail' ? 'fail' : 'none'});
  });
  return {beats, targets: unique(targets), notes: []};
}

// ---------------------------------------------------------------------------------------------- ring

function planRing(visual: ResolvedRing, context: SceneContext): Planned {
  const layout = layoutRing(visual, context.stage);
  const node = (id: string): Target | null => (layout.nodes[id] ? {id: `node:${id}`, kind: 'node', box: layout.nodes[id]!} : null);
  const key = (id: string): Target | null => (layout.keys[id] ? {id: `key:${id}`, kind: 'key', box: layout.keys[id]!.pill} : null);
  const beats: Beat[] = [];
  const targets: Target[] = [...Object.keys(layout.nodes).map((id) => node(id)!), ...Object.keys(layout.keys).map((id) => key(id)!)];
  visual.steps.forEach((step, index) => {
    const at = frameOf(context, step.frame);
    if (at === null) return;
    const push = (does: string, named: Array<Target | null>, extra: Partial<Beat> = {}): void => {
      const list = unique(named);
      targets.push(...list);
      beats.push({frame: at, until: at + BEAT_FRAMES, scene: context.index, listed: step.listed, does, targets: list, outcome: 'none', ...extra});
    };
    switch (step.do) {
      case 'place':
        push('place', step.keys.map(key));
        break;
      case 'add':
      case 'remove':
        push(step.do, [node(step.node)]);
        break;
      case 'highlight':
        push('highlight', step.ids.map((id) => node(id) ?? key(id)), step.color ? {color: step.color} : {});
        break;
      case 'arc': {
        const arc = layout.arcOf(step.from, clockwise(step.from, step.to));
        push('arc', [{id: `arc:${index}`, kind: 'arc', box: square(onCircle(layout.centre, layout.radius, arc.from + arc.span / 2))}], step.color ? {color: step.color} : {});
        break;
      }
      case 'clear':
        push('clear', []);
        break;
      case 'note':
        push('note', [{id: `strip:note:${index}`, kind: 'strip', box: noteBox(step.text, undefined, context.stage)}], step.color ? {color: step.color} : {});
        break;
    }
  });
  return {beats, targets: unique(targets), notes: stripNotes(context, visual.steps, (text) => noteBox(text, undefined, context.stage))};
}

// ---------------------------------------------------------------------------------------------- log

function planLog(visual: ResolvedLog, context: SceneContext): Planned {
  const layout = layoutLog(visual, context.stage);
  const laneIndex = new Map(visual.lanes.map((lane, index) => [lane.id, index]));
  const lane = (id: string): Target | null => {
    const at = laneIndex.get(id);
    return at === undefined || !layout.cards[at] ? null : {id: `lane:${id}`, kind: 'lane', box: layout.cards[at]!};
  };
  const cell = (id: string, slot: number): Target | null => {
    const at = laneIndex.get(id);
    if (at === undefined) return null;
    const held = Math.max(0, Math.min(layout.capacity - 1, slot));
    const centre = cellCentre(layout, at, held);
    return {id: `cell:${id}:${held}`, kind: 'cell', box: {cx: centre.x, cy: centre.y, w: layout.cell.width, h: layout.cell.height}};
  };
  // How many entries each lane holds as each step happens, from what the steps before it did.
  const counts = new Map<string, number>(visual.lanes.map((entry) => [entry.id, 0]));
  const beats: Beat[] = [];
  const targets: Target[] = visual.lanes.map((entry) => lane(entry.id)).filter((target): target is Target => target !== null);
  visual.steps.forEach((step, index) => {
    const at = frameOf(context, step.frame);
    const push = (does: string, named: Array<Target | null>, extra: Partial<Beat> = {}): void => {
      if (at === null) return;
      const list = unique(named);
      targets.push(...list);
      beats.push({frame: at, until: at + BEAT_FRAMES, scene: context.index, listed: step.listed, does, targets: list, outcome: 'none', ...extra});
    };
    switch (step.do) {
      case 'append': {
        const count = counts.get(step.lane) ?? 0;
        push('append', [cell(step.lane, count), lane(step.lane)], step.color ? {color: step.color} : {});
        counts.set(step.lane, count + 1);
        break;
      }
      case 'replicate': {
        const from = laneIndex.get(step.from);
        const slot = Math.max(0, (counts.get(step.from) ?? 1) - 1);
        const copies = step.to.map((to) => cell(to, counts.get(to) ?? 0));
        let head: Beat['head'] | undefined;
        const first = step.to[0] === undefined ? undefined : laneIndex.get(step.to[0]);
        if (at !== null && from !== undefined && first !== undefined) {
          const a = cellCentre(layout, from, Math.min(slot, layout.capacity - 1));
          const b = cellCentre(layout, first, Math.min(counts.get(step.to[0]!) ?? 0, layout.capacity - 1));
          const points = Array.from({length: LOG_HOP_FRAMES + 1}, (_, k) => {
            const t = k / LOG_HOP_FRAMES;
            return {x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t};
          });
          head = headLookup(at, points);
        }
        push('replicate', [...copies, lane(step.from)], {until: (at ?? 0) + LOG_HOP_FRAMES, ...(head ? {head} : {})});
        for (const to of step.to) counts.set(to, Math.max(counts.get(to) ?? 0, slot + 1));
        break;
      }
      case 'commit': {
        const x = boundaryX(layout, step.index);
        push('commit', [{id: 'commit', kind: 'commit', box: {cx: x, cy: layout.commit.top + layout.commit.chipHeight / 2, w: layout.commit.chipWidth, h: layout.commit.chipHeight}}]);
        break;
      }
      case 'read': {
        const target = cell(step.lane, step.index - 1);
        push('read', target ? [{id: `pointer:${step.lane}`, kind: 'pointer', box: {cx: target.box.cx, cy: target.box.cy + target.box.h / 2 + layout.pointer.offset + layout.pointer.chipHeight / 2, w: layout.pointer.chipWidth, h: layout.pointer.chipHeight}}, target] : []);
        break;
      }
      case 'truncate': {
        const count = counts.get(step.lane) ?? 0;
        push('truncate', Array.from({length: Math.min(step.count, count)}, (_, k) => cell(step.lane, count - 1 - k)));
        counts.set(step.lane, Math.max(0, count - step.count));
        break;
      }
      case 'fail':
      case 'recover':
        push(step.do, [lane(step.lane)], {outcome: step.do === 'fail' ? 'fail' : 'ok'});
        break;
      case 'highlight':
        push('highlight', step.lanes.map(lane), step.color ? {color: step.color} : {});
        break;
      case 'clear':
        push('clear', []);
        break;
      case 'note':
        push('note', [{id: `strip:note:${index}`, kind: 'strip', box: noteBox(step.text, undefined, context.stage)}], step.color ? {color: step.color} : {});
        break;
    }
  });
  return {beats, targets: unique(targets), notes: stripNotes(context, visual.steps, (text) => noteBox(text, undefined, context.stage))};
}

// ---------------------------------------------------------------------------------------------- agenda, recap

function planCards(visual: ResolvedAgenda | ResolvedRecap, context: SceneContext): Planned {
  const layout = layoutCards(visual, context.stage);
  const card = (index: number): Target | null => (layout.cards[index] ? {id: `card:${index}`, kind: 'card', box: layout.cards[index]!.box} : null);
  const tick = (index: number): Target | null => {
    const box = layout.cards[index]?.tick;
    return box ? {id: `tick:${index}`, kind: 'tick', box} : null;
  };
  const second = (index: number): Target | null => {
    const line = layout.cards[index]?.second;
    return line ? {id: `second:${index}`, kind: 'line', box: {cx: line.x + line.width / 2, cy: line.cy, w: line.width, h: layout.secondSize * 1.2}} : null;
  };
  const all = layout.cards.map((_, index) => card(index));
  const beats: Beat[] = [];
  const targets: Target[] = unique([...all, ...layout.cards.map((_, index) => tick(index)), ...layout.cards.map((_, index) => second(index)), ...visual.cards.map((entry, index) => (secondOf(entry) === null ? null : second(index)))]);
  for (const step of visual.steps) {
    const at = frameOf(context, step.frame);
    if (at === null) continue;
    const push = (does: string, named: Array<Target | null>, extra: Partial<Beat> = {}): void => {
      beats.push({frame: at, until: at + BEAT_FRAMES, scene: context.index, listed: step.listed, does, targets: unique(named), outcome: 'none', ...extra});
    };
    switch (step.do) {
      case 'card':
        push('card', [card(step.card)], {until: at + WRITE_AFTER + WRITE_FRAMES});
        break;
      case 'tag':
      case 'takeaway':
        push(step.do, [second(step.card), card(step.card)], {until: at + WRITE_AFTER + WRITE_FRAMES});
        break;
      case 'tick':
        push('tick', [tick(step.card), card(step.card)], {until: at + TICK_FRAMES, outcome: 'ok'});
        break;
      case 'sweep':
        push('sweep', all, {until: at + SWEEP_FRAMES * Math.max(1, layout.cards.length)});
        break;
      case 'cards':
        push('cards', all);
        break;
    }
  }
  return {beats, targets, notes: []};
}

// ---------------------------------------------------------------------------------------------- code

function planCode(visual: ResolvedCode, context: SceneContext): Planned {
  const layout = layoutCode(visual, context.stage);
  const line = (number: number): Target | null => (layout.rows[number - 1] ? {id: `line:${number}`, kind: 'line', box: layout.rows[number - 1]!} : null);
  const beats: Beat[] = [];
  const targets: Target[] = [{id: 'panel', kind: 'band', box: layout.panel}, ...layout.rows.map((_, index) => line(index + 1)!)];
  visual.steps.forEach((step, index) => {
    const at = frameOf(context, step.frame);
    if (at === null) return;
    switch (step.do) {
      case 'show':
        beats.push({frame: at, until: at + LINE_STAGGER * step.lines.length + BEAT_FRAMES, scene: context.index, listed: step.listed, does: 'show', targets: unique(step.lines.map(line)), outcome: 'none'});
        break;
      case 'mark': {
        const span = spanOf(step.lines);
        const band: Target | null = span ? {id: 'band', kind: 'band', box: bandBox(layout, span.from, span.to)} : null;
        if (band) targets.push(band);
        beats.push({frame: at, until: at + BEAT_FRAMES, scene: context.index, listed: step.listed, does: 'mark', targets: unique([band, ...step.lines.map(line)]), outcome: 'none'});
        break;
      }
      case 'note':
        beats.push({
          frame: at,
          until: at + BEAT_FRAMES,
          scene: context.index,
          listed: step.listed,
          does: 'note',
          targets: [{id: `strip:note:${index}`, kind: 'strip', box: noteBox(step.text, undefined, context.stage)}],
          outcome: 'none',
          ...(step.color ? {color: step.color} : {}),
        });
        break;
    }
  });
  return {beats, targets: unique(targets), notes: stripNotes(context, visual.steps, (text) => noteBox(text, undefined, context.stage))};
}

// ---------------------------------------------------------------------------------------------- the plan

/** `tempo` is the template's (`theme.tempo` once `applyTemplate` ran): the scenes are played at it, as they are drawn. */
export function planBoard(props: RenderProps, where: {stage: Rect; lane: Rect; tempo: Tempo; band?: Rect | null; reach?: number | null}): BoardPlan {
  const {stage, lane, tempo} = where;
  const band = where.band ?? null;
  const reach = where.reach ?? null;
  const schedule = shortSchedule(props, stage);
  const frames = props.durationInFrames ?? props.scenes.reduce((end, scene) => Math.max(end, scene.from + scene.durationInFrames), 0);
  const centre = calloutCentre(stage);
  const strip: Box = {cx: centre.x, cy: centre.y, w: stage.width, h: 2 * STRIP_REACH};
  const lastIndex = props.scenes.length - 1;
  const board = tempo.board;
  const change = tempo.change;

  const scenes: ScenePlan[] = [];
  const beats: Beat[] = [];
  const stripUses: StripUse[] = [];
  props.scenes.forEach((scene, index) => {
    const run = schedule.runs[index]!;
    const isFirst = index === 0;
    const isLast = index === lastIndex;
    const play = playScene(scene.visual, scene.durationInFrames, {isFirst, isLast, carried: run.carried, dissolveIn: run.dissolveIn === true});
    const ceiling = schedule.ceilings?.[index];
    const context: SceneContext = {index, from: scene.from, durationInFrames: scene.durationInFrames, early: play.early, entranceLead: play.entranceLead, sceneFrames: play.sceneFrames, stage, tempo, camera: cameraBounds(scene.durationInFrames, play.early, ceiling, run.dissolveOut)};
    const planned: Planned = (() => {
      const visual = play.visual;
      switch (visual.type) {
        case 'diagram':
          return planDiagram(visual, context);
        case 'sequence':
          return planSequence(visual, context);
        case 'ring':
          return planRing(visual, context);
        case 'log':
          return planLog(visual, context);
        case 'agenda':
        case 'recap':
          return planCards(visual, context);
        case 'code':
          return planCode(visual, context);
      }
    })();
    // When its picture comes in and leaves, as sceneFade has it on this tempo.
    const newPart = schedule.opens[index] === true;
    const empty = board && newPart ? board.change.emptyAtPart : change.empty;
    const enters: [number, number] = isFirst
      ? [scene.from, scene.from]
      : run.carried
        ? [scene.from, scene.from + CARRY_FRAMES]
        : run.dissolveIn
          ? [scene.from, scene.from + DISSOLVE_FRAMES]
          : [scene.from + empty, scene.from + empty + change.enter];
    const leave = board ? change.leave : Math.min(EXIT_FRAMES, change.leave);
    const to = scene.from + scene.durationInFrames;
    const leaves: [number, number] | null = isLast || run.continues ? null : run.dissolveOut ? [to, to + DISSOLVE_FRAMES] : [to - leave, to];
    const covered = coveredFrom(schedule.covers, scene.from, scene.durationInFrames).coveredFrom;
    scenes.push({
      index,
      id: scene.id,
      role: scene.role,
      part: scene.part,
      type: scene.visual.type,
      from: scene.from,
      to,
      speech: [scene.from + scene.speechStart, scene.from + scene.speechEnd],
      carried: run.carried,
      continues: run.continues,
      ...(run.dissolveIn ? {dissolveIn: true as const} : {}),
      ...(run.dissolveOut ? {dissolveOut: true as const} : {}),
      newPart,
      enters,
      leaves,
      coveredFrom: covered === undefined ? null : scene.from + covered,
      targets: planned.targets,
      ...(ceiling === undefined ? {} : {ceiling}),
    });
    beats.push(...planned.beats);
    stripUses.push(...planned.notes);
  });

  // The strip's own beats: the hook, and each subscribe animation's press.
  if (props.hook) {
    stripUses.push({from: 0, to: HOOK_FRAMES, what: 'hook', box: strip});
    beats.push({frame: 0, until: HOOK_FRAMES, scene: 0, listed: undefined, does: 'hook', targets: [{id: 'strip:hook', kind: 'strip', box: strip}], outcome: 'none'});
  }
  const subscribe: SubscribePlan[] = schedule.subscribe.map((window) => {
    const box = subscribeBox(window.size, stage, window.below);
    const press = window.from + (window.tap ?? tapFrame(window.durationInFrames));
    if (window.size === 'small') stripUses.push({from: window.from, to: window.from + window.durationInFrames, what: 'subscribe', box});
    const scene = Math.max(0, props.scenes.findIndex((entry) => window.from < entry.from + entry.durationInFrames));
    beats.push({
      frame: press,
      until: press + BEAT_FRAMES,
      scene,
      listed: undefined,
      does: 'subscribe',
      targets: [{id: window.size === 'small' ? 'strip:subscribe' : 'card:subscribe', kind: 'subscribe', box}],
      outcome: 'ok',
    });
    return {...window, box, press};
  });

  // In the order they happen; two on one frame in the order of their scenes and their listing.
  const ordered = beats
    .map((beat, order) => ({beat, order}))
    .sort((a, b) => a.beat.frame - b.beat.frame || a.beat.scene - b.beat.scene || (a.beat.listed ?? -1) - (b.beat.listed ?? -1) || a.order - b.order)
    .map((entry) => entry.beat);
  return {
    stage,
    lane,
    band,
    reach,
    ...(props.style === 2 ? {style: 2 as const} : {}),
    strip,
    frames,
    voiceEndFrame: props.voiceEndFrame,
    scenes,
    beats: ordered,
    stripUses: stripUses.sort((a, b) => a.from - b.from),
    subscribe,
    words: props.speech ?? [],
    levels: props.speechLevels ? decodeLevels(props.speechLevels) : null,
  };
}

// ---------------------------------------------------------------------------------------------- the view at a frame

/** What is on screen at a video frame. */
export type BoardView = {
  /** The scene in front: the newer one during a dissolve. */
  scene: number;
  /** How strongly its picture shows (`sceneFade` x `coveredFade`). */
  opacity: number;
  /** Each target on screen, with how far in it is (0..1, times the scene's opacity) and how lit (glow, pulse, changed). */
  shown: Array<Target & {strength: number; lit: number}>;
  /** The latest beat at or before the frame in that scene, and the next beat after the frame in any scene. */
  beat: Beat | null;
  next: Beat | null;
};

/**
 * What is on screen at a video frame, from the same state functions the scenes draw with. A diagram's boxes, groups,
 * arrows, notes, badges and rows are shown as far as its state has them in; every other picture shows the targets it
 * lays out, at the strength of the scene. Exact, but not cheap: the engine reads the plan, never this.
 */
export function boardAt(plan: BoardPlan, frame: number, props: RenderProps, tempo: Tempo): BoardView {
  let index = plan.scenes.findIndex((scene) => frame >= scene.from && frame < scene.to);
  if (index < 0) index = frame < 0 ? 0 : plan.scenes.length - 1;
  const scene = plan.scenes[index]!;
  const source = props.scenes[index]!;
  const role = {isFirst: index === 0, isLast: index === plan.scenes.length - 1, carried: scene.carried, continues: scene.continues, newPart: scene.newPart, dissolveIn: scene.dissolveIn === true, dissolveOut: scene.dissolveOut === true};
  const fade = sceneFade(frame - scene.from, scene.to - scene.from, role, tempo.change, tempo.board);
  const opacity = fade.opacity * (scene.coveredFrom === null ? 1 : coveredFade(frame - scene.from, scene.coveredFrom - scene.from, tempo.change));
  let shown: BoardView['shown'] = [];
  const play = playScene(source.visual, source.durationInFrames, {isFirst: role.isFirst, isLast: role.isLast, carried: scene.carried, dissolveIn: role.dissolveIn});
  if (play.visual.type === 'diagram') {
    const layout = layoutDiagram(play.visual, plan.stage);
    const state = computeDiagramState(play.visual, frame - scene.from + play.early, {entranceLead: play.entranceLead, sceneFrames: play.sceneFrames, tempo, hopLength: hopLengths(play.visual, layout)});
    const strengthOf = new Map<string, {strength: number; lit: number}>();
    for (const node of state.nodes) {
      strengthOf.set(`box:${node.id}`, {strength: clamp01(node.appear), lit: clamp01(Math.max(node.glow, node.pulse, node.changed))});
      if (node.badge) strengthOf.set(`badge:${node.id}`, {strength: clamp01(node.badge.appear), lit: 0});
      node.rows.forEach((row, rowIndex) => strengthOf.set(`row:${node.id}:${rowIndex}`, {strength: clamp01(row.appear), lit: 0}));
    }
    for (const edge of state.edges) strengthOf.set(`arrow:${edge.key}`, {strength: clamp01(edge.draw * edge.opacity), lit: clamp01(Math.max(edge.glow, edge.active))});
    for (const group of state.groups) strengthOf.set(`group:${group.id}`, {strength: clamp01(group.appear), lit: clamp01(group.glow)});
    const notes = new Map(state.notes.map((note) => [note.text, note.appear]));
    const camera = cameraPlan(play.visual, layout, plan.stage, cameraBounds(source.durationInFrames, play.early, scene.ceiling, scene.dissolveOut), {entranceLead: play.entranceLead, sceneFrames: play.sceneFrames, tempo, hopLength: hopLengths(play.visual, layout)});
    const shot = camera ? cameraAt(camera, frame - scene.from + play.early, true) : null;
    shown = scene.targets.flatMap((target) => {
      const known = strengthOf.get(target.id);
      return known && known.strength > 0.01 ? [{...target, box: camera && shot ? heldBox(camera, shot, target.box) : target.box, strength: known.strength * opacity, lit: known.lit}] : [];
    });
    // Notes are known by their text: the state numbers them by step, the plan by where they are listed.
    for (const beat of plan.beats) {
      if (beat.scene !== index || beat.does !== 'note') continue;
      const note = beat.targets[0];
      const step = play.visual.steps.find((entry) => entry.do === 'note' && entry.listed === beat.listed);
      const appear = step && step.do === 'note' ? (notes.get(step.text) ?? 0) : 0;
      if (note && appear > 0.01 && !shown.some((entry) => entry.id === note.id)) shown.push({...note, strength: appear * opacity, lit: 0});
    }
  } else if (opacity > 0.01) {
    shown = scene.targets.map((target) => ({...target, strength: opacity, lit: 0}));
  }
  const beat = [...plan.beats].reverse().find((entry) => entry.scene === index && entry.frame <= frame) ?? null;
  const next = plan.beats.find((entry) => entry.frame > frame) ?? null;
  return {scene: index, opacity, shown, beat, next};
}

/** The lane as a box, for tests that hold things out of it or inside it. */
export const laneBox = (lane: Rect): Box => rectBox(lane);
