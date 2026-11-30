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
import {narrationTakeKey} from '../tts/narrate';
import {narrationPace, paceOf} from '../tts/persona';
import {stageFor, type Rect} from '../video/theme';
import {brandFor, type Config} from './config';
import {previewTiming} from './inspect';
import {outputPaths} from './paths';
import {loadStoryboard} from './produce';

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
  const {storyboard, warnings} = loadStoryboard(topicId, config.languages, {stage, pace: paceOf(config)});
  const out = outputPaths(topicId, language);
  // A saved timing is the take's only while the narration would be recorded as that same take now.
  const {timing, reason} = previewTiming(storyboard, language, out.timing, {takeKey: narrationTakeKey(storyboard, language, config), pace: narrationPace(config, storyboard, language)});
  const props = resolveStoryboard(storyboard, timing, {brand, episode: options.episode});
  // Frames in another template, or with captions, are kept apart from the ones in the channel's own look.
  const sample = options.template || options.captions ? {sample: options.template ?? config.brand.template, captions: options.captions === true} : null;
  return {props, warnings, stage, timing, reason, folder: sample ? outputPaths(topicId, language, sample).stills : out.stills};
}
