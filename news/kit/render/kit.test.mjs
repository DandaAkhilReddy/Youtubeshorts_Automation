// node --test news/kit/render/kit.test.mjs   what a piece is drawn from, and what film.json may say. No browser.
import './test-workshop.mjs';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, utimesSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {test} from 'node:test';
import {captionFits, changedSince, wideFaults, wideOrder, wideSameness} from './check.mjs';
import {bigFaults, firstPicture, otherChannel, shortWords} from './faults.mjs';
import {
  codeOf,
  contentOf,
  core,
  diskFull,
  json,
  KIT,
  pad,
  photos,
  ownLines,
  photosOf,
  piecesOf,
  PYTHON,
  WORK,
} from './lib.mjs';
import {drawnFrom} from './print.mjs';
import {COLOURS, encode, largeOf, listOf} from './render.mjs';

const {
  planFilm,
  estimateWords,
  REGISTRY,
  unmarked,
  unseen,
  flight,
  eyeOf,
  project,
  kmBetween,
  sheetsFor,
  onward,
  trail,
  between,
} = await core();
const examples = readdirSync(join(KIT, 'examples')).map((f) => json(join(KIT, 'examples', f)));
const planOf = (film, lang = 'en') => planFilm(film, lang, estimateWords(film, lang), REGISTRY, photos);
const copy = (x) => JSON.parse(JSON.stringify(x)); // closer shots share their actions: here each gets its own
/** Every place in a value where a text, a number or a switch stands. */
const leaves = (v, path = []) =>
  v && typeof v === 'object' ? Object.entries(v).flatMap(([k, x]) => leaves(x, [...path, k])) : [path];

test('every field of every screen, every print and every argument of an action is in the fingerprint', () => {
  const seen = new Set();
  for (const film of examples) {
    const plan = planOf(film);
    for (const shot of plan.shots) {
      const print = JSON.stringify(drawnFrom(plan, shot.from, shot.to));
      for (const part of ['screens', 'print', 'extra', 'crop', 'acts'])
        for (const path of leaves(shot[part], [part])) {
          if (['frame'].includes(path.at(-1))) continue;
          // under a piece of our effects a sound is only heard
          if (part === 'acts' && shot.plate.includes('.vfx-') && shot.acts[path[1]].act === 'sound') continue;
          const other = copy(plan);
          const mine = other.shots.find((s) => s.id === shot.id);
          const at = path.slice(0, -1).reduce((o, k) => o[k], mine);
          const was = at[path.at(-1)];
          at[path.at(-1)] = typeof was === 'number' ? was + 1 : typeof was === 'boolean' ? !was : `${was}x`;
          assert.notEqual(
            JSON.stringify(drawnFrom(other, shot.from, shot.to)),
            print,
            `${film.film} ${shot.id} ${path.join('.')}`,
          );
        }
      for (const s of Object.values(shot.screens)) seen.add(s.app);
    }
  }
  assert.ok(seen.size >= 18, `only ${seen.size} screens have an example`);
});
test('a stretch that only moved in the film keeps its fingerprint', () => {
  for (const film of examples) {
    const plan = planOf(film);
    const other = copy(plan);
    for (const s of other.shots) {
      s.from += 100;
      s.to += 100;
      s.zero += 100;
      for (const a of s.acts) a.frame += 100;
    }
    for (const c of other.cards) {
      c.from += 100;
      c.to += 100;
      for (const t of c.tokens) t.frame += 100;
    }
    for (const m of other.moments) {
      m.from += 100;
      m.to += 100;
    }
    const first = plan.moments.some((m) => m.from === 0);
    if (!first)
      plan.shots.forEach((s, i) =>
        assert.deepEqual(drawnFrom(other, other.shots[i].from, other.shots[i].to), drawnFrom(plan, s.from, s.to)),
      );
  }
});

test('a file counts by what is in it: written again it is the same, one other byte is another', () => {
  const dir = mkdtempSync(join(WORK, 'test-'));
  try {
    const f = join(dir, 'a');
    writeFileSync(f, 'picture');
    const was = contentOf(f);
    writeFileSync(f, 'picture');
    utimesSync(f, 1, 1);
    assert.equal(contentOf(f), was);
    writeFileSync(f, 'pictura'); // as long as before, and with the old date
    utimesSync(f, 1, 1);
    assert.notEqual(contentOf(f), was);
    const shot = {use: 'laptop', plate: 'hands', screens: {}, extra: {}};
    assert.notEqual(photosOf([shot]), photosOf([shot], true));
    assert.ok(!photosOf([shot]).includes(String(Math.round(statSync(join(dir, 'a')).mtimeMs))));
  } finally {
    rmSync(dir, {recursive: true, force: true});
  }
  assert.match(diskFull({code: 'ENOSPC', message: 'x'}), /the disk is full/);
  assert.equal(diskFull(new Error('something else')), null);
});
test('what only measures is in the program but not in the name of a piece', () => {
  const text = readFileSync(join(KIT, 'video/Measure.tsx'), 'utf8');
  assert.ok(text.split('\n').filter((l) => l.endsWith('// +check')).length >= 2);
  const c = codeOf([{use: 'laptop', screens: {}}]);
  assert.notEqual(c.print, c.whole);
});
test('check --since: only the shots that are another picture', () => {
  const plan = planOf(good());
  assert.deepEqual(changedSince(plan, copy(plan), Date.now() + 1e6), []);
  const old = copy(plan);
  old.shots[1].screens.main.lines[0] = 'other';
  assert.deepEqual(changedSince(plan, old, Date.now() + 1e6), [plan.shots[1].id]);
  assert.equal(
    changedSince(plan, copy(plan), 0).length,
    plan.shots.length,
    'a picture file newer than that plan counts too',
  );
});
test('the caption that rides in with the presenter is where it should be; one that is really too low is not', () => {
  const [band, usual] = [
    [56, 1440, 936, 1584],
    [56, 1330, 936, 1490],
  ];
  assert.ok(captionFits([100, 1450, 900, 1580], band));
  assert.ok(!captionFits([100, 1950, 900, 2080], band));
  assert.ok(captionFits([100, 1950, 900, 2080], band, {goes: 500}));
  assert.ok(!captionFits([100, 1950, 900, 2080], band, {goes: 100}));
  assert.ok(captionFits([100, 1340, 900, 1480], band, {goes: 700, leaving: true, plain: usual}));
  assert.ok(!captionFits([20, 1950, 900, 2080], band, {goes: 500}), 'too far left is wrong on its way too');
});
test('the big line stays until its last word is said, and to the end of its sentence', () => {
  const w = (text, from, to, scene = 'a') => ({text, frame: from, start: from / 30, end: to / 30, scene});
  const words = [w('What', 0, 6), w('was', 6, 12), w('found?', 12, 30), w('Tell', 40, 50)];
  const plan = (to, rows = ['What', 'was', 'found?']) => ({
    lang: 'en',
    moments: [
      {id: 'M1', to, big: {rows: [rows.map((t) => ({text: t, frame: words.find((x) => x.text === t).frame}))]}},
    ],
  });
  assert.deepEqual(bigFaults(plan(38), words), []);
  assert.match(bigFaults(plan(20), words)[0], /before the voice has said its last word "found\?"/);
  assert.match(
    bigFaults(plan(24), [w('What', 0, 6), w('was', 6, 12), w('found?', 12, 16)])[0],
    /stands only 14 frames/,
  );
  assert.match(bigFaults(plan(38, ['What', 'was']), words)[0], /goes on with "found\?"/);
});
test('a word or a number that nobody can read in time is named, one that stays through the closer shot is not', () => {
  const plan = {
    lang: 'en',
    shots: [
      {
        id: 'a.1',
        from: 0,
        to: 30,
        zero: 0,
        extra: {},
        acts: [
          {act: 'name', text: 'LATE!', at: 0.7, frame: 21},
          {act: 'sound', name: 'pop', at: 0.9, frame: 27},
        ],
      },
      {
        id: 'a.2',
        from: 30,
        to: 60,
        zero: 30,
        extra: {count: {to: 99, what: 'x'}},
        acts: [{act: 'count', at: 0, frame: 30}],
      },
    ],
  };
  const got = shortWords(plan);
  assert.equal(got.length, 2);
  assert.match(got[0], /"LATE!" \(name\) stands only 9 frames/);
  assert.match(got[1], /"99" \(count\)/);
  plan.shots[1].zero = 0;
  assert.equal(shortWords(plan).length, 1);
});
test('the channel of the other language is found in words, source lines and pages that were read', () => {
  const channel = {
    en: {title: 'Your Channel', handle: '@yourchannel'},
    te: {title: 'Your Telugu Channel', handle: '@yourchannelte'},
  };
  const shot = (more, extra = {}) => ({id: 's.1', plate: 'p', screens: {}, print: {}, acts: [], extra, ...more});
  const at = (x, plates = {}, lang = 'te') => otherChannel({lang, shots: [x], moments: []}, channel, plates);
  assert.equal(at(shot({screens: {main: {title: 'Follow your channel!'}}})).length, 1);
  assert.equal(at(shot({screens: {main: {title: 'Follow Your Telugu Channel'}}})).length, 0);
  const drawing = {p: {real: {source: 'Drawing: Your Channel'}}};
  assert.match(at(shot({}), drawing)[0], /the source line of p names "Your Channel"/);
  assert.equal(at(shot({}, {source: 'Drawing: Your Telugu Channel'}), drawing).length, 0);
  assert.equal(at(shot({}), drawing, 'en').length, 0);
  assert.equal(at(shot({use: 'art'}), drawing).length, 0); // it shows no source line
  assert.equal(otherChannel({lang: 'te', shots: [shot({})], moments: []}, {title: 'One for both'}, drawing).length, 0);
});
test('the first picture of the film: no empty title, the presenter is there and does not stand still', () => {
  const plan = (extra, from = 0) => ({
    lang: 'en',
    shots: [{id: 'w.1', extra, screens: {}, print: {}}],
    moments: [{id: 'M1', from, to: 80}],
  });
  assert.deepEqual(firstPicture(plan({title: 'X', label: ''}), {M1: {offset: 0, there: 87}}, []), [[], []]);
  assert.match(firstPicture(plan({title: ' '}), {M1: {offset: 0, there: 87}}, [])[0][0], /"title" is empty/);
  assert.match(
    firstPicture(plan({}), {M1: {offset: 0, there: 0}, M2: {there: 87}}, ['M1 (needs 80'])[0][0],
    /are missing/,
  );
  assert.equal(
    firstPicture(plan({}), {M1: {offset: 0, there: 0}}, ['M1 (needs 80'])[0].length,
    0,
    'before the clips are delivered it is no fault',
  );
  assert.match(firstPicture(plan({}), {M1: {offset: -4, there: 87}}, [])[0][0], /stands still for 4 frames/);
  assert.match(firstPicture(plan({}, 60), {}, [])[1][0], /the presenter is not on it/);
});
test("the presenter's pictures: two programs at a time, one that was killed, nothing empty", async () => {
  const dir = mkdtempSync(join(WORK, 'test-'));
  const run = (n) =>
    spawnSync(
      PYTHON,
      [
        join(KIT, 'render/pictures.py'),
        'shadow',
        join(dir, 'in'),
        join(dir, 'out'),
        String(n),
        'mark',
        '{"canvas": [60, 80]}',
      ],
      {encoding: 'utf8'},
    );
  try {
    mkdirSync(join(dir, 'in'));
    const made = spawnSync(PYTHON, [
      '-c',
      `from PIL import Image\nfor k in range(6): Image.new('RGBA', (60, 80), (200 - 20 * k, 100, 50, 255)).save(r'${join(dir, 'in')}/f-%04d.webp' % k)`,
    ]);
    assert.equal(made.status, 0);
    assert.notEqual(run(9).status, 0); // three pictures are not there: it stops in the middle
    assert.ok(!readdirSync(join(dir, 'out')).includes('version.json'));
    const before = statSync(join(dir, 'out/s-0000.webp')).mtimeMs;
    const again = run(6);
    assert.equal(again.status, 0, again.stderr);
    assert.match(again.stdout, /of a run that was cut off are there/);
    assert.equal(statSync(join(dir, 'out/s-0000.webp')).mtimeMs, before, 'what was there is not made again');
    assert.equal(readFileSync(join(dir, 'out/version.json'), 'utf8'), 'mark');
    assert.deepEqual(
      readdirSync(join(dir, 'out')).filter((f) => !/^s-000[0-5]\.webp$/.test(f)),
      ['version.json'],
    );
    assert.ok(readdirSync(join(dir, 'out')).every((f) => statSync(join(dir, 'out', f)).size > 0));
  } finally {
    rmSync(dir, {recursive: true, force: true});
  }
});
test('render: a drawn picture keeps its colour and carries all four marks, with every version of ffmpeg', () => {
  const dir = mkdtempSync(join(WORK, 'test-'));
  try {
    const run = (cmd, ...a) => {
      const r = spawnSync(cmd, a);
      assert.equal(r.status, 0, String(r.stderr));
      return r.stdout;
    };
    const ff = (...a) => run('ffmpeg', '-y', '-loglevel', 'error', ...a);
    const [raw, out] = [join(dir, 'raw.mp4'), join(dir, 'piece.mp4')];
    // as Remotion hands a picture over: BT.601, full range
    const said = 'scale=out_color_matrix=bt601:out_range=full,format=yuv420p';
    ff(...['-f', 'lavfi', '-i', 'color=0xE03020:s=128x128:r=30:d=0.2,format=rgb24', '-vf', said, '-crf', '4', raw]);
    ff('-i', raw, '-vf', COLOURS, ...encode({half: true}, false), out);
    const entries = 'stream=color_range,color_space,color_primaries,color_transfer';
    const marks = run('ffprobe', '-v', 'error', '-show_entries', entries, '-of', 'csv=p=0', out);
    assert.equal(String(marks).trim(), 'tv,bt709,bt709,bt709');
    const yuv = ff('-i', out, '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'yuv420p', '-');
    const [r, g, b] = [0xe0 / 255, 0x30 / 255, 0x20 / 255];
    const y = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    const want = [16 + 219 * y, 128 + (224 * (b - y)) / 1.8556, 128 + (224 * (r - y)) / 1.5748];
    const middle = [yuv[64 * 128 + 64], yuv[128 * 128 + 32 * 64 + 32], yuv[128 * 128 + 64 * 64 + 32 * 64 + 32]];
    middle.forEach((v, i) => assert.ok(Math.abs(v - want[i]) <= 3, `${middle} instead of ${want.map(Math.round)}`));
  } finally {
    rmSync(dir, {recursive: true, force: true});
  }
});

test('render: joined pieces keep the distance of their pictures, with every version of ffmpeg', () => {
  const dir = mkdtempSync(join(WORK, 'test-'));
  try {
    const run = (cmd, ...a) => {
      const r = spawnSync(cmd, a, {encoding: 'utf8'});
      assert.equal(r.status, 0, r.stderr);
      return r.stdout;
    };
    const ff = (...a) => run('ffmpeg', '-y', '-loglevel', 'error', ...a);
    let at = 0;
    const pieces = [67, 128, 119].map((n) => ({from: at, to: (at += n)}));
    const file = (p) => join(dir, `${p.from}.mp4`);
    for (const p of pieces) {
      const picture = ['-f', 'lavfi', '-i', 'testsrc2=size=108x192:rate=30', '-frames:v', String(p.to - p.from)];
      ff(...picture, ...encode({half: true}, false), '-pix_fmt', 'yuv420p', file(p));
    }
    writeFileSync(join(dir, 'list.txt'), listOf(pieces, file));
    const out = join(dir, 'joined.mp4');
    ff('-f', 'concat', '-safe', '0', '-i', join(dir, 'list.txt'), '-c', 'copy', '-video_track_timescale', '15360', out);
    const times = run('ffprobe', '-v', 'error', '-show_entries', 'packet=pts', '-of', 'csv=p=0', out);
    const pts = times.split('\n').filter(Boolean).map(parseFloat);
    pts.sort((a, b) => a - b);
    assert.equal(pts.length, 314);
    assert.deepEqual([...new Set(pts.slice(1).map((t, i) => t - pts[i]))], [512]);
  } finally {
    rmSync(dir, {recursive: true, force: true});
  }
});

test('verify: green and dark of a real clip are no fault, a screen that was not filled and a black picture are', () => {
  const dir = mkdtempSync(join(WORK, 'test-'));
  try {
    const ff = (...a) => {
      const r = spawnSync('ffmpeg', ['-y', '-loglevel', 'error', ...a], {encoding: 'utf8'});
      assert.equal(r.status, 0, r.stderr);
    };
    const [clip, dark] = [join(dir, 'public/clip.webp'), join(dir, 'public/dark.webp')];
    mkdirSync(join(dir, 'public'));
    ff('-f', 'lavfi', '-i', 'color=0x20D040:s=108x192', '-frames:v', '1', clip);
    ff('-f', 'lavfi', '-i', 'color=0x040404:s=108x192', '-frames:v', '1', dark);
    const real = (f) => ({photo: f, screens: {}, real: {kind: 'photo'}});
    writeFileSync(
      join(dir, 'photos.json'),
      JSON.stringify({
        plates: {hose: real('clip.webp'), night: real('dark.webp'), desk: {photo: 'x', screens: {main: {}}}},
      }),
    );
    const noisy = (c) => `color=${c}:s=1080x1920:r=30:d=1,noise=alls=6:allf=t`;
    ff(
      '-f',
      'lavfi',
      '-i',
      // the marks of the colours stand in the pictures: since ffmpeg 8 the options below alone lose two of them
      `${noisy('0x20D040')}[a];${noisy('0x030303')}[b];[a][b]concat=n=2:v=1,setparams=range=tv:colorspace=bt709:color_primaries=bt709:color_trc=bt709`,
      '-f',
      'lavfi',
      '-i',
      'anullsrc=r=48000:cl=stereo',
      '-t',
      '2',
      '-c:v',
      'libx264',
      '-preset',
      'ultrafast',
      '-crf',
      '30',
      '-pix_fmt',
      'yuv420p',
      '-color_range',
      'tv',
      '-colorspace',
      'bt709',
      '-color_primaries',
      'bt709',
      '-color_trc',
      'bt709',
      '-c:a',
      'aac',
      join(dir, 'film.mp4'),
    );
    const verify = (first, second, screens = {}, use = 'picture') => {
      const shot = (id, plate, from, more) => ({
        id,
        plate,
        from,
        to: from + 30,
        zero: from,
        use: 'picture',
        acts: [],
        extra: {},
        screens: {},
        ...more,
      });
      writeFileSync(
        join(dir, 'plan.json'),
        JSON.stringify({
          frames: 60,
          voice: null,
          cards: [],
          shots: [shot('a.1', first, 0, {screens, use}), shot('a.2', second, 30)],
        }),
      );
      const r = spawnSync(PYTHON, [join(KIT, 'render/verify.py'), join(dir, 'film.mp4'), join(dir, 'plan.json')], {
        encoding: 'utf8',
      });
      return r.stdout + r.stderr;
    };
    const fine = verify('hose', 'night');
    assert.match(fine, /ok {3}screen green: no photograph with a screen/);
    assert.match(fine, /note dark, as the real picture is there: a\.2/);
    assert.match(fine, /ALL OK\n$/);
    assert.match(verify('desk', 'night', {main: {app: 'chat'}}), /FAIL screen green left/);
    assert.match(verify('desk', 'night'), /FAIL screen green left/);
    assert.doesNotMatch(
      verify('desk', 'night', {}, 'follow'),
      /FAIL screen green left/,
      'the last picture shows no photograph',
    );
    const black = verify('hose', 'hose');
    assert.match(black, /FAIL black frames/);
    assert.match(black, /SOMETHING FAILED\n$/);
  } finally {
    rmSync(dir, {recursive: true, force: true});
  }
});
test('the grey word "our drawing": on phones, laptops and terminals, English or Telugu', () => {
  const film = (screen) => {
    const f = good();
    Object.assign(f.scenes[0].shots[0].screen, screen);
    return planOf(f).problems.join();
  };
  assert.equal(film({mark: 'our drawing'}), '');
  assert.equal(film({mark: {en: 'మా బొమ్మ'}}), '');
  assert.match(film({mark: 'words that never come to an end'}), /18 at most/);
  assert.match(film({mark: 'нет'}), /neither plain Latin nor Telugu/);
  for (const app of ['messages', 'chat', 'terminal', 'list', 'cards', 'editor', 'form', 'comments', 'talk'])
    assert.ok(REGISTRY.screens[app].fields.mark, app);
  assert.ok(codeOf([{use: 'laptop', screens: {main: {app: 'list'}}}]).files.screens.has('mark'));
  assert.ok(!codeOf([{use: 'laptop', screens: {main: {app: 'clock'}}}]).files.screens.has('mark'));
});

const good = () => ({
  film: 'test',
  gold: '42',
  scenes: [
    {
      id: 'a',
      narration: {en: 'So you {type}type it: {q}where is order forty two? {back}And there {it}it is.'},
      shots: [
        {
          at: '@start',
          use: 'laptop',
          plate: 'hands',
          about: 'x',
          screen: {app: 'chat', talk: [{you: 'Where is order 42?'}]},
          do: [{at: 'type', act: 'type'}],
        },
        {
          at: 'back',
          use: 'terminal',
          plate: 'server',
          about: 'y',
          screen: {app: 'terminal', lines: ['one', 'two']},
          print: {tape: 'SERVER'},
          do: [{at: 'it', act: 'print', line: 2}],
        },
      ],
    },
  ],
});
const wrong = (change, words) => {
  const film = good();
  change(film);
  const {problems, notes} = planOf(film);
  assert.ok(
    [...problems, ...notes].some((p) => p.includes(words)),
    `wanted "${words}", got:\n${[...problems, ...notes].join('\n')}`,
  );
};
test('film.json: values are checked, not only names', () => {
  assert.deepEqual(planOf(good()).problems, []);
  const [s0, s1] = [(f) => f.scenes[0].shots[0], (f) => f.scenes[0].shots[1]];
  wrong((f) => (s0(f).crop = 'scren'), 'no framing "scren"');
  wrong((f) => (s0(f).crop = {foucs: [1, 2]}), 'unknown "foucs"');
  wrong((f) => (s0(f).crop = {above: 'scren'}), '"above" names');
  wrong((f) => (s0(f).move = 'inn'), '"move" is');
  wrong((f) => (s0(f).enter = 'wip'), '"enter" is');
  wrong((f) => (s1(f).closer = 'false'), '"closer" is true or false');
  wrong((f) => (s0(f).do[0].on = 'sliver'), '"on" names a screen');
  wrong((f) => (s1(f).do[0].line = 9), '"line" is 9');
  wrong((f) => s1(f).do.push({at: 'it', act: 'wave', box: 9}), '"box" is 9');
  wrong((f) => s1(f).do.push({at: 'it', act: 'lean', to: 'scren'}), 'no framing "scren"');
  wrong((f) => (s1(f).print.tape = 'YOUR VERY OWN ENORMOUS DATABASE SERVER MACHINE'), 'too long for the tape');
  wrong((f) => {
    s0(f).id = 'z';
    s1(f).id = 'z';
  }, 'is taken by');
  wrong((f) => (s0(f).id = 'a'), 'is taken by');
  wrong((f) => (s0(f).id = '12'), 'has to begin with a letter');
  wrong((f) => (f.scenes[0].moments = [{id: 'M1', from: '@start', to: '@end', form: 1}]), 'unknown field "form"');
  wrong((f) => (f.scenes[0].moments = [{from: '@start', to: '@end'}]), 'without an id');
  wrong((f) => (f.captions = {englsh: {}}), 'no language "englsh"');
  wrong((f) => (f.captions = {en: {tone: {it: 'red'}}}), '"danger" or "success"');
  wrong((f) => (f.captions = {en: {write: {'ninety nine': '99'}}}), 'is never said');
});
test('a cue per language: the action exists where it is named', () => {
  const film = good();
  film.scenes[0].shots[1].do = [
    {at: {en: 'it'}, act: 'print', line: 2},
    {at: {te: 'it'}, act: 'wave'},
  ];
  assert.deepEqual(
    planOf(film).shots[1].acts.map((a) => a.act),
    ['print'],
  );
});
test('music: its beats begin on the cuts and end before the cue; without it a plan has no music', () => {
  assert.equal('music' in planOf(good()), false);
  const film = json(join(KIT, 'examples/music.json'));
  const plan = planOf(film);
  const [a, b, c] = plan.music.parts;
  const cut = (id) => plan.shots.find((s) => s.id === id).from;
  assert.deepEqual(
    [a.from, a.leave, b.from, b.leave, c.goesOn, c.leave],
    [cut('ask.1'), 'stop', cut('answer.1'), 'on', true, 'ring'],
  );
  assert.ok(a.to <= cut('turn.1') && a.to > cut('turn.1') - 18, 'it stops on the last beat before the cue');
  assert.ok(Math.abs(c.from - cut('answer.4')) <= 9 && c.from === b.to, 'the mood changes on the nearest beat');
  assert.ok(plan.music.parts.every((p) => Math.abs(p.to - p.from - p.beats * 18) < 0.01));
  film.music.parts[1].leave = 'stop'; // written: a real stop, and the next one begins on its cut
  assert.equal(planOf(film).music.parts[2].from, cut('answer.4'));
  const music = (x) => (f) => (f.music = x);
  const part = {from: '@start', to: '@end', mood: 'news'};
  wrong(music([]), 'music: it is');
  wrong(music({parts: [{...part, mood: 'loud'}]}), '"mood" is');
  wrong(music({parts: [part], level: -6}), '"level" is');
  wrong(music({parts: [{...part, from: 'a.nope'}]}), '{nope} is not in the en narration of scene a');
  wrong(music({parts: [{...part, to: 'a.type'}]}), 'beats; 4 at least');
  wrong(music({parts: [part, {...part, from: 'back'}]}), 'before the part before it is over');
});

// ---------------------------------------------------------------- the screen "cinema"
const cinema = () => copy(json(join(KIT, 'examples/cinema.json')));
test('cinema: a film without it is drawn from the same code as before it was there', () => {
  const chat = codeOf([{use: 'laptop', screens: {main: {app: 'chat'}}}]);
  const film = codeOf([{use: 'laptop', screens: {main: {app: 'cinema'}}}]);
  const index = join(KIT, 'screens/index.ts');
  assert.ok(!chat.files.screens.has('cinema') && film.files.screens.has('cinema'));
  assert.ok(!ownLines(index, chat.files).includes('cinema'));
  assert.equal(ownLines(index, film.files).split('// +cinema').length, 3);
  assert.notEqual(chat.print, film.print);
});
test('cinema: both languages from one film; a screen out of focus is told so', () => {
  const lines = ['en', 'te'].map((lang) => {
    const plan = planOf(cinema(), lang);
    assert.deepEqual(plan.problems, []);
    assert.equal(plan.shots.find((s) => s.plate === 'grandpa_hand').screens.main.soft, true);
    assert.equal(plan.shots[0].screens.main.soft, undefined);
    const write = plan.shots.flatMap((s) => s.acts).find((a) => a.act === 'write');
    return [plan.shots.find((s) => s.id === 'name.1').screens.main.cards[0].lines[1], write.word, write.to];
  });
  assert.deepEqual(lines, [
    ['and [[Ramesh]]', 'Ramesh', 'Ravi'],
    ['[[రమేష్]]', 'రమేష్', 'రవి'],
  ]);
  const keys = planOf(cinema()).sounds.filter((s) => s.sound === 'phone_key');
  assert.equal(keys.length, 'RameshRavi'.length);
});
test('cinema: what cannot be drawn or read is said in plain words', () => {
  const bad = (change, words) => {
    const f = cinema();
    change(
      f.scenes.flatMap((s) => s.shots),
      f,
    );
    assert.ok(said(f).includes(words), `wanted "${words}", got:\n${said(f)}`);
  };
  const [wall, laptop, phone, soft] = [0, 4, 6, 8];
  bad((s) => delete s[laptop].screen.cards, '"cards" is a list');
  bad((s) => (s[wall].screen.cards[0].lines = ['a', 'b', 'c', 'd']), 'three at most');
  bad(
    (s) => (s[wall].screen.cards[0].lines = ['May your whole long life together', 'be light']),
    'is too long for this screen',
  );
  bad((s) => (s[wall].screen.cards[0].lines = ['and [[Ravi']), 'stands between [[ and ]]');
  bad((s) => (s[wall].screen.length = '96'), '"length" is a time');
  bad((s) => (s[laptop].screen.time = '2:00'), "is after the film's end");
  bad((s) => (s[laptop].screen.veil = 'fog'), '"veil" is');
  bad((s) => (s[laptop + 1].do[0].word = 'Rakesh'), 'none says it');
  bad((s) => (s[phone + 1].do[0].to = 'Ravi Kumar'), '"to" is one word');
  bad((s) => s[wall + 2].do.push({at: 'next', act: 'next', after: 12}), '"next" comes 2 times');
  bad((s) => (s[soft].screen.sign = true), 'it needs "off": true');
  bad((s) => (s[soft].do = [{at: '@start', act: 'sign'}]), 'out of focus, only words');
  bad((s) => (s[laptop].screen.cards[0].by = 'नमस्ते'), 'neither plain Latin nor Telugu');
  // the same name on two cards needs the number of its card
  bad((s) => {
    s[wall].screen.cards[0].lines = ['For Ramesh'];
    s[wall + 2].do.push({at: 'next', act: 'hide', word: 'Ramesh'});
  }, 'name its "card"');
  // an app that is English in both languages stays so
  bad((s) => (s[laptop].screen = {app: 'chat', talk: [{you: 'రవి'}]}), 'not plain Latin; screens are English');
});

const layouts = () => copy(json(join(KIT, 'examples/layouts.json')));
const said = (film) => {
  const {problems, notes} = planOf(film);
  return [...problems, ...notes].join('\n');
};
test('layouts: a big line has the spoken words with their frames, and no caption beside it', () => {
  const plan = planOf(layouts());
  assert.deepEqual(plan.problems, []);
  const m = plan.moments.find((x) => x.id === 'A1');
  const words = m.big.rows.flat();
  assert.deepEqual(
    words.map((w) => w.text),
    ['How', 'can', 'an', 'AI', 'do', 'that?'],
  );
  assert.ok(words.every((w, i) => w.frame >= m.from && w.frame < m.to && (!i || w.frame > words[i - 1].frame)));
  assert.equal(m.big.hit, words[4].frame);
  assert.ok(plan.cards.every((c) => !plan.moments.some((x) => x.style === 'alone' && c.from < x.to && c.to > x.from)));
  assert.equal(plan.shots[0].style, 'split');
  const other = copy(plan);
  other.moments.find((x) => x.id === 'A1').big.rows[0][0].frame += 1;
  assert.notDeepEqual(drawnFrom(other, m.from, m.to), drawnFrom(plan, m.from, m.to));
});
test('layouts: a scene may cut in late, and the presenter may stay', () => {
  const plan = planOf(layouts());
  const f = layouts();
  f.scenes[1].shots[0].after = 6;
  const late = planOf(f);
  assert.deepEqual(late.problems, []);
  const [a, b] = [plan, late].map((p) => p.moments.find((x) => x.id === 'A1'));
  assert.equal(b.from, a.from + 6);
  assert.deepEqual(b.big.rows, a.big.rows);
  assert.ok(late.cards.every((c) => !(c.from < b.to && c.to > b.from)));
  f.scenes[1].moments[0].stay = true;
  assert.ok(said(f).includes('without "style"'));
});
test('layouts: what an author writes wrong is said in plain words', () => {
  const bad = (change, words) => {
    const f = layouts();
    change(f, f.scenes[1].moments[0]);
    assert.ok(said(f).includes(words), `wanted "${words}", got:\n${said(f)}`);
  };
  bad((f, m) => (m.style = 'half'), '"style" is "split"');
  bad((f, m) => delete m.big, 'needs its big line');
  bad((f, m) => (m.big.en = ['How can a cat', 'do that?']), 'but the voice says');
  bad((f, m) => (m.big = {en: ['How can an AI']}), 'does not have the spoken');
  bad((f, m) => (m.big.yellow = 'cat'), '"yellow" is one word');
  bad((f, m) => (m.big.en = ['How can an AI possibly ever do that?']), 'too long for one row');
  bad((f, m) => (m.room = 'nowhere'), 'no photograph "nowhere"');
  bad((f, m) => {
    delete m.style;
    delete m.big;
  }, 'and it is in none');
  bad((f) => (f.scenes[0].moments[0].big = {en: ['x']}), 'belongs to a moment');
  bad((f) => (f.format = 'news'), 'a news film is 40 to 180 seconds long');
});

// ---------------------------------------------------------------- the full video (1920 x 1080)
const {settleWide, setStage, END_SCREEN, covers} = await core();
/** The layer example as a wide film: two shots cross, the presenter is there at the end. */
const wideFilm = () => {
  const plan = copy(planOf(json(join(KIT, 'examples/terminal.json'))));
  Object.assign(plan, {format: 'wide', cards: plan.cards.filter((c) => c.to <= plan.frames)});
  const last = plan.shots.at(-1);
  last.moment = '1M1';
  last.source = ['x', 5];
  plan.moments = [
    {
      id: '1M1',
      from: last.from,
      to: last.to,
      frames: last.to - last.from,
      shots: [last.id],
      says: '',
      words: [],
      end: true,
    },
  ];
  settleWide(plan, photos);
  const [a, b] = plan.shots;
  a.cross = {
    other: copy(b),
    edge: 960,
    opens: a.from + 3,
    message: {at: a.from + 9, frames: 20, tone: 'cyan', chip: 'order 42?'},
  };
  return plan;
};
const move = (plan, by) => {
  const shot = (s) => {
    s.from += by;
    s.to += by;
    s.zero += by;
    for (const a of s.acts) a.frame += by;
    if (s.cross) {
      s.cross.opens += by;
      s.cross.message.at += by;
      shot(s.cross.other);
    }
    if (s.source) s.source[1] += 7;
  };
  plan.shots.forEach(shot);
  for (const c of plan.cards) {
    c.from += by;
    c.to += by;
    for (const t of c.tokens) t.frame += by;
  }
  for (const m of plan.moments) {
    m.from += by;
    m.to += by;
  }
  return plan;
};
test('full video: a stretch that only moved keeps its fingerprint, crossings and all; what is drawn is in it', () => {
  const plan = wideFilm();
  const moved = move(copy(plan), 1000);
  plan.shots.forEach((s, i) =>
    assert.deepEqual(drawnFrom(moved, moved.shots[i].from, moved.shots[i].to), drawnFrom(plan, s.from, s.to), s.id),
  );
  const [a, z] = [plan.shots[0], plan.shots.at(-1)];
  const print = (p, s) => JSON.stringify(drawnFrom(p, s.from, s.to));
  for (const path of leaves(a.cross, ['cross'])) {
    if (['words', 'about', 'source'].some((k) => path.includes(k))) continue;
    const other = copy(plan);
    const at = path.slice(0, -1).reduce((o, k) => o[k], other.shots[0]);
    const was = at[path.at(-1)];
    at[path.at(-1)] = typeof was === 'number' ? was + 1 : typeof was === 'boolean' ? !was : `${was}x`;
    assert.notEqual(print(other, a), print(plan, a), path.join('.'));
  }
  for (const [k, v] of [
    ['side', 'right'],
    ['end', false],
  ]) {
    const other = copy(plan);
    other.moments[0][k] = v;
    assert.notEqual(print(other, z), print(plan, z), k);
  }
  const tall = copy(plan);
  delete tall.format;
  assert.notEqual(print(tall, z), print(plan, z), 'the format');
});
test('full video: both machines of a crossing count, their code and their photographs', () => {
  const [a] = wideFilm().shots;
  a.cross.other.plate = 'desk';
  const alone = {...a, cross: undefined};
  assert.notEqual(photosOf([a]), photosOf([alone]));
  const other = {...a, cross: {...a.cross, other: {...a.cross.other, use: 'card', screens: {}}}};
  assert.ok(codeOf([other]).files.shots.has('card') && !codeOf([alone]).files.shots.has('card'));
});
test('full video: gaps, overlaps, short pictures, long crossings and captions over each other are said', () => {
  const said = (change) => {
    const p = wideFilm();
    change(p);
    return wideOrder(p).join('\n');
  };
  assert.equal(
    said((p) => {
      delete p.shots[0].cross;
    }),
    '',
  );
  assert.match(
    said((p) => {
      p.shots[1].from += 2;
    }),
    /begins at f\d+, the shot before it ends at/,
  );
  assert.match(
    said((p) => {
      p.shots[1].to = p.shots[1].from + 9;
    }),
    /lasts only 9 frames/,
  );
  assert.match(
    said((p) => {
      p.frames += 5;
    }),
    /the last shot ends/,
  );
  assert.match(
    said((p) => {
      p.shots.at(-1).cross = p.shots[0].cross;
    }),
    /never has the presenter/,
  );
  assert.match(
    said((p) => {
      p.cards[1].from = p.cards[0].from;
    }),
    /lies over another one/,
  );
});
test('full video: the same picture twice is a jump unless it stands exactly the same', () => {
  const p = wideFilm();
  const [a, b] = p.shots;
  delete a.cross;
  Object.assign(b, {plate: a.plate, enter: 'cut', view: {...a.view}});
  const jumps = () => wideSameness(p).filter((x) => x.startsWith(`${b.id}:`)).length;
  assert.equal(jumps(), 0);
  b.view = {...a.view, s: a.view.s * 1.06};
  assert.equal(jumps(), 1);
  b.view = {...a.view, s: a.view.s * 1.4};
  assert.equal(jumps(), 0);
});
test('full video: check knows its zones', () => {
  setStage('wide');
  const z = {stage: [1920, 1080], name: [48, 1002, 330, 1040], covers: covers('right'), room: false, free: []};
  const x = {id: 'a', plate: 'desk', use: 'laptop', keep: 'box', acts: []};
  const got = (o) => ({
    caption: ['Where is order 42?', [500, 950, 1400, 1030]],
    photo: {name: 'desk', open: [0, 0, 0, 0], zoom: 1},
    tags: [],
    prints: [],
    keeps: [],
    ...o,
  });
  const say = (o, y = {}) =>
    wideFaults(got(o), x, {...z, ...y})
      .map(([t]) => t)
      .join('\n');
  assert.equal(
    say({
      keeps: [['box', [300, 300, 1200, 700]]],
      tags: [['TAG', [100, 100, 300, 160]]],
      prints: [['PRINT', [400, 700, 900, 780]]],
    }),
    '',
  );
  assert.match(say({keeps: [['box', [500, 700, 1200, 1000]]]}), /caption .* covers box/);
  assert.match(say({keeps: [['box', [1500, 350, 1850, 800]]]}), /behind the presenter/);
  assert.match(say({keeps: [['box', [300, -200, 1200, 300]]]}), /only 60% of box/);
  assert.match(say({keeps: [['box', [300, 300, 400, 340]]]}), /go closer/);
  assert.match(say({tags: [['TAG', [1850, 100, 1910, 160]]]}), /the right edge/);
  assert.match(say({prints: [['PRINT', [600, 940, 1000, 1000]]]}), /the caption/);
  assert.match(say({photo: {name: 'desk', open: [0, 0, 60, 0], zoom: 1}}), /leaves the screen open: right 60 px/);
  assert.match(
    say({keeps: [['card', [1200, 200, 1500, 500]]]}, {covers: [], free: END_SCREEN}),
    /YouTube puts the next videos/,
  );
  setStage();
});
test('full video: where files are and how large the delivery is', () => {
  assert.deepEqual(
    [largeOf({format: 'wide'}) * 1920, largeOf({format: 'wide'}) * 1080, largeOf({}) * 1080],
    [2560, 1440, 2160],
  );
  assert.equal(pad(467), '0467');
  assert.equal(pad(467, 14579), '00467');
  const plan = wideFilm();
  const ids = piecesOf(plan).map((p) => `${p.id} ${p.scene} f${p.from}-${p.to}`);
  assert.ok(
    ids.every((x) => /^\d\d[a-z]? \S+ f\d+-\d+$/.test(x)),
    'other tools read these names',
  );
});

// ---------------------------------------------------------------- the map
const mapFilm = () => copy(json(join(KIT, 'examples/map.json')));
/** A world of its own for the tests: the pictures of a map come from the internet once, and are not everywhere. */
const world = () => {
  const box = (lat, lon, d) => [[lon - d, lat - d, lon + d, lat - d, lon + d, lat + d, lon - d, lat + d]];
  const sheets = [14, 15, 17].flatMap((z) =>
    [
      [17.69, 83.28],
      [16.52, 80.51],
      [17.385, 78.487],
      [19.07, 72.87],
      [40.6892, -74.0445],
    ]
      .filter(([lat]) => z < 17 || lat > 40)
      .flatMap(([lat, lon]) => {
        const [x, y, h] = [
          (lon + 180) / 360,
          0.5 - Math.atanh(Math.sin((lat * Math.PI) / 180)) / (2 * Math.PI),
          6 / 2 ** z,
        ];
        const one = {
          file: `maps/t-${z}-${lat}.webp`,
          z,
          src: z > 16 ? 'usgs' : 'day',
          date: '2026-12-09',
          box: [x - h, y - h, x + h, y + h],
          px: [3072, 3072],
        };
        return lat === 16.52 ? [one, {...one, name: 'before', date: '2018-02-25'}] : [one];
      }),
  );
  const plate = {
    size: [6144, 3072],
    photo: 'maps/earth.webp',
    fg: null,
    screens: {},
    points: {},
    paper: {},
    pieces: {},
    map: {
      base: ['maps/earth.webp'],
      sheets,
      areas: {india: box(22, 80, 12), ap: box(16, 80, 3), 'india/states': box(16, 80, 3)},
    },
  };
  return {...photos, plates: {...photos.plates, 'map-ex-map': plate}};
};
const mapPlan = (film = mapFilm(), lang = 'en') => planFilm(film, lang, estimateWords(film, lang), REGISTRY, world());
test('map: the example is right in both languages, a flight may last 210 frames, a closer shot goes on with it', () => {
  for (const lang of ['en', 'te']) {
    const plan = mapPlan(mapFilm(), lang);
    assert.deepEqual(plan.problems, []);
    const [a, b] = plan.shots;
    assert.ok(plan.shots.some((s) => s.to - s.from > 90));
    assert.equal(b.zero, a.zero);
    assert.equal(plan.shots[0].extra.map.places.port.name, lang === 'en' ? 'Visakhapatnam Port' : 'విశాఖపట్నం పోర్ట్');
  }
});
test('map: what cannot be flown is said in plain words', () => {
  const says = (change, words) => {
    const f = mapFilm();
    change(f);
    const {problems} = mapPlan(f);
    assert.ok(
      problems.some((p) => p.includes(words)),
      `wanted "${words}", got:\n${problems.join('\n')}`,
    );
  };
  const first = (f) => f.scenes[0].shots[0];
  says((f) => {
    first(f).do[0].to = 'mars';
  }, 'there is no "mars"');
  says((f) => {
    delete first(f).do[0].until;
  }, 'needs "until"');
  says((f) => {
    f.scenes[0].shots[1].do[0].across = 0.8;
  }, 'nearer than its pictures are sharp');
  says((f) => {
    f.scenes[0].shots[1].do[0].tilt = 80;
  }, '"tilt" is 0 to 55');
  says((f) => {
    f.scenes[0].shots[1].do[1].place = 'nowhere';
  }, 'no place "nowhere"');
  says((f) => {
    f.scenes[1].shots[0].enter = 'whip';
  }, 'not whipped');
  says((f) => {
    f.map.routes.sea.through[0] = 'harbour';
  }, 'neither a place');
  says((f) => {
    f.film = 'other';
  }, 'maps/fetch.py');
});
test('map: the camera keeps its goal in the middle, flies out before it goes over, and a street stays where it is', () => {
  const [a, b] = [
    {lat: 17.69, lon: 83.28, across: 9, tilt: 0, turn: 0},
    {lat: 1.29, lon: 103.85, across: 9, tilt: 40, turn: 20},
  ];
  assert.deepEqual(flight(a, b, 0), a);
  assert.deepEqual(flight(a, b, 1), b);
  const mid = flight(a, b, 0.5);
  assert.ok(mid.across > 1500 && mid.across < 9000, `${mid.across}`);
  assert.ok(
    Math.abs(kmBetween([a.lat, a.lon], [mid.lat, mid.lon]) - kmBetween([mid.lat, mid.lon], [b.lat, b.lon])) < 30,
  );
  for (const v of [a, b, mid]) {
    const p = project(eyeOf(v, [540, 945], 1080), v.lat, v.lon);
    assert.ok(Math.hypot(p.x - 540, p.y - 945) < 1e-6 && p.front > 0);
  }
  // 1 km to the east at 9 km across is a ninth of the screen
  const p = project(eyeOf(a, [540, 945], 1080), 17.69, 83.28 + 1 / (111.195 * Math.cos((17.69 * Math.PI) / 180)));
  assert.ok(Math.abs(p.x - 540 - 120) < 0.2, `${p.x}`);
  assert.ok(project(eyeOf(a, [540, 945], 1080), -17, -97).front < 0, 'the other side of the Earth is not seen');
  assert.ok(
    sheetsFor(world().plates['map-ex-map'].map.sheets, eyeOf(a, [540, 945], 1080)).every((x) =>
      x.sheet.file.includes('17.69'),
    ),
  );
});
test('map: own words, the second name of an area, a ring', () => {
  const says = (change, words) => {
    const f = mapFilm();
    change(f.scenes[0].shots[0].do, f);
    const {problems} = mapPlan(f);
    assert.ok(
      words ? problems.some((p) => p.includes(words)) : !problems.length,
      `wanted "${words}", got:\n${problems.join('\n')}`,
    );
  };
  says((d, f) => {
    f.map.areas.ap.also = {en: '(new name)', te: '(కొత్త పేరు)'};
    d.push(
      {at: 'ap', act: 'also', area: 'ap', after: 8},
      {at: 'ap', act: 'words', text: {en: 'possible route', te: 'possible route'}, after: 4},
      {at: 'india', act: 'ring', place: 'port', km: 300},
    );
  }, '');
  says((d) => {
    d.push({at: 'ap', act: 'also', area: 'ap'});
  }, 'has no second name');
  says((d) => {
    d.push({at: 'ap', act: 'ring', place: 'moon'});
  }, 'no place "moon"');
  says((d, f) => {
    f.map.places.far = {at: [40.6892, -74.0445], name: 'Far'};
    d.push({at: 'ap', act: 'ring', place: 'far'});
  }, 'is not in the picture');
  says((d) => {
    d.push({
      at: 'ap',
      act: 'words',
      text: 'a line that goes on and on and on until nobody can read it on a telephone any more',
    });
  }, 'too long for one line');
});
test('map: the deep sea of a day takes the blue round it, coast and ships stay; cloud rags on the sea go', (t) => {
  const r = spawnSync(
    PYTHON,
    [
      '-I',
      '-c',
      `
import importlib.util, json, sys, numpy as np
s = importlib.util.spec_from_file_location('fetch', sys.argv[1]); K = importlib.util.module_from_spec(s); s.loader.exec_module(K)
sea = np.zeros((800, 800), bool); sea[:, 200:] = True; model = np.where(sea[..., None], np.uint8((125, 70, 28)), np.uint8((40, 80, 60))).astype(np.uint8)
day = np.where(sea[..., None], np.float32((8, 6, 2)), np.float32((40, 80, 60))).astype(np.float32); day[398:402, 700:704] = 200; new = K.deep(day.copy(), model, sea, 20.)
im = model.copy(); im[300:420, 500:620] = (95, 90, 88); cloud = np.zeros((800, 800), np.uint8); cloud[320:400, 420:480] = 1; gone = K.crumbs(im, model, (cloud * 0, cloud, cloud.astype(np.float32)), 60.)
print(json.dumps(dict(blue=float(new[600, 780, 0]), land=bool((new[:, :200] == day[:, :200]).all()), ship=float(new[400, 702, 2]), rag=float(np.abs(gone[360, 560].astype(float) - model[360, 560]).max()), ground=bool((gone[:, :200] == im[:, :200]).all()))))
`,
      join(KIT, 'maps/fetch.py'),
    ],
    {encoding: 'utf8'},
  );
  if (/No module named/.test(r.stderr)) return t.skip('no numpy or cv2 here');
  const got = JSON.parse(r.stdout || assert.fail(r.stderr));
  assert.ok(got.blue > 110 && got.land && got.ship > 150 && got.rag < 6 && got.ground, r.stdout);
});

test('map: fetch.py finds filler and cloud, and leaves white roofs, salt and shade alone', (t) => {
  if (spawnSync(PYTHON, ['-I', '-c', 'import cv2, numpy']).status) return t.skip('no python with cv2 here');
  const {stdout, stderr} = spawnSync(
    PYTHON,
    [
      '-I',
      '-c',
      `
import importlib.util, sys, json, numpy as np
s = importlib.util.spec_from_file_location('fetch', sys.argv[1]); K = importlib.util.module_from_spec(s); s.loader.exec_module(K)
r = np.random.RandomState(1); n = 1024; ground = np.clip(np.float32((60, 80, 70)) + r.normal(0, 9, (n, n, 1)), 0, 255).astype(np.uint8); model = np.full((n, n, 3), (30, 60, 50), np.uint8)
raw = ground.copy(); raw[700:, 600:] = (77, 44, 24); raw[100:300, 100:260] = 255; raw[500:506, 500:506] = 255; model[700:, 600:] = (130, 70, 27)
f, c, m = K.holes_of(raw, model, 9, 280.); out = K.whole(K.film(raw), model, (f, c, m), 9)
salt = ground.copy(); salt[300:700, 300:700] = 250; white = model.copy(); white[300:700, 300:700] = 220
src = np.full((400, 400, 3), 40, np.uint8); src[100:120, 100:180] = 0; src[:, 380:] = 0; o = K.outside(src)
print(json.dumps(dict(filler=float(f[760:, 660:].mean()), cloud=float(c[120:280, 120:240].mean()), roof=float(m[503, 503]), far=float(m[500:, :400].max()), bright=float(out[120:280, 120:240].mean()), kept=bool((out[500:, :400] == K.film(raw)[500:, :400]).all()), salt=float(K.holes_of(salt, white, 9, 280.)[2].max()), shade=int(o[110, 140]), edge=int(o[200, 395]))))
`,
      join(KIT, 'maps/fetch.py'),
    ],
    {encoding: 'utf8'},
  );
  assert.ok(stdout, stderr);
  const got = JSON.parse(stdout);
  assert.ok(got.filler > 0.99 && got.cloud > 0.99 && got.bright < 110, stdout);
  assert.deepEqual([got.roof, got.far, got.kept, got.salt, got.shade, got.edge], [0, 0, true, 0, 0, 1], stdout);
});
test('map: a line over the date line goes on; what is behind a tilted camera is cut away where it begins', () => {
  assert.deepEqual(
    onward([
      [35, 137],
      [60, 175.5],
      [64, -160],
      [40, -87],
    ]).map((p) => p[1]),
    [137, 175.5, 200, 273],
  );
  assert.deepEqual(
    onward([
      [0, -170],
      [0, 170],
      [0, -175],
    ]).map((p) => p[1]),
    [-170, -190, -175],
  );
  const e = eyeOf({lat: 52.94, lon: 1.254, across: 7, tilt: 32, turn: 0}, [540, 945], 1080); // the camera looks north from the south
  const way = Array.from({length: 13}, (_, i) => between([52.3772, 1.7112], [52.94, 1.254], i / 12));
  assert.ok(project(e, 52.3772, 1.7112).front < 0, 'a place behind the camera is not seen');
  const d = trail(e, way);
  const ys = d.match(/[ML][-\d.]+ [-\d.]+/g).map((q) => Number(q.split(' ')[1]));
  assert.equal(d.match(/M/g).length, 1);
  assert.ok(
    ys[0] > 1920 && Math.abs(ys.at(-1) - 945) < 0.1 && ys.every((y, i) => !i || y < ys[i - 1]),
    `it comes up from below the picture: ${ys}`,
  );
});
test('map: a film without one is drawn from the same code as before it was there; its sheets are in the fingerprint', () => {
  const file = join(KIT, 'shots/index.ts');
  assert.ok(!ownLines(file, codeOf([{use: 'laptop', screens: {}}]).files).includes('./map'));
  assert.ok(codeOf([{use: 'map', screens: {}}]).files.shots.has('map-globe'));
  assert.ok(!codeOf([{use: 'laptop', screens: {}}]).files.shots.has('map-globe'));
});
// ---------------------------------------------------------------- real videos, photographs, pages (shots clip, picture, post)
const credit = {
  what: 'x',
  url: 'https://x.example',
  author: 'NASA',
  date: '2025-01-01',
  license: 'Public domain',
  credit: 'NASA',
};
const realOf = (id, kind, size, more = {}) => ({
  size,
  photo: `real/t/${id}/photo.webp`,
  fg: null,
  screens: {},
  points: {},
  paper: {},
  pieces: {},
  room: 'desk',
  real: {
    film: 't',
    id,
    kind,
    ground: `real/t/${id}/ground.webp`,
    dark: false,
    was: size,
    credit,
    source: 'NASA',
    ...more,
  },
});
const page = (id) =>
  realOf(id, 'post', [2000, 1800], {
    words: [
      ['The', 100, 300, 90],
      ['robot', 200, 300, 160],
      ['can', 370, 300, 100],
      ['drive', 100, 400, 150],
      ['alone.', 260, 400, 170],
    ].map(([t, x, y, w]) => ({t, b: [x, y, w, 60]})),
  });
const pair = [realOf('then', 'photo', [2400, 3000]), realOf('now', 'photo', [2400, 3000])];
const withReal = {
  ...photos,
  plates: {
    ...photos.plates,
    't.wide': realOf('wide', 'clip', [1920, 1080], {
      fps: 30,
      frames: 180,
      files: Array.from({length: 180}, (_, i) => `real/t/wide/f-${String(i).padStart(4, '0')}.webp`),
    }),
    't.tiny': realOf('tiny', 'photo', [500, 300]),
    't.photo': realOf('photo', 'photo', [2400, 1600]),
    't.page': page('page'),
    't.change': {...pair[0], real: {...pair[0].real, of: pair}},
    't.pages': {...page('one'), real: {...page('one').real, of: [page('one'), page('two')]}},
  },
};
const realFilm = (shot, narration = 'So {one}look here: {two}the robot can {three}drive alone, yes.') => ({
  film: 'test',
  scenes: [{id: 'a', narration: {en: narration, te: narration}, shots: [{at: '@start', about: 'x', ...shot}]}],
});
const planReal = (film, lang = 'en') => planFilm(film, lang, estimateWords(film, lang), REGISTRY, withReal);
test('real material: older films are drawn from the same code as before it was there', () => {
  const old = codeOf([{use: 'laptop', screens: {main: {app: 'chat'}}}]);
  const own = codeOf([{use: 'clip', screens: {}}]);
  const index = join(KIT, 'shots/index.ts');
  for (const name of ['clip', 'picture', 'post', 'real']) assert.ok(!old.files.shots.has(name), name);
  assert.ok(own.files.shots.has('clip') && own.files.shots.has('real') && !own.files.shots.has('post'));
  assert.ok(!/clip|picture|post|real material/.test(ownLines(index, old.files)));
  assert.notEqual(old.print, own.print);
});
test('real material: a video may stand longer, says when it is over, and its texts are one for each language', () => {
  const film = realFilm({
    use: 'clip',
    plate: 't.wide',
    title: {en: 'It drives', te: 'ఇది నడుస్తుంది'},
    do: [
      {
        at: 'two',
        act: 'ring',
        follow: [
          [0, 100, 100, 200, 200],
          [2, 300, 100, 200, 200],
        ],
      },
    ],
  });
  const [en, te] = ['en', 'te'].map((l) => planReal(film, l));
  assert.deepEqual([en.problems, te.problems], [[], []]);
  assert.deepEqual([en.shots[0].extra.title, te.shots[0].extra.title], ['It drives', 'ఇది నడుస్తుంది']);
  film.scenes[0].shots[0].from = 3;
  assert.match(planReal(film).problems.join(), /the clip is 6\.0 s long and over .* before the picture ends/);
  film.scenes[0].shots[0].stay = true;
  assert.deepEqual(planReal(film).problems, []);
});
test('real material: the marker finds the words and has their spoken times', () => {
  const plan = planReal(
    realFilm(
      {use: 'post', plate: 't.page', do: [{at: 'two', act: 'mark', words: 'the robot can'}]},
      '{two}The robot can.',
    ),
  );
  assert.deepEqual(plan.problems, []);
  assert.equal(plan.shots[0].acts[0].beats.length, 3);
});
test('real material: what an author writes wrong is said in plain words', () => {
  const bad = (shot, words) => {
    const got = planReal(realFilm(shot)).problems.join('\n');
    assert.ok(got.includes(words), `wanted "${words}", got:\n${got}`);
  };
  const [c, p, d] = [
    {use: 'clip', plate: 't.wide'},
    {use: 'picture', plate: 't.photo'},
    {use: 'post', plate: 't.page'},
  ];
  bad({...c, plate: 'desk'}, 'is a photograph of the library');
  bad({...c, plate: 't.photo'}, 'use "picture"');
  bad({...c, speed: 5}, '"speed" is 0.25 to 2');
  bad({...c, do: [{at: 'one', act: 'ring'}]}, 'needs to know where');
  bad({...c, do: [{at: 'one', act: 'ring', box: [5000, 5000, 100, 100]}]}, 'outside of the picture');
  bad({...c, do: [{at: 'one', act: 'arrow', box: [1, 1, 100, 100], from: 'above'}]}, '"from" is right');
  bad(
    {
      ...c,
      do: [
        {
          at: 'one',
          act: 'ring',
          follow: [
            [1, 1, 1, 9, 9],
            [0, 1, 1, 9, 9],
          ],
        },
      ],
    },
    'in the order of time',
  );
  bad({...c, title: 'नमस्ते'}, 'neither Latin nor Telugu');
  bad({...c, title: 'A title that goes on and on and never comes to its end'}, '46 at most');
  bad({...c, do: [{at: 'one', act: 'glow', spot: [1, 1]}]}, 'does nothing on a real picture');
  bad({...p, plate: 't.tiny'}, 'it would look soft');
  bad({...p, do: [{at: 'one', act: 'wipe'}]}, 'need a set of two');
  bad({use: 'picture', plate: 't.change', show: 'beside'}, '"show" is');
  bad({...d, do: [{at: 'one', act: 'mark', words: 'the cat'}]}, 'do not stand on it like that');
  bad({...d, do: [{at: 'one', act: 'next'}]}, 'a set has several');
  bad(
    {
      use: 'post',
      plate: 't.pages',
      do: [
        {at: 'one', act: 'next'},
        {at: 'two', act: 'next'},
      ],
    },
    '"next" comes 2 times',
  );
  bad({...d, count: {to: 5, what: 'likes'}}, 'needs its day');
  bad({...d, do: [{at: 'one', act: 'count'}]}, 'needs the field "count"');
});
test('real material: every file of a set and of a video is named in the entry, where whoever packs a film looks', () => {
  const names = (n) => new Set(JSON.stringify(withReal.plates[n]).match(/"([^"]+\.webp)"/g));
  assert.equal(names('t.wide').size, 182);
  assert.equal(names('t.change').size, 4);
});
// ---------------------------------------------------------------- true labels, grounds, closer shots after a lean (version 2)
const is = (item, kind, more = {}) => ({...item, real: {...item.real, is: kind, ...more}});
const kindsOf = {
  ...withReal,
  plates: {
    ...withReal.plates,
    't.true': is(realOf('true', 'photo', [2400, 1600]), 'photo'),
    't.still': is(realOf('still', 'photo', [1920, 1080]), 'still'),
    't.chart': is(realOf('chart', 'photo', [2400, 1600]), 'chart'),
    't.ours': is(realOf('ours', 'photo', [2400, 1600]), 'drawing', {
      sources: {en: 'Your Channel', te: 'Your Telugu Channel'},
    }),
    't.study': is(realOf('study', 'photo', [2400, 1600]), 'chart', {
      label: {en: 'Chart of the study', te: 'Study chart'},
    }),
    't.tall': is(realOf('tall', 'photo', [2160, 3840]), 'photo'),
    't.half': is(realOf('half', 'photo', [700, 690]), 'still'),
    't.both': {
      ...is(pair[0], 'photo'),
      real: {...is(pair[0], 'photo').real, of: [is(pair[0], 'photo'), is(pair[1], 'chart')]},
    },
  },
};
const planKinds = (film, lang = 'en') => planFilm(film, lang, estimateWords(film, lang), REGISTRY, kindsOf);
test('labels: the kind of a piece gives its label in both languages; a film from before the kinds has the old one', () => {
  const label = (plate, lang) => planKinds(realFilm({use: 'picture', plate}), lang).shots[0].extra.label;
  assert.deepEqual(
    ['t.true', 't.still', 't.chart', 't.ours', 't.study'].map((p) => label(p, 'en')),
    ['Real photo', 'Real video, still', 'Company chart', 'Our drawing', 'Chart of the study'],
  );
  assert.deepEqual(
    ['t.ours', 't.study'].map((p) => label(p, 'te')),
    ['మా drawing', 'Study chart'],
  );
  assert.equal(
    planKinds(realFilm({use: 'picture', plate: 't.ours'}), 'te').shots[0].extra.source,
    'Your Telugu Channel',
  );
  assert.deepEqual(planKinds(realFilm({use: 'picture', plate: 't.photo'})).shots[0].extra, {});
});
test('labels: an untrue one stops the film, and in version 2 a piece without its kind', () => {
  const said = (shot, more = {}) =>
    planKinds({...realFilm(shot), ...more})
      .problems.filter((p) => !/frames \(/.test(p))
      .join('\n');
  for (const label of ['Real photo', 'Real photo, our edit', 'నిజమైన photo'])
    for (const plate of ['t.chart', 't.still', 't.ours'])
      assert.match(
        said({use: 'picture', plate, label}),
        /says this is a real photograph, but material\.json says/,
        `${label} ${plate}`,
      );
  assert.equal(said({use: 'picture', plate: 't.true', label: 'Real photo, our edit'}), '');
  assert.equal(said({use: 'picture', plate: 't.still', label: 'Real video, still'}), '');
  assert.match(said({use: 'picture', plate: 't.both'}), /not of one kind \(a real photograph, a chart\)/);
  assert.equal(said({use: 'picture', plate: 't.photo'}), '');
  assert.match(said({use: 'picture', plate: 't.photo'}, {version: 2}), /nobody has said what t\.photo is/);
  assert.match(said({use: 'picture', plate: 't.true'}, {version: 3}), /"version" is 2/);
  assert.match(said({use: 'art', plate: 't.true'}), /"art" is for our own pictures/);
});
test('the small word: on our own pictures, in the fingerprint, and only films with it are drawn with its file', () => {
  const film = good();
  const [none, one] = [
    planOf(film),
    planOf({
      ...film,
      scenes: [{...film.scenes[0], shots: film.scenes[0].shots.map((s, i) => (i ? s : {...s, word: true}))}],
    }),
  ];
  assert.deepEqual(one.problems, []);
  assert.notEqual(JSON.stringify(drawnFrom(one, 0, 20)), JSON.stringify(drawnFrom(none, 0, 20)));
  assert.ok(codeOf(one.shots).files.shots.has('small') && !codeOf(none.shots).files.shots.has('small'));
  assert.ok(!/small|withWord/.test(ownLines(join(KIT, 'shots/index.ts'), codeOf(none.shots).files)));
  wrong((f) => (f.scenes[0].shots[0].word = {at: 'middle'}), '"at" is left, right or low');
  wrong((f) => (f.scenes[0].shots[0].word = {txt: 'x'}), 'unknown "txt"');
  assert.match(
    unmarked(
      planOf({
        ...film,
        scenes: [
          {...film.scenes[0], shots: film.scenes[0].shots.map((s) => ({...s, about: 'the office of Microsoft'}))},
        ],
      }),
    ).join(),
    /our own picture \(hands\) beside Microsoft/,
  );
  assert.deepEqual(
    unmarked(
      planOf({
        ...film,
        scenes: [
          {
            ...film.scenes[0],
            shots: film.scenes[0].shots.map((s) => ({
              ...s,
              about: 'the office of Microsoft',
              ...(s.screen ? {screen: {...s.screen, mark: 'our drawing'}} : {}),
            })),
          },
        ],
      }),
    ),
    [],
  );
  assert.deepEqual(unmarked(none), []);
});
test('enlarged: measured where the picture stands in the end', () => {
  const film = realFilm({use: 'picture', plate: 't.half', fill: true});
  assert.match(planKinds(film).problems.join(), /enlarged 5\.6 times in 4K, 3\.4 at most/);
  film.scenes[0].moments = [{id: 'M1', from: '@start', to: '@end', style: 'split', room: 'desk'}];
  assert.ok(!/enlarged/.test(planKinds(film).problems.join()), planKinds(film).problems.join());
});
test('version 2: a closer shot after a lean goes to its own crop, and a box on a picture that fills the film is seen whole', () => {
  const film = realFilm({
    use: 'picture',
    plate: 't.tall',
    do: [{at: 'one', act: 'lean', to: {box: [500, 600, 1100, 1900]}}],
  });
  film.scenes[0].shots.push({at: 'three', closer: true, about: 'y', crop: {focus: [400, 400], zoom: 1.4}});
  const [old, now] = [planKinds(film), planKinds({...film, version: 2})];
  assert.deepEqual(old.shots[1].before, 'screen');
  assert.equal(old.shots[1].acts.filter((a) => a.act === 'lean').length, 1);
  assert.match(unseen(old).join(), /its crop .* is never seen/);
  assert.deepEqual(
    [now.shots[1].before, now.shots[1].acts.filter((a) => a.act === 'lean'), unseen(now)],
    [{box: [500, 600, 1100, 1900]}, [], []],
  );
  const s = (plan) =>
    REGISTRY.shots.picture.framing(plan.shots[0], {box: [500, 600, 1100, 1900]}, [56, 550, 1024, 1320]).s;
  assert.ok(Math.abs(s(old) - 0.5) < 1e-6 && Math.abs(s(now) - 1080 / 1100) < 1e-6, `${s(old)} ${s(now)}`);
});
const PICTURES = `import cv2, sys, numpy as np
d = sys.argv[1]
y, x = np.mgrid[0:800, 0:1200]
cv2.imwrite(d + '/a.png', np.dstack([x // 5, y // 4, np.full_like(x, 200)]).astype(np.uint8))
cv2.imwrite(d + '/b.png', np.full((800, 1200, 3), 30, np.uint8))`;
const python = spawnSync(PYTHON, ['-I', '-c', 'import cv2, numpy'], {encoding: 'utf8'}).status === 0;
test(
  'import: the kind, a ground out of another piece, marks; the same bytes keep their date and the entry stays as it was',
  {skip: !python && 'no python with cv2'},
  () => {
    const dir = mkdtempSync(join(tmpdir(), 'kit-import-'));
    try {
      for (const d of ['m', 'data/public']) mkdirSync(join(dir, d), {recursive: true});
      writeFileSync(join(dir, 'kit.json'), JSON.stringify({data: 'data'}));
      writeFileSync(join(dir, 'data/photos.json'), '{"plates": {}, "tall": {}}');
      assert.equal(spawnSync(PYTHON, ['-I', '-c', PICTURES, join(dir, 'm')]).status, 0);
      const items = [
        {id: 'a', kind: 'photo', file: 'a.png', credit, marks: [[100, 50, 200, 40]], crop: [50, 0, 1150, 800]},
        {id: 'b', kind: 'chart', file: 'b.png', credit, ground: 'a'},
      ];
      const run = (list, ...more) => {
        writeFileSync(join(dir, 'm/material.json'), JSON.stringify({film: 't', items: list}));
        const r = spawnSync(PYTHON, ['-I', join(KIT, 'real/import.py'), join(dir, 'm'), ...more], {
          encoding: 'utf8',
          env: {...process.env, KIT_CONFIG: join(dir, 'kit.json')},
        });
        return {out: r.stdout + r.stderr, code: r.status, plates: json(join(dir, 'data/photos.json')).plates};
      };
      const files = () =>
        ['a/photo', 'a/ground', 'b/photo', 'b/ground'].map((f) => {
          const p = join(dir, 'data/public/real/t', `${f}.webp`);
          return [statSync(p).mtimeMs, readFileSync(p).length];
        });
      const one = run(items);
      assert.equal(one.code, 0, one.out);
      assert.deepEqual(
        [one.plates['t.a'].real.is, one.plates['t.b'].real.is, one.plates['t.a'].real.marks],
        ['photo', 'chart', [[50, 50, 200, 40]]],
      );
      assert.ok(
        one.plates['t.b'].real.hard.every((row) => /^[0-3]{16}$/.test(row)) &&
          one.plates['t.a'].real.hard.some((row) => /[6-9a-f]/.test(row)),
      );
      const was = files();
      assert.notEqual(was[1][1], was[3][1]);
      utimesSync(join(dir, 'm/a.png'), new Date(1e12), new Date(1e12));
      const two = run(items, '--again');
      assert.deepEqual([files(), two.plates], [was, one.plates]);
      assert.match(run([items[0], {...items[1], ground: 'c'}]).out, /there is no single piece "c"/);
      assert.match(run([items[0], {...items[1], kind: 'graph'}]).out, /"kind" is clip, photo/);
      assert.match(run([items[0], {...items[1], kind: 'clip'}]).out, /"clip" is a video file/);
    } finally {
      rmSync(dir, {recursive: true, force: true});
    }
  },
);
