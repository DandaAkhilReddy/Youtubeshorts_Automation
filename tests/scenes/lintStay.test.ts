/**
 * The layout lint on a scene with a zoom and a note that stays by a box (`"stay": true`, style 2). Such a note has no
 * end of its own: it is up until a `clear` or another note takes it off. The lint counts the frames a zoom cuts a note
 * off for while the note is up, and for one that stays it once counted them for ever, so `validate` never came back
 * from a storyboard with both. A note is up as long as its picture is, and no longer.
 *
 * tests/fixtures/shorts3/zoom-standing-note.json is the smallest storyboard with such a scene (its `ask`): eight short
 * scenes, which is the fewest version 2 takes. It is linted in a process of its own, held to a time
 * (tests/scenes/lintProgram.ts): a lint that loops fails these tests, where one called here would hang the whole run.
 */
import {spawnSync} from 'node:child_process';
import fs from 'node:fs';
import {createRequire} from 'node:module';
import os from 'node:os';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {describe, expect, it} from 'vitest';
import {storyboardV2Schema, type StoryboardV2} from '../../src/core/storyboard';
import type {Issue} from '../../src/core/validate';

/** tsx's loader, by its own path, as tests/cli.test.ts names it. */
const TSX = pathToFileURL(createRequire(import.meta.url).resolve('tsx')).href;
const PROGRAM = path.join(import.meta.dirname, 'lintProgram.ts');
const FIXTURE = path.join(import.meta.dirname, '..', 'fixtures', 'shorts3', 'zoom-standing-note.json');

/** How long the lint may take, in ms: it needs a fraction of a second, and starting its process a few on a busy machine. */
const LINT_MS = 60_000;
/** A test with one such run. */
const TEST_MS = LINT_MS + 30_000;

type Step = Record<string, unknown>;
const SHOWN: Step = {at: '@start', do: 'show', ids: ['customer', 'shop', 'db', 'customer>shop', 'shop>db']};
const note = (more: Step = {}): Step => ({at: 'asks', do: 'note', near: 'customer', text: 'Where is order 42?', color: 'amber', ...more});
const zoom = (at: string, ids: string[]): Step => ({at, do: 'zoom', ids});

/** The fixture, or the fixture with the steps of its `ask` scene replaced. */
function board(steps?: Step[]): StoryboardV2 {
  const written = JSON.parse(fs.readFileSync(FIXTURE, 'utf8')) as {scenes: Array<{id: string; visual: {steps: Step[]}}>};
  if (steps) written.scenes.find((scene) => scene.id === 'ask')!.visual.steps = steps;
  return storyboardV2Schema.parse(written);
}

/** What the layout lint says about a storyboard, or an error when it has not finished in `LINT_MS`. */
function lint(storyboard: StoryboardV2): string[] {
  // Handed over as a file of its own, in a folder that goes again whatever the lint does.
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'yts-lint-'));
  try {
    const file = path.join(folder, 'storyboard.json');
    fs.writeFileSync(file, JSON.stringify(storyboard));
    const run = spawnSync(process.execPath, ['--import', TSX, PROGRAM, file], {encoding: 'utf8', timeout: LINT_MS});
    if (run.error) throw new Error(`the layout lint did not finish (it is held to ${LINT_MS / 1000} s): ${run.error.message}`);
    if (run.status !== 0) throw new Error(`the layout lint failed (status ${run.status}):\n${run.stderr}`);
    return (JSON.parse(run.stdout) as Issue[]).map((issue) => `${issue.level} ${issue.path}: ${issue.message}`);
  } finally {
    fs.rmSync(folder, {recursive: true, force: true});
  }
}

const CUT = /^warning scenes\[1\]\.visual\.steps\[1\]: the note by "customer" is cut off by the zoom/;

describe('lintStoryboard: a note that stays by a box in a scene with a zoom ("style 2")', () => {
  it('has such a scene: a zoom, and a note by a box that stays, which nothing takes off', () => {
    const ask = board().scenes.find((scene) => scene.id === 'ask')!;
    if (ask.visual.type !== 'diagram') throw new Error('the fixture\'s "ask" scene is a diagram');
    const steps = ask.visual.steps ?? [];
    const standing = steps.findIndex((step) => step.do === 'note' && step.near !== undefined && step.stay === true);
    expect(standing).toBeGreaterThanOrEqual(0);
    expect(steps.some((step) => step.do === 'zoom' && step.ids.length > 0)).toBe(true);
    // Nothing after it ends it: no other note, no clear.
    expect(steps.slice(standing + 1).some((step) => step.do === 'note' || step.do === 'clear')).toBe(false);
  });

  it(
    'returns, with nothing to say, when the zoom keeps the note in its frame',
    () => {
      // The zoom is on the customer, and takes the note by the customer into its framing: no frame cuts it off, so
      // nothing ever stopped the count but the end of the note, which it does not have.
      expect(lint(board())).toEqual([]);
    },
    TEST_MS,
  );

  it(
    'still says when a zoom leaves a note that stays out of its frame',
    () => {
      expect(lint(board([SHOWN, note({stay: true}), zoom('closer', ['db'])]))).toEqual([expect.stringMatching(CUT)]);
    },
    TEST_MS,
  );

  it(
    'counts a note that stays as up to the end of its scene: a zoom long after it was put up cuts it off',
    () => {
      // By {waits} a note that does not stay has long gone (it is up for under three seconds), and the zoom cuts nothing.
      expect(lint(board([SHOWN, note({stay: true}), zoom('waits', ['db'])]))).toEqual([expect.stringMatching(CUT)]);
    },
    TEST_MS,
  );

  it(
    'and says nothing of a note that does not stay, gone before that zoom comes',
    () => {
      expect(lint(board([SHOWN, note(), zoom('waits', ['db'])]))).toEqual([]);
    },
    TEST_MS,
  );
});
