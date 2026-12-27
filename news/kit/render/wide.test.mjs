// The wide stage and its framing rule, on the plans of Day 1 as they lie in the data folder: node --test news/kit/render/wide.test.mjs
import './test-workshop.mjs';
import assert from 'node:assert/strict';
import {existsSync, readFileSync} from 'node:fs';
import {join} from 'node:path';
import {test} from 'node:test';
import {core, DATA, json, photos} from './lib.mjs';

const k = await core();
const file = (film, lang) => join(DATA, film, lang, 'plan.json');
const films = ['what-is-mcp', 'mcp-call-network', 'mcp-call-hardware']
  .flatMap((f) => ['en', 'te'].map((l) => file(f, l)))
  .filter(existsSync);
const settled = (f) => k.settleWide(json(f), photos);

test('the stage goes both ways', () => {
  k.setStage('wide');
  assert.deepEqual([k.W, k.H, k.TYPE.size, k.PRESENTER.k], [1920, 1080, 66, 0.62]);
  k.paneStage(956);
  assert.deepEqual([k.W, k.H, k.SUBJECT[2]], [956, 1080, 926]);
  k.paneStage(null);
  assert.deepEqual([k.W, k.SUBJECT[2]], [1920, 1824]);
  k.setStage('news');
  assert.deepEqual(
    [k.W, k.H, k.SUBJECT, k.CAPTION, k.TYPE.size, k.PRESENTER.k],
    [1080, 1920, [56, 550, 1024, 1320], [56, 1330, 936, 1490], 78, 0.75],
  );
  assert.throws(() => k.paneStage(900));
});
test('every shot has a view that covers the frame; the same plan gives the same views', () => {
  for (const f of films) {
    const plan = settled(f);
    assert.deepEqual(
      settled(f).shots.map((s) => s.view),
      plan.shots.map((s) => s.view),
    );
    for (const s of plan.shots) {
      if (photos.plates[s.plate].wide) continue; // it stands in a room that fills the frame itself
      const [w] = photos.plates[s.plate].size;
      assert.ok(s.view && s.view.s * w >= 1920, `${plan.film} ${s.id}`);
      assert.ok(s.view.s <= 2.3 * 1.161 || s.view.s <= (1920 / w) * 1.01, `${plan.film} ${s.id}: ${s.view.s}`);
    }
  }
});
test('a closer shot goes on from the view before it, 1.16 times closer at most', () => {
  for (const f of films) {
    const {shots, film} = settled(f);
    shots.forEach((s, i) => {
      if (!s.viewFrom) return;
      assert.equal(shots[i - 1].plate, s.plate);
      assert.deepEqual(s.viewFrom, shots[i - 1].view);
      assert.ok(s.view.s <= s.viewFrom.s * 1.161, `${film} ${s.id}`);
    });
  }
});
test('the presenter has one side for a whole moment', () => {
  for (const f of films) for (const m of settled(f).moments) assert.ok(['left', 'right'].includes(m.side));
});
test('what a person chose wins, and a wrong name is said', () => {
  const plan = json(films[0]);
  const id = plan.shots[5].id;
  k.settleWide(plan, photos, {
    [id]: {view: {s: 1.5, focus: [900, 900], at: [960, 470]}},
    nothing: {plate: 'desk'},
    [plan.moments[0].id]: {side: 'left'},
  });
  assert.equal(plan.shots[5].view.s, 1.5);
  assert.equal(plan.moments[0].side, 'left');
  assert.ok(plan.problems.some((p) => p.includes('nothing')));
});
test('no part of a shot, screen or drawing keeps the size of the stage in a constant at the top of its file', async () => {
  const {readdirSync} = await import('node:fs');
  const {KIT} = await import('./lib.mjs');
  for (const dir of ['shots', 'screens', 'video', 'ui'])
    for (const f of readdirSync(join(KIT, dir)).filter((x) => /\.tsx?$/.test(x))) {
      const text = readFileSync(join(KIT, dir, f), 'utf8');
      const live = (text.match(/import \{([^}]*)\} from '[./]*core\/zones'/)?.[1] ?? '')
        .split(',')
        .map((x) => x.trim())
        .filter((x) => /^(W|H|SUBJECT|ABOVE|CAPTION\w*|NAME\w*|PRESENTER|TYPE|BLOCKED|WIDE)$/.test(x));
      const names = [...live, ...(/\bFULL\b/.test(text) ? ['...FULL'.replaceAll('.', '\\.')] : [])];
      for (const line of text.split('\n'))
        if (/^(export )?const [^=]*= /.test(line) && !/=>|\bget \w+\(/.test(line))
          for (const n of names)
            assert.ok(
              !new RegExp(`(^|[^\\w'])${n}\\b`).test(line.slice(line.indexOf('='))),
              `${dir}/${f}: ${line.slice(0, 90)}`,
            );
    }
});
