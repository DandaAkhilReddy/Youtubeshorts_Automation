import {describe, expect, it} from 'vitest';
import {CommandError, CommandTimeoutError, DEFAULT_TIMEOUT_MS, run} from '../../src/audio/ffmpeg';

/** Node itself stands in for ffmpeg, so these run anywhere and take no media. */
const node = (script: string, timeoutMs?: number) => run(process.execPath, ['-e', script], undefined, timeoutMs === undefined ? {} : {timeoutMs});

const isRunning = (pid: number): boolean => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

const caught = async (promise: Promise<unknown>): Promise<unknown> => promise.then(() => null, (error: unknown) => error);

describe('run', () => {
  it('returns stdout as bytes and stderr as text', async () => {
    const result = await node('process.stdout.write("out"); process.stderr.write("err")');
    expect(result.stdout.toString('utf8')).toBe('out');
    expect(result.stderr).toBe('err');
  });

  it('passes its input to the command', async () => {
    const result = await run(process.execPath, ['-e', 'process.stdin.pipe(process.stdout)'], Buffer.from('hello'));
    expect(result.stdout.toString('utf8')).toBe('hello');
  });

  it('rejects with the exit code and the end of stderr when the command fails', async () => {
    const error = await caught(node('for (let i = 1; i <= 30; i++) console.error("line " + i); process.exit(3)'));
    expect(error).toBeInstanceOf(CommandError);
    expect(error).not.toBeInstanceOf(CommandTimeoutError);
    const failure = error as CommandError;
    expect(failure.code).toBe(3);
    expect(failure.message).toContain('exited with code 3');
    expect(failure.message).toContain('line 30');
    expect(failure.message).not.toContain('line 5\n');
  });

  it('kills a command that outlives its time limit and says what it was running', async () => {
    const started = Date.now();
    // Busy for ever, like ffmpeg looping an input that holds no samples.
    const error = await caught(node('console.error("pid " + process.pid); console.error("Nothing was written"); for (;;) {}', 3000));
    const elapsed = Date.now() - started;

    expect(error).toBeInstanceOf(CommandTimeoutError);
    const timeout = error as CommandTimeoutError;
    expect(timeout.timeoutMs).toBe(3000);
    expect(timeout.message).toContain('did not finish within 3 s');
    expect(timeout.message).toContain(`${process.execPath} -e console.error`);
    expect(timeout.message).toContain('Nothing was written');
    expect(elapsed).toBeGreaterThanOrEqual(2900);
    expect(elapsed).toBeLessThan(15_000);

    const pid = Number(/pid (\d+)/.exec(timeout.stderr)?.[1]);
    expect(pid).toBeGreaterThan(0);
    for (let wait = 0; wait < 50 && isRunning(pid); wait++) await new Promise((resolve) => setTimeout(resolve, 20));
    expect(isRunning(pid)).toBe(false);
  });

  it('leaves a command that finishes in time alone', async () => {
    const result = await node('setTimeout(() => process.stdout.write("done"), 200)', 20_000);
    expect(result.stdout.toString('utf8')).toBe('done');
  });

  it('takes a limit longer than a timer can hold as no limit, not as one that has already passed', async () => {
    for (const limit of [Infinity, 2 ** 31]) {
      const result = await node('setTimeout(() => process.stdout.write("done"), 200)', limit);
      expect(result.stdout.toString('utf8')).toBe('done');
    }
  });

  it('has a default limit long enough for any real command and far shorter than a job', () => {
    expect(DEFAULT_TIMEOUT_MS).toBeGreaterThanOrEqual(2 * 60_000);
    expect(DEFAULT_TIMEOUT_MS).toBeLessThanOrEqual(10 * 60_000);
  });

  it('explains a missing program', async () => {
    await expect(run('yts-no-such-program', [])).rejects.toThrow(/was not found/);
  });
});
