// The crossing of a message, the whole phone in its room and the last picture, by rule: node --test news/kit/render/crossing.test.mjs
import './test-workshop.mjs';
import assert from 'node:assert/strict';
import {existsSync} from 'node:fs';
import {join} from 'node:path';
import {test} from 'node:test';
import {core, DATA, json, photos} from './lib.mjs';

const k = await core();
const file = (film, lang) => join(DATA, film, lang, 'plan.json');
const films = ['what-is-mcp', 'mcp-call-network', 'mcp-call-hardware']
  .flatMap((f) => ['en', 'te'].map((l) => file(f, l)))
  .filter(existsSync);
const ready = (f, max, fix) => {
  const plan = json(f);
  k.crossDay(plan, photos, max, fix);
  return k.settleWide(plan, photos, {});
};
const crossed = (plan) => plan.shots.filter((s) => s.cross);

test('Day 1 has its four crossings, and none when they are switched off', () => {
  assert.deepEqual(
    [films[0], films[2]].flatMap((f) => crossed(ready(f)).map((s) => `${s.id} ${s.cross.other.id}`)),
    ['rehook.13 rehook.14', 'consent.5 consent.6', 'answer.4 answer.5', 'again.1 again.2'],
  );
  assert.equal(crossed(ready(films[0], 0)).length, 0);
  assert.equal(
    crossed(ready(films[0], 8, {'consent.5': {cross: false}})).some((s) => s.id === 'consent.5'),
    false,
  );
});
test('a crossing lasts 1.3 to 3 seconds, has no presenter in it, leaves no gap, and its message lands inside it', () => {
  for (const f of films) {
    const plan = ready(f);
    plan.shots.forEach((s, i) => {
      if (i) assert.equal(s.from, plan.shots[i - 1].to, `${plan.film} ${s.id}`);
    });
    for (const s of crossed(plan)) {
      const {opens, message: m, other, view, edge} = s.cross;
      assert.ok(s.to - opens >= 40 && s.to - opens <= 90, `${s.id}: ${s.to - opens} frames`);
      assert.equal(s.moment ?? other.moment, null);
      assert.ok(opens >= s.from && m.at > opens && m.at + m.frames < s.to - 6, s.id);
      for (const [x, v, w] of [
        [s, view, edge - 4],
        [other, other.view, 1920 - edge - 4],
      ]) {
        const [pw] = photos.plates[x.plate].size;
        const tx = v.at[0] - v.focus[0] * v.s;
        assert.ok(v.pane && tx <= 0.5 && tx + pw * v.s >= w - 0.5, `${s.id}: the photograph covers its pane`);
        const [a, , c] = photos.plates[x.plate].screens.main.quad;
        assert.ok(a[0] * v.s + tx >= -2 && c[0] * v.s + tx <= w + 2, `${s.id}: the whole screen is in its pane`);
      }
    }
  }
});
test('the whole phone: 3 seconds at most, never with the presenter, 15 seconds apart, its two rooms in turn', () => {
  if (!photos.plates['phone@room']) return; // render/wide.py has not run
  for (const f of films) {
    const own = ready(f).shots.filter((s) => /@(room|street)$/.test(s.plate));
    own.forEach((s, i) => {
      assert.ok(s.to - s.from <= 90 && s.moment === null, s.id);
      if (i) {
        assert.ok(s.from - own[i - 1].to >= 450);
        assert.notEqual(s.plate.split('@')[1], own[i - 1].plate.split('@')[1]);
      }
    });
  }
});
test('the last picture: the phone in the calm room, clear of the presenter and of the two free places', () => {
  if (!photos.plates['phone_raw@end']) return;
  const plan = json(films[4]);
  plan.moments.at(-1).end = true;
  k.settleWide(plan, photos, {});
  const s = plan.shots.filter((x) => x.plate === 'phone_raw@end');
  assert.ok(s.length >= 1);
  const [x, , w] = photos.plates['phone_raw@end'].wide.stand;
  for (const {view: v} of s) {
    const [left, right] = [x, x + w].map((p) => (p - v.focus[0]) * v.s + v.at[0]);
    assert.ok(left > k.covers('left')[1][2] - 20 && right < k.END_SCREEN[0][0] - 60, `${left} ${right}`);
  }
});
