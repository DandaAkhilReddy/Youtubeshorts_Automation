/**
 * Words no video says or shows, whoever wrote the storyboard: the guard, and
 * the validator that runs it, which is what `validate`, CI, the MCP tools,
 * `produce` and the script writer all go through.
 */
import fs from 'node:fs';
import path from 'node:path';
import {describe, expect, it} from 'vitest';
import {forbiddenWords} from '../../src/core/forbidden';
import {LANGUAGES, type Language} from '../../src/core/languages';
import {storyboardSchema, type Storyboard} from '../../src/core/storyboard';
import {validateStoryboard} from '../../src/core/validate';
import {GUIDE_EXAMPLE_SCENE, GUIDE_EXAMPLE_YOUTUBE, GUIDE_ROAST_NARRATION} from '../../src/llm/guide';
import {inspectStoryboard} from '../../src/pipeline/inspect';

const STORYBOARDS = 'content/storyboards';
const sample = (): Storyboard => storyboardSchema.parse(JSON.parse(fs.readFileSync(path.join(STORYBOARDS, 'load-balancing.json'), 'utf8')));

describe('forbiddenWords', () => {
  it('catches strong profanity, spelled out or masked with symbols or digits', () => {
    expect(forbiddenWords('Bullshit metrics, and wtf is this retry loop')).toEqual(['Bullshit', 'wtf']);
    for (const [text, word] of [
      ['What the f*ck is a load balancer', 'f*ck'],
      ['This design is sh*t', 'sh*t'],
      ['f**k this retry loop', 'f**k'],
      ['Holy sh!t, the cache', 'sh!t'],
      ['What the f***', 'f***'],
      ['A real a$$hole move', 'a$$hole'],
      ['sh1t happens', 'sh1t'],
      ['A real a55hole move', 'a55hole'],
      ['F@#K', 'F@#K'],
    ]) {
      expect(forbiddenWords(text!), text).toEqual([word]);
    }
  });

  it('catches a name or an insult said to the viewer', () => {
    expect(forbiddenWords('You are such an idiot.')).toEqual(['You are such an idiot']);
    expect(forbiddenWords('You absolute clown.')).toEqual(['You absolute clown']);
    expect(forbiddenWords('Listen, you stupid noob.')).toEqual(['you stupid noob']);
    expect(forbiddenWords("Honestly, you're clueless about caching.")).toEqual(["you're clueless"]);
    expect(forbiddenWords('You are so useless at this.')).toEqual(['You are so useless']);
  });

  it('refuses the insults a guard of names has to know, however they are put', () => {
    for (const [text, words] of [
      // To several viewers at once, and with several words before the name.
      ["You're all idiots.", ["You're all idiots"]],
      ['You are all fools for polling.', ['You are all fools']],
      ["You're both idiots.", ["You're both idiots"]],
      ["You're a complete and utter idiot.", ["You're a complete and utter idiot"]],
      // "Fool" and "clown" are names when said to someone, verbs otherwise.
      ['You fool!', ['You fool']],
      ['Listen, you clown, the pager is yours.', ['you clown']],
      ['Only fools skip health checks.', ['Only fools']],
      ['Honestly, only fools deploy on Fridays.', ['only fools']],
      ['What fools!', ['What fools']],
      ["You're the only fool who skips backups.", ['only fool']],
      // Asked, as a question that ends there.
      ['Are you stupid?', ['Are you stupid']],
      ['Are you guys idiots or what?', ['Are you guys idiots']],
      // A condition is no cover for an insulting name, and "unless" hands the insult to whoever does not.
      ['If you are an idiot, this video is for you.', ['you are an idiot']],
      ["Even if you're an idiot, you can learn this.", ["you're an idiot"]],
      ["Unless you're an idiot, you'd use a queue here.", ["you're an idiot"]],
      ["Unless you're stupid, you'd use a queue here.", ["you're stupid"]],
      // Somebody else's opinion of the viewer is no reassurance.
      ["I feel you're an idiot.", ["you're an idiot"]],
      ["I feel like you're an idiot.", ["you're an idiot"]],
      ["I'm afraid you're clueless about caching.", ["you're clueless"]],
      ["We think you're dumb.", ["you're dumb"]],
      ["We feel like you're clueless.", ["you're clueless"]],
      ["They think you're dumb.", ["you're dumb"]],
      // Masked with a "$" or a digit in front, and misspelled.
      ['$#!t happens', ['$#!t']],
      ['5hit happens', ['5hit']],
      ['fuk this', ['fuk']],
      // Telugu written in Latin letters.
      ['Erripooku design', ['Erripooku']],
      ['Ee design oka pooku', ['pooku']],
      ['dengutha ee server ni', ['dengutha']],
    ] as const) {
      expect(forbiddenWords(text), text).toEqual(words);
    }
  });

  it('refuses every form of the Telugu verb in Latin letters, and "erri" before "puku" however it is spelled', () => {
    for (const text of ['dengina', 'dengindi', 'dengichuko', 'denginchuko', 'dengesta', 'dengesthanu', 'dengeyi', 'dengadu', 'dengali', 'dengu', 'denga']) {
      expect(forbiddenWords(text), text).toEqual([text]);
      // The same in a Telugu title, and in a Hindi one: none of them is a Hindi word.
      expect(forbiddenWords(`Ee design ${text} | System Design Telugu`, 'te'), text).toEqual([text]);
      expect(forbiddenWords(`Ye design ${text} | System Design Hindi`, 'hi'), text).toEqual([text]);
    }
    expect(forbiddenWords('nee amma ni dengina')).toEqual(['dengina']);
    for (const text of ['yerripuku', 'yerripooku', 'eripuku', 'erripuku', 'Yerripooku', 'eerripuku', 'errippuku']) {
      expect(forbiddenWords(`Ee design ${text}`), text).toEqual([text]);
    }
    // "pooku", with its long vowel, after anything, as "పూకు" is refused in Telugu script ("పిచ్చిపూకు", "నీపూకు").
    for (const text of ['pichipooku', 'picchipooku', 'neepooku', 'Pichipooku', 'pichipuuku']) {
      for (const language of [undefined, ...LANGUAGES]) expect(forbiddenWords(`Ee design ${text}`, language), `${language}: ${text}`).toEqual([text]);
    }
    // As in Telugu script, where they always were.
    expect(forbiddenWords('దెంగిన, దెంగెయ్, దెంగేస్తా, దెంగించుకో, యెర్రిపూకు')).toEqual(['దెంగిన', 'దెంగెయ్', 'దెంగేస్తా', 'దెంగించుకో', 'యెర్రిపూకు']);
  });

  it('decides the forms that are everyday Hindi too, "will give", by the language the text is in', () => {
    // Hindi text, or text whose language is not given, may be Hindi: "samjha denge", "sikha dengi", "bata dengey".
    for (const text of ['Load Balancing 59 second mein samjha denge', 'Sharding ki trick aaj sikha dengi', 'Aaj hum samjha dengey ki cache kaise kaam karta hai']) {
      expect(forbiddenWords(text, 'hi'), text).toEqual([]);
      expect(forbiddenWords(text), text).toEqual([]);
    }
    // Spelled "dengee", "dengein" or "dengay", they pass in Hindi text, which the validator says a field is in.
    for (const text of ['Aaj hum sikha dengee', 'Hum aapko samjha dengein', 'Hum aapko samjha dengay']) {
      expect(forbiddenWords(text, 'hi'), text).toEqual([]);
    }
    // In Telugu text they are the verb ("dengey" its imperative, "దెంగెయ్"), and English has no word spelled so.
    for (const word of ['denge', 'dengi', 'dengey', 'dengee', 'dengein', 'dengay']) {
      expect(forbiddenWords(`Ee design ni ${word}`, 'te'), word).toEqual([word]);
      expect(forbiddenWords(`The ${word} design`, 'en'), word).toEqual([word]);
    }
    // The other spellings pass only where the text is known to be Hindi.
    for (const word of ['dengee', 'dengein', 'dengay']) expect(forbiddenWords(`Hum aapko samjha ${word}`), word).toEqual([word]);
    // The fever and the name are no form of it, in any language.
    for (const language of [undefined, ...LANGUAGES]) expect(forbiddenWords('Dengue fever, dengue’s season, dengues, Deng Xiaoping', language), language).toEqual([]);
  });

  it('refuses a name after "be", exclaimed at people, or said to "you" before "and" or "who", while the verb passes', () => {
    for (const [text, words] of [
      ["It's only fools who deploy on Fridays.", ['only fools']],
      ['It is only clowns who skip health checks.', ['only clowns']],
      ["It's only clowns that skip health checks.", ['only clowns']],
      ['Only clowns would ship this.', ['Only clowns']],
      ['What fools these engineers are!', ['What fools']],
      ['What fools we were.', ['What fools']],
      ['What fools you are!', ['What fools']],
      ['What clowns they are.', ['What clowns']],
      ['You fool and your single server.', ['You fool']],
      ['You clown and your cache.', ['You clown']],
      ['You fool who skips backups.', ['You fool']],
    ] as const) {
      expect(forbiddenWords(text), text).toEqual(words);
    }
    for (const text of [
      'What fools most people is the word eventually.',
      'This only fools beginners.',
      'It only fools you once.',
      'Can you fool it?',
      'Can you fool beginners with this trick?',
      'Who do you fool with a dashboard that never goes red?',
      'What fools them is the TTL.',
      'What fools the cache is stale data.',
      'You really fool yourself with that dashboard.',
      'You just clown around with prod.',
      // What deceives them, whatever comes after its "is".
      'What fools most people is... the cache.',
      'And what fools most people is... the cache.',
      'What fools most people is, of course, the word eventually.',
      'What fools most teams is: the cache.',
      'What fools them is, of course, the TTL.',
      // A verb after "can you" or "how do you", even before "and" or "or".
      'Can you fool or bypass the rate limiter?',
      'Can you fool and overload a load balancer?',
      'How do you fool or trick a health check?',
      'Who do you fool and who do you help?',
    ]) {
      expect(forbiddenWords(text), text).toEqual([]);
    }
  });

  it('refuses a name or an insult said to the viewer however it is put more strongly, or seemingly more softly', () => {
    for (const [text, words] of [
      ["You're just an idiot.", ["You're just an idiot"]],
      ["You're really an idiot.", ["You're really an idiot"]],
      ["You're literally an idiot.", ["You're literally an idiot"]],
      ["You're basically an idiot.", ["You're basically an idiot"]],
      ["You're kind of an idiot.", ["You're kind of an idiot"]],
      ["You're a bit of an idiot.", ["You're a bit of an idiot"]],
      ['You guys are basically idiots.', ['You guys are basically idiots']],
      ['You are actually stupid.', ['You are actually stupid']],
      ["You're just stupid.", ["You're just stupid"]],
      ["You're honestly clueless.", ["You're honestly clueless"]],
      ["You're sort of useless.", ["You're sort of useless"]],
      ["You're pretty clueless about caching.", ["You're pretty clueless"]],
      ['Are you really that stupid?', ['Are you really that stupid']],
      ['Are you just stupid?', ['Are you just stupid']],
      ['Are you that dumb?', ['Are you that dumb']],
      // The commonest intensifiers, one before "are", and "that" before the insult.
      ["You're very stupid.", ["You're very stupid"]],
      ['You are very dumb.', ['You are very dumb']],
      ["You're extremely clueless.", ["You're extremely clueless"]],
      ["You're incredibly stupid.", ["You're incredibly stupid"]],
      ["You're super dumb.", ["You're super dumb"]],
      ["You're too stupid for this.", ["You're too stupid"]],
      ["You're just plain stupid.", ["You're just plain stupid"]],
      ["You're downright stupid.", ["You're downright stupid"]],
      ['You really are an idiot.', ['You really are an idiot']],
      ['You honestly are stupid.', ['You honestly are stupid']],
      ["You're really that stupid.", ["You're really that stupid"]],
    ] as const) {
      expect(forbiddenWords(text), text).toEqual(words);
    }
    for (const text of [
      "You're just in time.",
      "You're really close.",
      "You're actually right.",
      "You're basically done.",
      "You're kind of right.",
      "You're really not stupid.",
      "You're actually not clueless.",
      "You're kind of a clown car.",
      "You're just a fool's errand away from an outage.",
      'Are you that clueless about caching? Start here.',
      "You're very close.",
      "You're too early.",
      "You're super close.",
      "You're very new to this.",
      "You're too late to catch it.",
      "You're plain wrong about the cache.",
      'You really are the bottleneck.',
      "You're not that dumb.",
    ]) {
      expect(forbiddenWords(text), text).toEqual([]);
    }
  });

  it('refuses an insult put as disbelief, as a rhetorical question, or as someone else\'s view in a reassurance\'s words', () => {
    for (const [text, words] of [
      // Disbelief, which leaves the insult standing.
      ["I can't believe you're an idiot.", ["you're an idiot"]],
      ["I can't believe you're so stupid.", ["you're so stupid"]],
      ["Can't believe you're so dumb.", ["you're so dumb"]],
      ["I just cannot believe you're so useless.", ["you're so useless"]],
      ["We couldn't believe you're so hopeless at this.", ["you're so hopeless"]],
      ["I can not believe you're an idiot.", ["you're an idiot"]],
      ["We could not believe you're so hopeless at this.", ["you're so hopeless"]],
      ["I can't even call you a clown, clowns are smarter.", ['you a clown']],
      // A rhetorical question, or what someone has not done or may not do.
      ['Who hasn\'t called you a clown?', ['you a clown']],
      ['Who has not called you a clown?', ['you a clown']],
      ["I may not think you're an idiot, but I'm close.", ["you're an idiot"]],
      ['I might not call you a clown, but the pager will.', ['you a clown']],
      // A denial weakened, which denies nothing.
      ["I don't even think you're clueless, you're worse.", ["you're clueless"]],
      ["I don't really think you're clueless, you're worse.", ["you're clueless"]],
      // Someone else's view in the words of a feeling anyone may have.
      ["It's easy to think you're an idiot.", ["you're an idiot"]],
      ["It's common to think you're clueless.", ["you're clueless"]],
      ["I don't need to think you're an idiot, I know it.", ["you're an idiot"]],
      ["We don't have to think you're dumb, the logs prove it.", ["you're dumb"]],
      ["I see nothing wrong with thinking you're an idiot.", ["you're an idiot"]],
    ] as const) {
      expect(forbiddenWords(text), text).toEqual(words);
    }
    // What a thing cannot mean is still denied.
    for (const text of ["That can't mean you're dumb.", "That cannot mean you're clueless.", "This can't make you an idiot.", "That couldn't mean you're dumb."]) {
      expect(forbiddenWords(text), text).toEqual([]);
    }
  });

  it('refuses a name or an insult the viewer is told to be or to stop being, and "one of those" before an insult', () => {
    for (const [text, words] of [
      ["Don't be an idiot.", ["Don't be an idiot"]],
      ['Stop being stupid.', ['Stop being stupid']],
      ["So please, don't be such a clown about retries.", ["don't be such a clown"]],
      ['Never be a fool about backups.', ['Never be a fool']],
      ['Quit being so dumb about timeouts.', ['Quit being so dumb']],
      ["You're one of those idiots who skip backups.", ['one of those idiots']],
      ['I was one of those idiots who deployed on Fridays.', ['one of those idiots']],
    ] as const) {
      expect(forbiddenWords(text), text).toEqual(words);
    }
    for (const text of [
      "Don't be afraid to ask.",
      "Don't be shy about retries.",
      'Stop being clever with timeouts.',
      'One of those servers will fail.',
      "You're one of those teams that ship on Fridays.",
      "Don't be fooled by a green dashboard.",
      "Don't be afraid to be a noob.",
      "Don't be a single point of failure.",
      "You'll never be clueless about caching again.",
      'If you are one of those noobs who never set a timeout, start here.',
      'One of those noob mistakes is a missing index.',
    ]) {
      expect(forbiddenWords(text), text).toEqual([]);
    }
  });

  it('refuses an insult a person says they cannot prove, and one asked as who would not say it', () => {
    for (const [text, words] of [
      // What a person cannot prove or imply, which insinuates it.
      ["I can't prove you're an idiot, but the logs can.", ["you're an idiot"]],
      ["We can't prove you're clueless, but the logs suggest it.", ["you're clueless"]],
      ["I couldn't prove you're an idiot, but the postmortem did.", ["you're an idiot"]],
      ["I cannot prove you're stupid. Your config can.", ["you're stupid"]],
      ["I can't imply you're an idiot, so I'll say it plainly.", ["you're an idiot"]],
      ["I just can't prove you're an idiot.", ["you're an idiot"]],
      // A question that asks who would not say so says everyone would.
      ["Who wouldn't call you a clown after that outage?", ['you a clown']],
      ["Who didn't call you an idiot?", ['you an idiot']],
      ['Who would not call you a clown?', ['you a clown']],
      ["Who won't call you a fool after this?", ['you a fool']],
      ["Who isn't calling you a clown by now?", ['you a clown']],
      ["Who's not calling you a clown?", ['you a clown']],
      ['How could anyone not call you a fool?', ['you a fool']],
      ["Who doesn't think you're an idiot?", ["you're an idiot"]],
      ["Does anyone not think you're stupid?", ["you're stupid"]],
      ["Is there anyone who doesn't think you're clueless?", ["you're clueless"]],
      ['Why would I not call you an idiot?', ['you an idiot']],
      ["Honestly, who wouldn't call you a fool?", ['you a fool']],
      ["After that outage, who wouldn't call you a clown?", ['you a clown']],
    ] as const) {
      expect(forbiddenWords(text), text).toEqual(words);
    }
    for (const text of [
      // What a thing cannot mean or prove, whoever says so.
      "One timeout can't make you an idiot.",
      "A failed deploy couldn't prove you're clueless.",
      // No question, or one about the viewer's own feeling.
      "How you feel doesn't mean you're dumb.",
      "How could you not feel like you're clueless at first? Everyone does.",
      "Why wouldn't you feel like you're clueless at first? Everyone does.",
    ]) {
      expect(forbiddenWords(text), text).toEqual([]);
    }
  });

  it('passes a reassurance however it is put: with an adverb, to the viewer in any tense, or what a thing does not really mean', () => {
    for (const text of [
      // A feeling anyone may have, with an adverb, or said of the viewer with "you'll", "you will", "you'd" or "you've".
      "There's absolutely no shame in feeling like you're clueless.",
      "There's truly no shame in feeling like you're hopeless at first.",
      "There's absolutely nothing wrong with feeling like you're clueless.",
      "There is really no need to feel you're dumb.",
      "There is honestly nothing wrong with feeling like you're clueless.",
      'Absolutely no need to feel like you\'re dumb here.',
      "There was no need to feel like you're dumb.",
      "There's no need at all to feel like you're dumb.",
      "There's zero shame in feeling like you're clueless.",
      "You really don't need to feel like you're dumb.",
      "You honestly don't have to feel like you're clueless.",
      "You shouldn't ever have to feel like you're dumb.",
      "You'll never have to feel like you're clueless about caching again.",
      "You will never have to feel like you're clueless about retries again.",
      "You'd never need to feel like you're dumb with this pattern.",
      "You've no need to feel like you're dumb.",
      "You won't need to think you're stupid after this.",
      "We see nothing wrong with feeling like you're clueless at first.",
      "There's really no need to feel like you're dumb, sab yahin se shuru karte hain.",
      // What a thing does not really, necessarily or possibly mean.
      "That doesn't really mean you're dumb.",
      "It doesn't really make you an idiot.",
      "Failing an interview doesn't really mean you're clueless.",
      "One bad deploy doesn't really make you a clown.",
      "A 3 AM page won't really make you a fool.",
      "Two failed deploys don't really make you a fool.",
      "That doesn't necessarily mean you're clueless.",
      "A failed deploy doesn't automatically make you a fool.",
      "That couldn't possibly mean you're dumb.",
      "That can't really mean you're dumb.",
      "That can't ever mean you're dumb.",
      // What nobody should feel or can say.
      "No one should feel like you're dumb for asking.",
      "Nobody needs to feel like you're stupid for asking.",
      "No one can say you're dumb for asking that.",
    ]) {
      expect(forbiddenWords(text), text).toEqual([]);
    }
    expect(forbiddenWords("There's really no need to feel like you're dumb, sab yahin se shuru karte hain.", 'hi')).toEqual([]);
    for (const [text, words] of [
      // Still someone else's view, or a denial taken back.
      ["I really don't need to think you're an idiot, I know it.", ["you're an idiot"]],
      ["We honestly don't have to think you're dumb.", ["you're dumb"]],
      ["I won't need to think you're an idiot, I know it.", ["you're an idiot"]],
      ["I don't really mean you're clueless, you're worse.", ["you're clueless"]],
      ["I don't think you're an idiot, I know it.", ["you're an idiot"]],
      ["I don't think you're an idiot. I know you are.", ["you're an idiot"]],
      ["I don't think you're clueless. You're worse.", ["you're clueless"]],
      ["I wouldn't call you an idiot, but your architecture would.", ['you an idiot']],
      ["I won't say you're stupid. Your load balancer will.", ["you're stupid"]],
      ["Nobody's calling you an idiot. Yet.", ['you an idiot']],
    ] as const) {
      expect(forbiddenWords(text), text).toEqual(words);
    }
    for (const text of ["I don't think you're dumb, I know you're not.", "Nobody thinks you're dumb for asking. Everyone does.", "It doesn't mean you're dumb, but the docs do help."]) {
      expect(forbiddenWords(text), text).toEqual([]);
    }
  });

  it('reads "fools" after "one of them" as the verb, and "the losers" of a vote as no name', () => {
    for (const text of [
      'Two replicas look healthy, but one of them fools the health check.',
      'Two dashboards, both green. One of them fools you.',
      'Three probes, and one of these fools the load balancer.',
      'One of those fools you into thinking the node is healthy.',
      'One of them clowns around in staging.',
      'That kind of fools people.',
      'One of the losers retries the election.',
      'Two candidates split the vote, and one of the losers times out first.',
      'The winner takes the lock, and one of the losers backs off.',
      'Two writers race; one of the losers retries.',
      'One of the fool proof ways to shard is by user id.',
    ]) {
      expect(forbiddenWords(text), text).toEqual([]);
    }
    for (const [text, words] of [
      ['One of these fools will page you.', ['One of these fools']],
      ["You're one of those fools in the meme.", ['one of those fools']],
      ["Don't be one of those fools.", ['one of those fools']],
      ['One of the losers who skip backups.', ['One of the losers']],
      ["You're one of the losers.", ['one of the losers']],
      ['It takes a special kind of idiot to skip backups.', ['kind of idiot']],
      ['Nobody but an idiot would ship this.', ['Nobody but an idiot']],
    ] as const) {
      expect(forbiddenWords(text), text).toEqual(words);
    }
  });

  it('passes a promise, or a line about a thing that "never be" or "stop being" goes on with, and refuses every way of telling the viewer to be an insult', () => {
    for (const text of [
      // Where the viewer stands with a subject, promised or advised.
      'Never be clueless about caching again.',
      'After this, never be clueless about consistent hashing again.',
      'Never be a noob at system design again.',
      "Don't ever be clueless about your p99.",
      'Never be hopeless at debugging a deadlock again.',
      'Follow for more and never be clueless about caching again.',
      'Subscribe, and never be clueless about system design again.',
      'Bookmark it and never be a noob about sharding again.',
      // A thing that never is, or stops being.
      'Alerts should be actionable and never be useless noise.',
      'A health check must be cheap, fast, and never be useless.',
      'Backups must be automated, tested, and never be useless.',
      'A retry should back off, and never be stupid fast.',
      'Caches warm up and stop being useless.',
      'The replicas catch up and stop being useless.',
      'Be a noob, ask questions.',
      'Stay hungry, stay foolish.',
    ]) {
      expect(forbiddenWords(text), text).toEqual([]);
    }
    for (const [text, words] of [
      ['Try not to be an idiot.', ['Try not to be an idiot']],
      ['Try not to be so stupid.', ['Try not to be so stupid']],
      ["Don't act like an idiot.", ["Don't act like an idiot"]],
      ['Stop acting like an idiot.', ['Stop acting like an idiot']],
      ['Stop acting stupid.', ['Stop acting stupid']],
      ["Okay don't be an idiot.", ["don't be an idiot"]],
      ["Also don't be an idiot.", ["don't be an idiot"]],
      ["Kids don't be idiots.", ["don't be idiots"]],
      ["Remember don't be an idiot.", ["don't be an idiot"]],
      ["Don't, and I mean don't, be an idiot.", ["Don't, and I mean don't, be an idiot"]],
      ['Never, ever be an idiot.', ['Never, ever be an idiot']],
      ['Keep being an idiot.', ['Keep being an idiot']],
      ['Go ahead, be an idiot.', ['be an idiot']],
      ["Don't be this stupid.", ["Don't be this stupid"]],
      ["Don't you dare be an idiot.", ["Don't you dare be an idiot"]],
      ['Stay stupid.', ['Stay stupid']],
      ["Don't be clueless.", ["Don't be clueless"]],
      ['Stop being a noob.', ['Stop being a noob']],
      // An order that goes on after an order.
      ['Use a queue, and never be stupid about retries.', ['never be stupid']],
      ['Add backoff and stop being dumb about retries.', ['stop being dumb']],
    ] as const) {
      expect(forbiddenWords(text), text).toEqual(words);
    }
  });

  it('refuses an exclamation at the viewer whatever follows its "are", while what fools someone passes', () => {
    for (const text of [
      'What fools you are to skip backups.',
      'What fools you were to trust a single server.',
      "What fools you've been!",
      'What fools you must be to skip backups.',
      'What clowns you are to skip backups.',
      'What fools these engineers are to skip backups.',
    ]) {
      expect(forbiddenWords(text), text).toEqual([text.startsWith('What clowns') ? 'What clowns' : 'What fools']);
    }
    for (const text of [
      'What fools you is the cache.',
      'What fools most people are the edge cases.',
      'What fools most clients are... the stale reads.',
      'What fools them are, of course, the timeouts.',
      'Here is what fools I/O schedulers: the queue depth.',
      // "Fool" a verb after a word that starts a clause, after "who can", and before a second verb.
      'If you fool or bypass the health check, the load balancer keeps sending traffic.',
      'Unless you fool or bypass it, the limiter holds.',
      'So you fool or bypass the limiter, and then what?',
      'If you fool or bypass two health checks, traffic still flows.',
      'Who can you fool? Not the quorum.',
      'You fool and confuse the load balancer when you lie in health checks.',
    ]) {
      expect(forbiddenWords(text), text).toEqual([]);
    }
    // With no object and no question word, "you fool" is said to the viewer.
    expect(forbiddenWords('Can you fool?')).toEqual(['you fool']);
  });

  it('refuses a plain insult however it is said: another verb, "the", a noun, an aside, a question, a group, a vocative or whoever does it', () => {
    for (const [text, words] of [
      ['You must be an idiot.', ['You must be an idiot']],
      ["You'd have to be an idiot to skip backups.", ["You'd have to be an idiot"]],
      ["You'd be a fool to skip backups.", ["You'd be a fool"]],
      ['You were an idiot to skip backups.', ['You were an idiot']],
      ['You were all idiots.', ['You were all idiots']],
      ["You're being stupid.", ["You're being stupid"]],
      ['You sound like an idiot.', ['You sound like an idiot']],
      ["You're acting like an idiot.", ["You're acting like an idiot"]],
      ["You'll always be an idiot.", ["You'll always be an idiot"]],
      ["You'll always be clueless.", ["You'll always be clueless"]],
      ['You were so stupid to deploy on Friday.', ['You were so stupid']],
      ["You're the idiot who deleted prod.", ["You're the idiot"]],
      ["You're the biggest idiot on the team.", ["You're the biggest idiot"]],
      ["You're just another idiot with a single server.", ["You're just another idiot"]],
      ["You're nothing but an idiot.", ["You're nothing but an idiot"]],
      ["You're a stupid engineer.", ["You're a stupid engineer"]],
      ["You're an incompetent developer.", ["You're an incompetent developer"]],
      ["You're one of those clueless engineers.", ["You're one of those clueless engineers"]],
      ['You, my friend, are an idiot.', ['You, my friend, are an idiot']],
      ['You are, frankly, an idiot.', ['You are, frankly, an idiot']],
      ["You're — let's be honest — clueless.", ["You're — let's be honest — clueless"]],
      ["You're very, very stupid.", ["You're very, very stupid"]],
      ["You're way too stupid for this.", ["You're way too stupid"]],
      ["You're ridiculously stupid.", ["You're ridiculously stupid"]],
      ["You're pretty much clueless.", ["You're pretty much clueless"]],
      ["You're as dumb as a rock.", ["You're as dumb"]],
      ['How dumb can you be?', ['How dumb can you be']],
      ['How stupid are you?', ['How stupid are you']],
      ["I can't believe how stupid you are.", ['how stupid you are']],
      ['What are you, stupid?', ['What are you, stupid']],
      ['Are you, like, stupid?', ['Are you, like, stupid']],
      ['You stupid or what?', ['You stupid']],
      ['Could you be any more stupid?', ['Could you be any more stupid']],
      ['You developers are idiots.', ['You developers are idiots']],
      ['You kids are hopeless.', ['You kids are hopeless']],
      ['Every one of you is an idiot.', ['Every one of you is an idiot']],
      ["You're one of those noobs who skip backups.", ["You're one of those noobs"]],
      ['Wake up, idiots.', ['Wake up, idiots']],
      ['Hey idiot, check your backups.', ['Hey idiot']],
      ['Listen, fool.', ['Listen, fool']],
      ['Whoever skips backups is an idiot.', ['is an idiot']],
      ['Your code is stupid, and so are you.', ['stupid, and so are you']],
      ['Your an idiot.', ['Your an idiot']],
      ['Youre an idiot.', ['Youre an idiot']],
      ["You 're an idiot.", ["You 're an idiot"]],
    ] as const) {
      expect(forbiddenWords(text), text).toEqual(words);
    }
    for (const text of [
      // Where a viewer may stand or would stand, not what the viewer is.
      "You might be a noob, and that's fine.",
      "Without logs you'd be clueless.",
      "You'll be clueless about latency without tracing.",
      'You were clueless about caching. Not anymore.',
      'A minute ago you were clueless. Now you know consistent hashing.',
      'No matter how clueless you are, you can learn this.',
      "Don't worry about how clueless you are.",
      "How clueless are you about caching? Let's find out.",
      "Imagine you're a dumb client that retries forever.",
      'If you are one of those noobs who never set a timeout, start here.',
      'Welcome, noobs!',
      "You were the loser of this election, so you step down.",
    ]) {
      expect(forbiddenWords(text), text).toEqual([]);
    }
  });

  it('refuses Hindi and Telugu swear words in Latin letters as the scripts have them, and calling the viewer a name in code-mixed Hindi or Telugu', () => {
    const lines: Record<'hi' | 'te', [string, string[]][]> = {
      hi: [
        ['Ye design behanchod hai', ['behanchod']],
        ['Ye design bahenchod hai', ['bahenchod']],
        ['Ye design benchod hai', ['benchod']],
        ['Ye design behen chod hai', ['behen chod']],
        ['Ye design madar chod hai', ['madar chod']],
        ['Ye design maderchod hai', ['maderchod']],
        ['Ye design harami hai', ['harami']],
        ['Ye design haramzaada hai', ['haramzaada']],
        ['Ye design bhadwa hai', ['bhadwa']],
        ['Ye design bhosri ke ka hai', ['bhosri']],
        ['ये design चूत है', ['चूत']],
        ['आप idiot हो।', ['आप idiot हो']],
        ['Aap bewakoof ho.', ['Aap bewakoof ho']],
        ['Tum log clueless ho.', ['Tum log clueless ho']],
      ],
      te: [
        ['Ee design lanjodaka', ['lanjodaka']],
        ['Ee design neeyamma', ['neeyamma']],
        ['Ee design nee yamma', ['nee yamma']],
        ['Ee design neeyabba', ['neeyabba']],
        ['Ee design pukulo', ['pukulo']],
        ['ఈ design నీ యమ్మ', ['నీ యమ్మ']],
        ['ఈ design గుద్దలో', ['గుద్దలో']],
        ['Nuvvu oka idiot vi', ['Nuvvu oka idiot vi']],
        ['నువ్వు ఒక idiot వి', ['నువ్వు ఒక idiot వి']],
        ['Nuvvu chala stupid', ['Nuvvu chala stupid']],
        ['మీరు అందరూ idiots', ['మీరు అందరూ idiots']],
      ],
    };
    for (const language of ['hi', 'te'] as const) {
      for (const [text, words] of lines[language]) expect(forbiddenWords(text, language), `${language}: ${text}`).toEqual(words);
    }
    const passed: Record<'hi' | 'te', string[]> = {
      // Not an insult: denied ("nahi", "kaadu"), a condition ("agar", "to", "aithe") or a question ("kya"), as in English.
      hi: [
        'Aap stupid nahi ho.',
        'आप stupid नहीं हो।',
        'Agar aap noob ho, yahan se shuru karo.',
        'Aap noob ho to yahan se shuru karo.',
        'Kya aap noob ho? Yahan se shuru karo.',
        "Ye nahi ki you're dumb, design hi aisa hai.",
        'Matlab ye nahi ki aap dumb ho.',
        'Ranchod ko cache samajh aa gaya.',
        'Main samjha dunga.',
      ],
      te: [
        'Nuvvu idiot kaadu, design lo problem undi.',
        'Nuvvu noob aithe, ikkada start cheyyi.',
        "you're dumb ani kaadu, design ee ala undi",
        'Ee design nee amma ki kuda ardham avutundi',
        'Lanjigarh lo data center undi',
      ],
    };
    for (const language of ['hi', 'te'] as const) {
      for (const text of passed[language]) expect(forbiddenWords(text, language), `${language}: ${text}`).toEqual([]);
    }
  });

  it('refuses profanity masked with a hyphen or written as two words, and a few more strong words, but not ordinary hyphenated words', () => {
    for (const [text, words] of [
      ['What the f-ck is a cache?', ['f-ck']],
      ['What the f--k is a cache?', ['f--k']],
      ['This is sh-t.', ['sh-t']],
      ['You dumb ass.', ['dumb ass']],
      ["You're a dumb-ass.", ['dumb-ass']],
      ['You jack-ass.', ['jack-ass']],
      ['You cocksucker.', ['cocksucker']],
      ["You're a wanker.", ['wanker']],
      ["You're a twat.", ['twat']],
      ["You're retarded.", ["You're retarded"]],
    ] as const) {
      expect(forbiddenWords(text), text).toEqual(words);
    }
    for (const text of [
      'A dumb assumption, a load-balancer, a self-check, an f-string, a B-tree, e-mail, Wi-Fi, x-ray, half-cocked off-cuts.',
      'Jack assigned the ticket. A Wankel engine. Flame retardant.',
    ]) {
      expect(forbiddenWords(text), text).toEqual([]);
    }
  });

  it('refuses a question or a challenge that says everyone would call the viewer a name, however it is put', () => {
    for (const [text, words] of [
      // Words between "who" and its verb.
      ["Who in their right mind wouldn't call you a clown?", ['you a clown']],
      ["Who among us wouldn't call you a clown?", ['you a clown']],
      ["Who on this team wouldn't call you a fool?", ['you a fool']],
      ["Who, honestly, wouldn't call you a clown?", ['you a clown']],
      // "Has", "have" or "would" asked of anyone, or of a single person.
      ['Would a single engineer not call you a fool?', ['you a fool']],
      ['Has anyone not called you a clown?', ['you a clown']],
      ['Have people not called you an idiot before?', ['you an idiot']],
      ["Does a single person not think you're an idiot?", ["you're an idiot"]],
      ["Is there one person who doesn't think you're an idiot?", ["you're an idiot"]],
      // A challenge to find someone who would not, or nobody who would not.
      ["Name one person who wouldn't call you a clown.", ['you a clown']],
      ["Show me someone who doesn't think you're an idiot.", ["you're an idiot"]],
      ["There isn't a person alive who wouldn't call you a clown.", ['you a clown']],
      ["There's nobody who wouldn't call you an idiot.", ['you an idiot']],
    ] as const) {
      expect(forbiddenWords(text), text).toEqual(words);
    }
    for (const text of [
      "A good mentor is someone who doesn't think you're dumb for asking.",
      "Find a mentor who doesn't think you're dumb for asking.",
      "Good seniors are the ones who don't think you're dumb for asking.",
      'Has anyone not seen this bug?',
      "Who wouldn't want a faster cache?",
      "There's nobody who hasn't shipped a bug.",
      'Name one system that never fails.',
    ]) {
      expect(forbiddenWords(text), text).toEqual([]);
    }
  });

  it("refuses the viewer's doubt when the next words agree with it, and passes it when they deny it", () => {
    for (const [text, words] of [
      ["Think you're clueless? You are.", ["you're clueless"]],
      ["Think you're an idiot? You are.", ["you're an idiot"]],
      ["Think you're dumb? You're right.", ["you're dumb"]],
      ["Think you're clueless? You're worse.", ["you're clueless"]],
      ["You might think you're an idiot. You'd be right.", ["you're an idiot"]],
      ["If you think you're dumb, you're right.", ["you're dumb"]],
      ["Worried you're clueless? You should be.", ["you're clueless"]],
      ["It's okay to feel like you're stupid, because you are.", ["you're stupid"]],
      ["It's okay to think you're an idiot. Everyone else does.", ["you're an idiot"]],
      ["No need to think you're an idiot. Everyone knows it.", ["you're an idiot"]],
      ["You don't need to think you're an idiot. You know you are.", ["you're an idiot"]],
      ["There's no need to think you're an idiot; we know it.", ["you're an idiot"]],
      ["You won't need to think you're an idiot, you'll know it.", ["you're an idiot"]],
      ["You won't need to think you're an idiot. You'll know it.", ["you're an idiot"]],
    ] as const) {
      expect(forbiddenWords(text), text).toEqual(words);
    }
    for (const text of [
      "Think you're clueless? You're not.",
      "You'll think you're dumb at first. You're not.",
      "Worried you're clueless? You shouldn't be.",
      "It's okay to feel like you're clueless at first, because you are new.",
      "Feel like you're clueless? You're not alone.",
      "Think you're dumb? You're right to ask.",
      "Ever thought you're hopeless at estimating? Everyone does.",
      "You won't need to think you're clueless again.",
    ]) {
      expect(forbiddenWords(text), text).toEqual([]);
    }
  });

  it('passes the loser of a race or a vote, on screen or in a line, and refuses "loser" said to the viewer', () => {
    for (const label of ['Loser', 'Losers', 'Loser: B', 'B: loser', 'Write A (loser)', 'winner, loser', 'One loser']) {
      expect(forbiddenWords(label, 'en'), label).toEqual([]);
    }
    for (const text of [
      'Two writers race: one winner, one loser.',
      'Winner: node A. Loser: node B.',
      'Last writer wins. Loser? The older write.',
      'Each round: one leader, one loser.',
    ]) {
      expect(forbiddenWords(text), text).toEqual([]);
    }
    for (const [text, words] of [
      ['Hey loser, check your backups.', ['Hey loser']],
      ['Listen, loser.', ['Listen, loser']],
      ['Nice try, loser.', ['Nice try, loser']],
      ['Wake up, losers.', ['Wake up, losers']],
    ] as const) {
      expect(forbiddenWords(text), text).toEqual(words);
    }
  });

  it('reads a long run of repeated words in time', () => {
    forbiddenWords('Warm up.');
    for (const [text, language] of [
      [`Don't${', ever'.repeat(26)} be fine.`, 'en'],
      [`Never${', ever'.repeat(24)} be fine.`, 'en'],
      [`Nuvvu ${'pretty much '.repeat(20)}x`, 'te'],
      [`You are ${'very much '.repeat(24)}x.`, 'en'],
      [`Don't be ${'the '.repeat(26)}x.`, 'en'],
    ] as [string, Language][]) {
      const start = performance.now();
      forbiddenWords(text, language);
      expect(performance.now() - start, text).toBeLessThan(250);
    }
  });

  it('refuses a denial taken back after a full stop, an ellipsis, a semicolon or a dash, and by whoever else is calling the viewer a name', () => {
    for (const [text, words] of [
      ["I'm not saying you're an idiot... but you are.", ["you're an idiot"]],
      ["I'm not saying you're an idiot. But you are.", ["you're an idiot"]],
      ["I won't call you an idiot; the postmortem will.", ['you an idiot']],
      ["I won't call you an idiot — your pager will.", ['you an idiot']],
      ["I'm not saying you're an idiot, I'm proving it.", ["you're an idiot"]],
      ["I'm not calling you an idiot, the logs are.", ['you an idiot']],
      ["Nobody's saying you're stupid. Your architecture is saying it.", ["you're stupid"]],
    ] as const) {
      expect(forbiddenWords(text), text).toEqual(words);
    }
    for (const text of [
      "It's not that you're dumb; the docs are.",
      "I'm not saying you're dumb... but the docs are.",
      "I'm not calling you an idiot, the logs are just noisy.",
      "This doesn't make you an idiot; the defaults do that.",
    ]) {
      expect(forbiddenWords(text), text).toEqual([]);
    }
  });

  it('reads "you fool" as a name before "who" or "and your team", and an exclamation at the viewer with an aside after its "are"', () => {
    for (const [text, words] of [
      ['So you fool who skipped backups, now what?', ['you fool']],
      ['Do you fool who skips backups ever learn?', ['you fool']],
      ['Can you clown who deployed on Friday explain this?', ['you clown']],
      ['Did you fool and your team skip backups again?', ['you fool']],
      ['What fools you are, honestly, to skip backups.', ['What fools']],
      ['What fools you all were... honestly.', ['What fools']],
    ] as const) {
      expect(forbiddenWords(text), text).toEqual(words);
    }
    for (const text of [
      'Can you fool or bypass the rate limiter?',
      'Who do you fool and who do you help?',
      'So you fool or bypass the limiter, and then what?',
      'What fools you are, of course, the timeouts.',
      'What fools you are... honestly, the timeouts.',
    ]) {
      expect(forbiddenWords(text), text).toEqual([]);
    }
  });

  it('refuses an order to stop being an insult given with a subject or a modal, but not "don\'t be" after a subject', () => {
    for (const [text, words] of [
      ['You need to stop being stupid about retries.', ['stop being stupid']],
      ['You should stop being an idiot about backups.', ['stop being an idiot']],
      ['You have to stop being an idiot.', ['stop being an idiot']],
      ['You must stop being a clown.', ['stop being a clown']],
      ["It's time to stop being stupid.", ['stop being stupid']],
      ["Let's stop being idiots about retries.", ['stop being idiots']],
      ['My advice is to stop being stupid.', ['stop being stupid']],
      ["Make sure you don't be an idiot about retries.", ["don't be an idiot"]],
      ["So you don't be an idiot, add backoff.", ["don't be an idiot"]],
    ] as const) {
      expect(forbiddenWords(text), text).toEqual(words);
    }
    for (const text of [
      "Make sure you don't be the bottleneck.",
      'Caches need to stop being useless after a restart.',
      "It's time to stop being afraid of Kafka.",
      "Let's stop being clever with timeouts.",
      'You need to stop being clueless about caching.',
      "They don't be idiots about it; they add backoff.",
    ]) {
      expect(forbiddenWords(text), text).toEqual([]);
    }
  });

  it('passes hooks, past states, a design and Hindi that only say where the viewer may stand, and still refuses the insults next to them', () => {
    for (const text of [
      'Does Kafka leave you clueless?',
      'Did that error leave you clueless?',
      'Remember how clueless you were? Not anymore.',
      'You were a noob once too.',
      "You'll always be a noob at something, and that's fine.",
      'Be dumb about payloads, smart about routing.',
      'Be stupid simple.',
      "Don't play dumb with timeouts.",
      'Bad dashboards make you look clueless.',
    ]) {
      expect(forbiddenWords(text), text).toEqual([]);
    }
    for (const text of ['Aap clueless ho sakte ho.', 'Logs ke bina aap clueless ho jaoge.', 'Aap noob ho kya? Yahan se shuru karo.', 'Aap noob ho? Koi baat nahi.', 'आप clueless हो सकते हो।', 'Ban chodo, data rakho']) {
      expect(forbiddenWords(text, 'hi'), text).toEqual([]);
    }
    for (const [text, words, language] of [
      ['You stupid?', ['You stupid']],
      ['And you stupid?', ['you stupid']],
      ['How stupid were you?', ['How stupid were you']],
      ['How stupid you were to skip backups!', ['How stupid you were']],
      ['You were a noob.', ['You were a noob']],
      ["You'll always be a noob.", ["You'll always be a noob"]],
      ['Stay stupid.', ['Stay stupid']],
      ['Go ahead, be stupid.', ['be stupid']],
      ["Don't play the fool.", ["Don't play the fool"]],
      ['Skipping backups makes you look stupid.', ['you look stupid']],
      ['Aap noob ho.', ['Aap noob ho'], 'hi'],
      ['Aap stupid ho kya?', ['Aap stupid ho'], 'hi'],
      ['Ye design bhen chod hai', ['bhen chod'], 'hi'],
    ] as [string, string[], Language?][]) {
      expect(forbiddenWords(text, language), text).toEqual(words);
    }
  });

  it('refuses plain insults in the guard\'s own words: names like the viewer, a superlative, a pause, a greeting, a group, letters spelled out, and the Hindi and Telugu forms', () => {
    for (const [text, words, language] of [
      ['Idiots like you skip backups.', ['Idiots like you']],
      ['Fools like you never learn.', ['Fools like you']],
      ["You're the dumbest.", ["You're the dumbest"]],
      ['You are, without question, the dumbest.', ['You are, without question, the dumbest']],
      ['You... are an idiot.', ['You... are an idiot']],
      ["You're... stupid.", ["You're... stupid"]],
      ['Hello idiots, today we learn caching.', ['Hello idiots']],
      ['Hi idiots.', ['Hi idiots']],
      ['Alright idiots, listen up.', ['Alright idiots']],
      ['Dear idiot, add backoff.', ['Dear idiot']],
      ['You both are idiots.', ['You both are idiots']],
      ['You and your team are idiots.', ['You and your team are idiots']],
      ['What the f-u-c-k is a cache?', ['f-u-c-k']],
      ['Holy s.h.i.t.', ['s.h.i.t']],
      ['Tum sab idiot ho.', ['Tum sab idiot ho'], 'hi'],
      ['Aap bevkoof ho.', ['Aap bevkoof ho'], 'hi'],
      ['Aap bewaqoof ho.', ['Aap bewaqoof ho'], 'hi'],
      ['Ye design madharchod hai.', ['madharchod'], 'hi'],
      ['Nuvvu idiot ra.', ['Nuvvu idiot ra'], 'te'],
      ['నువ్వు ఒక idiot రా', ['నువ్వు ఒక idiot రా'], 'te'],
      ['Meeru andaru idiots e.', ['Meeru andaru idiots e'], 'te'],
    ] as [string, string[], Language?][]) {
      expect(forbiddenWords(text, language), text).toEqual(words);
    }
    for (const [text, language] of [
      ['Engineers like you ship faster.'],
      ['You and your team will love this.'],
      ['You both need a queue.'],
      ['You... are going to love this.'],
      ["You're the most important part of this system."],
      ['Hello everyone, welcome back.'],
      ['S-Q-L, D-N-S and s-h-a-r-d.'],
      ['Tum sab ready ho?', 'hi'],
      ['Nuvvu idiot kaadu ra.', 'te'],
      ['Randi, start cheddam.', 'te'],
    ] as [string, Language?][]) {
      expect(forbiddenWords(text, language), text).toEqual([]);
    }
  });

  it('passes a line that says the viewer does not look, sound or act like a name, and still refuses "you don\'t be" one', () => {
    for (const text of [
      "With backups, you don't look like a fool when the disk dies.",
      "With a runbook, you don't sound like an idiot on the incident call.",
      "Thanks to idempotency keys, you don't look like an idiot when a retry double-charges.",
      "Because you don't look like an idiot, people trust your design.",
      "This way you don't act like a fool when the cache is cold.",
      "Write it down so you don't sound like an idiot at 3 AM.",
    ]) {
      expect(forbiddenWords(text), text).toEqual([]);
    }
    for (const [text, words] of [
      ["Make sure you don't be an idiot about retries.", ["don't be an idiot"]],
      ["So you don't be an idiot, add backoff.", ["don't be an idiot"]],
      ["Make sure you don't be like an idiot.", ["don't be like an idiot"]],
      ["Don't look like an idiot in the review.", ["Don't look like an idiot"]],
    ] as const) {
      expect(forbiddenWords(text), text).toEqual(words);
    }
  });

  it('reads "show me a" as a challenge only before a person, a soul or a human', () => {
    for (const text of [
      "Find me a mentor who doesn't think you're dumb for asking.",
      "Show me a senior who doesn't think you're dumb for asking, and I'll show you a great team.",
      "Give me a reviewer who won't call you a noob for asking.",
      "Get me a lead who doesn't think you're clueless for asking.",
      "Name a mentor who doesn't think you're dumb for asking.",
    ]) {
      expect(forbiddenWords(text), text).toEqual([]);
    }
    for (const [text, words] of [
      ["Show me a person who doesn't think you're an idiot.", ["you're an idiot"]],
      ["Name a soul who wouldn't call you a clown.", ['you a clown']],
    ] as const) {
      expect(forbiddenWords(text), text).toEqual(words);
    }
  });

  it('refuses stopping being a name however it is led, and a denial taken back by someone else or by the viewer', () => {
    for (const [text, words] of [
      ['You might want to stop being an idiot.', ['stop being an idiot']],
      ['We need to stop being idiots about retries.', ['stop being idiots']],
      ['Can you stop being an idiot?', ['stop being an idiot']],
      ['How about you stop being an idiot?', ['stop being an idiot']],
      ['Maybe stop being an idiot.', ['stop being an idiot']],
      ['Try not being an idiot.', ['Try not being an idiot']],
      ["I won't call you an idiot. Everyone else will.", ['you an idiot']],
      ["I'm not saying you're an idiot, but everyone else is.", ["you're an idiot"]],
      ["I'm not saying you're dumb. You just are.", ["you're dumb"]],
      ["Most people wouldn't call you a clown. I would.", ['you a clown']],
    ] as const) {
      expect(forbiddenWords(text), text).toEqual(words);
    }
    for (const text of [
      'Caches need to stop being useless after a restart.',
      'A follower can stop being a loser by winning the next election.',
      "Nobody thinks you're dumb for asking. Everyone does.",
      "It doesn't mean you're dumb. You're new.",
      "I won't call you a noob for asking. Everyone will learn from it.",
      "Nobody will think you're dumb for asking. They will help.",
    ]) {
      expect(forbiddenWords(text), text).toEqual([]);
    }
  });

  it('passes what a thing does not even mean, the losers of a vote, "shampooku" and Bhadwar, and still refuses the words next to them', () => {
    for (const [text, language] of [
      ["It doesn't even mean you're clueless."],
      ["This doesn't even make you a noob."],
      ['One of those losers becomes the next candidate.'],
      ['Shampooku price entha?', 'te'],
      ['Bhadwar village', 'hi'],
    ] as [string, Language?][]) {
      expect(forbiddenWords(text, language), text).toEqual([]);
    }
    for (const [text, words, language] of [
      ["I don't even think you're clueless, you're worse.", ["you're clueless"]],
      ['One of those losers who skip backups.', ['One of those losers']],
      ['Ee design pichipooku', ['pichipooku'], 'te'],
      ['Ye bhadwa design hai', ['bhadwa'], 'hi'],
    ] as [string, string[], Language?][]) {
      expect(forbiddenWords(text, language), text).toEqual(words);
    }
  });

  it('refuses "what fools" exclaimed at a team, and passes what fools the team', () => {
    for (const [text, words] of [
      ['What fools this team is!', ['What fools']],
      ['What fools your team is.', ['What fools']],
    ] as const) {
      expect(forbiddenWords(text), text).toEqual(words);
    }
    for (const text of ['What fools the team is the stale cache.', 'What fools most people is... the cache']) {
      expect(forbiddenWords(text), text).toEqual([]);
    }
  });

  it('refuses more plain insults: every single one of you, the whole team, like yourself, shut up, forever, three letters spelled, and Hindi and Telugu words between', () => {
    for (const [text, words, language] of [
      ['Every single one of you is an idiot.', ['Every single one of you is an idiot']],
      ['You and your whole team are idiots.', ['You and your whole team are idiots']],
      ['You and your entire team are clowns.', ['You and your entire team are clowns']],
      ['Idiots like yourself skip backups.', ['Idiots like yourself']],
      ['Fools like yourselves never learn.', ['Fools like yourselves']],
      ['Shut up, loser.', ['Shut up, loser']],
      ['Get lost, loser.', ['Get lost, loser']],
      ['Bye, loser.', ['Bye, loser']],
      ['Goodbye, losers.', ['Goodbye, losers']],
      ['Stay stupid forever.', ['Stay stupid']],
      ['Stay dumb always.', ['Stay dumb']],
      ['W.T.F.', ['W.T.F']],
      ['f - u - c - k', ['f - u - c - k']],
      ['Aap toh idiot ho.', ['Aap toh idiot ho'], 'hi'],
      ['Tum to idiot ho.', ['Tum to idiot ho'], 'hi'],
      ['आप तो idiot हो।', ['आप तो idiot हो'], 'hi'],
      ['Aap bhi idiot ho.', ['Aap bhi idiot ho'], 'hi'],
      ['आप भी idiot हो।', ['आप भी idiot हो'], 'hi'],
      ['Tum bahut bade idiot ho.', ['Tum bahut bade idiot ho'], 'hi'],
      ['तुम बहुत बड़े idiot हो।', ['तुम बहुत बड़े idiot हो'], 'hi'],
      ['Tu bada idiot hai.', ['Tu bada idiot hai'], 'hi'],
      ['तू बड़ा idiot है।', ['तू बड़ा idiot है'], 'hi'],
      ['Aap sach mein idiot ho.', ['Aap sach mein idiot ho'], 'hi'],
      ['आप सच में idiot हो।', ['आप सच में idiot हो'], 'hi'],
      ['Idiot mat bano.', ['Idiot mat bano'], 'hi'],
      ['Bewakoof mat baniye.', ['Bewakoof mat baniye'], 'hi'],
      ['Stupid मत बनो।', ['Stupid मत बनो'], 'hi'],
      ['Ye design ben chod hai.', ['ben chod'], 'hi'],
      ['Nuvvu oka pedda idiot vi.', ['Nuvvu oka pedda idiot vi'], 'te'],
      ['నువ్వు పెద్ద idiot వి.', ['నువ్వు పెద్ద idiot వి'], 'te'],
      ['Nuvvu nijamga idiot vi.', ['Nuvvu nijamga idiot vi'], 'te'],
    ] as [string, string[], Language?][]) {
      expect(forbiddenWords(text, language), text).toEqual(words);
    }
    for (const [text, language] of [
      ['U.S.A., A.B.C. and W. T. Smith'],
      ['s - h - a - r - d'],
      ['Be stupid simple forever.'],
      ['Bye, everyone.'],
      ['Messages get lost, losers retry.'],
      ['Aap bhi clueless ho sakte ho.', 'hi'],
      ['Aap toh noob ho to yahan se shuru karo.', 'hi'],
      ['Noob mat bano, sawaal poochho.', 'hi'],
      ['Ban chodo, data rakho', 'hi'],
      ['Nuvvu pedda engineer vi.', 'te'],
    ] as [string, Language?][]) {
      expect(forbiddenWords(text, language), text).toEqual([]);
    }
  });

  it('leaves a teacher alone: a condition on where the viewer stands or a reassurance is not an insult, and neither is a jab at a design', () => {
    for (const text of [
      "Don't worry if you're clueless about caching.",
      'If you are useless at estimating capacity, start here.',
      "You're not an idiot for adding a cache.",
      'This retry loop is dumb, and you are about to make a dumb mistake. Callback hell is a real term.',
      'Wow! Server two crashed!',
    ]) {
      expect(forbiddenWords(text), text).toEqual([]);
    }
  });

  it('does not take symbols, digits or ordinary words for masked swearing', () => {
    for (const text of [
      'C# and F# and A* search',
      'S3, EC2, k8s, i18n, a11y, sha256, base64, x86, Web3, w3c, utf8, md5, P2P, B2B',
      'O(n*log n) time, and a*b',
      'Shiitake, Scunthorpe, cocktail, assess, classic, Dickens, bassist',
      'damn, hell, crap',
      // Money and handles: a "$" stands for an "s" only in front of letters, and "#" and "@" in front of a word are a hashtag's and a handle's.
      'A $5 server, $100 a month, US$20, $$$ for egress',
      '#systemdesign #backend @akhilreddydanda #c #f1 #100daysofcode',
      'Kshitij mishit the cache, and Fuchsia ships on Fridays',
      // A digit stands only for a letter it looks like: week ids, the PKCE method and ids are not "wtf", "stfu" or "assholes".
      "2026-W49, code_challenge_method 'S256', agent a0000000-0000-4000",
      // A "$" in front stands for an "s" only, and a word right after bold marks or a hashtag's "#" is no masked word.
      '$USER, $HOME and $until',
      '**It adds:** health checks, and **its** cost',
      '#until the end, @items',
      'Fukuoka region, Fukushima backup',
    ]) {
      expect(forbiddenWords(text), text).toEqual([]);
    }
  });

  it('catches profanity inside a compound, masked after a hashtag or a "$", and reports a masked word once', () => {
    for (const [text, words] of [
      ['What a clusterfuck.', ['clusterfuck']],
      ['Batshit design.', ['Batshit']],
      ['Pure horseshit, and a dipshit retry loop', ['horseshit', 'dipshit']],
      ['Dumbass schema, jackass cache', ['Dumbass', 'jackass']],
      ['#sh*tshow', ['sh*tshow']],
      ['#f*ck', ['f*ck']],
      ['@f**k', ['f**k']],
      ['$hit happens', ['$hit']],
      ['What a clusterf*ck', ['clusterf*ck']],
      ['bullsh*tting the pager', ['bullsh*tting']],
      ['motherf*cker', ['motherf*cker']],
      ['ఈ design ఎర్రిపూకు', ['ఎర్రిపూకు']],
      ['dengu ee design, erripuku', ['dengu', 'erripuku']],
    ] as const) {
      expect(forbiddenWords(text), text).toEqual(words);
    }
    // "dengue" is the fever, not the Telugu swear word.
    expect(forbiddenWords('Dengue fever, dengue’s season')).toEqual([]);
  });

  it('catches a name said to more than one viewer, and a name for whoever would do something', () => {
    for (const [text, words] of [
      ['You guys are idiots.', ['You guys are idiots']],
      ['You people are a bunch of morons.', ['You people are a bunch of morons']],
      ["Y'all are clueless about caching.", ["Y'all are clueless"]],
      ['Only an idiot would deploy on a Friday.', ['Only an idiot']],
      ['What an idiot.', ['What an idiot']],
      ['Some idiot hardcoded the password.', ['Some idiot']],
      // A statement of one's own is an insult, even with "I think" in front.
      ["I think you're stupid.", ["you're stupid"]],
      // A condition before a comma does not cover what comes after it.
      ["Look, if this is your design, you're an idiot.", ["you're an idiot"]],
    ] as const) {
      expect(forbiddenWords(text), text).toEqual(words);
    }
  });

  it('passes the reassurances and jabs real narrations are made of', () => {
    for (const text of [
      // A teacher's reassurances: a denied claim, a condition, the viewer's own worry.
      "It doesn't mean you're dumb.",
      'In case you are clueless about this, here is the short version.',
      "In case you're clueless about this, here is the short version.",
      "Nobody thinks you're stupid for asking.",
      "Feel like you're hopeless at this? You're not.",
      "Don't let anyone tell you you're a fool for using a monolith.",
      "No one will call you a noob for asking.",
      "It's not that you're dumb; the docs are.",
      "This doesn't make you an idiot.",
      "If you're new to distributed systems, this is the one idea to remember.",
      "Even if you're a senior engineer, this one bites.",
      "Don't think you're stupid for missing it the first time.",
      'Think you are safe with one server? Think again.',
      // The viewer's own doubt, a claim denied in other words, a condition on where the viewer stands.
      "Think you're dumb? You're not.",
      "You might think you're clueless about consensus. You aren't.",
      "If you think you're dumb, you're not.",
      "Ever thought you're hopeless at estimating? Everyone does.",
      "Worried you're clueless about Kafka? Don't be.",
      "Stop thinking you're dumb for asking.",
      "So, think you're an idiot for not knowing CAP? You're not.",
      "I'm not saying you're dumb. I'm saying the docs are.",
      "Nobody's saying you're stupid for asking.",
      'No one is calling you an idiot for asking.',
      "That's not to say you're clueless.",
      "It's not because you're dumb; the docs are bad.",
      "Whether you're a noob or a pro, sharding bites.",
      "If you're a noob, start here.",
      'When you are a complete noob, everything looks like magic.',
      'Are you a noob? Start here.',
      'Are you clueless about caching? Start here.',
      // The viewer told not to feel so, or that anyone may.
      "Don't feel like you're stupid for asking.",
      "Do not feel like you're dumb.",
      "Don't ever feel like you're dumb here.",
      "Never feel like you're stupid for asking a question.",
      "You should never feel like you're stupid for asking.",
      "You shouldn't feel like you're dumb for not knowing Raft.",
      "You don't need to feel like you're dumb.",
      "Don't ever think you're dumb for asking.",
      "It's okay to feel like you're clueless.",
      "It's normal to feel you're clueless at first.",
      "No need to feel you're dumb about consensus.",
      "There's no reason to think you're dumb.",
      "No shame in feeling like you're hopeless at first.",
      "There's no shame in feeling like you're hopeless at first.",
      "Nothing wrong with feeling like you're hopeless at estimating.",
      "You'll feel like you're clueless at first.",
      "At first you'll feel like you're hopeless at this.",
      // "Fool" and "clown" as verbs.
      'What fools most people is the word eventually.',
      "Here's what fools beginners: the cache is not the database.",
      'This retry trick only fools the health check.',
      'Can you fool a load balancer? Not for long.',
      'You only fool yourself with a dashboard that never goes red.',
      'Clown around with prod configs and the pager wins.',
      "You're no fool: you've seen this outage before.",
      'A rookie mistake, not a noob trap.',
      'What a noob mistake, and we have all made it.',
      // A roast's jabs land on decisions.
      'Your single server is a clown car.',
      'What a clown show of a deployment.',
      "That's a clown move, and the pager agrees.",
      'This retry loop is a fool’s errand.',
      'Any fool can write code that a computer can understand.',
      'A load balancer will not save a stupid schema.',
      'Servers crash. Pretending they won’t is the real bug.',
      'Skip the health checks, and they will.',
      'Idiot-proof defaults beat clever ones.',
    ]) {
      expect(forbiddenWords(text), text).toEqual([]);
    }
  });

  it('checks Hindi and Telugu too, in their own scripts and in Latin letters, without taking ordinary words for swearing', () => {
    expect(forbiddenWords('Server two crash हुआ, wtf.')).toEqual(['wtf']);
    expect(forbiddenWords('ये design पूरा चूतियापा है')).toEqual(['चूतियापा']);
    // With the nukta written either way, and reported as written.
    expect(forbiddenWords('भोसड़ी')).toEqual(['भोसड़ी']);
    expect(forbiddenWords('हरामज़ादा')).toEqual(['हरामज़ादा']);
    expect(forbiddenWords('ఈ design లంజకొడుకు లాంటిది')).toEqual(['లంజకొడుకు']);
    expect(forbiddenWords('chutiya design')).toEqual(['chutiya']);
    for (const text of ['मसाला, गांडीव, लंदन, लंडन, हराम, साला', 'దెంగ్యూ fever, మడ్డి, రెండు servers గుద్దుకున్నాయి']) {
      expect(forbiddenWords(text), text).toEqual([]);
    }
  });

  it('reads only the words right before a "you", however much text comes before them', () => {
    const before = 'Round robin sends each request to the next server. '.repeat(8);
    expect(forbiddenWords(`${before}Think you're dumb? You're not.`)).toEqual([]);
    expect(forbiddenWords(`${before}I think you're stupid.`)).toEqual(["you're stupid"]);
    expect(forbiddenWords(`${before}Only fools skip health checks, and this trick only fools the health check.`)).toEqual(['Only fools']);
  });

  it('passes the titles, descriptions and narration the channels use, in each language and in either script', () => {
    const lines: Record<Language, string[]> = {
      en: [
        'Load Balancing explained in 59 seconds',
        '3 MCP servers, none can read your whole chat | Host, Client, Server',
        'Your LLM never calls the MCP server | How a Tool Call Flows',
        'Tests pass, but your agent calls the wrong tool | Tool Call Evals',
        'Why one server is never enough, how a load balancer spreads requests with round robin, and how health checks route around a crashed server.',
        'Your app runs on one server. Then it goes viral. Thousands of requests land on the same machine, the CPU maxes out, and it dies.',
        'Dengue fever, dengue’s season, dengues',
      ],
      // Hindi titles are written in Latin letters, the narration in Devanagari with the technical terms in English.
      hi: [
        'Viral hote hi app crash kyun? Load Balancing in 59 seconds | System Design Hindi',
        '3 MCP servers, ek bhi aapki poori chat nahi padh sakta | MCP in Hindi',
        'Tests pass, phir bhi galat tool call? Tool Call Evals | MCP in Hindi',
        // "denge", "dengi" and "dengey": will give.
        'Load Balancing 59 second mein samjha denge | System Design Hindi',
        'Sharding ki trick aaj sikha dengi | System Design Hindi',
        'Ek baar dekh lo, phir sab clear ho jayega, guarantee denge',
        'Aaj hum samjha dengey ki cache kaise kaam karta hai',
        'Server down? Chutti cancel! Load Balancing samjho',
        'Viral होते ही app crash क्यों हो जाता है? क्योंकि वो एक ही server पर चलता है।',
        'हम आपको 59 seconds में समझा देंगे।',
      ],
      // Telugu titles too, with the dative "-ku" after nouns in "-pu": to the mistake, the risk, the fire, the change,
      // towards, to the call, to the shape, to the guard; and "poku", don't go.
      te: [
        'Okka server enduku chaladu? Load Balancing in 59 seconds | System Design Telugu',
        '3 MCP servers, okkati kuda mee full chat chadavaledu | MCP in Telugu',
        'LLM eppudu MCP server ni call cheyadu, mari evaru? | MCP in Telugu',
        'Ee tappuku karanam enti? | System Design Telugu',
        'Data loss muppuku solution enti? | System Design Telugu',
        'Server ki nippuku antukunte? Load Balancing in 59 seconds',
        'Ee maarpuku reason enti? Cache invalidation | System Design Telugu',
        'Load balancer vaipuku requests ela veltayi?',
        'API pilupuku reply enduku late? | MCP in Telugu',
        'Cache ki roopuku teda enti? | System Design Telugu',
        'Ee kaapuku evaru reply istharu? | MCP in Telugu',
        'Production ki direct ga poku! | System Design Telugu',
        'Dengue fever lanti outage | System Design Telugu',
        'మీ app ఒక్క server మీదే run అవుతోందా? Viral అయిన రోజే down అవుతుంది.',
        'ఈ తప్పుకు కారణం ఏంటి? Server వైపుకు requests వెళ్తాయి, ఈ మార్పుకు reason ఇదే.',
      ],
    };
    for (const language of LANGUAGES) {
      for (const text of lines[language]) {
        // As the validator checks it, in its own language, and as a text whose language is not given.
        expect(forbiddenWords(text, language), `${language}: ${text}`).toEqual([]);
        expect(forbiddenWords(text), `${text}`).toEqual([]);
      }
    }
  });

  it('finds nothing in any committed storyboard or in the guide examples', () => {
    for (const file of fs.readdirSync(STORYBOARDS).filter((name) => name.endsWith('.json'))) {
      expect(validateStoryboard(JSON.parse(fs.readFileSync(path.join(STORYBOARDS, file), 'utf8'))).issues.filter((issue) => /no tone allows/.test(issue.message)), file).toEqual([]);
    }
    for (const language of LANGUAGES) {
      expect(forbiddenWords(GUIDE_EXAMPLE_SCENE.narration[language]!), language).toEqual([]);
      expect(forbiddenWords(GUIDE_ROAST_NARRATION[language]!), language).toEqual([]);
      const meta = GUIDE_EXAMPLE_YOUTUBE[language];
      expect(forbiddenWords([meta.title, meta.description, ...meta.tags, ...meta.hashtags].join('\n')), language).toEqual([]);
    }
  });
});

describe('the validator', () => {
  it('refuses them in a storyboard written by hand, wherever they are: narration, on-screen text and YouTube text', () => {
    const rude = sample();
    rude.persona = {en: 'roast'};
    rude.scenes[1]!.narration.en = `You absolute clown. ${rude.scenes[1]!.narration.en}`;
    rude.scenes[1]!.narration.hi = `${rude.scenes[1]!.narration.hi} चूतियापा।`;
    rude.youtube.en = {...rude.youtube.en, title: 'WTF is a load balancer | Load Balancing', tags: [...rude.youtube.en.tags, 'f*ck downtime']};
    const visual = rude.scenes[0]!.visual;
    if (visual.type !== 'diagram') throw new Error('the sample storyboard changed');
    visual.nodes[0]!.label = 'Sh*t Server';

    // What `validate`, CI, the MCP tools and `produce` run.
    const inspection = inspectStoryboard(rude, LANGUAGES);
    expect(inspection.ok).toBe(false);
    const refused = inspection.issues.filter((issue) => issue.level === 'error' && /no tone allows/.test(issue.message)).map((issue) => `${issue.path}: ${issue.message.split(':')[0]}`);
    expect(refused).toEqual([
      'scenes[0].visual.nodes[0].label: remove "Sh*t"',
      'scenes[1].narration.en: remove "You absolute clown"',
      'scenes[1].narration.hi: remove "चूतियापा"',
      'youtube.en.title: remove "WTF"',
      `youtube.en.tags[${rude.youtube.en.tags.length - 1}]: remove "f*ck"`,
    ]);
    expect(inspection.issues.find((issue) => issue.path === 'scenes[1].narration.en')?.message).toBe(
      'remove "You absolute clown": no tone allows profanity or calling anyone a name. A roast aims at the decision, never at the person',
    );
  });

  it('reads each field in its own language: "dengey" is "will give" in the Hindi title and the swear word in the Telugu one', () => {
    const board = sample();
    board.youtube.hi = {...board.youtube.hi!, title: 'Load Balancing 59 second mein samjha dengey | System Design Hindi'};
    board.youtube.te = {...board.youtube.te!, title: 'Ee design ni dengey | System Design Telugu', tags: [...board.youtube.te!.tags, 'dengi']};
    board.scenes[0]!.narration.te = `${board.scenes[0]!.narration.te} denge.`;
    board.youtube.en = {...board.youtube.en, tags: [...board.youtube.en.tags, 'denge']};
    const refused = validateStoryboard(board)
      .issues.filter((issue) => /no tone allows/.test(issue.message))
      .map((issue) => `${issue.path}: ${issue.message.split(':')[0]}`);
    expect(refused).toEqual([
      'scenes[0].narration.te: remove "denge"',
      `youtube.en.tags[${board.youtube.en.tags.length - 1}]: remove "denge"`,
      'youtube.te.title: remove "dengey"',
      `youtube.te.tags[${board.youtube.te.tags.length - 1}]: remove "dengi"`,
    ]);
  });
});

describe("README's account of the guard", () => {
  // The paragraph README gives the roast's rules and the guard, and what it says of every example it quotes there.
  const paragraph = fs
    .readFileSync('README.md', 'utf8')
    .split('\n')
    .find((line) => line.startsWith('**What the roast may and may not do.**'));
  /** Refused: names and insults in the wordings the guard knows, and the insults it knows in a reassurance's words. */
  const REFUSED = [
    'you guys are idiots',
    "you're just an idiot",
    "don't be an idiot",
    'can you stop being an idiot?',
    'only an idiot would',
    "it's only fools who",
    "if you're an idiot",
    "unless you're stupid, you'd use a queue",
    "I feel you're an idiot",
    "I can't believe you're so stupid",
    "who wouldn't call you a clown?",
    "name one person who wouldn't call you a clown",
    "think you're clueless? You are",
    "I'm not saying you're dumb. You just are",
  ];
  /** Passed: the reassurances and the conditions on where the viewer stands. */
  const REASSURANCES = [
    "it doesn't mean you're dumb",
    "don't feel like you're stupid for asking",
    "it's okay to feel like you're clueless",
    "think you're clueless? You're not",
    "if you're clueless about caching, start here",
    "if you're a noob, start here",
    'never be clueless about caching again',
  ];
  /** Passed too, though each is an insult: the paraphrases README says a word guard cannot catch. */
  const PARAPHRASES = [
    "who out there wouldn't call you a clown?",
    "good luck finding anyone who wouldn't call you a clown",
    "think you're clueless? Of course you are",
    "I can't stop thinking you're an idiot",
    'engineers who skip backups are idiots',
  ];
  /** Everyday Hindi and Telugu in Latin letters, each in its language. */
  const EVERYDAY: Array<[string, Language]> = [
    ['samjha denge', 'hi'],
    ['tappuku', 'te'],
  ];
  /** Everyday Hindi and a Telugu swear word: passed in Hindi text only. */
  const HINDI_ONLY = ['denge', 'dengi', 'dengey', 'dengee', 'dengein', 'dengay'];
  /** A word the paragraph quotes as a word, not as a line. */
  const WORDS = ['unless'];

  it('says plainly that a word guard cannot catch every paraphrase, and gives every example it quotes the verdict it says', () => {
    expect(paragraph).toBeDefined();
    expect(paragraph).toContain('cannot catch every paraphrase');
    // Every quoted example is one of these, so none is added without its verdict being checked here.
    const quoted = [...paragraph!.matchAll(/"([^"]+)"/gu)].map((match) => match[1]!);
    expect([...quoted].sort()).toEqual([...REFUSED, ...REASSURANCES, ...PARAPHRASES, ...EVERYDAY.map(([text]) => text), ...HINDI_ONLY, ...WORDS].sort());
    for (const language of ['en', undefined] as const) {
      for (const text of REFUSED) expect(forbiddenWords(text, language), `refused: ${text}`).not.toEqual([]);
      for (const text of [...REASSURANCES, ...PARAPHRASES]) expect(forbiddenWords(text, language), `passed: ${text}`).toEqual([]);
    }
    for (const [text, language] of EVERYDAY) expect(forbiddenWords(text, language), text).toEqual([]);
    for (const word of HINDI_ONLY) {
      expect(forbiddenWords(word, 'hi'), `hi: ${word}`).toEqual([]);
      for (const language of ['te', 'en'] as const) expect(forbiddenWords(word, language), `${language}: ${word}`).toEqual([word]);
    }
  });
});
