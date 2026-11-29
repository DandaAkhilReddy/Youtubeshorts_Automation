/**
 * How wide a word of Hindi or Telugu is on screen, without asking a browser.
 *
 * Burned-in captions write out the narration, and Hindi and Telugu narration is
 * code-mixed: Devanagari or Telugu words with English terms in Latin script. A
 * word in an Indic script is set in Anek Devanagari or Anek Telugu and measured
 * here, with the widths scripts/gen-fonts.mjs reads from those font files; any
 * other character of it (the English of "server‌లో", a "?") is drawn by the next
 * face of the stack that has it, and measured with that face's widths.
 *
 * An Indic word is not the sum of its characters: the font joins clusters of
 * them into other glyphs. A consonant before a virama becomes a half form in
 * Devanagari, or puts the next one under itself as a subscript (a vattu) in
 * Telugu; ra before a virama becomes the reph mark over the next consonant, and
 * ra after one a short stroke under the one before; ra with u or uu is a
 * ligature wider than ra. Each is counted at a share of the plain glyph, found
 * by comparing with how Chrome sets the bundled faces: on the narration of every
 * storyboard and a list of technical words (tests/fixtures/measured/caption-widths.json),
 * a word is never more than 1.5% wider than counted here, and a few stacked
 * conjuncts are counted wider than they are. Whoever fits text with these widths
 * keeps a few percent in hand for the rest (`WIDTH_SLACK`).
 *
 * Pure: no DOM, no Node APIs.
 */
import {SCRIPT_WIDTHS} from './metrics.gen';
import {canDraw, textWidth, type FontName} from './text';

export type IndicScript = keyof typeof SCRIPT_WIDTHS;

/** Share of its width a text measured here may still need beyond what is counted: see the comment at the top. */
export const WIDTH_SLACK = 0.03;

const WIDTHS = Object.fromEntries(Object.entries(SCRIPT_WIDTHS).map(([script, pairs]) => [script, new Map(pairs.map(([code, width]) => [code, width]))])) as Record<
  IndicScript,
  Map<number, number>
>;

/** The script of a character, by its Unicode block; null for anything that is not Devanagari or Telugu. */
export function scriptOfChar(char: string): IndicScript | null {
  const code = char.codePointAt(0) ?? 0;
  if (code >= 0x0900 && code <= 0x097f) return 'devanagari';
  if (code >= 0x0c00 && code <= 0x0c7f) return 'telugu';
  return null;
}

/** The Indic script a word is written in, or null for a word with no Devanagari or Telugu letter in it. */
export function scriptOf(word: string): IndicScript | null {
  for (const char of word) {
    const script = scriptOfChar(char);
    if (script) return script;
  }
  return null;
}

const VIRAMA: Record<IndicScript, number> = {devanagari: 0x094d, telugu: 0x0c4d};
const NUKTA: Record<IndicScript, number> = {devanagari: 0x093c, telugu: 0x0c3c};
const RA = 0x0930;
const U_SIGN = 0x0941;
const UU_SIGN = 0x0942;

const isConsonant = (script: IndicScript, code: number | undefined): boolean => {
  if (code === undefined) return false;
  if (script === 'devanagari') return (code >= 0x0915 && code <= 0x0939) || (code >= 0x0958 && code <= 0x095f) || (code >= 0x0978 && code <= 0x097f);
  return (code >= 0x0c15 && code <= 0x0c39) || (code >= 0x0c58 && code <= 0x0c5a);
};

/** A consonant joined to the next one through a virama is drawn as a half form at about this share of its width. */
const HALF_FORM = 0.75;
/** Ra joined below the consonant before it is a short stroke, about half as wide as ra. */
const RAKAR = 0.5;
/** Ra with the sign u, and with uu, is one glyph this much wider than ra, in thousandths of an em. */
const RU_EXTRA = 300;
const RUU_EXTRA = 400;
/** A Telugu consonant written under the one before it (a vattu) takes about this share of its own width. */
const VATTU = 0.35;

/**
 * Width of `word` in thousandths of an em, set in the face of `script`. Any other character is drawn by the first
 * of the `rest` faces that has it, as the browser goes down a font stack, or by the last of them.
 */
function indicUnits(word: string, script: IndicScript, rest: readonly FontName[]): number {
  const widths = WIDTHS[script];
  const virama = VIRAMA[script];
  const codes = Array.from(word, (char) => char.codePointAt(0)!);
  const at = (index: number): number | undefined => codes[index];
  // The character after and before `index`. A nukta changes the sound of the consonant it follows, not how that
  // consonant joins the next one, so it is stepped over.
  const next = (index: number): number => (at(index + 1) === NUKTA[script] ? index + 2 : index + 1);
  const before = (index: number): number => (at(index - 1) === NUKTA[script] ? index - 2 : index - 1);

  let units = 0;
  codes.forEach((code, index) => {
    const own = widths.get(code);
    if (own === undefined) {
      const char = String.fromCodePoint(code);
      units += textWidth(char, 1000, rest.find((face) => canDraw(char, face)) ?? rest[rest.length - 1] ?? 'latin');
      return;
    }
    let width = own;
    const joinsBefore = at(before(index)) === virama && isConsonant(script, at(before(before(index))));
    const joinsAfter = isConsonant(script, code) && at(next(index)) === virama && isConsonant(script, at(next(next(index))));
    if (script === 'telugu') {
      if (isConsonant(script, code) && joinsBefore) width *= VATTU;
    } else {
      if (code === RA && joinsBefore) width *= RAKAR;
      else if (joinsAfter) width *= code === RA ? 0 : HALF_FORM;
      if (code === RA && at(index + 1) === U_SIGN) width += RU_EXTRA;
      if (code === RA && at(index + 1) === UU_SIGN) width += RUU_EXTRA;
    }
    units += width;
  });
  return units;
}

/**
 * Width in px of a word set in the Indic face of `script` at `fontSize`: the face draws the letters of its script,
 * and the `rest` of its font stack everything else, by default Anek Latin 700. Kerning is ignored.
 */
export const indicWidth = (word: string, fontSize: number, script: IndicScript, rest: readonly FontName[] = ['latin']): number =>
  (indicUnits(word, script, rest) * fontSize) / 1000;
