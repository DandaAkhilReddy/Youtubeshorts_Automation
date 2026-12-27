// kit.mjs render <film> <en|te> [what...] [options]
//   (nothing)     renders the pieces that changed or are missing, joins all, adds the sound, verifies
//   shop M3 05a   renders these (a scene, a moment, a piece), then joins when every piece exists
//   --status      which pieces are missing or old; renders nothing      --join   joins what is there (after a new mix.wav)
//   --only        renders and stops      --excerpt  these scenes (they follow each other) as a film of their own, with sound      --half  540x960, fast look      --uhd  2160x3840, the full video 2560x1440, for delivery (pieces of their own)
//   --draft       lets grey figures of the presenter and problems of the plan through
// A piece is a scene, cut where a moment begins or ends, already in its final encoding: joining copies it. A piece is
// known by what it is drawn from, counted from its own first frame, so a scene that only moved in the film is not drawn again.
import {renderMedia} from '@remotion/renderer';
import {execFileSync, spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {existsSync, mkdirSync, mkdtempSync, readdirSync, renameSync, rmSync, statSync, writeFileSync} from 'node:fs';
import {isAbsolute, join} from 'node:path';
import {
  channelIn,
  codeOf,
  config,
  freeLock,
  KIT,
  langDir,
  open,
  photosOf,
  piecesOf,
  PUBLIC,
  PYTHON,
  takeLock,
  WORK,
} from './lib.mjs';
import {hostsOf, roomsOf, seenThere} from './host.mjs';
import {running} from './running.mjs';
import {drawnFrom} from './print.mjs';
import {mixOf} from './voice.mjs';

const run = (cmd, list) => execFileSync(cmd, list, {encoding: 'utf8', maxBuffer: 1 << 28});
/** How much larger than the stage the delivery is drawn. The full video: 2560 x 1440; its photographs are enlarged already, 4K would only make them softer. */
export const largeOf = (plan) => (plan.format === 'wide' ? 4 / 3 : 2);
/** Bits a second at most. Eight minutes at the rate of a Short would be 1.7 GB; YouTube asks for 8 Mb/s in 1080p and 16 in 1440p. */
const rate = (opt, wide) => (wide ? (opt.uhd ? '18M' : '10M') : opt.uhd ? '50M' : '15M');
/**
 * Remotion's frames are full-range BT.601 (JPEG); phones and YouTube expect limited-range BT.709. setparams writes the
 * four marks into the pictures: since ffmpeg 8 the options of encode() alone lose two of them.
 */
export const COLOURS =
  'scale=in_color_matrix=bt601:in_range=full:out_color_matrix=bt709:out_range=limited,format=yuv420p,' +
  'setparams=range=tv:colorspace=bt709:color_primaries=bt709:color_trc=bt709';
export const encode = (opt, wide) => [
  '-c:v',
  'libx264',
  '-profile:v',
  'high',
  '-preset',
  opt.half ? 'veryfast' : 'medium',
  '-crf',
  opt.half ? '24' : '17',
  '-maxrate',
  rate(opt, wide),
  '-bufsize',
  rate(opt, wide),
  '-threads',
  '3',
  '-g',
  '60',
  '-bf',
  '2',
  '-color_range',
  'tv',
  '-colorspace',
  'bt709',
  '-color_primaries',
  'bt709',
  '-color_trc',
  'bt709',
  '-video_track_timescale',
  '15360',
];

/**
 * The list with which ffmpeg joins pieces, each with its exact length: since ffmpeg 8 a file says it only in whole
 * milliseconds, and the next piece would begin a hair too early.
 */
export const listOf = (pieces, file) =>
  pieces.map((p) => `file '${file(p)}'\nduration ${((p.to - p.from) / 30).toFixed(6)}`).join('\n');

/** What a piece is drawn from: code, its part of the plan with frames from its own start, photographs, the presenter's pictures. */
export function printOf(p, plan, hosts, ENCODE, dated = false) {
  const shots = plan.shots.filter((s) => s.from >= p.from && s.to <= p.to);
  const next = plan.shots.find((s) => s.from === p.to);
  const h = createHash('sha256').update(codeOf(shots).print);
  h.update(
    JSON.stringify([drawnFrom(plan, p.from, p.to), next?.enter === 'whip', channelIn(shots, plan.lang), ENCODE]),
  );
  if (p.moment) h.update(JSON.stringify(hosts[p.moment] ?? null));
  const room = p.moment && roomsOf(plan)[p.moment];
  if (room) h.update(JSON.stringify(room));
  h.update(photosOf(shots, dated));
  return h.digest('hex').slice(0, 20);
}

const loudness = (file, filter = 'anull') => {
  const said = spawnSync(
    'ffmpeg',
    ['-hide_banner', '-nostats', '-i', file, '-af', `${filter},ebur128=peak=true:framelog=quiet`, '-f', 'null', '-'],
    {encoding: 'utf8'},
  ).stderr;
  const sum = said.slice(said.lastIndexOf('Summary:'));
  return {lufs: Number(sum.match(/I:\s+(-?[\d.]+)/)[1]), peak: Number(sum.match(/Peak:\s+(-?[\d.]+)/)[1])};
};
/** <film>/<lang>/mix.wav, made again when it is old (--half: as it is), else the plain voice brought to -14 LUFS, else silence. */
function sound(plan, dir, fast) {
  const mix = fast ? (existsSync(join(dir, 'mix.wav')) ? join(dir, 'mix.wav') : null) : mixOf(plan);
  if (mix) return {input: ['-i', mix], filter: 'anull', what: 'mix.wav'};
  const voice = plan.voice && (isAbsolute(plan.voice) ? plan.voice : join(dir, plan.voice));
  if (!voice || !existsSync(voice))
    return {
      input: ['-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=stereo'],
      filter: 'anull',
      what: 'silence (no voice yet)',
    };
  const chain = (gain) =>
    `aformat=channel_layouts=stereo,volume=${gain}dB,aresample=192000,alimiter=limit=0.8:attack=3:release=60:level=false,aresample=48000`;
  let gain = -14 - loudness(voice).lufs;
  for (let i = 0; i < 3; i++) gain += -14 - loudness(voice, chain(gain.toFixed(2))).lufs;
  return {input: ['-i', voice], filter: chain(gain.toFixed(2)), what: 'the plain voice (no mix.wav yet)'};
}

export async function render(plan, words, opt) {
  const dir = langDir(plan.film, plan.lang);
  const kind = opt.half ? '-half' : opt.uhd ? '-uhd' : '';
  const folder = join(WORK, 'pieces', `${plan.film}-${plan.lang}${kind}`);
  mkdirSync(folder, {recursive: true});
  const ENCODE = encode(opt, plan.format === 'wide');
  const {hosts, missing, dated} = hostsOf(plan);
  const pieces = piecesOf(plan).map((p) => ({...p, print: printOf(p, plan, hosts, ENCODE)}));
  // the piece's file name says what it was drawn from; a piece that is only somewhere else in the film keeps its file
  const file = (p) => join(folder, `${p.scene}-${p.print}.mp4`);
  const ready = (p) => existsSync(file(p));
  const name = (p) => `${p.id} ${p.scene}${p.moment ? ` ${p.moment}` : ''}`;
  // a finished piece that has its name by the dates of its files takes the one by their contents, once
  const over = pieces
    .filter((p) => !ready(p))
    .filter((p) => {
      const old = file({...p, print: printOf(p, plan, dated, ENCODE, true)});
      if (existsSync(old)) renameSync(old, file(p));
      return ready(p);
    });
  if (over.length) console.log(`${over.length} finished pieces taken over under their new names`);
  if (opt.status) {
    for (const p of pieces)
      console.log(`${name(p).padEnd(20)} f${p.from}-${p.to}  ${ready(p) ? 'up to date' : 'to render'}`);
    if (missing.length) console.log(`the presenter's pictures are missing: ${missing.join('; ')}`);
    return 0;
  }
  for (const w of words)
    if (!pieces.some((p) => [p.id, p.scene, p.moment].includes(w)))
      throw new Error(`no piece "${w}": ${pieces.map(name).join(', ')}`);
  const todo = opt.join
    ? []
    : words.length
      ? pieces.filter((p) => [p.id, p.scene, p.moment].some((x) => words.includes(x)) && !(opt.excerpt && ready(p)))
      : pieces.filter((p) => !ready(p));
  if (!opt.draft && !opt.half) {
    if (plan.problems.length)
      throw new Error(
        `the plan has problems (kit.mjs plan ${plan.film} ${plan.lang}); --draft renders it anyway:\n  ${plan.problems.join('\n  ')}`,
      );
    const grey = missing.filter((m) => todo.some((p) => p.moment && m.startsWith(`${p.moment} `)));
    if (grey.length)
      throw new Error(`the presenter's pictures are missing: ${grey.join('; ')}. --draft renders a grey figure`);
  }
  if (todo.length) {
    // folders of renders that were killed: their process is gone
    for (const d of readdirSync(WORK)) {
      const pid = d.match(/^render-(\d+)-/)?.[1];
      if (pid && !running(pid)) rmSync(join(WORK, d), {recursive: true, force: true});
    }
    const tmp = mkdtempSync(join(WORK, `render-${process.pid}-`));
    process.env.TMPDIR = tmp;
    let film;
    try {
      film = await open(
        plan,
        todo.flatMap((p) => plan.shots.filter((s) => s.from >= p.from && s.to <= p.to)),
        {},
      );
      for (const p of todo) {
        if (p.moment && hosts[p.moment] && !seenThere(hosts[p.moment], p.moment)) hostsOf(plan); // somebody turned the links meanwhile
        if (p.moment && hosts[p.moment] && !seenThere(hosts[p.moment], p.moment))
          throw new Error(
            `${name(p)}: the presenter's pictures are not where the browser looks for them (public/${hosts[p.moment].dir})`,
          );
        await takeLock(); // held for one piece at a time, so others get their turn
        const start = Date.now();
        const raw = join(tmp, `${p.id}.mp4`);
        await renderMedia({
          ...film.common,
          frameRange: [p.from, p.to - 1],
          outputLocation: raw,
          codec: 'h264',
          crf: 10,
          x264Preset: 'veryfast',
          pixelFormat: 'yuv420p',
          muted: true,
          imageFormat: 'jpeg',
          jpegQuality: 94,
          // every browser hands its pictures over as JPEG. Remotion's own would give finished pixels in the narrow range
          // instead: COLOURS would squeeze them a second time, white would turn grey
          disableSharedMemoryCapture: true,
          concurrency: Number(opt.concurrency ?? 3),
          scale: opt.half ? 0.5 : opt.uhd ? largeOf(plan) : 1,
          overwrite: true,
        });
        const part = join(folder, `${p.id}.part.mp4`);
        run('ffmpeg', ['-y', '-loglevel', 'error', '-i', raw, '-map', '0:v:0', '-vf', COLOURS, ...ENCODE, part]);
        rmSync(raw);
        const n = Number(
          JSON.parse(
            run('ffprobe', [
              '-v',
              'error',
              '-count_packets',
              '-select_streams',
              'v:0',
              '-show_entries',
              'stream=nb_read_packets',
              '-of',
              'json',
              part,
            ]),
          ).streams[0].nb_read_packets,
        );
        if (n !== p.to - p.from) throw new Error(`${name(p)}: ${n} frames, expected ${p.to - p.from}`);
        renameSync(part, file(p));
        freeLock();
        console.log(
          `${name(p)}: ${n} frames in ${((Date.now() - start) / 1000).toFixed(0)} s, ${(statSync(file(p)).size / 1e6).toFixed(1)} MB`,
        );
      }
    } finally {
      freeLock();
      await film?.close();
      rmSync(tmp, {recursive: true, force: true});
    }
  } else if (!opt.join) console.log('nothing has changed');
  if (opt.only) return 0;
  if (opt.excerpt) {
    // these scenes alone, in the film's order, with their stretch of the sound: something to look at before the whole film is drawn
    const part = pieces.filter((p) => [p.id, p.scene, p.moment].some((x) => words.includes(x)));
    if (!part.length) throw new Error('--excerpt needs scenes: render <film> <lang> hook shop --excerpt');
    if (part.some((p, i) => i && p.from !== part[i - 1].to))
      throw new Error('--excerpt: the scenes have to follow each other');
    const out = join(dir, 'out', `${plan.film}-${plan.lang}-${words.join('-')}${kind}.mp4`);
    mkdirSync(join(dir, 'out'), {recursive: true});
    const list = join(folder, 'excerpt.txt');
    writeFileSync(list, listOf(part, file));
    const {input, filter, what} = sound(plan, dir, opt.half);
    const [a, b] = [part[0].from / 30, part[part.length - 1].to / 30];
    run('ffmpeg', [
      '-y',
      '-loglevel',
      'error',
      '-f',
      'concat',
      '-safe',
      '0',
      '-i',
      list,
      ...input,
      '-map',
      '0:v:0',
      '-map',
      '1:a:0',
      '-c:v',
      'copy',
      '-af',
      `${filter},apad=whole_dur=${b.toFixed(4)},atrim=${a.toFixed(6)}:${b.toFixed(6)},asetpts=PTS-STARTPTS`,
      '-c:a',
      'aac',
      '-b:a',
      '256k',
      '-ar',
      '48000',
      '-ac',
      '2',
      '-video_track_timescale',
      '15360',
      '-movflags',
      '+faststart',
      out,
    ]);
    rmSync(list);
    console.log(`${(b - a).toFixed(1)} s with ${what}: ${out}`);
    return 0;
  }
  const none = pieces.filter((p) => !ready(p));
  if (none.length) return console.log(`not joined, still to render: ${none.map(name).join(', ')}`) ?? 0;
  const out = opt.out ?? join(dir, 'out', `${plan.film}-${plan.lang}${kind}.mp4`);
  mkdirSync(join(dir, 'out'), {recursive: true});
  const list = join(folder, 'list.txt');
  writeFileSync(list, listOf(pieces, file));
  const {input, filter, what} = sound(plan, dir, opt.half);
  const seconds = (plan.frames / 30).toFixed(6);
  run('ffmpeg', [
    '-y',
    '-loglevel',
    'error',
    '-f',
    'concat',
    '-safe',
    '0',
    '-i',
    list,
    ...input,
    '-map',
    '0:v:0',
    '-map',
    '1:a:0',
    '-c:v',
    'copy',
    '-af',
    `${filter},apad=whole_dur=${seconds},atrim=0:${seconds}`,
    '-c:a',
    'aac',
    '-b:a',
    '256k',
    '-ar',
    '48000',
    '-ac',
    '2',
    '-video_track_timescale',
    '15360',
    '-movflags',
    '+faststart',
    `${out}.part.mp4`,
  ]);
  renameSync(`${out}.part.mp4`, out);
  rmSync(list);
  // pieces of older versions
  const keep = new Set(pieces.map(file));
  for (const f of readdirSync(folder)) if (f.endsWith('.mp4') && !keep.has(join(folder, f))) rmSync(join(folder, f));
  console.log(`joined ${pieces.length} pieces with ${what}: ${out}`);
  if (opt.half) return 0;
  return verify(plan, opt);
}
/** The gate on the finished film: render/verify.py. */
export function verify(plan, opt) {
  const dir = langDir(plan.film, plan.lang);
  const out = opt.out ?? join(dir, 'out', `${plan.film}-${plan.lang}${opt.uhd ? '-uhd' : ''}.mp4`);
  if (!existsSync(out)) throw new Error(`there is no ${out} yet: kit.mjs render ${plan.film} ${plan.lang}`);
  const v = spawnSync(
    PYTHON,
    [
      join(KIT, 'render/verify.py'),
      out,
      join(dir, 'plan.json'),
      ...(opt.uhd ? ['--uhd'] : []),
      ...(opt.sheets ? ['--sheets'] : []),
    ],
    {encoding: 'utf8'},
  );
  console.log((v.stdout + v.stderr).trim());
  return v.status;
}
