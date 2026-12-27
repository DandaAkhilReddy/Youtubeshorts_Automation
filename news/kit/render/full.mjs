// The full video of a day (1920 x 1080) out of its three Shorts. The day file is <data>/<name>/day.json; core/day.ts explains it.
//   node news/kit/render/full.mjs new <name> <short 1> <short 2> <short 3> --next "Inside an MCP message" --title "..|..|.." [--title-te "..|..|.."]
//        [--plates "cable_out|hourglass|chip_macro"] [--drop film.scene,film.shot] [--spare film.scene] [--opening ..] [--opening-te ..] [--closing ..] [--closing-te ..] [--force]
//   node news/kit/render/full.mjs plan|table|voice|joints|text <name> <en|te>
//   Then the usual commands: kit.mjs plan|stills|check|mix|render <name> <en|te>
// Into <data>/<name>/<lang>: plan.json, words.json, voice.wav, joints.json, chapters.txt, subtitles.srt, mix.wav.
import {existsSync, readFileSync, statSync, writeFileSync} from 'node:fs';
import {join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {args, core, DATA, dayFile, drawMissing, filmDir, json, langDir, photos, readFilm, writeJson} from './lib.mjs';
import {fullVoice} from './voice.mjs';

const LANGS = ['en', 'te'];
const newest = (files) => Math.max(...files.filter(existsSync).map((f) => statSync(f).mtimeMs));
/** A Short in one language as it is now: its plan (made anew when film.json or words.json is newer), words, caption rules. Null: not planned yet in this language. */
async function short(film, lang) {
  const file = (n) => join(langDir(film, lang), n);
  if (!existsSync(file('words.json'))) return null;
  const data = readFilm(film);
  if (
    !existsSync(file('plan.json')) ||
    newest([join(filmDir(film), 'film.json'), file('words.json')]) > statSync(file('plan.json')).mtimeMs
  )
    await (await import('./lib.mjs')).makePlan(film, lang);
  return {
    plan: json(file('plan.json')),
    words: json(file('words.json')).words,
    rules: data.captions?.[lang],
    optional: data.scenes
      .flatMap((s) => s.shots.map((x, i) => (x.optional ? (x.id ?? `${s.id}.${i + 1}`) : null)))
      .filter(Boolean),
  };
}
/** Whether a Short has this scene or shot in any language. */
const knows = (film, id) =>
  readFilm(film).scenes.some((s) => s.id === id || s.shots.some((x, i) => (x.id ?? `${s.id}.${i + 1}`) === id));

/** The plan of a full video, settled for the wide stage; words.json, the list of chapters and the subtitles beside it. */
export async function fullPlan(name, lang) {
  const k = await core();
  const file = dayFile(name);
  if (!file)
    throw new Error(
      `no day file: ${join(filmDir(name), 'day.json')} (full.mjs new ${name} <short 1> <short 2> <short 3>)`,
    );
  const day = json(file);
  if (!Array.isArray(day.items)) throw new Error(`${file} has no "items"; core/day.ts says what a day file is`);
  if (day.film !== name)
    throw new Error(`${file} says "film": ${JSON.stringify(day.film)}, but its folder is "${name}"`);
  const films = {};
  for (const f of new Set(day.items.map((x) => x.film).filter(Boolean))) {
    films[f] = await short(f, lang);
    if (!films[f]) throw new Error(`${f} is not there in "${lang}" yet: kit.mjs words, then plan`);
  }
  const {plan, words} = k.joinDay(day, lang, films, photos, knows);
  // the message that crosses from one machine to the other (core/crossing.ts), then the framing, last of all
  if (k.crossDay && day.crossings !== 0) k.crossDay(plan, photos, day.crossings ?? 8, day.fix);
  for (const s of plan.shots)
    if (s.cross) plan.sounds.push({frame: s.cross.opens, sound: 'whoosh_in', db: -27, shot: s.id, why: 'crossing'});
  plan.sounds.sort((a, b) => a.frame - b.frame);
  // a shot that only this language left out is no mistake of the day file
  const names = [...new Set(day.items.map((x) => x.film).filter(Boolean))];
  const fix = Object.fromEntries(
    Object.entries(day.fix ?? {}).filter(
      ([id]) =>
        plan.shots.some((s) => s.id === id) ||
        plan.moments.some((m) => m.id === id) ||
        !(
          names[Number(id.split('.')[0]) - 1] &&
          knows(names[Number(id.split('.')[0]) - 1], id.slice(id.indexOf('.') + 1))
        ),
    ),
  );
  k.settleWide(plan, photos, fix);
  drawMissing(plan.shots.map((s) => s.plate).filter((p) => p.includes('@')));
  if (!photos.plates['phone_raw@end'])
    plan.problems.push(
      'wide.json does not know "phone_raw@end": the whole phone in its room and the last picture come from it (render/wide.py)',
    );
  else
    for (const s of plan.shots)
      for (const f of s.plate.includes('@') ? [photos.plates[s.plate].wide?.room] : [])
        if (f && !existsSync(join(DATA, 'public', f))) plan.problems.push(`${s.id}: public/${f} is missing`);
  if (day.crossings !== 0 && !plan.shots.some((s) => s.cross))
    plan.notes.push(
      'no message crosses from one machine to another in this film: name one or two pairs by hand ("fix": {"1.shot": {"cross": {}}})',
    );
  const chapters = k.chapterList(plan);
  plan.problems.push(...chapters.problems);
  // one photograph again and again tires
  const share = {};
  for (const s of plan.shots) share[s.plate] = (share[s.plate] ?? 0) + s.to - s.from;
  for (const [p, n] of Object.entries(share))
    if (n / plan.frames > 0.09 && !p.includes('@'))
      plan.notes.push(
        `the photograph "${p}" fills ${((100 * n) / plan.frames).toFixed(1)} % of the film (9 % at most): give some of its shots another one in "fix"`,
      );
  const dir = langDir(name, lang);
  writeJson(join(dir, 'words.json'), {
    what: `the words of ${name}, put together by render/full.mjs`,
    fps: 30,
    frames: plan.frames,
    seconds: plan.frames / 30,
    voice: 'voice.wav',
    scenes: [...new Set(plan.shots.map((s) => s.scene))].map((id) => ({
      id,
      from: plan.shots.find((s) => s.scene === id).from,
      to: plan.shots.findLast((s) => s.scene === id).to,
    })),
    words,
  });
  const text = (n, t) => {
    if (!existsSync(join(dir, n)) || readFileSync(join(dir, n), 'utf8') !== t) writeFileSync(join(dir, n), t);
  };
  text('chapters.txt', chapters.text);
  text('subtitles.srt', k.subtitles(plan));
  return {plan, words};
}

async function begin(words, opt) {
  const [name, ...films] = words;
  if (!name || films.length !== 3 || !opt.next || !opt.title)
    throw new Error(
      'full.mjs new <name> <short 1> <short 2> <short 3> --next "<tomorrow\'s topic>" --title "chapter 1|chapter 2|chapter 3" --title-te "..|..|.."',
    );
  const file = join(filmDir(name), 'day.json');
  if (existsSync(file) && !opt.force)
    throw new Error(`${file} is there already (--force writes it anew; its "fix" is kept)`);
  const k = await core();
  const shorts = {};
  for (const f of films) {
    shorts[f] = {};
    for (const l of LANGS) {
      const s = await short(f, l);
      if (s) shorts[f][l] = s;
    }
  }
  const both = (n) =>
    opt[n] || opt[`${n}-te`]
      ? {...(opt[n] ? {en: opt[n]} : {}), ...(opt[`${n}-te`] ? {te: opt[`${n}-te`]} : {})}
      : undefined;
  const [en, te] = [opt.title.split('|'), opt['title-te']?.split('|')];
  if (en.length !== 3 || (te && te.length !== 3)) throw new Error('--title needs three titles, with | between them');
  const data = readFilm(films[0]);
  const list = (v) =>
    v
      ?.split(',')
      .map((x) => x.trim())
      .filter(Boolean);
  const {day, problems} = k.newDay(
    {
      film: name,
      films,
      next: opt.next,
      titles: en.map((t, i) => (te ? {en: t.trim(), te: te[i].trim()} : {en: t.trim()})),
      plates: (opt.plates ?? 'cable_out|hourglass|chip_macro').split('|'),
      drop: list(opt.drop),
      spare: list(opt.spare),
      opening: both('opening') ?? data.title,
      closing: both('closing'),
      gold: data.gold ?? '',
      clock: data.clock,
    },
    shorts,
    photos,
    knows,
  );
  if (existsSync(file)) day.fix = json(file).fix ?? {};
  // one item a line
  writeJson(file, day);
  writeFileSync(
    file,
    `{\n${Object.entries(day)
      .map(
        ([key, v]) =>
          ` ${JSON.stringify(key)}: ${
            key === 'items'
              ? `[\n${v.map((x) => `  ${JSON.stringify(x)}`).join(',\n')}\n ]`
              : key === 'fix' && Object.keys(v).length
                ? `{\n${Object.entries(v)
                    .map(([i, x]) => `  ${JSON.stringify(i)}: ${JSON.stringify(x)}`)
                    .join(',\n')}\n }`
                : JSON.stringify(v)
          }`,
      )
      .join(',\n')}\n}\n`,
  );
  console.log(`${file}`);
  if (!opt.plates)
    console.log(
      'note: the chapters have the photographs of Day 1 (cable_out, hourglass, chip_macro); choose this day\'s with --plates "a|b|c" (K photos <word>)',
    );
  for (const p of problems) console.log(`PROBLEM ${p}`);
  return problems.length;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const {
    opt,
    words: [command, ...rest],
  } = args(process.argv.slice(2), ['force']);
  try {
    if (command === 'new') process.exit((await begin(rest, opt)) ? 1 : 0);
    const [name, lang] = rest;
    if (!name || !LANGS.includes(lang)) throw new Error('full.mjs new|plan|table|voice|joints|text <name> <en|te>');
    const {plan, words} = await fullPlan(name, lang);
    writeJson(join(langDir(name, lang), 'plan.json'), plan);
    const k = await core();
    if (command === 'table')
      for (const x of k.tableOf(plan, words))
        console.log(`${x.at.padStart(5)}  ${String(x.seconds).padStart(5)} s  ${x.id.padEnd(13)} ${x.says}`);
    if (command === 'text')
      console.log(
        readFileSync(join(langDir(name, lang), 'chapters.txt'), 'utf8') +
          '\n' +
          readFileSync(join(langDir(name, lang), 'subtitles.srt'), 'utf8'),
      );
    if (command === 'voice' || command === 'joints') {
      if (!fullVoice(plan, {force: command === 'voice'})) throw new Error('a Short has no voice yet');
    }
    if (command === 'joints')
      for (const j of json(join(langDir(name, lang), 'joints.json')).joints)
        console.log(
          `${k.clockOf(j.frame)} f${j.frame} -> f${j.next}  ${j.from} (${j.before40ms} dBFS, ${j.lufsBefore} LUFS)  |  ${j.to} (${j.after40ms} dBFS, ${j.lufsAfter} LUFS)  ${j.ok ? 'ok' : 'TOO LOUD'}${j.movedInMs.some(Boolean) ? `  moved in ${j.movedInMs.join('/')} ms` : ''}`,
        );
    const cuts = plan.shots.filter((s) => s.enter !== 'closer').length;
    console.log(
      `${name} ${lang}: ${plan.frames} frames, ${k.clockOf(plan.frames)}, ${plan.shots.length} shots, a new picture every ${(plan.frames / 30 / cuts).toFixed(2)} s, ${plan.moments.length} moments of the presenter (${(plan.moments.reduce((a, m) => a + m.frames, 0) / 30).toFixed(0)} s), ${words.length} words, ${plan.sounds.length} sounds`,
    );
    for (const n of plan.notes) console.log(`note: ${n}`);
    for (const p of plan.problems) console.log(`PROBLEM ${p}`);
    process.exit(plan.problems.length ? 1 : 0);
  } catch (e) {
    console.error(`full: ${process.env.KIT_DEBUG ? e.stack : e.message}`);
    process.exit(1);
  }
}
