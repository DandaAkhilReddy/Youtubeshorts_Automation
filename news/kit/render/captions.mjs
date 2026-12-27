// kit.mjs captions <film> <en|te>   every caption as it stands in the film, large, on sheets, each measured in the browser:
//   the ink of every word inside the band and inside its pill, no word wider than planned. Needs the narration only, no shots.
//   --presenter  on their chest   --every 3  only every third   --out <folder>
import {renderStill} from '@remotion/renderer';
import {execFileSync} from 'node:child_process';
import {mkdirSync, rmSync, writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {core, dayFile, KIT, langDir, makePlan, open, pad, PYTHON, readFilm, readWords} from './lib.mjs';

export async function captions(film, lang, opt) {
  // the full video has its captions in its plan, cut again for the wide line
  const full = dayFile(film) ? await makePlan(film, lang) : null;
  const [data, words] = full ? [full, full] : [readFilm(film), await readWords(film, lang)];
  const cut = full
    ? {cards: full.cards, problems: []}
    : (await core()).captionCards(words.words, data.captions?.[lang], words.frames, lang);
  const plan = {
    ...(full ? {format: full.format} : {}),
    film,
    lang,
    frames: words.frames,
    gold: data.gold ?? '',
    shots: [],
    moments: [],
    cards: cut.cards,
  };
  const dir = opt.out ?? join(langDir(film, lang), `out/captions${opt.presenter ? '-presenter' : ''}`);
  rmSync(dir, {recursive: true, force: true});
  mkdirSync(dir, {recursive: true});
  const cards = plan.cards.filter((_, i) => i % Number(opt.every ?? 1) === 0);
  if (!cards.length) throw new Error('no captions: the plan has none');
  const run = await open(plan, [], {captionsOnly: true, presenter: Boolean(opt.presenter)});
  const rows = [];
  const problems = [...cut.problems];
  try {
    for (const [i, card] of cards.entries()) {
      // each time another word is lit
      const word = card.tokens[i % card.tokens.length];
      const frame = Math.max(card.from, Math.min(card.to - 1, word.frame + 4));
      let got = null;
      await renderStill({
        ...run.common,
        frame,
        output: join(dir, `f${pad(frame, full?.frames)}-${i}.jpg`),
        imageFormat: 'jpeg',
        jpegQuality: 92,
        onBrowserLog: ({text}) => {
          if (text.startsWith('CAPTION ')) got = JSON.parse(text.slice(8));
        },
      });
      if (!got) {
        problems.push(`f${frame} "${card.text}" was not drawn`);
        continue;
      }
      rows.push(got);
      problems.push(...got.problems.map((p) => `f${frame} "${card.text}": ${p}`));
    }
  } finally {
    await run.close();
  }
  writeFileSync(join(dir, 'measured.json'), JSON.stringify(rows, null, 1));
  console.log(
    execFileSync(
      PYTHON,
      [join(KIT, 'render/caption-sheet.py'), dir, full ? 'wide' : opt.presenter ? 'presenter' : 'film'],
      {encoding: 'utf8'},
    ).trim(),
  );
  problems.forEach((p) => console.log(`PROBLEM ${p}`));
  const [size, long] = [cards.map((c) => c.size), cards.map((c) => c.to - c.from)];
  console.log(
    `${cards.length} captions, ${Math.min(...size)} to ${Math.max(...size)} px, on screen ${Math.min(...long)} to ${Math.max(...long)} frames; ${problems.length} problems`,
  );
  return problems.length;
}
