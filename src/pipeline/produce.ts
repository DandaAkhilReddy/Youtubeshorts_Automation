/**
 * One topic, one language -> one finished, verified 59-second MP4.
 *
 *   storyboard -> voice take -> timeline -> mix -> render -> mux -> verify
 */
import fs from 'node:fs';
import path from 'node:path';
import {mixTrack, type MixReport} from '../audio/mix';
import {writeWav} from '../audio/pcm';
import {seedFromText, synthPad} from '../audio/synth';
import {TOTAL_SAMPLES} from '../core/constants';
import type {Language} from '../core/languages';
import {resolveStoryboard} from '../core/resolve';
import {buildSrt} from '../core/srt';
import type {Storyboard} from '../core/storyboard';
import {estimateTiming, type VoiceTiming} from '../core/timing';
import {formatIssues, validateStoryboard} from '../core/validate';
import {muxShort} from '../render/mux';
import {renderShort} from '../render/render';
import {formatReport, verifyShort, type VerifyReport} from '../render/verify';
import {narrate, type NarrationResult} from '../tts/narrate';
import {brandFor, type Config} from './config';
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
   */
  voice: 'tts' | 'cached' | 'silent';
  concurrency?: number | null;
  onStage?: (stage: string) => void;
  onRenderProgress?: (fraction: number) => void;
};

export type ProduceResult = {
  topicId: string;
  language: Language;
  video: string;
  /** SubRip captions in the spoken language, when a real voice take exists. */
  captions: string | null;
  verify: VerifyReport;
  narration: NarrationResult['stats'] | null;
  mix: MixReport | null;
  warnings: string[];
};

/** Read and fully validate a storyboard from content/storyboards. */
export function loadStoryboard(topicId: string): {storyboard: Storyboard; warnings: string[]} {
  const file = storyboardPath(topicId);
  if (!fs.existsSync(file)) throw new Error(`No storyboard for "${topicId}" at ${path.relative(PATHS.root, file)}`);
  const result = validateStoryboard(JSON.parse(fs.readFileSync(file, 'utf8')));
  if (!result.ok) throw new Error(`Storyboard "${topicId}" is invalid:\n${formatIssues(result.issues)}`);
  if (result.storyboard.topicId !== topicId) {
    throw new Error(`Storyboard file ${topicId}.json declares topicId "${result.storyboard.topicId}"; they must match`);
  }
  return {storyboard: result.storyboard, warnings: result.issues.map((issue) => `${issue.path}: ${issue.message}`)};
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

export async function produceShort(options: ProduceOptions): Promise<ProduceResult> {
  const {topicId, language, config} = options;
  const stage = (name: string): void => options.onStage?.(name);
  const out = outputPaths(topicId, language);
  fs.mkdirSync(out.dir, {recursive: true});

  stage('storyboard');
  const {storyboard, warnings} = loadStoryboard(topicId);
  if (storyboard.scenes.some((scene) => scene.narration[language] === undefined)) {
    throw new Error(`Storyboard "${topicId}" has no ${language} narration`);
  }

  let timing: VoiceTiming;
  let narration: NarrationResult | null = null;
  if (options.voice !== 'silent') {
    stage('voice');
    narration = await narrate({storyboard, language, config, outputFile: out.voice, cachedOnly: options.voice === 'cached'});
    timing = narration.timing;
    warnings.push(...narration.warnings);
  } else {
    timing = estimateTiming(storyboard, language);
    writeWav(out.voice, [new Float32Array(TOTAL_SAMPLES)]);
  }
  fs.writeFileSync(out.timing, JSON.stringify({timing, narration: narration?.stats ?? null}, null, 2));

  stage('mix');
  const music = musicFile(config, topicId);
  let mix: MixReport | null = null;
  if (options.voice === 'silent' && music === null) {
    // Nothing to normalise: write silence of the exact length.
    writeWav(out.mix, [new Float32Array(TOTAL_SAMPLES), new Float32Array(TOTAL_SAMPLES)]);
  } else {
    mix = await mixTrack({voice: out.voice, music, musicGainDb: config.audio.musicGainDb, targetLufs: config.audio.targetLufs, output: out.mix});
    if (mix.normalization !== 'linear') warnings.push('Loudness had to be set with dynamic compression instead of a plain gain; check the mix by ear.');
  }

  stage('render');
  const props = resolveStoryboard(storyboard, timing, {brand: brandFor(config, language), episode: options.episode ?? null});
  fs.writeFileSync(out.props, JSON.stringify(props));
  await renderShort(props, out.silentVideo, {
    concurrency: options.concurrency ?? null,
    onProgress: options.onRenderProgress ? (p) => options.onRenderProgress?.(p.progress) : undefined,
  });

  stage('mux');
  await muxShort(out.silentVideo, out.mix, out.video);

  let captions: string | null = null;
  if (timing.source === 'tts') {
    fs.writeFileSync(out.captions, buildSrt(timing));
    captions = out.captions;
  }

  stage('verify');
  // A silent preview has no audible narration, so only the structural checks apply to it.
  const verify = await verifyShort(out.video, {deep: options.voice !== 'silent'});
  fs.writeFileSync(out.report, JSON.stringify({verify, narration: narration?.stats ?? null, mix, warnings}, null, 2));
  if (!verify.ok) throw new Error(`The finished video failed verification and must not be published:\n${formatReport(verify)}`);

  return {topicId, language, video: out.video, captions, verify, narration: narration?.stats ?? null, mix, warnings};
}
