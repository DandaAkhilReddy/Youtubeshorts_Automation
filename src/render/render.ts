/**
 * Thin wrapper around Remotion's programmatic renderer.
 *
 * The video is always rendered muted; `src/render/mux.ts` adds the sample-exact
 * audio track afterwards.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {bundle} from '@remotion/bundler';
import {ensureBrowser, openBrowser, renderMedia, renderStill, selectComposition} from '@remotion/renderer';
import {shapeOf} from '../core/format';
import type {LessonProps} from '../core/lesson';
import type {RenderProps} from '../core/resolve';
import type {SheetProps, SheetTile} from '../video/Sheet';

export const PROJECT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const ENTRY_POINT = path.join(PROJECT_ROOT, 'src', 'video', 'index.ts');
const COMPOSITION_ID = 'Short';
const SHEET_COMPOSITION_ID = 'Sheet';
const LESSON_COMPOSITION_ID = 'Lesson';

/** What can be rendered: a Short of either format, by the "Short" composition, or a lesson, by "Lesson". */
type Drawn = {id: typeof COMPOSITION_ID; props: RenderProps} | {id: typeof LESSON_COMPOSITION_ID; props: LessonProps};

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

/** The source trees the bundle is compiled from, and the pictures it serves (public). A change in any makes a bundle out of date. */
const BUNDLE_SOURCES = [path.join(PROJECT_ROOT, 'src', 'video'), path.join(PROJECT_ROOT, 'src', 'core'), path.join(PROJECT_ROOT, 'public')];

/** Bundle directories are named `yts-bundle-<pid>-<random>`, so it can be told whose each one is. */
const BUNDLE_DIR_PREFIX = 'yts-bundle-';
/** A directory of a process that is gone is only removed once it is this old. */
const ABANDONED_AFTER_MS = 60 * 60_000;

/**
 * A value that changes whenever a file under `dirs` is added, removed or rewritten.
 * Reads names, sizes and modification times only, so it costs a few milliseconds.
 */
export function sourceFingerprint(dirs: string[]): string {
  const hash = crypto.createHash('sha1');
  const visit = (dir: string): void => {
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dir, {withFileTypes: true});
    } catch {
      return;
    }
    for (const entry of entries.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))) {
      const file = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        visit(file);
        continue;
      }
      const stat = fs.statSync(file, {throwIfNoEntry: false});
      if (stat) hash.update(`${file}\0${stat.size}\0${stat.mtimeMs}\n`);
    }
  };
  for (const dir of dirs) visit(dir);
  return hash.digest('hex');
}

const isRunning = (pid: number): boolean => {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    // EPERM: the process exists but belongs to someone else.
    return (error as NodeJS.ErrnoException).code === 'EPERM';
  }
};

/**
 * Remove bundle directories whose process was killed before it could clean up.
 * The age limit protects a process this one cannot see, such as one in another
 * container that shares the temp directory: its pid would look dead from here.
 *
 * This is housekeeping. A directory that cannot be removed, such as another
 * user's in a shared temp directory, is left where it is and never stops a render.
 */
function removeAbandonedBundles(tempDir: string): void {
  let names: string[];
  try {
    names = fs.readdirSync(tempDir);
  } catch {
    return;
  }
  for (const name of names) {
    if (!name.startsWith(BUNDLE_DIR_PREFIX)) continue;
    const pid = Number(/^(\d+)-/.exec(name.slice(BUNDLE_DIR_PREFIX.length))?.[1]);
    if (!pid || isRunning(pid)) continue;
    const dir = path.join(tempDir, name);
    try {
      const stat = fs.statSync(dir, {throwIfNoEntry: false});
      if (stat && Date.now() - stat.mtimeMs >= ABANDONED_AFTER_MS) fs.rmSync(dir, {recursive: true, force: true});
    } catch {
      // Not ours to remove.
    }
  }
}

const dirsToRemoveAtExit = new Set<string>();
let exitHooksInstalled = false;

/** Remove `dir` when this process ends, whether it returns, calls `process.exit` or is stopped by a signal. */
function removeAtExit(dir: string): void {
  dirsToRemoveAtExit.add(dir);
  if (exitHooksInstalled) return;
  exitHooksInstalled = true;
  const removeAll = (): void => {
    for (const each of dirsToRemoveAtExit) fs.rmSync(each, {recursive: true, force: true});
    dirsToRemoveAtExit.clear();
  };
  process.once('exit', removeAll);
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) {
    process.once(signal, () => {
      // Another listener decides what the signal means; if it exits, the "exit" hook cleans up.
      if (process.listenerCount(signal) > 0) return;
      removeAll();
      // With this listener gone the signal has its normal effect again, so the process still dies of it.
      process.kill(process.pid, signal);
    });
  }
}

export type BundleStoreOptions = {
  /** Writes a bundle into `outDir`, which does not exist yet. */
  build: (outDir: string) => Promise<unknown>;
  /** Source trees the bundle is built from. */
  sources: string[];
  /** Where this process keeps its bundles. Defaults to the system temp directory. */
  tempDir?: string;
};

export type BundleStore = {
  /**
   * Run `render` with the path of an up-to-date bundle. The bundle stays on disk
   * until `render` settles, even if the sources change and a newer one is built meanwhile.
   */
  use<T>(render: (serveUrl: string) => Promise<T>): Promise<T>;
  /** Remove everything the store has written. */
  dispose(): void;
};

type StoredBundle = {dir: string; fingerprint: string; ready: Promise<string>; users: number; built: boolean};

/**
 * Keeps one bundle that matches the sources, in a directory that belongs to this
 * process alone and is removed when the process ends.
 *
 * A bundle is about 44 MB. Left in the temp directory by every process that renders,
 * they add up to gigabytes within a day of work. One directory shared by all
 * processes would not do either: several renders run side by side, and one would
 * rewrite the files another is serving frames from. A process that stays up for
 * hours (the MCP server) must also not go on rendering component code from before
 * an edit, so the bundle is rebuilt whenever the sources have changed.
 */
export function createBundleStore(options: BundleStoreOptions): BundleStore {
  let home: string | null = null;
  let current: StoredBundle | null = null;
  let built = 0;

  const homeDir = (): string => {
    if (home === null) {
      const tempDir = options.tempDir ?? os.tmpdir();
      removeAbandonedBundles(tempDir);
      home = fs.mkdtempSync(path.join(tempDir, `${BUNDLE_DIR_PREFIX}${process.pid}-`));
      removeAtExit(home);
    }
    return home;
  };

  /** Delete a bundle that has been replaced, once the last render using it is done. */
  const retire = (bundle: StoredBundle): void => {
    if (bundle !== current && bundle.users === 0) fs.rmSync(bundle.dir, {recursive: true, force: true});
  };

  /**
   * Whether the files of a finished bundle are still there. A temp directory is
   * not this process's alone: a clean-up job, or the sweep of a process that cannot
   * see this one, may empty it while a long-lived process is between renders.
   */
  const onDisk = (bundle: StoredBundle): boolean => !bundle.built || fs.existsSync(bundle.dir);

  const upToDate = (): StoredBundle => {
    // Taken before the build starts, so an edit made while it runs counts as newer than the bundle.
    const fingerprint = sourceFingerprint(options.sources);
    if (current && current.fingerprint === fingerprint && onDisk(current)) return current;
    const replaced = current;
    // The whole home directory may have gone with the bundle; a new one is then made.
    if (home !== null && !fs.existsSync(home)) {
      dirsToRemoveAtExit.delete(home);
      home = null;
    }
    const dir = path.join(homeDir(), String(++built));
    const ready = (async () => {
      await options.build(dir);
      return dir;
    })();
    const bundle: StoredBundle = {dir, fingerprint, users: 0, built: false, ready};
    current = bundle;
    ready.then(
      () => {
        bundle.built = true;
      },
      // A failed build is not kept, so the next render tries again instead of failing for ever.
      () => {
        if (current === bundle) current = null;
      },
    );
    if (replaced) retire(replaced);
    return bundle;
  };

  return {
    async use(render) {
      const bundle = upToDate();
      bundle.users++;
      try {
        return await render(await bundle.ready);
      } finally {
        bundle.users--;
        retire(bundle);
      }
    },
    dispose() {
      current = null;
      if (home === null) return;
      fs.rmSync(home, {recursive: true, force: true});
      dirsToRemoveAtExit.delete(home);
      home = null;
    },
  };
}

const bundles = createBundleStore({
  build: (outDir) => bundle({entryPoint: ENTRY_POINT, outDir, publicDir: path.join(PROJECT_ROOT, 'public')}),
  sources: BUNDLE_SOURCES,
});

/**
 * The path of a bundle that matches the sources, building one if needed. The
 * directory is this process's own: it is replaced when the sources change and
 * removed when the process ends, so the path must not be kept for later.
 */
export function getBundle(): Promise<string> {
  return bundles.use(async (serveUrl) => serveUrl);
}

export type RenderProgress = {renderedFrames: number; encodedFrames: number; progress: number};

export type RenderShortOptions = {
  /** Frames rendered in parallel. Defaults to the number of CPU cores. */
  concurrency?: number | null;
  /** Render only these frames (inclusive), for quick checks. The result is then not a valid video of its format. */
  frameRange?: [number, number] | null;
  onProgress?: (progress: RenderProgress) => void;
};

/** Render the silent video. Resolves once the MP4 is written. */
export function renderShort(props: RenderProps, outputLocation: string, options: RenderShortOptions = {}): Promise<void> {
  return bundles.use((serveUrl) => renderVideoFrom(serveUrl, {id: COMPOSITION_ID, props}, outputLocation, options));
}

/** Render the silent video of a lesson, 1920x1080 and its planned frames. Resolves once the MP4 is written. */
export function renderLesson(props: LessonProps, outputLocation: string, options: RenderShortOptions = {}): Promise<void> {
  return bundles.use((serveUrl) => renderVideoFrom(serveUrl, {id: LESSON_COMPOSITION_ID, props}, outputLocation, options));
}

async function renderVideoFrom(serveUrl: string, drawn: Drawn, outputLocation: string, options: RenderShortOptions): Promise<void> {
  const {props} = drawn;
  const browser = await readyBrowser();
  const composition = await selectComposition({serveUrl, id: drawn.id, inputProps: props, ...browser, logLevel: 'error'});
  // The composition takes its shape from the props; what is rendered must be the shape the props say, to the frame.
  const shape = shapeOf(props);
  if (composition.durationInFrames !== shape.durationInFrames) {
    throw new Error(`Composition is ${composition.durationInFrames} frames, expected ${shape.durationInFrames}`);
  }
  if (composition.width !== shape.width || composition.height !== shape.height) {
    throw new Error(`Composition is ${composition.width}x${composition.height}, expected ${shape.width}x${shape.height}`);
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
export function renderStills(props: RenderProps, frames: number[], outputDir: string, prefix = 'frame', scale = 1): Promise<string[]> {
  return bundles.use((serveUrl) => renderStillsFrom(serveUrl, {id: COMPOSITION_ID, props}, frames, outputDir, prefix, scale));
}

/** Render frames of a lesson as PNG files. Returns the paths in the same order as `frames`. */
export function renderLessonStills(props: LessonProps, frames: number[], outputDir: string, prefix = 'frame', scale = 1): Promise<string[]> {
  return bundles.use((serveUrl) => renderStillsFrom(serveUrl, {id: LESSON_COMPOSITION_ID, props}, frames, outputDir, prefix, scale));
}

async function renderStillsFrom(serveUrl: string, drawn: Drawn, frames: number[], outputDir: string, prefix: string, scale: number): Promise<string[]> {
  const {props} = drawn;
  const {browserExecutable, chromeMode} = await readyBrowser();
  fs.mkdirSync(outputDir, {recursive: true});
  const browser = await openBrowser('chrome', {browserExecutable, chromeMode});
  try {
    const composition = await selectComposition({serveUrl, id: drawn.id, inputProps: props, puppeteerInstance: browser, logLevel: 'error'});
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

/**
 * Render a lesson's thumbnail, 1280x720, as a PNG (src/video/Thumbnail.tsx). One still, drawn from the lesson's props
 * alone: the same lesson always gives the same picture.
 */
export function renderLessonThumbnail(props: LessonProps, output: string): Promise<string> {
  return bundles.use(async (serveUrl) => {
    const {browserExecutable, chromeMode} = await readyBrowser();
    fs.mkdirSync(path.dirname(output), {recursive: true});
    const browser = await openBrowser('chrome', {browserExecutable, chromeMode});
    try {
      const composition = await selectComposition({serveUrl, id: 'Thumbnail', inputProps: props, puppeteerInstance: browser, logLevel: 'error'});
      await renderStill({serveUrl, composition, inputProps: props, output, frame: 0, imageFormat: 'png', puppeteerInstance: browser, overwrite: true, logLevel: 'error'});
      return output;
    } finally {
      await browser.close({silent: true});
    }
  });
}

/** How many tiles a contact sheet holds: four across, three down. */
export const SHEET_GRID = {columns: 4, rows: 3} as const;

/**
 * Render frames of a video as contact sheets: a dozen to a PNG, four across and three down, each tile the video at
 * that frame with its label and its frame number written under it (src/video/Sheet.tsx). One picture is drawn per
 * sheet, so looking at every cue of a long storyboard takes a twelfth of the pictures. Returns the paths of the
 * sheets, in the order of the tiles.
 */
export function renderSheets(props: RenderProps, tiles: readonly SheetTile[], outputDir: string, prefix = 'sheet'): Promise<string[]> {
  return bundles.use((serveUrl) => renderSheetsFrom(serveUrl, props, tiles, outputDir, prefix));
}

async function renderSheetsFrom(serveUrl: string, props: RenderProps, tiles: readonly SheetTile[], outputDir: string, prefix: string): Promise<string[]> {
  const {browserExecutable, chromeMode} = await readyBrowser();
  fs.mkdirSync(outputDir, {recursive: true});
  const last = shapeOf(props).durationInFrames - 1;
  const held = tiles.map((tile) => ({...tile, frame: Math.min(Math.max(0, Math.round(tile.frame)), last)}));
  const perSheet = SHEET_GRID.columns * SHEET_GRID.rows;
  const browser = await openBrowser('chrome', {browserExecutable, chromeMode});
  try {
    const outputs: string[] = [];
    for (let first = 0; first < held.length; first += perSheet) {
      const onSheet = held.slice(first, first + perSheet);
      // The last sheet is only as tall as the rows it has.
      const inputProps: SheetProps = {video: props, tiles: onSheet, columns: SHEET_GRID.columns, rows: Math.ceil(onSheet.length / SHEET_GRID.columns)};
      const composition = await selectComposition({serveUrl, id: SHEET_COMPOSITION_ID, inputProps, puppeteerInstance: browser, logLevel: 'error'});
      const output = path.join(outputDir, `${prefix}-${String(first / perSheet + 1).padStart(2, '0')}.png`);
      await renderStill({serveUrl, composition, inputProps, output, frame: 0, imageFormat: 'png', puppeteerInstance: browser, overwrite: true, logLevel: 'error'});
      outputs.push(output);
    }
    return outputs;
  } finally {
    await browser.close({silent: true});
  }
}
