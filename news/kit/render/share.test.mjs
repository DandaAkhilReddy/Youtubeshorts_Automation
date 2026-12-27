// node --test news/kit/render/share.test.mjs   "share": the daily films, look A with the presenter there for 40 percent of the time. No browser.
import './test-workshop.mjs';
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {core, photos} from './lib.mjs';
import {drawnFrom} from './print.mjs';

const {planFilm, plainCards, estimateWords, REGISTRY, REAL, realShare, kindOf, setStage} = await core();
const credit = {
  what: 'x',
  url: 'https://x.example',
  author: 'NASA',
  date: '2025-01-01',
  license: 'Public domain',
  credit: 'NASA',
};
const realOf = (id, kind, is, more = {}) => ({
  size: [2200, 1500],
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
    was: [2200, 1500],
    credit,
    source: 'NASA',
    ...more,
  },
});
const own = {
  ...photos,
  plates: {
    ...photos.plates,
    'robots.hall': realOf('hall', 'photo', 'photo'),
    'robots.ours': realOf('ours', 'photo', 'drawing'),
    'robots.stock': realOf('stock', 'photo', 'photo', {label: 'Stock photo'}),
    'robots.line': realOf('line', 'photo', 'drawing', {label: {en: 'Photo + our line', te: 'Photo + our line'}}),
  },
};
const say = 'One robot walks here now. {b}And another one goes there.';
const picture = (at, plate = 'robots.hall', more = {}) => ({at, use: 'picture', plate, about: 'a robot', ...more});
/** 16 scenes of two pictures, about a minute; the presenter in every second one or so: `at` = the scenes with a block. */
const film = (at = [0, 3, 6, 9, 12, 15], change = () => {}) => {
  const f = {
    film: 'share',
    version: 2,
    format: 'news',
    share: 40,
    scenes: Array.from({length: 16}, (_, i) => ({
      id: `s${i}`,
      narration:
        i < 15 ? {en: say, te: say} : {en: 'One more robot {b}goes there.', te: 'One more robot {b}goes there.'},
      shots: [picture('@start'), picture('b')],
      moments: [],
    })),
  };
  at.forEach((i, n) =>
    f.scenes[i].moments.push({
      id: `S${n + 1}`,
      from: '@start',
      to: '@end',
      style: 'split',
      room: n % 2 ? 'developer_monitors' : 'desk',
    }),
  );
  change(f.scenes, f);
  return f;
};
const planOf = (f, lang = 'en') => planFilm(f, lang, estimateWords(f, lang), REGISTRY, own);
const without = (f) => {
  const g = structuredClone(f);
  delete g.share;
  return g;
};
const own_ = (n) => (s) => {
  for (let i = 0; i < n; i++) s[(i / 2) | 0].shots[i % 2].plate = 'robots.ours';
};

test('the daily film: both languages without a problem, the notes of the old habits are quiet, the share of the presenter and of real pictures is said', () => {
  for (const lang of ['en', 'te']) {
    const p = planOf(film(), lang);
    assert.deepEqual(p.problems, [], lang);
    assert.equal(p.share, 40);
    assert.ok(!('form' in p));
    assert.ok(p.moments.every((m) => m.frames > 87 && m.style === 'split' && m.near === undefined));
    assert.deepEqual(
      p.notes.filter((n) => !/^\w\w: real: /.test(n)),
      [],
      lang,
    );
    assert.deepEqual(p.notes, [`${lang}: real: 100 percent of the seconds (photo 100)`]);
  }
});
test('"share" changes nothing that is drawn, and a film without it is planned as before', () => {
  const [a, b] = [planOf(film()), planOf(without(film()))];
  for (const k of ['shots', 'moments', 'cards', 'sounds', 'rooms', 'frames']) assert.deepEqual(a[k], b[k], k);
  assert.deepEqual(drawnFrom(a, 0, a.frames), drawnFrom(b, 0, b.frames));
  assert.ok(!('share' in b) && !b.notes.some((n) => /real:|percent|without the presenter/.test(n)));
  assert.ok(
    b.notes.some((n) => n.includes('a news film has five')) && b.notes.some((n) => n.includes('two GPU pieces')),
  );
});
test('real: under 90 the shots that are ours are named, under 75 the film is refused', () => {
  assert.deepEqual(REAL, {goal: 90, least: 75});
  const some = planOf(film(undefined, own_(5)));
  assert.deepEqual(some.problems, []);
  assert.match(
    some.notes.join('\n'),
    /en: real: 8\d percent of the seconds \(photo 8\d, ours 1\d\): 90 is the goal\. Ours or stock: s0\.1 \d\.\d s drawing, s0\.2/,
  );
  const most = planOf(film(undefined, own_(10)));
  assert.equal(most.problems.length, 1);
  assert.match(most.problems[0], /real: 6\d percent .*75 at least, 90 is the goal.*Put real pieces there/);
  assert.ok(!planOf(without(film(undefined, own_(10)))).problems.length);
  // the edges, counted by hand
  const at = (ours) => {
    const plan = {
      lang: 'en',
      frames: 1000,
      notes: [],
      problems: [],
      moments: [{id: 'S1', from: 1000, line: 'x'}],
      shots: [
        {id: 'a', use: 'map', from: 0, to: 1000 - ours},
        {id: 'b', use: 'art', from: 1000 - ours, to: 1300},
      ],
    };
    plan.frames = 1300;
    return [Math.round(realShare(plan, {})), plan.notes.length, plan.problems.length, /Ours/.test(plan.notes[0] ?? '')];
  };
  assert.deepEqual(
    [at(100), at(110), at(250), at(260)],
    [
      [90, 1, 0, false],
      [89, 1, 0, true],
      [75, 1, 0, true],
      [74, 0, 1, false],
    ],
  );
});
test('what counts as real: a stock film does not, a real photograph with our line on it does, a set only when all of it is real', () => {
  const k = (plate, use = 'picture', extra = {}) => kindOf({use, extra}, own.plates[plate]);
  assert.deepEqual(
    [
      k('robots.hall'),
      k('robots.ours'),
      k('robots.stock'),
      k('robots.line'),
      k('robots.hall', 'picture', {label: 'Stock photo'}),
      k('desk', 'laptop'),
      k('x', 'map'),
      k('x', 'presenter'),
      k('desk'),
    ],
    ['photo', 'ours', 'stock', 'marked', 'stock', 'ours', 'map', 'ours', 'ours'],
  );
  const set = (...is) =>
    kindOf({use: 'picture', extra: {}}, {real: {is: 'photo', of: is.map((x) => ({real: {is: x}}))}});
  // the same picture is as real in Telugu as in English, also when its Telugu label does not begin with the real thing
  const hand = {real: {is: 'drawing', label: {en: 'Real hand, drawn feet', te: 'పాదాలు: మా బొమ్మ'}}};
  assert.deepEqual(
    ['Real hand, drawn feet', 'పాదాలు: మా బొమ్మ'].map((label) => kindOf({use: 'clip', extra: {label}}, hand)),
    ['marked', 'marked'],
  );
  assert.deepEqual([set('photo', 'chart'), set('photo', 'drawing')], ['photo', 'ours']);
});
test('the presenter: under 34 or over 46 percent and more than 14 seconds without them are notes', () => {
  const few = planOf(film([0, 15]));
  assert.deepEqual(few.problems, []);
  assert.match(few.notes.join('\n'), /the presenter is on the screen for 1\d percent of the time, 34 to 46 are right/);
  assert.match(
    few.notes.join('\n'),
    /en: \d\d\.\d s without the presenter, from S1 to S2 \(f\d+ to f\d+\); 14\.0 s at most/,
  );
  assert.match(planOf(film([0, 1, 3, 4, 6, 7, 9, 10, 12, 15])).notes.join('\n'), /on the screen for 6\d percent/);
  assert.match(planOf(film([5, 6, 7, 8, 9, 10])).notes.join('\n'), /without the presenter, from the beginning to S1/);
  assert.match(planOf(film([0, 1, 2, 3, 4, 5])).notes.join('\n'), /without the presenter, from S6 to the end/);
});
test('a block may be "alone" with a big line or the layer: the director chooses; a whole short block is one shot', () => {
  const alone = film(undefined, (s) => {
    s[3].shots = [{at: '@start', use: 'presenter', plate: 'desk', about: 'the presenter asks'}];
    s[3].moments = [
      {
        id: 'S2',
        from: '@start',
        to: '@end',
        style: 'alone',
        room: 'desk',
        big: {en: ['One robot', 'walks here now.'], te: ['One robot', 'walks here now.'], yellow: 'robot'},
      },
    ];
    delete s[6].moments[0].style;
    delete s[6].moments[0].room;
  });
  const p = planOf(alone);
  const m = p.moments[1];
  assert.ok(m.frames > 90 && m.frames <= 135, `${m.frames}`);
  assert.deepEqual(
    p.problems.filter((x) => /at most\. An "alone"/.test(x)),
    [],
  );
  assert.ok(
    planOf(without(alone)).problems.some((x) => /90 at most\. An "alone"/.test(x)),
    'an older film keeps its 3 seconds',
  );
  assert.ok(!p.notes.some((x) => x.includes('the big line does not have')), 'the next sentence has its captions');
  assert.ok(
    p.cards.some((c) => c.from >= m.from && c.to <= m.to + 30 && c.text.startsWith('And another')),
    p.cards.map((c) => c.text).join(' | '),
  );
  assert.equal(p.moments[2].style, undefined);
});
test('what "share" may be, and with what', () => {
  const bad = (change, text) => {
    const got = planOf(film(undefined, change)).problems.join('\n');
    assert.ok(got.includes(text), `wanted "${text}", got:\n${got}`);
  };
  bad((s, f) => {
    f.share = '40';
  }, '"share" is the percent of the time');
  bad((s, f) => {
    f.share = 0;
  }, '20 to 60 (usual 40), not 0');
  bad((s, f) => {
    f.form = 'split';
  }, 'a film with "share" has no "form"');
  bad((s, f) => {
    delete f.version;
  }, 'has "version": 2 and "format": "news"');
  setStage();
});
test('a photograph of the library as "picture", "clip" or "post": the proper message, no crash, in every form', () => {
  for (const use of ['picture', 'clip', 'post'])
    for (const change of [
      () => {},
      (f) => {
        delete f.share;
        f.form = 'split';
      },
      (f) => {
        f.form = 'reel';
      },
      (f) => {
        delete f.share;
        delete f.version;
        delete f.format;
      },
    ])
      for (const crop of [undefined, 'line', {box: [10, 10, 300, 300]}]) {
        const f = film(undefined, (s) => {
          s[2].shots[0] = {...picture('@start', 'desk'), use, ...(crop ? {crop} : {})};
          s[2].shots[1] = {at: 'b', closer: true, crop: 'line', about: 'closer'};
          s[3].shots[0] = {...picture('@start', 'desk'), use, do: [{at: 'b', act: 'ring', box: [1, 1, 50, 50]}]};
        });
        change(f);
        const {problems} = planOf(f);
        assert.ok(
          problems.some((x) => x.includes('shot s2.1: desk is a photograph of the library, not a real piece')),
          `${use}: ${problems.join('\n')}`,
        );
      }
  setStage();
});
test('a wide picture alone on a plain ground is named, one that fills, has a frame or a ground of its own is not', () => {
  const said = (more, plate) =>
    plainCards(
      planOf(film([0], (s) => Object.assign(s[1].shots[0], more))),
      plate ? {...own.plates, 'robots.hall': plate} : own.plates,
    );
  const [line] = said({});
  assert.match(line, /^en: wide pictures alone .*: s1\.1, s1\.2, s2\.1/);
  assert.ok(!line.includes('s0.1'), 'above the presenter it stands well');
  assert.ok(!said({fill: true})[0].includes('s1.1'));
  assert.ok(!said({crop: {box: [100, 0, 840, 1500]}})[0].includes('s1.1'));
  assert.deepEqual(said({}, realOf('hall', 'photo', 'photo', {groundOf: 'other'})), []);
  assert.deepEqual(plainCards(planOf(without(film())), own.plates), []);
});
