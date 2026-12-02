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
 * keeps "Fukuoka" out. "Dumbass" and "jackass" count written as two words too ("dumb ass", "jack-ass"), but not
 * "dumb assumption".
 */
const ENGLISH =
  /\b(?:\w*f+u+c+k\w*|f+ck\w*|f+u+k+(?:s|d|ed|er|ers|in|ing)?|motherf\w*|shit\w*|(?:bull|horse|bat|dip|ape|chicken|dog|jack)shit\w*|bitch\w*|bastards?|assholes?|arseholes?|cunts?|dickheads?|dumb[- ]?ass(?:es)?|jack[- ]?ass(?:es)?|cocksuck\w*|wankers?|twats?|wtf|stfu)\b/giu;

/**
 * Hindi and Telugu swear words as code-mixed text writes them in Latin letters, as whole words.
 *
 * The Telugu verb "dengu" in every form ("dengu", "denga", "dengina", "dengesta", "dengeyi", "denginchuko",
 * "dengutha"), but not "dengue", the fever, nor the name "Deng". "pooku" or "puku" alone or after "erri", however that
 * is spelled ("erripuku", "yerripooku", "eripuku"), and "pooku", with its long vowel, after anything ("pichipooku",
 * "neepooku"), as "పూకు" counts in Telugu script, except in "shampooku" (to the shampoo); but "-puku", with a short one,
 * at the end of no other word: the Telugu dative "-ku" after a noun in "-pu" is everyday Telugu ("tappuku", to the
 * mistake; "maarpuku", to the change; "vaipuku", towards), and "poku", with one "o", is "don't go". The same with "lo",
 * "ki" or "loki" after it, as "పూకులో" is ("pukulo"). The Latin spellings of the words the scripts below list:
 * "lanjodaka" (లంజొడకా), "neeyamma" or "nee yamma" (నీయమ్మ, not "nee amma", your mother), "harami" (हरामी), "bhadwa"
 * (भड़वा, not the place Bhadwar), "bhosri", and the common spellings of "behenchod" ("bahenchod", "benchod", "behen
 * chod", "ben chod", but not "ban chodo", leave the ban) and "madarchod" ("maderchod", "madharchod", "madar chod"), none
 * of them an everyday word or name ("Ranchod" is not one).
 */
const ROMANISED =
  /\b(?:chutiy\w*|chootiy\w*|maa?dh?[ae]r\s?chod\w*|b(?:e|a)?h?(?:e|a)?nchod\w*|b(?:[ae]?h[ae]?|e)n\s+chod\w*|bhosd\w*|bhosad\w*|bhosr\w*|gaandu|haraa?mi\w*|haraa?mzaa?d\w*|haramkhor\w*|bhadw(?!ar\b)\w*|lanj[aeo]\w*|nee?\s?y(?:amm|abb)a\w*|deng(?:[aei]\w*|u(?!es?\b)\w*)|(?:y?e+r+i+)?p+(?:oo+|u+)k+u(?:lo|ki|loki)?|(?!shampoo)\w*p(?:oo+|uu+)k+u(?:lo|ki|loki)?)\b/giu;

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

/**
 * Profanity spelled out letter by letter, with the same mark between every two letters: "f-u-c-k", "s.h.i.t",
 * "f u c k", "f - u - c - k", "W.T.F.". The letters together must make one of the words above, so "s-h-a-r-d", "A-B-C"
 * and "U.S.A." are left alone.
 */
const SPELLED = /(?<![\p{L}\p{N}])\p{L}(\s?[-.*_]\s?|\s)\p{L}(?:\1\p{L})+(?![\p{L}\p{N}])/gu;
const ENGLISH_WORD = new RegExp(`^(?:${ENGLISH.source})$`, 'iu');

/**
 * Characters that stand in for a letter in a masked word: a symbol or a hyphen for any letter ("f-ck"), a digit for a
 * letter it looks like.
 */
const MASK = '*@#$%!0-9-';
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
const MASKED_WORDS = ['wtf', 'stfu', 'twat', 'twats'];
/** Words a masked spelling may start with, whatever follows: "sh*tshow", "f*cking", "bullsh*tting", "b!tches". */
const MASKED_STEMS = [
  'fuck', 'motherfuck', 'shit', 'bullshit', 'horseshit', 'batshit', 'dipshit', 'apeshit', 'chickenshit', 'dogshit', 'jackshit',
  'bitch', 'bastard', 'asshole', 'arsehole', 'cunt', 'dickhead', 'dumbass', 'jackass', 'cocksuck', 'wanker',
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
const INSULTS = String.raw`idiots?|morons?|clowns?|fools?|losers?|imbeciles?|dumbass(?:es)?|retards?`;
/** A name for someone new to a subject: an insult said to the viewer ("you noob"), but not when it says where a viewer may stand ("if you're a noob, start here"). */
const NEWCOMER = String.raw`noobs?`;
const NAMES = `${INSULTS}|${NEWCOMER}`;
const IS_NEWCOMER = new RegExp(`^(?:${NEWCOMER})$`, 'iu');
/** Names that are verbs too: "what fools beginners", "it only fools the health check", "can you fool a load balancer?". */
const VERB_TOO = /^(?:fools?|clowns?)$/iu;
/** Not a name for a person: "clown car", "a clown move", "a fool's errand", "idiot-proof", "fool proof", "a noob mistake". */
const NOT_A_NAME = String.raw`(?![-'’]|\s+(?:shows?|cars?|fiesta|world|town|moves?|energy|college|school|shoes|errand|mistakes?|errors?|traps?|questions?|proof)\b)`;
/** "You", and "you" said to several viewers at once: "you guys", "you people", "y'all", "you developers", "you both", "you and your (whole) team", "you yourself". */
const YOU = String.raw`(?:you(?:\s+(?:guys|all|people|folks|lot|two|both|kids|yourself|yourselves|developers|engineers|devs|programmers|coders))?|y['’]all|you\s+and\s+your\s+(?:whole\s+|entire\s+)?[\p{L}'’-]+)`;
/**
 * What may come before a name: "a complete and utter idiot", "such a bunch of clowns", "a bit of an idiot", "the
 * biggest idiot on the team", "just another idiot", "nothing but an idiot". The loser of a vote is no name ("you were the
 * loser of this election").
 */
const NAME_MODIFIER = String.raw`such|so+|an?|the(?!\s+losers?\b)|one|(?:yet\s+)?another|nothing\s+(?:but|more\s+than)|no\s+better\s+than|little\s+more\s+than|total|complete|absolute|utter|real|stupid|dumb|little|big|biggest|worst|dumbest|stupidest|greatest|ultimate|certified|bunch\s+of|bit\s+of`;
/**
 * Words that make a name or an insult said of the viewer no softer, or stronger: "you're just an idiot", "you're kind of
 * an idiot", "you are actually stupid", "you're honestly clueless", "you're very stupid", "you're too dumb for this",
 * "you're just plain stupid", "you're way too stupid", "you're still clueless", "you're even more stupid". After "you"
 * without "are" they would be adverbs of a verb ("you really fool yourself", "you just clown around"), so a name needs
 * "are" before or after them ("you really are an idiot").
 */
const INTENSIFIER = String.raw`very|extremely|incredibly|super(?:\s+duper)?|too|plain|downright|way|far|much|even|more|ridiculously|insanely|unbelievably|painfully|embarrassingly|hopelessly|spectacularly|astonishingly|staggeringly|remarkably|just|really|literally|basically|actually|honestly|truly|simply|seriously|genuinely|clearly|obviously|definitely|frankly|totally|completely|absolutely|utterly|still|always|practically|virtually|essentially|pretty|quite|kind\s+of|sort\s+of|kinda|sorta`;
const HAS_INTENSIFIER = new RegExp(String.raw`\b(?:${INTENSIFIER})\b`, 'iu');
/** A few words between commas or dashes: "you, my friend, are an idiot", "you are, frankly, an idiot", "you're — let's be honest — clueless". */
const ASIDE = String.raw`(?:,|\s*[—–])\s+[\p{L}'’]+(?:\s+[\p{L}'’]+){0,3}(?:,|\s*[—–])`;
/** An apostrophe, however it is typed, with a space on either side: "you're", "you’re", "you 're", "you`re". */
const APOSTROPHE = String.raw`\s?['’\u0060‘′]\s?`;
/** An ellipsis that holds the words apart as an aside would: "you... are an idiot", "you're... stupid". */
const PAUSE = String.raw`\s*(?:\.{2,}|…)(?=\s)`;
/**
 * "Are", with "all" or "both" after it for several viewers ("you're all idiots", "you are both clueless"), with words
 * before it that make what follows no softer ("you really are an idiot", "you honestly are stupid"), with a few words
 * between commas ("you, my friend, are an idiot") or a pause ("you... are an idiot"), or spelled "youre" or "you 're".
 */
const ARE = String.raw`(?:(?:${APOSTROPHE})?re|(?:${ASIDE}|${PAUSE})?(?:\s+(?:${INTENSIFIER}))*\s+are)(?:\s+(?:all|both))?(?:${ASIDE}|${PAUSE})?`;
/**
 * Other ways to say what the viewer is, before a name: "you must be an idiot", "you'd be a fool to skip backups", "you'd
 * have to be an idiot to", "you were an idiot to", "you were all idiots", "you've been a clown", "you'll always be an
 * idiot", "you remain an idiot", "you're being a fool", "you're acting like an idiot", "you sound like an idiot". Not
 * "you might be" or "you could be", which say where a viewer may stand, as a condition does.
 */
const BE_NAME = String.raw`(?:(?:['’]d|\s+would|\s+must)(?:\s+have\s+to)?\s+be|\s+must\s+have\s+been|\s+were|(?:['’]ve|\s+have)\s+been|(?:['’]ll|\s+will)\s+(?:always|forever|still)\s+be|\s+(?:remain|remains|remained)|(?:['’]?re|\s+are|\s+were)\s+(?:being|acting\s+like|behaving\s+like)|\s+(?:seem|seems|seemed|sound|sounded|look|looked|act|acted|behave|behaved)\s+like)(?:\s+(?:all|both))?`;
/**
 * The same before an insult: "you must be stupid", "you're being stupid", "you sound clueless", "you look stupid". "You
 * were", "you'll always be" and "you'd be" count only where the insult ends its clause or judges what the viewer did
 * (ALWAYS_BE, WAS): "without logs you'd be clueless" says what would follow.
 */
const BE_TRAIT = String.raw`\s+must\s+be|(?:['’]?re|\s+are|\s+were)\s+being|\s+(?:seem|seems|seemed|sound|sounded|look|looked|act|acted)(?!\s+like)`;
/** What may come before a name, one or several, with "and" or a comma between them. */
const NAME_MODIFIERS = String.raw`(?:(?:${NAME_MODIFIER}|${INTENSIFIER})(?:\s+and|,)?\s+)*`;
/** Traits that are where a viewer stands with a subject as much as an insult: "clueless about caching", "hopeless at Raft". */
const STATES = String.raw`clueless|hopeless`;
/** The others, which only insult. */
const INSULTING_TRAITS = String.raw`stupid|stupider|dumb|dumber|useless|pathetic|brainless|incompetent|idiotic|moronic|retarded`;
/** Words that insult whoever they are said of: "you're clueless", "you are so stupid". */
const TRAITS = `${INSULTING_TRAITS}|${STATES}`;
/** What may come before such a word: "you are so stupid", "you're just stupid", "you're a bit clueless", "you're really that stupid", "you're very, very stupid", "you're as dumb as", "you're like, so stupid". */
const TRAIT_MODIFIERS = String.raw`(?:(?:so+|such|that|this|as|like,|${INTENSIFIER}|a\s+(?:bit|little))(?:\s+and|,)?\s+)*`;
/** Kinds of person an insult may call the viewer: "you're a stupid engineer", "you're an incompetent developer", "you're the clueless one". */
const PERSON_NOUNS = String.raw`engineers?|developers?|devs?|programmers?|coders?|persons?|people|humans?|kids?|guys?|man|men|woman|women|boys?|girls?|interns?|juniors?|seniors?|students?|beginners?|managers?|architects?|admins?|teams?|individuals?|creatures?|ones?|bunch|lot`;
/** The end of a clause right after a word, or "or" or "and" after it: where a question or an order ends with it. */
const STANDS_END = String.raw`(?=\s*(?:[.!?…,;:)"”’—–]|$)|\s+(?:or|and)\b)`;
/** The same, or "to" or "for" after it, which judge what the viewer did: "you were stupid to skip backups". */
const JUDGED_END = String.raw`(?=\s*(?:[.!?…,;:)"”’—–]|$)|\s+(?:or|and|to|for)\b)`;
/**
 * What the viewer will always be, was, has been, or would be to do something, where it ends or judges what the viewer
 * did: "you'll always be clueless", "you were stupid to skip backups", "you've been so stupid", "you'd be stupid to skip
 * backups". Being clueless or hopeless once, or if something were so, is where a viewer stood or would stand: "you were
 * clueless about caching a minute ago", "a minute ago you were clueless", "without logs you'd be clueless".
 */
const ALWAYS_BE = String.raw`(?:['’]ll|\s+will)\s+(?:always|forever|still)\s+be`;
const WAS = String.raw`\s+were|(?:['’]ve|\s+have|['’]d|\s+had)\s+been|(?:['’]d|\s+would)\s+be`;
/** An insult before a kind of person: "a stupid engineer", "such a clueless engineer", "one of those clueless engineers", "the dumbest engineer". */
const TRAIT_PERSON = String.raw`(?:(?:such\s+)?(?:an?|the)|one\s+of\s+(?:those|these|the))\s+${TRAIT_MODIFIERS}(?:${TRAITS})\s+(?:${PERSON_NOUNS})|(?:one\s+of\s+)?the\s+(?:dumbest|stupidest|most\s+(?:${TRAITS}))\s+(?:${PERSON_NOUNS})`;

/**
 * A name said to "you": "you idiot", "you're such a clown", "you guys are idiots", "you're all fools", "you must be an
 * idiot", "you sound like an idiot", "you're the idiot who deleted prod". "You're not an idiot" is not one.
 */
const CALLED = new RegExp(String.raw`\b${YOU}(?<are>${ARE}|${BE_NAME})?\s+(?!not\b)(?<modifiers>${NAME_MODIFIERS})(?<name>${NAMES})\b${NOT_A_NAME}`, 'giu');

/** The most insulting of all, said with no one after it: "you're the dumbest", "you're the most clueless of all". */
const SUPERLATIVE = String.raw`the\s+(?:dumbest|stupidest|most\s+(?:${TRAITS}))\b(?=\s*(?:[.!?…,;:)"”’—–]|$)|\s+(?:or|and|of|here|ever|alive)\b)`;
/**
 * An insult said of "you" as a statement: "you're clueless", "you are so stupid", "you're both useless", "you're just
 * stupid", "you really are stupid", "you're really that stupid", "you're being stupid", "you're a stupid engineer",
 * "you're the dumbest", "you were so stupid to deploy on Friday".
 */
const SAID_OF_YOU = new RegExp(
  String.raw`\b${YOU}(?:(?:${ARE}|${BE_TRAIT})\s+(?!not\b)(?:${TRAIT_PERSON}|${SUPERLATIVE}|${TRAIT_MODIFIERS}(?:${TRAITS}))\b|${ALWAYS_BE}\s+(?!not\b)${TRAIT_MODIFIERS}(?:${TRAITS})\b${JUDGED_END}|(?:${WAS})\s+(?!not\b)${TRAIT_MODIFIERS}(?:${INSULTING_TRAITS})\b${JUDGED_END})`,
  'giu',
);

/**
 * The same asked as a question that ends there: "Are you stupid?", "Are you guys idiots or what?", "Are you really that
 * stupid?". One that goes on to a subject asks where the viewer stands ("Are you clueless about caching? Start here"),
 * and "Are you a noob?" asks how new the viewer is.
 */
const ASKED = new RegExp(
  String.raw`\b(?:are|aren['’]?t|were|weren['’]?t)\s+${YOU}(?:\s+(?:all|both))?(?:${ASIDE})?\s+(?!not\b)(?:(?:${NAME_MODIFIER}|${INTENSIFIER}|that|this)(?:\s+and|,)?\s+)*(?:${TRAITS}|${INSULTS})\b${NOT_A_NAME}(?=\s*(?:[?!.…]|$)|\s+or\b)`,
  'giu',
);

/**
 * How much of an insult the viewer is, asked or exclaimed where it ends: "how stupid are you?", "how dumb can you be?",
 * "I can't believe how stupid you are." "How clueless are you about caching?" goes on to where the viewer stands. How
 * much the viewer was counts only for an insult that is no state, where it ends or judges what the viewer did ("how
 * stupid you were to skip backups!"): "remember how clueless you were?" is where the viewer stood.
 */
const HOW = new RegExp(
  String.raw`\bhow\s+${TRAIT_MODIFIERS}(?:${TRAITS})\s+(?:(?:are|can|could|must)\s+${YOU}(?:\s+(?:possibly\s+|even\s+|really\s+)?(?:be|get))?|${YOU}(?:['’]?re|\s+are|\s+(?:can|could|must)\s+be))${STANDS_END}|\bhow\s+${TRAIT_MODIFIERS}(?:${INSULTING_TRAITS})\s+(?:were\s+${YOU}|${YOU}(?:\s+were|['’]ve\s+been|\s+have\s+been))${JUDGED_END}`,
  'giu',
);
/** What says it does not matter how much: "no matter how clueless you are", "don't worry about how clueless you are". */
const HOW_EXCUSED = /\b(?:no\s+matter|(?:does|did)\s*n['’]?t\s+matter|regardless\s+of|whatever|do\s*n['’]?t\s+worry\s+about|never\s+mind|forget\s+about)\s+$/iu;

/**
 * The same asked without "are", where "you" starts the clause: "You stupid?", "You guys dumb or what?", "Could you be
 * any more clueless?". After a verb, "you" is its object: "does Kafka leave you clueless?".
 */
const ASKED_BARE = new RegExp(
  String.raw`(?<=(?:^|[.!?…,;:—–(“"])\s*|\b(?:and|so|but|or|then|now|well|okay|ok|seriously|honestly|really)\s+)${YOU}\s+${TRAIT_MODIFIERS}(?:${TRAITS})\b(?=\s*\?|\s+or\s+what\b)|\b(?:could|can)\s+${YOU}\s+(?:possibly\s+|even\s+)?be\s+any\s+(?:more\s+(?:${TRAITS})|dumber|stupider)\b`,
  'giu',
);

/** An insult said of something and then of the viewer: "your code is stupid, and so are you", "your design is dumb, just like you". */
const SO_ARE_YOU = new RegExp(String.raw`\b(?:${TRAITS})\b[^.!?…]{0,40}?(?:,|\s)\s*(?:and\s+so\s+are\s+you|(?:just\s+)?like\s+you(?=\s*(?:[.!?…]|$)))\b`, 'giu');

/**
 * How something makes the viewer look or sound, which says how the viewer comes across, not what the viewer is: "bad
 * dashboards make you look clueless", "a missing runbook makes you look hopeless at 3 AM".
 */
const MADE_TO_LOOK = /\bma(?:ke|kes|de|king)\s+$/iu;
const LOOKS_STATE = new RegExp(String.raw`^${YOU}\s+(?:look|sound|seem)\s+${TRAIT_MODIFIERS}(?:${STATES})\b`, 'iu');

/** An insult offered as the answer: "What are you, stupid?", "What are you, a clown?". */
const WHAT_ARE_YOU = new RegExp(String.raw`\bwhat\s+are\s+${YOU},?\s+(?!not\b)(?:${NAME_MODIFIERS}(?:${INSULTS})\b${NOT_A_NAME}|${TRAIT_MODIFIERS}(?:${TRAITS})\b)`, 'giu');

/** Said of each of the viewers: "every one of you is an idiot", "every single one of you is an idiot", "all of you are clueless". */
const EACH_OF_YOU = new RegExp(
  String.raw`\b(?:every(?:\s+single)?|each|all|any|some|most|half|many)\s+(?:one\s+)?of\s+(?:you|y['’]all)(?:\s+(?:guys|people|folks))?\s+(?:is|are|was|were)\s+(?!not\b)(?:${NAME_MODIFIERS}(?<name>${NAMES})\b${NOT_A_NAME}|${TRAIT_MODIFIERS}(?:${TRAITS})\b)`,
  'giu',
);

/** "You're one of those noobs" said as a statement, which "one of those noobs" said of anyone is not ("if you're one of those noobs, start here"). */
const ONE_OF_THOSE = new RegExp(String.raw`\b${YOU}${ARE}\s+one\s+of\s+(?:those|these|the|them)\s+(?:${NEWCOMER})\b${NOT_A_NAME}`, 'giu');

/**
 * A name for people like the viewer: "idiots like you skip backups", "fools like you never learn", "idiots like
 * yourself". It reads the name alone, not the words before it, so that a long run of such words is not read again from
 * each of them.
 */
const LIKE_YOU = new RegExp(String.raw`\b(?:${INSULTS})\s+like\s+(?:you(?:rself|rselves)?|y['’]all)\b(?!['’])`, 'giu');

/** "Your" or "ur" written for "you're" before a name or an insult: "your an idiot", "ur an idiot", "your so stupid." */
const YOUR_A = new RegExp(
  String.raw`\b(?:your|ur)\s+an?\s+(?:${NAME_MODIFIERS})(?<name>${NAMES})\b${NOT_A_NAME}|\byour\s+(?:so+|such|really|very|too|just|totally)\s+(?:${TRAITS})\b(?=\s*(?:[.!?…]|$))`,
  'giu',
);

/** Words that turn to the viewers before a name: "hey", "listen", "wake up", "hello", "hi", "alright", "welcome back", "dear", "nice try", "shut up", "get lost", "bye". */
const ADDRESS = String.raw`hey|oh|listen|look|okay|ok|well|wake\s+up|come\s+on|hello|hi|alright|all\s+right|welcome(?:\s+back)?|dear|(?:good\s+)?morning|nice\s+try|good\s+luck|shut\s+up|get\s+lost|(?:good)?bye`;
/**
 * An insulting name said to the viewers on its own, between clause breaks: "Wake up, idiots.", "Hey idiot, check your
 * backups", "Listen, fool.", "Hello idiots, today we learn caching." ("Welcome, noobs" is friendly.) "Loser" alone is
 * the side that lost a race or a vote ("Winner: node A. Loser: node B.", a "Loser" label), so it is a name only after
 * words that turn to someone ("Hey loser", "Nice try, loser").
 */
const VOCATIVE = new RegExp(
  String.raw`(?<=(?:^|[,.!?…;:—–(“"])\s{0,3})(?:(?:${ADDRESS})[,!]?\s+(?:(?:${NAME_MODIFIER})\s+)*(?:${INSULTS})|(?:(?:${NAME_MODIFIER})\s+)*(?!losers?\b)(?:${INSULTS}))(?=\s*(?:[,.!?…;:—–)”"]|$))`,
  'giu',
);

/** "Don't" or "do not", and "don't you (dare)". */
const DONT = String.raw`(?:do\s*n['’]?t|do\s+not)(?:\s+you(?:\s+dare)?)?`;
/** What may stand between "don't" or "never" and "be": "don't ever be", "never, ever be", "don't, and I mean don't, be". */
const EVER = String.raw`(?:(?:,?\s+ever)+,?|,\s+and\s+i\s+mean\s+(?:it|don['’]?t|do\s+not|never),)`;
/**
 * Being so, or acting so: "be an idiot", "be like an idiot", "act like an idiot", "act stupid", "sound like an idiot",
 * "play the fool". ("Don't play dumb", pretend not to know, is no insult.)
 */
const BE_SO = String.raw`(?:be(?:\s+like)?|act(?:\s+like)?|look\s+like|sound\s+like|play(?=\s+(?:the|a|an)\b))`;
/**
 * A name or an insult the viewer is told to be, to keep being or to stop being, which says the viewer is one: "don't be
 * an idiot", "stop being stupid", "never be such a fool", "never, ever be an idiot", "try not to be an idiot", "don't
 * act like an idiot", "keep being an idiot", "stay stupid", "go ahead, be an idiot". Being clueless or hopeless about a
 * subject, or a noob at one, is where a viewer stands, so an order or a promise about it is no insult ("never be
 * clueless about caching again", "don't ever be clueless about your p99", "never be a noob at system design again"),
 * and neither is being told to be a noob ("be a noob, ask questions"). A bare "be", "stay" or "remain" may say how a
 * design is, so an insulting word after it counts where the order ends ("stay stupid", not "be stupid simple" or "be
 * dumb about payloads, smart about routing"). Only an order or advice (SUBJECT_BEFORE, ORDER_START, ORDER_GOES_ON,
 * ORDER_LED: "you need to stop being stupid", "let's stop being idiots"): "don't be afraid to ask", "stop being clever
 * with timeouts", "you'll never be clueless about caching again" and "alerts should be actionable and never be useless
 * noise" are none. Stopping being an insulting name is no state of a thing, so it is an order wherever it stands ("can
 * you stop being an idiot?", "maybe stop being an idiot", "we need to stop being idiots"); a "loser" may be the side
 * that lost a vote.
 */
const TOLD = new RegExp(
  String.raw`\b(?:(?<dont>${DONT}${EVER}?\s+${BE_SO})|(?<order>never${EVER}?\s+${BE_SO}|(?:stop|quit)\s+(?:being|acting(?:\s+like)?)|try\s+not\s+(?:to\s+${BE_SO}|being|acting(?:\s+like)?))|(?<positive>be|stay|remain|(?:keep|continue)\s+(?:being|acting(?:\s+like)?)))\s+(?!not\b)(?:(?:(?:${NAME_MODIFIER}|${INTENSIFIER}|that|this|the(?=\s+losers?\b))(?:\s+and|,)?\s+)*(?:(?<insult>${INSULTS})\b${NOT_A_NAME}|(?<newcomer>${NEWCOMER})\b${NOT_A_NAME}${STANDS_END})|${TRAIT_MODIFIERS}(?:(?<trait>${INSULTING_TRAITS})\b|(?:${STATES})\b${STANDS_END}))`,
  'giu',
);
/** Where a bare "be", "stay" or "remain" before an insulting word ends its order: "stay stupid", "stay stupid forever", but not "be stupid simple". */
const ENDS_HERE = new RegExp(`^(?:\\s+(?:forever|always))?${STANDS_END}`, 'iu');
/** "Stop being" or "quit being", which makes an insulting name an order wherever it stands, and "loser", which it does not. */
const STOP_BEING = /^(?:stop|quit)\b/iu;
const LOSER = /^losers?$/iu;
/**
 * Where "never be", "stop being", "try not to be", "keep being" or a bare "be" starts an order: the start of a sentence,
 * with words that lead into one after it ("so", "please", "okay", "and", "remember", "go ahead,"), or a word or two and
 * a comma ("Folks, never be", "After this, never be"). Not after "and", "or", "but" or a comma inside a sentence, where
 * it goes on with what came before it ("alerts should be actionable and never be useless noise", "caches warm up and
 * stop being useless"), nor after its subject ("you'll never be clueless about caching again").
 */
const ORDER_START = /(?:^|[.!?…:;—–(“"])\s*(?:[\p{L}'’]+(?:\s+[\p{L}'’]+)?,\s+)?(?:(?:so|and|but|or|then|now|please|just|simply|seriously|honestly|okay|ok|also|remember|look|listen|hey|again|go\s+ahead|sure|fine|well|oh)[,!]?\s+)*(?:[\p{L}'’]+(?:\s+[\p{L}'’]+)?,\s+)?$/iu;
/**
 * Verbs a sentence that gives an order starts with: "use", "add", "read", "subscribe". Unknown words are taken for a
 * subject, so that a line about a thing passes ("caches warm up and stop being useless").
 */
const ORDERING = String.raw`use|add|read|set|put|try|make|keep|start|run|test|check|watch|follow|subscribe|save|bookmark|learn|ship|deploy|write|go|get|take|give|turn|pick|choose|avoid|remember|fix|build|plan|measure|monitor|retry|cache|shard|index|scale|split|move|switch|skip|ask|share|hit|tap|click|join|grab|think|look|listen|see|let|drop|restart|configure|tune|batch|queue|log|trace|profile|benchmark|design|copy|install|update|upgrade|back|lock|wait|stop|quit|repeat|double|draw|note`;
/**
 * A sentence that starts with an order and goes on with "and", "or", "but", "then" or a comma, where "never be" or
 * "stop being" is an order too: "use a queue, and never be stupid about retries", "add backoff and stop being dumb about
 * retries".
 */
const ORDER_GOES_ON = new RegExp(
  String.raw`(?:^|[.!?…:;—–(“"])\s*(?:(?:so|then|now|please|just|simply|okay|ok|also|and)[,!]?\s+)*(?:${ORDERING})\b[^.!?…:;]*(?:,\s*(?:(?:and|or|but|then)\s+)?|\s+(?:and|or|but|then)\s+)$`,
  'iu',
);
/**
 * Words that make "stop being", "never be" or "be" advice to the viewer, wherever they stand: "you need to stop being",
 * "you should stop being", "you have to", "you must", "you gotta", "you'd better", "it's time to", "let's", "I need you
 * to", "my advice is to".
 */
const ORDER_LED = /\b(?:you(?:\s+(?:really|just|seriously|honestly|simply|all|guys|people))?\s+(?:need|have|ought|got|gotta)\s+to|you(?:['’]ve|\s+have)\s+got\s+to|you(?:\s+(?:really|just|seriously|honestly|all|guys|people))?\s+(?:should|must|gotta|better)|you(?:['’]d|\s+had)\s+better|time\s+(?:for\s+(?:you|y['’]all|all\s+of\s+you)\s+)?to|let['’]s|let\s+us|i\s+(?:need|want)\s+(?:you|y['’]all|all\s+of\s+you)\s+to|my\s+(?:advice|suggestion|tip)(?:\s+(?:is|would\s+be))?(?:\s*:)?(?:\s+to)?)\s+$/iu;
/**
 * A subject right before "don't be", which makes it no order ("they don't be idiots about it"); anywhere else it is one
 * ("kids don't be idiots", "okay don't be an idiot", "use a queue and don't be an idiot", "make sure you don't be an
 * idiot").
 */
const SUBJECT_BEFORE = /\b(?:i|we|they|he|she|it|people|who|that|which)\s+$/iu;
/**
 * "You" right before "don't": an order in disguise only with "be" ("make sure you don't be an idiot"). "You don't look
 * like a fool", "you don't sound like an idiot" and "you don't act like a fool" say how the viewer comes across ("with
 * backups, you don't look like a fool when the disk dies").
 */
const YOU_BEFORE = /\byou\s+$/iu;
const DONT_BE = /\bbe(?:\s+like)?$/iu;

/**
 * A name for whoever would do something, which takes in the viewer who would: "only an idiot would", "what an idiot",
 * "some idiot hardcoded it", "one of those idiots who skip backups", "nobody but an idiot would", "a special kind of
 * idiot". ("One of those noobs" is where someone stands.)
 */
const NAME_FOR_ANYONE = new RegExp(
  String.raw`\b(?<lead>only|what|some|such|one\s+of\s+(?:those|these|the|them)|nobody\s+but|no\s+one\s+but|none\s+but|(?:kind|sort|type)\s+of)\s+(?<article>an?\s+)?(?<modifiers>(?:(?:total|complete|absolute|utter|real|stupid|dumb|little|big|biggest|worst|dumbest|stupidest|greatest|bunch\s+of)(?:\s+and)?\s+)*)(?<name>${NAMES})\b${NOT_A_NAME}`,
  'giu',
);
/** A name for whoever does something, said after it: "whoever skips backups is an idiot", "anyone who ships this is a clown". */
const WHOEVER = new RegExp(
  String.raw`\b(?:is|are|was|were|must\s+be)(?<=\b(?:whoever|anyone\s+who|anybody\s+who|everyone\s+who|everybody\s+who|people\s+who|those\s+who|someone\s+who|somebody\s+who)\b[^.!?…;:]{1,80}\s(?:is|are|was|were|must\s+be))\s+(?!not\b)${NAME_MODIFIERS}(?:${INSULTS})\b${NOT_A_NAME}`,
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
 * Whoever may say what a thing does not mean or prove, and leave the insult standing: "I can't prove you're an idiot,
 * but the logs can", "I don't really mean you're clueless, you're worse".
 */
const PERSON = String.raw`i|we|they|he|she|people|someone|somebody|anyone|anybody|everyone|everybody|who`;
/**
 * Words that leave what a thing does not mean denied: "that doesn't really mean", "it doesn't necessarily make", "it
 * can't possibly mean", "it doesn't even mean". (A person's "I don't even think" denies nothing: PERSON.)
 */
const THING_ADVERB = String.raw`really|even|necessarily|automatically|possibly|ever|always|actually|by\s+itself|on\s+its\s+own`;

/**
 * Words right before "you" that deny what follows, so it is a reassurance: "it doesn't mean you're dumb", "that can't
 * mean you're dumb", "that doesn't really make you a fool", "I'm not saying you're dumb", "nobody's saying you're
 * stupid", "no one is calling you an idiot for asking", "it's not because you're dumb", "that's not to say you're
 * clueless", "don't let anyone tell you you're a fool", the Hindi "ye nahi ki you're dumb", and the viewer told not to
 * feel so: "don't feel like you're stupid for asking", "you shouldn't feel like you're dumb", "don't ever think you're
 * dumb". A denial weakened ("I don't even think you're clueless, you're worse", "I don't really think you're clueless")
 * denies nothing, and neither does someone's denial of what a thing means ("I can't prove you're an idiot").
 */
const DENIED = new RegExp(
  String.raw`(?<![\p{L}\p{M}\p{N}_])(?:${[
    String.raw`${NEGATION}(?:\s+(?:ever|for\s+(?:a|one)\s+(?:second|moment|minute)))?\s+(?:mean|means|meant|make|makes|made|say|says|said|saying|prove|proves|proved|proving|imply|implies|implying|suggest|suggests|suggesting|think|thinking|thought|believe|believing|believed|feel|feeling|felt|call|calling|called|claim|claiming|claimed)(?:\s+like|\s+that)?`,
    String.raw`(?<!\b(?:${PERSON})(?:\s+(?:just|really|simply|honestly|still|even|certainly|definitely|actually|literally|totally|truly|seriously))*\s+)(?:${NEGATION}|${CANNOT})(?:\s+(?:${THING_ADVERB}))?\s+(?:mean|means|meant|make|makes|made|prove|proves|proved|imply|implies|implied|suggest|suggests|suggested)(?:\s+that)?`,
    String.raw`(?:not|is\s*n['’]?t|was\s*n['’]?t)\s+(?:that|because|since)`,
    String.raw`not\s+to\s+(?:say|suggest|imply)(?:\s+that)?`,
    String.raw`(?:nobody|no\s+one|no-one)(?:['’]s|\s+is|\s+was|\s+(?:will|would|should|can|could|is\s+going\s+to|needs\s+to|has\s+to|should\s+have\s+to)(?:\s+ever)?)?(?:\s+(?:here|really|actually|ever|seriously))?\s+(?:thinks?|thought|thinking|says?|said|saying|believes?|believing|calls?|called|calling|claims?|claiming|feels?|felt)(?:\s+like|\s+that)?`,
    String.raw`(?:do\s*n['’]?t|do\s+not|never)\s+let\s+(?:anyone|anybody|someone|somebody|them|people|others)\s+(?:tell|call|convince)\s+you(?:\s+that)?`,
    String.raw`(?:nahi|nahin|नहीं)(?:\s+(?:hai|है))?\s+(?:ki|कि)`,
    String.raw`(?:mat|मत)\s+(?:socho|sochiye|samjho|samjhiye|सोचो|सोचिए|समझो|समझिए)\s+(?:ki|कि)`,
  ].join('|')})\s+$`,
  'iu',
);

/** An auxiliary, alone or denied, that a question goes on with: "who wouldn't", "how could", "who's not". */
const AUX = String.raw`(?:does|did|do|would|will|could|can|should|must|might|may|is|are|was|were|has|have|had)(?:\s*n['’]?t)?|wo\s*n['’]?t|ca\s*n['’]?t|cannot|not|never`;
/**
 * What may stand between "who" and its verb in such a question: "who else", "who here", "who on earth", "who in their
 * right mind", "who among us", "who on this team", "who, honestly,".
 */
const WHO_FILLER = String.raw`\s+(?:else|here|there|exactly|honestly|seriously|really|even|ever|on\s+earth|in\s+(?:their|his|her|your|my|our|the)\s+right\s+minds?|among\s+(?:us|you|them)|(?:on|in|at|from)\s+(?:this|the|your|my|our|their)\s+[\p{L}'’-]+)|,\s+[^,.!?…]{1,40},`;
/** Whoever such a question asks about: "anyone", "people", "a single engineer", "one person", "any developer". */
const ANYONE = String.raw`anyone|anybody|someone|somebody|everyone|everybody|people|(?:a\s+single|one|any)\s+[\p{L}'’-]+`;
/**
 * A question that asks who would not say so, which says everyone would: "who wouldn't call you a clown?", "who in their
 * right mind wouldn't call you a clown?", "who, honestly, wouldn't call you a clown?", "how could anyone not call you a
 * fool?", "does anyone not think you're stupid?", "has anyone not called you a clown?", "would a single engineer not
 * call you a fool?", "is there one person who doesn't think you're clueless?". A denial in it denies nothing. "How you
 * feel doesn't mean you're dumb" asks nothing, and "how could you not feel like you're clueless at first?" asks about
 * the viewer's own feeling.
 */
const WHO_WOULD_NOT = String.raw`(?:(?:and|so|but|then|honestly|seriously|really|i\s+mean|come\s+on|okay|ok|look)[,—–]?\s+)?(?:who(?:['’](?:s|d|ll))?(?:${WHO_FILLER})*\s+(?:${AUX})|(?:how|why)(?:\s+on\s+earth)?\s+(?:${AUX})\s+(?:${ANYONE}|i|we|they)|(?:what|which)\s+[\p{L}'’-]+(?:\s+[\p{L}'’-]+)?\s+(?:${AUX})|(?:does|did|do|would|will|could|can|should|is|was|has|have|had)(?:\s*n['’]?t)?\s+(?:${ANYONE})|(?:is|was)\s+there\s+(?:${ANYONE}))\b[^.!?…]*$`;
const ASKS_WHO_WOULD_NOT = new RegExp(String.raw`(?:^|[.!?…:;—–(“"]\s*)${WHO_WOULD_NOT}`, 'iu');
/** The same after a comma, in a sentence that ends as a question: "after that outage, who wouldn't call you a clown?". */
const ASKS_WHO_WOULD_NOT_LATER = new RegExp(String.raw`,\s*${WHO_WOULD_NOT}`, 'iu');
/**
 * A challenge to find someone, or a statement that there is nobody, followed by "who" and its own denial, which says
 * everyone would: "name one person who wouldn't call you a clown", "show me someone who doesn't think you're an idiot",
 * "show me a person who doesn't think you're an idiot", "there's nobody who wouldn't call you an idiot", "there isn't a
 * person alive who wouldn't call you a clown". ("A good mentor is someone who doesn't think you're dumb for asking",
 * "find a mentor who doesn't think you're dumb" and "find me a mentor who doesn't think you're dumb" are reassurances:
 * after "a", only a person, a soul or a human is anyone at all.)
 */
const NOBODY_WHO_NOT = new RegExp(
  String.raw`(?:^|[.!?…:;—–(“"]\s*)(?:(?:and|so|but|then|honestly|seriously|okay|ok|look|come\s+on|go\s+on)[,—–]?\s+)?(?:(?:(?:show|find|give|get|tell)\s+me|name)\s+(?:just\s+)?(?:one|a\s+single|any|anyone|anybody|someone|somebody|an?\s+(?:person|soul|human))\b|there(?:['’]s|\s+is|\s+was|\s+will\s+be)\s+(?:nobody|no|not)\b|there\s+(?:is|was)\s*n['’]?t\b)[^.!?…]*?\bwho(?:['’](?:d|ll))?\s+(?:${NEGATION})\s+(?:ever\s+)?[\p{L}'’]+(?:\s+like|\s+that)?\s+$`,
  'iu',
);
const asksWhoWouldNot = (before: string, after: string): boolean =>
  ASKS_WHO_WOULD_NOT.test(before) || NOBODY_WHO_NOT.test(before) || (ASKS_WHO_WOULD_NOT_LATER.test(before) && /^[^.!…]*\?/u.test(after));

/**
 * What takes a denial back right after the insult, so it denies nothing: "I don't think you're clueless, you're worse",
 * "I'm not saying you're dumb, but you are.", "I'm not saying you're an idiot... but you are.", "I wouldn't call you an
 * idiot, but your architecture would.", "I won't call you an idiot; the postmortem will.", "I'm not saying you're an
 * idiot, I'm proving it", or in the next sentence: "I don't think you're clueless. You're worse.", "I won't say you're
 * stupid. Your load balancer will.", "Nobody's saying you're stupid. Your architecture is saying it.", "Nobody's
 * calling you an idiot. Yet.", and by someone else or the viewer: "I won't call you an idiot. Everyone else will.",
 * "most people wouldn't call you a clown. I would.", "I'm not saying you're an idiot, but everyone else is.", "I'm not
 * saying you're dumb. You just are." ("Nobody thinks you're dumb for asking. Everyone does.", "It's not that you're
 * dumb; the docs are." and "it doesn't mean you're dumb. You're new." take nothing back.)
 */
const TAKEN_BACK = new RegExp(
  `^[^.!?…]*?(?:${[
    String.raw`[,;:—–]\s*but\s+(?:you(?:['’]re|\s+are)|(?:[\p{L}'’]+\s+){1,4}(?:would|will|does|did|can|could|might|may|do))(?:\s+(?:too|though))?\s*(?:[.!?…]|$)`,
    String.raw`[.!?…]+\s*but\s+you(?:['’]re|\s+are)(?:\s+(?:too|though))?\s*(?:[.!?…]|$)`,
    String.raw`[.!?…,;:—–]+\s*(?:but,?\s+)?you(?:\s+(?:just|simply|really|totally|absolutely|definitely|clearly|obviously))?(?:['’]re|\s+are)(?:,?\s+(?:too|though|tho|honestly|frankly))?\s*(?:[.!?…]|$)`,
    String.raw`[.!?…;:—–]\s*(?:everyone|everybody|someone|somebody|others|people|they|i|we)(?:\s+else)?\s+(?:will|would)(?:\s+(?:too|though))?\s*(?:[.!?…]|$)`,
    String.raw`[.!?…,;:—–]+\s*but\s+(?:everyone|everybody|someone|somebody|others|people|they)(?:\s+else)?\s+(?:is|are|does|do|will|would)(?:\s+(?:saying|thinking|calling\s+you)\s+(?:it|so|that|one))?\s*(?:[.!?…]|$)`,
    String.raw`[.!?…,;:—–]\s*you(?:['’]re|\s+are)\s+(?:(?:even|much|way|far)\s+)?worse\b`,
    String.raw`[.!?…;:—–]\s*(?:your|the|my|this|that)\s+(?:[\p{L}'’]+\s+){0,3}(?:would|will|does|did|can|could|do)(?:\s+(?:too|though))?\s*(?:[.!?…]|$)`,
    String.raw`[.!?…,;:—–]\s*(?:your|the|my|this|that|these|those)\s+(?:[\p{L}'’-]+\s+){0,3}(?:is|are|was|were)\s+(?:saying|calling\s+you)\s+(?:it|so|that|one)\s*(?:[.!?…]|$)`,
    String.raw`[.!?…,;:—–]\s*(?:(?:i['’]m|i\s+am)\s+proving\s+it|just\s+saying|yet)\s*(?:[.!?…]|$)`,
    String.raw`[.!?…]\s*(?:(?:it|this|that)\s+proves\s+it|(?:everybody|everyone)\s+knows\s+it)\s*(?:[.!?…]|$)`,
  ].join('|')})`,
  'iu',
);
/**
 * Whoever else is doing it, after "calling you" a name denied: "I'm not calling you an idiot, the logs are." After
 * "you're dumb" the same words say what is dumb instead ("It's not that you're dumb; the docs are.").
 */
const CALLING = /\bcalling\s+$/iu;
const CALLING_TOO = /^[^.!?…]*?[.!?…,;:—–]\s*(?:your|the|my|this|that|these|those)\s+(?:[\p{L}'’-]+\s+){0,3}(?:are|is)\s*(?:[.!?…]|$)/iu;
/**
 * "I know it" after the speaker's own opinion denied, in the same sentence or the next: "I don't think you're an idiot,
 * I know it", "I don't think you're an idiot. I know you are." ("I know you're not" takes nothing back.)
 */
const KNOWN = /^[^.!?…]*?[.,;:—–]\s*(?:i|we)\s+(?:know|['’]m\s+sure|am\s+sure|['’]re\s+sure|are\s+sure)(?:\s+(?:it|so|of\s+it|(?:that\s+)?you(?:['’]re|\s+are)(?!\s+not)))?\s*(?:[.!?…]|$)/iu;
const OPINION_DENIED = /\b(?:i|we)(?:\s+(?:just|really|even|honestly))?\s+(?:do\s*n['’]?t|do\s+not)\s+(?:think|believe|feel)(?:\s+like|\s+that)?\s+$/iu;
const takenBack = (before: string, after: string): boolean =>
  TAKEN_BACK.test(after) || (OPINION_DENIED.test(before) && KNOWN.test(after)) || (CALLING.test(before) && CALLING_TOO.test(after));
/**
 * A reply right after the viewer's own doubt that agrees with it, which makes it no reassurance: "think you're
 * clueless? You are.", "think you're dumb? You're right.", "you might think you're an idiot. You'd be right.", "worried
 * you're clueless? You should be.", "it's okay to feel like you're stupid, because you are", "no need to think you're
 * an idiot. Everyone knows it.", "you won't need to think you're an idiot, you'll know it". ("You're not.", "You're not
 * alone.", "You're right to ask.", "because you are new" and "Everyone does." agree with nothing.)
 */
const CONFIRMED = new RegExp(
  String.raw`^[^.!?…]*?[.!?…,;:—–]+\s*(?:(?:and|but|well|yes|yeah|yep|oh|sorry|honestly)[,!]?\s+)*(?:(?:that['’]s|it['’]s|that\s+is|it\s+is)\s+)?(?:(?:because|since|cause|cuz|as)\s+)?(?:you(?:['’]re|(?:\s+(?:${INTENSIFIER}))*\s+are)(?:\s+(?:${INTENSIFIER}))*(?:\s+(?:right|correct|one|worse))?|you(?:['’]d|\s+would)\s+be(?:\s+(?:${INTENSIFIER}))*\s+(?:right|correct)|you\s+(?:should|would|must)\s+be|(?:you|we|i|they|everyone|everybody)(?:['’]ll|\s+will|\s+all|\s+already)*\s+knows?\s+(?:it|so|(?:that\s+)?you(?:['’]re|\s+are))|(?:everyone|everybody)\s+(?:else\s+does|can\s+see\s+it|agrees|thinks\s+so))\s*(?:[.!?…]|$)`,
  'iu',
);
/** Telugu that denies what came before it: "... ani kaadu" (it is not that ...), "... ani anukoku" (don't think that ...). */
const DENIED_AFTER = /^\s*(?:ani|అని)\s+(?:kaadu|kaadhu|kadu|కాదు|anukoku|anukovaddu|అనుకోకు|అనుకోవద్దు)/iu;

/** Words that leave a frame of a feeling anyone may have as strong: "there's absolutely no shame in", "you really don't need to". */
const FRAME_ADVERB = String.raw`really|honestly|absolutely|truly|just|simply|seriously|actually|certainly|definitely|totally|genuinely|probably|still|completely|literally|surely`;
/**
 * Words right before "you" that make what follows the viewer's own doubt, so it is a reassurance: "you might think
 * you're clueless", "you'll feel like you're clueless at first", "if you think you're dumb", "do you ever feel like
 * you're hopeless", "you're worried you're useless", the same asked with "do you" left out, at the start of a
 * sentence: "Think you're dumb?", "Worried you're clueless?", "Ever thought you're hopeless at this?", a feeling
 * anyone may have, said of no one in particular or of the viewer: "it's okay to feel like you're clueless", "no need to
 * feel you're dumb", "there's absolutely no shame in feeling like you're hopeless", "you really don't need to feel like
 * you're dumb", "you'll never have to feel like you're clueless again", "there was no need to feel you're dumb", "we see
 * nothing wrong with feeling like you're clueless at first" (a feeling, not a thought), and "no reason to think you're
 * dumb", whoever has none. Not anyone else's: "I think you're stupid", "we feel you're clueless", "I'm afraid you're
 * hopeless", "it's easy to think you're an idiot", "I don't need to think you're an idiot, I know it" and "I see nothing
 * wrong with thinking you're an idiot" are insults.
 */
const OWN_DOUBT = new RegExp(
  `(?:${[
    String.raw`\b(?:you|y['’]all)(?:['’](?:d|ll)|\s+(?:might|may|could|would|should|will|probably|sometimes|often|still|really|also|just|ever|secretly|already|maybe))*\s+(?:think|thought|believe|believed|feel|felt|fear|feared|worry|worried|suspect|suspected|wonder|wondered|assume|assumed)(?:\s+like|\s+that)?`,
    String.raw`(?:\b(?:it|that)(?:['’]s|\s+is)(?:\s+(?:totally|perfectly|completely|quite|so|very|pretty))?\s+(?:ok|okay|fine|normal|alright|all\s+right)\s+to|\bno\s+reason\s+to|(?:^|[.!?…:;,—–(“"]\s*|\b(?:and|but|so|because|now|then|there['’]s|there\s+(?:is|was|will\s+be)|it['’]s|it\s+(?:is|was)|you(?:['’](?:ve|ll|d))?|you\s+(?:have|will|would)|y['’]all)\s+)(?:(?:${FRAME_ADVERB}),?\s+)*(?:(?:do\s*n['’]?t|do\s+not|never|wo\s*n['’]?t|will\s+not|would\s*n['’]?t|would\s+not|should\s*n['’]?t|should\s+not)\s+(?:ever\s+)?(?:need|have)\s+to|(?:no|zero)\s+need(?:\s+(?:at\s+all|whatsoever))?\s+to|(?:no|zero)\s+shame(?:\s+(?:at\s+all|whatsoever))?\s+in|nothing(?:\s+at\s+all)?\s+wrong\s+with))\s+(?:feel|feeling|think|thinking|believe|believing|worry|worrying)(?:\s+like|\s+that)?`,
    String.raw`\b(?:i|we)\s+(?:see|find)\s+(?:(?:${FRAME_ADVERB})\s+)?(?:nothing\s+wrong\s+with|no\s+shame\s+in)\s+feeling(?:\s+like|\s+that)?`,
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
 * An auxiliary right before "you" in a question that asks whom, which makes a "fool" or "clown" after it a verb
 * wherever its clause ends: "who can you fool?", "how many users can you fool?". ("Can you fool?" has no object, and
 * reads as "can you, fool?".)
 */
const AUX_YOU = /\b(?:who|whom|what|which|how\s+many|how\s+much)\b[^.!?…,;:]*\b(?:can|could|do|does|did|will|would|should|may|might|must)\s+$/iu;
/**
 * A word right before "you" that makes "you" the subject of a verb, so a "fool" or "clown" after it is that verb before
 * "and" or "or" and another verb (ANOTHER_VERB): an auxiliary, a question word, or a word that starts a clause of its
 * own ("can you fool or bypass the rate limiter?", "how do you fool or trick a health check?", "if you fool or bypass
 * the health check"). Before "who" ("do you fool who skips backups ever learn?") or "and your team" ("did you fool and
 * your team skip backups?") it is a name.
 */
const ASKS_YOU = /\b(?:can|could|do|does|did|will|would|should|may|might|must|how|who|what|why|where|when|if|unless|once|until|because|whenever|while|so)\s+$/iu;
const ANOTHER_VERB = /^\s+(?:and|or)\s+(?!(?:your|the|a|an|my|our|their|his|her|its|this|that|these|those)\b)/iu;
/** "And" or "or" and another verb with what it acts on, which makes a "fool" before it a verb too: "you fool and confuse the load balancer". */
const VERB_PAIR = new RegExp(
  String.raw`^\s+(?:and|or)\s+(?!(?:your|the|a|an|my|our|their|his|her|its|this|that|these|those|you|we|they|i|he|she|all|every|everyone|no|${NAMES}|${TRAITS})\b)\p{L}+\s+(?:the|a|an|your|my|our|their|its|it|them|us|me|him|her|you|yourself|themselves|this|these|those|every|each|any|some|all|everyone|everybody|people|users|clients|beginners)\b`,
  'iu',
);
/**
 * What follows a name and never the verb: "who", or a verb whose subject it is ("only fools would", "only clowns do
 * that", "what fools are we"), where the verb would be followed by whom it fools ("it only fools beginners").
 */
const NAME_FOLLOWS = /^\s+(?:who|whom|whose|(?:would|will|can|could|should|might|must|may|do|does|did|are|were)(?:n['’]?t)?|won['’]?t|can['’]?t|cannot)(?![\w'’-])/iu;
/** What follows "fools" or "clowns" as a verb: whom it fools, or "around" ("one of them fools the health check", "one of them clowns around"). */
const OBJECT_FOLLOWS = /^\s+(?:the|a|an|your|my|our|their|its|it|them|us|me|him|her|you|yourself|themselves|everyone|everybody|anyone|anybody|nobody|this|these|those|every|each|most|many|some|any|all|people|users|clients|beginners|engineers|developers|teams|around)\b/iu;
/** "Be" right before "only", which makes what follows it a name: "it's only fools who", "it is only clowns that". */
const BE_BEFORE = /(?:['’](?:s|re|m)|\b(?:is|are|was|were|be|been|being|am))\s+$/iu;
/**
 * After "what fools": a subject and "be" that end the clause or go on to "to" or "for", so it exclaims at the people it
 * names ("what fools we were", "what fools these engineers are!", "what fools you are to skip backups", "what fools
 * you've been!", "what fools you are, honestly, to skip backups", "what fools you all were... honestly."). The people
 * are several, so "be" is plural, unless a group of them is named ("what fools this team is!", "what fools your team
 * is"): "what fools most people is... the cache", "what fools them is, of course, the TTL", "what fools you is the
 * cache", "what fools the team is the stale cache", "what fools most people are... the edge cases", "what fools most
 * people are, of course, the timeouts" and "what fools them are the timeouts" say what deceives them. An "I" in "I/O"
 * is no subject.
 */
const EXCLAIMED = /^\s+(?:(?:we|they|i|he|she)(?:['’]\w+)?(?![\w/-])|(?:(?!(?:them|us|me|him|her)\b)(?:[\p{L}'’-]+\s+){1,3}(?:am|are|was|were|be|been)|(?:this|that|your|our|my|the)\s+(?:team|crowd|bunch|lot|group|squad|gang|company)\s+(?:is|was))(?:\s*(?:[!?;:)"”’—–]|,(?!\s+[^,.!?…]{1,40},\s+\S)|\.(?!\.)|(?:\.{2,}|…)\s*["”’)]?\s*$|$)|\s+(?:to|for)\b|,\s+[^,.!?…]{1,40},\s+(?:to|for)\b|\s*(?:,|\.{2,}|…)\s*(?:honestly|seriously|really|truly|frankly|clearly|obviously|indeed|literally)\s*(?:[.!?…]|$)))/iu;

/**
 * The text right before a match, as far back as an excuse or a clause start can reach: all of it near the start, else
 * its last 160 characters behind a word that starts no clause. Every excuse is a few words long, so this changes no
 * finding, and a long text is not read again from its start for every "you" in it.
 */
const textBefore = (text: string, index: number): string => (index <= 160 ? text.slice(0, index) : `x ${text.slice(index - 160, index)}`);
/** The text right after a match, as far as what takes an excuse back can reach. */
const textAfter = (text: string, index: number): string => text.slice(index, index + 240);

/** Whether the words around a "you" excuse what is said of it: a trait, a newcomer's name, or an insulting name. */
function excused(before: string, said: 'trait' | 'newcomer' | 'insult', after = ''): boolean {
  if (DENIED.test(before) && !asksWhoWouldNot(before, after) && !takenBack(before, after)) return true;
  if ((OWN_DOUBT.test(before) && !CONFIRMED.test(after)) || DENIED_AFTER.test(after)) return true;
  if (said === 'newcomer' && ASKED_OF_YOU.test(before)) return true;
  return said !== 'insult' && CONDITION.test(before);
}

/**
 * "Were", "have been", "will always be", "would be" or "remain" before a name: "noob" after them says where the viewer
 * stood or will stand ("you were a noob once too", "you'll always be a noob at something"), unless it ends the clause.
 */
const NOT_NOW = /(?:were|been|\bbe|remain(?:s|ed)?)(?:\s+(?:all|both))?$/iu;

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
    // "You fool!" and "you fool and your single server" are a name; "can you fool a load balancer?", "who can you
    // fool?", "can you fool or bypass it?", "if you fool or bypass the check" and "you fool and confuse the load
    // balancer" are a verb. With "are" or an adjective before it, it is a name.
    if (modifiers === '' && /^(?:fool|clown)$/iu.test(name)) {
      const after = text.slice(end);
      if (!NAME_ENDS.test(after) || AUX_YOU.test(before) || (ANOTHER_VERB.test(after) && ASKS_YOU.test(before)) || VERB_PAIR.test(after)) return false;
    }
  } else if (IS_NEWCOMER.test(name) && NOT_NOW.test(are) && !CLAUSE_END.test(text.slice(end))) return false;
  return !excused(before, nameKind(name), textAfter(text, end));
}

/** Whether a match of NAME_FOR_ANYONE is a name for someone, and not a verb ("what fools beginners", "it only fools the check"). */
function isNameForAnyone(match: RegExpMatchArray, text: string): boolean {
  const {lead, article, modifiers, name} = match.groups as {lead: string; article?: string; modifiers: string; name: string};
  const after = text.slice(match.index! + match[0].length);
  if (/^(?:one|kind|sort|type)\b/iu.test(lead)) {
    // "One of those noobs" and "kind of a noob" say where someone stands.
    if (IS_NEWCOMER.test(name)) return false;
    if (article !== undefined || modifiers !== '') return true;
    // "One of them fools the health check", "one of those fools you into thinking", "it kind of fools the check".
    if (VERB_TOO.test(name)) return !OBJECT_FOLLOWS.test(after);
    // "One of the losers retries the election" and "one of those losers becomes the next candidate" are candidates that
    // lost, unless what follows makes it a name.
    if (/^losers$/iu.test(name) && /\b(?:the|them|those|these)$/iu.test(lead)) return CLAUSE_END.test(after) || NAME_FOLLOWS.test(after);
    return true;
  }
  if (article !== undefined || modifiers !== '' || !VERB_TOO.test(name)) return true;
  const before = textBefore(text, match.index!);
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
 * "गांड", "लंड", "लौडा" and "चूत" are whole words, which keeps "गांडीव", "लंडन" and "चूतड़" out.
 */
const DEVANAGARI = [
  stem('च[ूु]तिय'),
  stem(`${INDIC}*चोद`),
  stem(nukta('भोसड')),
  word(nukta('गा[ंँ]ड[ूु]?')),
  word('रंडी|रण्डी'),
  word(nukta('लंड|लौडा|लौडे')),
  word('चूत'),
  stem(nukta('हराम(?:ी|ि|जाद|खोर)')),
  stem(nukta('भडव[ाे]')),
];

/**
 * The strongest Telugu swear words. "దెంగ" followed by a virama is left alone,
 * which keeps "దెంగ్యూ" (dengue) out; "మడ్డ" and "గుద్ద" are whole words, which
 * keeps "మడ్డి" (sediment) and "గుద్దు" (punch) out, and "గుద్ద" counts with "లో"
 * after it too ("గుద్దలో"). "పూకు", with its long vowel, counts with anything in
 * front of it ("ఎర్రిపూకు"); the everyday "-పుకు" of "తప్పుకు" has a short one.
 * "నీయమ్మ" and "నీయబ్బ" count written as two words too ("నీ యమ్మ"), but not
 * "నీ అమ్మ", your mother.
 */
const TELUGU = [stem('లంజ'), stem('దెంగ(?!\\u0C4D)'), stem(`${INDIC}*పూకు`), word('మడ్డ'), word('గుద్ద'), stem('గుద్దలో'), stem('నీ\\s*యమ్మ|నీ\\s*యబ్బ')];

/** "You" in Hindi and Telugu, in their scripts and in Latin letters. */
const YOU_INDIC = String.raw`आप|तुम|तू|aap|tum|tu|నువ్వు|నువ్|మీరు|nuvvu|nuvu|meeru`;
/** "You" in Telugu, which says what someone is with no "are" ("nuvvu chala stupid", "మీరు అందరూ idiots"). */
const YOU_TELUGU = String.raw`నువ్వు|నువ్|మీరు|nuvvu|nuvu|meeru`;
/**
 * Words that may stand between it and the name: "एक", "ek", "ఒక", "oka", "bilkul", "ekdum", "pakka", "chala", "bahut",
 * "log", "sab", "andaru", and "toh" (as for you), "bhi" (too), "bade" or "pedda" (big), "sach mein" (really).
 */
const BETWEEN_INDIC = String.raw`एक|ek|ఒక|oka|बिल्कुल|बिलकुल|bilkul|एकदम|ekdum|पक्का|pakka|పక్కా|చాలా|chala|बहुत|bahut|लोग|log|सब|sab|सारे|saare|sare|पूरे|poore|నిజంగా|nijanga|nijamga|అందరూ|andaru|andaruu|तो|toh|to|भी|bhi|${nukta('बडे')}|${nukta('बडा')}|bade|bada|పెద్ద|pedda|सच\s+में|sach\s+mein|sach\s+me`;
/**
 * "Are" after the name, which makes what came before a statement: Hindi "हो", "है", "हैं", Telugu "వి", "వు", "రు", in
 * either script. Not "ho" before "sakte" (may be), "jaoge" (will become), "jaate" (become) or "gaye the" (had become),
 * which say where a viewer may stand or stood: "aap clueless ho sakte ho", "logs ke bina aap clueless ho jaoge".
 */
const COPULA_INDIC = String.raw`(?:हो|है|हैं|ho|hai|hain|వి|వు|రు|vi|vu|ru)(?![\p{L}\p{M}])(?!\s+(?:sakte|sakti|sakta|sakoge|sakogi|jaoge|jaogi|jayega|jaayega|jayegi|jaayegi|jayenge|jaayenge|jaate|jate|jaati|jati|jaata|jata|(?:gaye|gayi|gaya|gae)\s+(?:the|thi|tha)|सकते|सकती|सकता|सकोगे|जाओगे|जाओगी|जाएगा|जाएगी|जाएंगे|जाते|जाती|जाता|(?:गए|गई|गया)\s+(?:थे|थी|था))(?![\p{L}\p{M}]))`;
/** The Hindi word for a fool, however it is spelled ("bewakoof", "bevkoof", "bewaqoof", "bewakuf"), and the Telugu one for a scoundrel, in either script. */
const NAMES_INDIC = String.raw`be[wv]a?[kq](?:oo|u)f|${nukta('बेवकूफ')}|vedhava|vedava|వెధవ`;
/**
 * A name or an insult said to the viewer in code-mixed Hindi or Telugu, as a statement: "आप idiot हो", "nuvvu oka idiot
 * vi", "Aap bewakoof ho", "tum log clueless ho", "tum sab idiot ho", and in Telugu, which needs no "are", where the
 * clause ends, with "ra" or "e" after it or not: "nuvvu chala stupid", "nuvvu idiot ra", "మీరు అందరూ idiots". "Aap
 * idiot nahi ho" and "nuvvu idiot kaadu" (you're not an idiot) have neither "are" nor an end right after the name, and
 * a condition ("agar aap noob ho", "nuvvu noob vi aithe") or a question ("kya aap noob ho?", "aap noob ho? Koi baat
 * nahi.") says where a viewer stands, as in English.
 */
const SAID_IN_INDIC = new RegExp(
  String.raw`(?<![\p{L}\p{M}])(?:(?:${YOU_INDIC})\s+(?:(?:${BETWEEN_INDIC})\s+)*${NAME_MODIFIERS}(?:(?<name>${NAMES}|${NAMES_INDIC})|${TRAIT_MODIFIERS}(?:${TRAITS}))\s+(?:${COPULA_INDIC})(?![\p{L}\p{M}])|(?:${YOU_TELUGU})\s+(?:(?:${BETWEEN_INDIC})\s+)*${NAME_MODIFIERS}(?:(?<teName>${NAMES}|${NAMES_INDIC})|${TRAIT_MODIFIERS}(?:${TRAITS}))(?:\s+(?:ra|raa|రా|e|ఏ)(?![\p{L}\p{M}]))?(?=\s*(?:[.!?…,;:)"”’—–]|$)))`,
  'giu',
);
/**
 * A name or an insult the viewer is told not to be, in Hindi: "idiot mat bano", "bewakoof mat bano", "stupid मत बनो".
 * ("Noob mat bano" and "clueless mat bano" are left to the tone rules, as "never be clueless about caching again" is
 * no insult in English.)
 */
const TOLD_IN_INDIC = new RegExp(
  String.raw`(?<![\p{L}\p{M}])(?:${INSULTS}|${NAMES_INDIC}|${INSULTING_TRAITS})\s+(?:mat|मत)\s+(?:bano|banna|baniye|banein|बनो|बनना|बनिए|बनें)(?![\p{L}\p{M}])`,
  'giu',
);
/** A Hindi condition or question before it: "agar", "jab", "yadi", "kya", in either script. */
const CONDITION_INDIC = /(?:^|[^\p{L}\p{M}])(?:agar|अगर|jab|जब|yadi|यदि)\s+$/iu;
const ASKED_INDIC = /(?:^|[^\p{L}\p{M}])(?:kya|क्या)\s+$/iu;
/** The same question asked after it: "aap noob ho kya?", "aap noob ho? Koi baat nahi." */
const ASKED_INDIC_AFTER = /^(?:\s*(?:kya|क्या))?\s*\?|^\s+(?:kya|क्या)(?![\p{L}\p{M}])/iu;
/** A condition after it: Hindi "to", "toh", "तो" ("aap noob ho to"), Telugu "aithe", "అయితే". */
const CONDITION_INDIC_AFTER = /^\s*(?:to|toh|तो|aithe|ayithe|ayite|అయితే|ఐతే)(?![\p{L}\p{M}])/iu;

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
  collect(SPELLED, text, (match) => ENGLISH_WORD.test(match[0].replace(/[-.*_ ]/gu, '')));
  const everydayHindi = language === 'hi' ? HINDI_TOO : language === undefined ? HINDI_TOO_UNSAID : null;
  collect(ROMANISED, text, (match) => !everydayHindi?.test(match[0]));
  for (const match of text.matchAll(MAYBE_MASKED)) {
    const token = match[1]!;
    if (!isMaskedSwear(token)) continue;
    const start = match.index + match[0].length - token.length;
    const shown = token.replace(/!+$/u, '');
    masked.push({text: shown, start, end: start + shown.length});
  }
  /** Whether the words around a match excuse what it says of the viewer. */
  const excusedHere = (source: string, match: RegExpMatchArray, said: 'trait' | 'newcomer' | 'insult'): boolean =>
    excused(textBefore(source, match.index!), said, textAfter(source, match.index! + match[0].length));
  /** What a match says: a name of the kind its "name" group holds, or else a trait. */
  const saidBy = (match: RegExpMatchArray): 'trait' | 'newcomer' | 'insult' => {
    const name = match.groups?.name ?? match.groups?.teName;
    return name === undefined ? 'trait' : nameKind(name);
  };
  collect(CALLED, text, (match) => isCalled(match, text));
  collect(SAID_OF_YOU, text, (match) => !(LOOKS_STATE.test(match[0]) && MADE_TO_LOOK.test(textBefore(text, match.index!))) && !excusedHere(text, match, 'trait'));
  collect(ASKED, text);
  collect(ASKED_BARE, text);
  collect(SO_ARE_YOU, text);
  collect(HOW, text, (match) => !HOW_EXCUSED.test(textBefore(text, match.index!)));
  collect(WHAT_ARE_YOU, text);
  collect(EACH_OF_YOU, text, (match) => !excusedHere(text, match, saidBy(match)));
  collect(ONE_OF_THOSE, text, (match) => !excusedHere(text, match, 'newcomer'));
  collect(YOUR_A, text, (match) => !excusedHere(text, match, saidBy(match)));
  collect(VOCATIVE, text);
  collect(TOLD, text, (match) => {
    const {dont, order, positive, newcomer, trait, insult} = match.groups as {dont?: string; order?: string; positive?: string; newcomer?: string; trait?: string; insult?: string};
    if (positive !== undefined && newcomer !== undefined) return false;
    // "Be dumb about payloads, smart about routing", "be stupid simple": a bare "be" or "stay" may say how a design is.
    if (trait !== undefined && positive !== undefined && /^(?:be|stay|remain)$/iu.test(positive) && !ENDS_HERE.test(text.slice(match.index! + match[0].length))) return false;
    const before = textBefore(text, match.index!);
    if (dont !== undefined) return !SUBJECT_BEFORE.test(before) && !(YOU_BEFORE.test(before) && !DONT_BE.test(dont));
    if (order !== undefined && insult !== undefined && STOP_BEING.test(order) && !LOSER.test(insult)) return true;
    return ORDER_START.test(before) || ORDER_GOES_ON.test(before) || ORDER_LED.test(before);
  });
  collect(NAME_FOR_ANYONE, text, (match) => isNameForAnyone(match, text));
  collect(WHOEVER, text);
  collect(LIKE_YOU, text);
  // In NFC a letter with a nukta is always the letter followed by the nukta sign, the form DEVANAGARI is written for.
  // Positions in the composed text are not compared with the others: no Indic word overlaps a Latin one.
  const composed = text.normalize('NFC');
  for (const pattern of [...DEVANAGARI, ...TELUGU]) for (const match of composed.matchAll(pattern)) plain.push({text: match[0], start: -1, end: -1});
  for (const match of composed.matchAll(SAID_IN_INDIC)) {
    const said = saidBy(match);
    const before = textBefore(composed, match.index);
    const after = textAfter(composed, match.index + match[0].length);
    if (said !== 'insult' && (CONDITION_INDIC.test(before) || CONDITION_INDIC_AFTER.test(after))) continue;
    if (said === 'newcomer' && (ASKED_INDIC.test(before) || ASKED_INDIC_AFTER.test(after))) continue;
    if (!excusedHere(composed, match, said)) plain.push({text: match[0], start: -1, end: -1});
  }
  for (const match of composed.matchAll(TOLD_IN_INDIC)) plain.push({text: match[0], start: -1, end: -1});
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
