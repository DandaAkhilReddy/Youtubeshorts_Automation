/**
 * One topic, one language -> one finished, verified 59-second MP4.
 *
 *   storyboard -> voice take -> timeline -> mix -> render -> mux -> verify
 *
 * A run without a voice goes through the same stages, but everything it writes
 * lands in a preview folder of its own: only a narrated run touches the files
 * that can be published.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {checkMusic, mixTrack, type MixReport} from '../audio/mix';
import {readWavMono, writeWav} from '../audio/pcm';
import {voicePauses} from '../audio/quiet';
import {seedFromText, synthPad} from '../audio/synth';
import {TOTAL_SAMPLES} from '../core/constants';
import type {TemplateId} from '../core/brand';
import {LANGUAGE_INFO, type Language} from '../core/languages';
import {resolveStoryboard} from '../core/resolve';
import {buildSrt} from '../core/srt';
import type {AnyStoryboard, Storyboard} from '../core/storyboard';
import {estimateTiming, type VoiceTiming} from '../core/timing';
import {formatIssues, type VoicedOf} from '../core/validate';
import {muxShort} from '../render/mux';
import {renderShort} from '../render/render';
import {formatReport, verifyShort, type VerifyReport} from '../render/verify';
import {narrate, narrationCost, narrationTakeKey, type NarrationResult} from '../tts/narrate';
import {PersonaError, narrationPace, paceOf} from '../tts/persona';
import {stageFor} from '../video/theme';
import {brandFor, type Config} from './config';
import {inspectStoryboard, missingLanguagesNote, narrationFingerprint, takeOnlyIssues, voicedNarrations, type InspectOptions, type SavedTiming} from './inspect';
import {languageFingerprint} from './madeFrom';
import {PATHS, outputPaths, storyboardPath} from './paths';

export type ProduceOptions = {
  topicId: string;
  language: Language;
  config: Config;
  /** Position in the series, shown in the header. */
  episode?: number | null;
  /**
   * "tts" generates the real voice-over (spends ElevenLabs credits unless cached).
   * "cached" reuses the take already recorded for this narration and fails if there is none: free, for re-rendering.
   * "silent" skips the voice and times the animation from text length: free, for checking visuals.
   * It writes a preview under out/<topic>/<lang>/preview/ and leaves the narrated video alone.
   */
  voice: 'tts' | 'cached' | 'silent';
  /**
   * Draw the video in this template instead of the channel's, as a sample to compare templates by.
   * It lands in out/<topic>/<lang>/templates/<template>/, is never the video that gets uploaded, and
   * never pays for a voice: it takes the recorded take ("cached") or none ("silent").
   */
  sample?: TemplateId;
  /**
   * With `sample`: burn captions into it whatever the channel's brand says, so the owner can see them before
   * switching them on. It lands in a folder of its own, out/<topic>/<lang>/templates/<template>-captions/.
   */
  captions?: boolean;
  concurrency?: number | null;
  onStage?: (stage: string) => void;
  onRenderProgress?: (fraction: number) => void;
};

export type ProduceResult = {
  topicId: string;
  language: Language;
  /** The narrated video, or the preview when the run had no voice. */
  video: string;
  /** SubRip captions in the spoken language, when a real voice take exists. */
  captions: string | null;
  verify: VerifyReport;
  narration: NarrationResult['stats'] | null;
  mix: MixReport | null;
  warnings: string[];
};

/**
 * What a run records next to its video as report.json.
 *
 * For a narrated run it is also the proof an upload asks for: the hashes tie
 * the report to what its language's video is made from in the storyboard and
 * to one MP4, so a video can be shown to be the one this pipeline made, with a
 * voice, from the storyboard as it is now.
 */
export type ProduceReport = {
  verify: VerifyReport;
  /** Null for a preview without a voice. */
  narration: NarrationResult['stats'] | null;
  mix: MixReport | null;
  warnings: string[];
  /** SHA-256 of the storyboard file the video was made from. */
  storyboardSha256: string;
  /**
   * The fingerprint of what this language's video is made from in it (`languageFingerprint`, src/pipeline/madeFrom.ts):
   * the shared pictures and this language's narration, narrator and YouTube text. A report written before it existed
   * has none: then the whole file has to match.
   */
  storyboardLanguageSha256?: string;
  /** SHA-256 of the finished MP4. */
  videoSha256: string;
  /** The template the video was drawn in. A report written before there were templates has none: that video is in the first one. */
  template?: TemplateId;
  /** Whether captions were burned in. A report written before they could be has none: they were not. */
  burnCaptions?: boolean;
};

/** The stages that take a browser, minutes or money. Tests replace them. */
export type ProduceStages = {
  checkMusic: typeof checkMusic;
  narrate: typeof narrate;
  mixTrack: typeof mixTrack;
  renderShort: typeof renderShort;
  muxShort: typeof muxShort;
  verifyShort: typeof verifyShort;
};

export const sha256File = (file: string): string => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');

export type LoadedStoryboard = {
  storyboard: Storyboard;
  /** Validator and layout warnings, and a note when configured languages are missing. */
  warnings: string[];
  /** Configured languages the storyboard has no narration for. */
  missingLanguages: Language[];
  /** SHA-256 of the file as it was read. */
  sha256: string;
};

/**
 * Read and fully check a storyboard from content/storyboards.
 *
 * `languages` are the ones the channel publishes in; a storyboard that lacks
 * some of them loads, with a warning that says so. It is laid out on the
 * channel's stage unless `options` names the stage of a video drawn otherwise.
 */
export function loadStoryboard(topicId: string, languages: readonly Language[], options: InspectOptions = {}): LoadedStoryboard {
  const file = storyboardPath(topicId);
  if (!fs.existsSync(file)) throw new Error(`No storyboard for "${topicId}" at ${path.relative(PATHS.root, file)}`);
  const bytes = fs.readFileSync(file);
  const inspection = inspectStoryboard(JSON.parse(bytes.toString('utf8')), languages, options);
  if (!inspection.ok) throw new Error(`Storyboard "${topicId}" is invalid:\n${formatIssues(inspection.issues)}`);
  if (inspection.storyboard.topicId !== topicId) {
    throw new Error(`Storyboard file ${topicId}.json declares topicId "${inspection.storyboard.topicId}"; they must match`);
  }
  const warnings = inspection.issues.map((issue) => `${issue.path}: ${issue.message}`);
  const missing = missingLanguagesNote(inspection.missingLanguages);
  if (missing !== null) warnings.push(missing);
  return {
    storyboard: inspection.storyboard,
    warnings,
    missingLanguages: inspection.missingLanguages,
    sha256: crypto.createHash('sha256').update(bytes).digest('hex'),
  };
}

/**
 * Which narrations a run that makes `languages` with `voice` counts as voiced already, as they stand, so that the
 * length estimate holds them to their take (src/core/validate.ts): one recorded as the take it would be recorded as
 * now, which is reused rather than voiced again and says itself whether it fits; with "cached", each it makes, since
 * nothing else is used (one without a take is refused before anything); and otherwise those the records of their
 * video count (`voicedNarrations`). One that a "tts" run would voice, even again because its take is gone, has to fit
 * the estimate before it is paid for. `produceShort` decides so, and so do the checks of a storyboard before it: the
 * MCP tool produce_short before it asks for the spend, previews (`stills`, preview_frames), and the daily and weekly
 * runs.
 */
export function voicedAlready(languages: readonly Language[], voice: ProduceOptions['voice'], config: Config): VoicedOf {
  const records = voicedNarrations();
  return (storyboard, language) => {
    const made = languages.includes(language);
    if ((made && voice === 'cached') || takeRecorded(storyboard, language, config)) return true;
    return made && voice === 'tts' ? false : records(storyboard, language);
  };
}

/** Whether a language's narration is recorded as the take it would be recorded as now, which is reused for free. */
function takeRecorded(storyboard: AnyStoryboard, language: Language, config: Config): boolean {
  // A scene without the narration has no take of it; the validator says what is missing.
  if (storyboard.scenes.some((scene) => scene.narration[language] === undefined)) return false;
  try {
    return narrationCost(storyboard, language, config).recorded;
  } catch (error) {
    // A narrator the config cannot voice has no take; narrate says so before anything is paid for.
    if (error instanceof PersonaError) return false;
    throw error;
  }
}

/** The built-in background bed for a topic: its own key and chord order, generated once and reused. */
function padFile(topicId: string): string {
  const file = path.join(PATHS.audioCache, `pad-${topicId}.wav`);
  if (!fs.existsSync(file)) {
    const [left, right] = synthPad(TOTAL_SAMPLES, seedFromText(topicId));
    writeWav(file, [left, right]);
  }
  return file;
}

function musicFile(config: Config, topicId: string): string | null {
  const music = config.audio.music;
  if (music === 'none') return null;
  if (music === 'pad') return padFile(topicId);
  const file = path.isAbsolute(music) ? music : path.join(PATHS.root, music);
  if (!fs.existsSync(file)) throw new Error(`audio.music points to "${music}", which does not exist`);
  return file;
}

export async function produceShort(options: ProduceOptions, stages: Partial<ProduceStages> = {}): Promise<ProduceResult> {
  const {topicId, language, config} = options;
  const run: ProduceStages = {checkMusic, narrate, mixTrack, renderShort, muxShort, verifyShort, ...stages};
  const stage = (name: string): void => options.onStage?.(name);
  const narrated = options.voice !== 'silent';
  if (options.sample !== undefined && options.voice === 'tts') {
    throw new Error('A template sample never pays for a voice-over: make it with the recorded take ("cached") or without a voice ("silent").');
  }
  if (options.captions && options.sample === undefined) {
    throw new Error('Captions can be switched on for a template sample only. For the channel\'s own videos, set "burnCaptions" under "brand" in config/channel.json.');
  }
  const captioned = options.sample !== undefined && options.captions === true;
  const out = outputPaths(topicId, language, options.sample !== undefined ? {sample: options.sample, ...(captioned ? {captions: true} : {})} : narrated ? 'final' : 'preview');
  // The look the video is drawn in, and so the stage its diagrams are laid out on, which the checks below use too.
  const brand = {...brandFor(config, language), ...(options.sample !== undefined ? {template: options.sample} : {}), ...(captioned ? {burnCaptions: true} : {})};
  const diagramStage = stageFor(brand);
  fs.mkdirSync(out.dir, {recursive: true});
  // A run that stops halfway must not leave the previous video looking like the result of this one.
  // The report goes first: without it nothing in the folder can be published.
  for (const file of [out.report, out.video, out.captions]) fs.rmSync(file, {force: true});

  stage('storyboard');
  // A narration made from its recorded take is held to that take, not to the estimate (`voicedAlready`): a pace measured
  // after it was voiced changes neither. One about to be voiced, even again because its take is gone, is estimated.
  const voiced = voicedAlready([language], options.voice, config);
  const {storyboard, warnings, sha256: storyboardSha256} = loadStoryboard(topicId, config.languages, {stage: diagramStage, pace: paceOf(config), voiced});
  if (storyboard.scenes.some((scene) => scene.narration[language] === undefined)) {
    throw new Error(`Storyboard "${topicId}" has no ${LANGUAGE_INFO[language].name} narration (narration.${language}). Add it to every scene, with a youtube.${language} block.`);
  }

  // A music file that cannot be used has to be found out now, before a voice-over is paid for.
  const music = musicFile(config, topicId);
  if (music !== null) await run.checkMusic(music);

  let timing: VoiceTiming;
  let narration: NarrationResult | null = null;
  if (narrated) {
    stage('voice');
    narration = await run.narrate({storyboard, language, config, outputFile: out.voice, cachedOnly: options.voice === 'cached'});
    timing = narration.timing;
    warnings.push(...narration.warnings);
    // The storyboard was checked with timing estimated from its text. Now it is known when things really happen.
    for (const issue of takeOnlyIssues(storyboard, timing, {stage: diagramStage, pace: paceOf(config)})) warnings.push(`${issue.path}: ${issue.message}`);
  } else {
    // At the pace of the voice that will read it, as validate estimated it.
    timing = estimateTiming(storyboard, language, narrationPace(config, storyboard, language));
    writeWav(out.voice, [new Float32Array(TOTAL_SAMPLES)]);
  }
  // Which take it is, so that a preview keeps this timing only while the same take would be recorded.
  const takeKey = narrated ? narrationTakeKey(storyboard, language, config) : null;
  const savedTiming: SavedTiming & {narration: NarrationResult['stats'] | null} = {
    timing,
    narration: narration?.stats ?? null,
    narrationSha256: narrationFingerprint(storyboard, language),
    ...(takeKey !== null ? {takeKey} : {}),
  };
  fs.writeFileSync(out.timing, JSON.stringify(savedTiming, null, 2));

  stage('mix');
  let mix: MixReport | null = null;
  if (!narrated && music === null) {
    // Nothing to normalise: write silence of the exact length.
    writeWav(out.mix, [new Float32Array(TOTAL_SAMPLES), new Float32Array(TOTAL_SAMPLES)]);
  } else {
    mix = await run.mixTrack({voice: out.voice, music, musicGainDb: config.audio.musicGainDb, targetLufs: config.audio.targetLufs, output: out.mix});
    if (mix.normalization !== 'linear') warnings.push('Loudness had to be set with dynamic compression instead of a plain gain; check the mix by ear.');
  }

  stage('render');
  const props = resolveStoryboard(storyboard, timing, {brand, episode: options.episode ?? null});
  fs.writeFileSync(out.props, JSON.stringify(props));
  await run.renderShort(props, out.silentVideo, {
    concurrency: options.concurrency ?? null,
    onProgress: options.onRenderProgress ? (p) => options.onRenderProgress?.(p.progress) : undefined,
  });

  stage('mux');
  await run.muxShort(out.silentVideo, out.mix, out.video);

  let captions: string | null = null;
  if (timing.source === 'tts') {
    // A line of the caption track comes up as its voice comes back after a pause, which the voice track knows better than the alignment.
    const voice = readWavMono(out.voice);
    fs.writeFileSync(out.captions, buildSrt(timing, voice === null ? [] : voicePauses(voice)));
    captions = out.captions;
  }

  stage('verify');
  // A preview has no narration to measure, so only the structural checks apply to it.
  const verify = await run.verifyShort(out.video, {deep: narrated});
  const report: ProduceReport = {
    verify,
    narration: narration?.stats ?? null,
    mix,
    warnings,
    storyboardSha256,
    storyboardLanguageSha256: languageFingerprint(storyboard, language),
    videoSha256: sha256File(out.video),
    template: brand.template,
    burnCaptions: brand.burnCaptions,
  };
  fs.writeFileSync(out.report, JSON.stringify(report, null, 2));
  if (!verify.ok) throw new Error(`The finished video failed verification and must not be published:\n${formatReport(verify)}`);

  return {topicId, language, video: out.video, captions, verify, narration: narration?.stats ?? null, mix, warnings};
}
