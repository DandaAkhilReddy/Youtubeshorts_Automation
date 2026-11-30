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
 * a few of the strongest words each. Hindi and Telugu written in Latin letters
 * are ordinary text too (the channels' titles are), so a Latin-letter swear
 * word is only one that no everyday word of either language is spelled as, or,
 * for the few spelled like an everyday Hindi word, one in text that is not Hindi.
 *
 * Pure text matching: shared with the browser bundle, like the rest of src/core.
 */

import type {Language} from './languages';

/**
 * Strong English profanity and its common spellings, as whole words: "fuck" anywhere in a word ("clusterfuck"),
 * the others at the start of one, and the common compounds of "shit". "fuk" is a whole word with its endings, which
 * keeps "Fukuoka" out.
 */
const ENGLISH =
  /\b(?:\w*f+u+c+k\w*|f+ck\w*|f+u+k+(?:s|d|ed|er|ers|in|ing)?|motherf\w*|shit\w*|(?:bull|horse|bat|dip|ape|chicken|dog|jack)shit\w*|bitch\w*|bastards?|assholes?|arseholes?|cunts?|dickheads?|dumbass(?:es)?|jackass(?:es)?|wtf|stfu)\b/giu;

/**
 * Hindi and Telugu swear words as code-mixed text writes them in Latin letters, as whole words.
 *
 * The Telugu verb "dengu" in every form ("dengu", "denga", "dengina", "dengesta", "dengeyi", "denginchuko",
 * "dengutha"), but not "dengue", the fever, nor the name "Deng". "pooku" or "puku" alone or after "erri", however that
 * is spelled ("erripuku", "yerripooku", "eripuku"), and "pooku", with its long vowel, after anything ("pichipooku",
 * "neepooku"), as "పూకు" counts in Telugu script; but "-puku", with a short one, at the end of no other word: the
 * Telugu dative "-ku" after a noun in "-pu" is everyday Telugu ("tappuku", to the mistake; "maarpuku", to the change;
 * "vaipuku", towards), and "poku", with one "o", is "don't go".
 */
const ROMANISED =
  /\b(?:chutiy\w*|chootiy\w*|madarchod\w*|behe?nchod\w*|bhenchod\w*|bhosd\w*|bhosad\w*|gaandu|haramzad\w*|haramkhor\w*|lanja\w*|deng(?:[aei]\w*|u(?!es?\b)\w*)|(?:y?e+r+i+)?p+(?:oo+|u+)k+u|\w*p(?:oo+|uu+)k+u)\b/giu;

/**
 * Forms of "dengu" spelled like everyday Hindi, the future of "dena", to give: "samjha denge" (we will explain),
 * "sikha dengi", "bata dengey", and the same spelled "dengee", "dengein" and "dengay". The language of the text says
 * which word it is: they pass in Hindi text, and are the swear word in Telugu text ("dengey" is its imperative, as
 * "దెంగెయ్" is in Telugu script) and in English text, where no everyday word is spelled so.
 */
const HINDI_TOO = /^(?:denge|dengi|dengey|dengee|dengein|dengay)$/iu;
/**
 * The ones of those that text whose language is not given passes too, since it may be Hindi: the three spellings every
 * caller has always seen pass there. The other spellings pass only in text known to be Hindi (the validator always
 * says which language a field is in).
 */
const HINDI_TOO_UNSAID = /^(?:denge|dengi|dengey)$/iu;

/** Characters that stand in for a letter in a masked word: a symbol for any letter, a digit for a letter it looks like. */
const MASK = '*@#$%!0-9';
const MASK_CHAR = new RegExp(`[${MASK}]`, 'u');
/**
 * The letters a digit can stand for ("sh1t", "a55hole", "5hit"). A digit stands for no other letter, so ids and
 * versions such as "W49", "S256" (the PKCE method) and "a0000000" are not taken for "wtf", "stfu" or "assholes".
 */
const DIGIT_LETTERS: Readonly<Record<string, string>> = {'0': 'o', '1': 'il', '3': 'e', '4': 'a', '5': 's', '6': 'bg', '7': 't', '8': 'b', '9': 'g'};

/**
 * A word that may have letters masked: letters and mask characters with at least one letter among them, starting with
 * a letter, with a "$" standing for an "s" ("$hit", "$#!t"), or with a digit standing for a letter it looks like
 * ("5hit"). Money ("$5", "$$$") and numbers have no letter in them. A "#" or "@" in front belongs to a hashtag or a
 * handle ("#f*ck"), not to the word, and a word right after another mask character, such as the "**" of bold text in
 * "**It adds**", is not taken for a masked one.
 */
const MAYBE_MASKED = new RegExp(`(?<![\\p{L}\\p{N}${MASK}])[#@]?((?=[\\p{L}${MASK}]*\\p{L})(?:\\p{L}|\\$|\\p{Nd})[\\p{L}${MASK}]*)`, 'gu');

/** Whole words a masked spelling may stand for: "f*ck", "a$$hole", "f***", "F@#K". */
const MASKED_WORDS = ['wtf', 'stfu'];
/** Words a masked spelling may start with, whatever follows: "sh*tshow", "f*cking", "bullsh*tting", "b!tches". */
const MASKED_STEMS = [
  'fuck', 'motherfuck', 'shit', 'bullshit', 'horseshit', 'batshit', 'dipshit', 'apeshit', 'chickenshit', 'dogshit', 'jackshit',
  'bitch', 'bastard', 'asshole', 'arsehole', 'cunt', 'dickhead', 'dumbass', 'jackass',
];
/** Masked anywhere in a word, from its first letter on: "clusterf*ck". */
const MASKED_INFIXES = ['fuck'];

/**
 * Whether `part` is `word` with some letters masked, each mask character standing for one letter, and at least one
 * masked. A "$" that starts the word stands for an "s" only: "$#!t" is "shit", "$until" is no word masked.
 */
function masks(part: readonly string[], word: string): boolean {
  if (part.length !== word.length) return false;
  let masked = false;
  for (let index = 0; index < part.length; index++) {
    const char = part[index]!;
    const letter = word[index]!;
    const standsFor = index === 0 && char === '$' ? 's' : /\p{Nd}/u.test(char) ? (DIGIT_LETTERS[char] ?? '') : null;
    if (standsFor !== null) {
      if (!standsFor.includes(letter)) return false;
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

// ---------------------------------------------------------------------------
// Names and insults said to the viewer
// ---------------------------------------------------------------------------

/** Names for a person that insult whoever they are said to. */
const INSULTS = String.raw`idiots?|morons?|clowns?|fools?|losers?|imbeciles?|dumbass(?:es)?`;
/** A name for someone new to a subject: an insult said to the viewer ("you noob"), but not when it says where a viewer may stand ("if you're a noob, start here"). */
const NEWCOMER = String.raw`noobs?`;
const NAMES = `${INSULTS}|${NEWCOMER}`;
const IS_NEWCOMER = new RegExp(`^(?:${NEWCOMER})$`, 'iu');
/** Names that are verbs too: "what fools beginners", "it only fools the health check", "can you fool a load balancer?". */
const VERB_TOO = /^(?:fools?|clowns?)$/iu;
/** Not a name for a person: "clown car", "a clown move", "a fool's errand", "idiot-proof", "a noob mistake". */
const NOT_A_NAME = String.raw`(?![-'’]|\s+(?:shows?|cars?|fiesta|world|town|moves?|energy|college|school|shoes|errand|mistakes?|errors?|traps?|questions?)\b)`;
/** "You", and "you" said to several viewers at once: "you guys", "you people", "y'all". */
const YOU = String.raw`(?:you(?:\s+(?:guys|all|people|folks|lot|two))?|y['’]all)`;
/** What may come before a name: "a complete and utter idiot", "such a bunch of clowns", "a bit of an idiot". */
const NAME_MODIFIER = String.raw`such|so|an?|total|complete|absolute|utter|real|stupid|dumb|little|big|bunch\s+of|bit\s+of`;
/**
 * Words that make a name or an insult said of the viewer no softer, or stronger: "you're just an idiot", "you're kind of
 * an idiot", "you are actually stupid", "you're honestly clueless", "you're very stupid", "you're too dumb for this",
 * "you're just plain stupid". After "you" without "are" they would be adverbs of a verb ("you really fool yourself",
 * "you just clown around"), so a name needs "are" before or after them ("you really are an idiot").
 */
const INTENSIFIER = String.raw`very|extremely|incredibly|super|too|plain|downright|just|really|literally|basically|actually|honestly|truly|simply|seriously|genuinely|clearly|obviously|definitely|frankly|totally|completely|absolutely|utterly|pretty|quite|kind\s+of|sort\s+of|kinda|sorta`;
const HAS_INTENSIFIER = new RegExp(String.raw`\b(?:${INTENSIFIER})\b`, 'iu');
/**
 * "Are", with "all" or "both" after it for several viewers ("you're all idiots", "you are both clueless"), or with words
 * before it that make what follows no softer ("you really are an idiot", "you honestly are stupid").
 */
const ARE = String.raw`(?:['’]re|(?:\s+(?:${INTENSIFIER}))*\s+are)(?:\s+(?:all|both))?`;
/** What may come before a name, one or several, with "and" between them. */
const NAME_MODIFIERS = String.raw`(?:(?:${NAME_MODIFIER}|${INTENSIFIER})(?:\s+and)?\s+)*`;
/** Words that insult whoever they are said of: "you're clueless", "you are so stupid". */
const TRAITS = String.raw`stupid|dumb|useless|pathetic|clueless|brainless|incompetent|hopeless`;
/** What may come before such a word: "you are so stupid", "you're just stupid", "you're a bit clueless", "you're really that stupid". */
const TRAIT_MODIFIERS = String.raw`(?:(?:so|such|that|${INTENSIFIER}|a\s+(?:bit|little))(?:\s+and)?\s+)*`;

/** A name said to "you": "you idiot", "you're such a clown", "you guys are idiots", "you're all fools". "You're not an idiot" is not one. */
const CALLED = new RegExp(String.raw`\b${YOU}(?<are>${ARE})?\s+(?!not\b)(?<modifiers>${NAME_MODIFIERS})(?<name>${NAMES})\b${NOT_A_NAME}`, 'giu');

/**
 * An insult said of "you" as a statement: "you're clueless", "you are so stupid", "you're both useless", "you're just
 * stupid", "you really are stupid", "you're really that stupid".
 */
const SAID_OF_YOU = new RegExp(String.raw`\b${YOU}${ARE}\s+(?!not\b)${TRAIT_MODIFIERS}(?:${TRAITS})\b`, 'giu');

/**
 * The same asked as a question that ends there: "Are you stupid?", "Are you guys idiots or what?", "Are you really that
 * stupid?". One that goes on to a subject asks where the viewer stands ("Are you clueless about caching? Start here"),
 * and "Are you a noob?" asks how new the viewer is.
 */
const ASKED = new RegExp(
  String.raw`\b(?:are|aren['’]?t|were|weren['’]?t)\s+${YOU}(?:\s+(?:all|both))?\s+(?!not\b)(?:(?:${NAME_MODIFIER}|${INTENSIFIER}|that)(?:\s+and)?\s+)*(?:${TRAITS}|${INSULTS})\b${NOT_A_NAME}(?=\s*(?:[?!.…]|$)|\s+or\b)`,
  'giu',
);

/**
 * A name or an insult the viewer is told to be or to stop being, which says the viewer is one: "don't be an idiot",
 * "stop being stupid", "never be such a fool". Only an order, at the start of its clause: "don't be afraid to ask",
 * "stop being clever with timeouts" and "you'll never be clueless about caching again" are none.
 */
const TOLD = new RegExp(
  String.raw`\b(?:(?:do\s*n['’]?t|do\s+not|never)(?:\s+ever)?\s+be|(?:stop|quit)\s+being)\s+(?!not\b)(?:(?:(?:${NAME_MODIFIER}|${INTENSIFIER}|that|the)(?:\s+and)?\s+)*(?:${NAMES})\b${NOT_A_NAME}|${TRAIT_MODIFIERS}(?:${TRAITS})\b)`,
  'giu',
);
/** The start of an order: the start of a clause, with "please", "just", "so" or "now" after it ("So please, don't be"). */
const ORDER_START = /(?:^|[.!?…:;,—–(“"]\s*|\b(?:and|but|or|so|because|then|now|please|just|simply|seriously|honestly)\s+)$/iu;

/**
 * A name for whoever would do something, which takes in the viewer who would: "only an idiot would", "what an idiot",
 * "some idiot hardcoded it", "one of those idiots who skip backups". ("One of those noobs" is where someone stands.)
 */
const NAME_FOR_ANYONE = new RegExp(
  String.raw`\b(?<lead>only|what|some|such|one\s+of\s+(?:those|these|the|them))\s+(?<article>an?\s+)?(?<modifiers>(?:(?:total|complete|absolute|utter|real|stupid|dumb|little|big|bunch\s+of)(?:\s+and)?\s+)*)(?<name>${NAMES})\b${NOT_A_NAME}`,
  'giu',
);

/**
 * A negation that denies what follows: "doesn't", "would not", "shouldn't", "won't", "never", "I'm not". Not one that
 * says only what someone cannot do or has not done, which leaves the insult standing ("I can't believe you're so
 * stupid", "who hasn't called you a clown?", "I may not call you an idiot, but").
 */
const NEGATION = String.raw`(?:(?:does|did|do|would|should|must|need|is|are|was|were)\s*n['’]?t|won['’]?t|(?:does|did|do|will|would|should|must|need|is|are|was|were)\s+not|(?<!\b(?:can|could|may|might|shall|has|have|had)\s+)not|never)`;
/** "Can't" and "couldn't", which deny what follows only before what a thing means or proves: "that can't mean you're dumb". */
const CANNOT = String.raw`(?:can['’]?t|cannot|can\s+not|could\s*n['’]?t|could\s+not)`;

/**
 * Words right before "you" that deny what follows, so it is a reassurance: "it doesn't mean you're dumb", "that can't
 * mean you're dumb", "I'm not saying you're dumb", "nobody's saying you're stupid", "no one is calling you an idiot for
 * asking", "it's not because you're dumb", "that's not to say you're clueless", "don't let anyone tell you you're a
 * fool", and the viewer told not to feel so: "don't feel like you're stupid for asking", "you shouldn't feel like
 * you're dumb", "don't ever think you're dumb". A denial weakened ("I don't even think you're clueless, you're worse",
 * "I don't really think you're clueless") denies nothing.
 */
const DENIED = new RegExp(
  String.raw`\b(?:${[
    String.raw`${NEGATION}(?:\s+(?:ever|for\s+(?:a|one)\s+(?:second|moment|minute)))?\s+(?:mean|means|meant|make|makes|made|say|says|said|saying|prove|proves|proved|proving|imply|implies|implying|suggest|suggests|suggesting|think|thinking|thought|believe|believing|believed|feel|feeling|felt|call|calling|called|claim|claiming|claimed)(?:\s+like|\s+that)?`,
    String.raw`${CANNOT}\s+(?:mean|make|prove|imply|suggest)(?:\s+that)?`,
    String.raw`(?:not|is\s*n['’]?t|was\s*n['’]?t)\s+(?:that|because|since)`,
    String.raw`not\s+to\s+(?:say|suggest|imply)(?:\s+that)?`,
    String.raw`(?:nobody|no\s+one|no-one)(?:['’]s|\s+is|\s+was|\s+(?:will|would|is\s+going\s+to)(?:\s+ever)?)?(?:\s+(?:here|really|actually|ever|seriously))?\s+(?:thinks?|thought|thinking|says?|said|saying|believes?|believing|calls?|called|calling|claims?|claiming)(?:\s+that)?`,
    String.raw`(?:do\s*n['’]?t|do\s+not|never)\s+let\s+(?:anyone|anybody|someone|somebody|them|people|others)\s+(?:tell|call|convince)\s+you(?:\s+that)?`,
  ].join('|')})\s+$`,
  'iu',
);

/**
 * Words right before "you" that make what follows the viewer's own doubt, so it is a reassurance: "you might think
 * you're clueless", "you'll feel like you're clueless at first", "if you think you're dumb", "do you ever feel like
 * you're hopeless", "you're worried you're useless", the same asked with "do you" left out, at the start of a
 * sentence: "Think you're dumb?", "Worried you're clueless?", "Ever thought you're hopeless at this?", a feeling
 * anyone may have, said of no one in particular or of the viewer: "it's okay to feel like you're clueless", "no need to
 * feel you're dumb", "there's no shame in feeling like you're hopeless", "you don't need to feel like you're dumb", and
 * "no reason to think you're dumb", whoever has none. Not anyone else's: "I think you're stupid", "we feel you're
 * clueless", "I'm afraid you're hopeless", "it's easy to think you're an idiot", "I don't need to think you're an
 * idiot, I know it" and "I see nothing wrong with thinking you're an idiot" are insults.
 */
const OWN_DOUBT = new RegExp(
  `(?:${[
    String.raw`\b(?:you|y['’]all)(?:['’](?:d|ll)|\s+(?:might|may|could|would|should|will|probably|sometimes|often|still|really|also|just|ever|secretly|already|maybe))*\s+(?:think|thought|believe|believed|feel|felt|fear|feared|worry|worried|suspect|suspected|wonder|wondered|assume|assumed)(?:\s+like|\s+that)?`,
    String.raw`(?:\b(?:it|that)(?:['’]s|\s+is)(?:\s+(?:totally|perfectly|completely|quite|so|very|pretty))?\s+(?:ok|okay|fine|normal|alright|all\s+right)\s+to|\bno\s+reason\s+to|(?:^|[.!?…:;,—–(“"]\s*|\b(?:and|but|so|because|there['’]s|there\s+is|it['’]s|it\s+is|you|y['’]all|you\s+have)\s+)(?:(?:do\s*n['’]?t|do\s+not|never)\s+(?:need|have)\s+to|no\s+need\s+to|no\s+shame\s+in|nothing\s+wrong\s+with))\s+(?:feel|feeling|think|thinking|believe|believing|worry|worrying)(?:\s+like|\s+that)?`,
    String.raw`\b(?:you|y['’]all)(?:['’]re|\s+are|\s+were|['’]ve\s+been|\s+have\s+been|\s+get|\s+feel)\s+(?:worried|afraid|scared|convinced|sure|certain|nervous)(?:\s+that)?`,
    String.raw`(?:^|[.!?…:;,—–(“"]\s*)(?:ever\s+)?(?:think|thinking|thought|feel|feeling|felt|believe|worried|afraid|scared|convinced|sure)(?:\s+like|\s+that)?`,
    String.raw`\b(?:stop|quit)\s+(?:thinking|believing|feeling|worrying|assuming)(?:\s+like|\s+that)?`,
  ].join('|')})\\s+$`,
  'iu',
);

/**
 * Words right before "you" that make what follows a condition: "if you're clueless about caching, start here",
 * "whether you're a noob or a pro". It says where a viewer may stand, which a trait or "noob" can; it is no cover for
 * an insulting name ("if you're an idiot, this video is for you"). "Unless" is no condition here: "unless you're an
 * idiot, you'd use a queue" hands the name to whoever does not.
 */
const CONDITION = /\b(?:if|when|whenever|whether|in\s+case|even\s+if|as\s+if|what\s+if|suppose|supposing)\s+$/iu;
/** Asked of "you", which also says where a viewer may stand when the name is "noob": "Are you a noob? Start here." */
const ASKED_OF_YOU = /\b(?:are|aren['’]?t|were|weren['’]?t)\s+$/iu;

/** The end of a clause right after a match: punctuation, or the end of the text. */
const CLAUSE_END = /^\s*(?:[.!?…,;:)"”’—–]|$)/u;
/** The start of a clause right before a match: the start of the text, punctuation, or a conjunction. */
const CLAUSE_START = /(?:^|[.!?…:;,—–(“"]\s*|\b(?:and|but|or|so|because)\s+)$/iu;
/**
 * What may follow "you fool" or "you clown" said as a name, where the verb would go on to whom it fools: the end of
 * the clause ("You fool!"), "and", "or" or "but" ("you fool and your single server"), or "who" ("you fool who skips
 * backups"). "Can you fool a load balancer?" and "who do you fool with a dashboard" go on.
 */
const NAME_ENDS = /^(?:\s*(?:[.!?…,;:)"”’—–&]|$)|\s+(?:and|or|but|nor|who|whom|whose)\b)/iu;
/**
 * A word right before "you" that makes "you" the subject of a verb, so a "fool" or "clown" after it is that verb even
 * before "and" or "or": an auxiliary or a question word ("can you fool or bypass the rate limiter?", "how do you fool
 * or trick a health check?").
 */
const ASKS_YOU = /\b(?:can|could|do|does|did|will|would|should|may|might|must|how|who|what|why|where|when)\s+$/iu;
/**
 * What follows a name and never the verb: "who", or a verb whose subject it is ("only fools would", "only clowns do
 * that", "what fools are we"), where the verb would be followed by whom it fools ("it only fools beginners").
 */
const NAME_FOLLOWS = /^\s+(?:who|whom|whose|(?:would|will|can|could|should|might|must|may|do|does|did|are|were)(?:n['’]?t)?|won['’]?t|can['’]?t|cannot)(?![\w'’-])/iu;
/** "Be" right before "only", which makes what follows it a name: "it's only fools who", "it is only clowns that". */
const BE_BEFORE = /(?:['’](?:s|re|m)|\b(?:is|are|was|were|be|been|being|am))\s+$/iu;
/**
 * After "what fools": a subject and "be" that end the clause, so it exclaims at the people it names ("what fools we
 * were", "what fools these engineers are!"). The people are several, so "be" is plural: "what fools most people is...
 * the cache" and "what fools them is, of course, the TTL" say what deceives them, whatever comes after the "is".
 */
const EXCLAIMED = /^\s+(?:(?:we|they|i|he|she)(?:['’]\w+)?(?![\w-])|(?:[\p{L}'’-]+\s+){1,3}(?:am|are|was|were|be)\s*(?:[.!?…,;:)"”’—–]|$))/iu;

/**
 * The text right before a match, as far back as an excuse or a clause start can reach: all of it near the start, else
 * its last 160 characters behind a word that starts no clause. Every excuse is a few words long, so this changes no
 * finding, and a long text is not read again from its start for every "you" in it.
 */
const textBefore = (text: string, index: number): string => (index <= 160 ? text.slice(0, index) : `x ${text.slice(index - 160, index)}`);

/** Whether the words right before a "you" excuse what is said of it: a trait, a newcomer's name, or an insulting name. */
function excused(before: string, said: 'trait' | 'newcomer' | 'insult'): boolean {
  if (DENIED.test(before) || OWN_DOUBT.test(before)) return true;
  if (said === 'newcomer' && ASKED_OF_YOU.test(before)) return true;
  return said !== 'insult' && CONDITION.test(before);
}

/** What a name says: "noob" where a viewer stands, the others an insult. */
const nameKind = (name: string): 'newcomer' | 'insult' => (IS_NEWCOMER.test(name) ? 'newcomer' : 'insult');

/** Whether a match of CALLED is a name said to the viewer, in the text around it. */
function isCalled(match: RegExpMatchArray, text: string): boolean {
  const {are, modifiers, name} = match.groups as {are?: string; modifiers: string; name: string};
  const end = match.index! + match[0].length;
  const before = textBefore(text, match.index!);
  if (are === undefined) {
    // Without "are", "really" or "just" before "fool" makes it a verb: "you really fool yourself".
    if (HAS_INTENSIFIER.test(modifiers)) return false;
    // "You fool!" and "you fool and your single server" are a name; "can you fool a load balancer?" and "can you fool
    // or bypass it?" are a verb. With "are" or an adjective before it, it is a name.
    if (modifiers === '' && /^(?:fool|clown)$/iu.test(name)) {
      const after = text.slice(end);
      if (!NAME_ENDS.test(after) || (!CLAUSE_END.test(after) && ASKS_YOU.test(before))) return false;
    }
  }
  return !excused(before, nameKind(name));
}

/** Whether a match of NAME_FOR_ANYONE is a name for someone, and not a verb ("what fools beginners", "it only fools the check"). */
function isNameForAnyone(match: RegExpMatchArray, text: string): boolean {
  const {lead, article, modifiers, name} = match.groups as {lead: string; article?: string; modifiers: string; name: string};
  if (/^one\b/iu.test(lead)) return !IS_NEWCOMER.test(name);
  if (article !== undefined || modifiers !== '' || !VERB_TOO.test(name)) return true;
  const before = textBefore(text, match.index!);
  const after = text.slice(match.index! + match[0].length);
  if (CLAUSE_END.test(after) || NAME_FOLLOWS.test(after)) return true;
  switch (lead.toLowerCase()) {
    case 'what':
      // "What fools!" and "what fools we were" exclaim; "what fools most people is..." is what deceives them.
      return !/s$/iu.test(name) || EXCLAIMED.test(after);
    case 'only':
      // "Only fools rush in" starts its clause, and "it's only fools who" follows "be"; "it only fools beginners" has a
      // subject before it. "The only fool".
      return /s$/iu.test(name) ? CLAUSE_START.test(before) || BE_BEFORE.test(before) : /\bthe\s+$/iu.test(before);
    default:
      return true;
  }
}

// ---------------------------------------------------------------------------
// Devanagari and Telugu script
// ---------------------------------------------------------------------------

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
 * keeps "మడ్డి" (sediment) and "గుద్దు" (punch) out. "పూకు", with its long vowel,
 * counts with anything in front of it ("ఎర్రిపూకు"); the everyday "-పుకు" of
 * "తప్పుకు" has a short one.
 */
const TELUGU = [stem('లంజ'), stem('దెంగ(?!\\u0C4D)'), stem(`${INDIC}*పూకు`), word('మడ్డ'), word('గుద్ద'), stem('నీయమ్మ|నీయబ్బ')];

type Found = {text: string; start: number; end: number};

/**
 * The words of a text that no tone allows, as written, each once. Empty when there are none.
 *
 * `language` is the language the text is written in, when the caller knows it (the validator does: a narration or the
 * YouTube text of a language, or on-screen text, which is English). It decides only the few Latin-letter words that
 * are everyday Hindi and a Telugu swear word too (HINDI_TOO, and HINDI_TOO_UNSAID when it is not given).
 */
export function forbiddenWords(text: string, language?: Language): string[] {
  const plain: Found[] = [];
  const masked: Found[] = [];
  const collect = (pattern: RegExp, source: string, keep: (match: RegExpMatchArray) => boolean = () => true): void => {
    for (const match of source.matchAll(pattern)) if (keep(match)) plain.push({text: match[0], start: match.index, end: match.index + match[0].length});
  };
  collect(ENGLISH, text);
  const everydayHindi = language === 'hi' ? HINDI_TOO : language === undefined ? HINDI_TOO_UNSAID : null;
  collect(ROMANISED, text, (match) => !everydayHindi?.test(match[0]));
  for (const match of text.matchAll(MAYBE_MASKED)) {
    const token = match[1]!;
    if (!isMaskedSwear(token)) continue;
    const start = match.index + match[0].length - token.length;
    const shown = token.replace(/!+$/u, '');
    masked.push({text: shown, start, end: start + shown.length});
  }
  collect(CALLED, text, (match) => isCalled(match, text));
  collect(SAID_OF_YOU, text, (match) => !excused(textBefore(text, match.index!), 'trait'));
  collect(ASKED, text);
  collect(TOLD, text, (match) => ORDER_START.test(textBefore(text, match.index!)));
  collect(NAME_FOR_ANYONE, text, (match) => isNameForAnyone(match, text));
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
