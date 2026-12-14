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
import {SHORT3_RULES} from '../../src/core/validate';
import {storyboardGuide} from '../../src/llm/guide';
import {
  GUIDE3_AGENDA,
  GUIDE3_BEATS,
  GUIDE3_CHANNEL,
  GUIDE3_CODE,
  GUIDE3_DIAGRAM,
  GUIDE3_FLOW,
  GUIDE3_HOOK,
  GUIDE3_HOOK_MIN_CHARS,
  GUIDE3_PACE,
  GUIDE3_RECAP,
  GUIDE3_SERIES,
  GUIDE3_SUBSCRIBE_AIM,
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
    expect(guide).toContain('- `terms`: the words the video teaches');
  });

  it("states the template's numbers as they are", () => {
    const {narrationChars, maxEstimatedSeconds, minOutroSeconds, still} = SHORT3_RULES;
    expect(guide).toContain(`| ${narrationChars.min} to ${narrationChars.max} |`);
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
    // The cards stay for the storyboards made before.
    expect(guide).toContain('## 14. `agenda` and `recap` cards: older storyboards only');
  });

  it("times the story beat by beat by video 1's estimate, and gives the hook its fewest and most characters", () => {
    // Every scene of video 1 in one beat, in order.
    expect(GUIDE3_BEATS.flatMap((beat) => beat.ids)).toEqual(GUIDE3_FLOW.map((scene) => scene.id));
    expect(guide).toContain('### 3.4 Beat by beat');
    for (const row of [
      '| Hook | `hook` | 0:00 to 0:07: `hook` | The question and the hook line: 95 to 130 characters |',
      '| Start | 1 or 2 `teach` | 0:07 to 0:22: `model`, `shop` |',
      // 42.0 s is 0:42, as a player shows it.
      '| The turn | 1 or 2 `teach` | 0:42 to 0:59: `fix`, `server` |',
      '| Subscribe | `subscribe` | 0:59 to 1:01: `ask` | The channel\'s line, word for word. It starts between 0:40 and 1:05; aim for 0:50 to 1:00, right after the fix is shown |',
      '| Follow the example | 4 or 5 `teach` | 1:34 to 2:07: `list`, `tool`, `request`, `consent` |',
      '| Why | `why` | 2:17 to 2:21: `why` | The hook, asked back: 40 to 80 characters |',
      '| Outro | `outro` | 2:39 to 2:45: `outro` | What comes next, then subscribe: spoken for 5.5 to 6.5 s |',
    ]) {
      expect(guide, row).toContain(row);
    }
    // Each scene of video 1 with its characters and its start, as the template's table of video 1 has them.
    const {scenes} = video1Estimate(LANGUAGE_INFO.en.charsPerSecond * GUIDE3_PACE);
    expect(scenes.map((scene) => scene.characters).reduce((sum, characters) => sum + characters, 0)).toBe(2247);
    for (const [id, characters, start] of [['hook', 100, '0:00.3'], ['model', 94, '0:07.7'], ['ask', 34, '0:59.5'], ['rehook', 136, '1:24.9'], ['why', 58, '2:17.3'], ['outro', 90, '2:39.0']] as const) {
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
    expect(guide).toContain('| The hook | 95 to 130 characters, the question and the hook line: at most 9.2 s |');
    expect(guide).toContain('The hook is 95 to 130 characters, the question and the hook line');
    const hook = Array.from(GUIDE3_SERIES.hook).length;
    expect(hook).toBeGreaterThanOrEqual(GUIDE3_HOOK_MIN_CHARS);
    expect(hook).toBeLessThanOrEqual(130);
  });

  it('gives what validate checks, at the levels it checks them, with the numbers its rules hold', () => {
    const {hookQuestionWords, hookSeconds, writtenHookWords, whyChars, recapChars, sentenceWords, nextChars, outroSeconds} = SHORT3_RULES.series;
    for (const row of [
      "| The hook's first sentence is a question: it ends on a question mark | error |",
      '| The hook ends with `brand.hookLine`, word for word (English) | error, a warning once voiced |',
      '| The hook is its question and the hook line, nothing else (English); at most three sentences (Hindi, Telugu) | error, a warning once voiced |',
      '| The question does not open with "Why" (English) | error, a warning once voiced |',
      '| The question does not open with "How" (English) | warning |',
      `| The question has at most ${hookQuestionWords.warning} words (English) | warning; an error over ${hookQuestionWords.error} (a warning once voiced) |`,
      `| The hook is estimated at ${hookSeconds} s or less: about 130 characters in English | warning |`,
      `| The written hook line (\`hook\`) shares a word with the spoken question and has at most ${writtenHookWords} words | warning |`,
      '| No `agenda` scene | error, a warning once voiced |',
      '| A `why` scene, right before the recap | error, a warning once voiced |',
      '| The why scene is one sentence that ends on a question mark | error |',
      `| The why scene is ${whyChars.min} to ${whyChars.max} characters, and shares at least two words with the hook's question (English) | warning |`,
      `| The recap opens on an answer, not a question, and is ${recapChars.min} to ${recapChars.max} characters (English) | warning |`,
      `| No sentence over ${sentenceWords} words, past the hook (English) | warning |`,
      '| The subscribe scene says `brand.subscribeLine` word for word (English) | error, a warning once voiced |',
      `| The next scene is ${nextChars.warning.min} to ${nextChars.warning.max} spoken characters | warning; an error under ${nextChars.error.min} or over ${nextChars.error.max} (a warning once voiced) |`,
      `| The outro is estimated at ${outroSeconds.min} to ${outroSeconds.max} s | warning |`,
    ]) {
      expect(guide, row).toContain(row);
    }
    for (const setting of ['`brand.spokenName`', '`brand.hookLine`', '`brand.subscribeLine`', '`spokenSha256`']) expect(guide).toContain(setting);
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
    expect(guide).toContain(`Subscribe to ${GUIDE3_CHANNEL.spokenName} to follow the series.`);
    expect(guide).toContain(`The channel's line, word for word: "${GUIDE3_CHANNEL.subscribeLine}"`);
    // Video 1 says them.
    expect(GUIDE3_SERIES.hook.endsWith(` ${GUIDE3_CHANNEL.hookLine}`)).toBe(true);
    expect(GUIDE3_SERIES.subscribe).toBe(GUIDE3_CHANNEL.subscribeLine);
    expect(GUIDE3_SERIES.outro).toContain(`Subscribe to ${GUIDE3_CHANNEL.spokenName} to follow the series.`);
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
    for (const scene of [GUIDE3_HOOK, GUIDE3_RECAP, GUIDE3_AGENDA, GUIDE3_CODE, GUIDE3_DIAGRAM]) {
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
