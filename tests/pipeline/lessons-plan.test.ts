/**
 * The days of the 3-minute series as content/lessons.json plans them now: the MCP day first, one concept in three
 * videos, all three written now, then days 2 to 5 (inside an MCP message, tools AI can use, resources and prompts,
 * when a tool call fails), written too, then days not written yet. Nothing
 * that reads the plan refuses for a topic still to be written: the episode numbers, the question the episode before
 * left open, the check of a storyboard of the day. The lesson command refuses that one day only, naming what is missing
 * (tests/pipeline/lesson.test.ts). The outro of each video names what the plan has after it, "Watch the next video:":
 * the next video of its day, or after the last, the next day's lesson by its title. Read from the committed plan and
 * storyboards, and the owner's channel.
 */
import fs from 'node:fs';
import {describe, expect, it} from 'vitest';
import {parseNarration} from '../../src/core/narration';
import {storyboardV2Schema, type StoryboardV2} from '../../src/core/storyboard';
import {SHORT3_RULES, type Issue} from '../../src/core/validate';
import {channelComesNext, channelPreviousNext, inspectStoryboard} from '../../src/pipeline/inspect';
import {storyboardPath} from '../../src/pipeline/paths';
import {episodeOf, loadLessons} from '../../src/pipeline/topics';
import {STAGE} from '../../src/video/theme';

const read = (file: string): StoryboardV2 => storyboardV2Schema.parse(JSON.parse(fs.readFileSync(file, 'utf8')));
/**
 * Video 1 remade on the template, which passes the series with nothing to say: a storyboard to check as any topic of the
 * day. It was handed over before the day line of 19 December; as a storyboard of day one it says it, right after its
 * question, as the MCP day's storyboards do: with a step on "Day", and without the [pause] the line takes the place of.
 */
function model(): StoryboardV2 {
  const board = read('tests/fixtures/shorts3/the-template.json');
  const hook = board.scenes[0]!;
  hook.narration.en = hook.narration.en.replace('? [pause] {want}', '? {day}Day one of learning AI, from zero to hero. {want}');
  if (hook.visual.type !== 'diagram') throw new Error('the model\'s hook is a diagram');
  const steps = hook.visual.steps ?? [];
  steps.splice(steps.findIndex((step) => step.at === 'want'), 0, {at: 'day', do: 'pulse', ids: ['chat']});
  // The day line says 43 characters more than video 1, its space counted, and video 1's budget is narrow (21 December
  // 2026): one clause of why the app asks first, 37 characters, is left out for them, with its step. A sentence of 53
  // was left out until the four second takes of that day were measured: the model was then 2,678 characters, 2 under
  // the floor they gave for 21 scenes, 2,680. It is 2,694 now.
  const consent = board.scenes.find((scene) => scene.id === 'consent')!;
  consent.narration.en = consent.narration.en.replace(', {change}since a tool can change real things', '');
  if (consent.visual.type !== 'diagram') throw new Error('the model\'s consent scene is a diagram');
  consent.visual.steps = (consent.visual.steps ?? []).filter((step) => step.at !== 'change');
  return board;
}
/** The model with an outro that says `next` between the channel's ask and its close. */
function ending(next: string): StoryboardV2 {
  const board = model();
  const at = board.scenes.findIndex((scene) => scene.role === 'outro');
  board.scenes[at]!.narration.en = `{next}Want to know? ${next} Subscribe to Akhil Reddy Danda so you don't miss it.`;
  return board;
}
const written = (topic: string): boolean => fs.existsSync(storyboardPath(topic, 'short3'));

describe('the days of the series as content/lessons.json plans them', () => {
  const lessons = loadLessons();

  it("name the MCP day's three videos and those of days 2 to 5, all written, and days after them whose storyboards are not written yet", () => {
    expect(lessons.lessons[0]!.topics).toEqual(['what-is-mcp', 'mcp-call-network', 'mcp-call-hardware']);
    expect(lessons.lessons[0]!.topics.map(written)).toEqual([true, true, true]);
    // Day 2, inside an MCP message, is written too.
    expect(lessons.lessons[1]!.topics).toEqual(['mcp-json-rpc', 'mcp-transports', 'mcp-message-hardware']);
    expect(lessons.lessons[1]!.topics.map(written)).toEqual([true, true, true]);
    // Day 3, tools AI can use, and day 4, resources and prompts, are written too.
    expect(lessons.lessons[2]!.topics).toEqual(['mcp-tools-list', 'mcp-tools-network', 'mcp-tools-hardware']);
    expect(lessons.lessons[2]!.topics.map(written)).toEqual([true, true, true]);
    expect(lessons.lessons[3]!.topics).toEqual(['mcp-tools-resources-prompts', 'mcp-resources-network', 'mcp-resources-hardware']);
    expect(lessons.lessons[3]!.topics.map(written)).toEqual([true, true, true]);
    // Day 5, when a tool call fails, is written too.
    expect(lessons.lessons[4]!.topics).toEqual(['mcp-tool-errors', 'mcp-errors-network', 'mcp-errors-hardware']);
    expect(lessons.lessons[4]!.topics.map(written)).toEqual([true, true, true]);
    // The days after them are not written as 3-minute Shorts yet.
    expect(lessons.lessons.slice(5).flatMap((lesson) => lesson.topics).filter(written)).toEqual([]);
  });

  it("are what the guide's model of video 1 ends on: a question of where the seconds go, and the MCP day's network layer next", () => {
    const said = (role: string): string => parseNarration(model().scenes.find((scene) => scene.role === role)!.narration.en).text;
    // Video 1 is the first of the MCP day, and the video after it is the day's network layer, where the seconds go.
    expect(lessons.lessons[0]!.topics.slice(0, 2)).toEqual([model().topicId, 'mcp-call-network']);
    expect(lessons.about).toContain('video 2 its network layer (where the seconds go');
    expect(said('next')).toMatch(/where did those seconds go\?$/);
    expect(said('outro')).toContain('Watch the next video: where the seconds go.');
  });

  it('number every topic of them, written or not', () => {
    expect(['what-is-mcp', 'mcp-call-network', 'mcp-call-hardware', 'mcp-json-rpc'].map((topic) => episodeOf(topic, 'short3'))).toEqual([1, 2, 3, 4]);
  });

  it('give every day after the first a title the outro of the day before can name, "Watch the next video: [title]."', () => {
    for (const lesson of lessons.lessons.slice(1)) expect(Array.from(lesson.title).length, lesson.title).toBeLessThanOrEqual(SHORT3_RULES.series.outroTopicChars);
  });

  it('hold a hook to the question the episode before left open only where that episode is written', () => {
    const previousNext = channelPreviousNext();
    const asTopic = (topicId: string): string | undefined => previousNext({...model(), topicId});
    // Video 2 asks back what video 1 left open, from the storyboard of video 1 as it is now.
    const video1 = read(storyboardPath('what-is-mcp', 'short3'));
    expect(asTopic('mcp-call-network')).toBe(parseNarration(video1.scenes.find((scene) => scene.role === 'next')!.narration.en).text);
    // Video 3 asks back what video 2 left open, now that video 2 is written.
    const video2 = read(storyboardPath('mcp-call-network', 'short3'));
    expect(asTopic('mcp-call-hardware')).toBe(parseNarration(video2.scenes.find((scene) => scene.role === 'next')!.narration.en).text);
    // The first video of the next day asks back what video 3, the last of the MCP day, left open.
    const video3 = read(storyboardPath('mcp-call-hardware', 'short3'));
    expect(asTopic('mcp-json-rpc')).toBe(parseNarration(video3.scenes.find((scene) => scene.role === 'next')!.narration.en).text);
    // Day 2 is written: its second video asks back what its first left open, and its third what its second did.
    const day2 = (topic: string) => read(storyboardPath(topic, 'short3'));
    expect(asTopic('mcp-transports')).toBe(parseNarration(day2('mcp-json-rpc').scenes.find((scene) => scene.role === 'next')!.narration.en).text);
    expect(asTopic('mcp-message-hardware')).toBe(parseNarration(day2('mcp-transports').scenes.find((scene) => scene.role === 'next')!.narration.en).text);
    // Days 3, 4 and 5 are written: each video asks back what the one before it left open, the first of each day what the
    // last of the day before did.
    const nextOf = (topic: string): string => parseNarration(day2(topic).scenes.find((scene) => scene.role === 'next')!.narration.en).text;
    const chain = ['mcp-message-hardware', ...lessons.lessons[2]!.topics, ...lessons.lessons[3]!.topics, ...lessons.lessons[4]!.topics];
    expect(chain).toHaveLength(10);
    for (let k = 1; k < chain.length; k += 1) expect(asTopic(chain[k]!), chain[k]).toBe(nextOf(chain[k - 1]!));
    // The first video of day 6 asks back what the last of day 5 left open.
    const [day6first, day6second] = lessons.lessons[5]!.topics;
    expect(asTopic(day6first!)).toBe(nextOf('mcp-errors-hardware'));
    // The second video of day 6 comes after a video with no storyboard yet: no question is known.
    expect(asTopic(day6second!)).toBeUndefined();
    // The first episode has none, nor a topic no day lists.
    expect(asTopic('what-is-mcp')).toBeUndefined();
    expect(asTopic('mcp-host-client-server')).toBeUndefined();
  });

  it('let a storyboard of the MCP day be checked while the video before it is not written', () => {
    // As video 3 would be checked before video 2 exists: held to the series as the channel has it, and to nothing else.
    // The last video of the day, it names the next day by its title. The model is checked at the channel's English voice
    // as config/channel.json has it since 20 December 2026: 0.98 as recorded, played at 1.05 while it teaches and as
    // recorded in its ending, whose budget it was lengthened to then. Its pictures are laid out on the full stage they
    // were drawn for: the shorter stage low captions leave is `validate`'s to check on a storyboard written for it.
    // Its day line, day one's, is said, and at that pace the hook still starts the teaching by 10 s.
    const inspection = inspectStoryboard({...ending(`Watch the next video: ${lessons.lessons[1]!.title}.`), topicId: 'mcp-call-hardware'}, ['en'], {format: 'short3', pace: () => 1.029, voiceTempo: () => 1.05, endingTempo: () => 1, stage: STAGE});
    expect(inspection.issues).toEqual([]);
    expect(inspection.ok).toBe(true);
  }, 60_000);

  it('say what comes after each video, which its outro names: the next video of its day, or after the last, the next day by its title', () => {
    const comesNext = channelComesNext();
    const asTopic = (topicId: string) => comesNext({...model(), topicId});
    expect(asTopic('what-is-mcp')).toEqual({kind: 'video'});
    expect(asTopic('mcp-call-network')).toEqual({kind: 'video'});
    expect(asTopic('mcp-call-hardware')).toEqual({kind: 'lesson', title: lessons.lessons[1]!.title});
    // The days after it, by their place, as they are re-planned.
    const [second, third] = [lessons.lessons[1]!, lessons.lessons[2]!];
    expect(asTopic(second.topics[0]!)).toEqual({kind: 'video'});
    expect(asTopic(second.topics[2]!)).toEqual({kind: 'lesson', title: third.title});
    // Nothing is planned after the last video of the last day, nor after a topic no day lists.
    expect(asTopic(lessons.lessons.at(-1)!.topics.at(-1)!)).toBeUndefined();
    expect(asTopic('mcp-host-client-server')).toBeUndefined();
  });

  it('hold an outro to what the plan has next, an error for a new narration: the last video of a day names the next day by its title', () => {
    const title = lessons.lessons[1]!.title;
    /** What the channel's checks find in the outro of the model, as a video of the day, saying `next` after the ask. */
    const outroOf = (topicId: string, next: string): string[] => {
      const board = {...ending(next), topicId};
      const at = `scenes[${board.scenes.findIndex((scene) => scene.role === 'outro')}].narration.en`;
      const found: Issue[] = inspectStoryboard(board, ['en'], {format: 'short3'}).issues;
      return found.filter((issue) => issue.path === at).map((issue) => `${issue.level}: ${issue.message}`);
    };
    expect(outroOf('mcp-call-network', 'Watch the next video: inside the hardware.')).toEqual([]);
    expect(outroOf('mcp-call-hardware', `Watch the next video: ${title}.`)).toEqual([]);
    const LAST = (topic: string): string =>
      `error: the outro names "${topic}", but this is the last video of its day in content/lessons.json, and the next video starts the next lesson: the series names it by that lesson's title, "Watch the next video: ${title}."`;
    expect(outroOf('mcp-call-hardware', 'Watch the next video: how models use tools.')).toEqual([LAST('how models use tools')]);
    expect(outroOf('mcp-call-hardware', 'Watch the next video: a title nobody planned.')).toEqual([LAST('a title nobody planned')]);
    // The line the outros voiced before said, with the title the plan has: said once, with the line it is now.
    expect(outroOf('mcp-call-hardware', `Next lesson: ${title}s.`)).toEqual([
      `error: the outro says "Next lesson: ${title}s."; this is the last video of its day in content/lessons.json, and the series names the next lesson by its title: "Watch the next video: ${title}."`,
      LAST(`${title}s`),
    ]);
    // A topic no day lists names what it will.
    expect(outroOf('not-in-a-day', 'Watch the next video: a title nobody planned.')).toEqual([]);
  }, 60_000);
});
