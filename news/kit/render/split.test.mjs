// node --test news/kit/render/split.test.mjs   the form "split": the presenter below from the first frame to the last. No browser.
import './test-workshop.mjs';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {test} from 'node:test';
import {codeOf, core, json, KIT, ownLines, photos, PYTHON, WORK} from './lib.mjs';
import {drawnFrom} from './print.mjs';

const kit = await core();
const {planFilm, estimateWords, REGISTRY, captionCards, fillsAbove, SPLIT, JUMP, setStage} = kit;
const credit = {
  what: 'x',
  url: 'https://x.example',
  author: 'NASA',
  date: '2025-01-01',
  license: 'Public domain',
  credit: 'NASA',
};
const realOf = (id, kind, is, size, more = {}) => ({
  size,
  photo: `real/robots/${id}/photo.webp`,
  fg: null,
  screens: {},
  points: {},
  paper: {},
  pieces: {},
  room: 'desk',
  real: {
    film: 'robots',
    id,
    kind,
    is,
    ground: `real/robots/${id}/ground.webp`,
    dark: false,
    was: size,
    credit,
    source: 'NASA',
    ...more,
  },
});
const clip = (id, size, frames) =>
  realOf(id, 'clip', 'clip', size, {
    fps: 30,
    frames,
    files: Array.from({length: frames}, (_, i) => `real/robots/${id}/f-${String(i).padStart(4, '0')}.webp`),
  });
const words = 'India AI Impact Summit 2026: 20,000 GPUs'
  .split(' ')
  .map((t, i) => ({t, b: [100 + 220 * (i % 5), 400 + 100 * Math.floor(i / 5), 200, 60]}));
/** The material of the example, as real/import.py would write it. */
const own = {
  ...photos,
  plates: {
    ...photos.plates,
    'robots.rover': clip('rover', [1920, 1080], 135),
    'robots.weld': clip('weld', [2160, 1900], 78),
    'robots.dome': clip('dome', [1620, 2880], 69),
    'robots.summit': realOf('summit', 'photo', 'photo', [2200, 1569]),
    'robots.globe': realOf('globe', 'photo', 'photo', [2200, 1451]),
    'robots.headline': realOf('headline', 'post', 'page', [2010, 1920], {words}),
  },
};
const example = json(join(KIT, 'examples/split-film.json'));
const planOf = (film, lang = 'en') => planFilm(film, lang, estimateWords(film, lang), REGISTRY, own);
/** The example with something else in it. */
const with_ = (change) => {
  const f = structuredClone(example);
  change(f.scenes, f);
  return f;
};
const bad = (change, text, lang = 'en') => {
  const got = planOf(with_(change), lang).problems.join('\n');
  assert.ok(got.includes(text), `wanted "${text}", got:\n${got}`);
};

test('the example: both languages, no gap, every second moment nearer, the finished line at the end', () => {
  for (const lang of ['en', 'te']) {
    const p = planOf(example, lang);
    assert.deepEqual(p.problems, [], lang);
    assert.equal(p.form, 'split');
    assert.equal(p.moments[0].from, 0);
    p.moments.forEach((m, i) => {
      assert.equal(m.to, p.moments[i + 1]?.from ?? p.frames);
      assert.equal(m.near, i % 2 ? JUMP.near : undefined);
      assert.equal(m.style, 'split');
    });
    assert.equal(p.moments.at(-1).line, `${lang}/subscribe-${lang}`);
    assert.ok(p.shots.every((x) => x.moment && x.style === 'split'));
  }
});
test('a frame without the presenter, another layout, a long moment are refused in plain words', () => {
  bad((s) => {
    s[1].moments = [];
  }, 'nobody speaks below from f');
  bad((s) => {
    s[1].moments = [];
  }, 'Let S1 end at the cue where S3 begins');
  bad((s) => {
    s[0].moments[0].from = 'eyes';
  }, 'S1 has to begin at "@start"');
  bad((s) => {
    s[3].moments[0].to = 'miss';
    delete s[3].moments[0].line;
  }, 'S4 has to end at "@end"');
  bad((s) => {
    delete s[1].moments[0].style;
    delete s[1].moments[0].room;
  }, 'only moments with "style": "split"');
  bad((s) => {
    s[1].moments = [];
    s[2].moments = [];
    s[0].moments[0].to = 'end.line';
  }, '420 (14 s) at most');
  bad((s, f) => {
    f.form = 'halves';
  }, '"form" is "split"');
  bad((s, f) => {
    delete f.version;
  }, 'has "version": 2');
});
test('the pictures above: over 3 s and under 1.4 s are notes, over 4 s is refused, six large words at most', () => {
  const p = planOf(
    with_((s) => {
      s[1].shots.splice(2);
      s[1].narration.en = '{weld}This one builds. {dome}And this is only one piece of it: {big}look how big it is!';
    }),
  );
  assert.ok(
    p.notes.some((n) => /over 3 s, better two pictures: .*rocket\.2/.test(n)),
    p.notes.join('\n'),
  );
  assert.ok(p.notes.some((n) => n.includes('under 1.4 s, hardly seen')));
  assert.deepEqual(
    p.problems.filter((x) => !x.includes('the clip is')),
    [],
  );
  bad((s) => {
    s[1].shots.splice(1);
    s[1].shots[0].stay = true;
  }, '4.0 s at most in a "split" film');
  bad((s) => {
    s[0].shots[0].title = 'This robot drives all by itself now';
  }, 'has 7 words, 6 at most');
  // a photograph may stand 3 seconds and a little with nothing on it: no word of 90 or 75 frames here
  assert.ok(
    !planOf(
      with_((s) => {
        s[2].shots.splice(2, 1);
      }),
    ).problems.some((x) => /90 at most|nothing changes/.test(x)),
  );
});
test('what is large enough fills the upper half; what would lose too much, a chart, a small piece keep their shape', () => {
  setStage(undefined, 'split');
  const P = (w, h, is = 'clip') => ({size: [w, h], real: {is}});
  assert.equal(fillsAbove(P(1920, 1080)), true);
  assert.equal(fillsAbove(P(1080, 1920)), true);
  assert.equal(fillsAbove(P(1280, 720)), true);
  assert.equal(fillsAbove(P(640, 360)), undefined, 'too small');
  assert.equal(fillsAbove(P(2560, 1080)), undefined, 'more than half would be cut away');
  assert.equal(fillsAbove(P(1920, 1080, 'chart')), undefined);
  assert.equal(fillsAbove(P(1920, 1080), {box: [0, 0, 1900, 1000]}), undefined, 'the author wants to see all of it');
  assert.equal(fillsAbove(P(1920, 1080), {box: [400, 0, 1000, 1000]}), true);
  setStage();
  const shots = planOf(example).shots;
  assert.equal(shots.find((x) => x.id === 'rocket.1').extra.fill, true);
  assert.equal(shots.find((x) => x.id === 'india.3').extra.fill, undefined);
  assert.equal(
    planOf(
      with_((s) => {
        s[1].shots[0].fill = false;
      }),
    ).shots.find((x) => x.id === 'rocket.1').extra.fill,
    false,
  );
});
test('captions on the seam: large, two to five words, one alone only when it is said alone; English and Telugu', () => {
  for (const lang of ['en', 'te']) {
    const {cards} = planOf(example, lang);
    for (const c of cards) {
      const n = c.text.split(' ').length;
      assert.ok(n <= 5, c.text);
      assert.ok(c.size >= 78, `${c.text} ${c.size}`);
      assert.ok(c.tokens.reduce((a, t) => a + t.width + 0.3 * c.size, 0) <= kit.TYPE.max + 60, c.text);
    }
    assert.ok(
      cards.filter((c) => c.text.split(' ').length < 2).length <= (lang === 'en' ? 0 : 2),
      cards.map((c) => c.text).join(' | '),
    );
  }
  const say = (text) => {
    const film = {film: 't', scenes: [{id: 'a', narration: {en: text}, shots: []}]};
    const w = estimateWords(film, 'en');
    return captionCards(w.words, {}, w.frames, 'en').cards.map((c) => c.text);
  };
  setStage(undefined, 'split');
  const cut = say('It was found on the island, again. Wait! Nobody knows how it got to that place.');
  assert.ok(cut.includes('Wait!') && cut.every((t) => t === 'Wait!' || t.includes(' ')), cut.join(' | '));
  setStage();
});
test('the box of a Telugu word reaches under its lowest sign: a second consonant, and the hook of the vowel sign ai', () => {
  const down = (text) => {
    const film = {film: 't', scenes: [{id: 'a', narration: {te: text}, shots: []}]};
    const w = estimateWords(film, 'te');
    return Math.min(...captionCards(w.words, {}, w.frames, 'te').cards.map((c) => c.pill.down));
  };
  assert.ok(down('మన మాట') < 0.3);
  // measured in Anek Telugu 800: the hook of ai goes 0.37 em under the line
  for (const word of ['పాడైన', 'మీరైతే', 'మొదలైంది', 'కష్టమైన']) assert.ok(down(word) >= 0.4, `${word} ${down(word)}`);
});
test('the stage of one film does not stay for the next; the form is in the fingerprint, an older film has none', () => {
  const p = planOf(example);
  const seam = [...kit.CAPTION_SEAM];
  const old = planOf(json(join(KIT, 'examples/layouts.json')));
  assert.notDeepEqual([...kit.CAPTION_SEAM], seam);
  assert.equal(kit.TYPE.size, 78);
  assert.ok(!('form' in old));
  assert.equal(drawnFrom(p, 0, 60).at(-1), 'split');
  assert.notEqual(drawnFrom(old, 0, 30).at(-1), 'split');
  const other = structuredClone(p);
  other.moments[1].near = 1.2;
  assert.notDeepEqual(
    drawnFrom(other, p.moments[1].from, p.moments[1].to),
    drawnFrom(p, p.moments[1].from, p.moments[1].to),
  );
});
test('the caption clears the hair, also when the picture is nearer; the eyes keep their height', () => {
  setStage(undefined, 'split');
  const {k, head} = kit.PLACE.split;
  const eyes = head + kit.EYES * 1290 * k;
  assert.ok(eyes - (eyes - head) * JUMP.near * (1 + JUMP.drift) >= kit.CAPTION_SEAM[3] - 3);
  assert.ok(kit.CAPTION_SEAM[2] <= 944, 'YouTube has its buttons there');
  assert.ok(head + (1060 - 0.03 * 1290) * k > 1920, 'the shortened pictures reach the lower edge');
  setStage();
});
test('equal pictures are made once and stored once; --slim keeps the shape honest', () => {
  const dir = mkdtempSync(join(WORK, 'test-'));
  const py = (...a) => {
    const r = spawnSync(PYTHON, a, {encoding: 'utf8'});
    assert.equal(r.status, 0, r.stderr);
    return r.stdout;
  };
  try {
    mkdirSync(join(dir, 'in'));
    py(
      '-c',
      `from PIL import Image\nimport shutil\nfor k in range(6):\n a=Image.new('RGBA',(984,1058),(0,0,0,0)); a.paste((90+20*(k//2),60,40,255),(300,30,700,1058)); a.save(r'${dir}/in/f-%04d.webp'%k)`,
    );
    py(
      join(KIT, 'render/pictures.py'),
      'slim',
      join(dir, 'in'),
      join(dir, 'out'),
      '6',
      'm',
      '{"rows": 0.8217, "quality": 90}',
    );
    const files = readdirSync(join(dir, 'out')).filter((f) => f.endsWith('.webp'));
    assert.equal(files.length, 6);
    assert.equal(new Set(files.map((f) => statSync(join(dir, 'out', f)).ino)).size, 3);
    assert.equal(
      py('-c', `from PIL import Image\nprint(Image.open(r'${dir}/out/f-0001.webp').size)`).trim(),
      '(984, 869)',
    );
    py(
      join(KIT, 'render/pictures.py'),
      'shadow',
      join(dir, 'in'),
      join(dir, 'sh'),
      '6',
      'm',
      '{"canvas": [1200, 1290], "head": true}',
    );
    const head = json(join(dir, 'sh/head.json'));
    assert.ok(Math.abs(head.top - 30 / 1058) < 0.003 && Math.abs(head.mid - 500 / 984) < 0.003, JSON.stringify(head));
  } finally {
    rmSync(dir, {recursive: true, force: true});
  }
});
test('the light of the room in the browser: warm on the side of the lamp, darker low down, nothing outside the person', async () => {
  const {build} = await import('esbuild');
  const out = await build({
    entryPoints: [join(KIT, 'video/Lit.tsx')],
    bundle: true,
    write: false,
    format: 'esm',
    platform: 'node',
    jsx: 'automatic',
    packages: 'external',
    absWorkingDir: KIT,
  });
  const file = join(KIT, `.node-lit-${process.pid}.mjs`);
  writeFileSync(file, out.outputFiles[0].text);
  try {
    const {light} = await import(file);
    const [w, h] = [200, 215];
    const make = (lamp) => {
      const d = new Uint8ClampedArray(w * h * 4);
      for (let y = 20; y < h; y++) for (let x = 50; x < 150; x++) d.set([120, 120, 120, 255], (y * w + x) * 4);
      light(d, w, h, h, lamp);
      return (x, y) => [...d.subarray((y * w + x) * 4, (y * w + x) * 4 + 4)];
    };
    const [l, r] = [make('left'), make('right')];
    assert.ok(l(60, 60)[0] > l(60, 60)[2] + 10 && l(60, 60)[0] > l(140, 60)[0], 'warm at the lamp');
    assert.ok(l(100, 60)[1] > l(100, 205)[1] + 10, 'darker low down');
    assert.equal(l(10, 60)[3], 0);
    assert.ok(Math.abs(l(60, 60)[0] - r(139, 60)[0]) <= 2, 'a lamp on the right is the mirror');
  } finally {
    rmSync(file, {force: true});
  }
  assert.ok(!/Math\.random|Date\b|filter:/.test(readFileSync(join(KIT, 'video/Lit.tsx'), 'utf8')));
  assert.ok(SPLIT.longest === 120);
});
/** The first picture of the example with the share arrow on it. */
const arrow = (more = {}) =>
  with_((s) => {
    s[0].shots[0].do = [{at: '@start', act: 'share', after: 4, ...more}];
  });
test('the share arrow: planned in both languages, one text each, and only films that have it are drawn with its file', () => {
  const none = planOf(
    with_((s) => {
      delete s[0].shots[0].do;
    }),
  );
  for (const lang of ['en', 'te']) {
    const p = planOf(arrow({text: {en: 'TO ONE FRIEND', te: 'ఒక FRIEND కి'}}), lang);
    assert.deepEqual(p.problems, [], lang);
    assert.equal(p.shots[0].acts.find((a) => a.act === 'share').text, lang === 'en' ? 'TO ONE FRIEND' : 'ఒక FRIEND కి');
    assert.ok(codeOf(p.shots).files.shots.has('sharing'));
    assert.ok(p.sounds.some((x) => x.sound === 'bubble'));
  }
  const {files} = codeOf(none.shots);
  assert.ok(!files.shots.has('sharing'));
  assert.ok(!/sharing|withShare|shareBox/.test(ownLines(join(KIT, 'shots/index.ts'), files)));
  assert.notEqual(JSON.stringify(drawnFrom(planOf(arrow()), 0, 20)), JSON.stringify(drawnFrom(none, 0, 20)));
});
test('the share arrow: what an author writes wrong is said in plain words', () => {
  const said = (more, text) => {
    const got = planOf(arrow(more)).problems.join('\n');
    assert.ok(got.includes(text), `wanted "${text}", got:\n${got}`);
  };
  said({words: 'x'}, 'unknown field "words"');
  said({place: 'top'}, '"place" is right, left, high-right, high-left');
  said({text: 'SEND THIS TO ONE FRIEND'}, 'has 5 words, 4 at most');
  said({text: 'INTERNATIONALLY CONNECTED FRIENDS'}, 'letters, 24 at most');
  said({text: 'TO ONE → FRIEND'}, 'neither Latin nor Telugu');
  said({text: ''}, 'leave it away for the arrow alone');
  said({until: '@end'}, 'no "until"');
  bad((s) => {
    s[0].shots[0].do = [1, 2].map((n) => ({at: '@start', act: 'share', after: 4 * n}));
  }, 'one in a shot');
  bad((s) => {
    const does = [{at: '@start', act: 'share'}];
    s[0].shots[0] = {at: '@start', use: 'photo', plate: 'racks', about: 'x', do: does};
  }, 'no action "share" here');
});
test('the share arrow keeps clear of the caption, the title rows, the seam and YouTube\'s buttons, in every layout', () => {
  for (const [form, zone, caption] of [
    [undefined, 'SUBJECT', 'CAPTION'],
    [undefined, 'ABOVE', null],
    [undefined, 'ABOVE_SEAM', 'CAPTION_SEAM'],
    ['reel', 'SUBJECT', 'CAPTION'],
    ['reel', 'ABOVE_SEAM', 'CAPTION_SEAM'],
  ]) {
    setStage(undefined, form);
    for (const place of ['right', 'left', 'high-right', 'high-left']) {
      const b = kit.shareBox(place, kit[zone]);
      const [x0, y0, x1, y1] = [b.x - b.r, b.y - b.r, b.x + b.r, b.y + b.r];
      const where = `${form} ${zone} ${place}: ${[x0, y0, x1, y1]}`;
      assert.ok(x0 >= 56 && x1 <= 1024 && y0 >= 400, where);
      assert.ok(y1 <= (caption ? kit[caption][1] : kit.ABOVE[3]) - 24, where);
      for (const [a0, c0, a1, c1] of kit.BLOCKED) assert.ok(x1 <= a0 || x0 >= a1 || y1 <= c0 || y0 >= c1, where);
      assert.ok(b.room >= 500, where);
    }
  }
  setStage();
});
