/**
 * The YouTube text of a lesson's long video (`buildLessonMetadata` in src/youtube/metadata.ts): its title, its
 * description with the chapter list YouTube makes the video's chapters from, and its tags, within the limits YouTube
 * documents.
 */
import fs from 'node:fs';
import {describe, expect, it} from 'vitest';
import {chapterStamp} from '../../src/core/lesson';
import {storyboardV2Schema} from '../../src/core/storyboard';
import {lessonSchema} from '../../src/pipeline/topics';
import {YOUTUBE_CHAPTERS, YOUTUBE_LIMITS, buildLessonMetadata, chapterListProblem, checkVideoMetadata, countTagCharacters, utf8Bytes} from '../../src/youtube/metadata';
import {oldNamesIn} from '../repo/oldNames';

const MCP = storyboardV2Schema.parse(JSON.parse(fs.readFileSync('tests/fixtures/shorts3/handed-over/what-is-mcp.json', 'utf8')));
const BALANCING = storyboardV2Schema.parse(JSON.parse(fs.readFileSync('tests/fixtures/shorts3/load-balancing.json', 'utf8')));
const chapters = [
  {seconds: 0, title: 'What Is MCP?', storyboard: MCP},
  {seconds: 167, title: 'Host, Client, Server', storyboard: BALANCING},
  {seconds: 334, title: 'How a Tool Call Flows', storyboard: MCP},
];

describe('the YouTube text of a lesson', () => {
  it('lists the chapters at their starts, the first at 0:00, from which YouTube makes the video\'s chapters', () => {
    const meta = buildLessonMetadata({title: 'MCP, end to end', chapters, episodes: [1, 2, 3]}, 'en');
    expect(meta.chapterLines).toEqual(['0:00 What Is MCP?', '2:47 Host, Client, Server', '5:34 How a Tool Call Flows']);
    expect(meta.description).toContain('\n\nChapters\n0:00 What Is MCP?\n2:47 Host, Client, Server\n5:34 How a Tool Call Flows\n\n');
    expect(meta.description).toContain('Episodes 1, 2 and 3 of the series, as one lesson.');
    expect(chapterListProblem(chapters, 500)).toBeNull();
    expect(checkVideoMetadata(meta)).toEqual([]);
  });

  it('says when YouTube would make no chapters: fewer than three, a first not at 0:00, or one under ten seconds, the last too', () => {
    expect(YOUTUBE_CHAPTERS).toEqual({least: 3, seconds: 10});
    expect(chapterListProblem(chapters.slice(0, 2), 500)).toMatch(/3 chapters or more; this has 2/);
    expect(chapterListProblem([{seconds: 2, title: 'a'}, ...chapters.slice(1)], 500)).toMatch(/does not start at 0:00/);
    expect(chapterListProblem([chapters[0]!, {seconds: 9, title: 'b'}, chapters[2]!], 500)).toMatch(/chapter 1 lasts less than 10 s/);
    expect(chapterListProblem([chapters[0]!, {seconds: 167, title: 'b'}, {seconds: 175, title: 'c'}], 500)).toMatch(/chapter 2 lasts less than 10 s/);
    // The last chapter lasts until the video ends, and has to last ten seconds too.
    expect(chapterListProblem(chapters, 343.9)).toMatch(/chapter 3 lasts less than 10 s/);
    expect(chapterListProblem(chapters, 344)).toBeNull();
    expect(['0:00', '0:09', '9:59', '10:00', '1:00:00'].map((_, i) => chapterStamp([0, 9, 599, 600, 3600][i]!))).toEqual(['0:00', '0:09', '9:59', '10:00', '1:00:00']);
  });

  it('takes the lesson\'s own text when it has one, and keeps the title within 100 characters', () => {
    const youtube = {
      title: 'What is MCP, end to end: the idea, where the seconds go, and the hardware under one call',
      description: 'What MCP is, where the seconds of one MCP call go on the network, and what the hardware under it does, in one lesson.',
      tags: ['MCP', 'Model Context Protocol', 'Akhilreddydanda'],
      hashtags: ['#mcp', '#aiagents'],
    };
    const meta = buildLessonMetadata({title: 'MCP, end to end', youtube, chapters}, 'en');
    expect(meta.title).toBe(youtube.title);
    expect(meta.title.length).toBeLessThanOrEqual(YOUTUBE_LIMITS.titleChars);
    // What a search reads first: its own words, then what it covers, chapter by chapter.
    expect(meta.description.startsWith(`${youtube.description}\n\nIn this video, in 3 chapters: What Is MCP?; Host, Client, Server; How a Tool Call Flows.\n\nChapters\n0:00 What Is MCP?`)).toBe(true);
    expect(meta.description.trimEnd().endsWith('#mcp #aiagents')).toBe(true);
    // Its own tags first, then its chapters' Shorts', each once.
    expect(meta.tags.slice(0, youtube.tags.length)).toEqual(youtube.tags);
    expect(meta.tags).toEqual(expect.arrayContaining(['what is MCP']));
    expect(new Set(meta.tags.map((tag) => tag.toLowerCase())).size).toBe(meta.tags.length);
    expect(countTagCharacters(meta.tags)).toBeLessThanOrEqual(YOUTUBE_LIMITS.tagChars);
    // A title too long for YouTube is cut on a word, never past the limit.
    const long = buildLessonMetadata({title: 'x', youtube: {...youtube, title: `${'Long words '.repeat(12)}end`}, chapters}, 'en');
    expect(long.title.length).toBeLessThanOrEqual(100);
  });

  it('without a text of its own, makes one from the lesson\'s title and its chapters\' tags and hashtags', () => {
    const meta = buildLessonMetadata({title: 'MCP, end to end', chapters}, 'en');
    expect(meta.title).toBe('MCP, end to end: 3 topics in one lesson');
    expect(meta.description.startsWith('MCP, end to end: 3 topics in one lesson, one after another, each explained with an animated diagram.\n\nIn this video, in 3 chapters: What Is MCP?; Host, Client, Server; How a Tool Call Flows.\n\nChapters\n')).toBe(true);
    // The chapters' tags, each once, within the 500 characters of the list.
    expect(meta.tags).toEqual(expect.arrayContaining(['MCP', 'Model Context Protocol', 'what is MCP']));
    // The channel by the name it has now, as its Shorts are tagged, never by the one it had before 14 December.
    expect(meta.tags).toContain('Akhilreddydanda');
    expect(oldNamesIn(meta.tags.join(', '))).toEqual([]);
    expect(new Set(meta.tags.map((tag) => tag.toLowerCase())).size).toBe(meta.tags.length);
    expect(countTagCharacters(meta.tags)).toBeLessThanOrEqual(YOUTUBE_LIMITS.tagChars);
    expect(utf8Bytes(meta.description)).toBeLessThanOrEqual(YOUTUBE_LIMITS.descriptionBytes);
    expect(meta.description.match(/#\w+/g)!.length).toBeLessThanOrEqual(5);
    // A long video is no Short: the chapters' "#shorts" is not passed on, nor a tag that says so.
    expect(BALANCING.youtube.en!.hashtags).toContain('#shorts');
    expect(meta.description).not.toMatch(/#shorts/i);
    expect(meta.tags.map((tag) => tag.toLowerCase())).not.toContain('shorts');
    // A lesson made of one Short twice (a trial) joins one episode: it says nothing of episodes.
    expect(buildLessonMetadata({title: 'x', chapters, episodes: [1, 1, null]}, 'en').description).not.toContain('Episodes');
  });

  it('is what content/lessons.json can give a lesson: the YouTube text of a storyboard, per language', () => {
    const lesson = {id: 'mcp-end-to-end', title: 'MCP, end to end', topics: ['a1', 'b1', 'c1']};
    expect(lessonSchema.safeParse(lesson).success).toBe(true);
    expect(lessonSchema.safeParse({...lesson, youtube: {en: {title: 't', description: 'd', tags: [], hashtags: []}}}).success).toBe(true);
    expect(lessonSchema.safeParse({...lesson, youtube: {en: {title: 't'.repeat(96), description: 'd', tags: [], hashtags: []}}}).success).toBe(false);
  });
});
