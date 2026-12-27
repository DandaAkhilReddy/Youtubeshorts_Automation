/**
 * pretend_voice.mts: the trial voice. A murmur in place of a voice service: free, no account, no network, no real speech.
 * record_voice.mts uses it with --pretend, so that a story can become a whole film before anything is paid.
 *
 * It gives what ElevenLabs gives: a sound and the second of every letter, at the usual pace of the language, with a short
 * silence after a word, a longer one after a sentence. The same words always give the same sound.
 *
 * WHY NOISE. The tools find the words in the sound by its loudness, and mix.py looks for the voice in the finished sound by
 * laying one over the other. A steady tone looks the same again after every wave, so its place cannot be found: with a tone
 * the mix was refused ("voice offset 6.979 ms"). Noise is different at every moment. It is made dull, so that it can be
 * listened to for two minutes: a voice behind a wall.
 *
 * Its times are only about right (a real voice is up to 10 percent faster or slower), so the real recording moves every cut.
 */
import {spawnSync} from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import {LANGUAGE_INFO} from '../../src/core/languages';
import {takeCacheKey, type TtsRequest} from '../../src/tts/cache';
import type {VoiceService} from '../../src/tts/narrate';

const RATE = 44100;

/** Letter times and the words between them, in seconds. A tone such as [excited] takes no time, a pause does. */
export function lettersOf(text: string, pace: number) {
  const letters = Array.from(text);
  const [starts, ends, words]: [number[], number[], [number, number][]] = [[], [], []];
  let [at, tag, open] = [0.25, '', -1];
  letters.forEach((c, i) => {
    starts.push(at);
    if (tag || c === '[') {
      tag += c;
      if (c === ']') {
        at += tag === '[long pause]' ? 0.8 : tag === '[pause]' ? 0.3 : 0;
        tag = '';
      }
    } else if (/\s/.test(c)) {
      if (open >= 0) words.push([open, at]);
      open = -1;
      at += 1 / pace + (/[.?!।…]["'”’)]*$/.test(letters.slice(Math.max(0, i - 4), i).join('')) ? 0.25 : 0);
    } else {
      if (open < 0) open = at;
      at += 1 / pace;
    }
    ends.push(at);
  });
  if (open >= 0) words.push([open, at]);
  return {letters, starts, ends, words, seconds: at + 0.5};
}

/** The murmur: dull noise that is loud where a word is, with a wave for each syllable. 16 bit, one channel. */
export function murmur(words: [number, number][], seconds: number): Int16Array {
  const out = new Int16Array(Math.ceil(seconds * RATE));
  let state = 1;
  const noise = () => {
    // a small generator with a fixed beginning (mulberry32): never Math.random, the same words sound the same
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 31 - 1;
  };
  for (const [a, b] of words) {
    const [first, n] = [Math.round(a * RATE), Math.round((b - a) * RATE)];
    const syllables = Math.max(1, Math.round((b - a) / 0.2));
    let [low, lower] = [0, 0];
    for (let k = 0; k < n; k++) {
      low += 0.12 * (noise() - low); // two simple filters one after the other: little is left above 1,000 Hz
      lower += 0.12 * (low - lower);
      const edge = Math.min(1, k / 400, (n - k) / 900);
      const wave = 0.35 + 0.65 * Math.abs(Math.sin((Math.PI * syllables * k) / n));
      out[first + k] = Math.round(Math.max(-1, Math.min(1, lower * 2.6 * edge * wave)) * 20000);
    }
  }
  return out;
}

/** In place of ElevenLabs (src/tts/elevenlabs.ts). */
export const pretend: Partial<VoiceService> = {
  creditStatus: async () => ({tier: 'trial', used: 0, limit: 1e9, remaining: 1e9}),
  synthesize: async (request: TtsRequest, cache: string) => {
    const {letters, starts, ends, words, seconds} = lettersOf(
      request.text,
      LANGUAGE_INFO[request.language].charsPerSecond,
    );
    const dir = path.join(cache, takeCacheKey(request));
    fs.mkdirSync(dir, {recursive: true});
    const audioFile = path.join(dir, 'take.mp3');
    const made = spawnSync(
      'ffmpeg',
      ['-v', 'error', '-y', '-f', 's16le', '-ar', String(RATE), '-ac', '1', '-i', '-', '-b:a', '128k', audioFile],
      {input: Buffer.from(murmur(words, seconds).buffer)},
    );
    if (made.error || made.status) throw new Error(`ffmpeg: ${made.error?.message ?? made.stderr}`);
    const alignment = {characters: letters, starts, ends};
    fs.writeFileSync(path.join(dir, 'alignment.json'), JSON.stringify(alignment));
    return {audioFile, alignment, creditsCharged: 0, requestId: null, cached: false};
  },
};
