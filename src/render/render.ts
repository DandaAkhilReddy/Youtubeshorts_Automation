/**
 * Thin wrapper around Remotion's programmatic renderer.
 *
 * The video is always rendered muted; `src/render/mux.ts` adds the sample-exact
 * audio track afterwards.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {bundle} from '@remotion/bundler';
import {ensureBrowser, openBrowser, renderMedia, renderStill, selectComposition} from '@remotion/renderer';
import {TOTAL_FRAMES} from '../core/constants';
import type {RenderProps} from '../core/resolve';

export const PROJECT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const ENTRY_POINT = path.join(PROJECT_ROOT, 'src', 'video', 'index.ts');
const COMPOSITION_ID = 'Short';

/** Browser builds that ship with Claude Code cloud sessions; used when present so nothing is downloaded. */
const PREINSTALLED_HEADLESS_SHELL = '/opt/pw-browsers/chromium_headless_shell';

type BrowserOptions = {browserExecutable: string | null; chromeMode: 'headless-shell'};

/**
 * Which browser renders the frames.
 *  1. YTS_BROWSER_EXECUTABLE, if set (must be a chrome-headless-shell binary).
 *  2. The headless shell pre-installed in Claude Code cloud sessions.
 *  3. Otherwise Remotion's own managed download (`npx remotion browser ensure`).
 */
export function browserOptions(): BrowserOptions {
  const explicit = process.env.YTS_BROWSER_EXECUTABLE;
  if (explicit) {
    if (!fs.existsSync(explicit)) throw new Error(`YTS_BROWSER_EXECUTABLE points to "${explicit}", which does not exist`);
    return {browserExecutable: explicit, chromeMode: 'headless-shell'};
  }
  if (fs.existsSync(PREINSTALLED_HEADLESS_SHELL)) {
    return {browserExecutable: PREINSTALLED_HEADLESS_SHELL, chromeMode: 'headless-shell'};
  }
  return {browserExecutable: null, chromeMode: 'headless-shell'};
}

let browserReady: Promise<BrowserOptions> | null = null;

/** Resolve the browser once; when none is configured, let Remotion download its own pinned build. */
function readyBrowser(): Promise<BrowserOptions> {
  browserReady ??= (async () => {
    const options = browserOptions();
    if (options.browserExecutable === null) await ensureBrowser({chromeMode: options.chromeMode, logLevel: 'error'});
    return options;
  })();
  return browserReady;
}

/** Remotion defaults to half the cores; frames here are light, so every core is used. */
const defaultConcurrency = (): number => Math.max(1, os.availableParallelism());

let bundled: Promise<string> | null = null;

/** Bundle the Remotion project once per process. */
export function getBundle(): Promise<string> {
  bundled ??= bundle({entryPoint: ENTRY_POINT});
  return bundled;
}

export type RenderProgress = {renderedFrames: number; encodedFrames: number; progress: number};

export type RenderShortOptions = {
  /** Frames rendered in parallel. Defaults to the number of CPU cores. */
  concurrency?: number | null;
  /** Render only these frames (inclusive), for quick checks. The result is then not a valid 59 s Short. */
  frameRange?: [number, number] | null;
  onProgress?: (progress: RenderProgress) => void;
};

/** Render the silent video. Resolves once the MP4 is written. */
export async function renderShort(props: RenderProps, outputLocation: string, options: RenderShortOptions = {}): Promise<void> {
  const serveUrl = await getBundle();
  const browser = await readyBrowser();
  const composition = await selectComposition({serveUrl, id: COMPOSITION_ID, inputProps: props, ...browser, logLevel: 'error'});
  if (composition.durationInFrames !== TOTAL_FRAMES) {
    throw new Error(`Composition is ${composition.durationInFrames} frames, expected ${TOTAL_FRAMES}`);
  }
  fs.mkdirSync(path.dirname(outputLocation), {recursive: true});
  await renderMedia({
    serveUrl,
    composition,
    inputProps: props,
    codec: 'h264',
    outputLocation,
    muted: true,
    imageFormat: 'jpeg',
    jpegQuality: 95,
    crf: 17,
    pixelFormat: 'yuv420p',
    colorSpace: 'bt709',
    concurrency: options.concurrency ?? defaultConcurrency(),
    frameRange: options.frameRange ?? null,
    overwrite: true,
    logLevel: 'error',
    onProgress: options.onProgress
      ? ({renderedFrames, encodedFrames, progress}) => options.onProgress?.({renderedFrames, encodedFrames, progress})
      : undefined,
    ...browser,
  });
}

/** Render individual frames as PNG files (`scale` 0.5 gives 540x960). Returns the paths in the same order as `frames`. */
export async function renderStills(props: RenderProps, frames: number[], outputDir: string, prefix = 'frame', scale = 1): Promise<string[]> {
  const serveUrl = await getBundle();
  const {browserExecutable, chromeMode} = await readyBrowser();
  fs.mkdirSync(outputDir, {recursive: true});
  const browser = await openBrowser('chrome', {browserExecutable, chromeMode});
  try {
    const composition = await selectComposition({serveUrl, id: COMPOSITION_ID, inputProps: props, puppeteerInstance: browser, logLevel: 'error'});
    const outputs: string[] = [];
    for (const frame of frames) {
      const clamped = Math.min(Math.max(0, Math.round(frame)), composition.durationInFrames - 1);
      const output = path.join(outputDir, `${prefix}-${String(clamped).padStart(4, '0')}.png`);
      await renderStill({serveUrl, composition, inputProps: props, output, frame: clamped, imageFormat: 'png', scale, puppeteerInstance: browser, overwrite: true, logLevel: 'error'});
      outputs.push(output);
    }
    return outputs;
  } finally {
    await browser.close({silent: true});
  }
}
