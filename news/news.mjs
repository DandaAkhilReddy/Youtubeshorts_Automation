#!/usr/bin/env node
// One command for everything in news/:   npm run news -- <command> ...        (or: node news/news.mjs <command> ...)
//   npm run news -- help        lists the commands
//   npm run news -- setup       once after cloning: looks for what is needed and makes the Python environment
//   npm run news -- example     a small finished film, free and without any account
// Every command is only a thin call of one tool, with the right Python and the right settings; "help <command>" prints that
// tool's own description. A film is found by its name: news/work/films.json says in which workshop it lies.
// Nothing here spends money by itself. Tools that do (voice, graphics cards, rented computers) say what they cost and wait for --go.
import {spawnSync} from 'node:child_process';
import {existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync} from 'node:fs';
import {dirname, join, relative, resolve} from 'node:path';
import {CLIPS, CONFIG, DAYS, FILMS, KIT, LANGUAGES, NEWS, python, ROOT, shop, WORK} from './tools/where.mjs';

const mac = process.platform === 'darwin';
const short = (p) => (p.startsWith(ROOT) ? relative(ROOT, p) : p);
/** Runs a program in the repository's folder with everything it says on the screen. Gives its exit code. */
const run = (cmd, list, env = {}) => {
  const r = spawnSync(cmd, list, {stdio: 'inherit', cwd: ROOT, env: {...process.env, ...env}});
  if (r.error?.code === 'ENOENT') {
    console.error(`"${cmd}" is not installed: npm run news -- doctor`);
    return 1;
  }
  return r.status ?? 1;
};
const ask = (cmd, list, input) => {
  const r = spawnSync(cmd, list, {encoding: 'utf8', input, cwd: ROOT});
  return r.error || r.status !== 0 ? null : `${r.stdout}${r.stderr}`.trim();
};

// ---------------------------------------------------------------- what has to be on the computer

const PACKAGES = {numpy: 'numpy', scipy: 'scipy', PIL: 'pillow', cv2: 'opencv-python-headless'};
const install = (linux, brew) =>
  mac
    ? `brew install ${brew}`
    : `sudo apt install ${linux}   (Debian, Ubuntu, WSL; other Linux: the package of the same name)`;
/** Every check: [name, null when all is well or what to do, what was found]. */
async function checks() {
  const out = [];
  const say = (name, found, fix) => out.push({name, found, fix: found ? null : fix});
  // 22.12: the lowest that every package here accepts, and the first line of Node with a WebSocket of its own (kit/real/page.mjs)
  const [major, minor] = process.versions.node.split('.').map(Number);
  say(
    'Node',
    (major > 22 || (major === 22 && minor >= 12)) && process.versions.node,
    `version ${process.versions.node} is too old, 22.12 or newer is needed: https://nodejs.org`,
  );
  say('packages of this repository', existsSync(join(ROOT, 'node_modules/remotion')) && 'node_modules', 'npm install');
  const encoders = ask('ffmpeg', ['-hide_banner', '-encoders']);
  say(
    'ffmpeg',
    encoders?.includes('libx264') && ask('ffmpeg', ['-version'])?.split(' ')[2],
    encoders
      ? `your ffmpeg cannot write H.264 (libx264): ${install('ffmpeg', 'ffmpeg')}`
      : `cuts and joins every film: ${install('ffmpeg', 'ffmpeg')}`,
  );
  say('ffprobe', ask('ffprobe', ['-version'])?.split(' ')[2], install('ffmpeg', 'ffmpeg'));
  const py = python();
  const version = ask(py, ['-c', 'import sys; print("%d.%d" % sys.version_info[:2])']);
  const good = version && (Number(version.split('.')[0]) > 3 || Number(version.split('.')[1]) >= 11);
  say(
    'Python',
    good && `${version} (${short(py)})`,
    version
      ? `version ${version} is too old, 3.11 or newer is needed: ${install('python3.11 python3.11-venv', 'python@3.12')}, then npm run news -- setup`
      : install('python3 python3-venv', 'python@3.12'),
  );
  if (good) {
    const lost = Object.entries(PACKAGES)
      .filter(([m]) => ask(py, ['-c', `import ${m}`]) === null)
      .map(([, p]) => p);
    say(
      'Python packages',
      !lost.length && Object.values(PACKAGES).join(', '),
      `${lost.join(', ')}: npm run news -- setup`,
    );
  }
  if (existsSync(join(ROOT, 'node_modules/remotion'))) {
    const {config} = await import('./kit/render/config.mjs').catch((e) => ({config: {fault: e.message}}));
    // Remotion's own is looked for without fetching it
    const own = config.browser || readFetched();
    say(
      'browser that draws',
      own && short(own),
      config.fault ?? 'Remotion fetches its own (about 150 MB): npm run news -- setup',
    );
  }
  return out;
}
/** Remotion's own headless Chrome, when it has been fetched already (it lies in node_modules). */
function readFetched() {
  const home = join(ROOT, 'node_modules/.remotion/chrome-headless-shell');
  if (!existsSync(home)) return null;
  const files = readdirSync(home, {recursive: true}).map((f) => join(home, String(f)));
  return (
    files.find((f) => /(^|[\\/])(chrome-headless-shell|headless_shell)(\.exe)?$/.test(f) && statSync(f).isFile()) ??
    null
  );
}
async function doctor() {
  const list = await checks();
  for (const c of list) console.log(c.fix ? `  MISSING  ${c.name}: ${c.fix}` : `  ok       ${c.name}: ${c.found}`);
  const own = existsSync(join(NEWS, 'config.json'));
  console.log(
    own
      ? '  ok       your settings: news/config.json'
      : '  later    your names and accounts: copy news/config.example.json to news/config.json (the example works without it)',
  );
  // what only some steps need: never "missing", the example and most of the way work without it
  const voices = Object.values(CONFIG.voices ?? {}).some((v) => v && v !== 'ELEVENLABS_VOICE_ID');
  const later = (good, name, found, fix) =>
    console.log(good ? `  ok       ${name}: ${found}` : `  later    ${name}: ${fix}`);
  later(
    existsSync(join(ROOT, 'node_modules/playwright-core')) || existsSync(join(ROOT, 'node_modules/playwright')),
    'posts of X as material ("post")',
    'playwright-core',
    'npm install, once more: it brings the package playwright-core',
  );
  later(
    existsSync(join(WORK, 'fonts/anton-latin-400-normal.woff2')),
    'the giant letters of the effects',
    'the fonts Anton and Archivo Black',
    'npm run news -- vfx fetch fonts. Without them other letters are used',
  );
  later(
    existsSync(join(WORK, 'sounds/samples.json')),
    'the recorded sounds',
    'news/work/sounds',
    'npm run news -- sounds. Without them calculated ones stand in',
  );
  later(
    process.env.ELEVENLABS_API_KEY && voices,
    'the voice',
    'ELEVENLABS_API_KEY is set, "voices" is filled in',
    'needs the environment variable ELEVENLABS_API_KEY and "voices" in news/config.json. Without: record --pretend, a free trial voice',
  );
  later(
    existsSync(join(WORK, 'models/lips.onnx')) && ask(python(), ['-c', 'import mediapipe, onnxruntime']) !== null,
    'tools for your own face',
    'packages and small models',
    'npm run news -- setup face',
  );
  later(
    CONFIG.cloud?.azure?.group && ask('az', ['version']) !== null,
    'rented computers and graphics cards',
    'the az tool, a group in news/config.json (npm run news -- cloud check asks Azure)',
    'news/cloud/README.md (not needed when you have a computer with a big graphics card, or rent one by hand)',
  );
  const missing = list.filter((c) => c.fix).length;
  console.log(
    missing
      ? `\n${missing} thing${missing > 1 ? 's' : ''} missing.`
      : '\nEverything is there. Try: npm run news -- example',
  );
  return missing ? 1 : 0;
}

/**
 * The Python environment and the browser; everything else a person installs. "setup face" adds what your own presenter and the
 * checks of lips, covers and written words need: more packages (about 700 MB) and the small models (460 MB). Free too.
 */
async function setup([more]) {
  if (more && more !== 'face') {
    console.error('npm run news -- setup          or          npm run news -- setup face');
    return 1;
  }
  const lists = ['requirements.txt', ...(more ? ['tools/requirements-finish.txt', 'presenter/requirements.txt'] : [])];
  const wanted = lists.flatMap((f) => ['-r', join(NEWS, f)]);
  const venv = join(WORK, 'venv');
  const own = CONFIG.programs?.python || process.env.NEWS_PYTHON;
  let bad = 0;
  if (own)
    console.log(
      `Your settings name a Python of your own (${own}); its packages are yours to install: ${own} -m pip install ${lists.map((f) => `-r news/${f}`).join(' ')}`,
    );
  else {
    const enough = (p) => ask(p, ['-c', 'import sys; sys.exit(sys.version_info < (3, 11))']) !== null;
    const base = ['python3', 'python3.14', 'python3.13', 'python3.12', 'python3.11'].find(enough);
    if (!base) console.log('Python 3.11 or newer is missing; what to install stands below.');
    else {
      mkdirSync(WORK, {recursive: true});
      // one that an older Python made is made again
      const there = enough(join(venv, 'bin/python'));
      if (!there) console.log(`making a Python environment: ${short(venv)}`);
      if (!there && run(base, ['-m', 'venv', '--clear', venv]))
        console.log(`Python cannot make environments here: ${install('python3-venv', 'python@3.12')}`);
      else if (
        run(join(venv, 'bin/python'), ['-m', 'pip', 'install', '-q', '--disable-pip-version-check', ...wanted])
      ) {
        console.log('The packages could not be installed (see above). Is there internet?');
        bad = 1;
      }
    }
  }
  if (existsSync(join(ROOT, 'node_modules/remotion'))) {
    const {browserPath} = await import('./kit/render/browser.mjs');
    await browserPath().catch((e) => console.log(`The browser could not be fetched: ${e.message}`));
  }
  // the letters of the effects; without them others are used, so this is no reason to stop
  if (!bad && run(python(), ['-B', join(NEWS, 'vfx/fetch.py'), 'fonts']))
    console.log('Without these two fonts the effects use Anek Latin. Later: npm run news -- vfx fetch fonts');
  if (more && !bad) {
    console.log('the small models for face and lips, from their own places (460 MB, once) ...');
    bad = run('bash', [join(NEWS, 'presenter/lips/setup.sh')]);
  }
  console.log('');
  return (await doctor()) || bad;
}

// ---------------------------------------------------------------- films

/** The film kit for one workshop. A workshop is a folder of news/work with data/ and kit.local.json; a new name makes a new one. */
function kit([name, ...rest]) {
  if (!name || !rest.length || !/^[\w-]+$/.test(name)) {
    console.log(
      'npm run news -- kit <workshop> <command ...>\n  <workshop>  a folder of news/work, such as w1; a new name makes a new one, its films lie in news/work/<workshop>/data/<film>/film.json\n  e.g.        npm run news -- kit w1 plan my-film en\n',
    );
    return run(process.execPath, [join(KIT, 'kit.mjs'), 'help']) || 1;
  }
  return run(process.execPath, [join(KIT, 'kit.mjs'), ...rest], {KIT_CONFIG: join(shop(name), 'kit.local.json')});
}

/** The entry of a film in films.json; a film without one is looked for in the workshops. */
function filmOf(name) {
  const known = existsSync(FILMS) ? (JSON.parse(readFileSync(FILMS, 'utf8'))[name] ?? {}) : {};
  if (known.home) return known;
  const homes = existsSync(WORK)
    ? readdirSync(WORK).filter((d) => existsSync(join(WORK, d, 'data', name, 'film.json')))
    : [];
  return {...known, home: homes[0]};
}
/** A command of the kit for a film by its name: "plan my-film en"; without a language: every one of news/config.json. */
const film =
  (command) =>
  ([name, ...rest]) => {
    const languages = ['en', 'te'].includes(rest[0]) ? [rest.shift()] : LANGUAGES;
    const home = name && filmOf(name).home;
    if (!home) {
      console.error(
        name
          ? `There is no film "${name}" in a workshop yet: npm run news -- begin <workshop> <date>/${name}`
          : `npm run news -- ${command} <film> [en|te] ...`,
      );
      return 1;
    }
    return Math.max(...languages.map((lang) => kit([home, command, name, lang, ...rest])));
  };
const tool =
  (file, ...first) =>
  (rest) =>
    run(python(), ['-B', join(NEWS, file), ...first, ...rest]);
/** Two things have to be right: the text before it is recorded ("check <date>/<slug>") and the drawn film ("check <film> en"). */
const check = (rest) => {
  if (['en', 'te'].includes(rest[1])) return film('check')(rest);
  const words = tool('tools/verbatim.py')(rest.slice(0, 1));
  return tool('tools/whole.py', 'check')(rest) || words;
};
/** The real pieces of a story (its material.json) into its film, with labels and sources. */
const bring = ([name, ...rest]) => {
  const {home, date} = name ? filmOf(name) : {};
  const story = date && join(DAYS, date, name);
  if (!home || !story || !existsSync(join(story, 'material.json'))) {
    console.error(
      `npm run news -- bring <film> [ids ...]\nIt needs a film that is begun and ${story ? short(join(story, 'material.json')) : 'the list material.json in the folder of its story'} (news/team/orders/material.md says what stands in it).`,
    );
    return 1;
  }
  return run(
    python(),
    ['-I', '-B', join(KIT, 'real/import.py'), story, ...rest, '--film', name, '--data', join(shop(home), 'data')],
    {
      KIT_CONFIG: join(shop(home), 'kit.local.json'),
    },
  );
};
/** The satellite pictures of a film's maps, from their free sources. */
const maps = ([name, ...rest]) => {
  const home = name && filmOf(name).home;
  if (!home) return console.error('npm run news -- maps <film>') ?? 1;
  return run(python(), ['-B', join(KIT, 'maps/fetch.py'), join(shop(home), 'data'), name, ...rest], {
    KIT_CONFIG: join(shop(home), 'kit.local.json'),
  });
};
/**
 * A drawn figure whose mouth follows the voice, for every moment that has no real clip yet. host/drawn names the moments that are
 * only drawn; "make.py cut" takes a moment out of that list as soon as it lays a real clip, so the figure never comes over one.
 */
const figure = ([name, lang]) => {
  const home = name && filmOf(name).home;
  const here = home && join(shop(home), 'data', name, lang ?? '');
  if (!lang || !here || !existsSync(join(here, 'plan.json'))) {
    console.error('npm run news -- figure <film> <en|te>          (after "plan")');
    return 1;
  }
  const moments = JSON.parse(readFileSync(join(here, 'plan.json'), 'utf8')).moments.map((m) => m.id);
  if (!moments.length) {
    console.error(
      `The plan of ${name} has no presenter yet, so there is nothing to draw. Repair first what "plan" calls PROBLEM\n(npm run news -- plan ${name} ${lang}), then call this again.`,
    );
    return 1;
  }
  const host = join(here, 'host');
  const note = join(host, 'drawn');
  const drawn = existsSync(note) ? JSON.parse(readFileSync(note, 'utf8')) : [];
  const there = existsSync(join(host, 'host.json')) ? JSON.parse(readFileSync(join(host, 'host.json'), 'utf8')) : {};
  const real = Object.keys(there).filter((id) => !drawn.includes(id));
  if (real.length && moments.every((id) => real.includes(id))) {
    console.error(`${short(host)} holds clips of a real presenter: nothing was changed.`);
    return 1;
  }
  if (real.length) console.log(`real clips stay as they are: ${real.join(', ')}`);
  const fresh = moments.filter((id) => !real.includes(id));
  // also a folder that is only a link to a finished sentence: the link goes, the sentence stays
  for (const id of new Set([...drawn, ...fresh])) rmSync(join(host, id), {recursive: true, force: true});
  mkdirSync(host, {recursive: true});
  // first the note, then the pictures: what is broken off in between is a drawing too
  writeFileSync(note, JSON.stringify(fresh));
  const list = [join(here, 'plan.json'), join(here, 'words.json'), host, ...real];
  return run(python(), ['-B', join(NEWS, 'example/draw.py'), 'presenter', ...list]);
};
/** A work of the presenter may be called by <set>/<name>: it lies in news/work/clips. */
const works = (rest) =>
  rest.map((x) => {
    const [work, ...more] = x.split(':');
    const there = join(CLIPS, work);
    return !x.startsWith('-') && !existsSync(work) && existsSync(join(there, 'job.json'))
      ? [there, ...more].join(':')
      : x;
  });
/** "takes weak w1 robot2 <set>/<work>:<film>:<lang>": a new work without a folder is made beside the first old one. */
const takes = (rest) => {
  const all = works(rest);
  const [what, , fresh, old] = all;
  if (['weak', 'more'].includes(what) && fresh && old && !fresh.includes('/'))
    all[2] = join(dirname(resolve(old.split(':')[0])), fresh);
  return tool('presenter/takes.py')(all);
};
const CLOUD = {
  clips: 'fleet/fleet.py',
  draw: 'farm/farm.py',
  cut: 'cutfarm/cutfarm.py',
  bench: 'bench/bench.py',
  vm: 'vm/vm.py',
  money: 'money/guard.py',
};
const cloud = ([what, ...rest]) =>
  tool(`cloud/${CLOUD[what] ?? 'cloud.py'}`)(CLOUD[what] ? works(rest) : [what, ...rest].filter(Boolean));

/** "vfx" alone: its commands. A word behind it that is no command of its own ends here too. */
const vfx = ([word]) => {
  if (word) console.error(`There is no command "vfx ${word}".\n`);
  for (const [k, found] of Object.entries(COMMANDS)) if (k.startsWith('vfx ')) row(k, found);
  console.log('\nWhat an effect is, where it belongs and how it is made: news/vfx/README.md');
  return word ? 1 : 0;
};

/**
 * Every test under news/ (not in news/work): *.test.mjs with Node, test_*.py and *_test.py with Python. Two files at a time at
 * most, so that a laptop stays usable. A name picks files: "test kit", "test tools", "test presenter". Those of news/cloud
 * (Linux, some only for root, about 10 minutes) run only when they are asked for: "test cloud".
 */
function test(names) {
  const files = readdirSync(NEWS, {recursive: true})
    .map((f) => String(f).replaceAll('\\', '/'))
    .filter((f) => !/(^|\/)(work|node_modules|__pycache__)\//.test(f))
    .filter((f) => /(\.test\.mjs|(^|\/)test_[^/]*\.py|_test\.py)$/.test(f))
    .filter((f) => (names.length ? names.some((n) => f.includes(n)) : !f.startsWith('cloud/')))
    .sort();
  if (!files.length) {
    console.error('There is no such test.');
    return 1;
  }
  const failed = [];
  // The tests work in folders of their own, where there is no Python environment: they get the one that setup made.
  const env = {NEWS_PYTHON: python()};
  const js = files.filter((f) => f.endsWith('.mjs'));
  if (js.length && run(process.execPath, ['--test', '--test-concurrency=2', ...js.map((f) => join(NEWS, f))], env))
    failed.push('one of the *.test.mjs files (see above)');
  for (const f of files.filter((x) => x.endsWith('.py'))) {
    console.log(`\n${f}`);
    if (run(python(), ['-B', join(NEWS, f)], env)) failed.push(f);
  }
  console.log(failed.length ? `\nFAILED: ${failed.join(', ')}` : `\nAll ${files.length} test files are fine.`);
  return failed.length ? 1 : 0;
}

// [arguments, what it does, the call, the file whose description "help <command>" prints]
const T = (args, what, file, ...first) => [args, what, tool(file, ...first), file];
const COMMANDS = {
  BEGIN: null,
  setup: ['[face]', 'once: the Python packages and the browser. "face": also for your own presenter', setup],
  doctor: ['', 'looks whether everything is there, changes nothing', doctor],
  example: [
    '[en|te|all] [--fast]',
    'makes a small finished film: free, no account, some minutes',
    (rest) => run(process.execPath, [join(NEWS, 'example/build.mjs'), ...rest]),
    'example/build.mjs',
  ],
  'THE STORY (free; only record --go spends)': null,
  new: T('<date> <slug> --title "..." [--script text.txt]', 'the folder of a story', 'tools/new_story.py'),
  draft: T('<date>/<slug>', 'cuts script.txt into scenes with markers', 'tools/new_story.py', 'draft'),
  post: T('read <address> | <address> <folder> <nn-name>', 'a real public post of X as material', 'tools/xpost.py'),
  check: [
    '<date>/<slug>',
    'the text before it is recorded: word for word? markers, length, blocks, price',
    check,
    ['tools/verbatim.py', 'tools/whole.py'],
  ],
  record: T(
    '<date>/<slug> [--lang te] [--go | --pretend]',
    'the voice. Without --go only the price; --pretend: a free trial voice',
    'tools/record.py',
  ),
  pauses: T("<slug> <lang> [--want '{...}']", 'other pauses in a recorded voice', 'tools/pauses.py'),
  'THE FILM (free)': null,
  outfit: T('[<date> | --list]', 'what the presenter wears on a day', 'tools/outfit_of_day.py'),
  shop: T('<workshop> [--outfit blazer]', 'a workshop for the films of a day, such as w1', 'tools/new_workshop.py'),
  begin: T(
    '<workshop> <date>/<slug>',
    'from the voice to film.json, the words, the blocks, the clip orders',
    'tools/begin_film.py',
  ),
  bring: [
    '<film> [ids ...]',
    'the real videos, photographs and pages of material.json, with their sources',
    bring,
    'kit/real/import.py',
  ],
  maps: ['<film>', 'the satellite pictures of its maps', maps, 'kit/maps/fetch.py'],
  plan: ['<film> [en|te]', 'sets every picture, says in plain words what to change', film('plan')],
  stills: ['<film> [en|te] <all | scene | shot>', 'preview pictures on sheets', film('stills')],
  'check ': ['<film> <en|te>', 'measures the drawn pictures and names every fault', check],
  sounds: T(
    '[check | make]',
    'once: 28 sounds made of real recordings (public domain), for all films',
    'kit/audio/sounds/fetch.py',
  ),
  render: ['<film> [en|te] [--half]', 'the film in 1080 (--half: a fast look)', film('render')],
  kit: ['<workshop> <command ...>', 'everything else of the film kit ("kit w1 help"; news/kit/KIT.md)', kit],
  last: T(
    '<film> [--dry]',
    'the end: the finished last sentence, the cards, the loop into the first picture',
    'tools/last_line.py',
  ),
  measure: T(
    '<film> <lang>',
    'counts what can be counted: opening, real seconds, effects, end',
    'tools/finish_measure.py',
  ),
  'cut-words': T(
    '<film> <scene>.<marker> [--check]',
    'takes a spoken sentence out without a new recording',
    'tools/cut_words.py',
  ),
  'other-look': T(
    '<film> <new workshop>',
    'a film of the older look, to be made again over the whole screen',
    'tools/other_look.py',
  ),
  figure: [
    '<film> <en|te>',
    'a drawn presenter whose mouth follows the voice: free, when you have no face yet',
    figure,
    'example/draw.py',
  ],
  'EFFECTS OVER THE REAL PICTURES, when the ordinary cuts are good (free; news/vfx/README.md)': null,
  'vfx example': T('[en|te]', 'a clip of 8 seconds made only of effects: free, no account', 'vfx/example.py'),
  'vfx demo': T('[<move>] [--film]', 'the six finished moves, over pictures that a program draws', 'vfx/demo.py'),
  'vfx cuts': T('<film>', 'freezes where every shot begins and ends', 'vfx/run.py', 'cuts'),
  'vfx mattes': T('<film> <piece> [...]', 'cuts a person out: letters can stand behind them', 'vfx/mattes.py'),
  'vfx times': T('<film> <shot> [en|te]', 'every word and marker with its picture in the shot', 'vfx/run.py', 'times'),
  'vfx test': T(
    '<film> <shot> <en|te> [0,12,40]',
    'only these pictures, on sheets: the whole screen first',
    'vfx/run.py',
    'test',
  ),
  'vfx draw': T('<film> <shot> <en|te>', 'the whole shot, as a finished piece', 'vfx/run.py', 'draw'),
  'vfx keep': T(
    '<film> <shot> <en|te> 40-62',
    'after a small change: draw paints only these pictures again',
    'vfx/run.py',
    'keep',
  ),
  'vfx calm': T('<film> [<shot>] [en|te]', 'does calm() make something solid half transparent?', 'vfx/run.py', 'calm'),
  'vfx read': T('<film> [en|te]', 'does every small line stand long enough to be read?', 'vfx/run.py', 'read'),
  'vfx turns': T('<film> [en|te]', 'does the label change where the picture changes?', 'vfx/run.py', 'turns'),
  'vfx lay': T(
    '<film> [en|te] [--without <shot>]',
    'the finished pieces take the place of their shots',
    'vfx/lay.py',
    'lay',
  ),
  'vfx off': T('<film>', 'the ordinary cuts are back, to the last byte', 'vfx/lay.py', 'off'),
  'vfx status': T('<film>', 'what is laid in, what is ready', 'vfx/lay.py', 'status'),
  'vfx fetch': T('<fonts|modnet|rvm>', 'letters and nets of others, with their licences', 'vfx/fetch.py'),
  'YOUR OWN TALKING FACE (free here; the graphics card costs money)': null,
  face: T(
    'new <photo> ... | clothes <id> <photo> ...',
    'your presenter from a photograph, once',
    'presenter/character.py',
  ),
  order: [
    '<set>/<work> [...] <orders folder>',
    'one folder for the graphics card; says pieces, minutes, dollars',
    (rest) => tool('presenter/make.py', 'order')([...works(rest.slice(0, -1)), ...rest.slice(-1)]),
    'presenter/make.py',
  ],
  take: [
    '<clips folder> <set>/<work> [...]',
    'the finished clips back into their works',
    (rest) => tool('presenter/make.py', 'take')([...rest.slice(0, 1), ...works(rest.slice(1))]),
    'presenter/make.py',
  ],
  lay: [
    '<workshop> <set>/<work>:<film>:<lang>',
    'lips timed, closed, judged; cut out; laid into the film',
    (rest) => tool('presenter/works.py', 'film')(works(rest)),
    'presenter/works.py',
  ],
  look: T('<workshop> <film> <lang>', 'two pictures of every appearance', 'presenter/works.py', 'look'),
  takes: [
    '<weak|more|choose> ...',
    'weak clips once more with another seed, and the better one wins ("help takes")',
    takes,
    'presenter/takes.py',
  ],
  cloud: [
    '<check|running|down|cost> | <clips|draw|cut|bench|vm|money> ...',
    'rented computers; spends only with --go',
    cloud,
    'cloud/cloud.py',
  ],
  'THE FINISHED FILM (free)': null,
  subtitles: T('<film> <lang>', 'BEFORE drawing: are captions and spoken words the same?', 'tools/finish_subtitles.py'),
  finish: T(
    '<film> <lang> [--hd] [--tabs 2] [--no-lips]',
    'draws in 4K, joins, checks, 1080 copy, sheets',
    'tools/finish_film.py',
  ),
  watch: T('<film> <lang>', 'a picture for every caption and shot, with the words', 'tools/finish_watch.py'),
  lips: T('<film> <lang>', 'do the lips of the finished film come with the voice?', 'tools/finish_lips.py'),
  mouths: T('<film> <lang> <moment>', 'every picture of one sentence, the mouth large', 'tools/finish_mouths.py'),
  repair: T(
    '<what|back|keep|clear> <film> <lang>',
    'after a small change: only these pieces again',
    'tools/finish_repair.py',
  ),
  'other-ending': T(
    '<film> <lang> --ending <film>',
    'the same film with another last sentence',
    'tools/finish_ending.py',
  ),
  covers: T(
    '<out folder> <folder of cut-out pictures>',
    'faces for the covers out of your own clips',
    'tools/finish_cover_faces.py',
  ),
  deliver: T(
    '<film> <lang> | check [<date>]',
    'one tidy folder: news/work/finished/<date>/<lang>/',
    'tools/finish_deliver.py',
  ),
  HELP: null,
  team: [
    '<team> <arguments.json> [--full]',
    'prints the orders of a team of agents (news/team/README.md); starts nothing',
    (rest) => run(process.execPath, [join(NEWS, 'team/print.mjs'), ...rest]),
    'team/print.mjs',
  ],
  test: ['[name ...]', 'the tests of news/ (free, no network, some minutes)', test],
  help: ['[command]', 'this list, or the whole description of one command', help],
};
/** What stands at the top of a tool: the text in """ of a Python file, the first comment of a Node file. */
function describe(command) {
  const found = COMMANDS[command];
  if (!found) {
    console.error(`There is no command "${command}": npm run news -- help`);
    return 1;
  }
  console.log(`npm run news -- ${command} ${found[0]}\n    ${found[1]}\n`);
  if (!found[3])
    return ['plan', 'stills', 'render'].includes(command) ? run(process.execPath, [join(KIT, 'kit.mjs'), 'help']) : 0;
  for (const file of [found[3]].flat()) {
    const text = readFileSync(join(NEWS, file), 'utf8');
    const top = file.endsWith('.py')
      ? text.split('"""')[1]
      : text.match(/^(?:#!.*\n)?(\/\*\*[^]*?\*\/|(?:\/\/.*\n)+)/)[1].replace(/^(\/\*\*| \*\/| \* ?|\/\/ ?)/gm, '');
    console.log(`The tool behind it is news/${file}:\n\n${top.trim()}\n`);
  }
  return 0;
}
/** One line of the list. */
function row(k, found) {
  const left = `${k.trim()} ${found[0]}`.trim();
  console.log(left.length > 46 ? `  ${left}\n${' '.repeat(50)}${found[1]}` : `  ${left.padEnd(48)}${found[1]}`);
}
function help(words = []) {
  if (words[0] === 'vfx' && !words[1]) return vfx([]);
  if (words[0]) return describe(nameOf(words));
  console.log('npm run news -- <command>          the way of a film, from top to bottom');
  for (const [k, found] of Object.entries(COMMANDS))
    if (!found) console.log(`\n${k}`);
    else row(k, found);
  console.log(`
New here? setup, then example, then news/README.md. "help <command>" says everything about one of them.
Everything that is made lies in ${short(WORK)}. What a tool needs and spends stands in its description.`);
  return 0;
}

/** The command that these words begin with: "vfx lay" is one of two words, "check" one of one. */
const nameOf = (words) => {
  const two = words.slice(0, 2).join(' ');
  return COMMANDS[two]?.[2] && !two.endsWith(' ') ? two : (words[0] ?? 'help').replace(/^--/, '');
};
const words = process.argv.slice(2);
const command = nameOf(words);
const found = command === 'vfx' ? ['', '', vfx] : COMMANDS[command];
if (found) process.exitCode = (await found[2](words.slice(command.split(' ').length))) ?? 0;
else {
  console.error(`There is no command "${command}".\n`);
  help();
  process.exitCode = 1;
}
