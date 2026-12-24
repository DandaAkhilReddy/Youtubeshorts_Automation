/**
 * The work branch from an office checkout: the owner's clone commits Record day's records and the recorder switch and
 * pushes them; the office's clone only merges what is new into its own local branch and never pushes.
 */
import fs from 'node:fs';
import path from 'node:path';
import {PATHS} from '../pipeline/paths';
import {LEDGER_FILES, appendManualPosts, appendTakeRows, rowsBeyond} from './ledger';
import {RECORDER_FILE, clearLockHint, loadRecorder, recordLockFile, type Recorder} from './project';
import {git, gitOut, type Runner} from './run';

export const currentBranch = (run: Runner): Promise<string> => gitOut(run, PATHS.root, ['rev-parse', '--abbrev-ref', 'HEAD']);

/**
 * Bring origin's commits into this checkout of `branch`, keeping commits of its own that are not pushed yet. Rows that
 * both sides added to the ledger files are no conflict: origin's come first, then this checkout's own.
 */
export async function updateFromOrigin(run: Runner, branch: string): Promise<void> {
  const current = await currentBranch(run);
  if (current !== branch) throw new Error(`This checkout is on "${current}", not "${branch}".`);
  await gitOut(run, PATHS.root, ['fetch', 'origin', branch]);
  const [ahead, behind] = (await gitOut(run, PATHS.root, ['rev-list', '--left-right', '--count', `HEAD...origin/${branch}`])).split(/\s+/).map(Number);
  if (!behind) return;

  const base = await gitOut(run, PATHS.root, ['merge-base', 'HEAD', `origin/${branch}`]);
  const before: Record<string, string | null> = {};
  for (const file of LEDGER_FILES) {
    const shown = await git(run, PATHS.root, ['show', `${base}:${file}`]);
    before[file] = shown.code === 0 ? shown.stdout : null;
  }
  const rows = rowsBeyond(before);
  const addRows = (): void => {
    if (rows === null) return;
    appendManualPosts(rows.posts);
    appendTakeRows(rows.takes);
  };
  // Rows not committed yet would stop the update: they are added again below.
  const dirty = rows === null ? [] : await dirtyLedgers(run);
  if (dirty.length > 0) await gitOut(run, PATHS.root, ['checkout', '--quiet', 'HEAD', '--', ...dirty]);
  try {
    if (!ahead) {
      const merged = await git(run, PATHS.root, ['merge', '--ff-only', `origin/${branch}`]);
      if (merged.code !== 0) throw new Error(sameLines(branch, merged.stderr));
      return;
    }
    let rebased = await git(run, PATHS.root, ['rebase', '--autostash', `origin/${branch}`]);
    for (let step = 0; rebased.code !== 0 && step <= ahead; step++) {
      const conflicts = (await gitOut(run, PATHS.root, ['diff', '--name-only', '--diff-filter=U'])).split('\n').filter(Boolean);
      if (rows === null || conflicts.length === 0 || conflicts.some((file) => !(LEDGER_FILES as readonly string[]).includes(file))) break;
      // In a rebase "ours" is the branch being built on: origin's version, with the rows added so far.
      await gitOut(run, PATHS.root, ['checkout', '--ours', '--', ...conflicts]);
      addRows();
      await gitOut(run, PATHS.root, ['add', '--', ...conflicts]);
      rebased = await git(run, PATHS.root, ['-c', 'core.editor=:', 'rebase', '--continue']);
    }
    if (rebased.code !== 0) {
      await git(run, PATHS.root, ['rebase', '--abort']);
      throw new Error(sameLines(branch, rebased.stderr));
    }
  } finally {
    if (dirty.length > 0) addRows();
  }
}

const dirtyLedgers = async (run: Runner): Promise<string[]> => {
  const dirty: string[] = [];
  for (const file of LEDGER_FILES) {
    if ((await git(run, PATHS.root, ['cat-file', '-e', `HEAD:${file}`])).code !== 0) continue;
    if ((await git(run, PATHS.root, ['diff', '--quiet', 'HEAD', '--', file])).code !== 0) dirty.push(file);
  }
  return dirty;
};

const sameLines = (branch: string, why: string): string =>
  `This copy and ${branch} on GitHub changed the same lines, and nothing was lost: ${why.trim()}\nTo sort it out, open Claude Code in this folder (${PATHS.root}) and paste these lines.`;

/**
 * Whether git has a name and an e-mail address for a commit made in this checkout, from its settings alone. Without
 * them a commit stops, or, on a computer whose name carries a domain, git makes an address up from the account and the
 * computer's name, which would then be public on GitHub. Setup-Owner.ps1 asks for both once and keeps them in the
 * studio copy only.
 */
export async function hasCommitIdentity(run: Runner): Promise<boolean> {
  for (const key of ['user.name', 'user.email']) {
    const value = await git(run, PATHS.root, ['config', '--get', key]);
    if (value.code !== 0 || value.stdout.trim() === '') return false;
  }
  return true;
}

export const NO_COMMIT_IDENTITY =
  'git has no name and e-mail address for commits in this copy. Run office\\setup-windows.ps1 -Role Owner again: it asks for them once and keeps them in this copy only.';

/** Commit `files` on the branch and push it, after the owner says so. False when nothing was pushed. */
export async function commitAndPush(options: {
  run: Runner;
  branch: string;
  files: readonly string[];
  message: string;
  /** What to say when the owner answers no; Record day's words when left out. */
  declined?: string;
  confirm: (question: string) => Promise<string>;
  log: (line: string) => void;
}): Promise<boolean> {
  const {run, branch, log} = options;
  const present = options.files.filter((file) => fs.existsSync(path.join(PATHS.root, file)));
  if (present.length > 0) await gitOut(run, PATHS.root, ['add', '--', ...present]);
  const staged = (await git(run, PATHS.root, ['diff', '--cached', '--quiet'])).code !== 0;
  const ahead = Number(await gitOut(run, PATHS.root, ['rev-list', '--count', `origin/${branch}..HEAD`]));
  if (!staged && ahead === 0) return true;
  if (staged) log(await gitOut(run, PATHS.root, ['diff', '--cached', '--stat']));
  if (staged && !(await hasCommitIdentity(run))) {
    log(`Not committed and not pushed: ${NO_COMMIT_IDENTITY} The changes are kept here; run this again afterwards.`);
    return false;
  }
  const what = staged ? 'Commit these and push them' : `Push ${ahead} commit(s)`;
  const answer = await options.confirm(`${what} to ${branch}? The first push opens GitHub's sign-in window, which can be behind this one. (y/n) `);
  if (!/^y(es)?$/i.test(answer.trim())) {
    log(options.declined ?? 'Not pushed. Run Record day again to push them; until then the cloud does not know these videos were made.');
    return false;
  }
  if (staged) {
    // A commit that fails is said and survived, like a push that fails: the rest of the day is still made.
    const committed = await git(run, PATHS.root, ['commit', '-m', options.message]);
    if (committed.code !== 0) {
      log(`Could not commit: ${(committed.stderr || committed.stdout).trim()}. Nothing was pushed; the changes are kept here. Run this again once that is fixed.`);
      return false;
    }
  }
  let pushed = await git(run, PATHS.root, ['push', 'origin', branch]);
  if (pushed.code !== 0) {
    log('The push was refused: taking the new commits of the branch first.');
    try {
      await updateFromOrigin(run, branch);
    } catch (error) {
      // Said and survived, like any push that fails: the videos are made, and the rest of the day still is.
      log(`Not pushed: ${(error as Error).message}`);
      return false;
    }
    pushed = await git(run, PATHS.root, ['push', 'origin', branch]);
  }
  if (pushed.code !== 0) {
    log(`Could not push: ${pushed.stderr.trim()}. The commit is kept here, and the next run offers to push it.`);
    return false;
  }
  return true;
}

/** `office sync`, in the office's clone: merge the branch's new commits into the office's local branch. */
export async function syncOffice(options: {run: Runner; branch: string; officeBranch: string; log: (line: string) => void}): Promise<void> {
  const {run, branch, officeBranch, log} = options;
  const current = await currentBranch(run);
  if (current !== officeBranch) throw new Error(`sync runs in the office's checkout, on its branch "${officeBranch}"; this one is on "${current}".`);
  await gitOut(run, PATHS.root, ['fetch', 'origin', branch]);
  const merged = await git(run, PATHS.root, ['merge', '--no-edit', `origin/${branch}`]);
  if (merged.code !== 0) {
    await git(run, PATHS.root, ['merge', '--abort']);
    throw new Error(`Merging origin/${branch} conflicts; nothing was changed. Put it on Ask me.\n${(merged.stdout + merged.stderr).trim()}`);
  }
  log(merged.stdout.trim() || `Up to date with origin/${branch}.`);
}

/** Set-Recorder.ps1: who records from now on, committed and pushed with the owner's sign-in. */
export async function setRecorder(options: {
  run: Runner;
  branch: string;
  mode: Recorder;
  confirm: (question: string) => Promise<string>;
  log: (line: string) => void;
}): Promise<boolean> {
  const {run, branch, mode, log} = options;
  // The cloud would record what Record day has not pushed yet, and it would be paid for twice.
  if (mode === 'cloud' && fs.existsSync(recordLockFile())) {
    throw new Error(`The switch was not changed: Record day is still working in this copy. Let it finish first. ${clearLockHint()}`);
  }
  // Before the file is written: a switch that could not be committed would be left as a change of this copy's own.
  if (!(await hasCommitIdentity(run))) throw new Error(`The switch was not changed: ${NO_COMMIT_IDENTITY}`);
  await updateFromOrigin(run, branch);
  const file = path.join(PATHS.root, RECORDER_FILE);
  if (loadRecorder(file) !== mode) fs.writeFileSync(file, `${JSON.stringify({recorder: mode}, null, 2)}\n`);
  const pushed = await commitAndPush({run, branch, files: [RECORDER_FILE], message: `Recorder: ${mode}`, declined: 'Not switched.', confirm: options.confirm, log});
  if (pushed) {
    log(
      mode === 'computer'
        ? 'Record day records from now on. Make sure the cloud routine is turned off in claude.ai. The cloud needs no ElevenLabs secret meanwhile: taking it out of the cloud environment there keeps anything in the cloud from spending.'
        : 'The cloud routine records from now on. Turn it on again in claude.ai, and put the ElevenLabs secret back into its cloud environment if you took it out.',
    );
  } else if ((await git(run, PATHS.root, ['diff', '--quiet', 'HEAD', '--', RECORDER_FILE])).code !== 0) {
    // Not committed (a no, or a commit that failed): the file is put back, so that this copy says what the branch says.
    await git(run, PATHS.root, ['checkout', '--quiet', 'HEAD', '--', RECORDER_FILE]);
    log(`Nothing was changed: ${RECORDER_FILE} is as it was.`);
  }
  return pushed;
}
