import fs from 'node:fs';
import {describe, expect, it} from 'vitest';
import {z} from 'zod';
import {LANGUAGES, LANGUAGE_INFO} from '../../src/core/languages';
import {COLORS, NODE_KINDS, VISUAL_TYPES, diagramStepSchema, logStepSchema, ringStepSchema} from '../../src/core/storyboard';
import {narrationBudget} from '../../src/llm/budget';
import {GUIDE_EXAMPLE_SCENE, GUIDE_EXAMPLE_YOUTUBE, HASHTAG_COUNT, READABLE_TITLE_CHARS, storyboardGuide} from '../../src/llm/guide';
import {reviewStoryboard} from '../../src/llm/review';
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
        'Regenerate it: npx tsx src/llm/write-guide-doc.ts',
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

  it('quotes limits read from the schema rather than typed in', () => {
    expect(guide).toContain('`label` (text, up to 14 characters)');
    expect(guide).toContain('1 to 6 rows of 1 to 4 ids each');
    expect(guide).toContain('`path` (a list of 2 to 6 ids)');
  });

  it('gives each language its style rules and its length budget', () => {
    for (const language of LANGUAGES) {
      const info = LANGUAGE_INFO[language];
      expect(guide).toContain(info.style);
      const budget = narrationBudget(language, 5);
      expect(guide).toContain(`| ${info.name} (\`${language}\`) | ${info.charsPerSecond} | ${budget.target} | ${budget.min} | ${budget.max} |`);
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
