// The presenter's pictures of a film: <data>/<film>/<lang>/host/M1/f-0000.webp ... and host/host.json {"M1": {"frames", "version", "canvas": [w, h], "clip": raw frame of the first picture}}.
// A moment whose pictures are complete gets its soft shadow once a version (shadows.py); the others are drawn as a grey figure.
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {
  copyFileSync,
  existsSync,
  linkSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  readlinkSync,
  realpathSync,
  renameSync,
  rmSync,
  statSync,
  symlinkSync,
} from 'node:fs';
import {basename, dirname, join, resolve} from 'node:path';
import {
  contentOf,
  DATA,
  diskFull,
  drawMissing,
  json,
  KIT,
  langDir,
  photos,
  PUBLIC,
  PYTHON,
  writeJson,
  writeSafely,
} from './lib.mjs';
import {lineDir} from './voice.mjs';

/** At most this many frames may hold the first or the last picture. */
const HOLD = 5;
const link = (from, to) => {
  if (
    existsSync(to) ||
    (() => {
      try {
        return lstatSync(to).isSymbolicLink();
      } catch {
        return false;
      }
    })()
  ) {
    if (lstatSync(to).isSymbolicLink()) {
      if (readlinkSync(to) === from) return;
    } else rmSync(to, {recursive: true});
  }
  // two programs may do this at the same time: made beside it, then put in its place at once
  const part = `${to}.${process.pid}`;
  symlinkSync(from, part);
  renameSync(part, to);
};
/** public/film belongs to one data folder. A copy of the workshop that shares it would turn the links of a running render to its own pictures. */
const own = () => {
  mkdirSync(join(PUBLIC, 'film'), {recursive: true});
  const [film, data] = [realpathSync(join(PUBLIC, 'film')), realpathSync(DATA)];
  if (!film.startsWith(`${data}/`))
    throw new Error(
      `the pictures of the presenter are linked in ${film}, which belongs to another data folder than ${data}. Give this copy its own public folder (mkdir public public/film; link everything else of public into it)`,
    );
};
/** A moment's pictures as the browser finds them now. */
export const seenThere = (h, id) =>
  ['host', 'shadow'].every((d) =>
    existsSync(join(PUBLIC, h.dir, d, h.id ?? id, `${d === 'host' ? 'f' : 's'}-0000.webp`)),
  );
/** The raw voice's frame of a film's frame: finished sentences laid in before it moved it. */
const rawOf = (plan, f) => (plan.moved ?? []).reduce((at, x) => (f >= x.at + (f - at) + x.by ? at - x.by : at), f);
/** A moment that is a finished sentence has its pictures in the sentence's own folder; its first picture belongs to the sentence's first sample. */
function lineOf(plan, m) {
  const at = plan.lines?.find((l) => l.moment === m.id);
  const folder = at && lineDir(at.name); // no "lines" in the settings: there are no finished sentences
  const cut = folder && join(folder, 'cut');
  if (!cut || !existsSync(cut)) return null;
  const line = json(join(folder, 'line.json'));
  return {cut, at: at.at, entry: {frames: line.frames, version: `${at.name} ${line.made ?? ''}`, canvas: line.canvas}};
}
const python = (file, ...list) => {
  const r = spawnSync('nice', ['-n', '10', PYTHON, join(KIT, 'render', file), ...list], {encoding: 'utf8'});
  if (r.stdout) process.stdout.write(r.stdout);
  if (r.status !== 0)
    throw new Error(
      diskFull(r.stderr) ??
        `${file}: ${r.signal ? `it was stopped (${r.signal}); the same command goes on where it was` : r.stderr.slice(-800)}`,
    );
};
/** The pictures of one moment (render/pictures.py): whole when it comes back; two at a time do not disturb each other, a run that was cut off goes on. `was`: the mark by the dates of their files: taken over once. */
const pictures = (kind, from, to, frames, mark, was, set) => {
  const file = join(to, 'version.json');
  const now = existsSync(file) ? readFileSync(file, 'utf8') : null;
  if (now === mark) return;
  if (now !== null && now === was) return writeSafely(file, mark);
  mkdirSync(dirname(to), {recursive: true});
  // it takes up to a minute for a long moment, and nothing else is said meanwhile
  if (kind !== 'slim')
    console.log(
      `preparing the presenter, ${basename(to)}: ${kind === 'fit' ? 'the light of the room' : 'the shadow'} for ${frames} pictures (once)`,
    );
  python('pictures.py', kind, from, to, String(frames), mark, JSON.stringify(set));
};
const hash = (...things) => createHash('sha256').update(JSON.stringify(things)).digest('hex').slice(0, 10);
const codeIn = (file) => readFileSync(join(KIT, 'render', file), 'utf8');
/** A photograph's entry `behind` (what is seen of it behind the presenter, and how), or its middle when it has none. */
const FILE = {split: [1188, 1056], alone: [1188, 2112]};
function behindOf(name, style) {
  const p = photos.plates[name];
  const {split, alone, lamp = 'left', ...all} = p.behind ?? {};
  const size = FILE[style];
  const [w, h] = [p.size[0], (p.size[0] * size[1]) / size[0]];
  const s = Math.min(1, p.size[1] / h);
  const middle = [(p.size[0] - w * s) / 2, (p.size[1] - h * s) / 2, w * s, h * s];
  return {
    photo: p.photo,
    lamp,
    set: {
      size,
      box: middle,
      light: 0.6,
      blur: style === 'split' ? 15 : 27,
      ...all,
      ...(style === 'split' ? split : alone),
    },
  };
}
/** The room of every moment that has a layout of its own, made once: public/behind/<photograph>-<style>-<what it is made from>.webp */
export function roomsOf(plan) {
  const rooms = {};
  for (const m of plan.moments) {
    if (!m.style) continue;
    drawMissing([m.room]);
    const {photo, lamp, set} = behindOf(m.room, m.style);
    const file = `behind/${m.room}-${m.style}-${hash(set, statSync(join(PUBLIC, photo)).size, codeIn('behind.py'))}.webp`;
    if (!existsSync(join(PUBLIC, file))) {
      mkdirSync(join(PUBLIC, 'behind'), {recursive: true});
      const part = join(PUBLIC, `behind/.${process.pid}.webp`);
      python('behind.py', join(PUBLIC, photo), part, JSON.stringify(set));
      renameSync(part, join(PUBLIC, file));
    }
    rooms[m.id] = {file, lamp};
  }
  return rooms;
}
/** Their pictures with the light of that room: <film>/<lang>/hostfit/<moment>. */
function fitted(dir, at, m, from, h, canvas, version, dated) {
  const {lamp} = behindOf(m.room, m.style);
  const set = {
    wide: m.style === 'split' ? Math.round(canvas[0] * 0.92) : Math.round(canvas[0] * 1.17 * (m.near ?? 1)),
    lamp,
    warm: 1,
    sharp: 0.35,
  };
  const out = join(dir, 'hostfit', m.id);
  const [now, was] = [version, dated].map((v) => hash(v, set, codeIn('fit.py')));
  pictures('fit', from, out, h.frames, now, was, set);
  link(join(dir, 'hostfit'), join(PUBLIC, at, 'fit'));
  return {fit: true, light: now, head: json(join(out, 'head.json')), was};
}
/** A "split" film (a "reel" one too) has thousands of pictures of the presenter: what the lower half shows of them (their canvas is 1290 high; below lies nothing that is seen), and the smallest quality at which nothing is lost in 4K. */
const SLIM = {high: 1060, quality: 90};
/** Height of a picture for each px of its width, out of its first bytes; null when they say nothing. */
const shapeOf = (file) => {
  const b = readFileSync(file).subarray(0, 30);
  return b.toString('latin1', 12, 16) === 'VP8X' ? (b.readUIntLE(27, 3) + 1) / (b.readUIntLE(24, 3) + 1) : null;
};
/** Are these pictures as high as host.json says? */
const fits = (file, [w, h]) => {
  const s = shapeOf(file);
  return s === null || Math.abs((s * w) / h - 1) < 0.01;
};
/** host --slim: the pictures of a "split" or "reel" film as small as they may be, equal ones stored once. A finished sentence lies in the library and stays as it is. */
function slim(plan, dir) {
  if (!plan.form)
    throw new Error('--slim is for a film with "form": "split" or "reel": other layouts show more of the pictures');
  const list = existsSync(join(dir, 'host.json')) ? json(join(dir, 'host.json')) : {};
  const size = (d) =>
    [
      ...new Map(
        readdirSync(d)
          .filter((f) => f.endsWith('.webp'))
          .map((f) => {
            const s = statSync(join(d, f));
            return [s.ino, s.size];
          }),
      ).values(),
    ].reduce((a, b) => a + b, 0) / 1e6;
  for (const m of plan.moments) {
    const h = list[m.id];
    const [from, part] = [join(dir, m.id), join(dir, `.slim-${m.id}`)];
    if (!h || lineOf(plan, m) || !existsSync(from) || lstatSync(from).isSymbolicLink()) continue;
    const [w, high] = h.canvas ?? [1080, 1220];
    const files = readdirSync(from)
      .filter((f) => /^f-\d{4}\.webp$/.test(f))
      .sort();
    // a stop between the pictures and the list, or new pictures under an old entry: the pictures themselves say how high they are
    const whole = h.full ?? high;
    const done = (at) => {
      list[m.id] = {...h, canvas: [w, at], ...(at < whole ? {full: whole} : {})};
      writeJson(join(dir, 'host.json'), list);
    };
    if (files.length && fits(join(from, files[0]), [w, SLIM.high])) {
      if (high !== SLIM.high) done(SLIM.high);
      continue;
    }
    if (files.length < h.frames) {
      console.log(`${m.id}: ${files.length} of ${h.frames} pictures are here, left as it is`);
      continue;
    }
    const before = size(from);
    pictures(
      'slim',
      from,
      part,
      h.frames,
      hash(
        SLIM,
        h.version,
        h.made ?? '',
        files.map((f) => contentOf(join(from, f))),
      ),
      null,
      {rows: SLIM.high / whole, quality: SLIM.quality},
    );
    rmSync(join(part, 'version.json'));
    const old = join(dir, `.old-${m.id}`);
    rmSync(old, {recursive: true, force: true});
    renameSync(from, old);
    renameSync(part, from);
    done(SLIM.high);
    rmSync(old, {recursive: true, force: true});
    console.log(`${m.id}: ${h.frames} pictures, ${before.toFixed(1)} MB before, ${size(from).toFixed(1)} MB now`);
  }
}
/** The full video has no pictures of its own: every moment is one of a Short's (`source` of its shots: [film, frame there]). */
function borrowed(plan) {
  const [films, hosts, missing, dated] = [{}, {}, [], {}];
  for (const m of plan.moments) {
    const shots = plan.shots.filter((s) => s.moment === m.id && s.source);
    if (!shots.length) {
      missing.push(`${m.id} (none of its shots says from which Short it is)`);
      continue;
    }
    const [film, at] = shots[0].source;
    films[film] ??= (() => {
      const own = json(join(langDir(film, plan.lang), 'plan.json'));
      return {own, ...hostsOf(own)};
    })();
    const {own, hosts: theirs, missing: none, dated: before} = films[film];
    const was = own.moments.find((x) => at >= x.from && at < x.to);
    const h = was && theirs[was.id];
    // their lips follow the voice: a moment is one unbroken stretch of the Short
    if (shots.some((s) => s.source[0] !== film || s.source[1] - at !== s.from - shots[0].from))
      missing.push(`${m.id} (a piece in its middle is left out: the lips would not fit)`);
    if (!h) {
      missing.push(
        `${m.id} (${film}: ${none.find((x) => was && x.startsWith(`${was.id} `)) ?? `no moment at its frame ${at}`})`,
      );
      continue;
    }
    const here = {id: was.id, offset: h.offset + at - was.from - (shots[0].from - m.from)};
    hosts[m.id] = {...h, ...here};
    dated[m.id] = {...before[was.id], ...here};
  }
  return {hosts, missing, dated};
}
/**
 * Pictures as they are read: a list of moments and how many the film needs of each. `only`: these moments (a Set of ids);
 * `look`: nothing is made or linked, only what is there ({offset, short, there} of each moment). `dated`: the same entries as
 * they are by the dates of the files (render.mjs takes pieces over from them).
 */
export function hostsOf(plan, {only = null, look = false} = {}) {
  if (plan.format === 'wide') return borrowed(plan);
  if (plan.moments.length && !look) own();
  const dir = langDir(plan.film, plan.lang);
  const list = existsSync(join(dir, 'host/host.json')) ? json(join(dir, 'host/host.json')) : {};
  const at = `film/${plan.film}-${plan.lang}`;
  const hosts = {};
  const missing = [];
  const [dated, seen] = [{}, {}];
  for (const m of plan.moments) {
    if (only && !only.has(m.id)) continue;
    const line = lineOf(plan, m);
    const h = line?.entry ?? list[m.id];
    const from = look && line ? line.cut : join(dir, 'host', m.id);
    if (line && !look) {
      mkdirSync(join(dir, 'host'), {recursive: true});
      link(line.cut, from);
    }
    const files = existsSync(from)
      ? readdirSync(from)
          .filter((f) => /^f-\d{4}\.webp$/.test(f))
          .sort()
      : [];
    const there = files.length;
    // `clip`: the raw voice's frame of the first picture; without it the pictures begin with the moment
    const clip = !line && h?.clip !== undefined;
    const offset = line ? m.from - line.at : clip ? rawOf(plan, m.from) - h.clip : 0;
    const short = h ? Math.max(0, -offset, offset + m.frames - Math.min(there, h.frames)) : 0;
    seen[m.id] = {offset, short, there, frames: h?.frames ?? 0, line: Boolean(line)};
    if (!h || short > (clip || line ? HOLD : 0)) {
      missing.push(
        `${m.id} (needs ${m.frames} pictures${clip ? ` from raw frame ${rawOf(plan, m.from)}` : ''}, there are ${there}${h ? `, ${short} too few` : ''})`,
      );
      continue;
    }
    if (look) continue;
    if (plan.form && !fits(join(from, files[0]), h.canvas ?? [1080, 1220]))
      throw new Error(
        `the presenter's pictures of ${m.id} are not as high as host.json says; kit.mjs host ${plan.film} ${plan.lang}${plan.form ? ' --slim' : ''} puts it right, or cut them again`,
      );
    mkdirSync(join(PUBLIC, at), {recursive: true});
    mkdirSync(join(dir, 'hostshadow'), {recursive: true});
    link(join(dir, 'host'), join(PUBLIC, at, 'host'));
    link(join(dir, 'hostshadow'), join(PUBLIC, at, 'shadow'));
    const canvas = h.canvas ?? [1080, 1220];
    // what is in the pictures, not their number or their dates: the same pictures delivered again are the same film
    const short12 = (v) => createHash('sha256').update(JSON.stringify(v)).digest('hex').slice(0, 12);
    const version = short12([h.frames, canvas, files.map((f) => [f, contentOf(join(from, f))])]);
    const before = short12([
      h.version,
      h.made ?? '',
      h.frames,
      canvas,
      files.map((f) => {
        const s = statSync(join(from, f));
        return [f, s.size, Math.round(s.mtimeMs)];
      }),
    ]);
    const live = Boolean(plan.form); // the light is made while the film is drawn (video/Lit.tsx): no second file for every picture
    const [mark, was] = [version, before].map((v) => JSON.stringify([v, h.frames, canvas, ...(live ? ['head'] : [])]));
    pictures('shadow', from, join(dir, 'hostshadow', m.id), h.frames, mark, was, {
      canvas,
      ...(live ? {head: true} : {}),
    });
    const entry = (v, light) => ({dir: at, version: v, canvas, offset, frames: h.frames, ...light});
    if (!m.style) {
      hosts[m.id] = entry(version);
      dated[m.id] = entry(before);
      continue;
    }
    if (live) {
      hosts[m.id] = entry(version, {
        live: canvas[1] / (h.full ?? canvas[1]),
        head: json(join(dir, 'hostshadow', m.id, 'head.json')),
      });
      dated[m.id] = hosts[m.id];
      continue;
    }
    const {was: old, ...light} = fitted(dir, at, m, from, h, canvas, version, before);
    hosts[m.id] = entry(version, light);
    dated[m.id] = entry(before, {...light, light: old});
  }
  return {hosts, missing, dated, seen};
}

/** moments.json for the presenter: a finished sentence with its own frames, every other moment with the film's. */
export const momentsFor = (plan) => ({
  fps: plan.fps,
  moments: plan.moments.map((m) => {
    const at = plan.lines?.find((l) => l.moment === m.id);
    const {line, ...rest} = m; // a sentence that is not laid in yet is a moment like any other
    return at
      ? {...rest, line: at.name, from: at.at, to: at.at + at.frames, frames: at.frames, seconds: at.frames / 30}
      : rest;
  }),
});

/**
 * kit.mjs host <film> <lang>: what is needed, what is there. --from <folder>: takes over cut pictures (<prefix>M1/f-0000.webp
 * ..., host.json) that were made from the raw voice; --clips <file.json> says where each begins: {"<prefix>": {"M1": {"clip_from": 0}}}.
 */
export function host(plan, opt) {
  const dir = join(langDir(plan.film, plan.lang), 'host');
  if (opt.slim && !opt.from) slim(plan, dir);
  if (opt.from) {
    const from = resolve(opt.from);
    const theirs = json(join(from, 'host.json'));
    const prefix = opt.prefix ?? '';
    const clips = opt.clips ? json(resolve(opt.clips)) : null;
    const mine = existsSync(join(dir, 'host.json')) ? json(join(dir, 'host.json')) : {};
    for (const [key, entry] of Object.entries(theirs)) {
      if (!key.startsWith(prefix)) continue;
      const id = key.slice(prefix.length);
      const clip = (clips?.[prefix] ?? clips)?.[id]?.clip_from ?? entry.clip;
      const to = join(dir, id);
      // whole beside its place, then put there: a full disk or a stop leaves the old pictures as they were
      const part = `${to}.${process.pid}`;
      try {
        mkdirSync(part, {recursive: true});
        const same = new Map(); // equal pictures are stored once
        for (const f of readdirSync(join(from, key))
          .filter((x) => /^f-\d{4}\.webp$/.test(x))
          .sort()) {
          const [bytes, there] = [contentOf(join(from, key, f)), join(part, f)];
          if (same.has(bytes)) linkSync(same.get(bytes), there);
          else {
            copyFileSync(join(from, key, f), there);
            same.set(bytes, there);
          }
        }
        rmSync(to, {recursive: true, force: true});
        renameSync(part, to);
      } finally {
        rmSync(part, {recursive: true, force: true});
      }
      mine[id] = {...entry, ...(clip !== undefined ? {clip} : {}), version: `${prefix}${entry.version}`};
      console.log(`${id}: ${entry.frames} pictures${clip !== undefined ? ` from raw frame ${clip}` : ''}`);
    }
    writeJson(join(dir, 'host.json'), mine);
    if (opt.slim) slim(plan, dir);
  }
  const {hosts, missing} = hostsOf(plan);
  for (const m of plan.moments) {
    const h = hosts[m.id];
    const hold = h ? [Math.max(0, -h.offset), Math.max(0, h.offset + m.frames - h.frames)] : [];
    console.log(
      `${m.id.padEnd(4)} f${m.from}-${m.to} (${m.frames})  ${h ? `there${h.offset ? `, first picture ${Math.max(0, h.offset)}` : ''}${hold.some(Boolean) ? `, holds the first ${hold[0]} and the last ${hold[1]} frames` : ''}` : 'MISSING'}  "${m.says}"`,
    );
  }
  for (const m of missing) console.log(`missing: ${m}`);
  console.log(`for the presenter: ${join(langDir(plan.film, plan.lang), 'moments.json')} and voice.wav beside it`);
  return missing.length;
}
