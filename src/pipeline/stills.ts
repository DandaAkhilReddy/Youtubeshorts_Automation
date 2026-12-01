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
 */
import type {TemplateId} from '../core/brand';
import type {Language} from '../core/languages';
import {resolveStoryboard, type RenderProps} from '../core/resolve';
import type {VoiceTiming} from '../core/timing';
import {validateStoryboard, type ValidationResult} from '../core/validate';
import {narrationTakeKey} from '../tts/narrate';
import {narrationPace, paceOf} from '../tts/persona';
import {stageFor, type Rect} from '../video/theme';
import {brandFor, type Config} from './config';
import {previewTiming} from './inspect';
import {outputPaths} from './paths';
import {loadStoryboard, voicedAlready} from './produce';

export type PreviewOptions = {
  /** Draw in this template instead of the channel's. */
  template?: TemplateId;
  /** Draw with burned-in captions, whatever the channel says. */
  captions?: boolean;
  /** The number in the header's circle: the topic's place in the curriculum, as produce writes it. */
  episode: number | null;
};

export type Preview = {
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
};

export function previewOf(topicId: string, language: Language, config: Config, options: PreviewOptions): Preview {
  const brand = {...brandFor(config, language), ...(options.template ? {template: options.template} : {}), ...(options.captions ? {burnCaptions: true} : {})};
  const stage = stageFor(brand);
  // Nothing is voiced for a preview: a narration with a recorded take is held to that take, as a run would hold it.
  const {storyboard, warnings} = loadStoryboard(topicId, config.languages, {stage, pace: paceOf(config), voiced: voicedAlready([language], 'silent', config)});
  const out = outputPaths(topicId, language);
  // A saved timing is the take's only while the narration would be recorded as that same take now.
  const {timing, reason} = previewTiming(storyboard, language, out.timing, {takeKey: narrationTakeKey(storyboard, language, config), pace: narrationPace(config, storyboard, language)});
  const props = resolveStoryboard(storyboard, timing, {brand, episode: options.episode});
  // Frames in another template, or with captions, are kept apart from the ones in the channel's own look.
  const sample = options.template || options.captions ? {sample: options.template ?? config.brand.template, captions: options.captions === true} : null;
  return {props, warnings, stage, timing, reason, folder: sample ? outputPaths(topicId, language, sample).stills : out.stills};
}

/** What `npm run yts -- stills` is asked for: its options as the command line parsed them. */
export type StillsRequest = {language: Language; frames?: number[]; template?: TemplateId; captions?: boolean};

export type StillsDeps = {
  renderStills: (props: RenderProps, frames: number[], outputDir: string) => Promise<string[]>;
  /** Where each line the command prints goes. */
  log: (line: string) => void;
};

/**
 * `npm run yts -- stills`: the frames asked for (by default the middle of each scene), drawn as previewOf says, with
 * what checking the storyboard on that stage found, where each scene and step is, and what the timing is. The command
 * line hands its options over as they are, so `--captions` and `--template` reach previewOf. Returns the files drawn.
 */
export async function stills(topicId: string, request: StillsRequest, config: Config, episode: number | null, deps: StillsDeps): Promise<string[]> {
  const {props, warnings, timing, reason, folder} = previewOf(topicId, request.language, config, {template: request.template, captions: request.captions, episode});
  for (const warning of warnings) deps.log(`warning: ${warning}`);
  for (const scene of props.scenes) {
    const steps = scene.visual.type === 'sequence' ? scene.visual.messages : scene.visual.steps;
    deps.log(`${scene.id} (${scene.visual.type}): frames ${scene.from}-${scene.from + scene.durationInFrames - 1}, steps at ${steps.map((s) => scene.from + s.frame).join(', ') || 'none'}`);
  }
  const frames = request.frames ?? props.scenes.map((scene) => scene.from + Math.floor(scene.durationInFrames / 2));
  const files = await deps.renderStills(props, frames, folder);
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
  return validateStoryboard(input, {pace: paceOf(config), voiced: voicedAlready([language], 'silent', config)});
}
