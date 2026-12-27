/**
 * The command line and the lesson: `yts lesson <lesson>` refuses, before anything is rendered, a lesson whose
 * chapters have no recorded take, names the lessons there are, and the lesson is a format a file can be verified in
 * but never one a storyboard is written in. Run as tests/cli.test.ts runs it: src/cli.ts in a process of its own, in
 * a scratch project. Nothing is rendered and no take is recorded.
 */
import {spawnSync} from 'node:child_process';
import fs from 'node:fs';
import {createRequire} from 'node:module';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {afterEach, beforeEach, describe, expect, it} from 'vitest';
import {PATHS, ROOT} from '../src/pipeline/paths';
import {scratchProject, type ScratchProject} from './pipeline/project';

const TSX = pathToFileURL(createRequire(import.meta.url).resolve('tsx')).href;
const IN_PROJECT = pathToFileURL(path.join(import.meta.dirname, 'cliProject.ts')).href;
const FIXTURES = path.join(ROOT, 'tests', 'fixtures', 'shorts3');

let project: ScratchProject;
beforeEach(() => {
  project = scratchProject();
  fs.mkdirSync(PATHS.shorts3, {recursive: true});
  fs.copyFileSync(path.join(FIXTURES, 'load-balancing.json'), path.join(PATHS.shorts3, 'load-balancing.json'));
  fs.writeFileSync(PATHS.lessons, JSON.stringify({lessons: [{id: 'day-one', title: 'Load balancing, the big picture', topics: ['load-balancing', 'caching-intro', 'queues-intro']}]}));
});
afterEach(() => project.remove());

function yts(...args: string[]): {status: number | null; output: string} {
  // No key for the voice service, and no proxy: whatever the command did, it could reach nothing.
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^https?_proxy$/i.test(key) && key !== 'ELEVENLABS_API_KEY'));
  const run = spawnSync(process.execPath, ['--import', TSX, '--import', IN_PROJECT, path.join(ROOT, 'src', 'cli.ts'), ...args], {
    cwd: project.root,
    env: {...env, YTS_TEST_PROJECT: project.root},
    encoding: 'utf8',
    timeout: 120_000,
  });
  if (run.error) throw run.error;
  return {status: run.status, output: `${run.stdout}${run.stderr}`};
}

describe('yts lesson', () => {
  it('names the lessons there are when asked for one that is not', () => {
    const run = yts('lesson', 'no-such-day');
    expect(run.output).toContain('No lesson "no-such-day" in content/lessons.json. There are: day-one');
    expect(run.status).toBe(1);
  });

  it('says which storyboard is missing, and how to try the lesson before it exists', () => {
    const run = yts('lesson', 'day-one', '--silent');
    expect(run.output).toMatch(/No 3-minute Short storyboard for "caching-intro".*name the ones to make it of with --topics/);
    expect(run.status).toBe(1);
  });

  it('refuses before anything is rendered when a chapter has no recorded take, and never records one', () => {
    const run = yts('lesson', 'day-one', '--topics', `load-balancing,${path.join(FIXTURES, 'every-picture.json')}`);
    expect(run.output).toContain('A lesson is made from the takes its Shorts were recorded with, and never records one. 2 chapters have no take to be cut from:');
    expect(run.output).toContain('chapter 1 (load-balancing): no take is recorded for its English narration as it is now');
    expect(run.output).toContain('chapter 2 (every-picture)');
    expect(run.output).toContain('Nothing was rendered');
    expect(run.output).not.toContain('[lesson] render');
    expect(run.status).toBe(1);
    expect(fs.existsSync(path.join(PATHS.out, 'lessons'))).toBe(false);
    expect(fs.existsSync(PATHS.ttsCache) ? fs.readdirSync(PATHS.ttsCache) : []).toEqual([]);
  }, 120_000);

  it('offers a preview without a voice, other topics and single frames', () => {
    const help = yts('lesson', '--help');
    for (const option of ['--silent', '--topics <ids>', '--frames <list>', '--language <code>']) expect(help.output).toContain(option);
    // The help wraps its lines where it likes.
    expect(help.output).toMatch(/never\s+records\s+a\s+voice/);
    expect(help.output).toMatch(/long\s+widescreen\s+video\s+\(1920x1080\)/);
    expect(help.status).toBe(0);
  });
});

describe('the lesson as a format', () => {
  it('is one a file can be verified in, held to its planned frames', () => {
    const run = yts('verify', 'none.mp4', '--format', 'lesson', '--frames', 'many');
    expect(run.output).toContain('"many" is not a number of frames');
    expect(run.status).not.toBe(0);
  });

  it('is no format a storyboard is written in', () => {
    for (const command of [['validate', '--format', 'lesson'], ['produce', 'load-balancing', '--format', 'lesson', '--silent']]) {
      const run = yts(...command);
      expect(run.output, command.join(' ')).toContain('Unknown format "lesson". Use one of: short59, short3');
      expect(run.status, command.join(' ')).not.toBe(0);
    }
  });
});
