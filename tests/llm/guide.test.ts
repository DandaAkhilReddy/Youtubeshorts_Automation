import fs from 'node:fs';
import {describe, expect, it} from 'vitest';
import {z} from 'zod';
import {FPS} from '../../src/core/constants';
import {LANGUAGES, LANGUAGE_INFO} from '../../src/core/languages';
import {parseNarration, splitWords} from '../../src/core/narration';
import {
  COLORS,
  NODE_KINDS,
  VISUAL_TYPES,
  diagramStepSchema,
  diagramVisualSchema,
  logStepSchema,
  logVisualSchema,
  ringStepSchema,
  ringVisualSchema,
  sceneSchema,
  sequenceVisualSchema,
  storyboardSchema,
} from '../../src/core/storyboard';
import type {ResolvedSequence} from '../../src/core/resolve';
import {checkStoryboard} from '../../src/core/validate';
import {narrationBudget} from '../../src/llm/budget';
import {
  GUIDE_EXAMPLE_SCENE,
  GUIDE_EXAMPLE_YOUTUBE,
  HASHTAG_COUNT,
  HOOK_MAX_WORDS,
  HOOK_ON_SCREEN_S,
  NOTE_ON_SCREEN_S,
  READABLE_TITLE_CHARS,
  storyboardGuide,
  wordsFor,
} from '../../src/llm/guide';
import {reviewStoryboard} from '../../src/llm/review';
import {lintStoryboard} from '../../src/video/lint';
import {samePicture} from '../../src/video/scenes/carry';
import {layoutSequence} from '../../src/video/scenes/sequence/layout';
import {STAGE} from '../../src/video/theme';
import {GUIDE_DOC_PATH} from '../../src/llm/write-guide-doc';
import {storyboard} from './fixtures';

const stepNames = (union: z.ZodType): string[] => {
  const json = z.toJSONSchema(union) as {oneOf?: Array<{properties: {do: {const: string}}}>; anyOf?: Array<{properties: {do: {const: string}}}>};
  return (json.oneOf ?? json.anyOf ?? []).map((member) => member.properties.do.const);
};

describe('storyboardGuide', () => {
  const guide = storyboardGuide();

  it('is exactly what docs/STORYBOARD_GUIDE.md contains', () => {
    const doc = fs.existsSync(GUIDE_DOC_PATH) ? fs.readFileSync(GUIDE_DOC_PATH, 'utf8') : null;
    expect(
      doc === guide,
      'docs/STORYBOARD_GUIDE.md is out of date with src/llm/guide.ts (or with the schema, LANGUAGE_INFO or the timing constants it reads). ' +
        'Regenerate it: npm run guide',
    ).toBe(true);
  });

  it('documents every visual type, step, node kind and colour in the schema', () => {
    for (const type of VISUAL_TYPES) expect(guide).toContain(`\`${type}\``);
    const steps = [...stepNames(diagramStepSchema), ...stepNames(ringStepSchema), ...stepNames(logStepSchema)];
    expect(steps.length).toBeGreaterThan(20);
    for (const step of steps) expect(guide).toContain(`| \`${step}\` |`);
    for (const kind of NODE_KINDS) expect(guide).toContain(`\`${kind}\``);
    for (const color of COLORS) expect(guide).toContain(`\`${color}\``);
  });

  it('has a row for every field of a storyboard, a scene and each visual, so a field added to the schema cannot go undocumented', () => {
    const fields = (schema: z.ZodType): string[] => Object.keys((z.toJSONSchema(schema) as {properties: Record<string, unknown>}).properties);
    for (const schema of [storyboardSchema, sceneSchema, diagramVisualSchema, sequenceVisualSchema, ringVisualSchema, logVisualSchema]) {
      for (const field of fields(schema)) expect(guide, `field "${field}"`).toContain(`| \`${field}\` |`);
    }
  });

  it('explains the hook line: what it is, how long it may be and where it sits', () => {
    expect(guide).toContain(`| \`hook\` | The stake line shown large under the opening picture for the first 2.5 seconds`);
    expect(guide).toContain(`text, up to 34 characters, at most ${HOOK_MAX_WORDS} words`);
    expect(guide).toContain('"1 server. 1 million users."');
    expect(guide).toContain(`- [ ] There is a \`hook\` of at most ${HOOK_MAX_WORDS} words`);
    // Notes, the hook and the end card share one strip, which the guide has to warn about.
    expect(guide).toContain("Keep notes out of the hook's and the end card's way.");
  });

  it('quotes the on-screen times the renderer really uses', () => {
    // The renderer's constants live in components that cannot be imported here without a browser, so their source is read instead.
    const frames = (file: string, name: string): number => {
      const match = new RegExp(`${name} = (\\d+);`).exec(fs.readFileSync(new URL(`../../src/video/${file}`, import.meta.url), 'utf8'));
      if (!match) throw new Error(`${name} is no longer declared in src/video/${file}; update the constants at the top of src/llm/guide.ts and this test`);
      return Number(match[1]);
    };
    expect(Math.abs(frames('chrome/Hook.tsx', 'HOOK_FRAMES') / FPS - HOOK_ON_SCREEN_S)).toBeLessThan(0.1);
    for (const scene of ['diagram', 'ring', 'log']) {
      expect(Math.abs(frames(`scenes/${scene}/state.ts`, 'NOTE_FRAMES') / FPS - NOTE_ON_SCREEN_S), scene).toBeLessThan(0.1);
    }
  });

  it('says what the renderer does where the schema is silent', () => {
    expect(guide).toContain('With `"layout": "circle"`, `rows` is still required');
    expect(guide).toContain('Node ids and group ids are unique within the scene');
    expect(guide).toContain('Every lane starts empty, in every scene.');
    expect(guide).toContain('A lane that is already full flashes and drops it.');
    expect(guide).toContain('A short callout in the strip under the ring.');
  });

  it('says that the validator plays the diagram scenes through, which are the only ones it plays', () => {
    expect(guide).toContain('The validator plays every diagram scene the way it is drawn, in every language the storyboard has');
    expect(guide).not.toMatch(/plays (every|each) scene/);
  });

  it('says truthfully which numbers of messages keep the picture of a sequence, for two, three and four actors', () => {
    expect(guide).toContain(
      'These counts are one picture: three and four messages with two or three actors, four to eight with four actors, and six to eight with any number; nine messages always make the cards smaller.',
    );
    // Short labels and long ones: a label that takes more room changes where the cards give up size.
    const casts = [
      ['Client', 'Server'],
      ['Orchestrator', 'Payment API'],
      ['User', 'Client', 'Server'],
      ['Customer', 'Orchestrator', 'Payment API'],
      ['User', 'Host', 'Client', 'Server'],
      ['Customer', 'Orchestrator', 'Gateway', 'Payment API'],
    ];
    for (const labels of casts) {
      const actors = labels.map((label, index) => ({id: `a${index}`, kind: 'server' as const, label}));
      const talk = (count: number): ResolvedSequence => ({
        type: 'sequence',
        actors,
        messages: Array.from({length: count}, (_, index) => ({frame: 30 * index, from: actors[index % (actors.length - 1)]!.id, to: actors[(index % (actors.length - 1)) + 1]!.id, label: `call ${index}`})),
      });
      const carries = (count: number): boolean => samePicture(talk(count - 1), talk(count), STAGE);
      const cast = labels.join(', ');
      // One message, two and nine never carry on from one fewer; with four actors, three neither.
      expect([carries(2), carries(3), carries(9)], cast).toEqual([false, false, false]);
      expect(carries(4), cast).toBe(actors.length < 4);
      for (const count of actors.length === 4 ? [5, 6, 7, 8] : [7, 8]) expect(carries(count), `${cast}: ${count - 1} to ${count} messages`).toBe(true);
      const cardHeight = (count: number): number => layoutSequence(talk(count), STAGE).boxes.a0!.h;
      expect(cardHeight(9), cast).toBeLessThan(cardHeight(8));
    }
  });

  it('quotes limits read from the schema rather than typed in', () => {
    expect(guide).toContain('`label` (text, up to 14 characters)');
    expect(guide).toContain('1 to 4 rows of 1 to 4 ids each');
    expect(guide).toContain('`path` (a list of 2 to 6 ids)');
  });

  it('gives each language its style rules and its length budget', () => {
    for (const language of LANGUAGES) {
      const info = LANGUAGE_INFO[language];
      expect(guide).toContain(info.style);
      const budget = narrationBudget(language, 5);
      expect(guide).toContain(`| ${info.name} (\`${language}\`) | ${info.charsPerSecond} | ${budget.target} | ${budget.min} | ${budget.max} | about ${wordsFor(language, budget.target)} |`);
    }
  });

  it('quotes the budget in words that match how long narration written to the guide really is', () => {
    const board = storyboardSchema.parse(JSON.parse(fs.readFileSync(new URL('./written-from-guide.json', import.meta.url), 'utf8')));
    for (const language of LANGUAGES) {
      const texts = board.scenes.map((scene) => parseNarration(scene.narration[language]!).text);
      const characters = texts.reduce((sum, text) => sum + Array.from(text).length, 0);
      const words = texts.reduce((sum, text) => sum + splitWords(text).length, 0);
      // Within a tenth: close enough for a writer to aim by, which is all the column is for.
      expect(Math.abs(wordsFor(language, characters) - words) / words, language).toBeLessThan(0.1);
    }
  });

  it('covers every part of the brief', () => {
    for (const heading of [
      '## 1. What a storyboard is',
      '## 2. The 59 seconds',
      '## 3. Cue markers',
      '## 4. Choosing the visual',
      '### Layout rules that keep a diagram neat',
      '## 9. Pacing and length',
      '## 10. Language and style',
      '## 11. Accuracy',
      '## 12. YouTube title, description and tags',
      '## 14. Checklist',
    ]) {
      expect(guide).toContain(heading);
    }
    expect(guide).toMatch(/Something moves within the first \d+ seconds/);
    expect(guide).toContain('Every sentence should make something visibly happen');
    expect(guide).toContain('Numbers are written as words, never digits');
    expect(guide).toContain('No invented facts');
  });

  it('is enough to write a storyboard from: one written from the guide alone passes every check', () => {
    // tests/llm/written-from-guide.json was written by a reviewer who read only the guide: a diagram, two logs and two more diagrams, in three languages.
    const raw: unknown = JSON.parse(fs.readFileSync(new URL('./written-from-guide.json', import.meta.url), 'utf8'));
    const board = storyboardSchema.parse(raw);
    // Total length is left out: it follows LANGUAGE_INFO.charsPerSecond, which is recalibrated from real takes.
    const lengthOnly = (path: string): boolean => /^narration\.(en|hi|te)$/.test(path);
    expect(checkStoryboard(board).filter((issue) => issue.level === 'error' && !lengthOnly(issue.path))).toEqual([]);
    const review = reviewStoryboard(raw, {languages: ['en', 'hi', 'te']});
    expect(review.findings.filter((finding) => !lengthOnly(finding.path))).toEqual([]);
    // And nothing it asks to be drawn covers anything else.
    expect(lintStoryboard(board)).toEqual([]);
  });

  it('shows an example that passes its own rules', () => {
    // The example is a later scene of its storyboard, so it goes second: the opening-hook rule is not about it.
    const base = storyboard(['en', 'hi', 'te']);
    const candidate = {...base, scenes: [base.scenes[0], GUIDE_EXAMPLE_SCENE], youtube: GUIDE_EXAMPLE_YOUTUBE};
    const review = reviewStoryboard(candidate, {languages: ['en', 'hi', 'te']});
    expect(review.findings.filter((finding) => finding.severity === 'error')).toEqual([]);
    // Two scenes are too short for a full video, which is the only thing left to say about it.
    expect(review.findings.every((finding) => /^narration\.(en|hi|te)$/.test(finding.path))).toBe(true);
    for (const language of LANGUAGES) {
      expect(Array.from(GUIDE_EXAMPLE_YOUTUBE[language].title).length).toBeLessThanOrEqual(READABLE_TITLE_CHARS);
      expect(GUIDE_EXAMPLE_YOUTUBE[language].hashtags).toHaveLength(HASHTAG_COUNT);
    }
  });
});
