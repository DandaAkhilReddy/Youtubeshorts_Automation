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
import {CARD} from '../../src/video/kit/card';
import {textWidth} from '../../src/video/kit/text';
import {lintStoryboard} from '../../src/video/lint';
import {NEAR_ENOUGH, samePicture} from '../../src/video/scenes/carry';
import {layoutDiagram} from '../../src/video/scenes/diagram/layout';
import {layoutRing} from '../../src/video/scenes/ring/layout';
import {layoutSequence} from '../../src/video/scenes/sequence/layout';
import {STAGE, STAGE_WITH_CAPTIONS} from '../../src/video/theme';
import {GUIDE_DOC_PATH} from '../../src/llm/write-guide-doc';
import {storyboard} from './fixtures';
import {useTestChannel} from '../pipeline/project';

// What this file's code checks a storyboard with reads config/channel.json for the channel's pace and stage:
// the channel the tests are written for, not the owner's.
useTestChannel();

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

  it('says only what always holds about which numbers of messages keep the picture of a sequence', () => {
    expect(guide).toContain(
      'The same actors with as many messages as the scene before always carry on, their cards never get larger as messages are added, and from four messages on the conversation starts at the top of the stage.',
    );
    expect(guide).toContain(
      'Unless captions are drawn into the video, which makes the stage shorter, one message and two are centred on it, each at a height of its own, and these counts are always one picture: three and four messages with two or three actors, four to seven with four actors, and six and seven with any number.',
    );
    const talk = (labels: readonly string[], count: number): ResolvedSequence => {
      const actors = labels.map((label, index) => ({id: `a${index}`, kind: 'server' as const, label}));
      return {
        type: 'sequence',
        actors,
        messages: Array.from({length: count}, (_, index) => ({frame: 30 * index, from: actors[index % (actors.length - 1)]!.id, to: actors[(index % (actors.length - 1)) + 1]!.id, label: `call ${index}`})),
      };
    };
    const carries = (labels: readonly string[], a: number, b: number): boolean => samePicture(talk(labels, a), talk(labels, b), STAGE);

    // Where the cards give up size otherwise depends on the cast, which is why the guide leaves it to the validator.
    // A label on two lines moves it: with four actors, three messages are a picture of their own for one cast and the
    // picture of four for another, and seven and eight messages, or eight and nine, are one picture only for some casts.
    expect([carries(['User', 'Host', 'Client', 'Server'], 3, 4), carries(['User', 'LLM', 'Host', 'MCP Server'], 3, 4)]).toEqual([false, true]);
    expect([carries(['Client', 'Server'], 7, 8), carries(['Worker Agent', 'Worker'], 7, 8)]).toEqual([true, false]);
    expect([carries(['Client', 'Server'], 8, 9), carries(['User', 'LLM', 'Host', 'MCP Server'], 8, 9)]).toEqual([false, true]);

    // Between them these give every grouping of the message counts into one picture that a sweep of 20,000 casts of two,
    // three and four actors found, with labels on one line and on two.
    const casts: string[][] = [
      ['Client', 'Server'], // 1, 2, 3-4, 5, 6-8, 9
      ['Worker Agent', 'Worker'], // 1, 2, 3-4, 5-7, 8-9: from five messages on, "Worker Agent" takes two lines
      ['Orchestrator', 'Customer MCP'], // 1, 2, 3-4, 5-7, 8, 9
      ['MemoryWorker', 'Server'], // 1, 2, 3-5, 6-8, 9
      ['User', 'Client', 'Server'], // 1, 2, 3-4, 5, 6-8, 9
      ['Customer', 'Orchestrator', 'Payment API'], // 1, 2, 3-5, 6-8, 9
      ['Ledger API', 'Leader', 'Worker Agent'], // 1, 2, 3-4, 5-7, 8-9
      ['Orchestrator', 'Worker Host', 'Customer MCP'], // 1, 2, 3-4, 5-7, 8, 9
      ['User', 'Host', 'Client', 'Server'], // 1, 2, 3, 4-8, 9
      ['User', 'LLM', 'Host', 'MCP Server'], // 1, 2, 3-7, 8-9: "MCP Server" takes two lines
      ['Service', 'Inventory', 'Stock', 'Stock Cache'], // 1, 2, 3-7, 8, 9
      ['Primary DB', 'Order', 'Broker', 'Backend CDN'], // 1, 2, 3-8, 9
    ];
    // And every cast of a sequence that the channel's storyboards or the test fixtures draw.
    for (const folder of ['../../content/storyboards/', '../fixtures/'].map((path) => new URL(path, import.meta.url))) {
      for (const name of fs.readdirSync(folder).filter((file) => file.endsWith('.json'))) {
        const raw = JSON.parse(fs.readFileSync(new URL(name, folder), 'utf8')) as {scenes?: Array<{visual?: {type?: string; actors?: Array<{label: string}>}}>};
        for (const scene of raw.scenes ?? []) {
          const labels = scene.visual?.type === 'sequence' ? (scene.visual.actors ?? []).map((actor) => actor.label) : [];
          if (labels.length > 0 && !casts.some((cast) => cast.join('/') === labels.join('/'))) casts.push(labels);
        }
      }
    }
    expect(casts.some((cast) => cast.join('/') === 'User/LLM/Host/MCP Server')).toBe(true);

    const counts = [1, 2, 3, 4, 5, 6, 7, 8, 9];
    for (const labels of casts) {
      const cast = labels.join(', ');
      for (const stage of [STAGE, STAGE_WITH_CAPTIONS]) {
        const same = (a: number, b: number): boolean => samePicture(talk(labels, a), talk(labels, b), stage);
        const card = (count: number) => layoutSequence(talk(labels, count), stage).boxes.a0!;
        const top = (count: number): number => card(count).cy - card(count).h / 2;
        const where = `${cast}, ${stage === STAGE ? 'full stage' : 'stage with captions'}`;
        // On either stage: as many messages are the same picture, more never make the cards larger, and from four on the cards stand at the top.
        for (const count of counts) expect(same(count, count), `${where}: ${count} messages`).toBe(true);
        for (const count of counts.slice(1)) {
          expect(card(count).w, `${where}: ${count - 1} to ${count} messages`).toBeLessThanOrEqual(card(count - 1).w);
          expect(card(count).h, `${where}: ${count - 1} to ${count} messages`).toBeLessThanOrEqual(card(count - 1).h);
        }
        for (const count of counts.filter((c) => c >= 4)) expect(top(count) - stage.y, `${where}: ${count} messages`).toBeLessThan(10);
        if (stage !== STAGE) continue;

        // Without captions: one message and two stand lower, each at a height of its own, and are a picture of their own.
        expect(top(1) > top(2) && top(2) > top(4), where).toBe(true);
        for (const own of [1, 2]) {
          for (const count of counts.filter((c) => c !== own)) {
            expect(same(own, count), `${where}: ${own} and ${count} messages`).toBe(false);
            expect(Math.abs(top(own) - top(count)), `${where}: ${own} and ${count} messages`).toBeGreaterThan(NEAR_ENOUGH.box);
          }
        }
        // And these counts are always one picture, every one of them with every other.
        const always = labels.length < 4 ? [[3, 4], [6, 7]] : [[4, 5], [4, 6], [4, 7], [5, 6], [5, 7], [6, 7]];
        for (const [a, b] of always) expect(same(a!, b!), `${where}: ${a} and ${b} messages`).toBe(true);
      }
    }
  });

  it('says how long a second line can be as the layout measures it, in a row of four boxes and in any other', () => {
    // The narrowest box of a row of n, in a diagram of one to four rows, on the full stage and the one captions leave.
    const narrowest = (n: number): number =>
      Math.min(
        ...[STAGE, STAGE_WITH_CAPTIONS].flatMap((stage) =>
          [1, 2, 3, 4].map((count) => {
            const rows = Array.from({length: count}, (_, r) => Array.from({length: n}, (_, c) => `n${r}${c}`));
            const layout = layoutDiagram({layout: 'rows', rows, nodes: rows.flat().map((id) => ({id, kind: 'server' as const, label: 'Server'})), edges: [], steps: [], groups: []}, stage);
            return Math.min(...rows.flat().map((id) => layout.boxes[id]!.w));
          }),
        ),
      );
    // At the smallest size a second line is set at, in the room a card leaves its text.
    const fits = (n: number): number => Math.floor((narrowest(n) - CARD.inset) / textWidth('x', CARD.subMin, 'mono'));
    expect(guide).toContain(`about ${fits(4)} characters fit when four boxes share the row and about ${Math.min(fits(1), fits(2), fits(3))} otherwise`);
  });

  it('says which rings have the smallest boxes, as the layout makes them', () => {
    // The width of a node's box on a ring of 2 to 8 nodes, on the full stage and the one captions leave.
    const widths = [2, 3, 4, 5, 6, 7, 8].map((count) => ({
      count,
      w: Math.max(...[STAGE, STAGE_WITH_CAPTIONS].map((stage) => layoutRing({nodes: Array.from({length: count}, (_, i) => ({id: `n${i}`, label: 'N', pos: (i * 360) / count}))}, stage).nodes.n0!.w)),
    }));
    const least = Math.min(...widths.map(({w}) => w));
    expect(widths.filter(({w}) => w === least).map(({count}) => count)).toEqual([7, 8]);
    expect(guide).toContain('so prefer short names on a ring of seven or eight nodes');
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
