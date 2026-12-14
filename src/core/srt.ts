/**
 * A real caption track (SubRip) built from the voice timing. It is uploaded to
 * YouTube as the video's subtitles, so viewers can switch captions on without
 * anything being drawn over the diagram.
 *
 * What the cutter still does less well than a person would is listed, sentence
 * by sentence with the reason, in the known limits of tests/core/srt.test.ts.
 */
import {DURATION_SECONDS} from './constants';
import type {Language} from './languages';
import {captionWords} from './resolve';
import type {TimedWord, VoiceTiming} from './timing';

const MAX_CUE_CHARS = 42;
const MAX_CUE_SECONDS = 4.5;
const MIN_CUE_SECONDS = 0.7;
/** How long a cue may stay up after its last word, through the pause after it, until the next one comes up. */
const HOLD_SECONDS = 0.5;
/** A blank between two cues shorter than this flickers rather than reads as a pause. */
const MIN_BLANK_SECONDS = 0.25;

const stamp = (seconds: number): string => {
  const ms = Math.max(0, Math.round(seconds * 1000));
  const h = Math.floor(ms / 3_600_000);
  const m = Math.floor((ms % 3_600_000) / 60_000);
  const s = Math.floor((ms % 60_000) / 1000);
  const pad = (value: number, width = 2): string => String(value).padStart(width, '0');
  return `${pad(h)}:${pad(m)}:${pad(s)},${pad(ms % 1000, 3)}`;
};

export type SrtCue = {start: number; end: number; text: string};

/** A stretch of the voice track in which nobody speaks, in seconds on the video's timeline. */
export type Pause = {start: number; end: number};

const wordSet = (list: string): ReadonlySet<string> => new Set(list.split(/\s+/u).filter((word) => word !== ''));

/**
 * Words a phrase starts with: articles and other determiners, prepositions, conjunctions, subject pronouns and
 * auxiliaries ("the host", "on the same machine", "and add more servers", "they come back", "is called"). A cut before
 * one falls where a reader would pause; a cue that ends on one breaks the phrase it starts. "It", "you" and "there"
 * are not among them: as often as not they end a phrase ("use it", "shows you", "opens your browser there"). Before an
 * auxiliary they may start one too, as its subject (`SUBJECTS`).
 */
const OPENS_PHRASE: Partial<Record<Language, ReadonlySet<string>>> = {
  en: wordSet(`
    a an the this that these those my your his her its our their every each some any no another both either neither such
    to of in on at for with from by into onto over under through between without within about against across after before
    behind like per via around among upon than as plus minus versus inside outside during including unlike beyond along near
    toward towards
    and but or nor so yet because which who whom whose where when while if unless until since although though whether
    how why what
    i we he she they
    is are was were be been being am do does did has have had can cannot could will would shall should may might must`),
  hi: wordSet('और या कि जो तो लेकिन क्योंकि अगर जब'),
  te: wordSet('కానీ లేదా అంటే ఎందుకంటే'),
};

/**
 * Words that belong with the word after them, so that a cue does not end on one either: quantities and the adverbs and
 * negations that come before what they qualify ("two more / entries", "can never / overwrite", "the first / request"),
 * and the Hindi genitive ("का / एक client"). A quantity starts no phrase of its own; some of the adverbs do
 * (`QUALIFIERS`).
 */
const LEANS_ON_NEXT: Partial<Record<Language, ReadonlySet<string>>> = {
  en: wordSet(`
    all most many much few several more less first
    not never always often still just only also even already simply really very almost nearly exactly far
    don't doesn't didn't isn't aren't wasn't weren't won't wouldn't can't couldn't shouldn't haven't hasn't hadn't`),
  hi: wordSet('का की के'),
};

/**
 * Adverbs and negations of `LEANS_ON_NEXT` that start the phrase of what they qualify, a verb or a noun, so that a cut
 * before one falls where a phrase begins, unless a word that leans on it comes before ("can / never"): "Arguments that
 * break your schema / never reach your handler", "Some hosts even load / only the tools a task needs", "and here both
 * descriptions / just say gets orders".
 */
const QUALIFIERS = wordSet('not never always often still just only also even already');

/**
 * Words that belong with the word before them, so that a cue does not start with one: Hindi postpositions and
 * auxiliaries ("app / से", "बनाता / है"), and the Telugu case endings and postpositions written apart after a word
 * ("app / కి", "system / ముందు"). A cut after one falls where a phrase ends.
 */
const LEANS_ON_PREVIOUS: Partial<Record<Language, ReadonlySet<string>>> = {
  hi: wordSet('का की के को में से पर ने तक लिए है हैं था थे थी हो भी ही'),
  te: wordSet('కి కు లో ని ను తో తోనే మీద మీదే నుంచి కోసం గా లాగా ద్వారా కూడా ముందు వెనక దగ్గర తర్వాత లోపల పైన కింద వరకు'),
};

/**
 * English words that lean on an "of" after them: those that say how many ("none / of their code", "one / of the
 * servers") and the first word of a compound preposition ("instead / of get order"). The words of a number lean on it
 * too, on each other ("forty / two", "two point / oh") and on whatever the number counts or names ("three / tools", "the
 * July twenty twenty-six / spec"), unless a phrase starts after it ("server two / and server three") or it ends a name
 * (`endsName`). A number may be written with hyphens ("twenty-six") or in digits, and with "point" or "oh" between two of
 * its words ("version four point one", "JSON-RPC two point oh", "a four oh one"). Two numbers that make a range lean on
 * the word between them ("twenty / to fifty tasks", "three / or four sentences", "one / in ten calls").
 */
const QUANTITIES = wordSet('none some all each one most any many few several both either neither half');
const LEANS_ON_OF = new Set([...QUANTITIES, ...wordSet('instead because out ahead regardless')]);
const NUMBERS = wordSet(`
  zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen
  nineteen twenty thirty forty fifty sixty seventy eighty ninety hundred thousand million billion`);

/**
 * English pronouns that start a clause as its subject when an auxiliary comes after them, and lean on it: "they / can",
 * "there / is", "it / was issued", "once the model picks a tool / it can no longer change its mind", "the newest token /
 * it has seen". "It", "you" and "there" start a phrase only so (`OPENS_PHRASE`). A pronoun is not the subject of the
 * auxiliary after it where it is the object of the word before it (`subjectOf`), and "it" and "you" are not the subject
 * of an auxiliary they never take (`DISAGREES`).
 */
const SUBJECTS = wordSet('i we he she they it you there');
const AUXILIARIES = wordSet(`
  is are was were be been being am do does did has have had can cannot could will would shall should may might must
  don't doesn't didn't isn't aren't wasn't weren't won't wouldn't can't couldn't shouldn't haven't hasn't hadn't`);
/** The auxiliaries that are not a verb of their own: an object does not end before them ("let it be"). */
const NOT_FINITE = wordSet('be been being');
const PREPOSITIONS = wordSet(`
  to of in on at for with from by into onto over under through between without within about against across behind per via
  around among upon during including unlike beyond along near toward towards inside outside`);
/**
 * The auxiliaries "it" and "you" are never the subject of, so that before one they are an object: "what the model shows
 * you / is a guess". "It" can be the subject of a bare "have" or "do" ("let it have the last word"), and of "were" in a
 * clause that supposes ("as if it / were a request from you").
 */
const DISAGREES = new Map<string, ReadonlySet<string>>([
  ['it', wordSet("am are aren't haven't")],
  ['you', wordSet("am is was has does isn't wasn't hasn't doesn't")],
]);
/**
 * Verbs that take a clause, in their usual forms: after one, "it", "you" or "there" is the clause's subject even where
 * the verb's own subject still waits for its verb ("the message the server says / it will send", "every trace we kept
 * proves / it was the cache"), except "you" after "show", whom it shows something ("the tools the client shows you / are
 * only the ones this server exposes").
 */
const CLAUSE_VERBS = wordSet(`
  check checks checked checking know knows knew known knowing say says said saying think thinks thought thinking
  see sees saw seen seeing mean means meant meaning show shows showed shown showing find finds found finding
  notice notices noticed noticing assume assumes assumed assuming ensure ensures ensured ensuring
  verify verifies verified verifying confirm confirms confirmed confirming hope hopes hoped hoping
  believe believes believed believing guess guesses guessed guessing learn learns learned learnt learning
  prove proves proved proven proving`);
/**
 * Verbs that take a clause, in forms that are never anything else: the clause starts after them, whatever its first word
 * ("your agent says / order forty two went out Monday"), unless an object comes first ("the agent knows it").
 */
const TAKE_A_CLAUSE = wordSet('says said thinks knows believes assumes ensures verifies confirms learns proves sees');
const SHOWS = wordSet('show shows showed shown showing');
/**
 * Verbs whose person after them is the one they give, sell, send or tell something to, never the subject of a clause they
 * take, in the forms that `verbLike` reads as verbs: "it" or "you" after one stays its object where the subject waits for
 * its verb, also after words a clause opens with ("Plan B the vendor sold you / won't scale", "Bottom line the budget
 * finance gave you / will run out by March").
 */
const GIVES = wordSet(`
  give gives gave given sell sells sold hand hands handed send sends sent offer offers offered quote quotes quoted owe owes
  owed lend lends lent pay pays paid grant grants granted charge charges charged bring brings brought buy buys bought cost
  costs assign assigns assigned award awards awarded issue issues issued tell tells told`);
/**
 * Verbs that take a person and a clause both, so that "you" after one may be either the subject of the clause ("Upfront
 * the vendor promised / you will get a refund") or the person promised something ("Worst case the credit Acme promised
 * you / will never show up").
 */
const PROMISES = wordSet('promise promises promised guarantee guarantees guaranteed');
/** Auxiliaries that agree with "you" and not with a subject in the third person singular: "you are", "you have". */
const YOU_ONLY = wordSet("are were have do aren't weren't haven't don't");
const OBJECTS = wordSet('it you them him her us me itself themselves yourself');

/** Words a noun phrase starts with before its noun: articles, possessives and quantifiers ("the token", "every tool"). */
const DETERMINERS = wordSet('a an the this that these those my your his her its our their every each some any no another all both either neither many most few several such');
/**
 * Words that stand for a noun phrase and a clause about it, so that their own verb comes only after the clause:
 * "whatever the model sends it / is checked", "whoever holds the token and replays it / can act as you".
 */
const FREE_RELATIVES = wordSet('what whatever whoever whichever');
/**
 * Words a clause opens with that are no noun: adverbs of time, of order and of what the speaker makes of what follows,
 * and the verbs that ask a listener to picture it ("Sometimes the server decides / it will drop the call", "Say the
 * follower reports / there is a gap", "Nevertheless the agent decides / it can skip"). So are words in -ly ("Usually",
 * "Finally"), but for the nouns in -ly (`NOUNS_IN_LY`), and those that end a phrase of time (`TIME_ADVERBS`: "Later").
 * A clause whose first words, with no determiner, end on one of these has its subject after them ("Right now", "Very
 * often", "Let's say"); a noun with no determiner before it is a subject as any other ("Data the agent writes there /
 * will be read again", "Say data the agent writes there / will be read").
 */
const NO_NOUN_OPENERS = wordSet(`
  sometimes often again yesterday today tomorrow tonight afterwards afterward meanwhile nowadays next here now then away
  first last soon long far still also already always never once twice more perhaps maybe instead anyway anyhow besides
  moreover furthermore however therefore thus hence nevertheless nonetheless regardless otherwise indeed elsewhere overall
  worse better say suppose imagine remember assume consider note picture pretend let's`);
const NOUNS_IN_LY = wordSet('reply supply family assembly anomaly ally rally july italy');
/**
 * Words that end the words a clause opens with that no other list names, and that are no noun its subject could be
 * (`opensWithOpener`): adverbs ("Somehow", "Overnight", "Upstream"), the nouns of set phrases ("Worst case", "Bottom
 * line", "Plot twist", "Fun fact", "Pro tip", "Long story short", "Out of nowhere"), and the names of days, months,
 * seasons and other times ("Last Friday", "Next quarter", "Sunday morning"). So does a number or a capital that names one
 * of `NUMBERED_OPENERS` ("Step one", "Plan B"), but not one that names a thing ("Version two the team promised you / will
 * ship").
 */
const OPENER_ENDS = wordSet(`
  somehow overnight sometime likewise thereafter altogether beforehand midway upfront ahead upstream downstream together
  online offline nowhere case line twist fact tip short
  monday tuesday wednesday thursday friday saturday sunday january february march april june july august september
  october november december spring summer autumn fall winter quarter sprint release weekend morning evening afternoon`);
const NUMBERED_OPENERS = wordSet('step rule day phase stage part lesson tip round plan option');
/** Words that end a phrase of time, also after a determiner or alone: "a minute later", "an hour ago", "all of a sudden", "later". */
const TIME_ADVERBS = wordSet('later ago earlier sudden');
/**
 * Pronouns that wait for their verb like a noun when a relative clause follows them ("anything the agent writes there /
 * will be read again"), and are a clause's plain subject otherwise ("if anything in the pipeline fails / it will retry").
 */
const INDEFINITES = wordSet('anything everything something nothing anyone everyone someone anybody everybody somebody nobody');
/**
 * Words a relative clause starts with right after its noun, so that the noun waits for its verb until the clause is over:
 * a determiner or a pronoun as the clause's subject, or a relative pronoun ("every tool / the host gives it", "the tools
 * / we give it", "a tool result / that contains it").
 */
const RELATIVE_STARTS = new Set([...DETERMINERS, ...wordSet('which who whom whose i we you they he she it')]);
/** Words that join a noun phrase to more of it: "the name of the tool", "every tool and every prompt". */
const JOINS_NOUNS = wordSet('of and or');
/** Conjunctions, which a relative clause before its verb never holds: "the judge reads the answer and decides it / is wrong" has none. */
const CONJUNCTIONS = wordSet('and but or nor so yet if when once before after unless until till while since although though because whenever wherever as');
/** Auxiliaries whose next word is a verb ("the server will send", "the host has given"), unlike a form of "be" ("is slow"). */
const BEFORE_A_VERB = wordSet(`
  do does did has have had can cannot could will would shall should may might must
  don't doesn't didn't won't wouldn't can't couldn't shouldn't haven't hasn't hadn't`);
/** Pronouns before a verb as its subject ("the tools we give it", "the server it trusts"). */
const PERSONAL = wordSet('i we you they he she it');
/** Nouns of time that make a noun phrase with a clause after it a time, not a subject: "every time it restarts / it has to load". */
const TIME_NOUNS = wordSet('time times moment minute instant day night week month year hour');
/** Conjunctions that open a clause the sentence goes on after: "when a replica falls behind / it can serve stale data". */
const SUBORDINATORS = wordSet('if when once before after unless until till while since although though because whenever wherever as');
/** Words that come before a clause's subject without being part of it: conjunctions and a few adverbs. */
const LEAD_INS = wordSet('and but or nor so yet then now also still just even only soon that whether');
/**
 * Prepositions that also end a verb as its particle ("falls behind", "logs in", "is over"), and the adverbs that do
 * ("comes back on").
 */
const PARTICLES = wordSet('in on over through behind along around across off up down out back away');
/** Adverbs a verb takes after its particle: "you have to sign in again". */
const PARTICLE_ADVERBS = wordSet('again too anyway instead now');
/** Conjunctions that can follow a verb's particle: "the host passes the result along / as if it were text the user typed". */
const AFTER_PARTICLE = wordSet('and but or nor so yet as because while unless though although');
/**
 * Words of quantity or degree that "as", "so" or "yet" before them make a comparison or say how much of: "in as little
 * as one millisecond", "with so many tools", "for yet another password".
 */
const DEGREE = wordSet('much many few little long more less far another');
/** Words of quantity that "as" or "so" before them make an amount of what follows: "as many as five servers", "so much memory". */
const AMOUNTS = wordSet('many much few little');
/**
 * Units of time whose count says how often when "many" or "few" counts it and "a", "per", "every" or "each" and another
 * unit of time follow: "as many as five days a week", but not "as little as two seconds per request", "as few as five
 * minutes per job" or "as little as ten minutes a day", which say how long.
 */
const UNITS_OF_TIME = wordSet('seconds minute minutes hour hours day days night nights week weeks month months year morning mornings evening evenings weekend weekends');
const PER = wordSet('a an per every each');
/** Prepositions whose object can be another preposition's phrase: "attacks from / within the network", "a delay of / between two and five seconds". */
const BEFORE_A_PREPOSITION = wordSet('of from until till since except');
/** Two prepositions that make one: "along with every request", "in between the two calls", "about to step down". */
const COMPOUND_PREPOSITIONS = new Set(['along with', 'in between', 'across from', 'about to']);
/**
 * Two prepositions that "and" or "or" join into one where the first can be a verb's particle: only these ("in and out of
 * the conversation", "in and around the same three tools", "over and over"). One that can be no particle is joined to any
 * other ("to and from the database", "with or without a token"), also at the end of a relative clause, unless what
 * follows shows that it is not (`particle`).
 */
const JOINED_PREPOSITIONS = new Set(['in out', 'in around', 'on off', 'over over', 'through around']);
/**
 * Two prepositions of opposite or neighbouring senses that share the object after them, also at the end of a relative
 * clause, unless a clause that no noun before it can be about follows the second one's phrase (`clauseAfter`): "the data
 * it reads / to and from the machines / we call the workers", "within and across the regions / the team can reach", but
 * "the users it works with / and without it nothing else will work".
 */
const SHARED_PAIRS = new Set(['to from', 'from to', 'with without', 'inside outside', 'into out', 'within across', 'to between', 'into through']);
/**
 * What "from" opens as an adverb, which is no object of a preposition before it: "the team you report to / and from then
 * on", "the server the agent talks to / and from that point on", "the team you report to / and from day one".
 */
const FROM_PHRASES = new Set(['now on', 'then on', 'there on', 'here on', 'that point on', 'time to time', 'day one']);
/**
 * Prepositions that belong to the object of one before them, or to it: those that also say how many or how much ("a
 * limit of about forty tools", "in at least three sentences"), and "of" ("inside of the container").
 */
const OF_QUANTITY = wordSet('of about around over under near at');
/** Forms of common verbs that end neither in -s nor in -ed: "the tool the host gave it", "the result the server sent you". */
const IRREGULAR_VERBS = wordSet('gave given sent told kept held found made brought built got gotten took taken left put paid sold wrote written fed led lent showed shown hid hidden bought caught');

/** A word that ends a clause: with a comma, a semicolon or a colon, or a dash typed after it. */
const CLAUSE_END = /[,;:–—-]$/u;
/** A word that ends a statement inside a sentence, more firmly than a comma: with a colon or a semicolon after it. */
const ENDS_STATEMENT = /[:;]$/u;
const SENTENCE_END = /[.?!।]$/u;
/** A word with punctuation or a sign typed after it ("server two,", "AI:"). */
const PUNCTUATED = /[\p{P}\p{S}]$/u;

/** A word as the lists above hold it: in lower case, without the punctuation around it. The signs of its letters stay. */
const bare = (text: string): string => text.toLowerCase().replace(/^[^\p{L}\p{M}\p{N}]+|[^\p{L}\p{M}\p{N}]+$/gu, '');
const listed = (lists: Partial<Record<Language, ReadonlySet<string>>>, word: TimedWord, language: Language): boolean => lists[language]?.has(bare(word.text)) ?? false;
const isNumber = (word: TimedWord): boolean => /^\p{Nd}+$/u.test(bare(word.text)) || bare(word.text).split('-').every((part) => NUMBERS.has(part));
/** Whether `word` is in one of the closed lists of English: determiners, prepositions, conjunctions, pronouns, auxiliaries, quantities. */
const closed = (word: TimedWord): boolean => isNumber(word) || [OPENS_PHRASE.en!, LEANS_ON_NEXT.en!, AUXILIARIES, SUBJECTS, OBJECTS].some((list) => list.has(bare(word.text)));
/** The first word of the clause `units[at]` is in: the first after a comma, a semicolon, a colon or a dash. */
const clauseStart = (units: readonly TimedWord[], at: number): number => {
  let start = at;
  while (start > 0 && !CLAUSE_END.test(units[start - 1]!.text)) start--;
  return start;
};

/**
 * Whether `units[at]` reads as a verb: after a pronoun as its subject ("we give", "it trusts") or an auxiliary other than
 * a form of "be" ("will send", "has given"), or in a verb's form ("gives", "contains", "returned", "sent"), but not right
 * after a determiner or a number, where it is a noun ("the requests", "every entry", "three replicas"). A word of the
 * closed lists is none.
 */
function verbLike(units: readonly TimedWord[], at: number): boolean {
  const word = units[at];
  if (word === undefined || PUNCTUATED.test(word.text) || closed(word)) return false;
  const prior = units[at - 1];
  if (prior !== undefined && !PUNCTUATED.test(prior.text)) {
    const before = bare(prior.text);
    if (PERSONAL.has(before) || BEFORE_A_VERB.has(before)) return true;
    // "That" before a verb's form is a relative pronoun ("a tool result that contains it").
    if ((DETERMINERS.has(before) && before !== 'that') || LEANS_ON_NEXT.en!.has(before) || isNumber(prior)) return false;
  }
  const text = bare(word.text);
  return IRREGULAR_VERBS.has(text) || /(?<![su'])s$|ed$/u.test(text);
}

/** Whether `word` may be a word of a noun or of the adjectives before it: a word of no closed list, a number, or "first", "only". */
const nounWord = (word: TimedWord): boolean => !PUNCTUATED.test(word.text) && (isNumber(word) || LEANS_ON_NEXT.en!.has(bare(word.text)) || !closed(word));
/** Whether `word` is one of the words a clause opens with that are no noun (`NO_NOUN_OPENERS`), or an adverb in -ly. */
const noNoun = (word: TimedWord): boolean => {
  const text = bare(word.text);
  return NO_NOUN_OPENERS.has(text) || (/\p{L}{2}ly$/u.test(text) && !NOUNS_IN_LY.has(text));
};

/**
 * Whether `units[from]` starts a relative clause whose verb `units[to]` is, or a particle of that verb: a relative
 * pronoun, or a determiner or a pronoun as the clause's subject ("a tool result / that contains", "every tool / the host
 * gives", "the tools / we give", "the queue / that builds up"). No conjunction comes between them: "the judge reads /
 * the answer and decides it / is wrong" has no relative clause in it.
 */
function relativeClause(units: readonly TimedWord[], from: number, to: number): boolean {
  if (from >= to || !RELATIVE_STARTS.has(bare(units[from]!.text))) return false;
  for (let at = from + 1; at < to; at++) if (CONJUNCTIONS.has(bare(units[at]!.text))) return false;
  return true;
}

/**
 * Whether the clause `units[at]` is in has a subject that still waits for its own verb there, which `units[at]` is the
 * verb of a relative clause about (`relativeClause`): a free relative ("whatever the model sends"), an indefinite
 * pronoun or a noun with a relative clause after it ("anything the agent writes", "every tool the host gives", "a tool
 * result that contains", "the tools we give", "the first tool the host gives"), also where words in -s or a phrase with
 * "of" or "and" make the noun ("the tool results the server sends", "answers the judge gives", "the name of the tool the
 * host gives", "none of the tools the host gives", "every tool and every prompt the host gives"). A clause that a
 * conjunction opens has its subject after it ("if the tool the host gives it / can fail"); a noun of time opens a clause
 * of time instead ("each time the host reconnects / it has to list every tool again"), and so does a phrase that ends in
 * "later" or "ago" (`TIME_ADVERBS`: "a minute later the server decides / it will drop the call"). A noun needs no
 * determiner before it ("answers the judge gives", "two tools the host gives", "data the agent writes"), but words that
 * are no noun do not make one (`NO_NOUN_OPENERS`): a clause that opens with them has its subject after them ("Sometimes
 * the server decides / it will drop the call", "Very often the server decides / it will drop the call", not "decides it
 * / will drop").
 */
function subjectWaits(units: readonly TimedWord[], at: number): boolean {
  let start = clauseStart(units, at);
  while (start < at && (LEAD_INS.has(bare(units[start]!.text)) || SUBORDINATORS.has(bare(units[start]!.text)))) start++;
  const first = bare(units[start]!.text);
  if (FREE_RELATIVES.has(first)) return start < at;
  if (INDEFINITES.has(first)) {
    let end = start + 1;
    while (end < at && bare(units[end]!.text) === 'else') end++;
    return relativeClause(units, end, at);
  }
  // "Each of the tools", "most of the servers".
  let end = QUANTITIES.has(first) && bare(units[start + 1]?.text ?? '') === 'of' ? start + 2 : start;
  for (;;) {
    while (end < at && DETERMINERS.has(bare(units[end]!.text))) end++;
    const head = end;
    // The noun and the words before it ("the first tool", "two tools"). A word in -s right before a relative clause is a
    // noun too. A noun of time makes the clause one of time ("the first time the host connects / it has to list").
    while (end < at && nounWord(units[end]!) && (!verbLike(units, end) || RELATIVE_STARTS.has(bare(units[end + 1]!.text)))) end++;
    if (end === head || end >= at) return false;
    const last = bare(units[end - 1]!.text);
    if (TIME_NOUNS.has(last) || TIME_ADVERBS.has(last) || (head === start && noNoun(units[end - 1]!))) return false;
    if (!JOINS_NOUNS.has(bare(units[end]!.text))) return relativeClause(units, end, at);
    end++;
  }
}

/**
 * Whether the clause whose verb `units[at]` is opens, past its lead-ins, with words a clause opens with that end on one
 * of `OPENER_ENDS` ("Worst case", "Last Friday", "Out of nowhere", "Step one"), and its subject, a personal pronoun or a
 * noun phrase that no clause is about, runs from there to the verb: "Worst case the server decides", "Last Friday we
 * decided". The verb is then the clause's own, not that of a clause about a subject that waits for its verb, as
 * `subjectWaits` reads such words. Anything else opens no such clause: a noun with no determiner ("Data the agent
 * reports", "One feature the vendor promised"), a phrase with "of" ("One of the fixes the team promised"), a verb ("Make
 * sure the fix the team promised"), or a subject that a clause is about ("Worst case the credit they promised"). Where
 * the verb may take the pronoun after it for a person as well (`strict`), no numbered name opens such a clause, which
 * may be the subject instead ("Plan B the vendor promised you / won't scale"), and the subject is a pronoun or a single
 * noun after its determiner ("Upfront the vendor promised / you will get a refund"), not two, the second of which could
 * be the subject of a clause about the first ("Worst case the credit finance promised you / will never show up").
 */
function opensWithOpener(units: readonly TimedWord[], at: number, strict = false): boolean {
  let start = clauseStart(units, at);
  while (start < at && (LEAD_INS.has(bare(units[start]!.text)) || SUBORDINATORS.has(bare(units[start]!.text)))) start++;
  if (bare(units[start]!.text) === 'out' && bare(units[start + 1]?.text ?? '') === 'of') start += 2;
  let end = start;
  while (end < at && nounWord(units[end]!)) end++;
  if (end === start) return false;
  const last = units[end - 1]!;
  const named = end - start > 1 && NUMBERED_OPENERS.has(bare(units[end - 2]!.text)) && (isNumber(last) || /^\p{Lu}$/u.test(last.text));
  if (!OPENER_ENDS.has(bare(last.text)) && !named) return false;
  if (strict && named) return false;
  if (PERSONAL.has(bare(units[end]!.text))) return end + 1 === at;
  while (end < at && DETERMINERS.has(bare(units[end]!.text))) end++;
  const noun = end;
  while (end < at && nounWord(units[end]!) && !verbLike(units, end)) end++;
  return end === at && (!strict || end - noun === 1);
}

/** Whether `units[at]` opens a clause of time with a noun of time: "every time", "the first time", "the moment", "by the time". */
function timeClause(units: readonly TimedWord[], at: number): boolean {
  const word = (k: number): string => bare(units[at + k]?.text ?? '');
  if (word(0) === 'by') return word(1) === 'the' && TIME_NOUNS.has(word(2));
  const modifier = units[at + 1] !== undefined && nounWord(units[at + 1]!) && TIME_NOUNS.has(word(2));
  return DETERMINERS.has(word(0)) && (TIME_NOUNS.has(word(1)) || modifier);
}

/**
 * Whether `units[at]`, a preposition before a pronoun, is the particle of a verb instead, one that ends a clause a
 * conjunction opens, so that the pronoun starts the sentence's own clause: "when a replica falls behind / it can serve
 * stale data", "once the election is over / it can take writes", "when the old leader comes back on / it has to step
 * down". It is the pronoun's preposition after a noun ("if the server behind it / is down"), and where the clause's
 * subject still waits for its verb ("if the tool that sits behind it / is down").
 */
function particleCloses(units: readonly TimedWord[], at: number): boolean {
  if (!PARTICLES.has(bare(units[at]!.text))) return false;
  let start = clauseStart(units, at);
  while (start < at && LEAD_INS.has(bare(units[start]!.text))) start++;
  if (!SUBORDINATORS.has(bare(units[start]!.text)) && !timeClause(units, start)) return false;
  const verb = units[at - 1];
  if (verb === undefined || PUNCTUATED.test(verb.text)) return false;
  const text = bare(verb.text);
  const ends = AUXILIARIES.has(text) || (PARTICLES.has(text) && !PREPOSITIONS.has(text)) || verbLike(units, at - 1);
  return ends && !subjectWaits(units, at - 1);
}

/**
 * Whether `units[at]` is the subject of the auxiliary after it (`SUBJECTS`). It is not where it is the object of the
 * word before it: after a preposition, unless that is a verb's particle (`particleCloses`), and, for "it", "you" and
 * "there", after a verb whose own subject still waits for its verb, which the auxiliary is (`subjectWaits`: "every tool
 * the host gives it / will show up", "a tool result that contains it / can still trick the model"), unless the verb
 * takes a clause (`CLAUSE_VERBS`), or the words that seem to wait for it are words a clause opens with and its subject
 * (`opensWithOpener`: "Worst case the server decides / it will drop the call", "Worst case the agent hears / there is a
 * gap"), but for a verb that gives, sells or tells something to the pronoun (`GIVES`: "Plan B the vendor sold you /
 * won't scale") or shows something to "you", and with a stricter test of those words for "you" before an auxiliary
 * that agrees with another subject too after one that promises (`PROMISES`). Anywhere else a clause starts with it:
 * after a noun, which ends a clause before it or is described by it ("once the model picks a tool / it can no longer",
 * "the newest token / it has seen"), after a word that opens a clause, and after a verb whose subject has it ("the judge
 * explains / it would fail this answer").
 */
function subjectOf(units: readonly TimedWord[], at: number, language: Language): boolean {
  const [prior, word, next] = [units[at - 1], units[at]!, units[at + 1]];
  if (language !== 'en' || next === undefined) return false;
  const pronoun = bare(word.text);
  if (!SUBJECTS.has(pronoun) || !AUXILIARIES.has(bare(next.text)) || DISAGREES.get(pronoun)?.has(bare(next.text))) return false;
  if (prior === undefined || PUNCTUATED.test(prior.text)) return true;
  if (PREPOSITIONS.has(bare(prior.text))) return particleCloses(units, at - 1);
  if (pronoun !== 'it' && pronoun !== 'you' && pronoun !== 'there') return true;
  const verb = bare(prior.text);
  if (CLAUSE_VERBS.has(verb) && !(pronoun === 'you' && SHOWS.has(verb))) return true;
  if (!verbLike(units, at - 1) || !subjectWaits(units, at - 1)) return true;
  if (GIVES.has(verb) || SHOWS.has(verb)) return false;
  return opensWithOpener(units, at - 1, pronoun === 'you' && PROMISES.has(verb) && !YOU_ONLY.has(bare(next.text)));
}

/**
 * Whether `units[at]` is "it" or "you" as an object that ends the subject of the auxiliary after it: right after a
 * preposition, or before an auxiliary it is never the subject of ("everything the tool returns to it / is untrusted
 * input", "the token the server hands you / is only good for that one server"). A reader pauses there as at a comma.
 */
function endsSubject(units: readonly TimedWord[], at: number, language: Language): boolean {
  const [prior, word, next] = [units[at - 1], units[at]!, units[at + 1]];
  if (language !== 'en' || next === undefined || PUNCTUATED.test(word.text)) return false;
  const disagrees = DISAGREES.get(bare(word.text));
  const auxiliary = bare(next.text);
  if (disagrees === undefined || !AUXILIARIES.has(auxiliary) || NOT_FINITE.has(auxiliary)) return false;
  if (disagrees.has(auxiliary)) return true;
  return prior !== undefined && !PUNCTUATED.test(prior.text) && PREPOSITIONS.has(bare(prior.text)) && !particleCloses(units, at - 1);
}

/**
 * Nouns that a number after them names: "replica three", "order forty two", "version four point one". So does a word in
 * capitals ("HTTP two"), and a month or another name written with a capital inside a sentence a date or what it names
 * ("March twenty twenty five", "Python three"). Where an article starts the noun's phrase the number counts what comes
 * next instead: "give each worker three retries", "the model one more chance", "the July twenty twenty-six spec", "the
 * wrong tool five times", "the slow follower two more seconds".
 */
const NAMED = wordSet(`
  replica server node shard follower leader order item ticket user customer step phase stage round turn episode tool
  region zone port room chapter part tier case task trial day week month line row column slot worker client agent model
  request attempt option rule error code status version team group cluster partition entry term epoch message event job
  thread instance container pod machine disk lane topic number account invoice floor gate bucket session window tab
  example level page priority`);
const MONTHS = wordSet('january february march april may june july august september october november december');
const ARTICLES = wordSet('a an the each every any some no all both either neither another my your our their his her its');
/** Words of order before a count, which belong with it: "the top five results", "the last three servers". */
const ORDER_WORDS = wordSet('next last other same top past previous remaining following final');

/** Whether `units[at]` is a word of a number: a number word or digits, or "point" or "oh" inside one ("two point oh", "four oh one"). */
function numberWord(units: readonly TimedWord[], at: number): boolean {
  const word = units[at];
  if (word === undefined) return false;
  if (isNumber(word)) return true;
  const [prior, next] = [units[at - 1], units[at + 1]];
  const text = bare(word.text);
  if ((text !== 'point' && text !== 'oh') || prior === undefined || PUNCTUATED.test(prior.text)) return false;
  if (text === 'oh' && bare(prior.text) === 'point') return numberWord(units, at - 1);
  return isNumber(prior) && !PUNCTUATED.test(word.text) && next !== undefined && (isNumber(next) || (text === 'point' && bare(next.text) === 'oh'));
}

/** Whether `units[at]` names what a number after it is (`NAMED`). */
function names(units: readonly TimedWord[], at: number): boolean {
  const word = units[at];
  if (word === undefined || PUNCTUATED.test(word.text)) return false;
  const text = bare(word.text);
  const capitals = /^\p{Lu}\p{Lu}/u.test(word.text) || (/^\p{Lu}/u.test(word.text) && (at > 0 || MONTHS.has(text)));
  if (!NAMED.has(text) && !capitals) return false;
  // The word before it, or the one before that past an adjective or a noun ("the wrong tool"). Not further: a verb in no
  // form of `verbLike` would take the subject's article for the noun's ("the server saw / version four point one"). The
  // word before the noun needs no test for a verb: were the one before it an article, `verbLike` would take it for none.
  const prior = units[at - 1];
  const adjective = prior !== undefined && nounWord(prior) && !closed(prior);
  const article = units[adjective ? at - 2 : at - 1];
  return article === undefined || PUNCTUATED.test(article.text) || !ARTICLES.has(bare(article.text));
}

/**
 * Whether the number that `units[at]` ends ends a name (`names`), so that it does not count or name what comes after
 * it: "replica three / timed out", "order forty two / never reached", "the spec from March twenty twenty five / drops
 * batching".
 */
function endsName(units: readonly TimedWord[], at: number): boolean {
  let first = at;
  while (first > 0 && !PUNCTUATED.test(units[first - 1]!.text) && numberWord(units, first - 1)) first--;
  return names(units, first - 1);
}

/** A name in capitals, perhaps plural or with a hyphen: "API", "APIs", "MCP", "JSON-RPC". */
const ACRONYM = /^\p{Lu}{2,}[\p{Lu}\p{N}]*(?:-\p{Lu}[\p{Lu}\p{N}]*)*s?$/u;
/** Verbs that take the -ing form of another as their object: "a revoked token stops working". */
const CATENATIVES = wordSet(`
  stop stops stopped stopping keep keeps kept keeping start starts started starting begin begins began begun finish finishes
  finished avoid avoids avoided quit quits resume resumes resumed continue continues continued`);

/** Whether `units[at]` starts a count of how often that units of time make: "as many as five days a week", "as few as two nights per month". */
function countOfTime(units: readonly TimedWord[], at: number): boolean {
  const word = (k: number): string => bare(units[at + k]?.text ?? '');
  if (word(0) !== 'as' || (word(1) !== 'many' && word(1) !== 'few') || word(2) !== 'as') return false;
  let k = 3;
  while (units[at + k] !== undefined && (isNumber(units[at + k]!) || DETERMINERS.has(word(k)))) k++;
  return k > 3 && UNITS_OF_TIME.has(word(k)) && PER.has(word(k + 1)) && UNITS_OF_TIME.has(word(k + 2));
}

/**
 * Prepositions that say when, also before a count of how often ("fails / on as many as three nights a week", "runs / over
 * as many as three weekends a month"), each with the verbs that take it as their particle there instead, in the forms
 * that `verbLike` reads as verbs ("falls over / as many as three nights a week", "they log in", "logged on").
 */
const WHEN_PREPOSITIONS = new Map<string, ReadonlySet<string>>([
  ['on', wordSet('log logs logged turn turns turned switch switches switched come comes came go goes went kick kicks kicked sign signs signed power powers powered')],
  ['over', wordSet('fall falls fell fail fails failed roll rolls rolled tip tips tipped blow blows blew turn turns turned hand hands handed take takes took flip flips flipped switch switches switched cut cuts')],
  ['in', wordSet(`
    log logs logged sign signs signed check checks checked kick kicks kicked come comes came plug plugs plugged opt opts opted
    drop drops dropped cut cuts phase phases phased give gives gave break breaks broke fill fills filled join joins joined
    step steps stepped move moves moved settle settles settled lock locks locked tune tunes tuned dial dials dialed zoom zooms
    zoomed turn turns turned hand hands handed set sets ease eases eased`)],
  ['across', new Set()],
  ['through', new Set()],
  ['around', new Set()],
  ['along', new Set()],
]);

/**
 * Whether `units[at]`, "as", "so" or "yet", starts an amount of what follows with the word of quantity after it, which
 * is the object of a preposition before them: "as many as five servers", "as little as one millisecond", "as many
 * servers as", "so many tools", "so much memory", "yet another password", "as little as two seconds per request", "as
 * little as ten minutes a day". "As long as its lease is valid", "as much as it can", "so much that", "so many times", "as
 * many as five times" and "as many as five days a week" say how long, how much or how often a verb does what it does
 * instead.
 */
function amount(units: readonly TimedWord[], at: number): boolean {
  const word = (k: number): string => bare(units[at + k]?.text ?? '');
  const noun = (k: number): boolean => units[at + k] !== undefined && !closed(units[at + k]!) && !TIME_NOUNS.has(word(k));
  // A comma after the word of quantity ends what it says: "falls behind so much, / requests start to time out".
  if (PUNCTUATED.test(units[at + 1]?.text ?? '')) return false;
  if (word(0) === 'as' && AMOUNTS.has(word(1))) {
    // "As many as five", "as much as a gigabyte", "as little as two seconds per request", but not a count of how often,
    // "as many as five times", "as many as five days a week"; "as many servers as", "as many cache servers as".
    if (word(2) === 'as') {
      let k = 3;
      while (units[at + k] !== undefined && (isNumber(units[at + k]!) || DETERMINERS.has(word(k)))) k++;
      return k > 3 && word(k) !== 'times' && !countOfTime(units, at);
    }
    return noun(2) && (word(3) === 'as' || (noun(3) && word(4) === 'as'));
  }
  if (word(0) === 'so') return AMOUNTS.has(word(1)) && noun(2);
  return word(0) === 'yet' && (word(1) === 'another' || word(1) === 'more') && noun(2);
}

/**
 * Where `units[at]`, a preposition, may end a relative clause, its object the noun the clause is about: the index of that
 * noun, or -1. The subject of the verb before the preposition, a personal pronoun or a noun that a determiner opens, comes
 * right after a noun ("every server / it talks to", "the tool / the model asked for", "the logs / the agents send to"),
 * not at the start of a clause ("the data flowed to").
 */
function relativeHead(units: readonly TimedWord[], at: number): number {
  let k = at - 2;
  if (k >= 0 && PERSONAL.has(bare(units[k]!.text))) k--;
  else {
    while (k >= 0 && nounWord(units[k]!) && !DETERMINERS.has(bare(units[k]!.text))) k--;
    if (k < 0 || !DETERMINERS.has(bare(units[k]!.text))) return -1;
    k--;
  }
  const noun = units[k];
  return noun !== undefined && !PUNCTUATED.test(noun.text) && !closed(noun) && !verbLike(units, k) ? k : -1;
}

/**
 * Whether the noun `units[noun]`, with the words and the determiner before it, opens the clause `units[at]` is in, past
 * its lead-ins and the conjunction that opens it: the clause's subject, which a relative clause about it leaves waiting
 * for its verb ("The tool the team built / for and with its users ships", "When the data it copies / to and from the
 * disks / is too large"), or words that only seemed to be a noun with such a clause ("Every night it copies / to and
 * between the regions", "In practice the traffic flows / within and across regions").
 */
function opensClause(units: readonly TimedWord[], noun: number, at: number): boolean {
  let k = noun;
  while (k > 0 && nounWord(units[k - 1]!) && !DETERMINERS.has(bare(units[k - 1]!.text))) k--;
  if (k > 0 && DETERMINERS.has(bare(units[k - 1]!.text))) k--;
  let start = clauseStart(units, at);
  while (start < at && (LEAD_INS.has(bare(units[start]!.text)) || SUBORDINATORS.has(bare(units[start]!.text)))) start++;
  return k <= start;
}

/** Nouns of time that a determiner after a verb makes a phrase of when or how often with: "every morning", "most nights". */
const WHEN_NOUNS = new Set([...TIME_NOUNS, ...wordSet('moments hours days nights weeks months years second seconds minutes morning mornings evening evenings afternoon afternoons weekend weekends')]);
/** Words between a determiner and a noun of time: "every few minutes", "every single day", "every other week", "the whole time". */
const TIME_MODIFIERS = wordSet('few single other whole');
/** Words that a determiner makes a phrase of how much with at the end of a clause: "the servers we use the most", "it serves a lot". */
const DEGREE_ENDS = wordSet('most least lot bit little while');

/**
 * Whether the determiner `units[w]` opens a phrase that says when, how often or how much, which is no object of the verb
 * before it: "every morning", "most nights", "every few minutes", "every two hours", "all the time", and at the end of a
 * clause "the most", "a lot" (not "the most traffic", "a lot of data").
 */
function adverbialAt(units: readonly TimedWord[], w: number): boolean {
  const word = (k: number): string => bare(units[w + k]?.text ?? '');
  if (!DETERMINERS.has(word(0))) return false;
  let k = 1;
  if (word(0) === 'all' && DETERMINERS.has(word(1))) k = 2;
  while (units[w + k] !== undefined && (TIME_MODIFIERS.has(word(k)) || isNumber(units[w + k]!))) k++;
  if (WHEN_NOUNS.has(word(k))) return true;
  if (!DEGREE_ENDS.has(word(1))) return false;
  const after = units[w + 2];
  return after === undefined || PUNCTUATED.test(units[w + 1]!.text) || (word(2) !== 'of' && closed(after));
}

/** Words that may stand between a subject or an auxiliary and its verb: "it still merges", "you will never see". */
const BETWEEN = wordSet('not never still also only just even already always often');
/** Words that start a clause about the noun before them. */
const RELATIVE_WORDS = wordSet('which who whom whose where');

/**
 * Whether the clause that goes on from `units[from]` ends on a preposition with no object after it, or only a time: the
 * end of a clause about a noun before it ("the regions / we keep the backups in", "the zones / the team keeps its data in
 * every day").
 */
function endsOnPreposition(units: readonly TimedWord[], from: number): boolean {
  let end = from;
  while (end + 1 < units.length && !PUNCTUATED.test(units[end]!.text) && !CONJUNCTIONS.has(bare(units[end + 1]!.text))) end++;
  const time = end - 2 >= from && DETERMINERS.has(bare(units[end - 1]!.text)) && TIME_NOUNS.has(bare(units[end]!.text));
  return PREPOSITIONS.has(bare(units[time ? end - 2 : end]!.text));
}

/**
 * Whether a clause starts within a few words from `units[from]`, before any punctuation, conjunction or relative pronoun:
 * a subject, a pronoun or a noun a determiner opens, then its verb with an object after it, or an auxiliary and a verb
 * ("and at the end / it merges all the lists", "and by the end / you will see the duplicate", "and with that one tool /
 * the agent can finish the task", "and without it / nothing else will work"). A clause about the noun before it has no
 * object after its verb, only a phrase that says when, how often or how much (`adverbialAt`): "across the regions it
 * serves every day", "to and from the regions / it serves every morning", "the servers we use the most"; where its
 * subject, a pronoun, a noun a determiner opens or a noun alone, comes right after that noun, none also where an auxiliary
 * comes first: "across the regions it can reach", "to and from the zones / the team has used", "the nodes users can see";
 * or it ends on a preposition (`endsOnPreposition`): "to and from the regions / we keep the backups in". Nor is a clause
 * of time, or one that "that" opens after a noun, the sentence's own: "to and from the disk / each time it runs a job",
 * "to and from the servers / that can reach the cache". After two prepositions that share their object (`shared`), any
 * clause right after a noun is about it: "to and from the machines / we call the workers".
 */
function clauseAfter(units: readonly TimedWord[], from: number, shared = false): boolean {
  for (let k = from; k < Math.min(units.length, from + 6); k++) {
    if (k > from && PUNCTUATED.test(units[k - 1]!.text)) return false;
    const text = bare(units[k]!.text);
    if (CONJUNCTIONS.has(text) || RELATIVE_WORDS.has(text)) return false;
    // A phrase of time that a preposition has for its object is no clause of time: "and at the end of the day / it merges".
    const ofTime = timeClause(units, k) && !PREPOSITIONS.has(bare(units[k - 1]?.text ?? ''));
    if (k > from && (ofTime || (text === 'that' && nounWord(units[k - 1]!) && !closed(units[k - 1]!)))) return false;
    // A noun with no determiner right after another and before an auxiliary is its subject: "the nodes / users can see".
    const bareSubject = k > from && nounWord(units[k]!) && !closed(units[k]!) && nounWord(units[k - 1]!) && !closed(units[k - 1]!) && AUXILIARIES.has(bare(units[k + 1]?.text ?? ''));
    const subjectEnd = SUBJECTS.has(text) || bareSubject ? k + 1 : INDEFINITES.has(text) ? (bare(units[k + 1]?.text ?? '') === 'else' ? k + 2 : k + 1) : DETERMINERS.has(text) ? k + 2 : -1;
    if (subjectEnd < 0) continue;
    if (shared && nounWord(units[k - 1]!) && !closed(units[k - 1]!)) continue;
    let v = subjectEnd;
    while (units[v] !== undefined && !PUNCTUATED.test(units[v - 1]!.text) && BETWEEN.has(bare(units[v]!.text))) v++;
    const verb = units[v];
    if (verb === undefined || PUNCTUATED.test(units[v - 1]!.text)) continue;
    const auxiliary = AUXILIARIES.has(bare(verb.text));
    // A word before an auxiliary is no verb but the auxiliary's subject: "the nodes users / can see".
    if (!auxiliary && AUXILIARIES.has(bare(units[v + 1]?.text ?? ''))) continue;
    // A verb after an adverb ("it still merges"), which `verbLike` takes for what the adverb qualifies.
    const form = v > subjectEnd && !closed(verb) && /(?<![su'])s$|ed$/u.test(bare(verb.text));
    if (!auxiliary && !verbLike(units, v) && !form) continue;
    let w = v + 1;
    while (units[w] !== undefined && !PUNCTUATED.test(units[w - 1]!.text) && (AUXILIARIES.has(bare(units[w]!.text)) || BETWEEN.has(bare(units[w]!.text)))) w++;
    const object = units[w];
    if (object === undefined || PUNCTUATED.test(units[w - 1]!.text)) continue;
    const word = bare(object.text);
    const time = adverbialAt(units, w);
    if ((DETERMINERS.has(word) && !time) || OBJECTS.has(word)) {
      if (endsOnPreposition(units, w)) continue;
      return true;
    }
    if ((!auxiliary && w === v + 1) || closed(object)) continue;
    // A pronoun or a noun right after a noun with an auxiliary after it is as often the subject of a clause about that
    // noun, whose verb has no object: "across the regions it can reach", "the zones the team has used", but "and by the
    // end / you will see the duplicate".
    if (!(PERSONAL.has(text) || DETERMINERS.has(text) || bareSubject) || k === 0 || !nounWord(units[k - 1]!) || closed(units[k - 1]!)) {
      if (endsOnPreposition(units, w)) continue;
      return true;
    }
    const next = bare(units[w + 1]?.text ?? '');
    if (!PUNCTUATED.test(object.text) && ((DETERMINERS.has(next) && !adverbialAt(units, w + 1)) || OBJECTS.has(next)) && !endsOnPreposition(units, w)) return true;
  }
  return false;
}

/**
 * Whether `units[at]`, a preposition, is the particle of the verb before it instead: no object follows it, because a
 * conjunction or another preposition comes next ("the host passes the result along / as if it were", "the order the user
 * asked about / in message one", "walk on / to the next one"), the pronoun that starts the sentence's own clause does
 * (`particleCloses`), or the adverb its verb takes ("sign in again"). A cue does not start with one ("sign / in again");
 * it may end on one, unless that adverb comes next.
 *
 * Its object does follow where the two prepositions make one ("along with every request", "in between the two calls"),
 * where "and" or "or" joins it to another preposition into one: where it can be no verb's particle ("to and from the
 * database", "with and without a cache", "The tool the team built / for and with its users"), unless it ends a relative
 * clause, whose object is the noun before it, and what follows shows that it does: what "from" opens as an adverb ("the
 * team the agent reports to / and from then on"), the same preposition again ("the team you report to / or to whoever
 * is on call"), or, where the clause is about no subject that waits for its verb, a clause after the second one's phrase
 * ("the host checks every server it talks to / and at the end it merges"; `clauseAfter`), which after two that share
 * their object (`SHARED_PAIRS`) no noun before it can be about, unless a free relative is the second one's object ("the
 * team it reads from / or to whoever is on call it merges"); and in the pairs of `JOINED_PREPOSITIONS`
 * ("in and out of the conversation", "over and over"), not before what "from" opens as an adverb ("from then on"); where an amount of what follows comes first (`amount`: "across as many as
 * five servers", "with so many tools", "for yet another password"), where "as", "so" or "yet" says how much or how long
 * and it is no particle of a verb right before it (not "holds on / as long as", "falls behind / so much that"), nor one
 * that says when before a count of how often, unless its verb takes it as its particle (`WHEN_PREPOSITIONS`: "fails / on
 * as many as three nights a week", but "falls over / as many as three nights a week"), and where
 * the adverb is its object or qualifies it: only a preposition that can be a verb's particle takes one ("logs in now", not
 * "from now on"), or one right after a verb whose object it has lost ("the server the agent talks to now / has to sign
 * in"), and "too" not before what it qualifies ("to too many servers").
 */
function particle(units: readonly TimedWord[], at: number): boolean {
  const word = units[at];
  if (word === undefined || !PREPOSITIONS.has(bare(word.text))) return false;
  const [next, then] = [units[at + 1], units[at + 2]];
  if (next === undefined) return false;
  const [preposition, text, following] = [bare(word.text), bare(next.text), bare(then?.text ?? '')];
  if (PREPOSITIONS.has(text)) return !OF_QUANTITY.has(text) && !BEFORE_A_PREPOSITION.has(preposition) && !COMPOUND_PREPOSITIONS.has(`${preposition} ${text}`);
  if (PARTICLE_ADVERBS.has(text)) {
    const verbs = PARTICLES.has(preposition) || (verbLike(units, at - 1) && !(text === 'now' && following === 'on'));
    return verbs && (text !== 'too' || PUNCTUATED.test(next.text) || then === undefined || listed(OPENS_PHRASE, then, 'en'));
  }
  if (AFTER_PARTICLE.has(text)) {
    if ((text === 'and' || text === 'or') && (PREPOSITIONS.has(following) || PARTICLES.has(following))) {
      const adverb = following === 'from' && [2, 3].some((n) => FROM_PHRASES.has(units.slice(at + 3, at + 3 + n).map((unit) => bare(unit.text)).join(' ')));
      if (JOINED_PREPOSITIONS.has(`${preposition} ${following}`)) return false;
      if (PARTICLES.has(preposition)) return true;
      const noun = relativeHead(units, at);
      if (noun < 0) return false;
      if (adverb || following === preposition) return true;
      const object = bare(units[at + 3]?.text ?? '');
      const shared = SHARED_PAIRS.has(`${preposition} ${following}`) && !FREE_RELATIVES.has(object);
      return !opensClause(units, noun, at) && clauseAfter(units, at + 3, shared);
    }
    if (!DEGREE.has(following) || (text !== 'as' && text !== 'so' && text !== 'yet')) return true;
    // "Behind" after its verb takes an amount as a measure: "falls behind / as much as two seconds".
    if (preposition !== 'behind' && amount(units, at + 1)) return false;
    // "Passes the result along / as more servers join"; "holds on / as long as its lease is valid", "falls behind / so much".
    if (text === 'as' && bare(units[at + 3]?.text ?? '') !== 'as') return true;
    const when = WHEN_PREPOSITIONS.get(preposition);
    if (when !== undefined && countOfTime(units, at + 1) && !when.has(bare(units[at - 1]?.text ?? ''))) return false;
    return PARTICLES.has(preposition) && verbLike(units, at - 1);
  }
  return subjectOf(units, at + 1, 'en');
}

/**
 * Words between two numbers that make them a range: "twenty to fifty", "between two and five", "one in ten", and "or"
 * before a number of one word ("three or four"); before more ("three of four or seventy five percent") it may start
 * another way of saying the same.
 */
const RANGES = wordSet('to or and in');
/**
 * Words a comparison holds between two "as", which leans on the second: "as little as", "as long as", "as soon as", "as
 * well as", "as good as". Not every word: "treat it as data / as soon as it arrives" holds no comparison.
 */
const COMPARED = new Set([...DEGREE, ...wordSet('soon well often early late fast quickly slow slowly good bad simple easy hard cheap high low big small short')]);

/**
 * Whether `units[at - 1]` leans on `units[at]` without being in `LEANS_ON_NEXT`: a subject on its auxiliary
 * (`SUBJECTS`), and a pronoun right after a noun, the subject of a clause about it, on its verb ("the headroom you /
 * kept", "the regions it / serves"), a quantity on its "of" or on what it counts, "instead" on its "of" (`LEANS_ON_OF`, `NUMBERS`), a word of
 * a number on the next ("forty / two", "two point / oh") and a number on the word that makes it a range with another
 * ("twenty / to fifty"), a name or a word of order on its number ("replica / three", "the top / five results"), a word in
 * lower case on a name in capitals after it ("some model / APIs", "a remote / MCP server"), a verb on the -ing form it
 * takes ("stops / working"), the word of a comparison between two "as" on the second (`COMPARED`: "in as little / as one
 * millisecond", "holds on as long / as its lease"), and "too" on what it qualifies ("for too / long", "too / many
 * times"), unless that opens a phrase: "the model too / and lets it try again" says "as well".
 */
function leansOn(units: readonly TimedWord[], at: number, language: Language): boolean {
  const [before, after] = [units[at - 1]!, units[at]!];
  if (language !== 'en' || PUNCTUATED.test(before.text)) return false;
  if (subjectOf(units, at - 1, language)) return true;
  const noun = units[at - 2];
  if (PERSONAL.has(bare(before.text)) && noun !== undefined && !PUNCTUATED.test(noun.text) && !closed(noun) && !verbLike(units, at - 2) && verbLike(units, at)) return true;
  if (bare(before.text) === 'too') return !listed(OPENS_PHRASE, after, language);
  if (bare(after.text) === 'as' && COMPARED.has(bare(before.text)) && bare(units[at - 2]?.text ?? '') === 'as') return true;
  if (bare(after.text) === 'of') return LEANS_ON_OF.has(bare(before.text)) || numberWord(units, at - 1);
  if (numberWord(units, at)) return numberWord(units, at - 1) || names(units, at - 1) || ORDER_WORDS.has(bare(before.text));
  if (numberWord(units, at - 1)) {
    const then = units[at + 1];
    const range = RANGES.has(bare(after.text)) && then !== undefined && isNumber(then) && (bare(after.text) !== 'or' || !numberWord(units, at + 2));
    if (range) return true;
    return !endsName(units, at - 1) && !listed(OPENS_PHRASE, after, language);
  }
  const capitals = after.text.replace(/[^\p{L}\p{N}-]/gu, '');
  if (ACRONYM.test(capitals) && /^\p{Ll}/u.test(before.text) && !closed(before) && !verbLike(units, at - 1)) return true;
  return CATENATIVES.has(bare(before.text)) && /\p{L}{3}ing$/u.test(bare(after.text)) && !closed(after) && !INDEFINITES.has(bare(after.text));
}

/** Words that can follow a noun without being part of it: "your server / locally", "the call / back", "the host / again". */
const AFTER_A_NOUN = new Set([...PARTICLES, ...PARTICLE_ADVERBS, ...wordSet('here then once twice later today together')]);

/**
 * Whether `units[at - 1]` and `units[at]` are two words of a noun phrase that a determiner opens: "your exact / match
 * grader", "on the same / machine,", "a tool / execution error", "each tool's / name". Between the determiner and the
 * cut stand only words of no closed list that are not in a verb's form, and the word after the cut is one too, and no
 * adverb that a noun can end before ("your server / locally", "the call / back"). A verb's form after the cut ends the
 * noun phrase instead ("the host / creates").
 */
function insideNounPhrase(units: readonly TimedWord[], at: number): boolean {
  const after = units[at]!;
  const text = bare(after.text);
  if (closed(after) || verbLike(units, at) || AFTER_A_NOUN.has(text) || /\p{L}ly$/u.test(text)) return false;
  // A word with a mark after it may be one of them: a quote or a bracket does not end the phrase ("the "fast" / cache"),
  // and a cut after a comma costs nothing anyway.
  for (let k = at - 1; k >= 0; k--) {
    const word = units[k]!;
    // Right before the cut, the determiner breaks the phrase it opens as it is (`OPENS_PHRASE`, `LEANS_ON_NEXT`).
    if (DETERMINERS.has(bare(word.text))) return true;
    if (closed(word) || verbLike(units, k)) return false;
  }
  return false;
}

/** The most words a phrase set off by commas holds (`opensAside`). */
const MAX_ASIDE_WORDS = 5;

/**
 * Whether `units[at]`, after a comma, starts a short phrase set off by commas that belongs with the noun before it: an
 * apposition ("This time the content, / a list of blocks, says booked", "MCP, / the Model Context Protocol, is one open
 * standard") or an example ("before a risky call, / like a refund, it asks you first"). It starts with "like", or with a
 * determiner and holds no verb ("the server checks it,", "the host retried," are clauses), and the sentence goes on
 * after its closing comma.
 */
function opensAside(units: readonly TimedWord[], at: number): boolean {
  const first = bare(units[at]!.text);
  if (first !== 'like' && (!DETERMINERS.has(first) || first === 'that')) return false;
  for (let k = at; k < Math.min(units.length - 1, at + MAX_ASIDE_WORDS); k++) {
    const word = units[k]!;
    const text = bare(word.text);
    // verbLike takes no word with a mark after it; a past form there is a verb all the same ("the host retried,").
    const past = (IRREGULAR_VERBS.has(text) || /ed$/u.test(text)) && !DETERMINERS.has(bare(units[k - 1]!.text));
    if (k > at && (AUXILIARIES.has(text) || verbLike(units, k) || past)) return false;
    if (/,$/u.test(word.text)) return true;
    if (PUNCTUATED.test(word.text)) return false;
  }
  return false;
}

/**
 * What a sentence cut into cues costs: the lower, the more naturally it reads. A cut at the end of a clause is best,
 * and so is one where an object ends the subject of what follows (`endsSubject`); then one where a phrase begins or
 * ends, as at a comma that opens a phrase set off by commas, which belongs with the noun before it (`opensAside`); then
 * one between two other words; a cue that ends on a word leaning on the next one, or starts with one leaning on the one
 * before, breaks a phrase in two, and so does one that ends inside a noun phrase before its noun is over
 * (`insideNounPhrase`: "your exact / match grader"); of those, one inside a comparison before its second "as" breaks the
 * most (`opensComparison`: "for as / long as"). A lone word reads badly, and so does a scrap of a clause on its
 * own: in English a cue of one or two words that starts or ends inside a clause ("spread / their data.", "Every write /
 * to a replicated database"; in Hindi and Telugu the verb comes last, and a cue of a verb and its auxiliary, "भेजता
 * है।", is a phrase of its own), or a clause cut so that one or two of its words stand apart from the rest ("nothing; it
 * replies / with a tool call"), one word worst of all ("a code comes / back, and"). A colon or a semicolon ends a
 * statement more firmly than a comma, so a cue that runs on past one into the middle of a clause, or for only one or two
 * words of what it brings, costs a little more ("never reach your handler: the SDK returns / an error result", "in the
 * same order: strict, / good for regression tests", "Which step broke: the model, / the tool, or its arguments?"). So
 * does a cue said so quickly that it is gone before it can be read ("Run it, / read the tool call"). Each cue costs a
 * little, so that a sentence is cut into more cues than it needs only to avoid a bad cut, and so do cues of very
 * different lengths.
 */
const COST = {cue: 2, clause: 0, phrase: 2, other: 5, broken: 12, comparison: 13, lone: 6, fragment: 4, stranded: 4, runOn: 1, short: 4, uneven: 1 / 300} as const;

/**
 * Whether a cue that ends before `units[at]` leaves the first "as" of a comparison at its end, or the preposition the
 * comparison is the object of: "for as / long as its followers", "for / as long as its followers". Of the cuts that
 * break a phrase, these break the most: one before the second "as" leaves a clause to start the next cue ("for as long /
 * as its followers keep answering").
 */
function opensComparison(units: readonly TimedWord[], at: number): boolean {
  const word = (k: number): string => bare(units[at + k]?.text ?? '');
  if (word(-1) === 'as') return COMPARED.has(word(0)) && word(1) === 'as';
  return PREPOSITIONS.has(word(-1)) && word(0) === 'as' && COMPARED.has(word(1)) && word(2) === 'as';
}

/** What it costs to end a cue before `units[at]`. */
function cutCost(units: readonly TimedWord[], at: number, language: Language): number {
  const [before, after] = [units[at - 1]!, units[at]!];
  // A comma before a phrase set off by commas ends no clause: the phrase belongs with the noun before it.
  if (language === 'en' && /,$/u.test(before.text) && opensAside(units, at)) return COST.phrase;
  if (CLAUSE_END.test(before.text) || endsSubject(units, at - 1, language)) return COST.clause;
  // A verb's particle ends its phrase instead of opening one (`particle`).
  const particleBefore = language === 'en' && particle(units, at - 1) && !PARTICLE_ADVERBS.has(bare(after.text));
  const opener = listed(OPENS_PHRASE, before, language) && !particleBefore;
  const breaks = language === 'en' && (particle(units, at) || insideNounPhrase(units, at));
  if (opener || listed(LEANS_ON_NEXT, before, language) || listed(LEANS_ON_PREVIOUS, after, language) || breaks || leansOn(units, at, language)) {
    return language === 'en' && opensComparison(units, at) ? COST.comparison : COST.broken;
  }
  const clause = language === 'en' && TAKE_A_CLAUSE.has(bare(before.text)) && !OBJECTS.has(bare(after.text));
  const opens = clause || listed(OPENS_PHRASE, after, language) || subjectOf(units, at, language) || (language === 'en' && QUALIFIERS.has(bare(after.text)));
  return opens || particleBefore || listed(LEANS_ON_PREVIOUS, before, language) ? COST.phrase : COST.other;
}

/**
 * One sentence as cues: the whole sentence when it fits in one, and otherwise cut where a reader would pause (`COST`),
 * into as few cues as it fits in or up to two more, whichever reads best: a sentence whose clauses only fit a line
 * each may need two more ("You sign in and approve, / a code comes back, / and the client trades it, / ..."). A cue
 * holds at most `MAX_CUE_CHARS` characters and is said within `MAX_CUE_SECONDS`, unless it is a single word longer
 * than that.
 */
function cutSentence(units: readonly TimedWord[], language: Language): TimedWord[][] {
  const n = units.length;
  // Characters of units [from, to) with the spaces between them: before[to] - before[from] - 1.
  const before = [0];
  for (const unit of units) before.push(before[before.length - 1]! + Array.from(unit.text).length + 1);
  const length = (from: number, to: number): number => before[to]! - before[from]! - 1;
  const fits = (from: number, to: number): boolean => to - from === 1 || (length(from, to) <= MAX_CUE_CHARS && units[to - 1]!.end - units[from]!.start <= MAX_CUE_SECONDS);
  if (fits(0, n)) return [[...units]];

  const endsClause = (at: number): boolean => CLAUSE_END.test(units[at]!.text);
  /** What the cue of units [from, to) costs in a sentence cut into `count` cues, apart from the cut before it. */
  const cueCost = (from: number, to: number, count: number): number => {
    let cost = COST.cue + COST.uneven * (length(from, to) - (length(0, n) - (count - 1)) / count) ** 2;
    if (to - from === 1) cost += COST.lone;
    const midClause = to < n && !endsClause(to - 1);
    if (language === 'en' && to - from <= 2 && (midClause || (from > 0 && !endsClause(from - 1)))) cost += COST.fragment;
    // A clause cut so that one or two of its words stand at the end of this cue ("nothing; it replies / with a tool
    // call") or at the start of the next ("on the same / machine, the CPU", "copies that survive / a crash, and").
    if (midClause && [to - 2, to - 3].some((at) => at >= from && endsClause(at))) cost += COST.stranded;
    if (midClause && [to, to + 1].some((at) => at < n - 1 && endsClause(at))) cost += COST.stranded;
    // One word alone is the worst of those scraps ("a code comes / back, and the client").
    if (midClause && to < n - 1 && endsClause(to)) cost += COST.stranded;
    // A cue that runs on past a colon or a semicolon into the middle of a clause ("never reach your handler: the SDK
    // returns / an error result"), or for one or two words of what it brings ("or an SSE stream: progress, / then the
    // result").
    let colon = -1;
    for (let at = from; at < to - 1; at++) if (ENDS_STATEMENT.test(units[at]!.text)) colon = at;
    if (colon >= 0 && (midClause || (to < n && to - 1 - colon <= 2))) cost += COST.runOn;
    // An English cue up for less than MIN_CUE_SECONDS before the next one of its sentence comes up flashes past ("Run
    // it, / read the tool call"). The voice's pauses lengthen a cue that ends a clause, so this is mostly the estimate's.
    if (language === 'en' && to < n && units[to]!.start - units[from]!.start < MIN_CUE_SECONDS) cost += COST.short;
    return cost;
  };

  // The fewest cues the sentence fits in: as many words in each as fit, in turn.
  let fewest = 0;
  for (let from = 0; from < n; fewest++) {
    let to = from + 1;
    while (to < n && fits(from, to + 1)) to++;
    from = to;
  }
  let best: {cost: number; starts: number[]} | null = null;
  for (let count = fewest; count <= Math.min(n, fewest + 2); count++) {
    // cost[m][to]: the least the first `to` units cost as m cues; start[m][to]: where the last of those cues starts.
    const cost = Array.from({length: count + 1}, () => new Array<number>(n + 1).fill(Infinity));
    const start = Array.from({length: count + 1}, () => new Array<number>(n + 1).fill(0));
    cost[0]![0] = 0;
    for (let m = 1; m <= count; m++) {
      for (let to = m; to <= n; to++) {
        for (let from = m - 1; from < to; from++) {
          if (cost[m - 1]![from] === Infinity || !fits(from, to)) continue;
          const total = cost[m - 1]![from]! + cueCost(from, to, count) + (from > 0 ? cutCost(units, from, language) : 0);
          if (total < cost[m]![to]!) {
            cost[m]![to] = total;
            start[m]![to] = from;
          }
        }
      }
    }
    // On a tie, fewer cues.
    if (cost[count]![n] === Infinity || (best && cost[count]![n]! >= best.cost)) continue;
    const starts: number[] = [];
    for (let m = count, to = n; m > 0; to = start[m]![to]!, m--) starts.unshift(start[m]![to]!);
    best = {cost: cost[count]![n]!, starts};
  }
  const starts = best!.starts;
  return starts.map((from, index) => units.slice(from, starts[index + 1] ?? n));
}

/** A pause at least this long is one between words, not the silence of a stop consonant inside a word. */
const MIN_PAUSE_SECONDS = 0.08;
/** Pauses this close together are one: a click or a breath between them is not the voice coming back. */
const PAUSE_GAP_SECONDS = 0.04;
/** How much later than the alignment says a word starts its voice may come back and still be waited for. */
const LATE_VOICE_SECONDS = 0.15;

/**
 * When the voice is heard saying `first`, the first word of a cue that starts where the narration pauses: as the last
 * pause of the voice track that ends after `after` and before the alignment's time for the word (or a little after
 * it) ends, or at the alignment's time when there is no such pause.
 *
 * The voice model's alignment can put the start of a word that follows a pause up to about half a second after the
 * voice comes back (it stretches the punctuation and the space before it), and now and then a little before. A cue
 * that came up by the alignment would come up late, and the one before it would stay on screen while the next line
 * is already being said. `after` is the start of the word before, or of the cue before when that came up later, so
 * that a cue never comes up on the voice of a word it does not hold.
 */
function heardFrom(first: TimedWord, after: number, pauses: readonly Pause[]): number {
  const ends = pauses.filter((pause) => pause.end - pause.start >= MIN_PAUSE_SECONDS && pause.end > after && pause.end <= first.start + LATE_VOICE_SECONDS).map((pause) => pause.end);
  return ends.length > 0 ? Math.max(...ends) : first.start;
}

/**
 * Group words into subtitle cues: a sentence at a time, cut where a reader would pause when it is too long for one
 * cue (`cutSentence`). A cue reads exactly as the narration was typed. Punctuation typed as a word of its own stays
 * in the cue of its word, as on the burned-in pages (captionWords), so no cue is a lone "।" or "...", but keeps its
 * space: "It works — until", "Reads & writes".
 *
 * A cue comes up when its first word is said: by the alignment, or, given the `pauses` of the voice track, when the
 * voice comes back after the pause before it, for a cue that starts a scene or follows the end of a clause or a
 * sentence (`heardFrom`); one that starts inside running speech keeps the alignment's time. It stays up through the
 * pause after its last word, for up to `HOLD_SECONDS` and at least `MIN_CUE_SECONDS` in all, and until the next cue
 * comes up when less than `MIN_BLANK_SECONDS` would be left between them: the next one takes its place with no blank
 * flash between them, and two cues are never up at once. The last cue stays up no longer than the video:
 * `videoSeconds`, a 59-second Short's unless given.
 */
export function buildCues(timing: VoiceTiming, pauses: readonly Pause[] = [], videoSeconds: number = DURATION_SECONDS): SrtCue[] {
  /** The cues as units of words, with whether each starts where the narration pauses. */
  const pieces: Array<{units: TimedWord[]; atPause: boolean}> = [];
  for (const scene of timing.scenes) {
    let sentence: TimedWord[] = [];
    const flush = (): void => {
      if (sentence.length === 0) return;
      for (const units of cutSentence(sentence, timing.language)) {
        const before = pieces[pieces.length - 1]?.units.at(-1);
        pieces.push({units, atPause: before === undefined || CLAUSE_END.test(before.text) || SENTENCE_END.test(before.text)});
      }
      sentence = [];
    };
    const sceneStart = pieces.length;
    for (const unit of captionWords(scene.words, ' ')) {
      sentence.push(unit);
      if (SENTENCE_END.test(unit.text)) flush();
    }
    flush();
    // A scene always starts after a pause, whatever the one before ended with.
    if (pieces[sceneStart]) pieces[sceneStart]!.atPause = true;
  }

  const joined: Pause[] = [];
  for (const pause of [...pauses].sort((a, b) => a.start - b.start)) {
    const last = joined[joined.length - 1];
    if (last && pause.start - last.end <= PAUSE_GAP_SECONDS) last.end = Math.max(last.end, pause.end);
    else joined.push({start: pause.start, end: pause.end});
  }
  const cues: SrtCue[] = [];
  pieces.forEach(({units, atPause}, index) => {
    const after = Math.max(pieces[index - 1]?.units.at(-1)?.start ?? 0, cues.at(-1)?.start ?? 0);
    const start = atPause ? heardFrom(units[0]!, after, joined) : units[0]!.start;
    cues.push({start, end: units[units.length - 1]!.end, text: units.map((unit) => unit.text).join(' ')});
  });
  // Keep cues readable, up through the pause after them, and never overlapping.
  for (let i = 0; i < cues.length; i++) {
    const cue = cues[i]!;
    const limit = i + 1 < cues.length ? cues[i + 1]!.start : videoSeconds;
    const held = Math.max(cue.end + HOLD_SECONDS, cue.start + MIN_CUE_SECONDS);
    cue.end = Math.min(limit - held < MIN_BLANK_SECONDS ? limit : held, Math.max(limit, cue.start + 0.05));
  }
  return cues;
}

/**
 * The caption track as a SubRip file. Pass the `pauses` of the voice track when it is at hand (`buildCues`), and
 * the length of the video in seconds when it is not a 59-second Short: no cue stays up past the end of its video.
 */
export function buildSrt(timing: VoiceTiming, pauses: readonly Pause[] = [], videoSeconds: number = DURATION_SECONDS): string {
  return srtText(buildCues(timing, pauses, videoSeconds));
}

/** Cues as a SubRip file: numbered from 1 in the order given, each with its times to the millisecond. */
export function srtText(cues: readonly SrtCue[]): string {
  return cues.map((cue, index) => `${index + 1}\n${stamp(cue.start)} --> ${stamp(cue.end)}\n${cue.text}\n`).join('\n');
}
