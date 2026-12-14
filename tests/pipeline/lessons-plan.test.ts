/**
 * The days of the 3-minute series as content/lessons.json plans them now: the MCP day first, one concept in three
 * videos, whose videos 2 and 3 have no storyboard yet, then the days planned before 14 December. Nothing that reads the
 * plan refuses for a topic still to be written: the episode numbers, the question the episode before left open, the
 * check of a storyboard of the day. The lesson command refuses that one day only, naming what is missing
 * (tests/pipeline/lesson.test.ts). Read from the committed plan and storyboards, and the owner's channel.
 */
import fs from 'node:fs';
import {describe, expect, it} from 'vitest';
import {parseNarration} from '../../src/core/narration';
import {storyboardV2Schema, type StoryboardV2} from '../../src/core/storyboard';
import {SHORT3_RULES} from '../../src/core/validate';
import {channelPreviousNext, inspectStoryboard} from '../../src/pipeline/inspect';
import {storyboardPath} from '../../src/pipeline/paths';
import {episodeOf, loadLessons} from '../../src/pipeline/topics';

const read = (file: string): StoryboardV2 => storyboardV2Schema.parse(JSON.parse(fs.readFileSync(file, 'utf8')));
/** Video 1 remade on the template, which passes the series with nothing to say: a storyboard to check as any topic of the day. */
const model = (): StoryboardV2 => read('tests/fixtures/shorts3/the-template.json');
const written = (topic: string): boolean => fs.existsSync(storyboardPath(topic, 'short3'));

describe('the days of the series as content/lessons.json plans them', () => {
  const lessons = loadLessons();

  it("name topics whose storyboards are not written yet, the MCP day's videos 2 and 3 among them", () => {
    expect(lessons.lessons[0]!.topics).toEqual(['what-is-mcp', 'mcp-call-network', 'mcp-call-hardware']);
    expect(lessons.lessons[0]!.topics.map(written)).toEqual([true, false, false]);
    // The days after it are not written as 3-minute Shorts either: they are re-planned first.
    expect(lessons.lessons.slice(1).flatMap((lesson) => lesson.topics).filter(written)).toEqual([]);
  });

  it('number every topic of them, written or not', () => {
    expect(['what-is-mcp', 'mcp-call-network', 'mcp-call-hardware', 'mcp-json-rpc'].map((topic) => episodeOf(topic, 'short3'))).toEqual([1, 2, 3, 4]);
  });

  it('give every day after the first a title the outro of the day before can name, "Next lesson: [title]."', () => {
    for (const lesson of lessons.lessons.slice(1)) expect(Array.from(lesson.title).length, lesson.title).toBeLessThanOrEqual(SHORT3_RULES.series.outroTopicChars);
  });

  it('hold a hook to the question the episode before left open only where that episode is written', () => {
    const previousNext = channelPreviousNext();
    const asTopic = (topicId: string): string | undefined => previousNext({...model(), topicId});
    // Video 2 asks back what video 1 left open, from the storyboard of video 1 as it is now.
    const video1 = read(storyboardPath('what-is-mcp', 'short3'));
    expect(asTopic('mcp-call-network')).toBe(parseNarration(video1.scenes.find((scene) => scene.role === 'next')!.narration.en).text);
    // Video 3, and the first video of the next day, come after a video with no storyboard yet: no question is known.
    expect(asTopic('mcp-call-hardware')).toBeUndefined();
    expect(asTopic('mcp-json-rpc')).toBeUndefined();
    // The first episode has none, nor a topic no day lists.
    expect(asTopic('what-is-mcp')).toBeUndefined();
    expect(asTopic('mcp-host-client-server')).toBeUndefined();
  });

  it('let a storyboard of the MCP day be checked while the video before it is not written', () => {
    // As video 3 would be checked before video 2 exists: held to the series as the channel has it, and to nothing else.
    const inspection = inspectStoryboard({...model(), topicId: 'mcp-call-hardware'}, ['en'], {format: 'short3'});
    expect(inspection.ok).toBe(true);
    expect(inspection.issues).toEqual([]);
  }, 60_000);
});
