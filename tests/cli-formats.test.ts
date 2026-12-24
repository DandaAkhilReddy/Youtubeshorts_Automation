/**
 * The command line and the formats: `validate`, `stills` and `produce` take the 59-second storyboard of a topic
 * unless `--format short3` asks for its 3-minute one. Run as tests/cli.test.ts runs it: src/cli.ts in a process of its
 * own, in a scratch project. Nothing is rendered: the commands that would render are only asked for their help.
 */
import {spawnSync} from 'node:child_process';
import fs from 'node:fs';
import {createRequire} from 'node:module';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {afterEach, beforeEach, describe, expect, it} from 'vitest';
import {PATHS, ROOT, storyboardPath} from '../src/pipeline/paths';
import {TOPIC, sampleStoryboard, scratchProject, type ScratchProject} from './pipeline/project';

const TSX = pathToFileURL(createRequire(import.meta.url).resolve('tsx')).href;
const IN_PROJECT = pathToFileURL(path.join(import.meta.dirname, 'cliProject.ts')).href;
const FIXTURE = path.join(ROOT, 'tests', 'fixtures', 'shorts3', `${TOPIC}.json`);

let project: ScratchProject;
beforeEach(() => {
  project = scratchProject();
  project.writeStoryboard(sampleStoryboard());
});
afterEach(() => project.remove());

function yts(...args: string[]): {status: number | null; output: string} {
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^https?_proxy$/i.test(key)));
  const run = spawnSync(process.execPath, ['--import', TSX, '--import', IN_PROJECT, path.join(ROOT, 'src', 'cli.ts'), ...args], {
    cwd: project.root,
    env: {...env, YTS_TEST_PROJECT: project.root},
    encoding: 'utf8',
    timeout: 60_000,
  });
  if (run.error) throw run.error;
  return {status: run.status, output: `${run.stdout}${run.stderr}`};
}

const writeLong = (change: (board: {scenes: Array<{role: string; narration: {en: string}}>}) => void = () => {}): void => {
  const board = JSON.parse(fs.readFileSync(FIXTURE, 'utf8'));
  change(board);
  fs.mkdirSync(PATHS.shorts3, {recursive: true});
  fs.writeFileSync(storyboardPath(TOPIC, 'short3'), JSON.stringify(board, null, 2));
};

describe('validate --format short3', () => {
  it('checks the 3-minute storyboards, which plain validate leaves alone', () => {
    writeLong();
    const long = yts('validate', '--format', 'short3');
    expect(long.output).toMatch(/^ok {3}load-balancing$/m);
    // The channel of the tests has three languages, and this storyboard is in English so far: said, not refused.
    expect(long.output).toMatch(/^ {5}NOTE no Hindi, Telugu narration: only the languages it has can be produced\.$/m);
    expect(long.output).not.toMatch(/daily job/);
    expect(long.status).toBe(0);
    // By topic too.
    expect(yts('validate', TOPIC, '--format', 'short3').output).toMatch(/^ok {3}load-balancing$/m);
  });

  it('fails, with exit status 1, on a storyboard the template does not pass, and says where', () => {
    writeLong((board) => {
      board.scenes[0]!.narration.en = board.scenes[0]!.narration.en.replace('Why does your app {ask}crash on the very day it finally {day}gets popular?', 'Your app {ask}runs on one server and it {day}gets popular.');
      board.scenes[12]!.role = 'teach';
    });
    const run = yts('validate', '--format', 'short3');
    expect(run.output).toMatch(/^FAIL load-balancing$/m);
    expect(run.output).toMatch(/^ {5}ERROR scenes\[12\]\.role: the last scene of a 3-minute Short is its outro, not a "teach" scene\./m);
    expect(run.output).toMatch(/^ {5}ERROR scenes\[12\]\.part: a teach scene names the part it belongs to/m);
    expect(run.output).toMatch(/^ {5}ERROR scenes\[0\]\.narration\.en: the video opens with "Your app runs on one server and it gets popular\.", which neither asks a question nor names a failure\./m);
    expect(run.status).toBe(1);
  });

  it("holds them to the template of the channel's series, as config/channel.json has it", () => {
    // The channel the tests are written for has no spoken name, hook line or subscribe line: the fixture passed above.
    writeLong();
    project.writeConfig({
      ...project.config,
      brand: {...project.config.brand, spokenName: 'Akhil Reddy Danda', hookLine: "Want to know how? Here's how.", subscribeLine: 'If this is helping, tap subscribe.', outroAsk: 'Want to know?'},
    });
    const run = yts('validate', '--format', 'short3');
    expect(run.output).toMatch(/^FAIL load-balancing$/m);
    expect(run.output).toMatch(/^ {5}ERROR scenes\[4\]\.narration\.en: the subscribe scene says "If this is making sense so far, tap subscribe\. It keeps these videos coming\."; every video of the series says the channel's line/m);
    // The rules of the template: the hook's question and line, no agenda, a why scene, no part read aloud.
    expect(run.output).toMatch(/^ {5}ERROR scenes\[0\]\.narration\.en: the hook ends ".*"\. Every video of the series asks its question and then says the channel's hook line/m);
    expect(run.output).toMatch(/^ {5}ERROR scenes\[0\]\.narration\.en: the hook opens with "Why"/m);
    expect(run.output).toMatch(/^ {5}ERROR scenes\[1\]\.role: an agenda reads the plan aloud before anything is shown/m);
    expect(run.output).toMatch(/^ {5}ERROR scenes: there is no why scene/m);
    expect(run.output).toMatch(/^ {5}ERROR scenes\[2\]\.narration\.en: "Part one" names a part of the video/m);
    expect(run.output).toMatch(/^ {5}ERROR scenes\[11\]\.narration\.en: the next scene does not end on a question mark/m);
    expect(run.output).toMatch(/^ {5}ERROR scenes\[12\]\.narration\.en: the outro opens with "That was load balancing in three minutes\."; every video of the series opens it with the channel's ask/m);
    expect(run.output).toMatch(/^ {5}ERROR scenes\[12\]\.narration\.en: the outro does not say what comes next\./m);
    expect(run.output).toMatch(/^ {5}ERROR scenes\[12\]\.narration\.en: the outro does not say "Subscribe to Akhil Reddy Danda"/m);
    expect(run.status).toBe(1);
    // The 59-second storyboards are not held to it.
    expect(yts('validate').output).toMatch(/^ok {3}load-balancing$/m);
  });

  it('leaves plain validate what it was: the 59-second storyboards, and nothing of the 3-minute ones', () => {
    // A 3-minute storyboard that would fail is not looked at.
    writeLong((board) => {
      board.scenes[12]!.role = 'teach';
    });
    const run = yts('validate');
    expect(run.output).toMatch(/^ok {3}load-balancing$/m);
    expect(run.output).not.toMatch(/FAIL/);
    expect(run.output).not.toMatch(/3-minute/);
    expect(run.status).toBe(0);
    expect(yts('validate', '--format', 'short59').output).toBe(run.output);
  });

  it('says where a topic\'s storyboard would be when there is none, and that there are none before the first is written', () => {
    const none = yts('validate', '--format', 'short3');
    expect(none.output).toMatch(new RegExp(`^No storyboards in ${path.join('content', 'shorts3')}\\.$`, 'm'));
    expect(none.status).toBe(0);
    const missing = yts('validate', TOPIC, '--format', 'short3');
    expect(missing.output).toMatch(new RegExp(`^FAIL load-balancing: no storyboard at ${path.join('content', 'shorts3', 'load-balancing.json')}$`, 'm'));
    expect(missing.status).toBe(1);
  });

  it('refuses a 59-second storyboard saved among the 3-minute ones, by what it is', () => {
    fs.mkdirSync(PATHS.shorts3, {recursive: true});
    fs.writeFileSync(storyboardPath(TOPIC, 'short3'), JSON.stringify(sampleStoryboard()));
    const run = yts('validate', '--format', 'short3');
    expect(run.output).toMatch(/^ {5}ERROR schemaVersion: this is a 59-second storyboard \(schemaVersion 1, in content\/storyboards\), and a 3-minute Short .* was asked for\.$/m);
    expect(run.status).toBe(1);
  });

  it('knows no other format', () => {
    const run = yts('validate', '--format', 'wide');
    expect(run.output).toMatch(/Unknown format "wide"\. Use one of: short59, short3/);
    expect(run.status).not.toBe(0);
  });
});

describe('the commands that draw', () => {
  it('take a format, and stills takes --sheet', () => {
    const stills = yts('stills', '--help').output;
    expect(stills).toMatch(/--format <format>/);
    expect(stills).toMatch(/--sheet\s+draw contact sheets instead/);
    expect(stills).toMatch(/one frame 12 frames after every cue/);
    const produce = yts('produce', '--help').output;
    expect(produce).toMatch(/--format <format>/);
    expect(produce).toMatch(/content\/shorts3/);
    expect(yts('verify', '--help').output).toMatch(/--format <format>/);
  });

  it('verify takes the planned frames of a 3-minute Short only, and only a whole number of them', () => {
    const fixed = yts('verify', 'none.mp4', '--frames', '5035');
    expect(fixed.output).toMatch(/--frames goes with --format short3\. A 59-second Short always has 1770 frames\./);
    expect(fixed.status).not.toBe(0);
    for (const count of ['many', '0', '-5', '4549.5']) {
      const run = yts('verify', 'none.mp4', '--format', 'short3', '--frames', count);
      expect(run.output, count).toContain(`"${count}" is not a number of frames`);
      expect(run.status, count).not.toBe(0);
    }
  });

  it('refuse a 3-minute Short of a topic that has none, before anything is drawn', () => {
    const run = yts('produce', TOPIC, '--format', 'short3', '--silent', '-l', 'en');
    expect(run.output).toMatch(new RegExp(`\\[en\\] FAILED: No 3-minute Short storyboard for "load-balancing" at ${path.join('content', 'shorts3', 'load-balancing.json')}`));
    expect(run.status).toBe(1);
    const frames = yts('stills', TOPIC, '--format', 'short3', '--sheet');
    expect(frames.output).toMatch(/No 3-minute Short storyboard for "load-balancing"/);
    expect(frames.status).toBe(1);
  });
});
