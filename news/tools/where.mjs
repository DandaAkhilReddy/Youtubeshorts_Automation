// where.mjs: the places of news/ for the Node programs; the same as where.py, which explains them.
import {existsSync, readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {dirname, join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

export const NEWS = resolve(dirname(fileURLToPath(import.meta.url)), '..');
export const ROOT = dirname(NEWS);
const file = ['config.json', 'config.example.json'].map((f) => join(NEWS, f)).find(existsSync);
export const CONFIG = file ? JSON.parse(readFileSync(file, 'utf8')) : {};
const folders = CONFIG.folders ?? {};
export const WORK = resolve(process.env.NEWS_WORK || folders.work || join(NEWS, 'work'));
export const FAST = resolve(process.env.NEWS_FAST || folders.fast || (existsSync('/dev/shm') ? '/dev/shm/news' : join(tmpdir(), 'news')));
export const DAYS = join(WORK, 'days');
export const VOICES = join(WORK, 'voices');
export const CLIPS = join(WORK, 'clips');
export const PRESENTER = join(WORK, 'presenter', CONFIG.presenter || 'me');
export const FILMS = join(WORK, 'films.json');
export const LANGUAGES = CONFIG.languages ?? ['en'];
export const KIT = join(NEWS, 'kit');
export const shop = (name) => join(WORK, name);
export const python = () => {
  const own = CONFIG.programs?.python || process.env.NEWS_PYTHON;
  const venv = join(WORK, 'venv', process.platform === 'win32' ? 'Scripts' : 'bin', 'python');
  return own || (existsSync(venv) ? venv : 'python3');
};
