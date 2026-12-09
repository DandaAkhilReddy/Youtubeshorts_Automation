import {spawn} from 'node:child_process';

export const FFMPEG = process.env.YTS_FFMPEG ?? 'ffmpeg';
export const FFPROBE = process.env.YTS_FFPROBE ?? 'ffprobe';

/**
 * How long a command may run when the caller sets no limit of its own. Every
 * ffmpeg and ffprobe call here works on about a minute of media and finishes in
 * seconds, so five minutes is only ever reached by a command that will not finish.
 */
export const DEFAULT_TIMEOUT_MS = 5 * 60_000;

export type RunResult = {stdout: Buffer; stderr: string};

export type RunOptions = {
  /**
   * Stop the command and fail when it is still running after this long. Defaults to
   * `DEFAULT_TIMEOUT_MS`; pass `Infinity` for a command that may take as long as it needs.
   */
  timeoutMs?: number;
};

/** The longest delay a timer can hold. Node runs a timer set for longer after one millisecond. */
const MAX_TIMER_MS = 2 ** 31 - 1;

const stderrTail = (stderr: string): string => stderr.trimEnd().split('\n').slice(-12).join('\n');

export class CommandError extends Error {
  constructor(
    readonly command: string,
    readonly code: number | null,
    readonly stderr: string,
    summary = `${command} exited with code ${code}`,
  ) {
    super(`${summary}\n${stderrTail(stderr)}`.trimEnd());
    this.name = 'CommandError';
  }
}

/** The command was still running at its time limit and was killed. */
export class CommandTimeoutError extends CommandError {
  constructor(
    command: string,
    readonly args: readonly string[],
    readonly timeoutMs: number,
    stderr: string,
  ) {
    super(command, null, stderr, `${command} did not finish within ${formatSeconds(timeoutMs)} and was stopped: ${[command, ...args].join(' ')}`);
    this.name = 'CommandTimeoutError';
  }
}

const formatSeconds = (ms: number): string => `${Number((ms / 1000).toFixed(1))} s`;

/**
 * Run a command, collect stdout as bytes and stderr as text, reject on a non-zero exit.
 *
 * A command that outlives its time limit is killed and the call rejects with a
 * `CommandTimeoutError`. ffmpeg can spin for ever on an input it cannot make
 * progress on, and nothing above this function would notice: the caller would wait
 * until the whole job is cancelled, and its clean-up would never run.
 */
export function run(command: string, args: string[], input?: Buffer, options: RunOptions = {}): Promise<RunResult> {
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {stdio: ['pipe', 'pipe', 'pipe']});
    const out: Buffer[] = [];
    const err: Buffer[] = [];
    const stderr = (): string => Buffer.concat(err).toString('utf8');
    child.stdout.on('data', (chunk: Buffer) => out.push(chunk));
    child.stderr.on('data', (chunk: Buffer) => err.push(chunk));

    const timer = setTimeout(() => {
      // SIGKILL because a process stuck in a tight loop may never act on a polite signal.
      child.kill('SIGKILL');
      // Reject now instead of on "close": a grandchild that inherited the pipes could hold them open.
      child.stdout.destroy();
      child.stderr.destroy();
      reject(new CommandTimeoutError(command, args, timeoutMs, stderr()));
    }, Math.min(timeoutMs, MAX_TIMER_MS));

    child.on('error', (error) => {
      clearTimeout(timer);
      const missing = (error as NodeJS.ErrnoException).code === 'ENOENT';
      reject(missing ? new Error(`"${command}" was not found. Install ffmpeg (it provides ffmpeg and ffprobe) and try again.`) : error);
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code === 0) resolve({stdout: Buffer.concat(out), stderr: stderr()});
      else reject(new CommandError(command, code, stderr()));
    });
    // A command that exits before reading its input must not crash the process with EPIPE.
    child.stdin.on('error', () => undefined);
    child.stdin.end(input);
  });
}

export const ffmpeg = (args: string[], input?: Buffer, options?: RunOptions): Promise<RunResult> =>
  run(FFMPEG, ['-hide_banner', '-nostdin', '-loglevel', 'error', '-y', ...args], input, options);

/** Like `ffmpeg` but keeps informational output on stderr (needed to read loudnorm measurements). */
export const ffmpegVerbose = (args: string[], options?: RunOptions): Promise<RunResult> =>
  run(FFMPEG, ['-hide_banner', '-nostdin', '-nostats', '-y', ...args], undefined, options);

export async function ffprobeJson<T>(args: string[], options?: RunOptions): Promise<T> {
  const {stdout} = await run(FFPROBE, ['-v', 'error', '-of', 'json', ...args], undefined, options);
  return JSON.parse(stdout.toString('utf8')) as T;
}
