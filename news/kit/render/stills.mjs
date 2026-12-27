// kit.mjs stills <film> <en|te> <what...>   stills and a contact sheet
import {renderStill} from '@remotion/renderer';
import {execFileSync} from 'node:child_process';
import {mkdirSync, rmSync} from 'node:fs';
import {join} from 'node:path';
import {framesOf, inTurns, KIT, langDir, open, pad, PYTHON, shotAt} from './lib.mjs';

export async function stills(plan, words, opt) {
  if (!words.length)
    throw new Error('say what to draw: a shot (shop.2), a scene (shop), a moment (M3), frames (0-90/5), all');
  const frames = framesOf(plan, words, opt.three);
  const dir = opt.out ?? join(langDir(plan.film, plan.lang), 'out/stills', words.join('_').replaceAll(/[^\w.-]/g, '.'));
  rmSync(dir, {recursive: true, force: true});
  mkdirSync(dir, {recursive: true});
  console.log(`${frames.length} stills of ${plan.film} ${plan.lang}: preparing the browser and the pictures ...`);
  const film = await open(
    plan,
    frames.map((f) => shotAt(plan, f)),
    {captions: !opt.bare, host: !opt.nohost, zones: Boolean(opt.zones)},
  );
  const start = Date.now();
  let [bad, done] = [0, 0];
  try {
    await inTurns(frames, async (frame) => {
      try {
        await renderStill({
          ...film.common,
          frame,
          output: join(dir, `f${pad(frame, plan.frames)}-${shotAt(plan, frame).id}.jpg`),
          imageFormat: 'jpeg',
          jpegQuality: 90,
          scale: Number(opt.scale ?? 0.5),
        });
      } catch (e) {
        bad += 1;
        console.log(`shot ${shotAt(plan, frame).id} f${frame} cannot be drawn: ${String(e.message).split('\n')[0]}`);
      }
      done += 1;
      if (done % 25 === 0 && done < frames.length)
        console.log(`${done} of ${frames.length} stills, ${((Date.now() - start) / 1000).toFixed(0)} s`);
    });
  } finally {
    await film.close();
  }
  console.log(`${frames.length - bad} stills in ${((Date.now() - start) / 1000).toFixed(0)} s: ${dir}`);
  if (frames.length > bad)
    console.log(
      execFileSync(
        PYTHON,
        [
          join(KIT, 'render/sheet.py'),
          dir,
          String(opt.cols ?? (plan.format === 'wide' ? 5 : 8)),
          ...(plan.format === 'wide' ? ['384'] : []),
        ],
        {encoding: 'utf8'},
      ).trim(),
    );
  return bad;
}
