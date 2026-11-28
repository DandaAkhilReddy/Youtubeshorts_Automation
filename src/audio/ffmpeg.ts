import {spawn} from 'node:child_process';

export const FFMPEG = process.env.YTS_FFMPEG ?? 'ffmpeg';
export const FFPROBE = process.env.YTS_FFPROBE ?? 'ffprobe';

export type RunResult = {stdout: Buffer; stderr: string};

export class CommandError extends Error {
  constructor(
    readonly command: string,
    readonly code: number | null,
    readonly stderr: string,
  ) {
    super(`${command} exited with code ${code}\n${stderr.split('\n').slice(-12).join('\n')}`);
    this.name = 'CommandError';
  }
}

/** Run a command, collect stdout as bytes and stderr as text, reject on a non-zero exit. */
export function run(command: string, args: string[], input?: Buffer): Promise<RunResult> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {stdio: ['pipe', 'pipe', 'pipe']});
    const out: Buffer[] = [];
    const err: Buffer[] = [];
    child.stdout.on('data', (chunk: Buffer) => out.push(chunk));
    child.stderr.on('data', (chunk: Buffer) => err.push(chunk));
    child.on('error', (error) => {
      const missing = (error as NodeJS.ErrnoException).code === 'ENOENT';
      reject(missing ? new Error(`"${command}" was not found. Install ffmpeg (it provides ffmpeg and ffprobe) and try again.`) : error);
    });
    child.on('close', (code) => {
      const stderr = Buffer.concat(err).toString('utf8');
      if (code === 0) resolve({stdout: Buffer.concat(out), stderr});
      else reject(new CommandError(command, code, stderr));
    });
    // A command that exits before reading its input must not crash the process with EPIPE.
    child.stdin.on('error', () => undefined);
    child.stdin.end(input);
  });
}

export const ffmpeg = (args: string[], input?: Buffer): Promise<RunResult> =>
  run(FFMPEG, ['-hide_banner', '-nostdin', '-loglevel', 'error', '-y', ...args], input);

/** Like `ffmpeg` but keeps informational output on stderr (needed to read loudnorm measurements). */
export const ffmpegVerbose = (args: string[]): Promise<RunResult> => run(FFMPEG, ['-hide_banner', '-nostdin', '-nostats', '-y', ...args]);

export async function ffprobeJson<T>(args: string[]): Promise<T> {
  const {stdout} = await run(FFPROBE, ['-v', 'error', '-of', 'json', ...args]);
  return JSON.parse(stdout.toString('utf8')) as T;
}
