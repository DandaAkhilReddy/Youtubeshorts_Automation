// node --test news/news.test.mjs   the one command: what "figure" draws and what it leaves alone, and the helpful ends of "maps" and "begin".
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {test} from 'node:test';
import {NEWS, python} from './tools/where.mjs';

/** A film "toy" in a workshop of its own, with these moments in its plan. */
const toy = (moments, use) => {
  const home = mkdtempSync(join(tmpdir(), 'news-command-'));
  const here = join(home, 'w1/data/toy/en');
  const env = {...process.env, NEWS_WORK: home, NEWS_FAST: join(home, 'fast'), NEWS_PYTHON: python()};
  const news = (...list) => {
    const r = spawnSync(process.execPath, [join(NEWS, 'news.mjs'), ...list], {encoding: 'utf8', env});
    return {code: r.status, said: r.stdout + r.stderr};
  };
  mkdirSync(here, {recursive: true});
  const plan = {frames: 60, moments: moments.map((id, i) => ({id, from: i * 10, frames: 6}))};
  writeFileSync(join(here, '../film.json'), JSON.stringify({film: 'toy', scenes: []}));
  writeFileSync(join(here, 'plan.json'), JSON.stringify(plan));
  writeFileSync(join(here, 'words.json'), JSON.stringify({words: [{text: 'Hello', start: 0.1, end: 0.6}]}));
  try {
    use({news, home, host: join(here, 'host'), read: (f) => JSON.parse(readFileSync(join(here, 'host', f), 'utf8'))});
  } finally {
    rmSync(home, {recursive: true, force: true});
  }
};

test('figure: a plan without the presenter is explained, not a crash', () =>
  toy([], ({news, host}) => {
    const {code, said} = news('figure', 'toy', 'en');
    assert.equal(code, 1);
    assert.match(said, /no presenter yet.*PROBLEM/s);
    assert.ok(!said.includes('Traceback') && !existsSync(host));
  }));

test('figure: draws every moment that has no real clip, and never over one', () =>
  toy(['S1', 'S2'], ({news, host, read}) => {
    assert.equal(news('figure', 'toy', 'en').code, 0);
    assert.deepEqual(read('drawn'), ['S1', 'S2']);
    assert.deepEqual(Object.keys(read('host.json')), ['S1', 'S2']);
    // "make.py cut" lays a real clip: other pictures, and its name goes out of the note
    writeFileSync(join(host, 'S1/f-0000.webp'), 'a real clip');
    writeFileSync(join(host, 'drawn'), '["S2"]');
    const again = news('figure', 'toy', 'en');
    assert.equal(again.code, 0, again.said);
    assert.match(again.said, /real clips stay as they are: S1/);
    assert.equal(readFileSync(join(host, 'S1/f-0000.webp'), 'utf8'), 'a real clip');
    assert.deepEqual(Object.keys(read('host.json')).sort(), ['S1', 'S2']);
    // all of them real: the note is gone
    rmSync(join(host, 'drawn'));
    const {code, said} = news('figure', 'toy', 'en');
    assert.equal(code, 1);
    assert.match(said, /clips of a real presenter: nothing was changed/);
  }));

test('maps: a film without a map ends well', () =>
  toy(['S1'], ({news}) => {
    const {code, said} = news('maps', 'toy');
    assert.equal(code, 0, said);
    assert.match(said, /this film has no map, nothing to fetch/);
  }));
