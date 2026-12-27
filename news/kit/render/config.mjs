// The settings of a workshop: its kit.local.json. When it is not there yet it is written here, from news/config.json, so that a new
// workshop needs no setting up: node news/kit/kit.mjs (or "npm run news -- kit <workshop> ...") just works.
//   data      where the films lie (<data>/<film>/film.json), beside the settings file or an absolute path
//   work      a fast disk for pieces, the browser program and locks; it may be deleted at any time
//   browser   a headless Chrome; left empty the kit finds one or fetches Remotion's own (about 150 MB, once)
//   python    the Python with the packages of news/requirements.txt
//   channel   name (small on every picture), title, handle, portrait, motto: one, or one for each language
//   pace      how fast each voice speaks, for films that have no recording yet (1 = usual)
//   photos    your own photographs: "public" a folder of files, "plates" their entries (KIT.md, "Your own photographs")
//   lines     finished sentences of the presenter (<lines>/<en|te>/<name>/)
import {existsSync, mkdirSync, readFileSync, renameSync, writeFileSync} from 'node:fs';
import {basename, dirname, extname, join, resolve} from 'node:path';
import {CONFIG as NEWS_CONFIG, FAST, NEWS, PRESENTER, python, WORK as NEWS_WORK} from '../../tools/where.mjs';

/** The workshop that $KIT_CONFIG names; called without it, the kit has one of its own: news/work/kit/. */
export const FILE = resolve(process.env.KIT_CONFIG || join(NEWS_WORK, 'kit', 'kit.local.json'));
/** A picture of the channel named in news/config.json: its place under <data>/public, and the file it comes from. */
export const portraitOf = (lang) => {
  const own = NEWS_CONFIG.channel?.[lang]?.portrait;
  return own ? {file: `gen/channel-${lang}${extname(own)}`, from: resolve(NEWS, own)} : null;
};
/** What a new workshop is given. */
export const usual = (folder) => {
  const channel = Object.fromEntries(
    Object.entries(NEWS_CONFIG.channel ?? {}).map(([lang, {portrait, ...c}]) => [
      lang,
      {name: NEWS_CONFIG.watermark ?? c.title ?? '', ...c, ...(portrait ? {portrait: portraitOf(lang).file} : {})},
    ]),
  );
  const photos = join(NEWS_WORK, 'photos');
  return {
    _: 'Written by the kit from news/config.json. Change it as you like; delete it and it is written anew.',
    data: 'data',
    work: join(FAST, `kit-${basename(folder)}`),
    browser: NEWS_CONFIG.programs?.browser ?? '',
    python: '',
    lines: join(PRESENTER, 'lines'),
    channel,
    pace: {en: 1, te: 1},
    photos: {public: photos, plates: join(photos, 'plates.json')},
  };
};
if (!existsSync(FILE)) {
  const folder = dirname(FILE);
  mkdirSync(join(folder, 'data'), {recursive: true});
  const part = `${FILE}.${process.pid}`;
  writeFileSync(part, `${JSON.stringify(usual(folder), null, 1)}\n`);
  renameSync(part, FILE);
}
let own;
try {
  own = JSON.parse(readFileSync(FILE, 'utf8'));
} catch (e) {
  throw new Error(`${FILE} is not valid JSON: ${e.message}`);
}
/** A Chrome without a window that is on this computer already, or null: then Remotion's own is used (render/lib.mjs fetches it). */
const found = () =>
  [
    own.browser,
    NEWS_CONFIG.programs?.browser,
    process.env.NEWS_BROWSER,
    '/opt/pw-browsers/chromium_headless_shell',
  ].find((f) => f && existsSync(f)) ?? null;
export const config = {
  ...own,
  data: own.data || 'data',
  work: own.work || join(FAST, 'kit'),
  browser: found(),
  python: own.python || python(),
};
