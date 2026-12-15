/**
 * The guide to the storyboard of a 3-minute Short (src/llm/guide3.ts): the file in docs is what it writes, its
 * numbers are the template's, it teaches the template of 14 December 2026 and none of what that removed, what it
 * quotes of video 1 remade is what the storyboard of it says, and what it shows as an example is a scene the schema
 * takes.
 */
import fs from 'node:fs';
import {describe, expect, it} from 'vitest';
import {FORMATS} from '../../src/core/format';
import {parseNarration} from '../../src/core/narration';
import {LANGUAGE_INFO} from '../../src/core/languages';
import {SCENE_ROLES, VISUAL_V2_TYPES, codeStepSchema, cuedOf, sceneV2Schema, storyboardV2Schema} from '../../src/core/storyboard';
import {SHORT3_RULES, narrationCharsAt, outroClose, outroLine, validateStoryboard} from '../../src/core/validate';
import {storyboardGuide} from '../../src/llm/guide';
import {
  GUIDE3_AGENDA,
  GUIDE3_BEATS,
  GUIDE3_CHANNEL,
  GUIDE3_CODE,
  GUIDE3_DIAGRAM,
  GUIDE3_HARDWARE,
  GUIDE3_FLOW,
  GUIDE3_HOOK,
  GUIDE3_HOOK_MIN_CHARS,
  GUIDE3_PACE,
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
    const {maxEstimatedSeconds, minOutroSeconds, still} = SHORT3_RULES;
    // The budget of the channel's voice, played at its tempo.
    const narrationChars = narrationCharsAt(GUIDE3_VOICE.tempo);
    expect(narrationChars).toEqual({min: 2375, max: 2575});
    expect(guide).toContain(`| ${narrationChars.min} to ${narrationChars.max} |`);
    expect(guide).toContain('It is 2,150 to 2,350 for a voice played as recorded, and that times the tempo, rounded inwards to 25, for one played faster: 2,375 to 2,575 at 1.1');
    expect(guide).toContain(`| at most ${maxEstimatedSeconds} s |`);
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
    expect(guide).toContain('> **[Can] + [something the viewer already uses or knows] + [doing something that sounds impossible for it]?**');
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
    // Nor the old ending: "Next episode:" only as what not to say, or as what the outros voiced before the ask say.
    expect(guide).not.toContain('to follow the series');
    for (const line of lines.filter((candidate) => candidate.includes('Next episode:'))) {
      expect(/Never "Next episode:"|not "Next episode:"|says "Next episode:" and names the channel as it was named then/.test(line), `"Next episode:" is in the guide as something to say: ${line}`).toBe(true);
    }
    // The cards stay for the storyboards made before.
    expect(guide).toContain('## 14. `agenda` and `recap` cards: older storyboards only');
  });

  it("times the story beat by beat by video 1's estimate, and gives the hook its fewest and most characters", () => {
    // Every scene of video 1 in one beat, in order.
    expect(GUIDE3_BEATS.flatMap((beat) => beat.ids)).toEqual(GUIDE3_FLOW.map((scene) => scene.id));
    expect(guide).toContain('### 3.4 Beat by beat');
    // At the voice as heard, played at its tempo of 1.1: video 1, written for the voice as recorded, is about 153 s.
    for (const row of [
      '| Hook | `hook` | 0:00 to 0:06: `hook` | The question and the hook line: 95 to 143 characters |',
      '| Start | 1 or 2 `teach` | 0:07 to 0:20: `model`, `shop` |',
      // 38.4 s is 0:38, as a player shows it.
      '| The turn | 1 or 2 `teach` | 0:38 to 0:54: `fix`, `server` |',
      '| Subscribe | `subscribe` | 0:54 to 0:56: `ask` | The channel\'s line, word for word. It starts between 0:40 and 1:05; aim for 0:50 to 1:00, right after the fix is shown |',
      '| Follow the example | 4 or 5 `teach` | 1:26 to 1:56: `list`, `tool`, `request`, `consent` |',
      '| Why | `why` | 2:05 to 2:09: `why` | The hook, asked back: 40 to 80 characters |',
      '| Outro | `outro` | 2:25 to 2:31: `outro` | The ask, the next video, then subscribe: spoken for 5.8 to 6.9 s as recorded, about 5.3 to 6.3 s as heard |',
    ]) {
      expect(guide, row).toContain(row);
    }
    // Each scene of video 1 with its characters and its start, as the template's table of video 1 has them.
    const {scenes} = video1Estimate(LANGUAGE_INFO.en.charsPerSecond * GUIDE3_PACE);
    expect(scenes.map((scene) => scene.characters).reduce((sum, characters) => sum + characters, 0)).toBe(2252);
    for (const [id, characters, start] of [['hook', 100, '0:00.3'], ['model', 94, '0:07.0'], ['ask', 34, '0:54.3'], ['rehook', 136, '1:17.5'], ['why', 58, '2:05.4'], ['outro', 95, '2:25.2']] as const) {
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
    expect(guide).toContain('| The hook | 95 to 143 characters, the question and the hook line: at most 9.2 s |');
    expect(guide).toContain('The hook is 95 to 143 characters, the question and the hook line');
    const hook = Array.from(GUIDE3_SERIES.hook).length;
    expect(hook).toBeGreaterThanOrEqual(GUIDE3_HOOK_MIN_CHARS);
    expect(hook).toBeLessThanOrEqual(143);
  });

  it('gives what validate checks, at the levels it checks them, with the numbers its rules hold', () => {
    const {hookQuestionWords, hookSeconds, writtenHookWords, whyChars, recapChars, sentenceWords, nextChars, outroSeconds, outroTopicChars} = SHORT3_RULES.series;
    for (const row of [
      "| The hook's first sentence is a question: it ends on a question mark | error |",
      '| The hook ends with `brand.hookLine`, word for word (English) | error, a warning once voiced |',
      '| The hook is its question and the hook line, nothing else (English); at most three sentences (Hindi, Telugu) | error, a warning once voiced |',
      '| The question does not open with "Why" (English) | error, a warning once voiced |',
      '| The question does not open with "How" (English) | warning |',
      `| The question has at most ${hookQuestionWords.warning} words (English) | warning; an error over ${hookQuestionWords.error} (a warning once voiced) |`,
      `| The hook is estimated at ${hookSeconds} s or less: about 143 characters in English | warning |`,
      `| The written hook line (\`hook\`) shares a word with the spoken question and has at most ${writtenHookWords} words | warning |`,
      '| No `agenda` scene | error, a warning once voiced |',
      '| A `why` scene, right before the recap | error, a warning once voiced |',
      '| The why scene is one sentence that ends on a question mark | error |',
      `| The why scene is ${whyChars.min} to ${whyChars.max} characters, and shares at least two words with the hook's question (English) | warning |`,
      `| The recap opens on an answer, not a question, and is ${recapChars.min} to ${recapChars.max} characters (English) | warning |`,
      `| No sentence over ${sentenceWords} words, past the hook (English) | warning |`,
      '| The subscribe scene says `brand.subscribeLine` word for word (English) | error, a warning once voiced |',
      `| The next scene is ${nextChars.warning.min} to ${nextChars.warning.max} spoken characters | warning; an error under ${nextChars.error.min} or over ${nextChars.error.max} (a warning once voiced) |`,
      `| The outro is estimated at ${outroSeconds.min} to ${outroSeconds.max} s, at the pace its voice records at (before its tempo) | warning |`,
      '| The outro opens with `brand.outroAsk`, word for word: "Want to know?" (English) | error, a warning once voiced |',
      '| Then it says what comes next: "Next video: [the next topic]." or "Next lesson: [the next lesson\'s title]."; not "Next episode:" (English) | error, a warning once voiced |',
      '| What comes next is what `content/lessons.json` has next: "Next video:" after a video of a lesson but its last; after the last, "Next lesson:" and the next lesson\'s title, in any case (English) | error, a warning once voiced |',
      '| An outro that says nothing of what comes next, or, on a channel with no ask, opens on anything else (English) | error |',
      `| It names a topic of at most ${outroTopicChars.video} characters after "Next video:", and of at most ${outroTopicChars.lesson} after "Next lesson:" (English) | error, a warning once voiced |`,
      '| The outro says the phrase "Subscribe to Doctor Punch": `brand.spokenName` right after "Subscribe to", in quotes or not (English); in Hindi and Telugu, it says `brand.spokenName` | error, a warning once voiced |',
      '| It ends on "Subscribe to Doctor Punch so you don\'t miss it.", word for word, and says nothing between the ask, what comes next and that close (English) | error, a warning once voiced |',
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
    expect(guide).toContain(`> **${GUIDE3_CHANNEL.outroAsk} Next video: [the next topic]. Subscribe to ${GUIDE3_CHANNEL.spokenName} so you don't miss it.**`);
    expect(outroLine(GUIDE3_CHANNEL)).toBe("Want to know? Next video: [the next topic]. Subscribe to Doctor Punch so you don't miss it.");
    expect(guide).toContain(`The channel's line, word for word: "${GUIDE3_CHANNEL.subscribeLine}"`);
    // Video 1 says them.
    expect(GUIDE3_SERIES.hook.endsWith(` ${GUIDE3_CHANNEL.hookLine}`)).toBe(true);
    expect(GUIDE3_SERIES.subscribe).toBe(GUIDE3_CHANNEL.subscribeLine);
    // It names the video after it on the MCP day, its network layer.
    expect(GUIDE3_SERIES.outro).toBe(`${GUIDE3_CHANNEL.outroAsk} Next video: where the seconds go. ${outroClose(GUIDE3_CHANNEL.spokenName)}`);
    expect(GUIDE3_SERIES.next).toBe('Order forty two came back in seconds. But where did those seconds go?');
    // The channel's name as it is written is never one to say.
    expect(guide).toContain('never "Dr. Punch" or "Dr.Punch", which a voice could misread at "Dr."');
    expect(guide).not.toMatch(/AgentChains|Agent Chains|AkhilReddyDanda/);
  });

  it("is written for the channel's English voice as config/channel.json has it: its pace as recorded, and the tempo it is played at", () => {
    // The shipped config, not the test channel: the guide is written for the owner's voice.
    const {voice} = JSON.parse(fs.readFileSync('config/channel.json', 'utf8')) as {voice: {voices: Record<'en' | 'hi' | 'te', {pace?: number; tempo?: number}>}};
    expect({pace: voice.voices.en.pace ?? 1, tempo: voice.voices.en.tempo ?? 1}, "voice.voices.en's pace or tempo changed: set GUIDE3_VOICE in src/llm/guide3.ts to them, then run npm run guide").toEqual(GUIDE3_VOICE);
    expect(GUIDE3_VOICE).toEqual({pace: 0.9, tempo: 1.1});
    expect(GUIDE3_PACE).toBe(0.99);
    // Hindi and Telugu are played as recorded.
    expect([voice.voices.hi.tempo, voice.voices.te.tempo]).toEqual([undefined, undefined]);
    expect(guide).toContain('It speaks at a pace of 0.9 as recorded, and is played a tenth faster, at a tempo of 1.1');
    expect(guide).toContain('so it is heard at 0.99: about 15.6 characters a second');
  });

  it("gives the topics the outro can name: the line with them is inside the window validate holds it to, at the pace the voice records at, and the longest validate takes is the longest that is", () => {
    // The voice as heard, played at its tempo: the window is held at the pace it records at, whatever the tempo.
    const pace = (): number => GUIDE3_PACE;
    const voiceTempo = (): number => GUIDE3_VOICE.tempo;
    const rate = LANGUAGE_INFO.en.charsPerSecond * GUIDE3_VOICE.pace;
    const topics = outroTopics(rate);
    // "Next lesson:" is a character longer than "Next video:", so it names a character fewer.
    expect(topics).toEqual({video: {least: 7, most: 23}, lesson: {least: 6, most: 22}});
    expect(SHORT3_RULES.series.outroTopicChars).toEqual({video: topics.video.most, lesson: topics.lesson.most});
    expect(guide).toContain('the line with a topic of 7 to 23 characters, or 6 to 22 after "Next lesson:"');
    /** What validate says of video 1's outro naming a topic of `count` characters. */
    const outroWith = (count: number, next: 'video' | 'lesson'): string[] => {
      const board = remade();
      const at = board.scenes.findIndex((scene) => scene.role === 'outro');
      board.scenes[at]!.narration.en = `{next}${outroLine(GUIDE3_CHANNEL, `Next ${next}: ${'t'.repeat(count)}.`)}`;
      return validateStoryboard(board, {format: 'short3', pace, voiceTempo, series: GUIDE3_CHANNEL}).issues.filter((issue) => issue.path === `scenes[${at}].narration.en`).map((issue) => issue.message);
    };
    for (const next of ['video', 'lesson'] as const) {
      const {least, most} = topics[next];
      expect(outroWith(least, next), `${next}: ${least}`).toEqual([]);
      expect(outroWith(most, next), `${next}: ${most}`).toEqual([]);
      // One character fewer is said in less than the window, and one more in more than it, which is where validate stops taking the topic.
      expect(outroWith(least - 1, next), `${next}: ${least - 1}`).toEqual([expect.stringMatching(/^the outro is spoken in 5\.2s \(estimated at its voice's pace of 0\.99\), 5\.7s at the pace its voice records at .* Add about 2 characters\.$/)]);
      expect(outroWith(most + 1, next), `${next}: ${most + 1}`).toEqual([
        expect.stringMatching(new RegExp(`^the outro names the next ${next} in ${most + 1} characters .* the series names it in ${most} or fewer`)),
        expect.stringMatching(/^the outro is spoken in 6\.3s \(estimated at its voice's pace of 0\.99\), 7\.0s at the pace its voice records at/),
      ]);
    }
  });

  it('quotes video 1 remade scene by scene, as its storyboard says it, and shows its hook and recap as it draws them', () => {
    const board = remade();
    expect(GUIDE3_FLOW.map((scene) => scene.id)).toEqual(board.scenes.map((scene) => scene.id));
    for (const entry of GUIDE3_FLOW) {
      const scene = board.scenes.find((candidate) => candidate.id === entry.id)!;
      expect(scene.role, entry.id).toBe(entry.role);
      expect(parseNarration(scene.narration.en).text, entry.id).toBe(entry.says);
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
