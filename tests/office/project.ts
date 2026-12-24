/**
 * A throwaway copy of the channel for the office's tests: its own content/, config, office/ and caches in a git
 * repository with a bare "origin", and stand-ins for every command that renders or records (`yts`). PATHS points at it
 * until `remove`, so nothing in the real repository is read or written, and nothing is ever spent.
 */
import {execFileSync} from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {OFFICE_LANGUAGES, seriesDay, loadOfficeSettings, type OfficeLanguage} from '../../src/office/project';
import {runProcess, type Runner} from '../../src/office/run';
import {captionsSource} from '../../src/office/handoff';
import {appendTakeRows, measuredVoices, takeRow} from '../../src/office/ledger';
import {narrationOf, readShort3} from '../../src/office/videos';
import {loadConfig} from '../../src/pipeline/config';
import {PATHS, ROOT, outputPaths, projectPaths} from '../../src/pipeline/paths';

/** Day 2 of the plan: its storyboards are committed and it has no photos. The throwaway copy has its takes measured, as the days recorded in days 1 to 5 have (`measureDay`). */
export const DAY = 2;

export type FakeOptions = {
  /** What `yts credits` reports as left. */
  credits?: number;
  /** Commands of `yts` that fail. */
  fail?: (args: readonly string[]) => boolean;
};

export type OfficeProject = {
  root: string;
  origin: string;
  publicDir: string;
  delivery: string;
  desk: string;
  /** Every `yts` command that ran. */
  calls: string[][];
  run(options?: FakeOptions): Runner;
  git(...args: string[]): string;
  writeCaptions(): void;
  remove(): void;
};

const copy = (from: string, to: string): void => {
  fs.mkdirSync(path.dirname(to), {recursive: true});
  fs.cpSync(from, to, {recursive: true});
};

/** What `yts produce`, `lesson`, `verify`, `validate` and `credits` would leave behind, without rendering or recording. */
function fakeYts(args: readonly string[], options: FakeOptions): {code: number; stdout: string; stderr: string} {
  const ok = (stdout = '') => ({code: 0, stdout, stderr: ''});
  if (options.fail?.(args)) return {code: 1, stdout: '', stderr: 'it failed'};
  const [command, subject] = args;
  const language = args[args.indexOf('-l') + 1] as OfficeLanguage;
  if (command === 'credits') return ok(`ElevenLabs plan "creator": ${options.credits ?? 100_000} of 131000 credits left (0 used)\n`);
  if (command === 'produce') {
    const words = narrationOf(readShort3(subject!)!, language, loadConfig())!;
    if (!words.takeCached) {
      if (args.includes('--cached')) return {code: 1, stdout: '', stderr: 'no take'};
      const take = path.join(PATHS.ttsCache, words.takeKey);
      fs.mkdirSync(take, {recursive: true});
      fs.writeFileSync(path.join(take, 'take.mp3'), `voice of ${subject} in ${language}`);
      fs.writeFileSync(path.join(take, 'alignment.json'), '{"characters":[],"starts":[],"ends":[]}');
    }
    const out = outputPaths(subject!, language, 'final', 'short3');
    fs.mkdirSync(path.dirname(out.video), {recursive: true});
    fs.writeFileSync(out.video, `video ${subject} ${language}`);
    fs.writeFileSync(out.captions, `captions ${subject} ${language}`);
    fs.writeFileSync(out.report, JSON.stringify({verify: {ok: true}, spokenSha256: words.spokenSha256, frames: 5100}));
    return ok();
  }
  if (command === 'lesson') {
    const dir = path.join(PATHS.out, 'lessons', subject!);
    fs.mkdirSync(dir, {recursive: true});
    for (const name of [`${subject}.mp4`, `${subject}.srt`, 'thumbnail.png']) fs.writeFileSync(path.join(dir, name), `${name} ${language}`);
    fs.writeFileSync(path.join(dir, `${subject}.txt`), `TITLE\nThe long video (${language})\n`);
    return ok();
  }
  return ok();
}

/** A row of the length measurement for each narration of the day as it is written now, whether or not one was ever recorded from it. */
function measureDay(topics: readonly string[]): void {
  const config = loadConfig();
  const voices = measuredVoices();
  appendTakeRows(
    topics.flatMap((topic) => {
      const storyboard = readShort3(topic)!;
      return OFFICE_LANGUAGES.map((language) => takeRow(storyboard, language, narrationOf(storyboard, language, config)!, 5100, voices[language]!));
    }),
  );
}

export function officeProject(): OfficeProject {
  const original = {...PATHS};
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'office-test-'));
  const root = path.join(base, 'channel');
  const origin = path.join(base, 'origin.git');
  const publicDir = path.join(base, 'public');
  const delivery = path.join(base, 'delivery');
  const desk = path.join(base, 'desk');
  for (const dir of [publicDir, desk, delivery]) fs.mkdirSync(dir, {recursive: true});

  copy(path.join(ROOT, 'config', 'channel.json'), path.join(root, 'config', 'channel.json'));
  copy(path.join(ROOT, 'content', 'lessons.json'), path.join(root, 'content', 'lessons.json'));
  copy(path.join(ROOT, 'office'), path.join(root, 'office'));
  copy(path.join(ROOT, 'tests', 'fixtures', 'measured', 'short3-takes.json'), path.join(root, 'tests', 'fixtures', 'measured', 'short3-takes.json'));
  Object.assign(PATHS, projectPaths(root));
  const settings = loadOfficeSettings();
  for (const topic of seriesDay(DAY, settings).topics) copy(path.join(ROOT, 'content', 'shorts3', `${topic}.json`), path.join(root, 'content', 'shorts3', `${topic}.json`));
  measureDay(seriesDay(DAY, settings).topics);
  fs.writeFileSync(PATHS.manualPosts, `${JSON.stringify({about: 'test', posts: []}, null, 2)}\n`);
  fs.writeFileSync(path.join(root, 'content', 'recorder.json'), '{"recorder":"computer"}\n');
  fs.writeFileSync(path.join(root, 'office', 'office.json'), JSON.stringify({...settings, branch: 'work'}, null, 2));
  fs.writeFileSync(path.join(root, '.gitignore'), '.cache/\nout/\n');

  const git = (...args: string[]): string => execFileSync('git', args, {cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe']});
  execFileSync('git', ['init', '--bare', '-q', '-b', 'work', origin]);
  git('init', '-q', '-b', 'work');
  // The machine running the tests may sign commits or run hooks: the throwaway repository does neither.
  for (const [key, value] of [
    ['user.name', 'Test'],
    ['user.email', 'test@localhost'],
    ['commit.gpgsign', 'false'],
    ['core.hooksPath', path.join(base, 'no-hooks')],
    ['core.autocrlf', 'false'],
  ]) git('config', key!, value!);
  git('remote', 'add', 'origin', origin);
  git('add', '-A');
  git('commit', '-q', '-m', 'the channel');
  git('push', '-q', '-u', 'origin', 'work');

  const calls: string[][] = [];
  return {
    root,
    origin,
    publicDir,
    delivery,
    desk,
    calls,
    git,
    run:
      (options = {}) =>
      async (command, args, spawnOptions) => {
        if (command === process.execPath && args[2] === 'src/cli.ts') {
          const rest = args.slice(3);
          calls.push(rest);
          return fakeYts(rest, options);
        }
        return runProcess(command, args, spawnOptions);
      },
    writeCaptions: () => {
      for (const language of OFFICE_LANGUAGES) {
        const file = captionsSource(DAY, language);
        fs.mkdirSync(path.dirname(file), {recursive: true});
        fs.writeFileSync(file, `# Day ${DAY} captions (${language})\n`);
      }
    },
    remove: () => {
      Object.assign(PATHS, original);
      fs.rmSync(base, {recursive: true, force: true});
    },
  };
}
