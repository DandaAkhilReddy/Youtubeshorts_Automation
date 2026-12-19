/**
 * How well the cast's mouth follows a recorded take: free, from files on disk, no network.
 *
 *   npx tsx scripts/cast-lipsync.ts <topic> [language] [--json=<file>]
 *   npx tsx scripts/cast-lipsync.ts what-is-mcp en
 *
 * Reads the 3-minute Short's storyboard (content/shorts3/<topic>.json), the take's timing and voice track
 * (out/<topic>/<language>/short3/{timing.json,voice.wav}), plans the board as `produce --cached` does, and for every
 * frame compares the doctor's mouth as the channel's cast design draws it (`mouthOf`, px of opening) with the voice's
 * loudness. Prints:
 *
 * - the correlation between the drawn opening and the voice's loudness envelope (dB above the noise floor), at lags of
 *   -6..6 frames, and the lag where it peaks (a positive lag: the mouth moves before the sound);
 * - frames whose mouth is open in silence (runs of more than 0.15 s where the voice is quiet);
 * - frames whose mouth is shut while the voice sounds, and how many of them are lips pressed for m, b and p.
 *
 * With --json, writes the per-frame numbers (opening, viseme, level) for strips and plots. With --stills=<frames>
 * (a list such as 100,200 or a range such as 1650-1679) and --out=<dir>, renders those frames of the video as the take
 * draws them (free: the voice is read from disk), for strips to look at. --find=<word> prints the frames a word is said on.
 */
import fs from 'node:fs';
import path from 'node:path';
import {readWavMono} from '../src/audio/pcm';
import {renderStills} from '../src/render/render';
import {FPS, SAMPLE_RATE} from '../src/core/constants';
import {isLanguage} from '../src/core/languages';
import {resolveStoryboard} from '../src/core/resolve';
import {storyboardV2Schema} from '../src/core/storyboard';
import type {VoiceTiming} from '../src/core/timing';
import {brandFor, loadConfig} from '../src/pipeline/config';
import {episodeOf} from '../src/pipeline/topics';
import {castDesign} from '../src/video/cast';
import {actingFor, castAt} from '../src/video/cast/engine';
import {encodeLevels, levelsOf, mouthAt, mouthFrame} from '../src/video/cast/lipsync';
import {planBoard} from '../src/video/scenes/board';
import {CAST_LANE, STAGE_WITH_CAST, applyTemplate, theme} from '../src/video/theme';
import {withClipFrames} from '../src/pipeline/photos';

const [topic, language = 'en'] = process.argv.slice(2).filter((arg) => !arg.startsWith('--'));
const jsonOut = process.argv.find((arg) => arg.startsWith('--json='))?.slice('--json='.length);
if (!topic || !isLanguage(language)) {
  console.error('Usage: npx tsx scripts/cast-lipsync.ts <topic> [language] [--json=<file>]');
  process.exit(2);
}
const dir = path.join('out', topic, language, 'short3');
const config = loadConfig();
const brand = brandFor(config, language);
if (!brand.cast) {
  console.error('The channel draws no cast (config/channel.json brand.cast).');
  process.exit(2);
}
applyTemplate(brand.template, 'short3');
const storyboard = storyboardV2Schema.parse(JSON.parse(fs.readFileSync(path.join('content', 'shorts3', `${topic}.json`), 'utf8')));
const saved = JSON.parse(fs.readFileSync(path.join(dir, 'timing.json'), 'utf8')) as {timing: VoiceTiming};
const voice = readWavMono(path.join(dir, 'voice.wav'));
if (!voice) {
  console.error(`${dir}/voice.wav is not a ${SAMPLE_RATE} Hz 16-bit WAV.`);
  process.exit(2);
}
const levels = levelsOf(voice, SAMPLE_RATE, FPS);
// The episode as `produce` gives it, so that stills are drawn as the video is (its episode badge included).
const props = {...withClipFrames(resolveStoryboard(storyboard, saved.timing, {brand, episode: episodeOf(topic, 'short3')})), speechLevels: encodeLevels(levels)};
const plan = planBoard(props, {stage: STAGE_WITH_CAST, lane: CAST_LANE, tempo: theme.tempo});
const design = castDesign(brand.cast.design);
const acting = actingFor(plan, design.rig);

const frames = plan.frames;
const opening = new Float64Array(frames);
const visemes: string[] = [];
const opens: number[] = [];
for (let f = 0; f < frames; f++) {
  opening[f] = design.mouthOf(castAt(plan, design.rig, f)).h;
  const said = mouthAt(acting.mouth, f);
  visemes.push(said.viseme);
  opens.push(said.open);
}

// The voice's loudness: dB above a floor 50 dB under its loudest frame, 0 at and below the floor.
const loudest = Math.max(...Array.from(levels));
const floor = loudest - 50;
const env = Float64Array.from({length: frames}, (_, f) => Math.max(0, (levels[f] ?? -90) - floor));
// Quiet: 35 dB under the loudest frame. Silence: a quiet run longer than 0.15 s.
const quiet = (f: number): boolean => (levels[f] ?? -90) < loudest - 35;

function correlation(a: ArrayLike<number>, b: ArrayLike<number>, lag: number): number {
  // a[f] against b[f + lag]
  let n = 0;
  let sa = 0;
  let sb = 0;
  for (let f = 0; f < a.length; f++) {
    const g = f + lag;
    if (g < 0 || g >= b.length) continue;
    n++;
    sa += a[f]!;
    sb += b[g]!;
  }
  const ma = sa / n;
  const mb = sb / n;
  let cov = 0;
  let va = 0;
  let vb = 0;
  for (let f = 0; f < a.length; f++) {
    const g = f + lag;
    if (g < 0 || g >= b.length) continue;
    cov += (a[f]! - ma) * (b[g]! - mb);
    va += (a[f]! - ma) ** 2;
    vb += (b[g]! - mb) ** 2;
  }
  return cov / Math.sqrt(va * vb);
}

const lags: Array<{lag: number; r: number}> = [];
for (let lag = -6; lag <= 6; lag++) lags.push({lag, r: correlation(opening, env, lag)});
const best = lags.reduce((a, b) => (b.r > a.r ? b : a));

let silentFrames = 0;
let openInSilence = 0;
const silentOpen: number[] = [];
for (let f = 0; f < frames; ) {
  if (!quiet(f)) {
    f++;
    continue;
  }
  let g = f;
  while (g < frames && quiet(g)) g++;
  if ((g - f) / FPS > 0.15) {
    for (let h = f; h < g; h++) {
      silentFrames++;
      if (opening[h]! > 0) {
        openInSilence++;
        silentOpen.push(h);
      }
    }
  }
  f = g;
}
let voiced = 0;
let shutVoiced = 0;
let shutPressed = 0;
for (let f = 0; f < frames; f++) {
  // Voiced: loud enough to be a vowel or a voiced consonant (20 dB under the loudest frame).
  if ((levels[f] ?? -90) < loudest - 20) continue;
  voiced++;
  if (opening[f]! <= 0) {
    shutVoiced++;
    if (visemes[f] === 'MBP') shutPressed++;
  }
}
const open = Array.from(opening).filter((h) => h > 0);
const byViseme: Record<string, number[]> = {};
for (let f = 0; f < frames; f++) if (opening[f]! > 0) (byViseme[visemes[f]!] ??= []).push(opening[f]!);
const pct = (xs: number[], p: number): number => [...xs].sort((a, b) => a - b)[Math.floor((xs.length - 1) * p)] ?? 0;

console.log(`${topic} ${language}: ${frames} frames, design ${design.id}`);
console.log(`correlation of the drawn opening with the voice's loudness, by lag (+: mouth first):`);
console.log('  ' + lags.map(({lag, r}) => `${lag >= 0 ? '+' : ''}${lag}:${r.toFixed(3)}`).join('  '));
console.log(`peak: r = ${best.r.toFixed(3)} at lag ${best.lag}`);
console.log(`silence (> 0.15 s): ${silentFrames} frames, mouth open in ${openInSilence}${silentOpen.length ? ` (first: ${silentOpen.slice(0, 12).join(', ')})` : ''}`);
console.log(`voiced speech: ${voiced} frames, mouth shut in ${shutVoiced} (${shutPressed} of them lips pressed for m/b/p)`);
console.log(`drawn opening when open, px: median ${pct(open, 0.5).toFixed(1)}, 90th ${pct(open, 0.9).toFixed(1)}, max ${Math.max(...open).toFixed(1)}`);
for (const [v, xs] of Object.entries(byViseme)) console.log(`  ${v.padEnd(4)} ${String(xs.length).padStart(5)} frames, median ${pct(xs, 0.5).toFixed(1)} px, 90th ${pct(xs, 0.9).toFixed(1)} px`);
if (jsonOut) {
  fs.writeFileSync(jsonOut, JSON.stringify({frames, opening: Array.from(opening), visemes, opens, levels: Array.from(levels), words: acting.mouth.words.map((w) => ({text: w.text, start: w.start, end: w.end}))}));
  console.log(`per-frame numbers -> ${jsonOut}`);
}

const find = process.argv.find((arg) => arg.startsWith('--find='))?.slice('--find='.length);
if (find) {
  const re = new RegExp(find, 'i');
  for (const word of acting.mouth.words) if (re.test(word.text)) console.log(`"${word.text}" frames ${mouthFrame(acting.mouth, word.start)}..${mouthFrame(acting.mouth, word.spokenEnd)}`);
  console.log('hands up:', JSON.stringify(acting.handsUp));
  console.log('points:', acting.points.map((p) => `${p.frame}(${p.arm})->${p.drop}`).join(' '));
}
const stillsArg = process.argv.find((arg) => arg.startsWith('--stills='))?.slice('--stills='.length);
if (stillsArg) {
  const out = process.argv.find((arg) => arg.startsWith('--out='))?.slice('--out='.length) ?? path.join(dir, 'cast-stills');
  const wanted = stillsArg.split(',').flatMap((part) => {
    const [a, b] = part.split('-').map(Number);
    return b === undefined ? [a!] : Array.from({length: b - a! + 1}, (_, i) => a! + i);
  });
  const files = await renderStills(props, wanted, out, 'frame');
  // Where the doctor is in each, for cropping strips: the box his ink reaches (bust and raised arms) and his mouth.
  const boxes = wanted.map((frame) => {
    const state = castAt(plan, design.rig, frame);
    return {frame, doctor: design.reachOf(state).doctor, mouth: design.mouthOf(state), viseme: mouthAt(acting.mouth, frame).viseme};
  });
  fs.writeFileSync(path.join(out, 'boxes.json'), JSON.stringify(boxes));
  console.log(`${files.length} frames -> ${out}`);
}
