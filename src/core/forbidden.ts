/**
 * Words no video of the channel says or shows, whatever its narrator's tone:
 * strong profanity, spelled out or masked, and names or insults said to the
 * viewer. The validator runs this over every narration, every piece of
 * on-screen text and the YouTube text of a storyboard, so it holds whoever
 * wrote the storyboard: the pipeline's writer, an agent through the MCP tools,
 * or someone by hand.
 *
 * It is a backstop, not the rule. What a narration may say is in the tone rules
 * every writer is given (src/llm/tone.ts). The lists are short on purpose, so
 * that no ordinary sentence trips them: only words that are profanity in every
 * context. English is checked in Latin letters, which code-mixed Hindi and
 * Telugu use for their English words too, along with the commonest Hindi and
 * Telugu swear words written in Latin letters; Devanagari and Telugu script have
 * a few of the strongest words each.
 *
 * Pure text matching: shared with the browser bundle, like the rest of src/core.
 */

/** Strong English profanity and its common spellings, as whole words. */
const ENGLISH = /\b(?:f+u+c+k\w*|f+ck\w*|motherf\w*|shit\w*|bullshit\w*|bitch\w*|bastards?|assholes?|arseholes?|cunts?|dickheads?|wtf|stfu)\b/giu;

/** Hindi and Telugu swear words as code-mixed text writes them in Latin letters, as whole words. */
const ROMANISED = /\b(?:chutiy\w*|chootiy\w*|madarchod\w*|behe?nchod\w*|bhenchod\w*|bhosd\w*|bhosad\w*|gaandu|haramzad\w*|haramkhor\w*|lanja\w*)\b/giu;

/**
 * The words a masked spelling may stand for: "f*ck", "sh!t", "a$$hole" and
 * "f***" are each one of these with letters replaced by symbols or digits.
 */
const MASKABLE = [
  'fuck', 'fucks', 'fucked', 'fucker', 'fuckers', 'fucking', 'motherfucker', 'motherfuckers',
  'shit', 'shits', 'shitty', 'bullshit', 'bitch', 'bitches', 'bastard', 'bastards',
  'asshole', 'assholes', 'arsehole', 'cunt', 'cunts', 'dickhead', 'wtf', 'stfu',
];

/** Characters that stand in for a letter in a masked word. */
const MASK = '*@#$%!0-9';
const MASK_CHAR = new RegExp(`[${MASK}]`, 'u');

/** A run of letters and mask characters that starts with a letter: a word that may have letters masked. */
const MAYBE_MASKED = new RegExp(`(?<![\\p{L}\\p{N}${MASK}])\\p{L}[\\p{L}${MASK}]*`, 'gu');

/**
 * Whether a word is one of MASKABLE with some of its letters masked, each mask
 * character standing for one letter. An exclamation mark at the end is
 * punctuation, not a mask ("Wow!").
 */
function isMaskedSwear(token: string): boolean {
  const masked = Array.from(token.toLowerCase().replace(/!+$/u, ''));
  if (!masked.some((char) => MASK_CHAR.test(char))) return false;
  const pattern = new RegExp(`^${masked.map((char) => (MASK_CHAR.test(char) ? '\\p{L}' : char)).join('')}$`, 'u');
  return MASKABLE.some((candidate) => pattern.test(candidate));
}

/** Names for a person. Said to "you", each is an insult: "you idiot", "you're such a clown", "you absolute noob". */
const NAMES = String.raw`idiots?|morons?|clowns?|fools?|losers?|noobs?|imbeciles?|dumbass(?:es)?`;
const CALLED = new RegExp(
  String.raw`\byou(?:'re|’re|\s+are)?\s+(?!not\b)(?:(?:such|so|an?|total|complete|absolute|utter|real|stupid|dumb|little|big)\s+)*(?:${NAMES})\b`,
  'giu',
);

/**
 * An insult said of "you" as a statement: "you're clueless", "you are so stupid".
 * A condition or a reassurance is not one: "if you're clueless about caching,
 * start here", "don't worry if you are useless at estimating".
 */
const SAID_OF_YOU =
  /(?<!\b(?:if|when|whether|unless|worry|feel|think)\s+)\byou(?:'re|’re|\s+are)\s+(?!not\b)(?:(?:so|such|totally|completely|absolutely|utterly|really)\s+)*(?:stupid|dumb|useless|pathetic|clueless|brainless|incompetent|hopeless)\b/giu;

/** A letter of an Indian script with its vowel signs: what words in Devanagari and Telugu are made of. */
const INDIC = String.raw`[\p{L}\p{M}]`;
/** The whole word, nothing joined to it. */
const word = (body: string): RegExp => new RegExp(String.raw`(?<!${INDIC})(?:${body})(?!${INDIC})`, 'gu');
/** A word that starts like this, with any ending. */
const stem = (body: string): RegExp => new RegExp(String.raw`(?<!${INDIC})(?:${body})${INDIC}*`, 'gu');

/** A consonant that may carry a nukta takes it or not: "ड़" and "ड" are one letter here, whichever way the text writes them. */
const nukta = (body: string): string => body.replace(/([कखगजडढफ])/gu, '$1\\u093C?');

/**
 * The strongest Hindi swear words in Devanagari. Words that also have an
 * everyday meaning (साला, कमीना, कुत्ता, and हराम on its own) are left to the
 * tone rules.
 * "गांड", "लंड" and "लौडा" are whole words, which keeps "गांडीव" and "लंडन" out.
 */
const DEVANAGARI = [
  stem('च[ूु]तिय'),
  stem(`${INDIC}*चोद`),
  stem(nukta('भोसड')),
  word(nukta('गा[ंँ]ड[ूु]?')),
  word('रंडी|रण्डी'),
  word(nukta('लंड|लौडा|लौडे')),
  stem(nukta('हराम(?:ी|ि|जाद|खोर)')),
  stem(nukta('भडव[ाे]')),
];

/**
 * The strongest Telugu swear words. "దెంగ" followed by a virama is left alone,
 * which keeps "దెంగ్యూ" (dengue) out; "మడ్డ" and "గుద్ద" are whole words, which
 * keeps "మడ్డి" (sediment) and "గుద్దు" (punch) out.
 */
const TELUGU = [stem('లంజ'), stem('దెంగ(?!\\u0C4D)'), word('పూకు'), word('మడ్డ'), word('గుద్ద'), stem('నీయమ్మ|నీయబ్బ')];

/** The words of a text that no tone allows, as written, each once. Empty when there are none. */
export function forbiddenWords(text: string): string[] {
  const found: string[] = [];
  const collect = (pattern: RegExp, source: string): void => {
    for (const match of source.matchAll(pattern)) found.push(match[0]);
  };
  collect(ENGLISH, text);
  collect(ROMANISED, text);
  for (const match of text.matchAll(MAYBE_MASKED)) {
    if (isMaskedSwear(match[0])) found.push(match[0].replace(/!+$/u, ''));
  }
  collect(CALLED, text);
  collect(SAID_OF_YOU, text);
  // In NFC a letter with a nukta is always the letter followed by the nukta sign, the form DEVANAGARI is written for.
  const composed = text.normalize('NFC');
  for (const pattern of [...DEVANAGARI, ...TELUGU]) collect(pattern, composed);
  return [...new Set(found.map((match) => match.replace(/\s+/gu, ' ')))];
}

/** What an author is told about such words. */
export const forbiddenMessage = (words: readonly string[]): string =>
  `remove ${words.map((found) => `"${found}"`).join(', ')}: no tone allows profanity or calling anyone a name. A roast aims at the decision, never at the person`;
