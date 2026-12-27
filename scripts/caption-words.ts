/**
 * The words of narration as the whiteboard writes them in burned-in captions, by the face each is written in.
 * scripts/measure-caption-widths.mjs measures these in Chrome, so that every width it records is that of a word
 * as a caption page holds it (captionWords in src/core/resolve.ts), without the punctuation the board leaves off,
 * set in the face the board sets it in (wordFace in src/video/design/sketch/captionLayout.ts): a word the handwriting
 * cannot draw whole, such as "₹5000", is measured in the label font, as it is drawn.
 *
 * A word with a character no caption face draws, such as "⟶" or "√", is not measured: the machine draws it in a font
 * of its own, at a width that differs from one machine to the next, and validate refuses such narration
 * (undrawnInCaptions in src/core/validate.ts).
 */
import {parseNarration, splitWords} from '../src/core/narration';
import {captionWords} from '../src/core/resolve';
import {undrawnInCaptions} from '../src/core/validate';
import {captionText, wordFace} from '../src/video/design/sketch/captionLayout';
import {applyTemplate} from '../src/video/theme';

/** A face and the words written in it, sorted. Keyed by the face's metrics: devanagari, telugu, shantell, latin. */
export type FaceWords = {family: string; weight: number; words: string[]};

type StoryboardLike = {scenes?: Array<{narration?: Record<string, unknown>}>};

/** Every word of the narration of `storyboards` as a caption writes it, and every word of `extra` as it is given. */
export function captionWordsByFace(storyboards: readonly StoryboardLike[], extra: readonly string[]): Record<string, FaceWords> {
  applyTemplate('sketch');
  const faces = new Map<string, {family: string; weight: number; words: Set<string>}>();
  const add = (word: string): void => {
    const face = wordFace(word);
    const entry = faces.get(face.metrics) ?? {family: face.family, weight: face.weight, words: new Set<string>()};
    if (entry.family !== face.family || entry.weight !== face.weight) {
      throw new Error(`"${word}" is written in ${face.family} ${face.weight}, other words measured as ${face.metrics} in ${entry.family} ${entry.weight}`);
    }
    entry.words.add(word);
    faces.set(face.metrics, entry);
  };
  for (const storyboard of storyboards) {
    for (const scene of storyboard.scenes ?? []) {
      for (const narration of Object.values(scene.narration ?? {})) {
        const words = splitWords(parseNarration(String(narration)).text).map((word) => ({text: word.text, start: 0, end: 0}));
        for (const word of captionWords(words)) {
          const written = captionText(word.text);
          if (written && undrawnInCaptions(written).length === 0) add(written);
        }
      }
    }
  }
  for (const word of extra) {
    const undrawn = undrawnInCaptions(word);
    if (undrawn.length > 0) throw new Error(`"${word}" has ${undrawn.map((cluster) => `"${cluster}"`).join(', ')}, which no caption face draws: its width is that of a font of the machine`);
    add(word);
  }
  return Object.fromEntries([...faces].map(([metrics, face]) => [metrics, {family: face.family, weight: face.weight, words: [...face.words].sort()}]));
}
