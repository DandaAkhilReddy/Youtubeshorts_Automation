import {execFileSync} from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import {afterEach, beforeEach, describe, expect, it} from 'vitest';
import {handOff} from '../../src/office/handoff';
import {formatStatus, officeStatus} from '../../src/office/next';
import {recordDay, type RecordOptions} from '../../src/office/record';
import {PATHS} from '../../src/pipeline/paths';
import {loadManualPosts} from '../../src/pipeline/topics';
import {DAY, officeProject, type FakeOptions, type OfficeProject} from './project';

let project: OfficeProject;
const log: string[] = [];

beforeEach(() => {
  project = officeProject();
  log.length = 0;
});
afterEach(() => project.remove());

const NOW = new Date('2026-12-24T10:00:00Z');

async function handOffDay(fake: FakeOptions = {}): Promise<void> {
  project.writeCaptions();
  await handOff({day: DAY, publicDir: project.publicDir, commit: false, run: project.run(fake), now: NOW, log: (line) => log.push(line)});
}

/** Record day with the owner answering `answers` in turn. */
function record(answers: string[], options: Partial<RecordOptions> = {}, fake: FakeOptions = {}) {
  const asked: string[] = [];
  const result = recordDay({
    day: DAY,
    publicDir: project.publicDir,
    deliveryRoot: project.delivery,
    publishDesk: project.desk,
    languages: null,
    dryRun: false,
    run: project.run(fake),
    confirm: async (question) => {
      asked.push(question);
      return answers.shift() ?? 'no';
    },
    log: (line) => log.push(line),
    now: () => NOW,
    ...options,
  });
  return {result, asked};
}

const commands = (name: string): string[][] => project.calls.filter((args) => args[0] === name);
const shortFile = (topic: string): string => path.join(project.root, 'content', 'shorts3', `${topic}.json`);

/** The office changes the first words of a video and hands the day off again. */
async function handOffChanged(topic: string, language: 'en' | 'te', words: string): Promise<void> {
  const before = fs.readFileSync(shortFile(topic));
  const story = JSON.parse(before.toString('utf8')) as {scenes: Array<{narration: Record<string, string>}>};
  story.scenes[0]!.narration[language] += words;
  fs.writeFileSync(shortFile(topic), `${JSON.stringify(story, null, 2)}\n`);
  await handOffDay();
  // The office has a clone of its own: Record day's stays as it was.
  fs.writeFileSync(shortFile(topic), before);
}

/** Another session adds a row to the ledger and pushes it, from a clone of its own. */
function pushRowFromElsewhere(topicId: string): void {
  const other = fs.mkdtempSync(path.join(path.dirname(project.root), 'other-'));
  const git = (...args: string[]) => execFileSync('git', ['-c', 'user.name=Other', '-c', 'user.email=other@localhost', '-c', 'commit.gpgsign=false', ...args], {cwd: other, stdio: 'pipe'});
  git('clone', '-q', project.origin, '.');
  const file = path.join(other, 'content', 'manual-posts.json');
  const data = JSON.parse(fs.readFileSync(file, 'utf8')) as {posts: unknown[]};
  data.posts.push({date: '2026-12-24', topicId, language: 'en', episode: 9, title: 'From elsewhere', format: 'short3', spokenSha256: 'f'.repeat(64)});
  fs.writeFileSync(file, `${JSON.stringify(data, null, 2)}\n`);
  git('commit', '-q', '-am', `a row of ${topicId}`);
  git('push', '-q');
}

const originPosts = (): number => (JSON.parse(project.git('show', 'origin/work:content/manual-posts.json')) as {posts: unknown[]}).posts.length;
const deliveryFolders = (): string[] => fs.readdirSync(project.delivery).sort();

describe('record day', () => {
  it('records nothing while the branch says the cloud records', async () => {
    fs.writeFileSync(path.join(project.root, 'content', 'recorder.json'), '{"recorder":"cloud"}\n');
    project.git('commit', '-q', '-am', 'the cloud records');
    project.git('push', '-q');
    await expect(record(['RECORD', 'y']).result).rejects.toThrow(/"cloud"/);
    expect(commands('produce')).toEqual([]);
  });

  it('a dry run records, copies and pushes nothing', async () => {
    await handOffDay();
    const before = project.git('status', '--porcelain');
    const outcome = await record([], {dryRun: true}).result;
    expect(outcome.status).toBe('dry-run');
    expect(outcome.plan!.credits).toBeGreaterThan(0);
    expect(commands('produce')).toEqual([]);
    expect(deliveryFolders()).toEqual([]);
    expect(project.git('status', '--porcelain')).toBe(before);
  });

  it('records nothing without the word RECORD', async () => {
    await handOffDay();
    const {result, asked} = record(['yes']);
    expect((await result).status).toBe('cancelled');
    expect(asked.at(-1)).toMatch(/Type RECORD/);
    expect(commands('produce')).toEqual([]);
  });

  it('records, delivers both languages, keeps the takes, writes the records and pushes them', async () => {
    await handOffDay();
    const {result, asked} = record(['RECORD', 'y', 'y']);
    const outcome = await result;
    expect(outcome.status).toBe('done');
    expect(outcome.pushed).toBe(true);
    expect(commands('produce')).toHaveLength(6);
    expect(commands('produce').some((args) => args.includes('--cached'))).toBe(false);
    expect(commands('lesson').map((args) => args.at(-1))).toEqual(['en', 'te']);

    const english = '2026-12-24 Day 2 - Inside an MCP message - English';
    const telugu = '2026-12-24 Day 2 - Inside an MCP message - Telugu';
    expect(deliveryFolders()).toEqual([english, telugu, '_voice-takes']);
    expect(fs.readdirSync(path.join(project.delivery, english))).toEqual(expect.arrayContaining(['short-1-mcp-json-rpc.mp4', 'short-1-mcp-json-rpc.srt', 'short-1-mcp-json-rpc.txt', 'long-mcp-on-the-wire.mp4', 'captions-English.md']));
    // The Telugu long video is written over the English one, so each was copied aside before the other was made.
    expect(fs.readFileSync(path.join(project.delivery, english, 'long-mcp-on-the-wire.mp4'), 'utf8')).toBe('mcp-on-the-wire.mp4 en');
    expect(fs.readFileSync(path.join(project.delivery, telugu, 'long-mcp-on-the-wire.mp4'), 'utf8')).toBe('mcp-on-the-wire.mp4 te');
    expect(fs.readdirSync(path.join(project.delivery, '_voice-takes')).sort()).toEqual(['takes-day-02-en.tar.gz', 'takes-day-02-te.tar.gz']);

    const posts = loadManualPosts();
    expect(posts).toHaveLength(6);
    expect(new Set(posts.map((post) => post.date))).toEqual(new Set(['2026-12-24']));
    expect(originPosts()).toBe(6);
    // Day 2's words are measured already, so the measurement gains no row and nothing is warned about.
    expect(outcome.warnings).toEqual([]);
    expect(fs.readFileSync(path.join(project.desk, 'today.md'), 'utf8')).toMatch(/^1\. English Short/m);
    const status = officeStatus({now: NOW, publicDir: project.publicDir, day: DAY});
    expect(status.day!.done).toBe(true);
    expect(status.recorded!.videos).toHaveLength(6);
    // The owner is told that the first push opens GitHub's sign-in window.
    expect(asked.filter((question) => /Commit these and push them to work\? The first push opens GitHub's sign-in window/.test(question))).toHaveLength(2);

    // What the office's boss reads for the Upload card: `next` names the day still to make, and lists what Record day
    // made with each language's delivery folder, its publish time and the videos' titles.
    const next = officeStatus({now: NOW, publicDir: project.publicDir});
    expect(next.day!.day).toBe(1);
    expect(next.recordedDays.map((made) => made.day)).toEqual([DAY]);
    const text = formatStatus(next);
    expect(text).toContain('Next day to make: day 1');
    expect(text).toContain("Made by Record day, newest first (the folders are in the owner's account; the Upload card names them):");
    expect(text).toContain(`  Day 2, 2026-12-24, "Inside an MCP message": recorded ${NOW.toISOString()}`);
    expect(text).toMatch(new RegExp(`    English, publish at \\d\\d:\\d\\d Asia/Kolkata: .*${english}\n      mcp-json-rpc: \\S`));
    expect(text).toContain(path.join(project.delivery, telugu));
    // Asked for by its number, the day shows the same.
    expect(formatStatus(status)).toContain(`Recorded by Record day:\n  Day 2, 2026-12-24, "Inside an MCP message": recorded ${NOW.toISOString()}`);
    expect(formatStatus(status)).toContain(path.join(project.delivery, english));
  });

  it('measures new words of days 1 to 5 and says which tests then need a change', async () => {
    await handOffChanged('mcp-json-rpc', 'en', ' Look.');
    const takes = () => (JSON.parse(fs.readFileSync(path.join(project.root, 'tests', 'fixtures', 'measured', 'short3-takes.json'), 'utf8')) as {takes: Array<{topic: string; language: string; frames: number}>}).takes;
    const before = takes().length;
    const outcome = await record(['RECORD', 'y', 'y']).result;
    expect(takes()).toHaveLength(before + 1);
    expect(takes().at(-1)).toMatchObject({topic: 'mcp-json-rpc', language: 'en', frames: 5100, budget: 'calibrated'});
    expect(outcome.warnings.join('\n')).toContain('tests/core/short3-takes.test.ts');
  });

  it('pays nothing the second time, and only after the day number and the word GO', async () => {
    await handOffDay();
    await record(['RECORD', 'y', 'y']).result;
    project.calls.length = 0;
    expect((await record(['no']).result).status).toBe('cancelled');
    // Nothing to pay is no reason to start by itself: Record day also renders, delivers and writes the records.
    const unsure = record([String(DAY), 'RECORD']);
    expect((await unsure.result).status).toBe('cancelled');
    expect(unsure.asked.at(-1)).toMatch(/Nothing to pay.*Type GO/);
    expect(commands('produce')).toEqual([]);
    const outcome = await record([String(DAY), 'GO']).result;
    expect(outcome.status).toBe('done');
    expect(outcome.plan!.credits).toBe(0);
    expect(commands('produce')).toHaveLength(6);
    expect(commands('produce').every((args) => args.includes('--cached'))).toBe(true);
    expect(commands('credits')).toEqual([]);
    expect(loadManualPosts()).toHaveLength(6);
  });

  it('gives a day made from words handed over before rows of its own date, so that the ledger shows it made', async () => {
    await handOffDay();
    await record(['RECORD', 'y', 'y']).result;
    // As days 1 to 4 are in the repository: the same words, handed over before the series restarted.
    const ledger = JSON.parse(fs.readFileSync(PATHS.manualPosts, 'utf8')) as {posts: Array<{date: string}>};
    for (const row of ledger.posts) row.date = '2026-12-20';
    fs.writeFileSync(PATHS.manualPosts, `${JSON.stringify(ledger, null, 2)}\n`);
    project.git('commit', '-q', '-am', 'handed over before the restart');
    project.git('push', '-q');
    fs.rmSync(path.join(project.publicDir, 'inbox'), {recursive: true, force: true});
    expect(officeStatus({now: NOW, publicDir: project.publicDir, day: DAY}).day!.done).toBe(false);

    project.calls.length = 0;
    const outcome = await record([String(DAY), 'GO', 'y', 'y']).result;
    expect(outcome.status).toBe('done');
    expect(outcome.plan!.credits).toBe(0);
    expect(commands('produce').every((args) => args.includes('--cached'))).toBe(true);
    expect(loadManualPosts().map((row) => row.date).sort()).toEqual([...Array<string>(6).fill('2026-12-20'), ...Array<string>(6).fill('2026-12-24')]);
    expect(originPosts()).toBe(12);
    // Day 2's first video is not the one a test lists row by row, so nothing is warned about.
    expect(outcome.warnings).toEqual([]);
    // The ledger alone, which is all a cloud session has, shows the day as made.
    fs.rmSync(path.join(project.publicDir, 'inbox'), {recursive: true, force: true});
    expect(officeStatus({now: NOW, publicDir: project.publicDir, day: DAY}).day!.done).toBe(true);
  });

  it('restores the takes from the delivery folder rather than paying again', async () => {
    await handOffDay();
    await record(['RECORD', 'y', 'y']).result;
    fs.rmSync(PATHS.ttsCache, {recursive: true, force: true});
    const outcome = await record([String(DAY), 'GO']).result;
    expect(outcome.status).toBe('done');
    expect(outcome.plan!.videos.map((video) => video.action)).toEqual(Array(6).fill('reuse'));
  });

  it('stops when the words were handed over but their take is lost', async () => {
    await handOffDay();
    await record(['RECORD', 'y', 'y']).result;
    fs.rmSync(PATHS.ttsCache, {recursive: true, force: true});
    fs.rmSync(path.join(project.delivery, '_voice-takes'), {recursive: true, force: true});
    project.calls.length = 0;
    await expect(record([String(DAY)]).result).rejects.toThrow(/restore it rather than pay again/);
    expect(commands('produce')).toEqual([]);
  });

  it('offers English only when the balance does not cover both languages', async () => {
    await handOffDay();
    const plan = (await record([], {dryRun: true}).result).plan!;
    const english = plan.videos.filter((video) => video.language === 'en').reduce((sum, video) => sum + video.credits, 0);
    const outcome = await record(['y', 'RECORD', 'y'], {}, {credits: english + 1}).result;
    expect(outcome.status).toBe('done');
    expect(commands('produce').map((args) => args[args.indexOf('-l') + 1])).toEqual(['en', 'en', 'en']);
  });

  it('refuses a storyboard changed on the branch since the office copied it', async () => {
    await handOffDay();
    const file = path.join(project.root, 'content', 'shorts3', 'mcp-json-rpc.json');
    const story = JSON.parse(fs.readFileSync(file, 'utf8')) as {title: string};
    fs.writeFileSync(file, `${JSON.stringify({...story, title: `${story.title} again`}, null, 2)}\n`);
    project.git('commit', '-q', '-am', 'a change on the branch');
    project.git('push', '-q');
    await expect(record(['RECORD']).result).rejects.toThrow(/Changed on the branch/);
    expect(commands('produce')).toEqual([]);
  });

  it('keeps the takes and says to check the balance when a recording stops', async () => {
    await handOffDay();
    const fail = (args: readonly string[]) => args[0] === 'produce' && args[1] === 'mcp-transports';
    await expect(record(['RECORD'], {}, {fail}).result).rejects.toThrow(/check npm run yts -- credits first/);
    expect(commands('produce')).toHaveLength(2);
    expect(fs.readdirSync(path.join(project.delivery, '_voice-takes'))).toEqual(['takes-day-02-en.tar.gz']);
    expect(loadManualPosts()).toEqual([]);
  });

  it('takes a corrected handoff after a recording that failed, and pays only for what is new', async () => {
    await handOffChanged('mcp-transports', 'en', ' Look.');
    const fail = (args: readonly string[]) => args[0] === 'produce' && args[1] === 'mcp-transports';
    await expect(record(['RECORD'], {}, {fail}).result).rejects.toThrow(/stopped/);
    expect(project.git('status', '--porcelain')).toBe('');
    await handOffChanged('mcp-transports', 'en', ' See.');
    project.calls.length = 0;
    const outcome = await record(['RECORD', 'y', 'y']).result;
    expect(outcome.status).toBe('done');
    expect(outcome.plan!.videos.filter((video) => video.language === 'en').map((video) => video.action).sort()).toEqual(['record', 'record', 'reuse']);
    expect(fs.readFileSync(shortFile('mcp-transports'), 'utf8')).toContain(' See.');
  });

  it('puts back what a run closed halfway left, and refuses a change it did not make', async () => {
    await handOffChanged('mcp-transports', 'en', ' Look.');
    const committed = fs.readFileSync(shortFile('mcp-transports'));
    let left = Buffer.alloc(0);
    const watch = (args: readonly string[]) => {
      if (args[0] === 'validate') left = fs.readFileSync(shortFile('mcp-transports'));
      return false;
    };
    await record([], {dryRun: true}, {fail: watch}).result;
    expect(left.equals(committed)).toBe(false);
    // The window was closed: the copied file is still there when the next handoff arrives.
    await handOffChanged('mcp-transports', 'en', ' See.');
    fs.writeFileSync(shortFile('mcp-transports'), left);
    project.git('add', '-A');
    expect((await record([], {dryRun: true}).result).status).toBe('dry-run');
    expect(project.git('status', '--porcelain')).toBe('');
    fs.appendFileSync(shortFile('mcp-transports'), ' ');
    await expect(record([], {dryRun: true}).result).rejects.toThrow(/changes of its own.*stash push --include-untracked -- "content\/shorts3\/mcp-transports\.json"/s);
  });

  it('takes a corrected Telugu handoff after English was delivered and pushed', async () => {
    await handOffChanged('mcp-transports', 'te', ' Look.');
    const fail = (args: readonly string[]) => args[0] === 'produce' && args[1] === 'mcp-transports' && args.includes('te');
    await expect(record(['RECORD', 'y'], {}, {fail}).result).rejects.toThrow(/stopped/);
    expect(originPosts()).toBe(3);
    expect(project.git('status', '--porcelain')).toBe('');
    // Made from the office's copy, which is on the commit from before the English push.
    const base = project.git('rev-parse', 'HEAD~1').trim();
    await handOffChanged('mcp-transports', 'te', ' See.');
    const manifest = path.join(project.publicDir, 'outbox', 'day-02', 'manifest.json');
    fs.writeFileSync(manifest, JSON.stringify({...(JSON.parse(fs.readFileSync(manifest, 'utf8')) as object), baseCommit: base}));
    const outcome = await record([String(DAY), 'RECORD', 'y', 'y']).result;
    expect(outcome.status).toBe('done');
    expect(outcome.plan!.videos.filter((video) => video.language === 'en').every((video) => video.action === 'reuse')).toBe(true);
    expect(originPosts()).toBe(6);
  });

  it('keeps the rows of both sides when another session pushes to the ledger while it records', async () => {
    await handOffDay();
    let pushed = 0;
    const elsewhere = (args: readonly string[]) => {
      if (args[0] === 'lesson') pushRowFromElsewhere(`elsewhere-${++pushed}`);
      return false;
    };
    const outcome = await record(['RECORD', 'y', 'y'], {}, {fail: elsewhere}).result;
    expect(pushed).toBe(2);
    expect(outcome).toMatchObject({status: 'done', pushed: true});
    expect(originPosts()).toBe(8);
    expect(project.git('status', '--porcelain')).toBe('');
  });

  it('pushes records that were left, committed or not, after another session added rows', async () => {
    await handOffDay();
    // The owner says no to both pushes: the rows wait in this copy.
    const outcome = await record(['RECORD', 'n', 'n']).result;
    expect(outcome.pushed).toBe(false);
    pushRowFromElsewhere('elsewhere-1');
    const again = record(['y', 'no']);
    expect((await again.result).status).toBe('cancelled');
    expect(originPosts()).toBe(7);
    // The same for a commit that was made and not pushed.
    const ledger = JSON.parse(fs.readFileSync(PATHS.manualPosts, 'utf8')) as {posts: Array<{date: string}>};
    ledger.posts.push({...ledger.posts[0]!, date: '2027-01-05'});
    fs.writeFileSync(PATHS.manualPosts, `${JSON.stringify(ledger, null, 2)}\n`);
    project.git('commit', '-q', '-am', 'a commit whose push failed');
    pushRowFromElsewhere('elsewhere-2');
    expect((await record(['y', 'no']).result).status).toBe('cancelled');
    expect(originPosts()).toBe(9);
  });

  it('goes on with the day when the branch and this copy changed the same lines', async () => {
    await handOffChanged('mcp-transports', 'en', ' Look.');
    let done = false;
    const elsewhere = (args: readonly string[]) => {
      if (args[0] === 'lesson' && !done) {
        done = true;
        const other = path.join(path.dirname(project.root), 'editor');
        execFileSync('git', ['clone', '-q', project.origin, other], {stdio: 'pipe'});
        const file = path.join(other, 'content', 'shorts3', 'mcp-transports.json');
        const story = JSON.parse(fs.readFileSync(file, 'utf8')) as {scenes: Array<{narration: {en: string}}>};
        story.scenes[0]!.narration.en += ' Other.';
        fs.writeFileSync(file, `${JSON.stringify(story, null, 2)}\n`);
        execFileSync('git', ['-c', 'user.name=Other', '-c', 'user.email=other@localhost', '-c', 'commit.gpgsign=false', 'commit', '-q', '-am', 'an edit'], {cwd: other, stdio: 'pipe'});
        execFileSync('git', ['push', '-q'], {cwd: other, stdio: 'pipe'});
      }
      return false;
    };
    const outcome = await record(['RECORD', 'y', 'y'], {}, {fail: elsewhere}).result;
    expect(outcome).toMatchObject({status: 'done', pushed: false});
    expect(deliveryFolders()).toHaveLength(3);
    expect(log.join('\n')).toMatch(/Not pushed: This copy and work on GitHub changed the same lines, and nothing was lost/);
    expect(project.git('rev-parse', '--abbrev-ref', 'HEAD').trim()).toBe('work');
  });

  it('says in recorded.json and next when the long video was not made', async () => {
    await handOffDay();
    const fail = (args: readonly string[]) => args[0] === 'lesson' && args.includes('te');
    await record(['RECORD', 'y', 'y'], {}, {fail}).result;
    const text = () => formatStatus(officeStatus({now: NOW, publicDir: project.publicDir, day: DAY}));
    expect(text()).toContain('long video: The long video (en)');
    expect(text()).toContain('long video: NOT MADE');
    await record([String(DAY), 'GO']).result;
    expect(text()).toContain('long video: The long video (te)');
    expect(text()).not.toContain('NOT MADE');
  });

  /** The checkout as a computer has it where git was installed and never told a name: no setting of git's gives one. */
  async function withoutCommitName<T>(body: () => Promise<T>): Promise<T> {
    const empty = path.join(path.dirname(project.root), 'no-git-settings');
    fs.writeFileSync(empty, '');
    const before = {global: process.env.GIT_CONFIG_GLOBAL, system: process.env.GIT_CONFIG_SYSTEM};
    process.env.GIT_CONFIG_GLOBAL = empty;
    process.env.GIT_CONFIG_SYSTEM = empty;
    project.git('config', '--unset', 'user.name');
    try {
      return await body();
    } finally {
      for (const [key, value] of [['GIT_CONFIG_GLOBAL', before.global], ['GIT_CONFIG_SYSTEM', before.system]] as const) {
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
      }
    }
  }

  it('records nothing while git has no name for the commits it will make', async () => {
    await handOffDay();
    await withoutCommitName(async () => {
      await expect(record(['RECORD', 'y', 'y']).result).rejects.toThrow(/Nothing was recorded: git has no name and e-mail address for commits in this copy\. Run office\\setup-windows\.ps1 -Role Owner again/);
      expect(commands('produce')).toEqual([]);
      // A dry run says so and goes on.
      const dry = await record([], {dryRun: true}).result;
      expect(dry.status).toBe('dry-run');
      expect(dry.warnings.join('\n')).toContain('git has no name and e-mail address');
    });
  });

  it.skipIf(process.platform === 'win32')('goes on with the day when a commit fails, and says that nothing was pushed', async () => {
    await handOffDay();
    // The throwaway repository looks for its hooks here: one that refuses every commit.
    const hooks = path.join(path.dirname(project.root), 'no-hooks');
    fs.mkdirSync(hooks, {recursive: true});
    fs.writeFileSync(path.join(hooks, 'pre-commit'), '#!/bin/sh\necho "refused by the hook" >&2\nexit 1\n', {mode: 0o755});
    const outcome = await record(['RECORD', 'y', 'y']).result;
    expect(outcome.status).toBe('done');
    expect(outcome.pushed).toBe(false);
    // Telugu is still made and delivered after the English commit failed.
    expect(commands('produce')).toHaveLength(6);
    expect(deliveryFolders()).toHaveLength(3);
    expect(log.filter((line) => /^Could not commit: .*refused by the hook.*Nothing was pushed/s.test(line))).toHaveLength(2);
    expect(originPosts()).toBe(0);
    expect(loadManualPosts()).toHaveLength(6);
  });
});
