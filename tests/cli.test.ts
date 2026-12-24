/**
 * The command line as CI and the Producer run it (`npm run yts -- validate`): src/cli.ts in a process of its own, in a
 * scratch project (tests/cliProject.ts points it there). It renders nothing and reaches nothing outside that project.
 */
import {spawnSync} from 'node:child_process';
import {createRequire} from 'node:module';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {afterEach, beforeEach, describe, expect, it} from 'vitest';
import {ROOT} from '../src/pipeline/paths';
import {TOPIC, sampleStoryboard, scratchProject, type ScratchProject} from './pipeline/project';
import {makeWeek, weekConfig} from './pipeline/weekFixture';

/** tsx's loader, by its own path, so that the command can run from the scratch project's folder. */
const TSX = pathToFileURL(createRequire(import.meta.url).resolve('tsx')).href;
const IN_PROJECT = pathToFileURL(path.join(import.meta.dirname, 'cliProject.ts')).href;

let project: ScratchProject;
beforeEach(() => {
  project = scratchProject();
});
afterEach(() => project.remove());

/**
 * `npm run yts -- <args>` in the scratch project: from its folder, so that no .env of the repository is read, and
 * without a proxy, which the command needs nowhere (with one, it would start itself again to use it).
 */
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

describe('validate', () => {
  const waiting = /ERROR made video 2099-01-05-1-hi: the Hindi video of Mon 5 Jan 19:00 \(week 2099-W02, approved\) was made from another version of this storyboard and is still to go out/;

  beforeEach(() => {
    // The weekly schedule made a Hindi video from the storyboard as it is, approved and waiting for its time.
    makeWeek(weekConfig(project.config, 'UC_test'), [{topicId: TOPIC, date: '2099-01-05', language: 'hi', folder: 'Approved'}], '2099-W02');
  });

  it('passes the storyboard a made video still to go out was made from', () => {
    const run = yts('validate');
    expect(run.output).toMatch(/^ok {3}load-balancing$/m);
    expect(run.output).not.toMatch(waiting);
    expect(run.status).toBe(0);
  });

  it('fails, with exit status 1, on a change that video no longer matches, and names it: CI and the Producer stop there', () => {
    project.writeStoryboard({...sampleStoryboard(), hook: 'One server is never enough.'});
    // Every storyboard, as CI checks a pull request, and the one topic, as the Producer checks it.
    for (const args of [['validate'], ['validate', TOPIC]]) {
      const run = yts(...args);
      expect(run.output, args.join(' ')).toMatch(/^FAIL load-balancing$/m);
      expect(run.output, args.join(' ')).toMatch(waiting);
      expect(run.status, args.join(' ')).toBe(1);
    }
  });

  it("passes a change to another language's narration, which that video does not say", () => {
    const english = sampleStoryboard();
    english.scenes[0]!.narration.en = english.scenes[0]!.narration.en.replace(/\s+\S+$/u, '.');
    project.writeStoryboard(english);
    const run = yts('validate', TOPIC);
    expect(run.output).toMatch(/^ok {3}load-balancing$/m);
    expect(run.output).not.toMatch(waiting);
    expect(run.status).toBe(0);
  });
});
