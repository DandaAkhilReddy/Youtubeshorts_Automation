/**
 * One recorder at a time, so that a day of the series is never paid for twice. content/recorder.json on the branch says
 * who records: "cloud", the claude.ai routine, or "computer", the owner's Record day. Record day refuses unless it says
 * "computer" (src/office/record.ts). This is the other half: in a Claude Code cloud session, where the routine runs,
 * `produce` records no new 3-minute take while it says "computer". The branch on origin is asked right before each
 * recording, so a switch made after the session started counts, and nothing is recorded when it cannot be asked.
 */
import {PATHS} from '../pipeline/paths';
import {RECORDER_FILE, loadOfficeSettings, parseRecorder} from './project';
import {git, runProcess, type Runner} from './run';

/** A Claude Code cloud session: where the routine runs, with the ElevenLabs key added by the proxy (CLAUDE.md). */
export const inCloudSession = (env: NodeJS.ProcessEnv = process.env): boolean => env.CLAUDE_CODE_REMOTE === 'true' || env.ELEVENLABS_API_KEY === 'proxy-injected';

/** Throws when this is a cloud session and the branch says the owner's computer records, or cannot be read. */
export async function refuseCloudRecording(options: {env?: NodeJS.ProcessEnv; run?: Runner; branch?: string} = {}): Promise<void> {
  if (!inCloudSession(options.env)) return;
  const run = options.run ?? runProcess;
  const branch = options.branch ?? loadOfficeSettings().branch;
  const where = `${RECORDER_FILE} on origin/${branch}`;
  const read = async (args: string[]): Promise<string> => {
    const result = await git(run, PATHS.root, args);
    if (result.code !== 0) throw new Error(`Nothing was recorded: ${where} could not be read (git ${args[0]}: ${result.stderr.trim()}). Try again.`);
    return result.stdout;
  };
  const tracking = `refs/remotes/origin/${branch}`;
  await read(['fetch', '--quiet', 'origin', `+refs/heads/${branch}:${tracking}`]);
  // A branch without the file has no switch yet: the cloud records.
  if ((await read(['ls-tree', '--name-only', tracking, '--', RECORDER_FILE])).trim() === '') return;
  if (parseRecorder(await read(['show', `${tracking}:${RECORDER_FILE}`])) === 'computer') {
    throw new Error(
      `Nothing was recorded: ${where} says "computer", so the owner's Record day records the series. ` +
        'A recorded take renders free with --cached. To record in the cloud again, the owner runs office\\windows\\Set-Recorder.ps1 cloud.',
    );
  }
}
