/** Running git, tar and the channel's own CLI. Everything that spends or publishes goes through here, so tests replace it. */
import {spawn} from 'node:child_process';

export type RunResult = {code: number; stdout: string; stderr: string};

/** Runs a program with an argument list (never through a shell). `show` prints its output instead of collecting it. */
export type Runner = (command: string, args: readonly string[], options: {cwd: string; show?: boolean}) => Promise<RunResult>;

export const runProcess: Runner = (command, args, {cwd, show}) =>
  new Promise((resolve, reject) => {
    const child = spawn(command, [...args], {cwd, windowsHide: true, stdio: show ? ['ignore', 'inherit', 'inherit'] : ['ignore', 'pipe', 'pipe']});
    let stdout = '';
    let stderr = '';
    child.stdout?.on('data', (data: Buffer) => (stdout += data.toString('utf8')));
    child.stderr?.on('data', (data: Buffer) => (stderr += data.toString('utf8')));
    child.on('error', reject);
    child.on('close', (code) => resolve({code: code ?? 1, stdout, stderr}));
  });

/** The arguments that run `npm run yts -- <args>` with this Node, without npm or a shell. */
export const ytsArgs = (args: readonly string[]): string[] => ['--import', 'tsx', 'src/cli.ts', ...args];

export const yts = (run: Runner, cwd: string, args: readonly string[], show = true): Promise<RunResult> => run(process.execPath, ytsArgs(args), {cwd, show});

export const git = (run: Runner, cwd: string, args: readonly string[]): Promise<RunResult> => run('git', args, {cwd});

/** git's output, trimmed; an error when git fails. */
export async function gitOut(run: Runner, cwd: string, args: readonly string[]): Promise<string> {
  const result = await git(run, cwd, args);
  if (result.code !== 0) throw new Error(`git ${args.join(' ')} failed: ${(result.stderr || result.stdout).trim()}`);
  return result.stdout.trim();
}
