/**
 * One topic, one language -> one finished, verified MP4: a 59-second Short, or
 * the video of another format when one is asked for.
 *
 *   storyboard -> voice take -> timeline -> mix -> render -> mux -> verify
 *
 * A run without a voice goes through the same stages, but everything it writes
 * lands in a preview folder of its own: only a narrated run touches the files
 * that can be published.
 *
 * The format decides where the storyboard is read from and where the video
 * lands (src/pipeline/paths.ts), and the storyboard's own format decides the
 * shape of the video: every stage is handed the length worked out for this one
 * video (`videoLengthOf`), so the picture, the sound and the gate agree on it.
 */
import {withClipFrames} from './photos';
import fs from 'node:fs';
import path from 'node:path';
import {checkMusic, mixTrack, type MixReport} from '../audio/mix';
import {readWavMono, writeWav} from '../audio/pcm';
import {voicePauses} from '../audio/quiet';
import {seedFromText, synthPad} from '../audio/synth';
import type {CastDesignId, TemplateId} from '../core/brand';
import {FPS, SAMPLE_RATE} from '../core/constants';
import {DEFAULT_FORMAT, burnsCaptions, castDrawnIn, longestLength, type Format, type FormatId} from '../core/format';
import {LANGUAGE_INFO, type Language} from '../core/languages';
import {resolveStoryboard} from '../core/resolve';
import {buildSrt} from '../core/srt';
import type {AnyStoryboard} from '../core/storyboard';
import {endingFrom, estimateTiming, formatOf, videoLengthOf, type VoiceTiming} from '../core/timing';
import {SHORT3_RULES, stillStretches, type VoicedOf} from '../core/validate';
import {muxShort} from '../render/mux';
import {renderShort} from '../render/render';
import {formatReport, verifyShort, type VerifyReport} from '../render/verify';
import {narrate, narrationCost, narrationTakeKey, type NarrationResult} from '../tts/narrate';
import {PersonaError, endingTempoOf, narrationEndingTempo, narrationPacing, narrationTempo, paceOf, pacingOf, voiceTempoOf} from '../tts/persona';
import {encodeLevels, levelsOf} from '../video/cast/lipsync';
import {stageFor} from '../video/theme';
import {brandFor, spokenBrandOf, type Config} from './config';
import {narrationFingerprint, spokenFingerprint, takeOnlyIssues, voicedNarrations, type SavedTiming} from './inspect';
import {languageFingerprint} from './madeFrom';
import {PATHS, outputPaths} from './paths';
import {loadStoryboard, sha256File, type LoadedStoryboard} from './storyboardFile';

export type ProduceOptions = {
  topicId: string;
  language: Language;
  config: Config;
  /**
   * The format to make: the 59-second Short unless another is named. The topic's storyboard of that format is read
   * (content/shorts3 for the 3-minute Short), and the video lands in a folder of its own inside the topic's
   * (out/<topic>/<lang>/short3/), so a topic's 59-second video and its 3-minute one never replace each other.
   */
  format?: FormatId;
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
  /**
   * With `sample`: draw the channel's cast in this design whatever the channel's brand says, so the owner can see it
   * before turning it on. Only a 3-minute Short draws it, never with burned-in captions. It lands in a folder of its
   * own, out/<topic>/<lang>/short3/templates/<template>-cast-<design>/.
   */
  cast?: CastDesignId;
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
  /** The design the channel's cast was drawn in, or null for a video without it. A report written before there was a cast has none: it has none. */
  cast?: CastDesignId | null;
  /** The format the video was made in. A report written before there were formats has none: that video is a 59-second Short. */
  format?: FormatId;
  /**
   * The frames the video was planned to have, and the gate held it to. For a format that fits its narration it is what
   * `verify --format <format> --frames <n>` has to be told to check the file again. A report written before there
   * were formats has none: 1770.
   */
  frames?: number;
  /**
   * For a 3-minute Short with its voice: the narration its take says, as spoken (`spokenFingerprint`). Handing the
   * video over records it in content/manual-posts.json, which then counts that narration as voiced.
   */
  spokenSha256?: string;
  /**
   * How much faster than it was recorded the voice is played: the tempo of its narrator's voice in config/channel.json
   * as it was when the video was made. The take was stretched to it, its pitch kept, and the whole video was timed from
   * the take so played (src/tts/played.ts); a preview without a voice was estimated at its pace. Left out when 1, for
   * a voice played as recorded, as in the reports written before voices had a tempo. Named as `narration.voiceTempo`
   * is, and apart from `narration.tempo`, the timeline's own fit of the take as played.
   */
  voiceTempo?: number;
  /**
   * The tempo the ending of a 3-minute Short, its next scene and outro, was played at, when it was another than the
   * voice's tempo (`endingTempo` of its voice in config/channel.json, src/tts/played.ts): the take was cut in the pause
   * before the ending and each side played at its own tempo, or, for a preview, its estimate heard the ending so. Left
   * out when the whole video is played at one tempo, as in the reports written before endings had a tempo of their own.
   */
  endingTempo?: number;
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

// Reading a storyboard from where its format keeps it, fully checked, is src/pipeline/storyboardFile.ts: the lesson,
// which never records a voice, reads storyboards there too without loading anything that could.
export {loadStoryboard, sha256File, type LoadedStoryboard};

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

/**
 * The built-in background bed for a topic: its own key and chord order, generated once and reused. It is as long
 * as the longest video of the format, and the mix takes as much of it as a video needs: a format that fits its
 * narration has one bed per topic, whatever length each take gives its video. The bed of a 59-second Short is kept
 * under the name it always had; another format's is named after the format, so neither is played under the other.
 */
function padFile(topicId: string, format: Format): string {
  const file = path.join(PATHS.audioCache, format.id === DEFAULT_FORMAT ? `pad-${topicId}.wav` : `pad-${topicId}-${format.id}.wav`);
  if (!fs.existsSync(file)) {
    const [left, right] = synthPad(longestLength(format).samples, seedFromText(topicId));
    writeWav(file, [left, right]);
  }
  return file;
}

function musicFile(config: Config, topicId: string, format: Format): string | null {
  const music = config.audio.music;
  if (music === 'none') return null;
  if (music === 'pad') return padFile(topicId, format);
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
  const wanted: FormatId = options.format ?? DEFAULT_FORMAT;
  if (options.cast !== undefined) {
    if (options.sample === undefined) throw new Error('The cast can be drawn for a sample only. For the channel\'s own videos, set "cast" under "brand" in config/channel.json.');
    if (wanted !== 'short3') throw new Error('The cast plays in 3-minute Shorts only: make the sample with --format short3.');
  }
  const out = outputPaths(
    topicId,
    language,
    options.sample !== undefined ? {sample: options.sample, ...(captioned ? {captions: true} : {}), ...(options.cast !== undefined ? {cast: options.cast} : {})} : narrated ? 'final' : 'preview',
    wanted,
  );
  // The look the video is drawn in, and so the stage its diagrams are laid out on, which the checks below use too.
  const brand = {
    ...brandFor(config, language),
    ...(options.sample !== undefined ? {template: options.sample} : {}),
    ...(captioned ? {burnCaptions: true} : {}),
    ...(options.cast !== undefined ? {cast: {design: options.cast}} : {}),
  };
  const diagramStage = stageFor(brand, wanted);
  fs.mkdirSync(out.dir, {recursive: true});
  // A run that stops halfway must not leave the previous video looking like the result of this one.
  // The report goes first: without it nothing in the folder can be published.
  for (const file of [out.report, out.video, out.captions]) fs.rmSync(file, {force: true});

  stage('storyboard');
  // A narration made from its recorded take is held to that take, not to the estimate (`voicedAlready`): a pace measured
  // after it was voiced changes neither. One about to be voiced, even again because its take is gone, is estimated.
  const voiced = voicedAlready([language], options.voice, config);
  const {storyboard, warnings, sha256: storyboardSha256} = loadStoryboard<FormatId>(topicId, config.languages, {stage: diagramStage, pace: paceOf(config), voiceTempo: voiceTempoOf(config), endingTempo: endingTempoOf(config), voiced, format: wanted, series: spokenBrandOf(config)});
  if (storyboard.scenes.some((scene) => scene.narration[language] === undefined)) {
    throw new Error(`Storyboard "${topicId}" has no ${LANGUAGE_INFO[language].name} narration (narration.${language}). Add it to every scene, with a youtube.${language} block.`);
  }
  // The shape of the video is the storyboard's own: a storyboard of version 1 is a 59-second Short.
  const format = formatOf(storyboard);
  /** A 59-second Short is made exactly as it was before there were formats: no stage is told a length it has always known. */
  const fixed = format.id === DEFAULT_FORMAT;

  // A music file that cannot be used has to be found out now, before a voice-over is paid for.
  const music = musicFile(config, topicId, format);
  if (music !== null) await run.checkMusic(music);

  let timing: VoiceTiming;
  let narration: NarrationResult | null = null;
  if (narrated) {
    stage('voice');
    narration = await run.narrate({storyboard, language, config, outputFile: out.voice, cachedOnly: options.voice === 'cached'});
    timing = narration.timing;
    warnings.push(...narration.warnings);
    // The storyboard was checked with timing estimated from its text. Now it is known when things really happen.
    for (const issue of takeOnlyIssues(storyboard, timing, {stage: diagramStage, pace: pacingOf(config)})) warnings.push(`${issue.path}: ${issue.message}`);
  } else {
    // At the pace of the voice that will read it, as validate estimated it: as it is heard, at its tempo, and its ending at the ending's.
    timing = estimateTiming(storyboard, language, narrationPacing(config, storyboard, language));
  }
  // The tempo the voice was played at: the take's, as narrate played it, or for a preview the one its estimate assumed.
  const voiceTempo = narration !== null ? (narration.stats.voiceTempo ?? 1) : narrationTempo(config, storyboard, language);
  // And its ending's, when it was played at another: only a 3-minute Short has an ending.
  const endingTempo =
    narration !== null ? narration.stats.endingTempo : endingFrom(storyboard) !== null && narrationEndingTempo(config, storyboard, language) !== voiceTempo ? narrationEndingTempo(config, storyboard, language) : undefined;
  // How long this video is, to the frame: 59 s, or in a format that fits its narration, a tail after the last word of this timing.
  const length = videoLengthOf(timing, format);
  if (!narrated) writeWav(out.voice, [new Float32Array(length.samples)]);
  // Which take it is, so that a preview keeps this timing only while the same take would be recorded and played at the same tempo.
  const takeKey = narrated ? narrationTakeKey(storyboard, language, config) : null;
  const savedTiming: SavedTiming & {narration: NarrationResult['stats'] | null} = {
    timing,
    narration: narration?.stats ?? null,
    narrationSha256: narrationFingerprint(storyboard, language),
    ...(takeKey !== null ? {takeKey} : {}),
    ...(narrated && voiceTempo !== 1 ? {voiceTempo} : {}),
    ...(narrated && endingTempo !== undefined ? {endingTempo} : {}),
  };
  fs.writeFileSync(out.timing, JSON.stringify(savedTiming, null, 2));

  stage('mix');
  let mix: MixReport | null = null;
  if (!narrated && music === null) {
    // Nothing to normalise: write silence of the exact length.
    writeWav(out.mix, [new Float32Array(length.samples), new Float32Array(length.samples)]);
  } else {
    mix = await run.mixTrack({voice: out.voice, music, musicGainDb: config.audio.musicGainDb, targetLufs: config.audio.targetLufs, output: out.mix, ...(fixed ? {} : {totalSamples: length.samples})});
    if (mix.normalization !== 'linear') warnings.push('Loudness had to be set with dynamic compression instead of a plain gain; check the mix by ear.');
  }

  stage('render');
  // The recorded voice, where there is one: the cast's mouth follows it, and a caption, burned in or in the caption
  // track, comes up as its voice comes back after a pause, which the voice track knows better than the alignment.
  const recorded = timing.source === 'tts' || narrated ? readWavMono(out.voice) : null;
  const pauses = timing.source === 'tts' && recorded !== null ? voicePauses(recorded) : [];
  // A clip behind a scene is held to the length of its file: its last frame is held, or it loops (src/pipeline/photos.ts).
  const resolved = withClipFrames(resolveStoryboard(storyboard, timing, {brand, episode: options.episode ?? null, pauses}));
  // The cast's mouth follows the voice track itself where there is one: it shuts exactly where the voice is silent.
  const voiceTrack = narrated && resolved.speech !== undefined ? recorded : null;
  const props = voiceTrack !== null ? {...resolved, speechLevels: encodeLevels(levelsOf(voiceTrack, SAMPLE_RATE, FPS))} : resolved;
  if (narrated && storyboard.schemaVersion === 2) {
    // The storyboard was held to a picture that never stands long by the estimate. This is how long it stands with the take.
    for (const stretch of stillStretches(props)) {
      // To a tenth of a second, as validate counts it.
      const seconds = Math.round(((stretch.to - stretch.from) / FPS) * 10) / 10;
      if (seconds > SHORT3_RULES.still.warningSeconds) {
        warnings.push(`scenes[${stretch.scene}].visual: with the recorded ${LANGUAGE_INFO[language].name} voice, nothing new is drawn for ${seconds.toFixed(1)} s from ${(stretch.from / FPS).toFixed(1)} s, in scene "${storyboard.scenes[stretch.scene]!.id}".`);
      }
    }
  }
  fs.writeFileSync(out.props, JSON.stringify(props));
  await run.renderShort(props, out.silentVideo, {
    concurrency: options.concurrency ?? null,
    onProgress: options.onRenderProgress ? (p) => options.onRenderProgress?.(p.progress) : undefined,
  });

  stage('mux');
  if (fixed) await run.muxShort(out.silentVideo, out.mix, out.video);
  else await run.muxShort(out.silentVideo, out.mix, out.video, length);

  let captions: string | null = null;
  if (timing.source === 'tts') {
    // A line of the caption track comes up as its voice comes back after a pause, as the burned-in pages do.
    fs.writeFileSync(out.captions, buildSrt(timing, pauses, length.seconds));
    captions = out.captions;
  }

  stage('verify');
  // A preview has no narration to measure, so only the structural checks apply to it. A video of a format that fits
  // its narration is held to the frames planned for it here, exactly, and to the limits of its format.
  const verify = await run.verifyShort(out.video, fixed ? {deep: narrated} : {deep: narrated, format: format.id, frames: length.frames});
  const spoken = narrated && storyboard.schemaVersion === 2 ? spokenFingerprint(storyboard, language) : null;
  const report: ProduceReport = {
    verify,
    narration: narration?.stats ?? null,
    mix,
    warnings,
    storyboardSha256,
    storyboardLanguageSha256: languageFingerprint(storyboard, language),
    videoSha256: sha256File(out.video),
    template: brand.template,
    burnCaptions: burnsCaptions(brand, format.id),
    cast: castDrawnIn(brand, format.id),
    format: format.id,
    frames: length.frames,
    ...(spoken !== null ? {spokenSha256: spoken} : {}),
    ...(voiceTempo !== 1 ? {voiceTempo} : {}),
    ...(endingTempo !== undefined ? {endingTempo} : {}),
  };
  fs.writeFileSync(out.report, JSON.stringify(report, null, 2));
  if (!verify.ok) throw new Error(`The finished video failed verification and must not be published:\n${formatReport(verify)}`);

  return {topicId, language, video: out.video, captions, verify, narration: narration?.stats ?? null, mix, warnings};
}
