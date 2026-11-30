/**
 * Words no video says or shows, whoever wrote the storyboard: the guard, and
 * the validator that runs it, which is what `validate`, CI, the MCP tools,
 * `produce` and the script writer all go through.
 */
import fs from 'node:fs';
import path from 'node:path';
import {describe, expect, it} from 'vitest';
import {forbiddenWords} from '../../src/core/forbidden';
import {LANGUAGES} from '../../src/core/languages';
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

  it('leaves a teacher alone: a condition or a reassurance is not an insult, and neither is a jab at a design', () => {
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
