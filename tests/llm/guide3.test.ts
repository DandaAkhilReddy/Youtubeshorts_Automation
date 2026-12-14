/**
 * The guide to the storyboard of a 3-minute Short (src/llm/guide3.ts): the file in docs is what it writes, its
 * numbers are the template's, and what it shows as an example is a scene the schema takes.
 */
import fs from 'node:fs';
import {describe, expect, it} from 'vitest';
import {FORMATS} from '../../src/core/format';
import {parseNarration} from '../../src/core/narration';
import {SCENE_ROLES, VISUAL_V2_TYPES, codeStepSchema, cuedOf, sceneV2Schema, storyboardV2Schema} from '../../src/core/storyboard';
import {SHORT3_RULES} from '../../src/core/validate';
import {storyboardGuide} from '../../src/llm/guide';
import {GUIDE3_AGENDA, GUIDE3_CHANNEL, GUIDE3_CODE, GUIDE3_DIAGRAM, GUIDE3_RECAP, GUIDE3_SERIES, short3Guide} from '../../src/llm/guide3';
import {GUIDE3_DOC_PATH} from '../../src/llm/write-guide-doc';
import {useTestChannel} from '../pipeline/project';

useTestChannel();

describe('short3Guide', () => {
  const guide = short3Guide();

  it('is exactly what docs/STORYBOARD_GUIDE_3MIN.md contains', () => {
    const doc = fs.existsSync(GUIDE3_DOC_PATH) ? fs.readFileSync(GUIDE3_DOC_PATH, 'utf8') : null;
    expect(doc === guide, 'docs/STORYBOARD_GUIDE_3MIN.md is out of date with src/llm/guide3.ts (or with the version 2 schema or SHORT3_RULES). Regenerate it: npm run guide').toBe(true);
  });

  it('is a chapter of its own: the guide the 59-second storyboards are written from says nothing of it', () => {
    const first = storyboardGuide();
    for (const word of ['schemaVersion 2', 'short3', '`agenda`', '`recap`', 'content/shorts3']) expect(first, word).not.toContain(word);
  });

  it('names every role, every picture and every step of the pictures only it has', () => {
    for (const role of SCENE_ROLES) expect(guide).toContain(`\`${role}\``);
    for (const type of VISUAL_V2_TYPES) expect(guide).toContain(`\`${type}\``);
    for (const option of codeStepSchema.options) expect(guide).toContain(`| \`${option.shape.do.value}\` |`);
    expect(guide).toContain('**`count`.**');
    expect(guide).toContain('**`build`.**');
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
    expect(guide).not.toMatch(/undefined|NaN/);
  });

  it("gives the series' opening and ending with the numbers its checks hold them to", () => {
    expect(guide).toContain('## 4. The series: one opening, one ending');
    const {hookQuestionWords, nextChars, outroSeconds} = SHORT3_RULES.series;
    expect(guide).toContain(`a question of at most ${hookQuestionWords.warning} words`);
    expect(guide).toContain("| The hook's first sentence is a question: it ends on a question mark | error |");
    expect(guide).toContain(`| The hook's first sentence has at most ${hookQuestionWords.warning} words (English) | warning; an error over ${hookQuestionWords.error} |`);
    expect(guide).toContain(`| The next scene is ${nextChars.warning.min} to ${nextChars.warning.max} spoken characters | warning; an error under ${nextChars.error.min} or over ${nextChars.error.max}`);
    expect(guide).toContain(`| \`outro\` | ${outroSeconds.min} to ${outroSeconds.max} s, over the full subscribe card |`);
    expect(guide).toContain(`| The outro is estimated at ${outroSeconds.min} to ${outroSeconds.max} s | warning |`);
    for (const setting of ['`brand.spokenName`', '`brand.subscribeLine`']) expect(guide).toContain(setting);
  });

  it("asks for the channel's name and subscribe line as config/channel.json has them", () => {
    // The shipped config, not the test channel: the guide is written for the owner's channel.
    const {brand} = JSON.parse(fs.readFileSync('config/channel.json', 'utf8')) as {brand: {spokenName?: string; hookLine?: string; subscribeLine?: string}};
    expect(GUIDE3_CHANNEL, 'brand.spokenName, brand.hookLine or brand.subscribeLine changed: set GUIDE3_CHANNEL in src/llm/guide3.ts to them, then run npm run guide').toEqual({
      spokenName: brand.spokenName,
      hookLine: brand.hookLine,
      subscribeLine: brand.subscribeLine,
    });
    expect(guide).toContain(`Subscribe to ${GUIDE3_CHANNEL.spokenName} to follow the series.`);
    expect(guide).toContain(`The channel's line, word for word: "${GUIDE3_CHANNEL.subscribeLine}"`);
    // Video 1 says them.
    expect(GUIDE3_SERIES.subscribe).toBe(GUIDE3_CHANNEL.subscribeLine);
    expect(GUIDE3_SERIES.outro).toContain(`Subscribe to ${GUIDE3_CHANNEL.spokenName} to follow the series.`);
  });

  it("shows video 1's lines as video 1 speaks them", () => {
    const board = storyboardV2Schema.parse(JSON.parse(fs.readFileSync('content/shorts3/what-is-mcp.json', 'utf8')));
    for (const [role, line] of Object.entries(GUIDE3_SERIES)) {
      const scene = board.scenes.find((candidate) => candidate.role === role);
      expect(scene && parseNarration(scene.narration.en).text, role).toBe(line);
      expect(guide).toContain(`| \`${role}\` | ${line} |`);
    }
  });

  it('shows scenes the schema takes, whose every cue is a marker of the narration', () => {
    for (const scene of [GUIDE3_AGENDA, GUIDE3_RECAP, GUIDE3_CODE, GUIDE3_DIAGRAM]) {
      expect(sceneV2Schema.safeParse(scene).success, scene.id).toBe(true);
      const markers = new Set(Object.keys(parseNarration(scene.narration.en).cues));
      const cued = cuedOf(scene.visual);
      expect(cued.length, scene.id).toBeGreaterThan(0);
      for (const {at} of cued) if (at !== '@start') expect(markers.has(at), `${scene.id}: ${at}`).toBe(true);
      expect(guide).toContain(JSON.stringify(scene, null, 2));
    }
  });
});
