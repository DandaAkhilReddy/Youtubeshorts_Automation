// node --test news/kit/render/workshop.test.mjs   a new workshop makes itself; stand-ins, and your own photographs in their place. No browser.
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {test} from 'node:test';
import {KIT, NEWS, python} from '../../tools/where.mjs';
import {running} from './running.mjs';

/** Runs something with a whole news/work of its own. */
const alone = (use) => {
  const home = mkdtempSync(join(tmpdir(), 'kit-workshop-'));
  const env = {
    ...process.env,
    NEWS_WORK: home,
    NEWS_FAST: join(home, 'fast'),
    NEWS_PYTHON: python(), // its own news/work has no Python environment
    KIT_CONFIG: join(home, 'w1/kit.local.json'),
  };
  const node = (...list) => spawnSync(process.execPath, list, {encoding: 'utf8', env});
  const kit = (...list) => node(join(KIT, 'kit.mjs'), ...list);
  try {
    use({home, kit, node, data: join(home, 'w1/data')});
  } finally {
    rmSync(home, {recursive: true, force: true});
  }
};
const picture = (to, size, colour) => {
  const r = spawnSync(
    python(),
    ['-c', `from PIL import Image; Image.new('RGB', ${size}, '${colour}').save(r'${to}')`],
    {encoding: 'utf8'},
  );
  assert.equal(r.status, 0, r.stderr);
};

test('a new workshop has its settings, its photographs and what every film needs, without a word from a person', () =>
  alone(({home, kit, data}) => {
    const r = kit('photos', 'desk', 'laptop');
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /desk/);
    const own = JSON.parse(readFileSync(join(home, 'w1/kit.local.json'), 'utf8'));
    assert.equal(own.data, 'data');
    assert.ok(own.channel.en.name && !JSON.stringify(own).includes('@/'));
    for (const f of [
      'photos.json',
      'public/presenter/figure.webp',
      'public/presenter/figure-shadow.webp',
      'public/gen/grain7.png',
    ])
      assert.ok(existsSync(join(data, f)), f);
  }));
test('a photograph of your own takes the place of a stand-in, another one is added by one command', () =>
  alone(({home, kit, node, data}) => {
    assert.equal(kit('photos', '--build').status, 0);
    const draw = `const {photos, drawMissing} = await import(${JSON.stringify(join(KIT, 'render/lib.mjs'))}); drawMissing(['desk']); console.log(photos.plates.desk.photo)`;
    const file = node('--input-type=module', '-e', draw).stdout.trim().split('\n').at(-1);
    const there = join(data, 'public', file);
    const drawn = statSync(there).size;
    assert.ok(drawn > 1000, 'the stand-in is drawn');
    mkdirSync(join(home, 'photos/library'), {recursive: true});
    picture(join(home, 'photos', file), '(1440, 2560)', 'red');
    assert.equal(kit('photos', '--build').status, 0);
    assert.notEqual(statSync(there).size, drawn);
    const yours = statSync(there).size;
    node('--input-type=module', '-e', draw);
    assert.equal(statSync(there).size, yours, 'a drawing never lies over your photograph');
    picture(join(home, 'room.jpg'), '(1200, 2000)', 'blue');
    const r = kit('photos', '--add', 'my_room', join(home, 'room.jpg'));
    assert.equal(r.status, 0, r.stderr);
    assert.deepEqual(JSON.parse(readFileSync(join(data, 'photos.json'), 'utf8')).plates.my_room.size, [1200, 2000]);
    assert.match(kit('photos', '--add', 'My Room', join(home, 'room.jpg')).stderr, /small letters/);
  }));
test('the example film has a cue for every shot and no problem in either language', () =>
  alone(({home, kit, data}) => {
    const right = (r) => assert.equal(r.status, 0, r.stdout + r.stderr);
    right(kit('photos', '--build'));
    // its four drawings as real/import.py would enter them
    const list = JSON.parse(readFileSync(join(data, 'photos.json'), 'utf8'));
    const credit = {what: 'x', url: 'x', author: 'x', date: '2026', license: 'own work', credit: 'x'};
    const entry = (id, size, more) => ({
      size,
      photo: `real/example/${id}/photo.webp`,
      fg: null,
      screens: {},
      points: {},
      paper: {},
      pieces: {},
      room: 'desk',
      real: {
        film: 'example',
        id,
        is: 'drawing',
        ground: `real/example/${id}/ground.webp`,
        dark: false,
        was: size,
        credit,
        source: 'x',
        ...more,
      },
    });
    const files = (id, n) =>
      Array.from({length: n}, (_, i) => `real/example/${id}/f-${String(i).padStart(4, '0')}.webp`);
    const {items} = JSON.parse(readFileSync(join(NEWS, 'example/material.json'), 'utf8'));
    for (const {id, label} of items) {
      const frames = ['sun', 'dark'].includes(id) ? 180 : 150; // as example/draw.py makes them
      const more = {kind: 'clip', fps: 30, frames, files: files(id, frames), label};
      list.plates[`example.${id}`] = entry(id, [1080, 1920], more);
    }
    writeFileSync(join(data, 'photos.json'), JSON.stringify(list));
    mkdirSync(join(data, 'example'));
    writeFileSync(join(data, 'example/film.json'), readFileSync(join(NEWS, 'example/film.json')));
    // its last sentence, the cards and the way back come from the tool that makes them for every film, as in example/build.mjs
    const env = {...process.env, NEWS_WORK: home};
    const tool = join(NEWS, 'tools/last_line.py');
    const lastLine = () =>
      right(spawnSync(python(), ['-B', tool, 'example', '--shop', 'w1'], {encoding: 'utf8', env}));
    lastLine();
    for (const lang of ['en', 'te']) {
      right(kit('words', 'example', lang));
      lastLine();
      right(kit('plan', 'example', lang));
    }
  }));
test('a program that is gone is known to be gone', () => {
  assert.ok(running(process.pid));
  const gone = spawnSync(process.execPath, ['-e', 'console.log(process.pid)'], {encoding: 'utf8'}).stdout.trim();
  assert.ok(!running(gone));
});
