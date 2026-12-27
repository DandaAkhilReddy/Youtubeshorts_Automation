// kit.mjs photos --build               makes <data>/photos.json: every photograph the films may name, with its measures
// kit.mjs photos --add <name> <file>   takes a photograph of your own into the library of all workshops (a room behind the presenter, a place ...)
// kit.mjs photos <words>               searches: what a photograph shows, its screens, papers, points and pieces
//
// Where they come from, a later one takes the place of an earlier one of the same name:
//   1. plates/library/        the measures of about 120 photographs. The pictures themselves are not here; stand-ins are drawn (stand-ins.mjs)
//   2. config "photos"        your own: "public" is a folder of files, "plates" a JSON file of entries. A file there with the name of a stand-in
//                             (library/desk.webp) takes its place: same size in px, the screen at the same corners
//   3. <data>/photos-by-eye.json   more about them for the films of this workshop: framings, subjects, points
import {spawnSync} from 'node:child_process';
import {
  copyFileSync,
  existsSync,
  linkSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
} from 'node:fs';
import {dirname, extname, join, resolve} from 'node:path';
import {portraitOf} from './config.mjs';
import {config, DATA, json, KIT, photosFile, PUBLIC, PYTHON, writeJson} from './lib.mjs';

/** The same file under another name (a copy where the disk cannot link). A changed file takes the place of the old one. */
const link = (from, to) => {
  mkdirSync(dirname(to), {recursive: true});
  if (existsSync(to)) {
    const [a, b] = [statSync(from), statSync(to)];
    if (a.ino === b.ino || (a.size === b.size && a.mtimeMs <= b.mtimeMs)) return;
  }
  const tmp = `${to}.${process.pid}`;
  try {
    linkSync(from, tmp);
  } catch {
    copyFileSync(from, tmp);
  }
  renameSync(tmp, to);
};
const inData = (f) => resolve(DATA, f);
const merged = (p = {pieces: {}, points: {}, paper: {}, screens: {}, fg: null}, more) => ({
  ...p,
  ...more,
  ...Object.fromEntries(['pieces', 'points', 'paper', 'crops', 'screens'].map((k) => [k, {...p[k], ...more[k]}])),
});

export function build() {
  const src = config.photos ?? {};
  const library = join(KIT, 'plates/library');
  const plates = json(join(library, 'plates.json'));
  const tall = json(join(library, 'tall.json'));
  const about = json(join(library, 'about.json'));
  if (src.public && existsSync(inData(src.public)))
    for (const file of readdirSync(inData(src.public), {recursive: true})) {
      const from = join(inData(src.public), file);
      if (/\.(webp|png|jpe?g)$/i.test(file) && statSync(from).isFile()) link(from, join(PUBLIC, file));
    }
  // a taller print belongs to the photograph it was made from: a file of your own has none, unless you put that there too
  const yours = (file) => src.public && existsSync(join(inData(src.public), file));
  for (const [file, t] of Object.entries(tall)) if (yours(file) && !yours(t.file)) delete tall[file];
  for (const own of [src.plates && inData(src.plates), join(DATA, 'photos-by-eye.json')])
    if (own && existsSync(own))
      for (const [name, {see, ...more}] of Object.entries(json(own))) {
        if (name.startsWith('_')) continue;
        if (!plates[name] && !(more.photo && more.size)) {
          console.log(`${own}: "${name}" is not in the library, so it needs "photo" and "size"`);
          continue;
        }
        plates[name] = merged(plates[name], more);
        if (see) about[name] = {...about[name], see};
      }
  for (const lang of ['en', 'te']) {
    const p = portraitOf(lang);
    if (!p) continue;
    if (!existsSync(p.from))
      throw new Error(
        `the portrait of the channel (${lang}) is not there: ${p.from}. See "channel" in news/config.json`,
      );
    link(p.from, join(PUBLIC, p.file));
  }
  // the maps of films (maps/fetch.py): nobody else can make them again without the internet
  for (const [name, p] of Object.entries(existsSync(photosFile) ? json(photosFile).plates : {}))
    if (p.map) plates[name] = p;
  // the real pieces of every film stay (real/import.py wrote them)
  if (existsSync(join(PUBLIC, 'real')))
    for (const film of readdirSync(join(PUBLIC, 'real')).sort()) {
      const own = join(PUBLIC, 'real', film, 'index.json');
      if (existsSync(own)) Object.assign(plates, json(own));
    }
  writeJson(photosFile, {plates, tall, about});
  basics();
  console.log(`${Object.keys(plates).length} photographs: ${photosFile}`);
}

/** What every film needs: the grey figure that stands where pictures of the presenter are still missing, and the film grain. */
export function basics() {
  if (existsSync(join(PUBLIC, 'presenter/figure-shadow.webp')) && existsSync(join(PUBLIC, 'gen/grain7.png'))) return;
  const r = spawnSync(PYTHON, [join(KIT, 'render/shadows.py'), 'basics', PUBLIC], {encoding: 'utf8'});
  if (r.error || r.status)
    throw new Error(
      `Python with pillow and numpy is needed (${PYTHON}): npm run news -- setup\n${(r.stderr ?? r.error.message).slice(-300)}`,
    );
}

/** Takes one photograph into the person's own library: its file and an entry with its size. Screens and points are added there by hand. */
export function add(name, file) {
  const src = config.photos ?? {};
  if (!/^[a-z][a-z0-9_]*$/.test(name ?? '') || !file)
    throw new Error('photos --add <name: small letters, digits, _> <picture file>');
  if (!existsSync(file)) throw new Error(`there is no file ${file}`);
  if (!src.public || !src.plates)
    throw new Error('the settings of the workshop (kit.local.json) have no "photos": {"public", "plates"}');
  const own = existsSync(inData(src.plates)) ? json(inData(src.plates)) : {};
  const to = `library/own/${name}${extname(file).toLowerCase()}`;
  const r = spawnSync(
    PYTHON,
    ['-I', '-c', 'import sys; from PIL import Image; print(*Image.open(sys.argv[1]).size)', resolve(file)],
    {encoding: 'utf8'},
  );
  if (r.status) throw new Error(`${file} is not a picture that can be read`);
  const size = r.stdout.trim().split(' ').map(Number);
  mkdirSync(join(inData(src.public), 'library/own'), {recursive: true});
  copyFileSync(file, join(inData(src.public), to));
  own[name] = {...own[name], size, photo: to};
  writeJson(inData(src.plates), own);
  rmSync(join(PUBLIC, to), {force: true});
  build();
  console.log(`"${name}" (${size.join(' x ')}): use it as "plate": "${name}" or "room": "${name}"`);
}

export function search(words) {
  const {plates, about = {}} = JSON.parse(readFileSync(photosFile, 'utf8'));
  const keys = (o) => Object.keys(o ?? {}).join(' ') || '-';
  const hits = Object.entries(plates)
    .map(([name, p]) => {
      const a = about[name] ?? {};
      const text = `${name} ${name} ${a.see} ${a.place} ${(a.good_for ?? []).join(' ')} ${a.note}`.toLowerCase();
      return {name, p, a, n: words.filter((w) => text.includes(w.toLowerCase())).length};
    })
    .filter((h) => !words.length || h.n)
    .sort((x, y) => y.n - x.n);
  for (const {name, p, a} of hits.slice(0, words.length ? 12 : 999))
    console.log(
      `${name}: ${a.see ?? ''}\n   ${p.size.join('x')}  screens: ${keys(p.screens)}  paper: ${keys(p.paper)}  points: ${keys(p.points)}  pieces: ${keys(p.pieces)}${p.crops ? `  framed by eye: ${keys(p.crops)}` : ''}`,
    );
  if (!hits.length) console.log('nothing fits; more words, or ask for a new photograph');
}
