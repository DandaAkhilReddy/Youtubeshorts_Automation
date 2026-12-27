// The full video out of the Shorts of the day files in the data folder: node --test news/kit/render/full.test.mjs
import './test-workshop.mjs';
import assert from 'node:assert/strict';
import {existsSync, readdirSync} from 'node:fs';
import {join} from 'node:path';
import {test} from 'node:test';
import {core, DATA, dayFile, json, langDir} from './lib.mjs';
import {fullPlan} from './full.mjs';
import {hostsOf} from './host.mjs';

const k = await core();
const full = [];
for (const name of readdirSync(DATA).filter((d) => existsSync(join(DATA, d, 'day.json'))))
  for (const lang of ['en', 'te']) {
    const day = json(dayFile(name));
    if (day.items.every((x) => !x.film || existsSync(join(langDir(x.film, lang), 'words.json'))))
      full.push({day, name, lang, ...(await fullPlan(name, lang))});
  }
/** The stretch of a Short under a frame of the full video. */
const runAt = (plan, f) => plan.runs.find((r) => f >= r.at && f < r.at + r.to - r.from);

test('the plan has no problem and the right length', () => {
  assert.ok(full.length);
  for (const {plan, day} of full) {
    assert.deepEqual(plan.problems, []);
    const [least, most] = day.length ?? k.LENGTH;
    assert.ok(plan.frames / 30 >= least && plan.frames / 30 <= most, `${plan.film} ${plan.lang} ${plan.frames}`);
  }
});
test('shots and stretches follow each other without a gap', () => {
  for (const {plan} of full)
    for (const list of [plan.shots, plan.runs.map((r) => ({from: r.at, to: r.at + r.to - r.from}))]) {
      assert.equal(list[0].from, 0);
      assert.equal(list.at(-1).to, plan.frames);
      list.forEach((s, i) =>
        assert.ok(s.to > s.from && (!i || s.from === list[i - 1].to), JSON.stringify(s).slice(0, 80)),
      );
      assert.equal(new Set(plan.shots.map((s) => s.id)).size, plan.shots.length);
    }
});
test('every word of what is kept is there once, whole, at its place in the voice', () => {
  for (const {plan, words, lang} of full) {
    const seen = new Set();
    for (const w of words) {
      const r = runAt(plan, w.frame);
      const own = json(join(langDir(r.film, lang), 'words.json')).words.find(
        (x) => x.frame === w.frame - r.at + r.from && x.text === w.text && !seen.has(`${r.film} ${x.i}`),
      );
      assert.ok(own, `${w.text} f${w.frame}`);
      seen.add(`${r.film} ${own.i}`);
      assert.ok(own.start * 30 >= r.from - 0.5 && own.end * 30 <= r.to + 1.5, `"${w.text}" is cut`);
    }
    const want = plan.runs
      .filter((r) => r.film)
      .reduce(
        (n, r) =>
          n +
          json(join(langDir(r.film, lang), 'words.json')).words.filter((x) => x.frame >= r.from && x.frame < r.to)
            .length,
        0,
      );
    assert.equal(words.length, want);
  }
});
test('captions lie over their words, one at a time, and none lies on a chapter', () => {
  for (const {plan} of full) {
    plan.cards.forEach((c, i) => {
      assert.ok(c.to > c.from && (!i || c.from >= plan.cards[i - 1].to), c.text);
      for (const t of c.tokens) assert.ok(t.frame >= c.from && t.frame < c.to, `${c.text}: ${t.text}`);
    });
    for (const s of plan.shots.filter((x) => x.use === 'chapter'))
      assert.ok(!plan.cards.some((c) => c.from < s.to && c.to > s.from), s.id);
  }
});
test('the presenter: the first picture of every moment belongs to its first word', () => {
  for (const {plan, lang} of full) {
    const {hosts} = hostsOf(plan);
    for (const m of plan.moments) {
      const shot = plan.shots.find((s) => s.moment === m.id);
      const [film, at] = shot.source;
      const own = json(join(langDir(film, lang), 'plan.json'));
      const was = own.moments.find((x) => at >= x.from && at < x.to);
      const theirs = hostsOf(own).hosts[was.id];
      if (theirs) assert.equal(hosts[m.id].offset - theirs.offset, at - was.from - (shot.from - m.from), m.id);
      assert.equal(m.from, shot.from);
    }
  }
});
test('sounds, silences and music lie inside the film; nothing runs on into what is left out', () => {
  for (const {plan} of full) {
    for (const s of plan.sounds) {
      assert.ok(
        s.frame >= 0 && s.frame < plan.frames && (s.until === undefined || s.until <= plan.frames),
        JSON.stringify(s),
      );
      const r = runAt(plan, s.frame);
      const rest = plan.runs[plan.runs.indexOf(r) + 1]; // time to think: a countdown goes on through it
      const end =
        r.at +
        r.to -
        r.from +
        (rest && !rest.film && !plan.shots.some((x) => x.use === 'chapter' && x.from === rest.at)
          ? rest.to - rest.from
          : 0);
      if (r.film && s.until !== undefined && s.why !== 'chapter') assert.ok(s.until <= end, JSON.stringify(s));
    }
    (plan.music?.parts ?? []).forEach((p, i, all) =>
      assert.ok(p.beats >= 4 && p.to <= plan.frames && (!i || p.from >= all[i - 1].to), JSON.stringify(p)),
    );
  }
});
test('YouTube takes the chapters, and the subtitles are in order', () => {
  for (const {plan} of full) {
    assert.deepEqual(k.chapterList(plan).problems, []);
    const times = [...k.subtitles(plan).matchAll(/^(\S+) --> (\S+)$/gm)].map((m) => [m[1], m[2]]);
    times.forEach(([a, b], i) => assert.ok(a < b && (!i || a >= times[i - 1][1]), `${a} ${b}`));
    for (const line of k.subtitles(plan).split('\n')) assert.ok(line.length <= 60, line);
  }
});
test('a mistyped id is said, one that this language left out is not', () => {
  const {plan: p} = {
    plan: {
      frames: 60,
      estimated: false,
      shots: [
        ['a.1', 0, 30],
        ['a.3', 30, 60],
      ].map(([id, from, to]) => ({
        id,
        scene: 'a',
        from,
        to,
        zero: from,
        acts: [],
        screens: {},
        plate: 'desk',
        enter: 'cut',
        moment: null,
      })),
      moments: [],
      sounds: [],
      hushes: [],
    },
  };
  const film = {x: {plan: p, words: [{i: 0, scene: 'a', w: 0, text: 'Hello.', start: 0.2, end: 0.8, frame: 6}]}};
  const join_ = (item) =>
    k.joinDay(
      {film: 'd', format: 'wide', gold: '', length: [0, 10], items: [item]},
      'en',
      film,
      {plates: {desk: {}}, tall: {}},
      (_, id) => ['a', 'a.1', 'a.2', 'a.3'].includes(id),
    ).plan;
  assert.deepEqual(join_({film: 'x', from: 'a', drop: ['a.2']}).problems, []);
  assert.equal(join_({film: 'x', from: 'a', to: 'a.2'}).frames, 30);
  assert.match(join_({film: 'x', from: 'a', drop: ['a.9']}).problems[0], /a\.9/);
  assert.match(join_({film: 'x', from: 'b'}).problems[0], /"b"/);
});
/** A small Short: shots [id, from, to, more], words [frame, text]. */
const tiny = (shots, words) => ({
  plan: {
    film: 'x',
    lang: 'en',
    frames: shots.at(-1)[2],
    estimated: false,
    shots: shots.map(([id, from, to, more]) => ({
      id,
      scene: id.split('.')[0],
      from,
      to,
      zero: from,
      acts: [],
      screens: {},
      extra: {},
      plate: 'desk',
      use: 'laptop',
      enter: 'cut',
      moment: null,
      ...more,
    })),
    moments: [],
    sounds: [],
    hushes: [],
  },
  words: words.map(([frame, text], i) => ({
    i,
    scene: shots.find((s) => frame >= s[1] && frame < s[2])[0].split('.')[0],
    w: i,
    text,
    start: frame / 30,
    end: (frame + 8) / 30,
    frame,
  })),
});
const joined = (day, short) =>
  k.joinDay(
    {film: 'd', format: 'wide', gold: '42', length: [0, 100], ...day},
    'en',
    {x: short},
    {plates: {desk: {}}, tall: {}},
    (_, id) => short.plan.shots.some((s) => s.id === id || s.scene === id),
  ).plan;
test('half a sentence that stays is a problem, a whole one is not', () => {
  const x = tiny(
    [
      ['a.1', 0, 30],
      ['a.2', 30, 60],
      ['b.1', 60, 90],
    ],
    [
      [4, 'Can'],
      [14, 'it?'],
      [34, 'Day'],
      [44, 'two'],
      [64, 'of.'],
    ],
  );
  assert.match(joined({items: [{film: 'x', from: 'a'}]}, x).problems[0], /middle of a sentence/);
  assert.deepEqual(joined({items: [{film: 'x', from: 'a', drop: ['a.2']}]}, x).problems, []);
});
test('time to think: silence after the question, the countdown runs on, the answer keeps its place in the picture', () => {
  const ring = [
    {act: 'run', frame: 32, at: 2 / 30, until: 28 / 30},
    {act: 'answer', frame: 64, at: 34 / 30},
  ];
  const x = tiny(
    [
      ['a.1', 0, 30],
      ['a.2', 30, 60, {acts: ring}],
      ['a.3', 60, 90, {enter: 'closer', zero: 30, acts: ring}],
    ],
    [
      [4, 'One.'],
      [34, 'Which?'],
      [66, 'This.'],
    ],
  );
  const p = joined({items: [{film: 'x', from: 'a'}], think: {'1.a.2': 40}}, x);
  assert.deepEqual(p.problems, []);
  assert.equal(p.frames, 130);
  assert.deepEqual(
    p.runs.map((r) => [r.film, r.from, r.to, r.at]),
    [
      ['x', 0, 60, 0],
      [undefined, 0, 40, 60],
      ['x', 60, 90, 100],
    ],
  );
  const [, asks, tells] = p.shots;
  assert.deepEqual([asks.to, tells.from, tells.zero], [100, 100, 30]);
  for (const s of [asks, tells])
    assert.deepEqual(
      s.acts.map((a) => [a.act, a.frame, Math.round(a.at * 30), a.until && Math.round(a.until * 30)]),
      [
        ['run', 32, 2, 68],
        ['answer', 104, 74, undefined],
      ],
    );
  assert.equal(p.cards.find((c) => c.text === 'Which?').to, 100);
  assert.match(joined({items: [{film: 'x', from: 'a'}], think: {'1.a.9': 40}}, x).problems[0], /a\.9/);
});
test('one story, one name: the receiver and a name are the same on every screen and label', () => {
  const x = tiny(
    [
      ['a.1', 0, 30, {use: 'parcel', extra: {title: 'ORDER 42'}}],
      ['a.2', 30, 60, {screens: {main: {app: 'messages', who: 'Customer', talk: [{them: 'Customer here'}]}}}],
    ],
    [[4, 'One.']],
  );
  const [a, b] = joined({items: [{film: 'x', from: 'a'}], to: 'Mom\n1 Road', names: {Customer: 'Priya'}}, x).shots;
  assert.equal(a.extra.to, 'Mom\n1 Road');
  assert.deepEqual([b.screens.main.who, b.screens.main.talk[0].them], ['Priya', 'Customer here']);
});
test('captions keep off the presenter: beside them no line is wider than their free side', () => {
  for (const {plan} of full)
    for (const c of plan.cards) {
      const m = plan.moments.find((y) => Math.min(c.to, y.to) - Math.max(c.from, y.from) > 2);
      if (!m) continue;
      const half = c.tokens.reduce((n, t) => n + t.width, 0) / 2;
      const [a, b] = k.LINE_BESIDE[m.side];
      assert.ok(
        (c.mid ?? 960) - half >= a - 6 && (c.mid ?? 960) + half <= b + 6,
        `${m.id} "${c.text}" ${(c.mid ?? 960) - half} ${(c.mid ?? 960) + half}`,
      );
    }
});
