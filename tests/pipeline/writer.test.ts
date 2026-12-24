/**
 * The two things the pipeline asks of the script writer beyond a first draft:
 * a layout problem goes back to it like any other mistake, and a language can
 * be added to a storyboard that already exists. The model is a scripted fake.
 */
import {beforeEach, describe, expect, it, vi} from 'vitest';
import type {Issue} from '../../src/core/validate';
import {lintStoryboard} from '../../src/video/lint';
import {addNarrationLanguages, config, fakeClient, generateStoryboard, languagePack, storyboard, topic, userText} from '../llm/fixtures';
import {useTestChannel} from './project';

// What this file's code checks a storyboard with reads config/channel.json for the channel's pace and stage:
// the channel the tests are written for, not the owner's.
useTestChannel();

// What the layout checks look for is not the subject here, only where their findings go.
vi.mock('../../src/video/lint', () => ({lintStoryboard: vi.fn((): Issue[] => [])}));
beforeEach(() => {
  vi.mocked(lintStoryboard).mockReset();
  vi.mocked(lintStoryboard).mockReturnValue([]);
});

describe('generateStoryboard', () => {
  it('sends a draft whose layout does not fit back to the writer, with the layout finding in the report', async () => {
    const overflow: Issue = {level: 'error', path: 'scenes[1].visual.rows[2]', message: 'the cards of this row are wider than the frame'};
    vi.mocked(lintStoryboard).mockReturnValueOnce([overflow]);
    const {client, requests} = fakeClient([storyboard(['en']), storyboard(['en'])]);

    const result = await generateStoryboard({topic, languages: ['en'], config, client});

    expect(result.attempts).toBe(2);
    expect(userText(requests[1]!)).toContain('ERROR scenes[1].visual.rows[2]: the cards of this row are wider than the frame');
  });

  it('does not hand back a storyboard whose layout still has an error after every round', async () => {
    vi.mocked(lintStoryboard).mockReturnValue([{level: 'error', path: 'scenes[0].visual.nodes[0].label', message: 'the label does not fit its card'}]);
    const {client} = fakeClient(Array.from({length: 4}, () => storyboard(['en'])));
    await expect(generateStoryboard({topic, languages: ['en'], config, client})).rejects.toThrow(/the label does not fit its card/);
  });
});

describe('addNarrationLanguages', () => {
  it('adds only the languages that are missing and leaves the rest of the storyboard as it was', async () => {
    const existing = storyboard(['en', 'hi']);
    const {client, requests} = fakeClient([languagePack('te')]);

    const result = await addNarrationLanguages({topic, storyboard: existing, languages: ['hi', 'te'], config, client});

    expect(requests).toHaveLength(1);
    expect(userText(requests[0]!)).toContain('Add the Telugu version');
    expect(result.storyboard.scenes.map((scene) => Object.keys(scene.narration))).toEqual(existing.scenes.map(() => ['en', 'hi', 'te']));
    expect(Object.keys(result.storyboard.youtube)).toEqual(['en', 'hi', 'te']);
    for (const [index, scene] of result.storyboard.scenes.entries()) {
      expect(scene.visual).toEqual(existing.scenes[index]!.visual);
      expect(scene.narration.en).toBe(existing.scenes[index]!.narration.en);
      expect(scene.narration.hi).toBe(existing.scenes[index]!.narration.hi);
    }
  });

  it('writes the new language from the English alone, not from another translation', async () => {
    const existing = storyboard(['en', 'hi']);
    const {client, requests} = fakeClient([languagePack('te')]);
    await addNarrationLanguages({topic, storyboard: existing, languages: ['te'], config, client});
    const request = userText(requests[0]!);
    expect(request).toContain(JSON.stringify(existing.scenes[0]!.narration.en).slice(1, 40));
    expect(request).not.toContain(existing.youtube.hi!.title);
    expect(request).not.toMatch(/\p{Script=Devanagari}{4,}/u);
  });

  it('asks for nothing when no language is missing', async () => {
    const complete = storyboard(['en', 'hi', 'te']);
    const {client, requests} = fakeClient([]);
    const result = await addNarrationLanguages({topic, storyboard: complete, languages: ['hi', 'te'], config, client});
    expect(requests).toEqual([]);
    expect(result).toEqual({storyboard: complete, attempts: 0, warnings: []});
  });

  it('does not hand back a storyboard whose picture has a layout error, although only words were added', async () => {
    // The writer of a language is never shown the picture's problems, so the check on what is handed back is the only one that sees this.
    vi.mocked(lintStoryboard).mockReturnValue([{level: 'error', path: 'scenes[0].visual.nodes[0].label', message: 'the label does not fit its card'}]);
    const {client, requests} = fakeClient([languagePack('te')]);

    await expect(addNarrationLanguages({topic, storyboard: storyboard(['en', 'hi']), languages: ['te'], config, client})).rejects.toThrow(/the label does not fit its card/);
    expect(requests).toHaveLength(1);
  });
});
