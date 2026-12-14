/**
 * What the doctor is saying at a frame, as the face and the hands key on it: whether he is talking, which word,
 * how stressed it is (peaking on its stressed syllable's onset), the phrase and the sentence it is in, and whether
 * that sentence asks a question. Read from the lip sync's track (lipsync.ts), so the face and the mouth agree to the
 * frame.
 *
 * Pure, no Node APIs.
 */
import {mouthAt, mouthFrame, type MouthTrack, type Phrase, type Sentence} from './lipsync';

export type Speaking = {
  talking: boolean;
  /** The index in the track's words of the word being said, or null. */
  word: number | null;
  /** 0..1, peaking on the stressed syllable of a long word: a brow lift, a head bob, a hand beat. */
  stress: number;
  /** The phrase being said, between pauses, in video frames. */
  phrase: [from: number, to: number] | null;
  /** The phrase ends in "?". */
  question: boolean;
  /** The sentence it is in, and the mark it ends on. */
  sentence: [from: number, to: number] | null;
  sentenceEnd: '.' | '?' | '!' | null;
};

/** The entry of a list sorted by `from` whose span holds `frame`, by bisection. */
export function spanAt<T extends {from: number; to: number}>(spans: readonly T[], frame: number): T | null {
  let lo = 0;
  let hi = spans.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const span = spans[mid]!;
    if (frame < span.from) hi = mid - 1;
    else if (frame > span.to) lo = mid + 1;
    else return span;
  }
  return null;
}

/** How strongly a word is stressed, 0..1: content words by their length, short function words not at all. */
export function wordWeight(track: MouthTrack, index: number): number {
  const word = track.words[index];
  if (!word || word.small) return 0;
  const seconds = word.spokenEnd - word.start;
  return Math.min(1, Math.max(0, (seconds - 0.12) / 0.32));
}

/** The frame that shows a word's stressed syllable starting. */
export const stressFrame = (track: MouthTrack, index: number): number => mouthFrame(track, track.words[index]!.stressAt);

export function speakingAt(track: MouthTrack, frame: number): Speaking {
  const mouth = mouthAt(track, frame);
  const phrase: Phrase | null = spanAt(track.phrases, frame);
  const sentence: Sentence | null = spanAt(track.sentences, frame);
  let stress = 0;
  if (mouth.word !== null) {
    const weight = wordWeight(track, mouth.word);
    const peak = stressFrame(track, mouth.word);
    // Rises over the two frames before the stressed onset and falls over the six after it.
    const t = frame - peak;
    stress = weight * (t < -2 ? 0 : t <= 0 ? (t + 2) / 2 : Math.max(0, 1 - t / 6));
  }
  return {
    talking: mouth.talking,
    word: mouth.word,
    stress,
    phrase: phrase ? [phrase.from, phrase.to] : null,
    question: phrase?.question ?? false,
    sentence: sentence ? [sentence.from, sentence.to] : null,
    sentenceEnd: sentence?.end ?? null,
  };
}
