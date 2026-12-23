/**
 * The voice takes kept beside the delivery folders (`_voice-takes`), so that a narration recorded once, by the cloud
 * routine or by Record day, is never paid for again. Only take.mp3 and alignment.json of a take's own folder are
 * copied, and a take already in .cache/tts is never overwritten.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type {Runner} from './run';

const TAKE_KEY = /^[0-9a-f]{24}$/;
const TAKE_FILES = ['take.mp3', 'alignment.json'] as const;
const ARCHIVE = /\.(tar|tar\.gz|tgz|zip)$/i;

/** Windows' own tar (bsdtar, which also reads zip), never a GNU tar from Git that would read "C:" as a remote host. */
export const tarProgram = (env: NodeJS.ProcessEnv = process.env, platform: NodeJS.Platform = process.platform): string =>
  platform === 'win32' ? path.win32.join(env.SystemRoot ?? 'C:\\Windows', 'System32', 'tar.exe') : 'tar';

/** Copy one take into the cache, unless it is there already or is not a whole take. */
function copyTake(from: string, cacheDir: string, key: string): boolean {
  const to = path.join(cacheDir, key);
  if (TAKE_FILES.every((file) => fs.existsSync(path.join(to, file)))) return false;
  if (!TAKE_FILES.every((file) => fs.existsSync(path.join(from, file)) && fs.lstatSync(path.join(from, file)).isFile())) return false;
  fs.mkdirSync(to, {recursive: true});
  for (const file of TAKE_FILES) fs.copyFileSync(path.join(from, file), path.join(to, file));
  return true;
}

/** Every take folder under `dir`, whatever it is nested in; links are not followed. */
function takeFolders(dir: string): Array<{key: string; dir: string}> {
  const found: Array<{key: string; dir: string}> = [];
  for (const entry of fs.readdirSync(dir, {withFileTypes: true})) {
    if (!entry.isDirectory()) continue;
    const full = path.join(dir, entry.name);
    if (TAKE_KEY.test(entry.name)) found.push({key: entry.name, dir: full});
    else found.push(...takeFolders(full));
  }
  return found;
}

/** Put the takes of `takesDir` into the cache: loose take folders and tar or zip archives. Returns the keys added. */
export async function restoreTakes(takesDir: string, cacheDir: string, run: Runner, log: (line: string) => void): Promise<string[]> {
  if (!fs.existsSync(takesDir)) return [];
  const restored: string[] = [];
  const take = (dir: string): void => {
    for (const folder of takeFolders(dir)) if (copyTake(folder.dir, cacheDir, folder.key)) restored.push(folder.key);
  };
  take(takesDir);
  for (const name of fs.readdirSync(takesDir).filter((file) => ARCHIVE.test(file)).sort()) {
    const into = fs.mkdtempSync(path.join(os.tmpdir(), 'office-takes-'));
    try {
      const unpacked = await run(tarProgram(), ['-xf', path.join(takesDir, name), '-C', into], {cwd: into});
      if (unpacked.code !== 0) log(`WARNING: could not unpack ${name}: ${unpacked.stderr.trim()}`);
      take(into);
    } finally {
      fs.rmSync(into, {recursive: true, force: true});
    }
  }
  return restored;
}

/** Pack the takes of a day into `takesDir`. An archive of an earlier run is kept beside the new one. */
export async function archiveTakes(keys: readonly string[], cacheDir: string, takesDir: string, name: string, now: Date, run: Runner): Promise<string | null> {
  const present = [...new Set(keys)].filter((key) => TAKE_KEY.test(key) && TAKE_FILES.every((file) => fs.existsSync(path.join(cacheDir, key, file))));
  if (present.length === 0) return null;
  fs.mkdirSync(takesDir, {recursive: true});
  let file = path.join(takesDir, `${name}.tar.gz`);
  if (fs.existsSync(file)) file = path.join(takesDir, `${name}-${now.toISOString().replace(/[:.]/g, '-')}.tar.gz`);
  const packed = await run(tarProgram(), ['-czf', file, '-C', cacheDir, ...present], {cwd: cacheDir});
  if (packed.code !== 0) throw new Error(`Could not save the voice takes to ${file}: ${packed.stderr.trim()}. Copy .cache/tts somewhere safe before anything else.`);
  return file;
}
