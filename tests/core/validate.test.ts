import fs from 'node:fs';
import {describe, expect, it} from 'vitest';
import type {Storyboard} from '../../src/core/storyboard';
import {storyboardLanguages, validateStoryboard} from '../../src/core/validate';

const load = (): Storyboard => JSON.parse(fs.readFileSync('content/storyboards/load-balancing.json', 'utf8')) as Storyboard;
const errors = (input: unknown): string[] => validateStoryboard(input).issues.filter((issue) => issue.level === 'error').map((issue) => `${issue.path}: ${issue.message}`);

/** The first scene's visual, as the diagram the sample storyboard is known to open with. */
const firstDiagram = (storyboard: Storyboard) => {
  const visual = storyboard.scenes[0]!.visual;
  if (visual.type !== 'diagram') throw new Error('sample storyboard should open with a diagram');
  return visual;
};

describe('validateStoryboard', () => {
  it('accepts the sample storyboard in all three languages', () => {
    const result = validateStoryboard(load());
    expect(errors(load())).toEqual([]);
    expect(result.ok).toBe(true);
    if (result.ok) expect(storyboardLanguages(result.storyboard)).toEqual(['en', 'hi', 'te']);
  });

  it('rejects unknown fields instead of silently dropping them', () => {
    const storyboard = load() as Storyboard & {extra?: string};
    storyboard.extra = 'typo';
    expect(validateStoryboard(storyboard).ok).toBe(false);
  });

  it('requires every cue used by a step to exist in every language', () => {
    const storyboard = load();
    storyboard.scenes[0]!.narration.hi = storyboard.scenes[0]!.narration.hi!.replace('{flood}', '');
    expect(errors(storyboard).join('\n')).toMatch(/scenes\[0\]\.narration\.hi.*cue "flood"/);
  });

  it('requires a language to be present in every scene once it is used in one', () => {
    const storyboard = load();
    delete storyboard.scenes[2]!.narration.te;
    expect(errors(storyboard).join('\n')).toMatch(/scenes\[2\]\.narration\.te/);
  });

  it('rejects a message that travels where there is no arrow', () => {
    const storyboard = load();
    firstDiagram(storyboard).edges = [];
    expect(errors(storyboard).join('\n')).toMatch(/no edge between/);
  });

  it('rejects a node that is not placed in rows and a row entry that is not a node', () => {
    const storyboard = load();
    firstDiagram(storyboard).rows = [['users'], ['ghost']];
    const found = errors(storyboard).join('\n');
    expect(found).toMatch(/"ghost", which is not a node/);
    expect(found).toMatch(/node "app" is missing from rows/);
  });

  it('rejects duplicate cue markers and broken markers', () => {
    const storyboard = load();
    storyboard.scenes[0]!.narration.en = '{one}One {one}server. {flood}Flood {dies}dies {Oops}.';
    const found = errors(storyboard).join('\n');
    expect(found).toMatch(/\{one\} appears more than once/);
    expect(found).toMatch(/broken cue marker/);
  });

  it('rejects narration that cannot fit in 59 seconds', () => {
    const storyboard = load();
    for (const scene of storyboard.scenes) scene.narration.en = `${scene.narration.en} ${'This sentence is padding. '.repeat(6)}`;
    expect(errors(storyboard).join('\n')).toMatch(/English narration is estimated at \d+s/);
  });

  it('warns when a step is cued after the last word of a scene that is not the last', () => {
    const warnings = (storyboard: Storyboard): string[] =>
      validateStoryboard(storyboard).issues.filter((issue) => issue.level === 'warning').map((issue) => `${issue.path}: ${issue.message}`);
    expect(warnings(load()).join('\n')).not.toMatch(/after the last word|@end/);

    const trailing = load();
    firstDiagram(trailing).steps!.push({at: 'tail', do: 'pulse', ids: [firstDiagram(trailing).nodes[0]!.id]});
    for (const language of ['en', 'hi', 'te'] as const) trailing.scenes[0]!.narration[language] = `${trailing.scenes[0]!.narration[language]!.replace(/[.?!।]\s*$/u, '')}{tail}.`;
    expect(warnings(trailing).filter((w) => /\{tail\} comes after the last word/.test(w))).toHaveLength(3);
    expect(validateStoryboard(trailing).ok).toBe(true);

    const atEnd = load();
    firstDiagram(atEnd).steps!.push({at: '@end', do: 'pulse', ids: [firstDiagram(atEnd).nodes[0]!.id]});
    expect(warnings(atEnd).join('\n')).toMatch(/scenes\[0\]\.visual\.steps\[\d+\]: a step at "@end"/);

    // The last scene holds until the video ends, so late cues are fine there.
    const lastScene = load();
    const last = lastScene.scenes.at(-1)!;
    if (last.visual.type !== 'diagram') throw new Error('sample storyboard should end with a diagram');
    last.visual.steps = [...(last.visual.steps ?? []), {at: '@end', do: 'pulse', ids: [last.visual.nodes[0]!.id]}];
    expect(warnings(lastScene).join('\n')).not.toMatch(/@end/);
  });

  it('warns about cue markers that no step uses', () => {
    const storyboard = load();
    storyboard.scenes[0]!.narration.en = `${storyboard.scenes[0]!.narration.en} {unused}Extra.`;
    storyboard.scenes[0]!.narration.hi = `${storyboard.scenes[0]!.narration.hi} {unused}और।`;
    storyboard.scenes[0]!.narration.te = `${storyboard.scenes[0]!.narration.te} {unused}ఇంకా.`;
    const result = validateStoryboard(storyboard);
    expect(result.issues.some((issue) => issue.level === 'warning' && issue.message.includes('{unused}'))).toBe(true);
  });
});
