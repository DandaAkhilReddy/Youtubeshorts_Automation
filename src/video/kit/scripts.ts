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
import {canDraw, clusters, textWidth, type FontName} from './text';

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
/**
 * Devanagari consonants Anek Devanagari has no half form for (ङ छ ट ठ ड ढ द ह, and ड़ ढ़), found by having Chrome set
 * every consonant before a virama and every other consonant: joined to the next one through a virama, one keeps its
 * full width and shows the virama under it, so that ट्स is as wide as ट and स. ळ and ऴ have a half form, but one
 * wider than `HALF_FORM`. These are counted at their full width before a virama, except before ra (the stroke of
 * rakar) and in `STACKED`.
 */
const NO_HALF_FORM = new Set([0x0919, 0x091b, 0x091f, 0x0920, 0x0921, 0x0922, 0x0926, 0x0939, 0x095c, 0x095d, 0x0933, 0x0934]);
/**
 * Pairs of those that the face stacks into one glyph, much narrower than the two side by side (ट्ट, द्ध, ह्म): they
 * stay counted as a half form and the full second consonant, wider than they are.
 */
const STACKED = new Set('ङ्क ङ्ग ङ्म छ्व ट्ट ट्ठ ट्व ठ्ठ ड्ड ड्ढ ढ्ढ द्ग द्द द्ध द्न द्ब द्भ द्म द्य द्व ह्ण ह्न ह्म ह्य ह्ल ह्व'.split(' '));
/** Ra joined below the consonant before it is a short stroke, about half as wide as ra. */
const RAKAR = 0.5;
/** Ra with the sign u, and with uu, is one glyph this much wider than ra, in thousandths of an em. */
const RU_EXTRA = 300;
const RUU_EXTRA = 400;
/** A Telugu consonant written under the one before it (a vattu) takes about this share of its own width. */
const VATTU = 0.35;

/**
 * Width of `word` in thousandths of an em, set in the face of `script`. Any other character is drawn by the first
 * of the `rest` faces that has it, as the browser goes down a font stack, or by the last of them; a cluster of such
 * characters that the browser draws as one, such as a flag, by the first that has all of it.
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
  const other = (text: string): number => textWidth(text, 1000, rest.find((face) => canDraw(text, face)) ?? rest[rest.length - 1] ?? 'latin');

  let units = 0;
  // A cluster of characters the face does not have, drawn as one: where it starts, and the indexes of its other
  // characters, which are counted with it. The joiners between letters, which the face has, draw nothing, so the
  // English letter before one ("server‌లో") is still counted on its own.
  const alone = new Map<number, string>();
  const within = new Set<number>();
  let start = 0;
  for (const cluster of clusters(word)) {
    const length = Array.from(cluster).length;
    const drawn = Array.from(cluster).filter((char) => !/\p{Cf}/u.test(char));
    if (drawn.length > 1 && drawn.every((char) => !widths.has(char.codePointAt(0)!))) {
      alone.set(start, cluster);
      for (let index = start + 1; index < start + length; index++) within.add(index);
    }
    start += length;
  }
  codes.forEach((code, index) => {
    if (within.has(index)) return;
    const cluster = alone.get(index);
    if (cluster !== undefined) {
      units += other(cluster);
      return;
    }
    const own = widths.get(code);
    if (own === undefined) {
      units += other(String.fromCodePoint(code));
      return;
    }
    let width = own;
    const joinsBefore = at(before(index)) === virama && isConsonant(script, at(before(before(index))));
    const joinsAfter = isConsonant(script, code) && at(next(index)) === virama && isConsonant(script, at(next(next(index))));
    if (script === 'telugu') {
      if (isConsonant(script, code) && joinsBefore) width *= VATTU;
    } else {
      const joined = joinsAfter ? at(next(next(index)))! : 0;
      const stacked = next(index) === index + 1 && STACKED.has(String.fromCodePoint(code, virama, joined));
      if (code === RA && joinsBefore) width *= RAKAR;
      else if (joinsAfter) width *= code === RA ? 0 : NO_HALF_FORM.has(code) && joined !== RA && !stacked ? 1 : HALF_FORM;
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
