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
      '#systemdesign #backend @agentchains #c #f1 #100daysofcode',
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
        // "denge" and "dengi": will give.
        'Load Balancing 59 second mein samjha denge | System Design Hindi',
        'Sharding ki trick aaj sikha dengi | System Design Hindi',
        'Ek baar dekh lo, phir sab clear ho jayega, guarantee denge',
        'Server down? Chutti cancel! Load Balancing samjho',
        'Viral होते ही app crash क्यों हो जाता है? क्योंकि वो एक ही server पर चलता है।',
        'हम आपको 59 seconds में समझा देंगे।',
      ],
      // Telugu titles too, with the dative "-ku" after nouns in "-pu": to the mistake, the risk, the fire, the change, towards, to the call.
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
        'మీ app ఒక్క server మీదే run అవుతోందా? Viral అయిన రోజే down అవుతుంది.',
        'ఈ తప్పుకు కారణం ఏంటి? Server వైపుకు requests వెళ్తాయి, ఈ మార్పుకు reason ఇదే.',
      ],
    };
    for (const language of LANGUAGES) for (const text of lines[language]) expect(forbiddenWords(text), `${language}: ${text}`).toEqual([]);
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
});
