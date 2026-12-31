// Shared by all commands: the config, the kit's own code for Node, a film's files, the choice of frames, one bundle and one browser.
import {openBrowser, selectComposition} from '@remotion/renderer';
import {build} from 'esbuild';
import {spawn} from 'node:child_process';
import {createHash} from 'node:crypto';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import {basename, dirname, join, relative, resolve} from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {config, FILE as CONFIG} from './config.mjs';
import {browserPath} from './browser.mjs';
import {running} from './running.mjs';
import {standIns} from './stand-ins.mjs';

export const KIT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
export const json = (file) => JSON.parse(readFileSync(file, 'utf8'));
export const writeJson = (file, data) => {
  const text = `${JSON.stringify(data, null, 1)}\n`;
  if (existsSync(file) && readFileSync(file, 'utf8') === text) return;
  mkdirSync(dirname(file), {recursive: true});
  writeSafely(file, text);
};
/** Written beside it, then renamed: a full disk or a stopped program never leaves an empty or half file. */
export const writeSafely = (file, text) => {
  const part = `${file}.${process.pid}`;
  try {
    writeFileSync(part, text);
    renameSync(part, file);
  } catch (e) {
    rmSync(part, {force: true});
    throw e;
  }
};
/** Is this the fault of a full disk? In plain words, else null. */
export const diskFull = (e) =>
  e?.code === 'ENOSPC' || /ENOSPC|No space left on device|the disk is full/.test(`${e?.message ?? e}`)
    ? 'the disk is full: nothing half-written was kept. Look with "df -m / /dev/shm", make room, then run the same command again: it goes on where it stopped'
    : null;

// ---------------------------------------------------------------- the config: every path and name that is not the kit's

export {config};
/** The channel of a language: config "channel" is one {name, portrait} or one for each language, {"en": {...}, "te": {...}}. */
export const channelOf = (lang) => config.channel?.[lang] ?? config.channel;
/** What a stretch shows of the channel: its name (on every picture), and all of it where its card is on a screen. A new caption voids only pieces with the card. */
export const channelIn = (shots, lang) => {
  const c = channelOf(lang);
  const card = shots.some((s) =>
    [s, s.cross?.other].some((x) => Object.values(x?.screens ?? {}).some((v) => v?.app === 'channel')),
  );
  return card || !c?.portrait ? c : {name: c.name, portrait: c.portrait};
};
export const DATA = resolve(dirname(CONFIG), config.data);
export const PUBLIC = join(DATA, 'public');
export const WORK = config.work;
mkdirSync(WORK, {recursive: true});
export const PYTHON = config.python;
export const photosFile = join(DATA, 'photos.json');
export const hasPhotos = () => existsSync(photosFile);
/** Every photograph by its name, with its measures. Filled by readPhotos; the same object all the time. */
export const photos = {plates: {}, tall: {}};
// the wide film's own photographs (render/wide.py writes <data>/wide.json): a phone that stands whole in a room, as a
// photograph beside the upright one, "phone@room". No upright entry is ever changed, so no Short changes
const roomsWide = [];
export function readPhotos() {
  Object.assign(photos, hasPhotos() ? json(photosFile) : {});
  const own = join(DATA, 'wide.json');
  const {stands = {}, bodies = {}, rooms = {}} = json(existsSync(own) ? own : join(KIT, 'plates/library/wide.json'));
  roomsWide.splice(0, roomsWide.length, ...Object.values(rooms));
  for (const [file, box] of Object.entries(bodies))
    photos.tall[file] ??= {file, at: box, size: [box[2], box[3]], dy: 0};
  for (const [name, own] of Object.entries(stands))
    photos.plates[name.includes('@') ? name : `${name}@room`] = {
      ...photos.plates[name.split('@')[0]],
      float: undefined,
      ...own,
    };
}
readPhotos();

// ---------------------------------------------------------------- the kit's code in Node

const REGISTRY = /[\\/](shots|screens)[\\/](\w[\w-]*)\.tsx$/;
/** Bundles core/node.ts and imports it. A shot type or screen that does not compile is left out, with a warning, so an open file of a colleague stops nobody. */
let kit;
export async function core() {
  if (kit) return kit;
  const broken = new Map();
  for (;;) {
    try {
      const out = await build({
        entryPoints: [join(KIT, 'core/node.ts')],
        bundle: true,
        write: false,
        format: 'esm',
        platform: 'node',
        jsx: 'automatic',
        logLevel: 'silent',
        absWorkingDir: KIT,
        packages: 'external',
        loader: {'.woff2': 'empty'},
        plugins: [
          {
            name: 'kit',
            setup: (b) => {
              b.onResolve({filter: /\.woff2$/}, (a) => ({path: a.path, namespace: 'font'}));
              b.onLoad({filter: /.*/, namespace: 'font'}, () => ({contents: 'export default ""', loader: 'js'}));
              b.onLoad({filter: /ui[\\/]fonts\.ts$/}, () => ({
                contents:
                  'export const SANS = "s", MONO = "m", TELUGU = "t", BOTH = "s, t"; export const uiFontsLoaded = Promise.resolve();',
                loader: 'js',
              }));
              b.onLoad({filter: /ui[\\/]serif\.ts$/}, () => ({
                contents: 'export const SERIF = "r"; export const serifLoaded = Promise.resolve();',
                loader: 'js',
              }));
              b.onLoad({filter: REGISTRY}, (a) =>
                broken.has(a.path)
                  ? {contents: `export const ${a.path.match(REGISTRY)[2]} = undefined;`, loader: 'js'}
                  : undefined,
              );
            },
          },
        ],
      });
      const file = join(KIT, `.node-${process.pid}.mjs`);
      writeFileSync(file, out.outputFiles[0].text);
      try {
        kit = await import(pathToFileURL(file).href);
      } finally {
        rmSync(file, {force: true});
      }
      for (const list of [kit.REGISTRY.shots, kit.REGISTRY.screens])
        for (const k of Object.keys(list)) if (!list[k]) delete list[k];

      return kit;
    } catch (e) {
      const bad = (e.errors ?? [])
        .map((x) => x.location && resolve(KIT, x.location.file))
        .filter((f) => f && REGISTRY.test(f) && !broken.has(f));
      if (!bad.length) throw e;
      for (const f of bad) {
        const x = e.errors.find((y) => y.location && resolve(KIT, y.location.file) === f);
        broken.set(f, x.text);
        console.log(`WARNING left out, it does not compile: ${relative(KIT, f)}:${x.location.line} ${x.text}`);
      }
    }
  }
}

// ---------------------------------------------------------------- a film

export const filmDir = (film) => join(DATA, film);
export const langDir = (film, lang) => join(DATA, film, lang);
export function readFilm(film) {
  const file = join(filmDir(film), 'film.json');
  if (!existsSync(file)) throw new Error(`no film "${film}": ${file}`);
  let data;
  try {
    data = json(file);
  } catch (e) {
    throw new Error(`${file} is not valid JSON: ${e.message}`);
  }
  // voice, sound, pictures of the presenter and the finished film are found by this name
  if (data.film !== film)
    throw new Error(
      `${file} says "film": ${JSON.stringify(data.film)}, but its folder is "${film}". They have to be the same, or this film takes the other one's voice and pictures`,
    );
  return data;
}
/** The day file of a full video (format "wide"): <data>/<film>/day.json, <data>/<film>/film.json or <data>/<film>.json; null for a Short. */
export function dayFile(film) {
  for (const file of [join(filmDir(film), 'day.json'), join(filmDir(film), 'film.json'), join(DATA, `${film}.json`)])
    if (existsSync(file)) {
      try {
        if (json(file).format === 'wide') return file;
      } catch {
        /* readFilm says what is wrong with it */
      }
    }
  return null;
}
/** words.json of a language; estimated from the text when there is none, and again when an estimate is older than the film. */
export async function readWords(film, lang) {
  const file = join(langDir(film, lang), 'words.json');
  if (existsSync(file) && !json(file).estimated) return json(file);
  const {estimateWords} = await core();
  const words = estimateWords(readFilm(film), lang, config.pace?.[lang] ?? 1);
  writeJson(file, words);
  return words;
}
/** Plans the film anew (it takes no time) and writes plan.json and moments.json. */
export async function makePlan(film, lang) {
  const {planFilm} = await core();
  if (dayFile(film)) {
    // the full video: render/full.mjs puts its plan together from the plans of its Shorts, settled for the wide stage; it
    // gives {plan} or the plan. Each shot has `source`: [film, its first frame there]; from it hostsOf finds the presenter's pictures
    const made = await (await import('./full.mjs')).fullPlan(film, lang);
    const full = made.plan ?? made;
    writeJson(join(langDir(film, lang), 'plan.json'), full);
    return full;
  }
  const plan = planFilm(readFilm(film), lang, await readWords(film, lang), kit.REGISTRY, photos);
  writeJson(join(langDir(film, lang), 'plan.json'), plan);
  if (plan.moments.length)
    writeJson(join(langDir(film, lang), 'moments.json'), (await import('./host.mjs')).momentsFor(plan));
  return plan;
}

/** Scenes cut at the edges of the presenter's moments: the pieces of a render. */
export function piecesOf(plan) {
  const out = [];
  let n = 0;
  for (const s of plan.shots) {
    const last = out[out.length - 1];
    if (last && last.scene === s.scene && last.moment === s.moment) last.to = s.to;
    else {
      if (last?.scene !== s.scene) n += 1;
      out.push({n, scene: s.scene, from: s.from, to: s.to, moment: s.moment});
    }
  }
  const letter = {};
  return out.map((p) => {
    const parts = out.filter((x) => x.scene === p.scene).length;
    letter[p.scene] = (letter[p.scene] ?? -1) + 1;
    return {...p, id: `${String(p.n).padStart(2, '0')}${parts > 1 ? String.fromCharCode(97 + letter[p.scene]) : ''}`};
  });
}
export const shotAt = (plan, f) => plan.shots.find((s) => f >= s.from && f < s.to);
/**
 * Frames from what was asked: a shot (shop.2), a scene (shop), a moment (M3), "moments", "all", a frame (467), frames
 * (467-522), every 5th (467-522/5); several with commas or spaces. A shot gives its first, middle and last frame and one
 * 4 frames after each of its actions; `three` leaves the actions out.
 */
export function framesOf(plan, words, three = false) {
  const out = new Set();
  const byShot = (s) => {
    [s.from, Math.floor((s.from + s.to) / 2), s.to - 1].forEach((f) => out.add(f));
    if (!three)
      for (const a of s.acts)
        if (a.at > -100 && a.frame >= s.from && a.frame < s.to) out.add(Math.min(s.to - 1, a.frame + 4));
  };
  for (const w of words.flatMap((x) => x.split(',')).filter(Boolean)) {
    const frames = w.match(/^(\d+)(?:-(\d+)(?:\/(\d+))?)?$/);
    if (w === 'all') plan.shots.forEach(byShot);
    else if (w === 'moments') plan.shots.filter((s) => s.moment).forEach(byShot);
    else if (frames) {
      const [a, b, step] = [Number(frames[1]), Number(frames[2] ?? frames[1]), Number(frames[3] ?? 1)];
      if (b >= plan.frames) throw new Error(`the last frame is ${plan.frames - 1}`);
      for (let f = a; f <= b; f += step) out.add(f);
    } else {
      const found = plan.shots.filter((s) => s.id === w || s.scene === w || s.moment === w);
      if (!found.length)
        throw new Error(
          `"${w}" is no shot, scene, moment, "moments", "all" or frame. Scenes: ${[...new Set(plan.shots.map((s) => s.scene))].join(' ')}; moments: ${plan.moments.map((m) => m.id).join(' ') || 'none'}`,
        );
      found.forEach(byShot);
    }
  }
  return [...out].sort((a, b) => a - b);
}

// ---------------------------------------------------------------- the presenter's pictures

export {hostsOf} from './host.mjs';

// ---------------------------------------------------------------- one bundle, one browser

const walk = (dir) =>
  readdirSync(dir, {withFileTypes: true}).flatMap((e) =>
    e.name.startsWith('.') || ['render', 'fixtures', 'plates'].includes(e.name)
      ? []
      : e.isDirectory()
        ? walk(join(dir, e.name))
        : /\.(tsx?|json)$/.test(e.name)
          ? [join(dir, e.name)]
          : [],
  );
const typesIn = (dir) =>
  readdirSync(join(KIT, dir))
    .filter((f) => f.endsWith('.tsx'))
    .map((f) => f.slice(0, -4))
    .sort();
/** The shots with the second machine of a crossing (wide film), which is a shot of its own. */
const withOther = (shots) => shots.flatMap((s) => (s.cross?.other ? [s, s.cross.other] : [s]));
/** A file as it counts for some shots. In shots/index.ts and screens/index.ts a line that ends in "// +name" counts only where `name` is used: a new type voids no film that does not have it. */
export const ownLines = (f, files) => {
  const kind = f.match(/[\\/](shots|screens)[\\/]index\.ts$/)?.[1];
  if (!kind) return readFileSync(f);
  return readFileSync(f, 'utf8')
    .split('\n')
    .filter((l) => {
      const m = l.match(/\/\/ \+([\w-]+)$/);
      return !m || files[kind].has(m[1]);
    })
    .join('\n');
};
/** Lines of video/Measure.tsx that end in "// +check" only measure, they draw nothing: `print` (the name of a piece) leaves them out, `whole` (the browser program, the results of check) has them. */
const drawn = (f, files) =>
  /video[\\/]Measure\.tsx$/.test(f)
    ? readFileSync(f, 'utf8')
        .split('\n')
        .filter((l) => !l.endsWith('// +check'))
        .join('\n')
    : ownLines(f, files);
/** The shot types with the act "share" (shots/sharing.tsx, SHARED). */
const SHARES = new Set(['clip', 'picture', 'post', 'art']);
/** The shot types and screens some shots need (or all there are), and a fingerprint of the code that draws them. */
export function codeOf(few, all = false) {
  const shots = withOther(few);
  const need = all
    ? {shots: new Set(typesIn('shots')), screens: new Set(typesIn('screens'))}
    : {
        // its small word and its share arrow are drawn by files of their own
        shots: new Set(
          shots.flatMap((s) => [
            s.use,
            ...(s.extra?.word && s.use !== 'art' ? ['small'] : []),
            ...(SHARES.has(s.use) && s.acts?.some((a) => a.act === 'share') ? ['sharing'] : []),
          ]),
        ),
        screens: new Set(shots.flatMap((s) => Object.values(s.screens).map((x) => x.app))),
      };
  // a type may lean on another's file (it imports it): follow the imports inside the two folders
  const files = {shots: new Set(), screens: new Set()};
  const add = (kind, name) => {
    const file = join(KIT, kind, `${name}.tsx`);
    if (!existsSync(file) || files[kind].has(name)) return;
    files[kind].add(name);
    for (const m of readFileSync(file, 'utf8').matchAll(/from '(\.\.?\/(?:(shots|screens)\/)?)([\w-]+)'/g))
      if (m[2] || m[1] === './') add(m[2] ?? kind, m[3]);
  };
  for (const kind of ['shots', 'screens']) for (const name of need[kind]) add(kind, name);
  const marked = new Set(
    ['shots', 'screens'].flatMap((kind) =>
      [...readFileSync(join(KIT, kind, 'index.ts'), 'utf8').matchAll(/\/\/ \+([\w-]+)$/gm)].map((m) => m[1]),
    ),
  );
  const [h, every] = [createHash('sha256'), createHash('sha256')];
  for (const f of walk(KIT).sort()) {
    const m = f.match(REGISTRY);
    if (m && !files[m[1]].has(m[2])) continue;
    if (marked.has(f.match(/examples[\\/]([\w-]+)\.json$/)?.[1])) continue; // nothing is drawn from an example (the older ones count, as they always have)
    if (/core[\\/](plan|schema|words|captions|checks|big|node|day|split)\.ts$/.test(f)) continue; // they run before, not in the browser
    h.update(relative(KIT, f)).update(drawn(f, files));
    every.update(relative(KIT, f)).update(ownLines(f, files));
  }
  return {files, print: h.digest('hex').slice(0, 16), whole: every.digest('hex').slice(0, 16)};
}
// ---------------------------------------------------------------- what is in a file

/** <work>/contents.json: path -> [size, date, date of its entry in the folder, sha of its bytes]. A file is only read again when its size or a date is another one. */
const CONTENTS = join(WORK, 'contents.json');
let contents = null;
const learnt = {};
const readContents = () => {
  try {
    return json(CONTENTS);
  } catch {
    return {};
  }
};
/** A fingerprint of what is in a file, not of its date: the same bytes, written again or copied, give the same. */
export const contentOf = (file) => {
  contents ??= readContents();
  const {size, mtimeMs, ctimeMs} = statSync(file);
  const old = contents[file];
  if (old && old[0] === size && old[1] === mtimeMs && old[2] === ctimeMs) return old[3];
  const sha = createHash('sha256').update(readFileSync(file)).digest('hex').slice(0, 16);
  contents[file] = learnt[file] = [size, mtimeMs, ctimeMs, sha];
  return sha;
};
/** What this program has read is kept for the next one (others may have written meanwhile). Files that are gone go. */
export const keepContents = () => {
  if (!Object.keys(learnt).length) return;
  try {
    const all = {...readContents(), ...learnt};
    writeSafely(
      CONTENTS,
      JSON.stringify(
        Object.keys(all).length > 60000 ? Object.fromEntries(Object.entries(all).filter(([f]) => existsSync(f))) : all,
      ),
    );
  } catch {
    /* a full disk: it is only a memory */
  }
};

/** The photographs of a shot: its own, the one beside it (shot type pair), the one that lies soft behind a page (a "reel" film), what a piece of our effects draws over its edge. */
const platesOf = (s) =>
  withOther([s]).flatMap((x) => [
    x.plate,
    ...(x.extra?.other ? [x.extra.other] : []),
    ...(x.extra?.under ? [x.extra.under] : []),
    ...(x.extra?.front ? [x.extra.front] : []),
    ...(x.extra?.behind ? [x.extra.behind] : []),
  ]);
/** The pictures of the rooms a phone may stand in (wide film). */
const roomFiles = (e) =>
  e.wide
    ? [
        ...new Set([
          ...roomsWide,
          ...Object.values(e.wide).filter((v) => typeof v === 'string' && /\.(webp|png|jpe?g)$/.test(v)),
        ]),
      ]
    : [];
/** The files of a real video, photograph or page (real/import.py): its entry names every one, so that a rented computer (news/cloud/farm) gets them like a photograph's. */
const realFiles = (e) =>
  e.real ? [...new Set(JSON.stringify(e.real).match(/real\/[^"]+\.webp/g))].filter((f) => f !== e.photo) : [];
/** A fingerprint of the photographs some shots use: their entries and what is in their files (`dated`: by size and date of the files, the older and quicker way; render.mjs takes pieces over from it). */
const stat = (f) => {
  const {size, mtimeMs} = statSync(join(PUBLIC, f));
  return `${f} ${size} ${Math.round(mtimeMs)}`;
};
const bytes = (f) => `${f} ${contentOf(join(PUBLIC, f))}`;
/** Draws a stand-in for every photograph of these names that nobody has put into public/ yet (render/stand-ins.mjs). */
export const drawMissing = (names) =>
  standIns(names, photos, {folder: PUBLIC, python: PYTHON, script: join(KIT, 'render/stand_ins.py')});
/** Every file some photographs are drawn from, under public/. */
export const filesOf = (shots) => {
  drawMissing(shots.flatMap(platesOf));
  return [...new Set(shots.flatMap(platesOf))].sort().map((name) => {
    const e = photos.plates[name];
    return [
      e,
      [
        e.photo,
        e.fg,
        ...Object.values(e.pieces).map((x) => x.file),
        ...Object.values(e.screens).flatMap((x) => [x.shade?.file, x.glare?.file]),
        ...roomFiles(e),
        ...realFiles(e),
        ...(e.map ? [...e.map.base, ...e.map.sheets.map((x) => x.file)] : []),
      ].filter(Boolean),
    ];
  });
};
export const photosOf = (shots, dated = false) => {
  const of = dated ? stat : bytes;
  // when a piece was made (`made` counts the dates of its sources) says nothing about what is in it
  const entry = (e) => JSON.stringify(e, dated ? undefined : (k, v) => (k === 'made' ? undefined : v));
  return filesOf(shots)
    .map(
      ([e, files]) =>
        entry(e) +
        files
          .map((f) => of(f) + (photos.tall[f] ? of(photos.tall[f].file) + JSON.stringify(photos.tall[f]) : ''))
          .join(),
    )
    .join();
};
/** Old bundles go, unless a running command uses them (it left its pid there). */
const loose = (keep) => {
  const sites = readdirSync(WORK)
    .filter((d) => /^site-\w+$/.test(d))
    .map((d) => join(WORK, d))
    .sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs);
  for (const d of sites.slice(keep)) {
    const used = readdirSync(d).some((f) => /^pid-\d+$/.test(f) && running(f.slice(4)));
    if (!used && Date.now() - statSync(d).mtimeMs > 300e3) rmSync(d, {recursive: true, force: true});
  }
};
/** At most two builds at the same time on this machine: each takes about 1 GB. Null when somebody else has built the same program meanwhile. */
const buildTurn = async (site) => {
  for (;;) {
    if (existsSync(join(site, 'index.html'))) return null;
    for (const n of [1, 2]) {
      const f = join(WORK, `build-turn-${n}`);
      try {
        writeFileSync(f, String(process.pid), {flag: 'wx'});
        return f;
      } catch (e) {
        if (e.code !== 'EEXIST') throw e;
        const pid = existsSync(f) ? readFileSync(f, 'utf8') : '';
        if (pid && !running(pid)) rmSync(f, {force: true}); // that program is gone
      }
    }
    await new Promise((r) => setTimeout(r, 400));
  }
};
/** The browser program of some code, built when nobody has built it yet: its folder. */
async function siteOf({files, whole}) {
  const site = join(WORK, `site-${whole}`);
  const turn = existsSync(join(site, 'index.html')) ? null : await buildTurn(site);
  if (!turn) return site;
  const tmp = mkdtempSync(join(WORK, 'bundling-'));
  try {
    const {code, stderr} = await new Promise((done) => {
      const p = spawn(
        process.execPath,
        [
          join(KIT, 'render/bundle.mjs'),
          JSON.stringify({
            out: join(tmp, 'site'),
            public: PUBLIC,
            files: {shots: [...files.shots], screens: [...files.screens]},
          }),
        ],
        {stdio: ['ignore', 'ignore', 'pipe']},
      );
      let stderr = '';
      p.stderr.on('data', (d) => (stderr = (stderr + d).slice(-6000)));
      p.on('close', (code, signal) => done({code: code ?? signal, stderr}));
    });
    if (code !== 0) throw new Error(`the program could not be built (${code}): ${stderr}`);
    for (const f of readdirSync(join(tmp, 'site')))
      if (f.endsWith('.map') && f !== 'bundle.js.map') rmSync(join(tmp, 'site', f));
    if (!existsSync(join(site, 'index.html'))) {
      rmSync(site, {recursive: true, force: true}); // a folder that has lost its program (only pid marks left) would never be filled again
      renameSync(join(tmp, 'site'), site);
    }
  } finally {
    rmSync(tmp, {recursive: true, force: true});
    rmSync(turn, {force: true});
  }
  loose(4);
  return site;
}
/** One program with every shot type and screen serves all films and all previews, so the same code is built once and not once for every choice of shots.
 *  When it cannot be built, because a colleague's file is open and broken, these shots get a program of their own. */
export async function open(plan, shots, props) {
  const site = await siteOf(codeOf(shots, true)).catch(() => siteOf(codeOf(shots)));
  writeFileSync(join(site, `pid-${process.pid}`), '');
  utimesSync(site, new Date(), new Date());
  drawMissing(plan.shots.flatMap(platesOf));
  const {hostsOf, roomsOf} = await import('./host.mjs');
  (await import('./soft.mjs')).softFiles(shots);
  // only the photographs of this film travel to the browser
  const used = new Set(plan.shots.flatMap(platesOf));
  const plates = Object.fromEntries(Object.entries(photos.plates).filter(([k]) => used.has(k)));
  // the presenter's pictures of these shots only: a check (host: false) needs none, a still of one moment does not wait until all moments have their light
  const hosts = props.host === false ? {} : hostsOf(plan, {only: new Set(shots.map((s) => s.moment))}).hosts;
  const inputProps = {
    plan,
    photos: {plates, tall: photos.tall},
    channel: channelOf(plan.lang),
    hosts,
    rooms: roomsOf(plan),
    captions: true,
    host: true,
    check: false,
    zones: false,
    ...props,
  };
  const browserExecutable = await browserPath();
  const browser = await openBrowser('chrome', {browserExecutable, logLevel: 'error'});
  try {
    const composition = await selectComposition({
      serveUrl: site,
      id: 'Film',
      inputProps,
      puppeteerInstance: browser,
      browserExecutable,
      logLevel: 'error',
    });
    const common = {
      composition,
      serveUrl: site,
      inputProps,
      puppeteerInstance: browser,
      browserExecutable,
      timeoutInMilliseconds: 180000,
      logLevel: 'error',
    };
    return {common, close: () => browser.close({silent: true}).catch(() => {})};
  } catch (e) {
    await browser.close({silent: true}).catch(() => {});
    throw e;
  }
}

/** Options (--name value or --flag) apart from the plain words. */
export function args(argv, flags = []) {
  const opt = {};
  const words = [];
  for (let i = 0; i < argv.length; i++) {
    if (!argv[i].startsWith('--')) words.push(argv[i]);
    else if (flags.includes(argv[i].slice(2))) opt[argv[i].slice(2)] = true;
    else opt[argv[i].slice(2)] = argv[++i];
  }
  return {opt, words};
}
export const pad = (f, frames = 0) => String(f).padStart(frames > 9999 ? 5 : 4, '0');

// ---------------------------------------------------------------- one render at a time on this machine

const lock = config.lock ? resolve(dirname(CONFIG), config.lock) : join(WORK, 'render.lock');
const mine = `kit pid ${process.pid}`;
let held = false;
export const takeLock = async () => {
  for (let said = ''; ; ) {
    try {
      writeFileSync(lock, `${mine} ${new Date().toISOString().slice(11, 16)}\n`, {flag: 'wx'});
      held = true;
      return;
    } catch (e) {
      if (e.code !== 'EEXIST') throw e;
      const who = existsSync(lock) ? readFileSync(lock, 'utf8').trim() : '';
      const pid = Number(who.match(/^kit pid (\d+)/)?.[1]);
      if (pid && !running(pid)) {
        rmSync(lock, {force: true}); // that program is gone
        continue;
      }
      if (who !== said) console.log(`waiting for the render lock: ${(said = who)}`);
      await new Promise((r) => setTimeout(r, 5000));
    }
  }
};
export const freeLock = () => {
  if (held && existsSync(lock) && readFileSync(lock, 'utf8').startsWith(`${mine} `)) rmSync(lock);
  held = false;
};
// stills and checks: two at a time on this machine, each for a few frames, so that several people do not slow each other down
let turn = null;
export const takeTurn = async () => {
  for (let k = 0; ; k++) {
    for (const n of [1, 2]) {
      const f = join(WORK, `look-turn-${n}`);
      try {
        writeFileSync(f, String(process.pid), {flag: 'wx'});
        return void (turn = f);
      } catch (e) {
        if (e.code !== 'EEXIST') throw e;
        let pid = '';
        try {
          pid = readFileSync(f, 'utf8');
        } catch {
          /* just given back */
        }
        if (pid && !running(pid)) rmSync(f, {force: true}); // that program is gone
      }
    }
    if (k === 20) console.log('waiting: two others are drawing stills or checking');
    await new Promise((r) => setTimeout(r, 300 + 40 * (process.pid % 10)));
  }
};
export const giveTurn = () => {
  if (turn) rmSync(turn, {force: true});
  turn = null;
};
/** Runs `draw` for every item, giving others their turn after each dozen. */
export const inTurns = async (items, draw) => {
  try {
    for (const [i, x] of items.entries()) {
      if (i % 12 === 0) {
        giveTurn();
        await new Promise((r) => setTimeout(r, i ? 350 : 0));
        await takeTurn();
      }
      await draw(x);
    }
  } finally {
    giveTurn();
  }
};
for (const s of ['SIGINT', 'SIGTERM'])
  process.once(s, () => {
    freeLock();
    process.exit(130);
  });
process.once('exit', () => {
  freeLock();
  giveTurn();
  keepContents();
});
export {basename};
