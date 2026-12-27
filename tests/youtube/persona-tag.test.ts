/**
 * The tag that records which narrator persona spoke a video. It is there for
 * analytics: the title and the description stay exactly as written.
 */
import fs from 'node:fs';
import {describe, expect, it} from 'vitest';
import {storyboardSchema, type Storyboard} from '../../src/core/storyboard';
import {YOUTUBE_LIMITS, buildVideoMetadata, checkVideoMetadata, countTagCharacters, personaTag} from '../../src/youtube/metadata';

const sample = (): Storyboard => storyboardSchema.parse(JSON.parse(fs.readFileSync('content/storyboards/load-balancing.json', 'utf8')));

describe('the persona tag', () => {
  it('tags a video narrated by a persona with it, and leaves the title and description alone', () => {
    const plain = sample();
    const roasted: Storyboard = {...plain, persona: {en: 'roast', te: 'teacher'}};
    for (const language of ['en', 'hi', 'te'] as const) {
      const before = buildVideoMetadata(plain, language, {episode: 1});
      const after = buildVideoMetadata(roasted, language, {episode: 1});
      expect(after.title).toBe(before.title);
      expect(after.description).toBe(before.description);
      expect(checkVideoMetadata(after)).toEqual([]);
    }
    expect(buildVideoMetadata(roasted, 'en', {episode: 1}).tags).toEqual([...plain.youtube.en.tags, 'persona-roast']);
    expect(buildVideoMetadata(roasted, 'te', {episode: 1}).tags).toEqual([...plain.youtube.te!.tags, 'persona-teacher']);
    // Hindi names nobody: the default narrator, and no tag.
    expect(buildVideoMetadata(roasted, 'hi', {episode: 1}).tags).toEqual(plain.youtube.hi!.tags);
  });

  it('adds nothing for the default narrator, named or not', () => {
    expect(personaTag(sample(), 'en')).toBeNull();
    expect(personaTag({persona: {en: 'default'}}, 'en')).toBeNull();
    expect(personaTag({persona: {en: 'roast'}}, 'en')).toBe('persona-roast');
  });

  it('keeps the tag when the storyboard tags already fill the list, by dropping storyboard tags from the end', () => {
    const board = sample();
    // Fifteen tags of thirty characters with a space each: 494 of the 500 characters YouTube counts.
    const full = Array.from({length: 15}, (_, index) => `system design part ${String(index).padStart(11, '0')}`);
    expect(countTagCharacters(full)).toBe(494);
    const crowded: Storyboard = {...board, persona: {en: 'roast'}, youtube: {...board.youtube, en: {...board.youtube.en, tags: full}}};
    const {tags} = buildVideoMetadata(crowded, 'en', {episode: 1});
    expect(tags.at(-1)).toBe('persona-roast');
    expect(tags).toEqual([...full.slice(0, 14), 'persona-roast']);
    expect(countTagCharacters(tags)).toBeLessThanOrEqual(YOUTUBE_LIMITS.tagChars);
  });

  it('is not added twice when the storyboard already has it', () => {
    const board = sample();
    const tagged: Storyboard = {...board, persona: {en: 'roast'}, youtube: {...board.youtube, en: {...board.youtube.en, tags: ['Persona-Roast', ...board.youtube.en.tags]}}};
    expect(buildVideoMetadata(tagged, 'en', {episode: 1}).tags.filter((tag) => tag.toLowerCase() === 'persona-roast')).toHaveLength(1);
  });
});
