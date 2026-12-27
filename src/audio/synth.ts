/**
 * A quiet, licence-free background bed generated from code.
 *
 * Slow sine-based chords that cross-fade into each other: no melody, no drums,
 * nothing that competes with a voice. The seed (derived from the topic) picks
 * the key and the order of the chords, so every video gets its own bed and the
 * same video always gets the same one. Swap in your own track with
 * `audio.music` in config/channel.json, or turn it off with "none".
 */
import {SAMPLE_RATE, TOTAL_SAMPLES} from '../core/constants';

const midiToHz = (note: number): number => 440 * Math.pow(2, (note - 69) / 12);

/** Am9, Fmaj7, Cmaj7, G6 voiced low and open. */
const CHORDS: number[][] = [
  [45, 52, 57, 60, 64, 71],
  [41, 48, 57, 60, 64, 69],
  [36, 48, 55, 59, 64, 67],
  [43, 50, 55, 59, 62, 64],
];

/** Small deterministic pseudo-random generator, so phases differ per voice but never per run. */
const seeded = (seed: number): (() => number) => {
  let state = seed >>> 0 || 1;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 0xffffffff;
  };
};

/** Keys the bed may be played in, as semitone offsets that keep it in a warm register. */
const TRANSPOSITIONS = [-5, -3, -2, 0, 2, 3, 5];

/** A stable non-negative number from any text, for turning a topic id into a seed. */
export function seedFromText(text: string): number {
  let hash = 2166136261;
  for (const ch of text) hash = Math.imul(hash ^ ch.codePointAt(0)!, 16777619) >>> 0;
  return hash;
}

/** How many chords the bed of a 59-second Short plays: each lasts about seven seconds. */
const CHORDS_IN_59_S = 8;

/**
 * How many chords a bed of `samples` plays. Eight for a 59-second Short and for anything shorter, as it always
 * was. A longer bed keeps the pace of that one, a chord about every seven seconds, and plays as many as its length
 * holds, so a 3-minute video is not eight chords stretched to twenty seconds each.
 */
export const padChords = (samples: number): number => Math.max(CHORDS_IN_59_S, Math.round((samples * CHORDS_IN_59_S) / TOTAL_SAMPLES));

/** Returns [left, right], each exactly `samples` long, peaking around -12 dBFS. */
export function synthPad(samples = TOTAL_SAMPLES, seed = 59): [Float32Array, Float32Array] {
  const left = new Float32Array(samples);
  const right = new Float32Array(samples);
  const random = seeded(seed);
  const slots = padChords(samples);
  const chordSamples = Math.floor(samples / slots);
  const fade = Math.floor(chordSamples * 0.35);
  const transpose = TRANSPOSITIONS[seed % TRANSPOSITIONS.length]!;
  const rotation = (seed >>> 3) % CHORDS.length;
  const backwards = ((seed >>> 5) & 1) === 1;

  for (let slot = 0; slot < slots; slot++) {
    const position = backwards ? CHORDS.length - 1 - (slot % CHORDS.length) : slot % CHORDS.length;
    const chord = CHORDS[(position + rotation) % CHORDS.length]!.map((note) => note + transpose);
    const slotStart = slot * chordSamples;
    // Each chord overlaps its neighbours, so the bed never has a hard edge.
    const from = Math.max(0, slotStart - fade);
    const to = Math.min(samples, slotStart + chordSamples + fade);

    chord.forEach((note, voice) => {
      const hz = midiToHz(note);
      const detune = 1 + (random() - 0.5) * 0.004;
      const phaseL = random() * Math.PI * 2;
      const phaseR = random() * Math.PI * 2;
      const lfoRate = 0.07 + random() * 0.09;
      const lfoPhase = random() * Math.PI * 2;
      // Lower notes carry the bed; upper notes only add air.
      const level = voice === 0 ? 0.5 : 0.36 / (1 + voice * 0.35);
      const wL = (2 * Math.PI * hz) / SAMPLE_RATE;
      const wR = (2 * Math.PI * hz * detune) / SAMPLE_RATE;

      for (let i = from; i < to; i++) {
        const rise = Math.min(1, (i - from) / fade);
        const fall = Math.min(1, (to - i) / fade);
        const envelope = Math.sin((Math.min(rise, fall) * Math.PI) / 2) ** 2;
        const lfo = 0.82 + 0.18 * Math.sin((2 * Math.PI * lfoRate * i) / SAMPLE_RATE + lfoPhase);
        const gain = level * envelope * lfo;
        // Fundamental plus two soft overtones: warm, never bright.
        left[i]! += gain * (Math.sin(wL * i + phaseL) + 0.22 * Math.sin(2 * wL * i + phaseL) + 0.07 * Math.sin(3 * wL * i));
        right[i]! += gain * (Math.sin(wR * i + phaseR) + 0.22 * Math.sin(2 * wR * i + phaseR) + 0.07 * Math.sin(3 * wR * i));
      }
    });
  }

  let peak = 0;
  for (let i = 0; i < samples; i++) peak = Math.max(peak, Math.abs(left[i]!), Math.abs(right[i]!));
  const normalise = peak > 0 ? 0.25 / peak : 0;
  for (let i = 0; i < samples; i++) {
    left[i]! *= normalise;
    right[i]! *= normalise;
  }
  return [left, right];
}
