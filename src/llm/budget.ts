/**
 * How many characters of narration fit in a given number of seconds.
 *
 * The validator estimates spoken length as characters / charsPerSecond plus a
 * short pause per scene break. The writer needs the same sum the other way
 * round, so that a script written to the budget passes validation.
 */
import {IDEAL_VOICE_S, MAX_VOICE_S, MIN_VOICE_S} from '../core/constants';
import {LANGUAGE_INFO, type Language} from '../core/languages';
import {codePointLength, parseNarration} from '../core/narration';
import type {Storyboard} from '../core/storyboard';
import {estimateSpeechSeconds} from '../core/timing';

/** Seconds the validator adds for the pauses between `scenes` scenes. */
function pauseSeconds(language: Language, scenes: number): number {
  // The pause length is private to core/timing. Measuring it through the public
  // estimate keeps this budget equal to the validator's sum if that value changes.
  const probe = {scenes: Array.from({length: scenes}, () => ({narration: {[language]: 'a'}}))} as unknown as Storyboard;
  return estimateSpeechSeconds(probe, language) - scenes / LANGUAGE_INFO[language].charsPerSecond;
}

/** Spoken characters (markers excluded, spaces included) that the validator estimates at `seconds`. */
export function charsForSeconds(language: Language, seconds: number, scenes: number): number {
  return Math.max(0, Math.floor((seconds - pauseSeconds(language, scenes)) * LANGUAGE_INFO[language].charsPerSecond));
}

export type NarrationBudget = {
  /** Fewer than this and the video feels empty. */
  min: number;
  /** What to aim for. */
  target: number;
  /** More than this and the take has to be sped up or rewritten. */
  max: number;
};

export function narrationBudget(language: Language, scenes: number): NarrationBudget {
  return {
    min: charsForSeconds(language, MIN_VOICE_S, scenes),
    target: charsForSeconds(language, IDEAL_VOICE_S, scenes),
    max: charsForSeconds(language, MAX_VOICE_S, scenes),
  };
}

/** Spoken characters of one narration string, counted the way the validator counts them. */
export const spokenLength = (narration: string): number => codePointLength(parseNarration(narration).text);
