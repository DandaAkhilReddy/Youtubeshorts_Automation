// Makes the example film from nothing:   npm run news -- example [en|te|all] [--fast]
//   1. draws its material by code (draw.py), where a film of yours has real videos and photographs with their sources
//   2. brings it in with the same tool as real material (kit/real/import.py): true labels, a source line, a quiet ground
//   3. plans the film: without a recorded voice every time comes from the text. Its last sentence, the cards with your accounts and
//      the way back into picture 0 come from the tool that makes them for every film (tools/last_line.py)
//   4. draws the presenter's pictures for that plan and lays them in where your own face will be
//   5. renders, mixes music and effects, and checks the finished file
// It goes on where it stopped: a second call only makes what is missing. --fast: half the size, for a first look.
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync} from 'node:fs';
import {join, relative} from 'node:path';
import {CONFIG, KIT, NEWS, python, ROOT, shop} from '../tools/where.mjs';

const HERE = join(NEWS, 'example');
const HOME = shop('example');
const DATA = join(HOME, 'data');
const env = {...process.env, KIT_CONFIG: join(HOME, 'kit.local.json'), KIT_QUIET: '1'};
const args = process.argv.slice(2);
const fast = args.includes('--fast');
const asked = args.filter((a) => !a.startsWith('--'));
const langs = !asked.length ? ['en'] : asked.includes('all') ? ['en', 'te'] : asked;
if (langs.some((l) => !['en', 'te'].includes(l))) {
  console.error('npm run news -- example [en|te|all] [--fast]');
  process.exit(1);
}
const start = Date.now();
const step = (text) => console.log(`${`${Math.round((Date.now() - start) / 1000)} s`.padStart(6)}  ${text}`);
/** Runs a program quietly; when it fails, what it said is shown. */
const run = (cmd, list, {show = false} = {}) => {
  const r = spawnSync(cmd, list, {
    encoding: 'utf8',
    cwd: ROOT,
    env,
    stdio: show ? 'inherit' : 'pipe',
    maxBuffer: 1 << 26,
  });
  if (r.error || r.status !== 0) {
    if (!show)
      console.error(
        `${r.stdout ?? ''}${r.stderr ?? ''}${r.error ? r.error.message : ''}`.trim().split('\n').slice(-20).join('\n'),
      );
    console.error('\nThe example stopped here. Is everything installed? npm run news -- doctor');
    process.exit(1);
  }
  return r.stdout;
};
const kit = (...list) => run(process.execPath, [join(KIT, 'kit.mjs'), ...list]);
const fresh = (made, from) =>
  existsSync(made) && statSync(made).mtimeMs >= Math.max(...from.map((f) => statSync(f).mtimeMs));

const ready = spawnSync(python(), ['-c', 'import numpy, scipy, cv2, PIL'], {encoding: 'utf8'});
if (ready.error || ready.status) {
  console.error('Not everything is installed yet. First: npm run news -- setup');
  process.exit(1);
}

// the names in the film are those of news/config.json, else placeholders
const name = CONFIG.watermark || 'yourname';
const film = JSON.parse(readFileSync(join(HERE, 'film.json'), 'utf8'));
mkdirSync(join(DATA, 'example'), {recursive: true});
// the kit writes the settings of the workshop with its first command
kit('photos', '--build');
writeFileSync(join(DATA, 'example/film.json'), `${JSON.stringify(film, null, 1)}\n`);
const lastLine = () => run(python(), ['-B', join(NEWS, 'tools/last_line.py'), 'example', '--shop', 'example']);
lastLine(); // the words and the cards; the loop is set as soon as the words have their times

const material = join(HOME, 'material');
const wanted = ['sun.mp4', 'orbit.mp4', 'ways.mp4', 'dark.mp4'].map((f) => join(material, f));
if (!wanted.every((f) => fresh(f, [join(HERE, 'draw.py')]))) {
  step('drawing the material: the Sun, the Earth, the way to the Sun, the last light (a minute)');
  run(python(), ['-B', join(HERE, 'draw.py'), 'material', material]);
}
writeFileSync(
  join(material, 'material.json'),
  readFileSync(join(HERE, 'material.json'), 'utf8').replaceAll('SOURCE', name),
);
step('bringing it into the kit, with its labels and sources');
run(python(), ['-B', join(KIT, 'real/import.py'), material]);
for (const lang of langs) {
  const dir = join(DATA, 'example', lang);
  step(`planning the film (${lang}): every cut lies on a word`);
  kit('words', 'example', lang);
  lastLine();
  kit('plan', 'example', lang);
  const plan = JSON.parse(readFileSync(join(dir, 'plan.json'), 'utf8'));
  const drawn = join(dir, 'host/drawn.json');
  // the figure is drawn anew only when the words, the moments or its own program have changed
  const mark = createHash('sha256')
    .update(JSON.stringify(plan.moments.map((m) => [m.id, m.from, m.frames])))
    .update(readFileSync(join(dir, 'words.json')))
    .update(readFileSync(join(HERE, 'draw.py')))
    .digest('hex');
  if (!existsSync(drawn) || readFileSync(drawn, 'utf8') !== mark) {
    step('drawing the presenter: a figure whose mouth follows the words');
    rmSync(join(dir, 'host'), {recursive: true, force: true});
    run(python(), [
      '-B',
      join(HERE, 'draw.py'),
      'presenter',
      join(dir, 'plan.json'),
      join(dir, 'words.json'),
      join(dir, 'host'),
    ]);
    writeFileSync(drawn, mark);
  }
  step(`drawing ${plan.frames} pictures and joining them (the longest part)`);
  run(
    process.execPath,
    [
      join(KIT, 'kit.mjs'),
      'render',
      'example',
      lang,
      '--concurrency',
      process.env.NEWS_TABS ?? '2',
      ...(fast ? ['--half'] : []),
    ],
    {show: true},
  );
  const out = join(HOME, 'out', `example-${lang}${fast ? '-half' : ''}.mp4`);
  mkdirSync(join(HOME, 'out'), {recursive: true});
  copyFileSync(join(dir, 'out', `example-${lang}${fast ? '-half' : ''}.mp4`), out);
  step(`finished: ${relative(ROOT, out).startsWith('..') ? out : relative(ROOT, out)}`);
}
console.log(`
${fast ? 'Half the size and without sound: that is what --fast is for. Without it: full size, music and effects' : 'There is no voice in it yet: only music and effects'}. How it is built: news/example/film.json (one line for each picture).
Change a word there and call this again: only what changed is drawn.${langs.length < 2 ? ' The same film in Telugu: npm run news -- example te' : ''}`);
