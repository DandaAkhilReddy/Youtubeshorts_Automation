/**
 * What a preview frame is drawn from, worked out in one place for `npm run yts
 * -- stills` and the MCP tool preview_frames, so the two cannot disagree:
 *
 *  - the look: the channel's for the language, or another template, or with
 *    burned-in captions when asked (those are kept in a folder of their own);
 *  - the storyboard, checked on the stage it is drawn on;
 *  - the timing of the take its narration would be recorded as now, or an
 *    estimate that says why (another narrator, voice or setting, an edited
 *    narration, no take yet).
 *
 * And which frames are worth looking at, for a contact sheet (`stills
 * --sheet`): one a little after every cue, a dozen to a picture.
 */
import {withClipFrames} from './photos';
import fs from 'node:fs';
import {readWavMono} from '../audio/pcm';
import {voicePauses} from '../audio/quiet';
import type {CastDesignId, TemplateId} from '../core/brand';
import {shapeOf, type FormatId} from '../core/format';
import type {Language} from '../core/languages';
import {resolveStoryboard, type RenderProps} from '../core/resolve';
import type {AnyStoryboard} from '../core/storyboard';
import type {VoiceTiming} from '../core/timing';
import {sceneCueRefs, validateStoryboard, type ValidationResult} from '../core/validate';
import {narrationTakeKey} from '../tts/narrate';
import {endingTempoOf, narrationEndingTempo, narrationPacing, narrationTempo, paceOf, voiceTempoOf} from '../tts/persona';
import type {SheetTile} from '../video/Sheet';
import {stageFor, type Rect} from '../video/theme';
import {brandFor, spokenBrandOf, type Config} from './config';
import {previewTiming} from './inspect';
import {outputPaths} from './paths';
import {loadStoryboard, voicedAlready} from './produce';

export type PreviewOptions = {
  /** Draw in this template instead of the channel's. */
  template?: TemplateId;
  /** Draw with burned-in captions, whatever the channel says. */
  captions?: boolean;
  /** Draw the channel's cast in this design, whatever the channel says: a 3-minute Short only, never with captions. */
  cast?: CastDesignId;
  /** The number in the header's circle: the topic's place in the curriculum, as produce writes it. */
  episode: number | null;
  /** The format previewed: the topic's 59-second storyboard unless another is named (content/shorts3 for the 3-minute Short). */
  format?: FormatId;
};

export type Preview = {
  /** The storyboard the frames are of. */
  storyboard: AnyStoryboard;
  props: RenderProps;
  /** What checking the storyboard on that stage found. */
  warnings: string[];
  /** The stage the diagram is laid out on: shorter with burned-in captions. */
  stage: Rect;
  timing: VoiceTiming;
  /** Why the timing is the take's or an estimate, in words. */
  reason: string;
  /** Where the frames go: the topic's stills, or those of a sample in another look. */
  folder: string;
  /** Where contact sheets of the frames go: next to that folder. */
  sheets: string;
};

export function previewOf(topicId: string, language: Language, config: Config, options: PreviewOptions): Preview {
  const format: FormatId = options.format ?? 'short59';
  if (options.cast !== undefined) {
    if (format !== 'short3') throw new Error('The cast plays in 3-minute Shorts only: preview it with --format short3.');
  }
  const brand = {
    ...brandFor(config, language),
    ...(options.template ? {template: options.template} : {}),
    ...(options.captions ? {burnCaptions: true} : {}),
    ...(options.cast !== undefined ? {cast: {design: options.cast}} : {}),
  };
  const stage = stageFor(brand, format);
  // Nothing is voiced for a preview: a narration with a recorded take is held to that take, as a run would hold it.
  const {storyboard, warnings} = loadStoryboard<FormatId>(topicId, config.languages, {stage, pace: paceOf(config), voiceTempo: voiceTempoOf(config), endingTempo: endingTempoOf(config), voiced: voicedAlready([language], 'silent', config), format, series: spokenBrandOf(config)});
  const out = outputPaths(topicId, language, 'final', format);
  // A saved timing is the take's only while the narration would be recorded as that same take now.
  const {timing, reason} = previewTiming(storyboard, language, out.timing, {
    takeKey: narrationTakeKey(storyboard, language, config),
    pace: narrationPacing(config, storyboard, language),
    voiceTempo: narrationTempo(config, storyboard, language),
    endingTempo: narrationEndingTempo(config, storyboard, language),
  });
  // A timing measured from a take was saved with that take's voice track: its pauses place the burned-in caption
  // pages as the video places them.
  const recorded = timing.source === 'tts' && fs.existsSync(out.voice) ? readWavMono(out.voice) : null;
  const props = withClipFrames(resolveStoryboard(storyboard, timing, {brand, episode: options.episode, pauses: recorded !== null ? voicePauses(recorded) : []}));
  // Frames in another template, with captions or with the cast, are kept apart from the ones in the channel's own look.
  const sample =
    options.template || options.captions || options.cast !== undefined
      ? {sample: options.template ?? config.brand.template, captions: options.captions === true, ...(options.cast !== undefined ? {cast: options.cast} : {})}
      : null;
  const shown = sample ? outputPaths(topicId, language, sample, format) : out;
  return {storyboard, props, warnings, stage, timing, reason, folder: shown.stills, sheets: shown.sheets};
}

/** How long after a cue its tile is taken, in frames: what the cue starts has come in by then, and is still fresh. */
export const SHEET_FRAMES_AFTER_CUE = 12;

/** A cue as a sheet writes it: a marker of the narration in its braces, "@start" and the like as they are. */
const cueName = (at: string): string => (at.startsWith('@') ? at : `{${at}}`);

/** The cues of each scene with the frame of the video each fires at, earliest first, steps on one frame together. */
function firedCues(storyboard: AnyStoryboard, props: RenderProps): Array<Array<{frame: number; cues: string[]}>> {
  return props.scenes.map((scene, index) => {
    const refs = sceneCueRefs(storyboard.scenes[index]!);
    const steps = scene.visual.type === 'sequence' ? scene.visual.messages : scene.visual.steps;
    const fired = new Map<number, string[]>();
    // The cards of an agenda or a recap have steps no cue is written for: the cards of a recap come in as its scene
    // starts, and an agenda's sweep follows its last card. Such a step is named for what it does.
    const cards = scene.visual.type === 'agenda' || scene.visual.type === 'recap';
    steps.forEach((step, order) => {
      // A resolved step says where its author listed it, which is where its cue is written.
      const ref = cards && step.listed === undefined ? undefined : refs[step.listed ?? order];
      const cue = ref ? cueName(ref.at) : cards && 'do' in step && step.frame > 0 ? `@${step.do}` : '@start';
      const known = fired.get(scene.from + step.frame) ?? [];
      fired.set(scene.from + step.frame, known);
      if (!known.includes(cue)) known.push(cue);
    });
    return [...fired].sort(([a], [b]) => a - b).map(([frame, cues]) => ({frame, cues}));
  });
}

/**
 * The tiles of the contact sheets of a video: the frames asked for, or without any, one a little after every cue
 * (`SHEET_FRAMES_AFTER_CUE`), still inside the scene the cue belongs to. A tile says its scene and the cue it shows:
 * the one it was taken for, or for a frame that was asked for, the last one fired by then in its scene.
 */
export function sheetTiles(storyboard: AnyStoryboard, props: RenderProps, frames?: readonly number[]): SheetTile[] {
  const fired = firedCues(storyboard, props);
  const last = shapeOf(props).durationInFrames - 1;
  if (frames !== undefined) {
    return frames.map((asked) => {
      const frame = Math.min(Math.max(0, Math.round(asked)), last);
      const index = Math.max(0, props.scenes.findIndex((scene) => frame < scene.from + scene.durationInFrames));
      const before = fired[index]!.filter((cue) => cue.frame <= frame).at(-1);
      return {frame, label: [props.scenes[index]!.id, ...(before?.cues ?? [])].join(' ')};
    });
  }
  const tiles: SheetTile[] = [];
  props.scenes.forEach((scene, index) => {
    for (const {frame, cues} of fired[index]!) {
      const shown = Math.min(frame + SHEET_FRAMES_AFTER_CUE, scene.from + scene.durationInFrames - 1, last);
      const tile = tiles.at(-1);
      // Two cues so close to the end of their scene that they are looked at on one frame share its tile.
      if (tile && tile.frame === shown) tile.label = `${tile.label} ${cues.join(' ')}`;
      else tiles.push({frame: shown, label: [scene.id, ...cues].join(' ')});
    }
  });
  return tiles;
}

/** What `npm run yts -- stills` is asked for: its options as the command line parsed them. */
export type StillsRequest = {
  language: Language;
  frames?: number[];
  template?: TemplateId;
  captions?: boolean;
  cast?: CastDesignId;
  /** The format previewed: the topic's 59-second storyboard unless another is named. */
  format?: FormatId;
  /** Draw contact sheets instead of one picture a frame: the frames asked for, or one after every cue, a dozen to a sheet. */
  sheet?: boolean;
};

export type StillsDeps = {
  renderStills: (props: RenderProps, frames: number[], outputDir: string) => Promise<string[]>;
  /** Draws contact sheets (`renderSheets` in src/render/render.ts). Only `--sheet` asks for it. */
  renderSheets?: (props: RenderProps, tiles: readonly SheetTile[], outputDir: string) => Promise<string[]>;
  /** Where each line the command prints goes. */
  log: (line: string) => void;
};

/**
 * `npm run yts -- stills`: the frames asked for (by default the middle of each scene), drawn as previewOf says, with
 * what checking the storyboard on that stage found, where each scene and step is, and what the timing is. The command
 * line hands its options over as they are, so `--captions` and `--template` reach previewOf. Returns the files drawn.
 */
export async function stills(topicId: string, request: StillsRequest, config: Config, episode: number | null, deps: StillsDeps): Promise<string[]> {
  const {storyboard, props, warnings, timing, reason, folder, sheets} = previewOf(topicId, request.language, config, {template: request.template, captions: request.captions, cast: request.cast, episode, format: request.format});
  for (const warning of warnings) deps.log(`warning: ${warning}`);
  for (const scene of props.scenes) {
    const steps = scene.visual.type === 'sequence' ? scene.visual.messages : scene.visual.steps;
    deps.log(`${scene.id} (${scene.visual.type}): frames ${scene.from}-${scene.from + scene.durationInFrames - 1}, steps at ${steps.map((s) => scene.from + s.frame).join(', ') || 'none'}`);
  }
  let files: string[];
  if (request.sheet) {
    if (!deps.renderSheets) throw new Error('Contact sheets were asked for, but nothing here can draw them.');
    const tiles = sheetTiles(storyboard, props, request.frames);
    files = await deps.renderSheets(props, tiles, sheets);
    deps.log(`${tiles.length} frame${tiles.length === 1 ? '' : 's'} on ${files.length} sheet${files.length === 1 ? '' : 's'}${request.frames ? '' : `: one ${SHEET_FRAMES_AFTER_CUE} frames after every cue`}.`);
  } else {
    const frames = request.frames ?? props.scenes.map((scene) => scene.from + Math.floor(scene.durationInFrames / 2));
    files = await deps.renderStills(props, frames, folder);
  }
  deps.log(`Timing: ${timing.source}. ${reason}`);
  return files;
}

/**
 * How scripts/stills.ts checks the storyboard file it draws frames of, in `language`, as previewOf checks a topic's:
 * at the pace of each narrator's voice, and with a narration whose take is recorded, or whose video is out, held to
 * that take rather than to the estimate (`voicedAlready`), since nothing is voiced for a preview. A pace written after
 * the take stops no preview; a narration still to be voiced has to fit the estimate.
 */
export function checkPreviewFile(input: unknown, language: Language, config: Config): ValidationResult {
  return validateStoryboard(input, {pace: paceOf(config), voiceTempo: voiceTempoOf(config), endingTempo: endingTempoOf(config), voiced: voicedAlready([language], 'silent', config)});
}

/**
 * The same check for a storyboard file of whichever version it is: a file with `schemaVersion` 2 is checked as a
 * 3-minute Short, any other as a 59-second one. scripts/stills.ts draws frames of either.
 *
 * A file drawn that way need not be one of the channel's videos (the fixtures of the tests are drawn so), so it is not
 * held to the opening and ending of the channel's series (`series` in src/core/validate.ts): validate, previews and
 * produce hold a topic's storyboard to them.
 */
export function checkPreviewFileOfAnyFormat(input: unknown, language: Language, config: Config): ValidationResult<AnyStoryboard> {
  const format: FormatId = typeof input === 'object' && input !== null && (input as {schemaVersion?: unknown}).schemaVersion === 2 ? 'short3' : 'short59';
  return validateStoryboard<FormatId>(input, {pace: paceOf(config), voiceTempo: voiceTempoOf(config), endingTempo: endingTempoOf(config), voiced: voicedAlready([language], 'silent', config), format});
}
