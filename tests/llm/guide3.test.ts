/**
 * The guide to the storyboard of a 3-minute Short (src/llm/guide3.ts): the file in docs is what it writes, its
 * numbers are the template's, it teaches the template of 14 December 2026 with the delivery of 15 December and none of
 * what they removed, what it quotes of video 1 remade is what the storyboard of it says, its delivery tags and all, and
 * what it shows as an example is a scene the schema takes.
 */
import fs from 'node:fs';
import {describe, expect, it} from 'vitest';
import {FORMATS} from '../../src/core/format';
import {DELIVERY_TAG_NAMES, parseNarration} from '../../src/core/narration';
import {LANGUAGE_INFO} from '../../src/core/languages';
import {SCENE_ROLES, VISUAL_V2_TYPES, codeStepSchema, cuedOf, sceneV2Schema, storyboardV2Schema} from '../../src/core/storyboard';
import {SHORT3_RULES, TAG_RULES, narrationCharsAt, outroClose, outroLine, outroNext, validateStoryboard} from '../../src/core/validate';
import {storyboardGuide} from '../../src/llm/guide';
import {
  GUIDE3_AGENDA,
  GUIDE3_BEATS,
  GUIDE3_CHANNEL,
  GUIDE3_CODE,
  GUIDE3_DIAGRAM,
  GUIDE3_HARDWARE,
  GUIDE3_ENDING,
  GUIDE3_FLOW,
  GUIDE3_HOOK,
  GUIDE3_HOOK_MIN_CHARS,
  GUIDE3_PACE,
  GUIDE3_PACING,
  GUIDE3_VOICE,
  GUIDE3_RECAP,
  GUIDE3_SERIES,
  GUIDE3_SUBSCRIBE_AIM,
  outroTopics,
  short3Guide,
  video1Estimate,
} from '../../src/llm/guide3';
import {GUIDE3_DOC_PATH} from '../../src/llm/write-guide-doc';
import {useTestChannel} from '../pipeline/project';

useTestChannel();

/** Video 1 remade on the template: the guide's model. */
const remade = () => storyboardV2Schema.parse(JSON.parse(fs.readFileSync('tests/fixtures/shorts3/the-template.json', 'utf8')));

describe('short3Guide', () => {
  const guide = short3Guide();

  it('is exactly what docs/STORYBOARD_GUIDE_3MIN.md contains', () => {
    const doc = fs.existsSync(GUIDE3_DOC_PATH) ? fs.readFileSync(GUIDE3_DOC_PATH, 'utf8') : null;
    expect(doc === guide, 'docs/STORYBOARD_GUIDE_3MIN.md is out of date with src/llm/guide3.ts (or with the version 2 schema or SHORT3_RULES). Regenerate it: npm run guide').toBe(true);
  });

  it('is a chapter of its own: the guide the 59-second storyboards are written from says nothing of it', () => {
    const first = storyboardGuide();
    for (const word of ['schemaVersion 2', 'short3', '`agenda`', '`recap`', 'content/shorts3', '`why`', 'hookLine']) expect(first, word).not.toContain(word);
  });

  it('names every role, every picture and every step of the pictures only it has', () => {
    for (const role of SCENE_ROLES) expect(guide).toContain(`\`${role}\``);
    for (const type of VISUAL_V2_TYPES) expect(guide).toContain(`\`${type}\``);
    for (const option of codeStepSchema.options) expect(guide).toContain(`| \`${option.shape.do.value}\` |`);
    expect(guide).toContain('**`count`.**');
    expect(guide).toContain('**`build`.**');
    // What a diagram of a 3-minute Short says beyond version 1: every field of a count, a stamp, a medium and a lock.
    for (const field of ['decimals', 'where', 'turn']) expect(guide).toContain(`| \`${field}\` |`);
    expect(guide).toContain('**`stamp`.**');
    for (const stamp of ['ok', 'fail', 'locked', 'unlocked', 'none']) expect(guide).toContain(`"${stamp}"`);
    expect(guide).toContain('**`medium` on an arrow.**');
    expect(guide).toContain('**`"lock": true` on `send` and `broadcast`.**');
    expect(guide).toContain('- `terms`: the words the video teaches');
  });

  it("states the template's numbers as they are", () => {
    const {maxPlayedSeconds, minOutroSeconds, still} = SHORT3_RULES;
    // The budget of the channel's voice, played at its tempo and its ending at the ending's.
    const narrationChars = narrationCharsAt(GUIDE3_VOICE.tempo, GUIDE3_VOICE.endingTempo);
    // At the pace measured on 20 December 2026 (0.98) and by how the voice's takes played (21 December and Day 5, all
    // nineteen: the four second takes of 21 December put the floor 5 characters higher, Day 5's three moved nothing), for
    // videos that play 2:45 to 2:57
    // (tests/core/short3-takes.test.ts).
    expect(narrationChars).toEqual({min: 2680, max: 2710});
    expect(guide).toContain(`| ${narrationChars.min} to ${narrationChars.max} for 21 scenes; about 6 fewer for each scene more, and more for each scene fewer |`);
    expect(guide).toContain(
      "For a video of 21 scenes, as video 1 remade has, it is 2,680 to 2,710 for the channel's voice, played at 1.05 with its ending at 1 (and 2,390 to 2,540 for it played as recorded, a voice none of whose takes are measured, held to 2:45 to 2:55 as estimated), each end rounded inwards to 5: a narrow budget, since the takes spread over most of the window.",
    );
    // Each storyboard is held to the budget of its own scenes, which the guide says, with the two ends of the schema.
    expect(guide).toContain('for the channel\'s voice, 2,755 to 2,785 for 8 scenes, the fewest, and 2,640 to 2,670 for 28, the most. `validate` holds each storyboard to the budget of its own scenes');
    expect(narrationCharsAt(GUIDE3_VOICE.tempo, GUIDE3_VOICE.endingTempo, 8)).toEqual({min: 2755, max: 2785});
    expect(narrationCharsAt(GUIDE3_VOICE.tempo, GUIDE3_VOICE.endingTempo, 28)).toEqual({min: 2640, max: 2670});
    expect(guide).toContain('at the top of the budget there is room for 2 more `[pause]` before the cap of 178 s played by the take that played longest (an estimate of 179.3 s), whatever the number of scenes');
    expect(guide).toContain(`| at most 179.3 s, which the take that played longest would play for ${maxPlayedSeconds} s |`);
    expect(guide).toContain('between 0:40 and 1:05');
    expect(guide).toContain(`at least ${minOutroSeconds} s`);
    expect(guide).toContain(`never over ${still.errorSeconds} s`);
    const length = FORMATS.short3.length;
    expect(length.kind === 'fitted' && guide.includes(`${length.minSeconds} to ${length.maxSeconds} s`)).toBe(true);
    expect(guide).not.toMatch(/undefined|NaN|\[object Object\]/);
  });

  it('teaches the template of 14 December: one question, the hook line, the scenes in their order, and what it removed only as what never to say', () => {
    for (const heading of ['## 3. The template: one question, one answer', '### 3.2 The order of the scenes', '## 4. Video 1, scene by scene', '## 5. The hook', '### 5.1 The formula', '## 6. Moving between ideas, with no numbers', '## 7. Plain words', '### 8.1 The why scene', '### 8.2 The recap, without counting', '### 8.4 The next scene', '### 8.5 The outro', '## 9. What `validate --format short3` checks']) {
      expect(guide, heading).toContain(heading);
    }
    expect(guide).toContain('> **Can + <something the viewer already uses or knows> + <doing something that sounds impossible for it>?**');
    expect(guide).toContain(`> **${GUIDE3_CHANNEL.hookLine}**`);
    expect(guide).toContain('There is **no `agenda` scene**');
    expect(guide).toContain('**Never say:**');
    // The old template's lines, nowhere as an instruction or an example to follow.
    const lines = guide.split('\n');
    for (const old of ['Three parts:', 'Three parts.', 'Part one,', 'Three things to keep', 'Why can [the running example]', 'Nothing connects the two. MCP does.', 'One: ']) {
      for (const line of lines.filter((candidate) => candidate.includes(old))) {
        expect(/^\*\*Never say:\*\*|^- Anything between the question|^\| No list read aloud|^\| No plan or part read aloud/.test(line), `"${old}" is in the guide as something to say: ${line}`).toBe(true);
      }
    }
    expect(guide).not.toMatch(/"Three parts: \[part one\]/);
    // Nor the old endings: "Next video:", "Next lesson:" and "Next episode:" only as what not to say, or as what the outros
    // voiced before say.
    expect(guide).not.toContain('to follow the series');
    for (const old of ['Next episode:', 'Next video:', 'Next lesson:']) {
      for (const line of lines.filter((candidate) => candidate.includes(old))) {
        expect(
          /Never "Next video:", "Next lesson:" or "Next episode:"|not "Next video:", "Next lesson:" or "Next episode:"|says "Next episode:" and names the channel as it was named then|says "Next video:", which the line of 15 December replaced/.test(line),
          `"${old}" is in the guide as something to say: ${line}`,
        ).toBe(true);
      }
    }
    // The cards stay for the storyboards made before.
    expect(guide).toContain('## 14. `agenda` and `recap` cards: older storyboards only');
  });

  it("times the story beat by beat by video 1's estimate, and gives the hook its fewest and most characters", () => {
    // Every scene of video 1 in one beat, in order.
    expect(GUIDE3_BEATS.flatMap((beat) => beat.ids)).toEqual(GUIDE3_FLOW.map((scene) => scene.id));
    expect(guide).toContain('### 3.4 Beat by beat');
    // At the voice as heard, played at its tempo of 1.05 and its ending as recorded, every pause of its tags included:
    // video 1, lengthened on 21 December 2026 for the owner's 2:45 to 3:00, is estimated at about 178 s, which the
    // voice's takes so far would play in 167 to 177 s.
    for (const row of [
      '| Hook | `hook` | 0:00 to 0:07: `hook` | The question and the hook line: 95 to 149 characters |',
      '| Start | 1 or 2 `teach` | 0:07 to 0:20: `model`, `shop` |',
      '| The turn | 1 or 2 `teach` | 0:37 to 0:52: `fix`, `server` |',
      '| Subscribe | `subscribe` | 0:52 to 0:55: `ask` | The channel\'s line, word for word. It starts between 0:40 and 1:05; aim for 0:50 to 1:00, right after the fix is shown |',
      '| Follow the example | 4 or 5 `teach` | 1:31 to 2:14: `list`, `tool`, `request`, `consent` |',
      '| Why | `why` | 2:28 to 2:32: `why` | The hook, asked back: 40 to 80 characters |',
      '| Next | `next` | 2:43 to 2:48: `next` | What the example just did, the twist, a short question: 55 to 70 characters, then a [long pause]; with the outro, heard for 13 s or more |',
      '| Outro | `outro` | 2:49 to 2:57: `outro` | The ask, the next video, then subscribe: its words spoken for 6.2 to 7.3 s as recorded, which is how the ending is heard |',
    ]) {
      expect(guide, row).toContain(row);
    }
    // Each scene of video 1 with its spoken characters, its tags not counted, and its start, as the template's table of video 1 has them.
    const estimate = video1Estimate(GUIDE3_PACING);
    const {scenes} = estimate;
    expect(scenes.map((scene) => scene.characters).reduce((sum, characters) => sum + characters, 0)).toBe(2693);
    // Its ending, as the standard ending has it: heard for 13 s or more.
    expect(estimate.ending).toBeGreaterThanOrEqual(SHORT3_RULES.series.endingSeconds.warning);
    expect(guide).toContain(`and its ending, the next scene and the outro, is heard for about ${estimate.ending.toFixed(1)} s.`);
    for (const [id, characters, start] of [['hook', 100, '0:00.3'], ['model', 94, '0:07.3'], ['ask', 34, '0:52.9'], ['rehook', 144, '1:22.0'], ['why', 58, '2:28.5'], ['outro', 110, '2:49.5']] as const) {
      const entry = GUIDE3_FLOW.find((scene) => scene.id === id)!;
      expect(guide, id).toContain(`| ${entry.says} | ${characters} | ${start} |`);
    }
    // The subscribe line aimed inside the window validate holds it to, where video 1 has it.
    const {subscribeStart} = SHORT3_RULES;
    expect(GUIDE3_SUBSCRIBE_AIM.min).toBeGreaterThanOrEqual(subscribeStart.min);
    expect(GUIDE3_SUBSCRIBE_AIM.max).toBeLessThanOrEqual(subscribeStart.max);
    const ask = scenes[GUIDE3_FLOW.findIndex((scene) => scene.role === 'subscribe')]!.start;
    expect(ask).toBeGreaterThanOrEqual(GUIDE3_SUBSCRIBE_AIM.min);
    expect(ask).toBeLessThanOrEqual(GUIDE3_SUBSCRIBE_AIM.max);
    // The hook: the template's fewest characters, and the most the hook's time allows at the voice's pace; video 1's in between.
    expect(GUIDE3_HOOK_MIN_CHARS).toBe(95);
    expect(guide).toContain('| The hook | 95 to 149 characters, the question, the day line and the hook line: at most 9.2 s, its pauses included (141 characters with a [pause]) |');
    expect(guide).toContain('The hook is 95 to 149 characters, the question and the hook line');
    const hook = Array.from(parseNarration(GUIDE3_SERIES.hook).text).length;
    expect(hook).toBeGreaterThanOrEqual(GUIDE3_HOOK_MIN_CHARS);
    expect(hook).toBeLessThanOrEqual(149);
    // The day line (19 December 2026) counts towards the hook's time: day one's, with its space, leaves the rest to the
    // question and the hook line, and no room for a [pause] (at the pace measured on 20 December).
    expect(guide).toContain('The day line counts too: "Day one of learning AI, from zero to hero." is 43 characters with its space, about 2.6 s, so a hook with it leaves about 106 characters to the question and the hook line, and no room for a [pause]');
  });

  it('gives what validate checks, at the levels it checks them, with the numbers its rules hold', () => {
    const {hookQuestionWords, hookSeconds, writtenHookWords, whyChars, recapChars, sentenceWords, nextChars, outroSeconds, outroTopicChars, endingSeconds} = SHORT3_RULES.series;
    for (const row of [
      "| The hook's first sentence is a question: it ends on a question mark | error |",
      '| The hook ends with `brand.hookLine`, word for word (English) | error, a warning once voiced |',
      '| The hook is its question, the day line and the hook line, nothing else (English); at most three sentences besides the day line (Hindi, Telugu) | error, a warning once voiced |',
      '| The second sentence of the hook of a video in a day of `content/lessons.json` is the day line, with that day\'s number: "Day <N> of learning AI, from zero to hero." word for word (English); "Day", N and "zero to hero" (Hindi, Telugu) | error, a warning once voiced |',
      '| The question does not open with "Why" (English) | error, a warning once voiced |',
      '| The question does not open with "How" (English) | warning |',
      `| The question has at most ${hookQuestionWords.warning} words (English) | warning; an error over ${hookQuestionWords.error} (a warning once voiced) |`,
      `| The hook is estimated at ${hookSeconds} s or less, the pauses of its tags included: about 149 characters in English, 141 with a [pause] | warning |`,
      `| The written hook line (\`hook\`) shares a word with the spoken question and has at most ${writtenHookWords} words | warning |`,
      '| No `agenda` scene | error, a warning once voiced |',
      '| A `why` scene, right before the recap | error, a warning once voiced |',
      '| The why scene is one sentence that ends on a question mark | error |',
      `| The why scene is ${whyChars.min} to ${whyChars.max} characters, and shares at least two words with the hook's question (English) | warning |`,
      `| The recap opens on an answer, not a question, and is ${recapChars.min} to ${recapChars.max} characters (English) | warning |`,
      `| No sentence over ${sentenceWords} words, past the hook (English) | warning |`,
      '| The subscribe scene says `brand.subscribeLine` word for word (English) | error, a warning once voiced |',
      `| The next scene is ${nextChars.warning.min} to ${nextChars.warning.max} spoken characters | warning; an error under ${nextChars.error.min} or over ${nextChars.error.max} (a warning once voiced) |`,
      `| The outro's words are estimated at ${outroSeconds.min} to ${outroSeconds.max} s, at the pace its voice records at (before any tempo, without the pauses of its tags) | warning |`,
      `| The ending, the next scene and the outro, is heard for ${endingSeconds.warning} s or more, at the pace of the ending, the pauses of its tags included | warning; an error under ${endingSeconds.error} s (a warning once voiced) |`,
      '| The outro opens with `brand.outroAsk`, word for word: "Want to know?" (English) | error, a warning once voiced |',
      '| Then it says what comes next: "Watch the next video: <the next topic>."; not "Next video:", "Next lesson:" or "Next episode:" (English) | error, a warning once voiced |',
      '| After the last video of a day in `content/lessons.json`, the topic it names is the next lesson\'s title, in any case and with or without its commas (English) | error, a warning once voiced |',
      '| An outro that says nothing of what comes next, or, on a channel with no ask, opens on anything else (English) | error |',
      `| It names a topic of at most ${outroTopicChars} characters (English) | error, a warning once voiced |`,
      `| A word in square brackets is one of the delivery tags: ${DELIVERY_TAG_NAMES.map((name) => `\`[${name}]\``).join(', ')} | error |`,
      '| A tag is written between words, never inside a word or a cue marker, and every bracket opens or closes a tag | error |',
      '| No delivery tag in on-screen text: labels, notes, the title, the kicker, the written hook line, part titles | error |',
      `| At most ${TAG_RULES.mostPerScene} delivery tags in a scene, and at most ${TAG_RULES.mostPerSceneOverall} a scene over the narration | warning |`,
      '| The outro says the phrase "Subscribe to Akhil Reddy Danda": `brand.spokenName` right after "Subscribe to", in quotes or not (English); in Hindi and Telugu, it says `brand.spokenName` | error, a warning once voiced |',
      '| It ends on "Subscribe to Akhil Reddy Danda so you don\'t miss it.", word for word, and says nothing between the ask, what comes next and that close (English) | error, a warning once voiced |',
    ]) {
      expect(guide, row).toContain(row);
    }
    for (const setting of ['`brand.spokenName`', '`brand.hookLine`', '`brand.subscribeLine`', '`brand.outroAsk`', '`spokenSha256`']) expect(guide).toContain(setting);
  });

  it("asks for the channel's name, hook line, subscribe line and outro ask as config/channel.json has them", () => {
    // The shipped config, not the test channel: the guide is written for the owner's channel.
    const {brand} = JSON.parse(fs.readFileSync('config/channel.json', 'utf8')) as {brand: {spokenName?: string; hookLine?: string; subscribeLine?: string; outroAsk?: string}};
    expect(GUIDE3_CHANNEL, 'brand.spokenName, brand.hookLine, brand.subscribeLine or brand.outroAsk changed: set GUIDE3_CHANNEL in src/llm/guide3.ts to them, then run npm run guide').toEqual({
      spokenName: brand.spokenName,
      hookLine: brand.hookLine,
      subscribeLine: brand.subscribeLine,
      outroAsk: brand.outroAsk,
    });
    expect(guide).toContain(`> **${GUIDE3_CHANNEL.outroAsk} Watch the next video: <the next topic>. Subscribe to ${GUIDE3_CHANNEL.spokenName} so you don't miss it.**`);
    expect(outroLine(GUIDE3_CHANNEL)).toBe("Want to know? Watch the next video: <the next topic>. Subscribe to Akhil Reddy Danda so you don't miss it.");
    expect(guide).toContain(`The channel's line, word for word: "${GUIDE3_CHANNEL.subscribeLine}"`);
    // Video 1 says them.
    expect(GUIDE3_SERIES.hook.endsWith(` ${GUIDE3_CHANNEL.hookLine}`)).toBe(true);
    expect(GUIDE3_SERIES.subscribe).toBe(GUIDE3_CHANNEL.subscribeLine);
    // It names the video after it on the MCP day, its network layer, and reads its ending as the standard ending does.
    expect(GUIDE3_SERIES.outro).toBe(`[curious] ${GUIDE3_CHANNEL.outroAsk} [pause] ${outroNext('where the seconds go')} [warmly] ${outroClose(GUIDE3_CHANNEL.spokenName)}`);
    expect(GUIDE3_SERIES.next).toBe('[thoughtful] Order forty two came back in seconds. [pause] But where did those seconds go? [long pause]');
    // The channel's name as it is written is never one to say.
    expect(guide).toContain('never "Akhilreddydanda", as it is written on screen, which a voice could misread as one word');
  });

  it("is written for the channel's English voice as config/channel.json has it: its pace as recorded, the tempo it teaches at and the tempo of its ending", () => {
    // The shipped config, not the test channel: the guide is written for the owner's voice.
    const {voice} = JSON.parse(fs.readFileSync('config/channel.json', 'utf8')) as {voice: {voices: Record<'en' | 'hi' | 'te', {pace?: number; tempo?: number; endingTempo?: number}>}};
    const en = voice.voices.en;
    expect({pace: en.pace ?? 1, tempo: en.tempo ?? 1, endingTempo: en.endingTempo ?? en.tempo ?? 1}, "voice.voices.en's pace, tempo or ending tempo changed: set GUIDE3_VOICE in src/llm/guide3.ts to them, then run npm run guide").toEqual(GUIDE3_VOICE);
    // The owner's voice D of 15 December: a twentieth faster while it teaches, and its ending as recorded. Its pace was
    // measured again on 20 December 2026, over 31 takes: 0.98, where 19 takes had given 0.94.
    expect(GUIDE3_VOICE).toEqual({pace: 0.98, tempo: 1.05, endingTempo: 1});
    expect(GUIDE3_PACE).toBe(1.029);
    expect(GUIDE3_PACING).toEqual({pace: 1.029, ending: 0.98});
    // Hindi is played as recorded. The owner's Telugu clone reads 1.11 times the Telugu rate (measured over its takes of
    // days 1 and 2, 20 December), so it is played a little slower; the guide is written for the English voice either way.
    expect([voice.voices.hi.tempo, voice.voices.te.pace, voice.voices.te.tempo]).toEqual([undefined, 1.11, 0.94]);
    expect(guide).toContain('It speaks at a pace of 0.98 as recorded (as `yts pace` measures it from its takes), and is played a twentieth faster while it teaches, at a tempo of 1.05');
    expect(guide).toContain('so it is heard at 1.029 there: about 16.3 characters a second.');
    expect(guide).toContain('Its ending, the next scene and the outro, is played as recorded (`endingTempo`: 1), and heard at 0.98: about 15.5 characters a second.');
    expect(guide).toContain('The estimate gives 0.35 s between scenes, 0.5 s for a `[pause]` and 1.1 s for a `[long pause]`');
  });

  it('teaches the delivery of 15 December: the tags, where they go, about one a scene, and the standard ending', () => {
    expect(guide).toContain('### 8.7 Delivery: tags, pauses and a slow ending');
    for (const name of DELIVERY_TAG_NAMES) expect(guide, name).toContain(`| \`[${name}]\` |`);
    expect(guide).toContain(`never more than ${TAG_RULES.mostPerScene} in a scene`);
    // The standard ending, with what a writer fills in in angle brackets, apart from the tags.
    expect(GUIDE3_ENDING).toBe("[thoughtful] <the cliffhanger>. [pause] <the open question>? [long pause] [curious] Want to know? [pause] Watch the next video: <the next topic>. [warmly] Subscribe to Akhil Reddy Danda so you don't miss it.");
    expect(guide).toContain(`> **${GUIDE3_ENDING}**`);
    expect(parseNarration(GUIDE3_ENDING).tagProblems).toEqual([]);
    // Video 1 ends on it, and is heard for 13 s or more there.
    expect(guide).toContain(`Video 1's: "${GUIDE3_SERIES.next}" then "${GUIDE3_SERIES.outro}", heard for about`);
    // A voiced narration with tags added is voiced still, as the spoken fingerprint has its words.
    expect(guide).toContain('keeps counting as voiced when tags are added to it');
    // Video 1 remade uses them about once a scene, and never more than three in one.
    const tags = remade().scenes.map((scene) => parseNarration(scene.narration.en).tags.length);
    expect(Math.max(...tags)).toBeLessThanOrEqual(TAG_RULES.mostPerScene);
    expect(tags.reduce((sum, count) => sum + count, 0) / tags.length).toBeLessThanOrEqual(1);
  });

  it("gives the topics the outro can name: the line with them is inside the window validate holds it to, at the pace the voice records at, up to the longest topic the series takes", () => {
    // The voice as heard, its teaching at its tempo and its ending as recorded: the window is held at the pace it records at, whatever the tempo.
    const voice = {pace: (): number => GUIDE3_PACE, voiceTempo: (): number => GUIDE3_VOICE.tempo, endingTempo: (): number => GUIDE3_VOICE.endingTempo};
    const rate = LANGUAGE_INFO.en.charsPerSecond * GUIDE3_VOICE.pace;
    const topics = outroTopics(rate);
    // The window is a length of the subscribe card, 6.2 to 7.3 s. At the pace measured on 20 December 2026 (0.98), with
    // the channel's name of 24 December in the line, it takes a topic of 6 to 23 characters: one under the topic's own limit.
    expect(topics).toEqual({least: 6, most: 23});
    expect(SHORT3_RULES.series.outroTopicChars).toBe(topics.most + 1);
    expect(guide).toContain('the line with a topic of 6 to 23 characters');
    /** What validate says of video 1's outro naming a topic of `count` characters. */
    const outroWith = (count: number): string[] => {
      const board = remade();
      const at = board.scenes.findIndex((scene) => scene.role === 'outro');
      board.scenes[at]!.narration.en = `{next}${outroLine(GUIDE3_CHANNEL, outroNext('t'.repeat(count)))}`;
      return validateStoryboard(board, {format: 'short3', ...voice, series: GUIDE3_CHANNEL}).issues.filter((issue) => issue.path === `scenes[${at}].narration.en`).map((issue) => issue.message);
    };
    const {least, most} = topics;
    expect(outroWith(least), `${least}`).toEqual([]);
    expect(outroWith(most), `${most}`).toEqual([]);
    // One character fewer is said in less than the window, one more in more; two more are past the topic's own limit too.
    expect(outroWith(least - 1), `${least - 1}`).toEqual([expect.stringMatching(/^the outro is spoken in 6\.1s \(estimated at its voice's pace of 1\.029, 0\.98 in its ending\); the series' outro takes 6\.2 to 7\.3s, .* Add about 2 characters\.$/)]);
    expect(outroWith(most + 1), `${most + 1}`).toEqual([expect.stringMatching(/^the outro is spoken in 7\.4s .* the series' outro takes 6\.2 to 7\.3s, .* Cut about \d+ characters\.$/)]);
    expect(outroWith(most + 2)[0], `${most + 2}`).toMatch(new RegExp(`^the outro names the next video in ${most + 2} characters .* the series names it in ${most + 1} or fewer`));
  });

  it('quotes video 1 remade scene by scene, as its storyboard says it, and shows its hook and recap as it draws them', () => {
    const board = remade();
    expect(GUIDE3_FLOW.map((scene) => scene.id)).toEqual(board.scenes.map((scene) => scene.id));
    for (const entry of GUIDE3_FLOW) {
      const scene = board.scenes.find((candidate) => candidate.id === entry.id)!;
      expect(scene.role, entry.id).toBe(entry.role);
      // As the voice is sent it: its cue markers left out, its delivery tags in.
      expect(parseNarration(scene.narration.en).request, entry.id).toBe(entry.says);
      expect(guide).toContain(`| \`${entry.id}\` | \`${entry.role}\` | ${entry.does} | ${entry.says} |`);
    }
    for (const [role, line] of Object.entries(GUIDE3_SERIES)) expect(guide, role).toContain(`| \`${role}\` | ${line} |`);
    expect(GUIDE3_HOOK).toEqual(board.scenes.find((scene) => scene.id === 'hook'));
    expect(GUIDE3_RECAP).toEqual(board.scenes.find((scene) => scene.id === 'recap'));
  });

  it('shows scenes the schema takes, whose every cue is a marker of the narration', () => {
    for (const scene of [GUIDE3_HOOK, GUIDE3_RECAP, GUIDE3_AGENDA, GUIDE3_CODE, GUIDE3_DIAGRAM, GUIDE3_HARDWARE]) {
      expect(sceneV2Schema.safeParse(scene).success, scene.id).toBe(true);
      const markers = new Set(Object.keys(parseNarration(scene.narration.en).cues));
      const cued = cuedOf(scene.visual);
      expect(cued.length, scene.id).toBeGreaterThan(0);
      for (const {at} of cued) if (at !== '@start') expect(markers.has(at), `${scene.id}: ${at}`).toBe(true);
      expect(guide).toContain(JSON.stringify(scene, null, 2));
    }
    // The example of the cards older storyboards have does not read the plan aloud either.
    expect(parseNarration(GUIDE3_AGENDA.narration.en).text).not.toMatch(/parts|part one/i);
  });
});
