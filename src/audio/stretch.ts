/**
 * Playing a recorded take faster or slower with its pitch kept: a voice's tempo (`tempo` in config/channel.json).
 *
 * The model the channel records with, eleven_v4, takes no speed setting, so a voice the owner wants a little faster
 * is recorded as it speaks and stretched in time afterwards, by FFmpeg's rubberband filter (the Rubber Band library),
 * which keeps the pitch. The take, the request that recorded it and the key it is kept under in .cache/tts never
 * change with the tempo: stretching costs nothing and records nothing.
 *
 * A stretched take is exactly `stretchedLength` samples long: it is stretched with a little silence after it, so that
 * its end is never lost (`STRETCH_PAD_SAMPLES`), the filter writes the whole within a frame of its length divided by
 * the tempo, and that is cut, or padded with silence, to the count the timeline is planned from. The same take at
 * the same tempo is the same samples, run after run: the filter is deterministic, and its result is kept in
 * .cache/tempo under the hash of the take's audio, the tempo and the filter (`stretchTake`), never in .cache/tts. A
 * tempo of 1 is not a stretch: the take is used as it is.
 *
 * A take may also be played in pieces, each at a tempo of its own (`stretchPieces`): the ending of a 3-minute Short, its
 * next scene and outro, as recorded, after teaching played faster (`endingTempo` in config/channel.json,
 * src/tts/played.ts). The take is cut where it is silent, each piece is stretched as a take of its own is, and the
 * pieces are joined end to end, each faded over a few milliseconds where they meet (`JOIN_FADE_SAMPLES`), so that the
 * join never clicks. The whole is exactly as long as its pieces each played at its tempo (`piecewiseLength`).
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {FPS, SAMPLE_RATE} from '../core/constants';
import {ffmpeg} from './ffmpeg';

/**
 * The rubberband options, each spelled out, so that another FFmpeg's defaults change nothing, and each chosen for one
 * voice speaking. The engine is Rubber Band's R2, the one FFmpeg's filter drives.
 *
 * - `pitch=1`: the pitch is kept; only the time changes. A voice sped up a tenth by resampling would be a semitone and a
 *   half higher, and no longer the owner's.
 * - `pitchq=quality`: the highest-quality way of handling the pitch, which at a pitch of exactly 1 is to leave it alone.
 *   "consistency" would keep a resampler in the path for nothing; "speed" would be the cheaper one if one were needed.
 * - `transients=crisp`: the phases are reset at each onset, so consonants (t, k, p, the start of every syllable) keep
 *   their attack instead of being smeared. Speech is understood by its consonants. Measured on the first minute of
 *   video 1's take at a tempo of 1.1, the steepest consonant onsets keep 84% of their steepness with it, 79% with
 *   "mixed" and 58% with "smooth", and the pitch of the voice is the same on average with each.
 * - `detector=compound`: the general-purpose onset detector. "percussive" is biased to drums, and "soft" is meant
 *   for smooth, mostly single-voiced music such as a piano.
 * - `phase=laminar`: phases kept coherent across neighbouring frequency bins, which keeps a vowel's harmonics
 *   together; "independent" gives a softer, phasier sound.
 * - `window=standard`: the long window is smoother at the cost of clarity and timing; the short one is for sound whose
 *   timing matters more than its tone, and resolves the close harmonics of a low voice less finely.
 * - `smoothing=off`: time-domain smoothing softens the sound and adds audible artefacts around sharp transients.
 *
 * Measured on tone bursts at a tempo of 1.1, every burst lands about 3 ms after its place divided by the tempo, the
 * same for all of them and a tenth of a frame; a voice gliding around 140 Hz keeps its pitch; and the stretch is the
 * same bytes every time (tests/audio/stretch.test.ts).
 */
export const STRETCH_OPTIONS = 'pitch=1:pitchq=quality:transients=crisp:detector=compound:phase=laminar:window=standard:smoothing=off';

/** The filter a take is stretched with at a tempo: rubberband with `STRETCH_OPTIONS`. */
export const stretchFilter = (tempo: number): string => `rubberband=tempo=${tempo}:${STRETCH_OPTIONS}`;

/** Samples in one frame of video at 30 fps: how far the filter's output may be from the length it should have. */
export const STRETCH_TOLERANCE_SAMPLES = SAMPLE_RATE / FPS;

/**
 * Silence put after a take before it is stretched: a quarter of a second, and a sample more when that would make the
 * whole an even number of samples. FFmpeg's rubberband filter hands the library blocks of 1024 samples, and when the
 * input is a whole number of blocks it never tells the library that the input has ended: the last 60 to 100 ms of the
 * stretch are never written. A length of an odd number of samples is never a whole number of blocks, so the end is
 * always written, and whatever a filter might keep back would be this silence, never the take.
 */
export const STRETCH_PAD_SAMPLES = Math.round(0.25 * SAMPLE_RATE);
const padOf = (samples: number): number => STRETCH_PAD_SAMPLES + ((samples + STRETCH_PAD_SAMPLES) % 2 === 0 ? 1 : 0);

/** How long a take of `samples` samples is once played at `tempo`: its length divided by the tempo, to the sample. */
export const stretchedLength = (samples: number, tempo: number): number => Math.round(samples / tempo);

/** `samples` cut, or padded with silence at the end, to exactly `length` samples. */
export function fitLength(samples: Float32Array, length: number): Float32Array {
  if (samples.length === length) return samples;
  const out = new Float32Array(length);
  out.set(samples.subarray(0, Math.min(length, samples.length)));
  return out;
}

/** Bytes of float samples, little-endian as FFmpeg reads and writes f32le, copied into an aligned array. */
const toSamples = (bytes: Buffer): Float32Array => {
  const aligned = new Uint8Array(bytes.byteLength - (bytes.byteLength % 4));
  aligned.set(bytes.subarray(0, aligned.byteLength));
  return new Float32Array(aligned.buffer);
};

/** What the filter writes for mono 48 kHz float samples at a tempo: the stretch as it comes, before its length is fixed. */
export async function rubberband(samples: Float32Array, tempo: number): Promise<Float32Array> {
  const raw = ['-f', 'f32le', '-ar', String(SAMPLE_RATE), '-ac', '1'];
  const {stdout} = await ffmpeg([...raw, '-i', 'pipe:0', '-af', stretchFilter(tempo), ...raw, 'pipe:1'], Buffer.from(samples.buffer, samples.byteOffset, samples.byteLength));
  return toSamples(stdout);
}

/**
 * Mono 48 kHz float samples played at `tempo`, pitch kept, exactly `stretchedLength` samples long. The samples
 * themselves at a tempo of 1. The take is stretched with silence after it (`STRETCH_PAD_SAMPLES`), which is cut off
 * again. Throws when the filter's output is more than a frame away from the length of the take and its silence divided
 * by the tempo, which would mean the stretch did not happen at the rate asked, or lost its end.
 */
export async function stretchSamples(samples: Float32Array, tempo: number): Promise<Float32Array> {
  if (tempo === 1) return samples;
  if (!(tempo > 0) || !Number.isFinite(tempo)) throw new Error(`A take cannot be played at a tempo of ${tempo}`);
  const padded = new Float32Array(samples.length + padOf(samples.length));
  padded.set(samples);
  const stretched = await rubberband(padded, tempo);
  const whole = padded.length / tempo;
  if (Math.abs(stretched.length - whole) > STRETCH_TOLERANCE_SAMPLES) {
    throw new Error(
      `Stretching a take of ${padded.length} samples, its silence included, to a tempo of ${tempo} gave ${stretched.length} samples, not ${Math.round(whole)} within a frame (${STRETCH_TOLERANCE_SAMPLES}). ` +
        'Nothing was made from it. Check that this FFmpeg has the rubberband filter: ffmpeg -h filter=rubberband',
    );
  }
  return fitLength(stretched, stretchedLength(samples.length, tempo));
}

/**
 * A stretch of a take played at a tempo of its own: from the sample `from` of the take as recorded up to the next
 * piece's, or to the end of the take. The first piece starts at 0.
 */
export type TempoPiece = {from: number; tempo: number};

/** Samples faded out at the end of a piece, and in at the start of the next, where two pieces of a take meet: 5 ms, as a splice of the timeline is. */
export const JOIN_FADE_SAMPLES = Math.round(0.005 * SAMPLE_RATE);

/** Each piece of a take of `samples` samples: where it starts and ends in the take as recorded, and its tempo. Throws for pieces that do not cut the take in order. */
function spans(samples: number, pieces: readonly TempoPiece[]): Array<{from: number; to: number; tempo: number}> {
  if (pieces.length === 0 || pieces[0]!.from !== 0) throw new Error('The pieces of a take start with one at its first sample');
  return pieces.map((piece, index) => {
    const to = pieces[index + 1]?.from ?? samples;
    if (!Number.isInteger(piece.from) || !(to > piece.from) || to > samples) throw new Error(`The pieces of a take cut it in order, within its ${samples} samples: ${JSON.stringify(pieces)}`);
    return {from: piece.from, to, tempo: piece.tempo};
  });
}

/** How long a take of `samples` samples is once each of its pieces is played at its own tempo: each piece's length divided by its tempo, to the sample, added up. */
export const piecewiseLength = (samples: number, pieces: readonly TempoPiece[]): number => spans(samples, pieces).reduce((sum, span) => sum + stretchedLength(span.to - span.from, span.tempo), 0);

/**
 * Mono 48 kHz float samples played in pieces, each at its own tempo, pitch kept: exactly `piecewiseLength` samples
 * long. Each piece is stretched as a take of its own is (`stretchSamples`), a piece at a tempo of 1 is its samples as
 * they are, and where two pieces meet each is faded over `JOIN_FADE_SAMPLES`, so that the cut, which is made where the
 * take is silent, never clicks. A single piece is the take stretched whole, with no fade.
 */
export async function stretchPieces(samples: Float32Array, pieces: readonly TempoPiece[]): Promise<Float32Array> {
  const parts = spans(samples.length, pieces);
  if (parts.length === 1) return stretchSamples(samples, parts[0]!.tempo);
  const stretched: Float32Array[] = [];
  for (const part of parts) stretched.push(await stretchSamples(samples.slice(part.from, part.to), part.tempo));
  const out = new Float32Array(stretched.reduce((sum, part) => sum + part.length, 0));
  let at = 0;
  stretched.forEach((part, index) => {
    out.set(part, at);
    const fade = Math.min(JOIN_FADE_SAMPLES, Math.floor(part.length / 2));
    // Faded in where it follows another piece, and out where another follows it.
    if (index > 0) for (let i = 0; i < fade; i++) out[at + i]! *= i / fade;
    if (index < stretched.length - 1) for (let i = 0; i < fade; i++) out[at + part.length - 1 - i]! *= i / fade;
    at += part.length;
  });
  return out;
}

/** What a stretched take is kept under: the version of this recipe, the hash of the take's audio, how it is decoded, its silence, the tempo and the filter. */
const RECIPE = 1;
/** How a take is decoded before it is stretched: `decodeMono` in src/audio/pcm.ts, which the key has to follow. */
const DECODED = `mono f32 ${SAMPLE_RATE} Hz, aresample soxr`;

export function stretchKey(audioSha256: string, tempo: number): string {
  const padded = `${STRETCH_PAD_SAMPLES} samples of silence after, to an odd length`;
  return crypto.createHash('sha256').update(JSON.stringify([RECIPE, audioSha256, DECODED, padded, tempo, stretchFilter(tempo)])).digest('hex').slice(0, 24);
}

const sha256File = (file: string): string => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');

/**
 * What a take played in pieces is kept under: a recipe of its own, the hash of the take's audio, how it is decoded, the
 * silence each piece is stretched with, the pieces, the filter of each and the fade of a join. A single piece is kept as
 * the take stretched whole is (`stretchKey`).
 */
export function piecesKey(audioSha256: string, pieces: readonly TempoPiece[]): string {
  if (pieces.length === 1) return stretchKey(audioSha256, pieces[0]!.tempo);
  const padded = `${STRETCH_PAD_SAMPLES} samples of silence after each piece, to an odd length`;
  const filters = pieces.map((piece) => ({from: piece.from, tempo: piece.tempo, filter: piece.tempo === 1 ? 'none' : stretchFilter(piece.tempo)}));
  return crypto.createHash('sha256').update(JSON.stringify([RECIPE, 'pieces', audioSha256, DECODED, padded, filters, `fade ${JOIN_FADE_SAMPLES} samples at each join`])).digest('hex').slice(0, 24);
}

/**
 * The samples of a take (`samples`, decoded from `audioFile`) played in pieces, each at its tempo (`stretchPieces`),
 * from .cache/tempo (`cacheDir`) when this take has been played so before, and otherwise stretched and kept there. A
 * single piece is the take stretched whole (`stretchTake`), kept and found under the same name.
 */
export async function stretchTakePieces(audioFile: string, samples: Float32Array, pieces: readonly TempoPiece[], cacheDir: string): Promise<Float32Array> {
  if (pieces.length === 1) return stretchTake(audioFile, samples, pieces[0]!.tempo, cacheDir);
  const expected = piecewiseLength(samples.length, pieces);
  const file = path.join(cacheDir, `${piecesKey(sha256File(audioFile), pieces)}.f32`);
  if (fs.existsSync(file)) {
    const kept = fs.readFileSync(file);
    if (kept.byteLength === expected * 4) return toSamples(kept);
  }
  const stretched = await stretchPieces(samples, pieces);
  fs.mkdirSync(cacheDir, {recursive: true});
  const partial = `${file}.${process.pid}.partial`;
  fs.writeFileSync(partial, Buffer.from(stretched.buffer, stretched.byteOffset, stretched.byteLength));
  fs.renameSync(partial, file);
  return stretched;
}

/**
 * The samples of a take (`samples`, decoded from `audioFile`) played at `tempo`, from .cache/tempo (`cacheDir`) when
 * this take has been stretched to this tempo with this filter before, and otherwise stretched and kept there. The
 * samples as they are at a tempo of 1, without reading or writing anything.
 */
export async function stretchTake(audioFile: string, samples: Float32Array, tempo: number, cacheDir: string): Promise<Float32Array> {
  if (tempo === 1) return samples;
  const expected = stretchedLength(samples.length, tempo);
  const file = path.join(cacheDir, `${stretchKey(sha256File(audioFile), tempo)}.f32`);
  if (fs.existsSync(file)) {
    const kept = fs.readFileSync(file);
    // A file of another length is not this stretch (cut short by a crash, say): it is made again.
    if (kept.byteLength === expected * 4) return toSamples(kept);
  }
  const stretched = await stretchSamples(samples, tempo);
  fs.mkdirSync(cacheDir, {recursive: true});
  // Written under another name and renamed, so that a run stopped halfway never leaves half a stretch to be found.
  const partial = `${file}.${process.pid}.partial`;
  fs.writeFileSync(partial, Buffer.from(stretched.buffer, stretched.byteOffset, stretched.byteLength));
  fs.renameSync(partial, file);
  return stretched;
}
