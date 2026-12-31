// The voice and the sound of a film: words.json with real word starts, finished sentences laid in, mix.wav.
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync} from 'node:fs';
import {dirname, isAbsolute, join, resolve} from 'node:path';
import {WORK as NEWS_WORK} from '../../tools/where.mjs';
import {config, core, filmDir, json, KIT, langDir, PYTHON, readFilm, WORK, writeJson} from './lib.mjs';

const python = (file, ...list) => {
  const r = spawnSync('nice', ['-n', '5', PYTHON, join(KIT, 'audio', file), ...list], {
    encoding: 'utf8',
    maxBuffer: 1 << 26,
    env: {...process.env, PYTHONDONTWRITEBYTECODE: '1'},
  });
  if (r.status !== 0) throw new Error(`${file}: ${(r.stdout + r.stderr).trim().split('\n').slice(-8).join('\n')}`);
  return r.stdout.trim();
};
const voiceFile = (dir, voice) => voice && (isAbsolute(voice) ? voice : join(dir, voice));

/** The finished sentences a film asks for: <config.lines>/<en|te>/<name>/line.json, voice.wav, cut/f-0000.webp ... */
export const lineDir = (name) => config.lines && join(resolve(config.lines), name);
function findLines(wanted) {
  const [lines, missing] = [{}, []];
  for (const {name, moment} of wanted) {
    const dir = lineDir(name);
    if (dir && existsSync(join(dir, 'line.json'))) lines[name] = {...json(join(dir, 'line.json')), name};
    else {
      const root = dir && dirname(dir);
      missing.push(
        `moment ${moment}: no finished sentence "${name}" yet${root && existsSync(root) ? ` (there are: ${readdirSync(root).join(', ')})` : ' (kit config "lines")'}. The narration's own reading stays; run this again when it is there`,
      );
    }
  }
  return {lines, missing};
}

/** kit.mjs new <film> --script <story.json>: film.json with its narrations and cues. */
export async function begin(film, opt) {
  const {filmOf} = await core();
  if (!opt.script) throw new Error("kit.mjs new <film> --script <the story in the project's format>");
  const file = join(filmDir(film), 'film.json');
  if (existsSync(file)) throw new Error(`${file} is there already`);
  writeJson(file, {version: 2, ...filmOf(json(resolve(opt.script))), film});
  console.log(`${file}: the narrations and their cues; the shots are yours`);
}

/** kit.mjs words: words.json (and voice.wav) of a language. */
export async function makeWords(film, lang, opt) {
  const {cueFrames, estimateWords, layLines, linesOf, pickWords, takeList, takeWords} = await core();
  const data = readFilm(film);
  const dir = langDir(film, lang);
  mkdirSync(dir, {recursive: true});
  const tmp = mkdtempSync(join(WORK, 'words-'));
  const file = join(dir, 'words.json');
  try {
    const find = (name, given) =>
      given
        ? resolve(given)
        : opt.take && existsSync(join(resolve(opt.take), name))
          ? join(resolve(opt.take), name)
          : null;
    let voice = find('voice.wav', opt.voice);
    let cuts = null;
    let out;
    if (opt.take || opt.timing) {
      const timing = find('timing.json', opt.timing);
      if (!timing || !voice)
        throw new Error(
          'a recorded take needs its timing.json and its voice.wav (--take <folder>, or --timing and --voice)',
        );
      const take = json(timing);
      const script = find('script.json', opt.script);
      writeJson(join(tmp, 'list.json'), takeList(take));
      python('align.py', voice, join(tmp, 'list.json'), join(tmp, 'heard.json'));
      const heard = json(join(tmp, 'heard.json'));
      out = takeWords(
        take,
        (script ? json(script) : data).scenes.map((s) => s.id),
        heard,
      );
      const r = heard.report;
      console.log(
        `word starts from the sound: the recording's own were ${Math.round(r.lateMedian * 1000)} ms late in the middle, ${Math.round(r.lateMost * 1000)} ms at most; ${r.betweenRises} of ${r.words} words lie between two clear rises`,
      );
    } else if (opt.from) {
      const src = json(resolve(opt.from));
      out = {...src, voice: null};
      voice ??= voiceFile(dirname(resolve(opt.from)), src.voice);
      if (voice && !existsSync(voice)) voice = null;
    } else {
      if (existsSync(file) && !json(file).estimated)
        throw new Error(`${file} is of a recorded voice; it is not replaced by an estimate`);
      voice = null;
      out = estimateWords(data, lang, config.pace?.[lang] ?? 1);
    }
    // only this film's scenes, when the take has others too
    if (out.scenes.length !== data.scenes.length || out.scenes.some((s, i) => s.id !== data.scenes[i].id)) {
      out = pickWords(data, out);
      cuts = out.cuts.map(({from, to}) => ({from, to}));
      if (voice) voice = join_(voice, cuts, join(tmp, 'picked.wav'), tmp);
    }
    // finished sentences at their place
    const wanted = linesOf(data, lang);
    const {lines, missing} = findLines(wanted);
    const laid = layLines(out, wanted, lines);
    out = laid.file;
    missing.forEach((m) => console.log(`note: ${m}`));
    if (voice) {
      const list = laid.cuts.map((c) =>
        'line' in c ? {line: join(lineDir(c.line), 'voice.wav'), frames: c.frames} : c,
      );
      if (list.some((c) => c.line)) console.log((voice = join_(voice, list, join(tmp, 'laid.wav'), tmp, true)) && said);
      if (resolve(voice) !== join(dir, 'voice.wav')) copyFileSync(voice, join(dir, 'voice.wav'));
    }
    out.voice = voice ? 'voice.wav' : null;
    // the frame of every cue, for people; the planner reads them from the narration itself
    const problems = [...laid.problems];
    for (const s of data.scenes) {
      const r = cueFrames(s, lang, out);
      problems.push(...r.problems);
      out.scenes.find((x) => x.id === s.id).cues = r.cues;
    }
    writeJson(file, out);
    for (const l of out.lines ?? []) console.log(`${l.moment}: ${l.name} at f${l.at}-${l.at + l.frames}`);
    console.log(
      `${out.words.length} words, ${out.frames} frames (${(out.frames / 30).toFixed(1)} s${out.estimated ? ', estimated' : ''}): ${file}`,
    );
    for (const p of problems) console.log(`PROBLEM ${p}`);
    return problems.length ? 1 : 0;
  } finally {
    rmSync(tmp, {recursive: true, force: true});
  }
}
let said = '';
function join_(voice, cuts, to, tmp) {
  writeJson(join(tmp, 'cuts.json'), cuts);
  said = python('voice.py', voice, join(tmp, 'cuts.json'), to);
  return to;
}

/** voice.wav of a full video, joined again only when a voice or a cut changed. Null: a Short has no voice yet. */
export function fullVoice(plan, {force = false} = {}) {
  const dir = langDir(plan.film, plan.lang);
  const voices = Object.fromEntries(
    [...new Set(plan.runs.map((r) => r.film).filter(Boolean))].map((f) => [
      f,
      join(langDir(f, plan.lang), 'voice.wav'),
    ]),
  );
  if (!Object.values(voices).every(existsSync)) return null;
  const [wav, note] = [join(dir, 'voice.wav'), join(dir, 'joints.json')];
  const h = createHash('sha256')
    .update(JSON.stringify([plan.frames, plan.runs]))
    .update(readFileSync(join(KIT, 'audio/join.py')));
  for (const f of Object.values(voices)) h.update(readFileSync(f));
  const made = h.digest('hex').slice(0, 20);
  if (!force && existsSync(wav) && existsSync(note) && json(note).made === made) return wav;
  const job = join(dir, 'join.json');
  writeJson(job, {made, frames: plan.frames, voices, runs: plan.runs});
  console.log(python('join.py', job, wav, note));
  return wav;
}

/** mix.wav of a plan, made again when anything it is made from changed. Null when there is nothing to hear yet. */
export function mixOf(plan, {force = false, stems = false} = {}) {
  // the full video of a day has no recording of its own: its voice is put together from the Shorts'
  if (plan.format === 'wide' && !fullVoice(plan)) return null;
  const dir = langDir(plan.film, plan.lang);
  const recorded = voiceFile(dir, plan.voice);
  // no recording yet (the times are estimated from the text): the film has its music, effects and rooms all the same
  const voice = recorded && existsSync(recorded) ? recorded : null;
  if (!voice && !plan.sounds.length && !plan.music) return null;
  const h = createHash('sha256')
    .update(JSON.stringify([plan.frames, plan.sounds, plan.rooms, plan.hushes, ...(plan.music ? [plan.music] : [])]))
    .update(voice ? readFileSync(voice) : 'no voice');
  for (const f of ['mix.py', 'instruments.py', ...(plan.music ? ['music.py'] : [])])
    h.update(readFileSync(join(KIT, 'audio', f)));
  const names = json(join(KIT, 'audio/names.json'));
  // a film with a recorded sound is mixed again when the recordings are fetched, or made anew
  if (plan.sounds.some((s) => /^RECORDED/.test(names[s.sound] ?? ''))) {
    const samples = join(NEWS_WORK, 'sounds/samples.json');
    h.update(readFileSync(join(KIT, 'audio/recorded.py'))).update(existsSync(samples) ? readFileSync(samples) : 'none');
  }
  // with "upper" the voice is always on top
  if (plan.upper) h.update(`upper ${plan.upper}`);
  const made = h.digest('hex').slice(0, 20);
  const [wav, note] = [join(dir, 'mix.wav'), join(dir, 'mix.json')];
  if (!force && !stems && existsSync(wav) && existsSync(note) && json(note).made === made && json(note).good)
    return wav;
  const start = Date.now();
  console.log(
    python('mix.py', join(dir, 'plan.json'), voice ?? '-', dir, `--made=${made}`, ...(stems ? ['--stems'] : [])),
  );
  console.log(`mix.wav in ${((Date.now() - start) / 1000).toFixed(0)} s: ${wav}`);
  return wav;
}
