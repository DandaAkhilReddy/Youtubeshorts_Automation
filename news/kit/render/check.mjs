// kit.mjs check <film> <en|te> [what...]   the plan's own problems and sameness at once, then measured in the browser:
//   the thing the words are about (keep) inside its place: the subject area, or above the head in the presenter's moments;
//   nothing of it under the caption; a photograph fills the whole screen; no text runs off its screen or its paper; tags and
//   labels inside the picture, off the caption, the name and the presenter's face; the caption in its band.
//   The full video (1920 x 1080) is measured against its own stage: wideFaults and wideSameness below.
//   A shot that is drawn from the same things as last time keeps its result (<work>/checked); --again measures everything
//   --only <shots, moments, frames>: these alone; --since <old plan.json>: the shots that are another picture than in that plan
//   Faults that need no picture (big line, short words, the other channel, the first picture): faults.mjs
import {renderStill} from '@remotion/renderer';
import {createHash} from 'node:crypto';
import {existsSync, readdirSync, readFileSync, realpathSync, rmSync, statSync} from 'node:fs';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {bigFaults, firstPicture, otherChannel, shortWords} from './faults.mjs';
import {hostsOf} from './host.mjs';
import {
  channelOf,
  codeOf,
  config,
  core,
  filesOf,
  framesOf,
  inTurns,
  json,
  KIT,
  langDir,
  open,
  photos,
  photosOf,
  PUBLIC,
  shotAt,
  WORK,
  writeJson,
} from './lib.mjs';
import {drawnFrom} from './print.mjs';

const RULES = readFileSync(fileURLToPath(import.meta.url)); // other rules, other results
const SLACK = 22; // the handheld sway and the last of a slow dolly
/** On a real picture the check measures what the last ring, marker ... is about: say so, not the whole picture's name. */
const POINTS = new Set(['ring', 'arrow', 'light', 'mark', 'name']);
const named = (x, id) => {
  const act = id === x.plate && x.acts.findLast((a) => POINTS.has(a.act) && a.at < 1e5)?.act;
  return act ? `what "${act}" shows on ${id}` : id;
};
const share = ([a0, b0, a1, b1], z) =>
  z
    ? (Math.max(0, Math.min(a1, z[2]) - Math.max(a0, z[0])) * Math.max(0, Math.min(b1, z[3]) - Math.max(b0, z[1]))) /
      Math.max(1, (a1 - a0) * (b1 - b0))
    : 0;
/** Sameness in a full video: a photograph fills 12 % of it at most (from 9 % on the plan notes it); one framing 4 times in a chapter; no cut to nearly the same picture. */
export function wideSameness(plan) {
  const [out, fills, crops] = [[], new Map(), new Map()];
  plan.shots.forEach((x, i) => {
    if (x.use === 'map') return; // every flight is another picture
    fills.set(x.plate, (fills.get(x.plate) ?? 0) + x.to - x.from);
    if (x.use === 'chapter') return;
    const live = Object.keys(x.screens).length > 0;
    const key = JSON.stringify([x.scene.split('.')[0], x.plate, x.crop]);
    if (!live && x.enter !== 'closer') crops.set(key, [...(crops.get(key) ?? []), x.id]);
    const prev = plan.shots[i - 1];
    const corner = ({s, focus, at}) => [at[0] - focus[0] * s, at[1] - focus[1] * s];
    const size = prev?.view && x.view && prev.plate === x.plate ? Math.abs(Math.log(x.view.s / prev.view.s)) : 9;
    // exactly the same place is no jump: only the screen goes on. A clearly closer or wider one is a cut
    const near =
      size < 0.14 && (size > 0.01 || Math.hypot(...corner(x.view).map((v, k) => v - corner(prev.view)[k])) > 12);
    if (near && x.enter !== 'closer' && !prev.cross && !x.cross)
      out.push(
        `${x.id}: the same photograph (${x.plate}) as ${prev.id} just before it, nearly as close: the picture jumps. In the day file's "fix": another plate or crop`,
      );
  });
  for (const [plate, n] of fills)
    if (n / plan.frames > 0.12)
      out.push(`the photograph ${plate} fills ${((100 * n) / plan.frames).toFixed(1)}% of the film, 12% at most`);
  for (const [key, ids] of crops)
    if (ids.length > 4)
      out.push(
        `${JSON.parse(key)[1]} is shown ${ids.length} times in one chapter with the same framing (${ids.join(', ')}), 4 at most`,
      );
  return out;
}
/** The merged plan as such: no gap or overlap, nothing too short, every caption inside the film and alone. */
export function wideOrder(plan) {
  const out = [];
  plan.shots.forEach((x, i) => {
    const at = plan.shots[i - 1]?.to ?? 0;
    if (x.from !== at) out.push(`${x.id} begins at f${x.from}, the shot before it ends at f${at}`);
    if (x.to - x.from < 16) out.push(`${x.id} lasts only ${x.to - x.from} frames, 16 at least`);
    if (x.cross && (x.moment || x.to - x.from > 90))
      out.push(`${x.id}: a crossing lasts 90 frames at most and never has the presenter in it`);
  });
  if (plan.shots.at(-1)?.to !== plan.frames)
    out.push(`the last shot ends at f${plan.shots.at(-1)?.to}, the film at f${plan.frames}`);
  plan.cards.forEach((c, i) => {
    if (c.to <= c.from || c.to > plan.frames || c.from < (plan.cards[i - 1]?.to ?? 0))
      out.push(`caption "${c.text}" (f${c.from}-${c.to}) lies over another one or outside the film`);
  });
  return out;
}
/**
 * One measured frame of a full video -> [text, key]. `z`: {stage: [W, H], caption, name, covers: what the presenter hides,
 * free: YouTube's two places in the last picture}.
 */
export function wideFaults(got, x, z) {
  const out = [];
  const [w, h] = z.stage;
  const cap = got.caption?.[1];
  const hidden = (b) => z.covers.reduce((n, c) => n + share(b, c), 0);
  const held = x.keep !== 'none' && !x.acts.some((a) => a.act === 'lean');
  if (!x.cross && !z.room && got.photo && x.use !== 'dive') {
    const gap = got.photo.open
      .map((v, i) => v > 1 && `${['left', 'top', 'right', 'bottom'][i]} ${v} px`)
      .filter(Boolean);
    if (gap.length) out.push([`the photograph ${got.photo.name} leaves the screen open: ${gap.join(', ')}`, 'open']);
  }
  for (const [text, b] of got.tags) {
    const why = [
      b[0] < 24 && 'the left edge',
      b[1] < 24 && 'the top edge',
      b[2] > w - 24 && 'the right edge',
      share(b, cap) > 0.02 && 'the caption',
      hidden(b) > 0.02 && 'the presenter',
    ].filter(Boolean);
    if (why.length)
      out.push([
        `the tag "${text}" at ${b} runs into ${why.join(' and ')}; another "side" or a smaller "far"`,
        `tag ${text}`,
      ]);
  }
  for (const [text, b] of held ? got.prints : []) {
    if (b[3] - b[1] < 26 || share(b, [0, 0, w, h]) < 0.4) continue; // too small to be read, or not in the picture
    // a label that is being printed is still half inside its printer: its lower lines are not there yet
    const feeds = x.use === 'printer';
    const why = [
      !feeds && share(b, [0, 0, w, h]) < 0.93 && 'the edge of the picture',
      !feeds && share(b, cap) > 0.12 && 'the caption',
      share(b, z.name) > 0.05 && "the channel's name",
      hidden(b) > 0.12 && 'the presenter',
    ].filter(Boolean);
    if (why.length)
      out.push([
        `the printed "${text}" at ${b} runs into ${why.join(' and ')}; "fix" with another crop or view`,
        `print ${text}`,
      ]);
  }
  for (const [id, b] of got.keeps) {
    // a whole page or a tall thing (a lock, a parcel) may go on under the caption; its lines are looked after by the framing
    const large = id === x.plate || b[3] - b[1] > 0.75 * h || (b[2] - b[0]) * (b[3] - b[1]) > 0.45 * w * h;
    const seen = share(b, [0, 0, w, h]);
    if (seen < (large ? 0.6 : 0.93))
      out.push([`only ${Math.round(100 * seen)}% of ${id} is in the picture (${b})`, `out ${id}`]);
    if (!large && cap && share(b, [cap[0], cap[1], cap[2], cap[3]]) > 0.04)
      out.push([
        `caption "${got.caption[0]}" covers ${id} (it reaches y ${b[3]}, the caption starts at y ${cap[1]})`,
        `over ${id}`,
      ]);
    if (!large && hidden(b) > 0.12) out.push([`${id} at ${b} is behind the presenter`, `behind ${id}`]);
    if (Math.max(b[2] - b[0], b[3] - b[1]) < 240)
      out.push([`${id} is only ${b[2] - b[0]} x ${b[3] - b[1]} px; go closer`, `small ${id}`]);
  }
  for (const [text, b] of [...got.tags, ...got.prints, ...got.keeps])
    if (z.free.some((f) => share(b, f) > 0.01))
      out.push([`${text} at ${b} lies where YouTube puts the next videos`, `end ${text}`]);
  return out;
}
/** The shots that are another picture than in an older plan of this film: other data, or a picture file that is newer than that plan. */
export function changedSince(plan, old, when) {
  const key = (p, x) =>
    JSON.stringify([drawnFrom(p, x.from, x.to), x.moment !== null, shotAt(p, x.to)?.enter === 'whip']);
  const before = new Set(old.shots.map((x) => key(old, x)));
  const newer = (x) => filesOf([x]).some(([, files]) => files.some((f) => statSync(join(PUBLIC, f)).mtimeMs > when));
  return plan.shots.filter((x) => !before.has(key(plan, x)) || newer(x)).map((x) => x.id);
}
const newestIn = (dir) =>
  Math.max(
    ...readdirSync(dir, {withFileTypes: true})
      .filter((e) => !e.name.startsWith('.') && e.name !== 'render')
      .map((e) =>
        e.isDirectory()
          ? newestIn(join(dir, e.name))
          : /\.tsx?$/.test(e.name)
            ? statSync(join(dir, e.name)).mtimeMs
            : 0,
      ),
    0,
  );
/**
 * A caption rides in and out with the presenter's chest (video/Film.tsx): on those frames it is where it should be when it is
 * `goes` px below its band, or, when it begins while they leave, in the band of a picture without them.
 */
export function captionFits(cap, band, {goes = 0, leaving = false, plain: usual = band} = {}) {
  const inside = ([x0, y0, x1, y1], b) => x0 >= b[0] - 3 && y0 >= b[1] - 3 && x1 <= b[2] + 3 && y1 <= b[3] + 3;
  return inside([cap[0], cap[1] - goes, cap[2], cap[3] - goes], band) || (leaving && inside(cap, usual));
}
export async function check(plan, words, {plain = false, again = false, only = '', since = ''} = {}) {
  const kit = await core();
  const wide = plan.format === 'wide';
  kit.setStage(plan.format, plan.form, plan.upper);
  const {sameness, CAPTION, CAPTION_PRESENTER, CAPTION_SEAM, NAME, NAME_PRESENTER, NAME_SPLIT, SEAM, placeOf} = kit;
  let bad = 0;
  const say = (text) => {
    bad += 1;
    console.log(`PROBLEM ${text}`);
  };
  words = [...words, ...String(only).split(',').filter(Boolean)];
  plan.problems.forEach(say);
  if (wide) [...wideOrder(plan), ...wideSameness(plan)].forEach(say);
  else sameness(plan).forEach(say);
  if (!wide && plan.shots.length) {
    const file = join(langDir(plan.film, plan.lang), 'words.json');
    [
      ...bigFaults(plan, existsSync(file) ? json(file).words : []),
      ...shortWords(plan),
      ...otherChannel(plan, config.channel, photos.plates),
    ].forEach(say);
    const {seen, missing} = hostsOf(plan, {look: true});
    const [faults, notes] = firstPicture(plan, seen, missing);
    faults.forEach(say);
    notes.forEach((n) => console.log(`note: ${n}`));
    const grey = missing.filter((m) => !faults.some((f) => f.includes(` ${m.split(' ')[0]} `)));
    if (grey.length) console.log(`note: the presenter's pictures are missing: ${grey.join('; ')}`);
  }
  // what a real piece truly is stands in material.json; and what is ours should say so
  const {unsaid, silent} = kit.kinds(plan, (plate) => photos.plates[plate]?.real);
  if (unsaid.length)
    say(
      `nobody has said what these pieces truly are, so "Real photo" may stand on a chart: ${unsaid.join(', ')}. Give each its true "kind" in material.json (clip, photo, still, chart, drawing, illustration, screenshot, page, post) and run real/import.py --again`,
    );
  if (silent.length)
    console.log(
      `look: a drawing, chart or picture of ours with "label": "", so nothing says what it is: ${silent.join(', ')}`,
    );
  if (!wide)
    for (const text of kit.unmarked(plan, JSON.stringify(channelOf(plan.lang) ?? ''))) console.log(`look: ${text}`);
  // where the full video's shot x stands: what the presenter hides, which side the name is on, what has to stay free at the end
  const zonesOf = (x) => {
    const side = x.moment && kit.sideOf(plan, x.moment);
    const [a, b, c, d] = kit.NAME;
    const end = plan.moments.find((m) => m.end);
    return {
      stage: [kit.W, kit.H],
      name: side === 'left' ? [kit.W - c, b, kit.W - a, d] : kit.NAME,
      covers: side ? kit.covers(side) : [],
      room: Boolean(photos.plates[x.plate]?.wide?.stand),
      free: end && x.from >= end.from ? kit.END_SCREEN : [],
    };
  };
  if (!plan.shots.length || plain) return bad;
  // a full video has 400 shots: two frames of each (its middle, and near its end, when everything has come), unless shots are named
  const quick = wide && !words.length;
  const base = quick
    ? plan.shots.flatMap((x) => [Math.floor((x.from + x.to) / 2), x.to - 3])
    : framesOf(plan, words.length ? words : ['all']);
  const mine = (x) => (f) => f >= x.from && f < x.to;
  let changed = null;
  if (since) {
    if (!existsSync(since))
      throw new Error(
        `--since: there is no ${since}. Keep a copy of ${join(langDir(plan.film, plan.lang), 'plan.json')} before you change the film, and name it here`,
      );
    if (realpathSync(since) === realpathSync(join(langDir(plan.film, plan.lang), 'plan.json')))
      throw new Error(
        '--since: this plan.json is the new one already (every command plans anew). Name a copy that you made before you changed the film',
      );
    const when = statSync(since).mtimeMs;
    changed = new Set(changedSince(plan, json(since), when));
    console.log(
      changed.size
        ? `another picture than in that plan: ${[...changed].join(' ')}`
        : 'every picture is as in that plan',
    );
    if (newestIn(KIT) > when)
      console.log('note: the kit itself is newer than that plan; what a change of the kit did is not looked at here');
  }
  const start = Date.now();
  // what is known of a shot: {texts: {key: {text, frames from its cut}}, kept, zoom}
  const codes = new Map();
  const riding = (x, frame) => {
    const m = !wide && x.moment && !x.style ? plan.moments.find((y) => y.id === x.moment) : null;
    if (!m || (frame >= m.from + kit.PRESENTER.slideIn && frame < m.to - kit.PRESENTER.slideOut)) return null;
    return {goes: kit.slide(frame, m), leaving: frame >= m.to - kit.PRESENTER.slideOut, plain: CAPTION};
  };
  const printOf = (x, frames) => {
    const kind = `${x.use} ${Object.values(x.screens).map((d) => d.app)}${x.extra.word ? ' word' : ''}`;
    if (!codes.has(kind)) codes.set(kind, codeOf([x]).whole);
    return createHash('sha256')
      .update(RULES)
      .update(
        JSON.stringify([
          codes.get(kind),
          drawnFrom(plan, x.from, x.to),
          x.moment !== null,
          wide && zonesOf(x),
          shotAt(plan, x.to)?.enter === 'whip',
          frames.map((f) => f - x.from),
        ]),
      )
      .update(photosOf([x]))
      .digest('hex')
      .slice(0, 24);
  };
  const store = join(WORK, 'checked');
  const jobs = plan.shots
    .filter((x) => base.some(mine(x)) && (!changed || changed.has(x.id)))
    .map((x) => {
      const frames = [...new Set([...base, ...(quick ? [] : plan.cards.map((c) => c.from))])]
        .filter(mine(x))
        .sort((p, q) => p - q);
      const file = join(store, `${printOf(x, frames)}.json`);
      return {x, frames, file, known: !again && existsSync(file) ? json(file) : null};
    });
  const todo = jobs.filter((j) => !j.known);
  plan.looked = jobs.length;
  if (todo.length) {
    for (const j of todo) {
      j.known = {texts: {}, kept: false, zoom: 0};
      j.left = j.frames.length;
      j.shown = new Set();
      j.away = [];
    }
    let got = null;
    let sick = false;
    const run = await open(
      plan,
      todo.map((j) => j.x),
      {check: true, host: false},
    );
    try {
      const measure = async ([j, frame]) => {
        const x = j.x;
        const note = (text, key) => {
          (j.known.texts[key] ??= {text, frames: []}).frames.push(frame - x.from);
        };
        got = null;
        // in a whip nothing can be measured
        if ((x.enter === 'whip' && frame < x.from + 6) || (frame >= x.to - 2 && shotAt(plan, x.to)?.enter === 'whip'))
          return;
        try {
          await renderStill({
            ...run.common,
            frame,
            output: null,
            imageFormat: 'jpeg',
            jpegQuality: 30,
            scale: 0.2,
            onBrowserLog: ({text}) => {
              if (!text.startsWith('MEASURE ')) return;
              const m = JSON.parse(text.slice(8));
              if (m.f === frame) got = m;
            },
          });
        } catch (e) {
          sick = j.sick = true;
          return note(`cannot be drawn: ${String(e.message).split('\n')[0]}`, 'crash');
        }
        if (!got) {
          j.sick = true;
          return note('nothing was measured', 'none');
        }
        const cap = got.caption?.[1];
        const split = x.style === 'split';
        const band = split ? CAPTION_SEAM : x.moment ? CAPTION_PRESENTER : CAPTION; // on the presenter's chest while they are there
        const ride = riding(x, frame);
        if (cap && !captionFits(cap, band, ride ?? {}))
          note(`caption "${got.caption[0]}" at ${cap} leaves its band ${band}`, 'band');
        if (wide) {
          for (const [text, key] of wideFaults(got, x, zonesOf(x))) note(text, key);
          for (const text of got.cutTexts)
            note(
              `the text "${text}" runs off its screen, box or paper; shorten it in its Short`,
              `cut ${text.slice(0, 12)}`,
            );
          if (got.keeps.length) j.known.kept = true;
          if (got.photo?.zoom > 1.75 && !Object.keys(x.screens).length)
            j.known.zoom = Math.max(j.known.zoom, got.photo.zoom);
          return;
        }
        const [zx0, sy0, zx1, sy1] = placeOf(x);
        const [sx0, sx1] =
          plan.form === 'reel' && !x.moment && ['clip', 'picture', 'post'].includes(x.use) ? [0, 1080] : [zx0, zx1]; // a real piece on the whole screen goes from edge to edge
        const gap = got.photo?.open
          .map(
            (v, i) =>
              (split && i === 3 ? v - (1920 - SEAM - 60) : v) > 1 && `${['left', 'top', 'right', 'bottom'][i]} ${v} px`,
          )
          .filter(Boolean);
        if (gap?.length) note(`the photograph ${got.photo.name} leaves the screen open: ${gap.join(', ')}`, 'open');
        if (got.photo?.zoom > 1.3) j.known.zoom = Math.max(j.known.zoom, got.photo.zoom);
        for (const text of got.cutTexts)
          note(`the text "${text}" runs off its screen, box or paper; shorten it`, `cut ${text.slice(0, 12)}`);
        const low = ride ? null : cap; // on its way with the presenter a caption covers nothing for long
        // a tag points at something, so all of it has to be seen; printed labels may lie in the shade of a picture, but not half under a word
        const name = split ? NAME_SPLIT : x.moment ? NAME_PRESENTER : NAME;
        const on = ([a0, b0, a1, b1], z) =>
          z &&
          (Math.max(0, Math.min(a1, z[2]) - Math.max(a0, z[0])) *
            Math.max(0, Math.min(b1, z[3]) - Math.max(b0, z[1]))) /
            Math.max(1, (a1 - a0) * (b1 - b0));
        // the small word and the source line lie on no other text
        const small =
          x.extra.word &&
          (typeof x.extra.word === 'object'
            ? (x.extra.word.text ?? 'Illustration')
            : x.extra.word === true
              ? 'Illustration'
              : x.extra.word);
        const lands = frame < x.from + 9 || x.acts.some((a) => a.frame <= frame && frame < a.frame + 9); // things that come still move
        if (!lands)
          for (const [text, b] of got.tags)
            if (text === small || text.startsWith('Source: '))
              for (const [other, z] of [...got.tags, ...got.prints]) {
                if (other === text || (on(b, z) < 0.04 && on(z, b) < 0.04)) continue;
                note(
                  text === small
                    ? `the small word "${text}" lies on "${other}"; "word": {"at": "right"} or "low"`
                    : `the line "${text}" lies on "${other}"`,
                  `small ${text} ${other}`,
                );
              }
        // the share arrow and its words lie on no other text and on nothing the words are about
        const arrow = x.acts.find((d) => d.act === 'share');
        const elsewhere = 'another "place" (right, left, high-right, high-left)';
        for (const [text, b] of arrow && !lands ? got.tags : []) {
          if (text !== 'share arrow' && text !== arrow.text) continue;
          const what = text === 'share arrow' ? 'the share arrow' : `"${text}" beside the share arrow`;
          for (const [other, z] of [...got.tags, ...got.prints])
            if (other !== 'share arrow' && other !== arrow.text && (on(b, z) > 0.03 || on(z, b) > 0.03))
              note(`${what} lies on "${other}"; ${elsewhere}`, `share ${text} ${other}`);
          for (const [id, z] of got.keeps)
            if (on(z, b) > 0.1) note(`${what} covers ${named(x, id)}; ${elsewhere}`, `share ${text} on ${id}`);
        }
        for (const [text, b] of got.tags) {
          if (on(b, [0, 0, 1080, 1920]) <= (x.use === 'map' ? 0.25 : 0)) continue; // the camera has left it behind: it is not, or hardly, on the screen
          const why = [
            b[0] < 24 && 'the left edge',
            b[1] < 60 && 'the top edge',
            b[2] > 1056 && 'the right edge',
            on(b, low) > 0.02 && 'the caption',
            x.moment && b[3] > sy1 + 30 && b[0] < 760 && b[2] > 320 && "the presenter's face",
          ].filter(Boolean);
          if (why.length)
            note(
              `the tag "${text}" at ${b} runs into ${why.join(' and ')}; another "side" or a smaller "far"`,
              `tag ${text}`,
            );
        }
        // on a map the counter, the cards of the pins and the film's own words share the sky
        if (x.use === 'map')
          got.tags
            .filter(([, b]) => on(b, [0, 0, 1080, 1920]) > 0.25)
            .forEach(([text, b], i, seen) =>
              seen.slice(i + 1).forEach(([other, o]) => {
                if (on(b, o) > 0.02 || on(o, b) > 0.02)
                  note(
                    `on the map "${text}" and "${other}" lie on each other; another view (the pin lower: y 740 or more while a counter runs), or close the pin with "until"`,
                    `map ${text.replace(/[\d.,]+/, '#')} ${other.replace(/[\d.,]+/, '#')}`,
                  );
              }),
            );
        if (x.keep !== 'none' && !x.acts.some((a) => a.act === 'lean'))
          for (const [text, b] of got.prints) {
            const high = b[3] - b[1];
            if (high < 26 || on(b, [0, 0, 1080, 1600]) < 0.4) continue; // too small to be read, or down where nobody looks
            const why = [
              on(b, [0, -9999, 1080, 9999]) < 0.93 && 'the edge of the picture',
              on(b, low) > 0.12 && 'the caption',
              on(b, name) > 0.05 && "the channel's name",
            ].filter(Boolean);
            if (why.length)
              note(
                `the printed "${text}" at ${b} runs into ${why.join(' and ')}; another crop, or leave that "print" away here`,
                `print ${text}`,
              );
          }
        for (const [id, [x0, y0, x1, y1]] of got.keeps) {
          j.known.kept = true;
          // a flight that has left a place behind is no fault; a place that is never on the screen is
          const there = on([x0, y0, x1, y1], [0, 0, 1080, 1920]) > 0;
          if (there) j.shown.add(id);
          if (!there && x.use === 'map') {
            j.away.push([id, frame]);
            continue;
          }
          if (low && x0 < low[2] && x1 > low[0] && y0 < low[3] && y1 > low[1])
            note(
              `caption "${got.caption[0]}" covers ${id} (it reaches y ${y1}, the caption starts at y ${cap[1]})`,
              `over ${id}`,
            );
          const out = [
            x0 < sx0 - SLACK && `left ${x0}`,
            y0 < sy0 - SLACK && `top ${y0}`,
            x1 > sx1 + SLACK && `right ${x1}`,
            y1 > sy1 + SLACK && `bottom ${y1}`,
          ].filter(Boolean);
          if (out.length)
            note(
              `${named(x, id)} is outside the ${x.moment ? 'place above the presenter' : 'subject area'} ${[sx0, sy0, sx1, sy1]}: ${out.join(', ')}. Another crop${id === x.plate && ['picture', 'clip'].includes(x.use) && x.extra?.fill !== false ? ', "fill": false (a card under the title)' : ''}, or name the part the words are about in "keep"`,
              `out ${id}`,
            );
          if (Math.max(x1 - x0, y1 - y0) < 240)
            note(`${named(x, id)} is only ${x1 - x0} x ${y1 - y0} px on the phone; go closer`, `small ${id}`);
        }
      };
      // a shot that is done is kept at once: a check that is cut off goes on there the next time
      await inTurns(
        todo.flatMap((j) => j.frames.map((frame) => [j, frame])),
        async (item) => {
          await measure(item);
          const [j] = item;
          if (--j.left) return;
          for (const [id, frame] of j.away)
            if (!j.shown.has(id))
              (j.known.texts[`away ${id}`] ??= {text: `${id} is never on the screen`, frames: []}).frames.push(
                frame - j.x.from,
              );
          if (!j.sick) writeJson(j.file, j.known);
        },
      );
    } finally {
      await run.close();
    }
    // results nobody has asked for in two days go
    if (!sick)
      for (const f of readdirSync(store))
        if (Date.now() - statSync(join(store, f)).mtimeMs > 1728e5) rmSync(join(store, f), {force: true});
  }
  const large = jobs.filter((j) => j.known.zoom);
  for (const {x, known} of jobs)
    for (const {text, frames: at} of Object.values(known.texts))
      say(
        `${plan.lang}, shot ${x.id} f${at
          .slice(0, 5)
          .map((f) => f + x.from)
          .join(',')}${at.length > 5 ? ` and ${at.length - 5} more` : ''}: ${text}`,
      );
  // shots whose photograph is enlarged a lot
  if (large.length && wide)
    console.log(
      `soft, the photograph is enlarged: ${large.map((j) => `${j.x.id} ${j.known.zoom.toFixed(2)}x for ${((j.x.to - j.x.from) / 30).toFixed(1)} s`).join(', ')}`,
    );
  else if (large.length)
    console.log(
      `soft in 4K, the photograph is enlarged: ${large.map((j) => `${j.x.id} ${(2 * j.known.zoom).toFixed(1)}x`).join(', ')}`,
    );
  // real pieces, measured where they stand (the plan has refused what is too much already)
  const soft = wide
    ? []
    : jobs.flatMap((j) => {
        const e = kit.REGISTRY.shots[j.x.use]?.enlarged?.(j.x, placeOf(j.x));
        return e && e.times > 2.6 ? [`${j.x.id} ${e.times.toFixed(1)}x`] : [];
      });
  const arrows = jobs
    .filter((j) => kit.REGISTRY.shots[j.x.use]?.acts.share && j.x.acts.some((d) => d.act === 'share'))
    .map((j) => j.x.id);
  if (arrows.length)
    console.log(
      `look: the share arrow stands on ${arrows.join(', ')}: see that it covers no face (nobody measures faces)`,
    );
  if (soft.length) console.log(`soft in 4K, the real picture is enlarged: ${soft.join(', ')}`);
  const unmarked = jobs.filter((j) => !j.known.kept).map((j) => j.x.id);
  if (unmarked.length) console.log(`nothing to measure (keep "none"): ${unmarked.join(' ')}`);
  console.log(
    `${todo.reduce((n, j) => n + j.frames.length, 0)} frames of ${todo.length} shots in ${((Date.now() - start) / 1000).toFixed(0)} s${jobs.length > todo.length ? `; ${jobs.length - todo.length} shots are as they were` : ''}`,
  );
  if (wide) {
    const doubts = kit.doubtsOf(plan).filter((d) => jobs.some((j) => j.x.id === d.id));
    console.log(
      `to look at, by the framing rule: ${doubts.length}${doubts.map((d) => `\n  ${d.id} ${d.plate}: ${d.why.join('; ')}`).join('')}`,
    );
  }
  return bad;
}
