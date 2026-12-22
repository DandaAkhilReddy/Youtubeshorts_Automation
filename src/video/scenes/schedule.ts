/**
 * When the board of a Short changes, worked out once from its props: which scenes carry a picture on, when the strip
 * under the stage is taken (by the hook, a small subscribe animation, the end card or a case note that writes a scene's
 * notes), when a full-size subscribe card covers the stage, which scenes open a new part, and the case notes of a
 * 3-minute Short (`casePlan` in chrome/caseNote.ts). `ShortBoard` draws from it, and the cast's plan of the board
 * (board.ts) reads it too, so the cast can never disagree with the picture about when a scene changes, when the strip
 * is busy or when the closing card comes.
 *
 * Pure: no React, no Node APIs.
 */
import {formatFor} from '../../core/format';
import type {RenderProps, SubscribeWindow} from '../../core/resolve';
import {CASE_FRAMES, RX_HOLD_MOST, casePlan, sceneTop, stripsWritten, type CasePlan} from '../chrome/caseNote';
import {END_CARD_DELAY} from '../chrome/EndCard';
import {HOOK_FRAMES} from '../chrome/Hook';
import {subscribeWindows} from '../chrome/Subscribe';
import type {Rect} from '../theme';
import {hasCamera} from './diagram/camera';
import {sceneRuns, type SceneRun} from './runs';
import {CARRY_FRAMES, DISSOLVE_FRAMES} from './transition';

export type ShortSchedule = {
  /** What each scene carries on from the scene before it, and sets alike with the scenes that draw its picture. */
  runs: SceneRun[];
  /** The subscribe windows as they are drawn (`subscribeWindows` applied), small and full. */
  subscribe: SubscribeWindow[];
  /** Video frames during which the strip is taken by the hook, a small subscribe animation or the end card. */
  stripTaken: Array<[from: number, to: number]>;
  /** The full-size subscribe windows: a card over the stage, under which the picture is cleared as it comes. */
  covers: SubscribeWindow[];
  /** The scenes that open a new part of the video, or its recap (`partOpenings`). */
  opens: boolean[];
  /** The case notes of a 3-minute Short, planned on the stage, or null for a video that writes none. */
  cases: CasePlan | null;
  /**
   * For each scene with a camera (style 2, diagram/camera.ts), the highest its camera may show the picture when a case
   * note is on the board while it is: the top of what the scene draws. Undefined for every other scene, and left out
   * when no scene has one.
   */
  ceilings?: Array<number | undefined>;
  /** The hook line drawn in the strip: none when a case note writes the question instead. */
  hook: string | null;
};

export function shortSchedule(props: RenderProps, stage: Rect): ShortSchedule {
  // A scene that draws the same picture as the one before it continues it instead of replacing it, and a picture
  // carried on is one picture: its entries, keys and stored rows are set alike over every scene that draws it.
  const pictures = sceneRuns(
    props.scenes.map((scene) => scene.visual),
    stage,
  );
  // A 3-minute Short writes its case on a note at the top of the stage (chrome/caseNote.ts).
  const {caseNotes, scenes, subscribe: windows, durationInFrames} = props;
  const cases =
    caseNotes && caseNotes.length > 0 ? casePlan({caseNotes, scenes, subscribe: windows, durationInFrames, brand: {signature: props.brand.signature}, style: props.style}, stage) : null;
  // Style 2: a picture does not come in under the prescription written before it while the paper is about to go: it
  // waits for the paper, and the picture before stays under it until then.
  const runs = waitingForPrescriptions(pictures, props.scenes, cases);
  // Its question is the hook line, written there instead of in the strip.
  const written = cases?.notes.some(({note}) => note.kind === 'question' && note.size === 'headline') ?? false;
  const hook = props.hook && !written ? props.hook : null;
  // A 59-second Short ends on the channel's end card. A format without one ends on its closing subscribe animation.
  const format = formatFor(props.format);
  // The strip under the stage is shared: the hook has it at the start, the end card (in a format that has one) from
  // the last word on. A small subscribe animation is in that strip too, so it is kept to the frames the others leave it.
  const stripEnd = format.endCard ? props.voiceEndFrame + END_CARD_DELAY : Infinity;
  const planned = subscribeWindows(props.subscribe ?? [], {from: hook ? HOOK_FRAMES : 0, to: stripEnd});
  // Style 2: the closing card sits under the next case's note, where the plan says.
  const below = cases?.cardBelow;
  const subscribe = below === undefined ? planned : planned.map((window) => (window.size === 'full' ? {...window, below} : window));
  // It takes the strip for its window. So does a case note for the scene whose notes it writes instead: the recap's are
  // the lines of its prescription, and the next scene's is the next case's question.
  const stripTaken: Array<[number, number]> = [
    ...(hook ? [[0, HOOK_FRAMES] as [number, number]] : []),
    ...subscribe.filter((window) => window.size === 'small').map((window) => [window.from, window.from + window.durationInFrames] as [number, number]),
    ...(format.endCard ? [[stripEnd, Infinity] as [number, number]] : []),
    ...(cases ? [...stripsWritten(cases.notes, scenes)].map((index) => [scenes[index]!.from, scenes[index]!.from + scenes[index]!.durationInFrames] as [number, number]) : []),
  ];
  // A full-size subscribe animation is a card over the middle of the stage: the picture under it is cleared as it
  // comes, so that nothing shows through the card or pokes out round it.
  const covers = subscribe.filter((window) => window.size === 'full');
  // A camera frames what it shows under a case note that is on while its scene is (a note leaving as the scene
  // dissolves in does not count), and never shows more of the picture above it.
  const ceilings = props.scenes.map((scene) => {
    if (!cases || scene.visual.type !== 'diagram' || !hasCamera(scene.visual)) return undefined;
    const under = cases.notes.some((planned) => planned.enter < scene.from + scene.durationInFrames && planned.leave + CASE_FRAMES.leave > scene.from + CARRY_FRAMES);
    return under ? sceneTop(scene, stage) : undefined;
  });
  // The scenes that open a part of the video, or its recap: the first teach scene of each part, and the recap.
  return {runs, subscribe, stripTaken, covers, opens: partOpenings(props.scenes), cases, ...(ceilings.some((ceiling) => ceiling !== undefined) ? {ceilings} : {}), hook};
}

/** The most a picture waits for a prescription to go: as long as one may stay into the next scene. */
const WAIT_MOST = RX_HOLD_MOST + CASE_FRAMES.leave;

/**
 * The runs of the scenes with the change-overs that wait: a scene of style 2 that dissolves over the one before it,
 * while a prescription written there is still on the board and about to go (it goes within `WAIT_MOST`), comes in as
 * the paper goes, and the scene before it stays on until then. A scene never waits for a prescription of its own,
 * which is written while it is on: the question asked back before a recap grows into the recap's prescription and
 * stays on to its end, and a recap that waited for it would miss its first moves.
 */
export function waitingForPrescriptions(runs: readonly SceneRun[], scenes: ReadonlyArray<{from: number; durationInFrames: number}>, cases: CasePlan | null): SceneRun[] {
  const out = [...runs];
  scenes.forEach((scene, index) => {
    if (!out[index]!.dissolveIn) return;
    const over = cases?.notes.find(
      ({note, rx, enter, leave}) => rx !== null && note.rx !== undefined && note.rx.from < scene.from && enter < scene.from && leave > scene.from && leave - scene.from <= WAIT_MOST,
    );
    if (!over) return;
    const wait = Math.min(over.leave - scene.from, scene.durationInFrames - DISSOLVE_FRAMES);
    if (wait <= 0) return;
    out[index] = {...out[index]!, wait};
    out[index - 1] = {...out[index - 1]!, holds: wait};
  });
  return out;
}

/**
 * The frame of a scene at which a card over the stage starts to cover its picture, if one does while the scene is
 * on: the first such window that reaches into the scene. A scene no card covers is handed nothing.
 */
export function coveredFrom(covers: readonly SubscribeWindow[], from: number, durationInFrames: number): {coveredFrom?: number} {
  const window = covers.find((cover) => cover.from < from + durationInFrames && cover.from + cover.durationInFrames > from);
  return window ? {coveredFrom: Math.max(0, window.from - from)} : {};
}

/**
 * Which scenes open a new part of a video with parts: the first teach scene of each part, and the recap. The
 * scene that asks for a subscription mid-way opens nothing, whether it names a part or not, and a video without
 * roles (a 59-second Short) has no such scene.
 */
export function partOpenings(scenes: ReadonlyArray<{role?: string; part?: string}>): boolean[] {
  let teaching: string | undefined;
  return scenes.map((scene) => {
    if (scene.role === 'recap') return true;
    if (scene.role !== 'teach' || scene.part === teaching) return false;
    teaching = scene.part;
    return true;
  });
}
