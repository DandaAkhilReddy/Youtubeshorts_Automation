/**
 * One recorder at a time, so that a day of the series is never recorded, and paid for, twice.
 *
 * content/recorder.json says who records the 3-minute Shorts: "cloud", a Claude Code cloud session such as a daily
 * routine, or "computer", the owner's own computer. In a cloud session `produce --format short3` records no new take
 * while it says "computer". The switch is read from the branch on origin right before each recording, never from the
 * checkout, so a change made after the session started counts, and nothing is recorded when it cannot be read.
 *
 * To change it: edit content/recorder.json, commit it and push it to the branch that `recorder.branch` in
 * config/channel.json names. On a computer of your own nothing is asked: there you are the one who starts a recording.
 */
import {execFile} from 'node:child_process';
import {z} from 'zod';
import {loadConfig} from '../pipeline/config';
import {PATHS} from '../pipeline/paths';

export const RECORDER_FILE = 'content/recorder.json';

const recorderSchema = z.strictObject({recorder: z.enum(['cloud', 'computer'])});
export type Recorder = z.infer<typeof recorderSchema>['recorder'];

const parseRecorder = (text: string): Recorder => recorderSchema.parse(JSON.parse(text)).recorder;

export type GitResult = {code: number; stdout: string; stderr: string};
/** Runs git with an argument list, never through a shell. Tests replace it. */
export type Git = (args: readonly string[], cwd: string) => Promise<GitResult>;

const runGit: Git = (args, cwd) =>
  new Promise((resolve) => {
    execFile('git', [...args], {cwd, encoding: 'utf8', windowsHide: true}, (error, stdout, stderr) => {
      // A git that could not be started says so in the error alone: its code is then a name such as ENOENT.
      const code = error === null ? 0 : typeof error.code === 'number' ? error.code : 1;
      resolve({code, stdout, stderr: stderr || (error?.message ?? '')});
    });
  });

/** A Claude Code cloud session: where a routine runs, with the ElevenLabs key added by the proxy (CLAUDE.md). */
export const inCloudSession = (env: NodeJS.ProcessEnv = process.env): boolean => env.CLAUDE_CODE_REMOTE === 'true' || env.ELEVENLABS_API_KEY === 'proxy-injected';

/** Throws when this is a cloud session and the branch says the owner's computer records, or cannot be read. */
export async function refuseCloudRecording(options: {env?: NodeJS.ProcessEnv; git?: Git; branch?: string} = {}): Promise<void> {
  if (!inCloudSession(options.env)) return;
  const git = options.git ?? runGit;
  const branch = options.branch ?? loadConfig().recorder?.branch;
  if (branch === undefined) {
    throw new Error(`Nothing was recorded: config/channel.json does not say which branch ${RECORDER_FILE} is read from. Add "recorder": {"branch": "<the branch you push to>"}.`);
  }
  const where = `${RECORDER_FILE} on origin/${branch}`;
  const read = async (args: string[]): Promise<string> => {
    const result = await git(args, PATHS.root);
    if (result.code !== 0) throw new Error(`Nothing was recorded: ${where} could not be read (git ${args[0]}: ${result.stderr.trim()}). Try again.`);
    return result.stdout;
  };
  const tracking = `refs/remotes/origin/${branch}`;
  await read(['fetch', '--quiet', 'origin', `+refs/heads/${branch}:${tracking}`]);
  // A branch without the file has no switch yet: the cloud records.
  if ((await read(['ls-tree', '--name-only', tracking, '--', RECORDER_FILE])).trim() === '') return;
  if (parseRecorder(await read(['show', `${tracking}:${RECORDER_FILE}`])) === 'computer') {
    throw new Error(
      `Nothing was recorded: ${where} says "computer", so the series is recorded on the owner's computer. ` +
        `A recorded take renders free with --cached. To record in the cloud again, the owner sets ${RECORDER_FILE} to "cloud" and pushes it to ${branch}.`,
    );
  }
}
