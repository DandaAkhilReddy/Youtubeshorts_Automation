// The full video of a day: one plan (1920 x 1080) made from the plans of its Shorts, with chapters and the end screen.
//   node render/wide.mjs plan|stills|clip <day file> <en|te> [what ...] [--out dir] [--scale 1]
import {renderMedia, renderStill} from '@remotion/renderer';
import {mkdirSync, writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {args, config, core, json, open} from './lib.mjs';
import {fullPlan} from './full.mjs';
import {hostsOf} from './host.mjs';

const {opt, words} = args(process.argv.slice(2), ['bare', 'nohost', 'zones', 'list']);
const [command, name, lang, ...what] = words;
const {plan} = await fullPlan(name, lang); // render/full.mjs: the day file <data>/<name>/day.json
const {hosts} = hostsOf(plan);
const k = await core();
// `views <file>`: writes down how every shot stands; `stills ... all --since <file>` draws only the ones that stand differently now
const stands = Object.fromEntries(
  plan.shots.map((s) => [
    s.id,
    JSON.stringify([s.plate, s.view, s.viewFrom, s.moment && k.sideOf(plan, s.moment), s.from, s.to]),
  ]),
);
if (command === 'views') writeFileSync(what[0], JSON.stringify(stands));
else if (command === 'why') {
  for (const w of what) {
    const s = plan.shots.find((x) => x.id === w);
    console.log(
      w,
      s.plate,
      JSON.stringify(s.crop),
      s.from,
      s.to,
      s.moment ? k.sideOf(plan, s.moment) : '',
      '\n ',
      JSON.stringify(k.viewOf(plan, s)),
      '\n  drawn',
      JSON.stringify(s.view),
      JSON.stringify(k.seenIn(plan, s, s.view)),
      s.viewFrom ? `\n  from ${JSON.stringify(s.viewFrom)}` : '',
      '\n  lines on the stage',
      k
        .textsIn(plan, s)
        .map(([n, b]) => `${n} ${b.map(Math.round)}`)
        .join(' | '),
    );
  }
} else if (command === 'plan') {
  console.log(
    `${plan.frames} frames, ${(plan.frames / 30 / 60).toFixed(2)} min, ${plan.shots.length} shots, ${plan.moments.length} moments`,
  );
  for (const p of plan.problems) console.log(`PROBLEM ${p}`);
  for (const n of plan.notes) console.log(n);
  console.log(
    `enlarged: ${[1, 1.35, 1.6, 1.75, 2, 9]
      .map((m, i, a) => (i ? `to ${m}: ${plan.shots.filter((x) => x.view.s <= m && x.view.s > a[i - 1]).length}` : ''))
      .filter(Boolean)
      .join(', ')}`,
  );
  const moves = plan.shots.filter((x) => x.viewFrom);
  console.log(
    `closer shots: ${moves.length}, of them the camera stays in ${moves.filter((x) => Math.abs(x.view.s - x.viewFrom.s) < 1e-6 && Math.hypot(x.view.at[0] - x.view.focus[0] * x.view.s - x.viewFrom.at[0] + x.viewFrom.focus[0] * x.viewFrom.s, x.view.at[1] - x.view.focus[1] * x.view.s - x.viewFrom.at[1] + x.viewFrom.focus[1] * x.viewFrom.s) < 1).length}`,
  );
  console.log(`the presenter: ${plan.moments.map((m) => `${m.id} ${m.side}`).join(', ')}`);
  const doubts = k.doubtsOf(plan);
  console.log(`to look at: ${doubts.length}`);
  for (const d of doubts) console.log(`  ${d.id} ${d.plate}: ${d.why.join('; ')}`);
} else {
  const film = await open(plan, plan.shots, {hosts, captions: !opt.bare, host: !opt.nohost, zones: !!opt.zones});
  const dir = opt.out ?? join(config.work, 'out');
  mkdirSync(dir, {recursive: true});
  try {
    if (command === 'stills') {
      const list = what.flatMap((w) =>
        w === 'all'
          ? plan.shots
              .filter((s) => !opt.since || json(opt.since)[s.id] !== stands[s.id])
              .map((s) => `${Math.floor(s.from + 0.7 * (s.to - s.from))}`)
          : [w],
      );
      const nth = (opt.part ?? '1/1').split('/').map(Number); // --part 2/4: the second quarter of the list
      for (const w of list.slice(
        Math.floor(((nth[0] - 1) * list.length) / nth[1]),
        Math.floor((nth[0] * list.length) / nth[1]),
      )) {
        // shot, shot+12 (frames after its cut), shot-3 (from its end), or a frame
        const m = w.match(/^(\d\.[\w.]+?)(?:([+-])(\d+))?$/);
        const s = m && plan.shots.find((x) => x.id === m[1]);
        if (!s && !/^\d+$/.test(w)) {
          console.log(`no ${w}`);
          continue;
        }
        const f = s
          ? m[2] === '+'
            ? s.from + Number(m[3])
            : m[2] === '-'
              ? s.to - Number(m[3])
              : Math.floor((s.from + s.to) / 2)
          : Number(w);
        const at = plan.shots.find((x) => f >= x.from && f < x.to);
        try {
          await renderStill({
            ...film.common,
            frame: f,
            output: join(dir, `f${String(f).padStart(5, '0')}-${at.id}.jpg`),
            imageFormat: 'jpeg',
            jpegQuality: 92,
            scale: Number(opt.scale ?? 1),
          });
        } catch (e) {
          console.log(`${w}: ${String(e.message).split('\n')[0]}`);
        }
      }
    }
    if (command === 'clip')
      await renderMedia({
        ...film.common,
        codec: 'h264',
        crf: 23,
        muted: true,
        concurrency: 2,
        frameRange: what.map(Number),
        outputLocation: join(dir, `${opt.name ?? 'clip'}.mp4`),
        scale: Number(opt.scale ?? 2 / 3),
        x264Preset: 'medium',
        imageFormat: 'jpeg',
        jpegQuality: 88,
        disableSharedMemoryCapture: true, // the same picture with every browser (render.mjs)
      });
  } finally {
    await film.close();
  }
}
process.exit(0);
