// node --test news/kit/render/reel.test.mjs   look B, the form "reel": the presenter below in about 40 percent of the time, between that the picture has the whole screen. No browser.
import './test-workshop.mjs';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {readFileSync, rmSync, writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {test} from 'node:test';
import {core, filesOf, json, KIT, photos, PYTHON} from './lib.mjs';
import {drawnFrom} from './print.mjs';

const kit = await core();
const {planFilm, estimateWords, REGISTRY, CALM, REEL, SPLIT, JUMP, piecesOfClip, setStage, setPhotos, placeOf} = kit;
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
const [d1, d2] = ['delhi-1989', 'delhi-2018'].map((id) => realOf(id, 'photo', 'photo', [2400, 3000]));
const set = {...d1, real: {...d1.real, is: undefined, of: [d1, d2]}};
const ring = [68, 24, 88, 24, 90, 8, 77, 8, 68, 24];
const map = {
  ...d1,
  size: [6144, 3072],
  real: undefined,
  map: {
    base: ['maps/earth.webp', 'maps/earth-air.webp'],
    sheets: [
      {
        file: 'maps/nasa-7-85-47-16x16.webp',
        z: 7,
        src: 'nasa',
        box: [0.6640625, 0.3671875, 0.7890625, 0.4921875],
        px: [4096, 4096],
      },
    ],
    areas: {india: [ring]},
  },
};
const own = {
  ...photos,
  plates: {
    ...photos.plates,
    'robots.rover': clip('rover', [1920, 1080], 135),
    'robots.weld': clip('weld', [2160, 1900], 78),
    'robots.dome': clip('dome', [1620, 2880], 69),
    'robots.clock': {
      ...clip('clock', [1080, 1920], 138),
      real: {...clip('clock', [1080, 1920], 138).real, is: 'drawing'},
    },
    'robots.small': clip('small', [480, 270], 200),
    'robots.summit': realOf('summit', 'photo', 'photo', [2200, 1569]),
    'robots.globe': realOf('globe', 'photo', 'photo', [2200, 1451]),
    'robots.headline': realOf('headline', 'post', 'page', [2010, 1920], {words}),
    'robots.delhi': set,
    'map-ex-reel': map,
  },
};
const example = json(join(KIT, 'examples/reel-film.json'));
const planOf = (film, lang = 'en') => planFilm(film, lang, estimateWords(film, lang), REGISTRY, own);
const with_ = (change) => {
  const f = structuredClone(example);
  change(f.scenes, f);
  return f;
};
const problems = (change, lang = 'en') => planOf(with_(change), lang).problems.join('\n');
const bad = (change, text, lang = 'en') => {
  const got = problems(change, lang);
  assert.ok(got.includes(text), `wanted "${text}", got:\n${got}`);
};
const shot = (p, id) => p.shots.find((x) => x.id === id);

test('the example: both languages, the same blocks, 34 to 46 percent of the presenter, over 90 percent real, both layouts, the finished line at the end', () => {
  const plans = ['en', 'te'].map((l) => planOf(example, l));
  for (const p of plans) {
    assert.deepEqual(p.problems, [], p.lang);
    assert.equal(p.form, 'reel');
    assert.equal(p.moments[0].from, 0);
    assert.equal(p.moments.at(-1).to, p.frames);
    assert.ok(p.moments.at(-1).line.includes('thanks'));
    const there = p.moments.reduce((n, m) => n + m.frames, 0) / p.frames;
    assert.ok(there >= 0.34 && there <= 0.46, `${there}`);
    assert.ok(
      p.notes.some((n) => /real: 9\d percent of the seconds .*ours \d/.test(n)),
      p.notes.join('\n'),
    );
    p.moments.forEach((m, i) => assert.equal(m.near, i % 2 ? JUMP.near : undefined));
    for (const x of p.shots) {
      const m = p.moments.find((q) => x.from >= q.from && x.from < q.to);
      assert.equal(x.style, m ? 'split' : undefined, x.id);
      assert.ok(!m || x.to <= m.to, x.id);
    }
  }
  assert.deepEqual(...plans.map((p) => p.moments.map((m) => m.id)));
});
test('the first and the last picture, a stretch without the presenter, a short block, a short gap, their share', () => {
  bad((s) => {
    s[0].moments[0].from = 'eyes';
  }, 'the presenter is not on the first picture');
  bad((s) => {
    s[3].moments.pop();
  }, 'the presenter is not on the last picture');
  bad((s) => {
    s[0].moments[0].to = 'eyes';
  }, '(3.5 s) at least');
  bad((s) => {
    s[1].moments = [{id: 'SX', from: 'clock', to: 'india.catch', style: 'split', room: 'desk'}];
    s[0].moments[0].to = 'rocket.tired';
  }, '3 s at least');
  bad((s) => {
    for (const x of s) x.moments = [];
  }, "needs the presenter's moments");
  bad((s) => {
    delete s[2].moments[0].style;
    delete s[2].moments[0].room;
  }, 'only moments with "style": "split"');
  bad((s) => {
    s[0].moments[0].to = {en: 'cable', te: 'eyes'};
  }, 'is one for both languages');
  // counted by share.ts, with its limits and as notes, as in look A: nothing is counted a second time here
  const p = planOf(
    with_((s) => {
      s[2].moments = [];
      s[3].moments.shift();
    }),
  );
  assert.deepEqual(p.problems, []);
  assert.equal(
    p.notes.filter((n) => /the presenter is on the screen for \d+ percent of the time, 34 to 46 are right/.test(n))
      .length,
    1,
  );
  assert.equal(p.notes.filter((n) => /\d s without the presenter, from S1 to S4 .*14\.0 s at most/.test(n)).length, 1);
});
test('a change of the layout is a hard cut at a cut: a shot over it and a whip are refused, a closer shot goes on with the same video but not with the camera', () => {
  bad((s) => {
    s[2].shots.splice(2, 1);
  }, 'there is no cut at {come}');
  bad((s) => {
    s[1].shots[0].enter = 'whip';
    s[0].moments[0].to = 'rocket.weld';
  }, 'the layout changes here, that is a hard cut');
  const p = planOf(example);
  const [a, b] = [shot(p, 'hook.2'), shot(p, 'hook.3')];
  assert.equal(b.zero, a.zero);
  assert.equal(b.before, undefined);
  assert.notEqual(a.before, undefined);
  assert.ok(
    a.acts.some((x) => x.act === 'ring') && !b.acts.some((x) => x.act === 'ring'),
    'what pointed at something in the other layout is gone',
  );
  assert.ok(b.acts.some((x) => x.act === 'arrow'));
});
test('the pictures: 1.5 to 3 seconds in both layouts, over 4 refused, six words at most, large titles', () => {
  bad((s) => {
    s[1].shots.splice(1);
    s[1].shots[0].stay = true;
  }, '4.0 s at most in a "reel" film');
  bad((s) => {
    s[1].shots[0].title = 'This one builds a very large rocket';
  }, 'has 7 words, 6 at most');
  bad((s) => {
    s[1].shots[0].title = 'EXTRAORDINARILY COMPLICATED INTERNATIONALLY MANUFACTURED';
  }, '84 at least');
});
test('no empty space: every piece fills its place; a wide one without a box is cut out of its middle and named; one that is too small is refused; one single piece may be a strip', () => {
  const fill = (change, id) => shot(planOf(with_(change)), id).extra.fill;
  const same = () => {};
  assert.equal(fill(same, 'rocket.1'), true); // 2160 x 1900
  assert.equal(fill(same, 'rocket.4'), true); // upright
  assert.equal(fill(same, 'india.4'), true); // before and after, 4 : 5
  assert.equal(fill(same, 'hook.3'), true); // 16 : 9, an upright part of it
  assert.equal(
    fill((s) => {
      s[0].shots[2].crop = 'screen';
    }, 'hook.3'),
    true,
    'no box: its middle',
  );
  assert.equal(fill(same, 'hook.1'), true); // the same video above the seam
  const box = (b) =>
    fill((s) => {
      s[0].shots[2].crop = {box: b};
    }, 'hook.3');
  assert.equal(box([1300, 200, 560, 640]), true);
  assert.equal(box([1000, 200, 900, 640]), true, 'too wide: its middle');
  assert.equal(box([1300, 760, 300, 300]), true);
  for (const b of [
    [1000, 200, 900, 640],
    [1300, 760, 300, 300],
  ])
    assert.ok(
      planOf(
        with_((s) => {
          s[0].shots[2].crop = {box: b};
        }),
      ).notes.some((n) => /not all of their "crop" is seen.*hook\.3 robots\.rover \(up to 6\d\d px wide/.test(n)),
      `${b}`,
    );
  assert.equal(
    fill((s) => {
      s[0].shots[2].fill = true;
    }, 'hook.3'),
    true,
    'the author may want it',
  );
  const small = planOf(
    with_((s) => {
      Object.assign(s[1].shots[3], {plate: 'robots.small', stay: true});
      s[1].shots.splice(4, 1);
      s[1].narration.en = s[1].narration.en.replace('{big}', '');
      s[1].narration.te = s[1].narration.te.replace('{big}', '');
    }),
  );
  assert.equal(shot(small, 'rocket.4').extra.fill, undefined);
  assert.ok(
    small.problems.some((x) => /rocket\.4: leaves empty space above and below its picture: 480 x 270 px/.test(x)),
    small.problems.join('\n'),
  );
  assert.ok(
    planOf(
      with_((s) => {
        s[0].shots[2].crop = 'screen';
      }),
    ).notes.some((n) => /cut out of their middle.*hook\.3 robots\.rover/.test(n)),
  );
  // in both layouts
  bad((s) => {
    s[0].shots[2].fill = false;
  }, 'shot hook.3: leaves empty space above and below its picture ("fill": false)');
  bad((s) => {
    s[0].shots[0].fill = false;
  }, 'shot hook.1: leaves empty space above and below its picture ("fill": false)');
  bad((s) => {
    Object.assign(s[0].shots[0], {plate: 'robots.small', crop: 'screen', speed: 1});
  }, 'shot hook.1: leaves empty space above and below its picture: 480 x 270 px');
  // the only proof, and nowhere larger: one of them in a film, and its author says why
  const strip = {crop: 'screen', strip: 'the only proof, nowhere larger'};
  assert.ok(!problems((s) => Object.assign(s[0].shots[2], strip)).includes('empty space'));
  bad((s) => {
    Object.assign(s[0].shots[2], strip);
    Object.assign(s[1].shots[3], {...strip, plate: 'robots.small'});
  }, 'one in a film at most');
  bad((s) => {
    Object.assign(s[0].shots[2], {...strip, strip: 'so'});
  }, '"strip" says in some words why');
});
test('an older film with "strips": true keeps its strips and its pages as they were; no other look has the word', () => {
  const change = (older) => (s, f) => {
    s[0].shots[2].crop = 'screen'; // wide, no box
    Object.assign(s[0].shots[0], {plate: 'robots.small', crop: 'screen', speed: 1}); // too small above the presenter
    s[1].shots[3].fill = false;
    Object.assign(s[3].shots[0], {use: 'post', plate: 'robots.headline', crop: 'screen'});
    for (const k of ['speed', 'from']) delete s[3].shots[0][k];
    s[3].shots[1] = {at: 'car', use: 'clip', plate: 'robots.rover', about: 'x', crop: {box: [420, 80, 560, 520]}};
    if (older) f.strips = true;
  };
  const [now, older] = [false, true].map((o) => planOf(with_(change(o))));
  const empty = (p) => p.problems.filter((x) => /empty space/.test(x));
  assert.ok(empty(now).length);
  assert.ok(now.notes.some((n) => n.includes('"strips": true at the top of film.json')));
  assert.deepEqual(empty(older), []);
  assert.equal(shot(older, 'hook.1').extra.fill, undefined);
  assert.equal(shot(older, 'hook.3').extra.fill, undefined);
  assert.equal(
    shot(older, 'hook.3').extra.strip,
    undefined,
    'the plan of the film stays the same: no piece is drawn again',
  );
  assert.equal(shot(older, 'end.1').extra.under, undefined);
  assert.equal(shot(older, 'india.6').extra.under, 'robots.globe', 'on the whole screen it was there before');
  assert.equal(shot(older, 'india.1').extra.fill, true, 'what filled its place goes on filling it');
  bad((s, f) => {
    f.strips = 'yes';
  }, '"strips" is true or left away');
});
test("where things stand on the whole screen: over the caption, as wide as the screen, inside the band left of YouTube's buttons", () => {
  const p = planOf(
    with_((s) => {
      Object.assign(s[0].shots[2], {crop: 'screen', strip: 'the only proof, nowhere larger'});
    }),
  );
  setStage(undefined, 'reel');
  setPhotos(own);
  assert.ok(kit.CAPTION[1] > kit.CAPTION_SEAM[3] && kit.CAPTION[2] <= 944 && kit.CAPTION[3] <= 1412);
  assert.ok(kit.SUBJECT[3] < kit.CAPTION[1]);
  const at = (id) => {
    const x = shot(p, id);
    return REGISTRY.shots[x.use].framing(x, x.crop, placeOf(x));
  };
  const rover = at('hook.3');
  assert.ok(Math.abs(rover.s * 1920 - 1080) < 1, 'as wide as the screen');
  assert.ok(rover.at[1] - rover.s * 540 > 104 + 46 && rover.at[1] + rover.s * 540 < kit.CAPTION[1]);
  const x3 = shot(p, 'hook.3');
  assert.equal(REGISTRY.shots.clip.framing(x3, 'wide', placeOf(x3)).s, rover.s, 'never smaller');
  const page = at('india.6');
  assert.ok(page.s * 2010 > 990 && page.at[1] + page.s * 960 < kit.CAPTION[1], `${page.s * 2010}`);
  const box = shot(p, 'rocket.5');
  const f = at('rocket.5');
  const [, y, , h] = box.crop.box;
  assert.ok(f.at[1] + (y + h - f.focus[1]) * f.s <= kit.CAPTION[1] + 1, 'the box stands over the caption');
  setStage();
});
test('a page has the last real picture behind it, soft, and its files travel with it', () => {
  const x = shot(planOf(example), 'india.6');
  assert.equal(x.extra.under, 'robots.globe');
  photos.plates = new Proxy(photos.plates, {get: (t, k) => own.plates[k] ?? t[k]});
  assert.ok(
    filesOf([x])
      .flatMap(([, f]) => f)
      .includes('real/robots/globe/photo.webp'),
  );
  // above the presenter too, and the author may name another one
  const above = with_((s) => {
    Object.assign(s[3].shots[0], {use: 'post', plate: 'robots.headline', crop: 'screen'});
    for (const k of ['speed', 'from']) delete s[3].shots[0][k];
    s[3].shots[1] = {at: 'car', use: 'clip', plate: 'robots.rover', about: 'x', crop: {box: [420, 80, 560, 520]}};
  });
  assert.equal(shot(planOf(above), 'end.1').style, 'split');
  assert.equal(shot(planOf(above), 'end.1').extra.under, 'robots.globe');
  above.scenes[3].shots[0].under = 'robots.weld';
  assert.equal(shot(planOf(above), 'end.1').extra.under, 'robots.weld');
  above.scenes[3].shots[0].under = 'robots.nothing';
  assert.match(planOf(above).problems.join(), /"under" is a real piece, "film\.id", not "robots\.nothing"/);
});
test('a wide video of 720 lines, cut upright, fills the whole screen without a problem, a smaller one does not', () => {
  const at = (w, h, box) => {
    const f = with_((s) => {
      Object.assign(s[0].shots[2], {plate: 'robots.other', crop: {box}, do: []});
    });
    const p = planFilm(f, 'en', estimateWords(f, 'en'), REGISTRY, {
      ...own,
      plates: {...own.plates, 'robots.other': clip('other', [w, h], 135)},
    });
    return {fill: shot(p, 'hook.3').extra.fill, soft: p.problems.filter((x) => x.includes('enlarged'))};
  };
  assert.deepEqual(at(1280, 720, [430, 0, 405, 720]), {fill: true, soft: []});
  assert.equal(at(854, 480, [290, 0, 270, 480]).fill, undefined);
});
test('the crops of sample B: [x, 0, 608, 1080] of a 1920 x 1080 video goes from edge to edge, the plan does not ask to look under the caption', () => {
  const film = with_((s) => {
    s[0].shots[2].crop = {box: [640, 0, 608, 1080]};
  });
  const p = planOf(film);
  const x = shot(p, 'hook.3');
  assert.equal(x.extra.fill, true);
  assert.ok(!p.notes.some((n) => n.includes('reaches under the caption')), p.notes.join('\n'));
  setStage(undefined, 'reel');
  setPhotos(own);
  const f = REGISTRY.shots.clip.framing(x, x.crop, placeOf(x));
  assert.ok(Math.abs(f.s - 1920 / 1080) < 0.01 && f.focus[0] === 944, JSON.stringify(f));
  setStage();
  const low = planOf(
    with_((s) => {
      s[0].shots[2].crop = {box: [1300, 200, 500, 700]};
    }),
  );
  assert.ok(
    low.notes.some((n) => /reaches under the caption, look at it: hook\.3/.test(n)),
    low.notes.join('\n'),
  );
});
test('our own moment: an upright drawing fills the screen and may take 6 seconds, a real video 4, a flight of the map 7; above the presenter the plan says what is not seen of it', () => {
  const longer = (plate) =>
    with_((s) => {
      const x = s[1];
      x.shots = [
        x.shots[0],
        {at: 'tired', use: 'clip', plate, about: 'one picture', stay: true},
        x.shots[3],
        x.shots[4],
      ];
    });
  const p = planOf(longer('robots.clock'));
  assert.ok(shot(p, 'rocket.2').to - shot(p, 'rocket.2').from > 120);
  assert.deepEqual(p.problems, []);
  assert.ok(!p.notes.some((n) => /over 3 s.*rocket\.2/.test(n)));
  assert.ok(
    planOf(longer('robots.small')).problems.some((x) => /rocket\.2: .*4\.0 s at most in a "reel" film/.test(x)),
  );
  assert.ok(
    planOf(
      with_((s) => {
        s[1].shots = [
          {
            at: '@start',
            use: 'map',
            about: 'down',
            view: {to: 'india', across: 4200},
            do: [{at: 'weld', act: 'fly', to: 'delhi', across: 1400, until: 'big'}],
          },
        ];
      }),
    ).problems.some((x) => /rocket\.1: .*7\.0 s at most in a "reel" film for a flight/.test(x)),
  );
  assert.equal(REGISTRY.shots.clip.framing(shot(planOf(example), 'rocket.3'), 'screen', kit.SUBJECT).s, 1);
  const above = planOf(
    with_((s) => {
      Object.assign(s[2].shots[0], {use: 'clip', plate: 'robots.clock', stay: true});
      delete s[2].shots[0].crop;
    }),
  );
  assert.ok(
    above.notes.some((n) =>
      /upright drawings only so much is seen above the presenter.*india\.1 \(rows 429 to 1331 of 1920\)/.test(n),
    ),
    above.notes.join('\n'),
  );
  assert.ok(!planOf(example).notes.some((n) => /upright drawings/.test(n)));
});
test('a video that changes to another scene while a shot plays it is named, with the second; a stretch before or after the change is not', () => {
  const cut = {
    ...own,
    plates: {
      ...own.plates,
      'robots.rover': {...own.plates['robots.rover'], real: {...own.plates['robots.rover'].real, cuts: [30]}},
    },
  };
  const said = (change = () => {}) =>
    planFilm(with_(change), 'en', estimateWords(example, 'en'), REGISTRY, cut).notes.filter((n) =>
      n.includes('another scene'),
    );
  assert.deepEqual(
    said().map((n) => n.match(/shot (\S+): .* \(second ([\d.]+) of/).slice(1)),
    [
      ['hook.1', '1.0'],
      ['end.4', '1.0'],
    ],
  );
  assert.equal(
    said((s) => {
      s[0].shots[0].from = 1;
      s[3].shots[3].from = 1.2;
    }).length,
    0,
  );
  assert.equal(planOf(example).notes.filter((n) => n.includes('another scene')).length, 0);
});
test('import.py finds a hard cut, not a pan, a flash or drawings that jump all the time', () => {
  const code = `import ast, sys, json
t = ast.parse(open(sys.argv[1], encoding='utf8').read()); ns = {}
exec(compile(ast.Module([n for n in t.body if isinstance(n, ast.FunctionDef) and n.name == 'scenes'], []), 'x', 'exec'), ns)
calm = [0] + [3] * 59
print(json.dumps([ns['scenes'](x) for x in (calm, calm[:30] + [50] + calm[31:], [0] + [30] * 59, calm[:30] + [50, 48] + calm[32:], calm[:30] + [12] + calm[31:])]))`;
  const r = spawnSync(PYTHON, ['-I', '-c', code, join(KIT, 'real/import.py')], {encoding: 'utf8'});
  assert.equal(r.stdout.trim(), '[[], [30], [], [], []]', r.stderr);
});
test('"share" and "form": "reel" stand together, look A has no form; the same count of real pictures in both', () => {
  bad((s, f) => {
    delete f.share;
  }, 'a film with "form": "reel" has "share" too');
  bad((s, f) => {
    delete f.format;
  }, 'has "version": 2 and "format": "news"');
  bad((s, f) => {
    f.form = 'split';
  }, 'a film with "share" has no "form"');
  bad((s) => {
    s[2].moments[0].style = 'alone';
  }, 'only moments with "style": "split"');
  const say = (f) => planOf(f).notes.filter((n) => /real: /.test(n));
  assert.deepEqual(
    say(example),
    say(
      with_((s, f) => {
        delete f.form;
      }),
    ),
  );
  bad((s) => {
    for (const x of s.flatMap((y) => y.shots))
      if (x.plate === 'robots.rover' || x.plate === 'robots.globe')
        Object.assign(x, {use: 'clip', plate: 'robots.clock', stay: true});
  }, '75 at least, 90 is the goal');
});
test('captions: the same cards as in "split", none runs over a change of the layout', () => {
  for (const lang of ['en', 'te']) {
    const p = planOf(example, lang);
    const turns = p.moments
      .flatMap((m) => [m.from, m.to])
      .filter(
        (f) => f > 0 && f < p.frames && !(p.moments.some((m) => m.from === f) && p.moments.some((m) => m.to === f)),
      );
    assert.equal(turns.length, 4);
    for (const c of p.cards) {
      assert.ok(c.size >= 78 && c.text.split(' ').length <= 5, c.text);
      for (const f of turns) assert.ok(c.to <= f || c.from >= f, `${c.text} f${c.from}-${c.to} over f${f}`);
    }
  }
  // a block that ends inside a sentence: the caption is cut there too, and the plan says it
  const p = planOf(
    with_((s) => {
      s[0].moments[0].to = 'rocket.tired';
      s[0].shots[2].closer = true;
    }),
  );
  const f = p.moments[0].to;
  assert.ok(p.cards.every((c) => c.to <= f || c.from >= f));
  assert.ok(
    p.notes.some((n) => n.includes('S1 ends inside a sentence')),
    p.notes.join('\n'),
  );
});
test('what a clip costs: the sum of the tool that chooses the blocks', () => {
  assert.deepEqual([40, 75, 76, 161, 163, 255].map(piecesOfClip), [1, 1, 2, 2, 3, 4]);
});
test('the stage of a "reel" film does not stay for the next one; the form is in the fingerprint', () => {
  const p = planOf(example);
  const [line, subject] = [[...kit.CAPTION], [...kit.SUBJECT]];
  planOf(json(join(KIT, 'examples/split-film.json')));
  assert.equal(kit.FORM, 'split');
  assert.notDeepEqual([...kit.CAPTION], line);
  planOf(json(join(KIT, 'examples/layouts.json')));
  assert.equal(kit.FORM, undefined);
  assert.deepEqual([...kit.CAPTION], [56, 1330, 936, 1490]);
  assert.notDeepEqual([...kit.SUBJECT], subject);
  assert.equal(drawnFrom(p, 0, 60).at(-1), 'reel');
});
test('"upper": 60: the story has the upper 60 percent; caption, picture and presenter stand one under the other, and it does not stay for the next film', () => {
  const upper = (change = () => {}) => with_((s, f) => ((f.upper = 60), change(s, f)));
  const old = planOf(example);
  const seam = kit.SEAM;
  assert.deepEqual([seam, kit.high(), kit.UPPER], [1000, 1062, undefined]);
  for (const lang of ['en', 'te']) {
    const p = planOf(upper(), lang);
    assert.deepEqual(p.problems, [], lang);
    assert.equal(p.upper, 60);
    assert.deepEqual([kit.SEAM, kit.high(), kit.UPPER], [Math.round(0.6 * kit.H), 1214, 60]);
    const [, top, , bottom] = kit.CAPTION_SEAM;
    assert.ok(
      kit.ABOVE_SEAM[3] <= top && top < kit.SEAM && bottom <= kit.PLACE.split.head,
      'the caption is over the hair',
    );
    // on the whole screen nothing is different
    assert.deepEqual([...kit.CAPTION], [136, 1218, 944, 1382]);
    // they come up where the picture had the whole screen and go down where it gets it back; not at the ends of the film
    const {moments} = p;
    assert.ok(!moments[0].rise && !moments.at(-1).sink);
    for (const m of moments) {
      assert.equal(!!m.rise, m.from > 0 && !moments.some((o) => o.to === m.from), m.id);
      assert.equal(!!m.sink, m.to < p.frames && !moments.some((o) => o.from === m.to), m.id);
    }
    assert.ok(moments.some((m) => m.rise) && moments.some((m) => m.sink));
  }
  // a film without it is planned as it always was, also after one with it
  assert.deepEqual(planOf(example), old);
  assert.ok(!('upper' in old) && !old.moments.some((m) => 'rise' in m || 'sink' in m));
  assert.deepEqual([kit.SEAM, kit.high(), kit.UPPER], [1000, 1062, undefined]);
  // both are in the fingerprint of what is drawn
  const p = planOf(upper());
  assert.equal(drawnFrom(p, 0, 60).at(-1), 60);
  const s = p.moments.find((m) => m.sink);
  const drawn = (plan) => JSON.stringify(drawnFrom(plan, s.from, s.to));
  assert.notEqual(drawn(p), drawn({...p, moments: p.moments.map((m) => ({...m, sink: undefined}))}));
});
test('"upper" is 60, and only in a "reel" film', () => {
  bad((s, f) => (f.upper = 55), '"upper" is 60');
  bad((s, f) => (f.upper = '60'), '"upper" is 60');
  bad((s, f) => {
    f.upper = 60;
    delete f.form;
  }, 'in a film with "form": "reel"');
});
test('"upper": 60 has the slow pace: a picture may stay 7 seconds; over 5 and under 2 are named', () => {
  const slow = (change) =>
    planOf(
      with_((s, f) => {
        s[1].shots.splice(1);
        s[1].shots[0].stay = true;
        change(f);
      }),
    );
  const [p, half] = [slow((f) => (f.upper = 60)), slow(() => {})];
  const n = shot(p, 'rocket.1').to - shot(p, 'rocket.1').from;
  assert.ok(n > CALM.longest && CALM.longest > SPLIT.longest, `${n} frames`);
  assert.match(p.problems.join('\n'), /rocket\.1: .*7\.0 s at most in a "reel" film/);
  assert.match(half.problems.join('\n'), /rocket\.1: .*4\.0 s at most in a "reel" film/);
  const quick = planOf(with_((s, f) => (f.upper = 60))).notes.join('\n');
  assert.match(quick, /under 2 s, hardly seen/);
  // the loop, the last picture of the film, is 28 to 46 pictures long on purpose
  assert.doesNotMatch(quick, /hardly seen:[^\n]*outro/);
  assert.doesNotMatch(planOf(example).notes.join('\n'), /under 2 s/);
  assert.match(quick, /shots a minute; a new picture every 2\.5 to 5 seconds is 12 to 24/);
});
test('the soft copy: the same numbers every time, a dark picture is lifted, no CSS blur', async () => {
  const {build} = await import('esbuild');
  const out = await build({
    entryPoints: [join(KIT, 'video/Copy.tsx')],
    bundle: true,
    write: false,
    format: 'esm',
    platform: 'node',
    jsx: 'automatic',
    packages: 'external',
    absWorkingDir: KIT,
  });
  const file = join(KIT, `.node-copy-${process.pid}.mjs`);
  writeFileSync(file, out.outputFiles[0].text);
  try {
    const {soften} = await import(file);
    const [w, h] = [30, 50];
    const make = (v) => {
      const d = new Uint8ClampedArray(w * h * 4);
      for (let i = 0; i < d.length; i += 4) d.set(i % 24 < 12 ? [v, v, v, 255] : [v / 4, v / 4, v / 4, 255], i);
      soften(d, w, h);
      return d;
    };
    assert.deepEqual(make(60), make(60));
    assert.ok(make(60)[4 * 755] > 50, 'lifted');
    const d = make(240);
    assert.ok(Math.abs(d[4 * 755] - d[4 * 758]) < 60, 'soft');
    assert.equal(d[3], 255);
  } finally {
    rmSync(file, {force: true});
  }
  assert.ok(!/Math\.random|Date\b|filter:/.test(readFileSync(join(KIT, 'video/Copy.tsx'), 'utf8')));
});
