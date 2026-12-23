import fs from 'node:fs';
import path from 'node:path';
import {afterEach, beforeEach, describe, expect, it} from 'vitest';
import {LISTED_POSTS_TOPIC, appendManualPosts, pinnedTestsNote} from '../../src/office/ledger';
import {nextDay, officeStatus, formatStatus} from '../../src/office/next';
import {formatPlan, parseCredits, planRecording} from '../../src/office/guard';
import {allowedRepoFile, copyPreviews, readInside, readOutbox} from '../../src/office/outbox';
import {handOff} from '../../src/office/handoff';
import {dayDate, dayOn, loadOfficeSettings, loadRecorder, outboxDir, seriesDay, todayIn} from '../../src/office/project';
import {videoDone} from '../../src/office/videos';
import {loadConfig} from '../../src/pipeline/config';
import {PATHS, ROOT, outputPaths} from '../../src/pipeline/paths';
import {loadLessons, loadManualPosts, type ManualPost} from '../../src/pipeline/topics';
import {DAY, officeProject, type OfficeProject} from './project';

let project: OfficeProject;
beforeEach(() => {
  project = officeProject();
});
afterEach(() => project.remove());

const post = (topicId: string, language: 'en' | 'te', date: string, words = 'a'): ManualPost => ({date, topicId, language, episode: 1, title: 'T', format: 'short3', spokenSha256: words.repeat(64)});

describe('the series calendar', () => {
  it('counts days from the restart date, in India', () => {
    expect(dayDate(1, '2026-12-23')).toBe('2026-12-23');
    expect(dayDate(10, '2026-12-23')).toBe('2027-01-01');
    expect(dayOn('2026-12-24', '2026-12-23')).toBe(2);
    expect(todayIn('Asia/Kolkata', new Date('2026-12-23T20:00:00Z'))).toBe('2026-12-24');
  });

  it('counts a video done by a hand-over on or after its own day, or by Record day', () => {
    // Day 2 is 24 December.
    const earlier = [post('mcp-json-rpc', 'en', '2026-12-20')];
    expect(videoDone(earlier, 'mcp-json-rpc', 'en', '2026-12-24', null)).toBe(false);
    // Handed over the day the series restarted, a day before its own: a video of the run before, so not done.
    expect(videoDone([post('mcp-json-rpc', 'en', '2026-12-23')], 'mcp-json-rpc', 'en', '2026-12-24', null)).toBe(false);
    expect(videoDone([post('mcp-json-rpc', 'en', '2026-12-24')], 'mcp-json-rpc', 'en', '2026-12-24', null)).toBe(true);
    expect(videoDone([post('mcp-json-rpc', 'en', '2026-12-26')], 'mcp-json-rpc', 'en', '2026-12-24', null)).toBe(true);
    expect(videoDone(earlier, 'mcp-json-rpc', 'en', '2026-12-24', {day: DAY, date: '2026-12-24', recordedAt: '', videos: [{topic: 'mcp-json-rpc', language: 'en', spokenSha256: '', folder: ''}], long: []})).toBe(true);
  });

  it('does not count a day handed over before its own date, and still asks for its number before recording other words', () => {
    const settings = loadOfficeSettings();
    // Day 2 is 24 December: videos handed over on 23 December are of an earlier run of the series.
    appendManualPosts(seriesDay(DAY, settings).topics.flatMap((topic) => [post(topic, 'en', '2026-12-23'), post(topic, 'te', '2026-12-23', 'b')]));
    const status = officeStatus({now: new Date('2026-12-23T05:00:00Z'), publicDir: project.publicDir, day: DAY});
    expect(status.day!.done).toBe(false);
    expect(formatStatus(status)).toContain("last handed over 2026-12-23, before this day's date: not counted");
    expect(nextDay(settings, loadLessons(), loadManualPosts(), project.publicDir)).toBe(1);
    // Recording it with other words is making it again: Record day asks for the day number first.
    const plan = planRecording({day: seriesDay(DAY, settings), languages: ['en'], settings, config: loadConfig(), posts: loadManualPosts(), deliveryRoot: null});
    expect(plan.confirmDay).toHaveLength(3);
  });

  it('does not skip day 5, whose videos of the run before the restart are dated the day the series restarted', () => {
    // The ledger as the repository has it: the six videos of what is day 5 now (27 December 2026) were handed over for
    // 23 December, the day that became day 1 when the series restarted. Counted from the restart date they would make
    // day 5 done before it was ever made in the restarted series; counted from the day's own date they do not.
    const before = loadManualPosts(path.join(ROOT, 'content', 'manual-posts.json')).filter((row) => row.date < '2026-12-27');
    for (const topic of ['mcp-tool-errors', 'mcp-errors-network', 'mcp-errors-hardware']) {
      for (const language of ['en', 'te'] as const) {
        expect(videoDone(before, topic, language, '2026-12-23', null), `${topic} ${language}, from the restart date`).toBe(true);
        expect(videoDone(before, topic, language, '2026-12-27', null), `${topic} ${language}, from its own date`).toBe(false);
      }
    }
  });

  it('lists the same words again only for a later day, so that a day made from words recorded before shows in the ledger', () => {
    const first = post('mcp-json-rpc', 'en', '2026-12-20');
    expect(appendManualPosts([first])).toHaveLength(1);
    expect(appendManualPosts([first, {...first, date: '2026-12-19'}])).toEqual([]);
    expect(appendManualPosts([{...first, date: '2026-12-24'}, {...first, date: '2026-12-24'}])).toHaveLength(1);
    expect(appendManualPosts([{...first, date: '2026-12-24'}])).toEqual([]);
    expect(loadManualPosts().map((row) => row.date)).toEqual(['2026-12-20', '2026-12-24']);
    expect(videoDone(loadManualPosts(), 'mcp-json-rpc', 'en', '2026-12-24', null)).toBe(true);
  });

  it('says which pinned test a new record of days 1 to 5 breaks, and nothing when none does', () => {
    // tests/pipeline/handed-over.test.ts lists every row of day 1's first video.
    expect(loadLessons().lessons[0]!.topics[0]).toBe(LISTED_POSTS_TOPIC);
    expect(fs.readFileSync(path.join(ROOT, 'tests', 'pipeline', 'handed-over.test.ts'), 'utf8')).toContain(`post.topicId === '${LISTED_POSTS_TOPIC}'`);
    expect(pinnedTestsNote(2, [post('mcp-json-rpc', 'en', '2026-12-24')], 0)).toBeNull();
    expect(pinnedTestsNote(1, [post(LISTED_POSTS_TOPIC, 'en', '2026-12-23')], 0)).toContain('tests/pipeline/handed-over.test.ts');
    expect(pinnedTestsNote(1, [post('mcp-call-network', 'en', '2026-12-23')], 0)).toBeNull();
    expect(pinnedTestsNote(3, [], 1)).toContain('tests/core/short3-takes.test.ts');
    expect(pinnedTestsNote(6, [post(LISTED_POSTS_TOPIC, 'en', '2027-01-01')], 3)).toBeNull();
  });

  it('names the first day not done as the next one', () => {
    const settings = loadOfficeSettings();
    const lessons = loadLessons();
    expect(nextDay(settings, lessons, [], project.publicDir)).toBe(1);
    const done = seriesDay(1, settings).topics.flatMap((topic) => [post(topic, 'en', '2026-12-23'), post(topic, 'te', '2026-12-23', 'b')]);
    appendManualPosts(done);
    appendManualPosts(done);
    expect(loadManualPosts()).toHaveLength(6);
    expect(nextDay(settings, lessons, loadManualPosts(), project.publicDir)).toBe(2);
    const status = officeStatus({now: new Date('2026-12-24T05:00:00Z'), publicDir: project.publicDir});
    expect(status.day!.day).toBe(2);
    expect(status.day!.videos).toHaveLength(6);
    expect(formatStatus(status)).toContain('Next day to make: day 2, 2026-12-24');
    expect(() => seriesDay(999, settings)).toThrow(/there is no day 999/);
  });

  it('records on this computer only when the switch says so', () => {
    expect(loadRecorder(path.join(project.root, 'no-such-file'))).toBe('cloud');
    expect(loadRecorder()).toBe('computer');
    fs.writeFileSync(path.join(PATHS.root, 'content', 'recorder.json'), '{"recorder":"both"}');
    expect(() => loadRecorder()).toThrow();
  });
});

describe('the outbox', () => {
  const handOffDay = async () => {
    project.writeCaptions();
    await handOff({day: DAY, publicDir: project.publicDir, commit: true, run: project.run(), now: new Date(), log: () => {}});
    return outboxDir(project.publicDir, DAY);
  };
  const series = () => seriesDay(DAY, loadOfficeSettings());

  it('carries the storyboards, the captions and the words of each narration', async () => {
    project.git('checkout', '-q', '-b', 'office');
    const dir = await handOffDay();
    const outbox = readOutbox(project.publicDir, series());
    expect(outbox.files.map((file) => file.path).sort()).toEqual(series().topics.map((topic) => `content/shorts3/${topic}.json`).sort());
    expect(outbox.captions.map((file) => file.name)).toEqual(['captions-English.md', 'captions-Telugu.md']);
    expect(Object.keys(outbox.manifest.narration['mcp-json-rpc']!)).toEqual(['en', 'te']);
    expect(fs.existsSync(path.join(dir, 'previews'))).toBe(false);
  });

  it('needs the captions of both languages before anything is written', async () => {
    await expect(handOff({day: DAY, publicDir: project.publicDir, commit: false, run: project.run(), now: new Date(), log: () => {}})).rejects.toThrow(/captions-English/);
    expect(fs.existsSync(path.join(project.publicDir, 'outbox'))).toBe(false);
  });

  it('refuses a file changed after the handoff, and anything outside the folder or not of the day', async () => {
    const dir = await handOffDay();
    fs.appendFileSync(path.join(dir, 'repo', 'content', 'shorts3', 'mcp-json-rpc.json'), ' ');
    expect(() => readOutbox(project.publicDir, series())).toThrow(/another SHA-256/);
    expect(() => readInside(dir, '../secret', 100)).toThrow(/Refused/);
    expect(() => readInside(dir, 'repo\\..\\x', 100)).toThrow(/Refused/);
    expect(() => readInside(dir, 'C:/x', 100)).toThrow(/Refused/);
    expect(() => readOutbox(project.publicDir, {...series(), day: DAY, id: 'another-lesson'})).toThrow(/not day/);
    expect(allowedRepoFile('content/shorts3/mcp-json-rpc.json', series().topics)).toBe(true);
    for (const file of ['content/manual-posts.json', 'content/shorts3/what-is-mcp.json', 'public/photos/mcp-json-rpc/run.cmd', 'public/photos/mcp-json-rpc/../../../src/x.png', 'src/office/record.ts']) {
      expect(allowedRepoFile(file, series().topics), file).toBe(false);
    }
  });

  it('gives Record day checked copies of the previews, and nothing else from the shared folder', async () => {
    const topics = series().topics;
    for (const topic of topics) {
      const preview = outputPaths(topic, 'en', 'preview', 'short3').video;
      fs.mkdirSync(path.dirname(preview), {recursive: true});
      fs.writeFileSync(preview, `preview of ${topic}`);
    }
    const dir = await handOffDay();
    fs.writeFileSync(path.join(dir, 'previews', 'run-me.cmd'), 'planted');
    const into = path.join(project.root, 'mine');
    const copied = copyPreviews(project.publicDir, series(), into);
    expect(copied.map((file) => path.basename(file)).sort()).toEqual(topics.map((topic) => `${topic}-en.mp4`).sort());
    expect(fs.readdirSync(into).sort()).toEqual(topics.map((topic) => `${topic}-en.mp4`).sort());
    fs.appendFileSync(path.join(dir, 'previews', `${topics[0]}-en.mp4`), ' changed');
    expect(() => copyPreviews(project.publicDir, series(), into)).toThrow(/another SHA-256/);
  });

  it.skipIf(process.platform === 'win32')('refuses a link planted in the outbox', async () => {
    const dir = await handOffDay();
    const file = path.join(dir, 'repo', 'content', 'shorts3', 'mcp-json-rpc.json');
    const elsewhere = path.join(project.root, 'content', 'shorts3', 'mcp-json-rpc.json');
    fs.rmSync(file);
    fs.symlinkSync(elsewhere, file);
    expect(() => readOutbox(project.publicDir, series())).toThrow(/not a plain file/);
  });
});

describe('the guard in the office, which never has a take', () => {
  it('says that Record day restores words recorded before, and blocks nothing', () => {
    const settings = loadOfficeSettings();
    const series = seriesDay(DAY, settings);
    const plan = (options: {takesRestored?: boolean} = {}) => planRecording({day: series, languages: ['en'], settings, config: loadConfig(), posts: loadManualPosts(), deliveryRoot: null, ...options});
    appendManualPosts(plan().videos.map((video) => ({...post(video.topic, 'en', '2026-12-20'), spokenSha256: video.words!.spokenSha256})));
    expect(plan().videos.map((video) => video.action)).toEqual(['restore', 'restore', 'restore']);
    expect(plan().credits).toBe(0);
    expect(formatPlan(plan())).toContain('Record day restores the take from the takes folder, free');
    expect(formatPlan(plan())).not.toContain('blocked');
    // Record day looked through the takes folder first: there it stays a reason to stop.
    expect(plan({takesRestored: true}).videos.map((video) => video.action)).toEqual(['blocked', 'blocked', 'blocked']);
  });
});

describe('the credit balance', () => {
  it('reads the line yts credits prints', () => {
    expect(parseCredits('ElevenLabs plan "creator": 98765 of 131000 credits left (32235 used)')).toBe(98765);
    expect(parseCredits('could not connect')).toBeNull();
  });
});
