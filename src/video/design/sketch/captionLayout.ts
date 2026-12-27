/**
 * Where the words of a caption page go on the whiteboard, how large they are written, and what each one looks like
 * at a frame. Pure: the page and the frame decide everything, and the widths come from the font files, so a page
 * is laid out the same way every time and can be checked without drawing it.
 */
import type {CaptionPage} from '../../../core/resolve';
import {clamp01, easeOut} from '../../kit/anim';
import {WIDTH_SLACK, indicWidth, scriptOf, type IndicScript} from '../../kit/scripts';
import {canDraw, textWidth, type FontName} from '../../kit/text';
import {theme, type Rect} from '../../theme';

/**
 * A face a word is written in: its CSS font stack, its weight, and the widths it is measured with. For an Indic
 * face, `rest` are the faces after it in the stack, which draw whatever in the word is not of its script.
 */
export type WordFace = {family: string; weight: number; metrics: FontName | IndicScript; rest?: readonly FontName[]};

/** The Indic faces. Each draws only the letters of its script: the font files are loaded for that range alone. */
const INDIC_FAMILY: Record<IndicScript, string> = {devanagari: '"Anek Devanagari"', telugu: '"Anek Telugu"'};
/** The weight of the Indic faces that sits beside the handwriting of the board: the heavier one reads as bold next to it. */
const INDIC_WEIGHT = 600;

/**
 * The face a word is written in: Devanagari and Telugu words in Anek Devanagari and Anek Telugu, every other word
 * in the board's handwriting when it can draw all of it, and otherwise in the label font. Chosen for each word, so
 * that a Hindi or Telugu line keeps its English terms in the handwriting. In a word with an Indic ending, such as
 * "server‌లో", the English part is in the handwriting too: it comes next in the Indic face's stack.
 */
export function wordFace(word: string): WordFace {
  const script = scriptOf(word);
  const hand = theme.display;
  if (script) {
    // The handwriting's stack ends in the label font, which draws what the handwriting cannot.
    return hand
      ? {family: `${INDIC_FAMILY[script]}, ${hand.family}`, weight: INDIC_WEIGHT, metrics: script, rest: [hand.metrics, 'latin']}
      : {family: `${INDIC_FAMILY[script]}, "Anek Latin", sans-serif`, weight: INDIC_WEIGHT, metrics: script, rest: ['latin']};
  }
  if (hand && canDraw(word, hand.metrics)) return hand;
  return {family: theme.fontLatin, weight: 700, metrics: 'latin'};
}

/** Width in px of a word in its face at `fontSize`, as measured from the font files. */
export const wordWidth = (word: string, fontSize: number, face: WordFace): number =>
  face.metrics === 'devanagari' || face.metrics === 'telugu' ? indicWidth(word, fontSize, face.metrics, face.rest) : textWidth(word, fontSize, face.metrics);

/** A word as it is written in a caption: the punctuation that closes a clause is left off, as the first design does. */
export const captionText = (text: string): string => text.replace(/[.,;:।]+$/u, '');

export const CAPTION = {
  /** The largest size, that of the first design's captions: easy to read on a phone. */
  max: 62,
  /** A page that fits on one line at this size or larger is written on one line; below it, on two if that is larger. */
  oneLine: 52,
  /** Space between two words, relative to the size. */
  gap: 0.3,
  /** How far the highlighter reaches past each end of a word, relative to the size. */
  reach: 0.14,
} as const;

/**
 * Line pitch, relative to the size, for the scripts on a page. Telugu stacks consonants under the line and vowel
 * signs over it, and Devanagari hangs vowel signs under it, so two lines of either need more room between them.
 */
const PITCH: Record<IndicScript | 'latin', number> = {latin: 1.22, devanagari: 1.3, telugu: 1.36};

/**
 * Every word stands on the baseline of Anek Latin, the face its box is set in, whatever face it is written in: so
 * all of them stand on one line and the highlighter is at the same height behind each. Anek Latin reaches 0.9 em
 * above its baseline and 0.2 em below.
 */
const STRUT = {ascent: 0.9, descent: 0.2} as const;
/** The highlighter band, from this far above the baseline to this far below it, in em: over the body of the letters. */
const BAND = {above: 0.7, below: 0.14} as const;

export type PlacedWord = {
  /** Index of the word in its page. */
  index: number;
  text: string;
  face: WordFace;
  /** Width in px at the page's size, as measured: the browser may set it a little narrower (see scripts.ts). */
  width: number;
};

export type CaptionLine = {
  words: PlacedWord[];
  /** The most the line can take across, in px: its words with their margin for error, and the gaps between them. */
  width: number;
};

export type CaptionLayout = {
  fontSize: number;
  /** One or two lines, centred in the strip. */
  lines: CaptionLine[];
  /** Height of each line in px. */
  pitch: number;
  /** Gap between two words in px. */
  gap: number;
  /** How far the highlighter reaches past each end of a word, in px. */
  reach: number;
  /** Where the highlighter band is in each word's box: from `top` px below its top edge, `height` px tall. */
  band: {top: number; height: number};
};

/** Room a line of these words takes at size 1: their measured widths with the margin for error, the gaps, and the highlighter's reach at both ends. */
const lineEm = (words: ReadonlyArray<{em: number}>): number =>
  words.reduce((sum, word) => sum + word.em * (1 + WIDTH_SLACK), 0) + CAPTION.gap * (words.length - 1) + 2 * CAPTION.reach;

/**
 * Lay out one caption page in `strip`: as large as it can be up to `CAPTION.max`, on one line when that line is
 * large enough and on two when that lets it be larger. Never wider than the strip, with the highlighter's reach
 * at both ends, and never taller than it. A page of nothing to write gives no lines.
 */
export function layoutCaptions(texts: readonly string[], strip: Rect): CaptionLayout {
  const words = texts
    .map((text, index) => ({index, text: captionText(text)}))
    .filter((word) => word.text !== '')
    .map((word) => {
      const face = wordFace(word.text);
      return {...word, face, em: wordWidth(word.text, 1, face)};
    });
  const scripts = new Set(words.map((word) => (word.face.metrics === 'devanagari' || word.face.metrics === 'telugu' ? word.face.metrics : 'latin')));
  const pitchEm = Math.max(PITCH.latin, ...[...scripts].map((script) => PITCH[script]));
  // Rounded down to hundredths of a px, so that two ways of breaking a page that are as large compare equal.
  const sizeOf = (lines: ReadonlyArray<typeof words>): number =>
    Math.floor(Math.min(CAPTION.max, strip.width / Math.max(...lines.map(lineEm)), strip.height / (lines.length * pitchEm)) * 100) / 100;

  let lines: Array<typeof words> = words.length > 0 ? [words] : [];
  let fontSize = words.length > 0 ? sizeOf(lines) : CAPTION.max;
  if (words.length > 1 && fontSize < CAPTION.oneLine) {
    // The split that lets both lines be largest. When the height of the strip is what limits them, several are
    // alike: then the one whose lines are nearest in length, and of those the one with the longer first line.
    const uneven = (two: ReadonlyArray<typeof words>): number => Math.abs(lineEm(two[0]!) - lineEm(two[1]!));
    let best: {two: Array<typeof words>; size: number} | null = null;
    for (let split = words.length - 1; split >= 1; split--) {
      const two = [words.slice(0, split), words.slice(split)];
      const size = sizeOf(two);
      if (!best || size > best.size || (size === best.size && uneven(two) < uneven(best.two))) best = {two, size};
    }
    if (best && best.size > fontSize) {
      lines = best.two;
      fontSize = best.size;
    }
  }

  const pitch = pitchEm * fontSize;
  const baseline = ((pitchEm - STRUT.ascent - STRUT.descent) / 2 + STRUT.ascent) * fontSize;
  return {
    fontSize,
    lines: lines.map((line) => ({
      words: line.map(({index, text, face, em}) => ({index, text, face, width: em * fontSize})),
      width: (lineEm(line) - 2 * CAPTION.reach) * fontSize,
    })),
    pitch,
    gap: CAPTION.gap * fontSize,
    reach: CAPTION.reach * fontSize,
    band: {top: baseline - BAND.above * fontSize, height: (BAND.above + BAND.below) * fontSize},
  };
}

/** How a word is inked: still to be said (lighter), being said (marked), or said. */
export type WordInk = 'next' | 'now' | 'said';

export type CaptionWordState = {
  ink: WordInk;
  /** How much of the highlighter stroke behind the word is drawn, from its left end: 0 to 1. */
  drawn: number;
  /** How strong that stroke is: 1 while the word is marked, falling to 0 as the mark fades once it is over. */
  strength: number;
};

/** Frames the highlighter takes to cross a word. */
export const SWEEP_FRAMES = 5;
/** Frames a word stays marked after it is spoken while the next one has not started. */
export const HOLD_FRAMES = 6;
/** Frames a mark takes to fade once its word is over. */
export const FADE_FRAMES = 4;
/**
 * Frames a page takes to be written onto the board, from left to right. Pages change about every second, so this
 * stays short: a page is almost whole on its second frame.
 */
export const WRITE_FRAMES = 3;

/**
 * Every word of a page at `frame`. A word is marked from its first frame until the next word starts, or a moment
 * after it ends when there is a pause, so the mark moves from word to word without blinking off in between.
 */
export function captionStates(page: CaptionPage, frame: number): CaptionWordState[] {
  return page.words.map((word, index) => {
    if (frame < word.from) return {ink: 'next', drawn: 0, strength: 0};
    const following = page.words[index + 1];
    const end = Math.max(word.from + 1, Math.min(following ? following.from : page.to, word.to + HOLD_FRAMES));
    const drawn = easeOut((frame - word.from + 1) / SWEEP_FRAMES);
    if (frame < end) return {ink: 'now', drawn, strength: 1};
    return {ink: 'said', drawn, strength: 1 - clamp01((frame - end + 1) / FADE_FRAMES)};
  });
}

/** How much of a page is written at `frame`, from the left: 0 before it starts, 1 a few frames after. */
export const pageWritten = (page: CaptionPage, frame: number): number => (frame < page.from ? 0 : easeOut((frame - page.from + 1) / WRITE_FRAMES));
