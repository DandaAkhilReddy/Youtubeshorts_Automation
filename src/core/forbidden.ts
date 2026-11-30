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

/**
 * Strong English profanity and its common spellings, as whole words: "fuck" anywhere in a word ("clusterfuck"),
 * the others at the start of one, and the common compounds of "shit".
 */
const ENGLISH =
  /\b(?:\w*f+u+c+k\w*|f+ck\w*|motherf\w*|shit\w*|(?:bull|horse|bat|dip|ape|chicken|dog|jack)shit\w*|bitch\w*|bastards?|assholes?|arseholes?|cunts?|dickheads?|dumbass(?:es)?|jackass(?:es)?|wtf|stfu)\b/giu;

/**
 * Hindi and Telugu swear words as code-mixed text writes them in Latin letters, as whole words. "deng..." leaves
 * out "dengue", the fever.
 */
const ROMANISED = /\b(?:chutiy\w*|chootiy\w*|madarchod\w*|behe?nchod\w*|bhenchod\w*|bhosd\w*|bhosad\w*|gaandu|haramzad\w*|haramkhor\w*|lanja\w*|deng(?!ue\b)[uaei]\w*|\w*p(?:u|oo)ku)\b/giu;

/** Characters that stand in for a letter in a masked word: a symbol for any letter, a digit for a letter it looks like. */
const MASK = '*@#$%!0-9';
const MASK_CHAR = new RegExp(`[${MASK}]`, 'u');
/**
 * The letters a digit can stand for ("sh1t", "a55hole"). A digit stands for no other letter, so ids and versions
 * such as "W49", "S256" (the PKCE method) and "a0000000" are not taken for "wtf", "stfu" or "assholes".
 */
const DIGIT_LETTERS: Readonly<Record<string, string>> = {'0': 'o', '1': 'il', '3': 'e', '4': 'a', '5': 's', '6': 'bg', '7': 't', '8': 'b', '9': 'g'};

/**
 * A word that may have letters masked: letters and mask characters, starting with a letter, or with a "$" standing
 * for an "s" ("$hit"; "$5" is money). A "#" or "@" in front belongs to a hashtag or a handle ("#f*ck"), not to the word.
 */
const MAYBE_MASKED = new RegExp(`(?<![\\p{L}\\p{N}${MASK}])[#@]?(\\$?\\p{L}[\\p{L}${MASK}]*)`, 'gu');

/** Whole words a masked spelling may stand for: "f*ck", "a$$hole", "f***", "F@#K". */
const MASKED_WORDS = ['wtf', 'stfu'];
/** Words a masked spelling may start with, whatever follows: "sh*tshow", "f*cking", "bullsh*tting", "b!tches". */
const MASKED_STEMS = [
  'fuck', 'motherfuck', 'shit', 'bullshit', 'horseshit', 'batshit', 'dipshit', 'apeshit', 'chickenshit', 'dogshit', 'jackshit',
  'bitch', 'bastard', 'asshole', 'arsehole', 'cunt', 'dickhead', 'dumbass', 'jackass',
];
/** Masked anywhere in a word, from its first letter on: "clusterf*ck". */
const MASKED_INFIXES = ['fuck'];

/** Whether `part` is `word` with some letters masked, each mask character standing for one letter, and at least one masked. */
function masks(part: readonly string[], word: string): boolean {
  if (part.length !== word.length) return false;
  let masked = false;
  for (let index = 0; index < part.length; index++) {
    const char = part[index]!;
    const letter = word[index]!;
    if (/\p{Nd}/u.test(char)) {
      if (!(DIGIT_LETTERS[char] ?? '').includes(letter)) return false;
      masked = true;
    } else if (MASK_CHAR.test(char)) masked = true;
    else if (char !== letter) return false;
  }
  return masked;
}

/**
 * Whether a word is profanity with some of its letters masked: one of MASKED_WORDS, or a word that starts with one of
 * MASKED_STEMS, or "fuck" inside it starting with a real "f". An exclamation mark at the end is punctuation, not a
 * mask ("Wow!").
 */
function isMaskedSwear(token: string): boolean {
  const chars = Array.from(token.toLowerCase().replace(/!+$/u, ''));
  if (!chars.some((char) => MASK_CHAR.test(char))) return false;
  if (MASKED_WORDS.some((word) => masks(chars, word))) return true;
  if (MASKED_STEMS.some((stem) => chars.length >= stem.length && masks(chars.slice(0, stem.length), stem))) return true;
  return MASKED_INFIXES.some((infix) => chars.some((char, at) => char === infix[0] && masks(chars.slice(at, at + infix.length), infix)));
}

/** Names for a person. Said to "you", each is an insult: "you idiot", "you're such a clown", "you absolute noob". */
const NAMES = String.raw`idiots?|morons?|clowns?|fools?|losers?|noobs?|imbeciles?|dumbass(?:es)?`;
/** Not a name for a person: "clown car", "a clown move", "a fool's errand", "idiot-proof". */
const NOT_A_NAME = String.raw`(?![-'’]|\s+(?:shows?|cars?|fiesta|world|town|moves?|energy|college|school|shoes|errand)\b)`;
/** "You", and "you" said to several viewers at once: "you guys", "you people", "y'all". */
const YOU = String.raw`(?:you(?:\s+(?:guys|all|people|folks|lot|two))?|y['’]all)`;
const ARE = String.raw`(?:['’]re|\s+are)`;

/**
 * What a "you" may follow without being insulted: a condition ("if you're new to this"), a worry or feeling of the
 * viewer's own ("don't worry if", "feel like you're hopeless at this?"), a claim that is denied ("it doesn't mean
 * you're dumb", "nobody thinks you're stupid", "it's not that you're dumb"), or someone else's words refused ("don't
 * let anyone tell you you're a fool"). Only the words right before "you" count, so a comma ends their reach: "if
 * this is your design, you're an idiot" is an insult.
 */
const EXEMPT = String.raw`(?<!\b(?:${[
  String.raw`if|when|whenever|whether|unless|in\s+case|even\s+if|as\s+if|what\s+if|suppose|supposing`,
  String.raw`worry|worried|worrying|afraid|scared|fear|feel|feels|felt|feeling|(?:feel|feels|felt|feeling)\s+like`,
  String.raw`(?:does\s*n['’]?t|does\s+not|did\s*n['’]?t|did\s+not|won['’]?t|will\s+not|would\s*n['’]?t|would\s+not|do\s*n['’]?t|do\s+not|is\s*n['’]?t|is\s+not|not|never)\s+(?:mean|means|meant|make|makes|made|say|says|said|prove|proves|imply|implies|think|believe|feel)(?:\s+that)?`,
  String.raw`not\s+that`,
  String.raw`(?:nobody|no\s+one|no-one)\s+(?:thinks|thought|says|said|believes|calls|called|(?:will|would|is\s+going\s+to)\s+(?:think|say|call))(?:\s+that)?`,
  String.raw`(?:do\s*n['’]?t|do\s+not|never)\s+let\s+(?:anyone|anybody|someone|somebody|them|people|others)\s+(?:tell|call|convince)\s+you(?:\s+that)?`,
].join('|')})\s+)`;

/** A name said to "you": "you idiot", "you're such a clown", "you guys are idiots". "You're not an idiot" is not one. */
const CALLED = new RegExp(
  String.raw`${EXEMPT}\b${YOU}${ARE}?\s+(?!not\b)(?:(?:such|so|an?|total|complete|absolute|utter|real|stupid|dumb|little|big|bunch\s+of)\s+)*(?:${NAMES})\b${NOT_A_NAME}`,
  'giu',
);

/** An insult said of "you" as a statement: "you're clueless", "you are so stupid". */
const SAID_OF_YOU = new RegExp(
  String.raw`${EXEMPT}\b${YOU}${ARE}\s+(?!not\b)(?:(?:so|such|totally|completely|absolutely|utterly|really)\s+)*(?:stupid|dumb|useless|pathetic|clueless|brainless|incompetent|hopeless)\b`,
  'giu',
);

/** A name for whoever would do something, which takes in the viewer who would: "only an idiot would", "what an idiot", "some idiot hardcoded it". */
const NAME_FOR_ANYONE = new RegExp(
  String.raw`\b(?:only|what|some|such)\s+(?:an?\s+)?(?:(?:total|complete|absolute|utter|real|stupid|dumb|little|big)\s+)*(?:${NAMES})\b${NOT_A_NAME}`,
  'giu',
);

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
 * keeps "మడ్డి" (sediment) and "గుద్దు" (punch) out. "పూకు" counts with anything
 * in front of it ("ఎర్రిపూకు").
 */
const TELUGU = [stem('లంజ'), stem('దెంగ(?!\\u0C4D)'), stem(`${INDIC}*పూకు`), word('మడ్డ'), word('గుద్ద'), stem('నీయమ్మ|నీయబ్బ')];

type Found = {text: string; start: number; end: number};

/** The words of a text that no tone allows, as written, each once. Empty when there are none. */
export function forbiddenWords(text: string): string[] {
  const plain: Found[] = [];
  const masked: Found[] = [];
  const collect = (pattern: RegExp, source: string): void => {
    for (const match of source.matchAll(pattern)) plain.push({text: match[0], start: match.index, end: match.index + match[0].length});
  };
  collect(ENGLISH, text);
  collect(ROMANISED, text);
  for (const match of text.matchAll(MAYBE_MASKED)) {
    const token = match[1]!;
    if (!isMaskedSwear(token)) continue;
    const start = match.index + match[0].length - token.length;
    const shown = token.replace(/!+$/u, '');
    masked.push({text: shown, start, end: start + shown.length});
  }
  collect(CALLED, text);
  collect(SAID_OF_YOU, text);
  collect(NAME_FOR_ANYONE, text);
  // In NFC a letter with a nukta is always the letter followed by the nukta sign, the form DEVANAGARI is written for.
  // Positions in the composed text are not compared with the others: no Indic word overlaps a Latin one.
  const composed = text.normalize('NFC');
  for (const pattern of [...DEVANAGARI, ...TELUGU]) for (const match of composed.matchAll(pattern)) plain.push({text: match[0], start: -1, end: -1});
  // A finding inside a longer one is reported as the longer one only: "motherf*cker", not "motherf" too, and "You are
  // such an idiot", not "such an idiot" too.
  const all = [...plain, ...masked];
  const inside = (inner: Found, outer: Found): boolean => inner !== outer && inner.start >= 0 && inner.start >= outer.start && inner.end <= outer.end && inner.end - inner.start < outer.end - outer.start;
  const kept = all.filter((found) => !all.some((outer) => inside(found, outer))).sort((a, b) => a.start - b.start);
  return [...new Set(kept.map((found) => found.text.replace(/\s+/gu, ' ')))];
}

/** What an author is told about such words. */
export const forbiddenMessage = (words: readonly string[]): string =>
  `remove ${words.map((found) => `"${found}"`).join(', ')}: no tone allows profanity or calling anyone a name. A roast aims at the decision, never at the person`;
