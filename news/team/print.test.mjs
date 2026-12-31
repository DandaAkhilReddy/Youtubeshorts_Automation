// node --test news/team/print.test.mjs   every example of README.md is a team that can be started; every order that a team names is there. Starts nobody.
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {dirname, join} from 'node:path';
import {test} from 'node:test';
import {fileURLToPath} from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const HOME = join(HERE, '../..');
const TEAMS = readdirSync(HERE)
  .filter((f) => f.endsWith('.js'))
  .map((f) => f.slice(0, -3));
/** The section of each team in README.md, with its arguments out of the first example ({} when it has none). */
const SECTIONS = Object.fromEntries(
  readFileSync(join(HERE, 'README.md'), 'utf8')
    .split(/^### /m)
    .slice(1)
    .map((s) => [s.match(/`([a-z-]+)\.js`/)[1], JSON.parse(s.match(/```json\n([\s\S]*?)\n```/)?.[1] ?? 'null')]),
);
const print = (team, args, ...more) => {
  const folder = mkdtempSync(join(tmpdir(), 'news-team-'));
  try {
    writeFileSync(join(folder, 'args.json'), JSON.stringify({...args, home: HOME}));
    const r = spawnSync(process.execPath, [join(HERE, 'print.mjs'), team, join(folder, 'args.json'), ...more], {
      encoding: 'utf8',
      maxBuffer: 1 << 26,
    });
    return {code: r.status, said: r.stdout, end: r.stderr};
  } finally {
    rmSync(folder, {recursive: true, force: true});
  }
};
// doubt.js takes the arguments of still-true.js: README.md says so
const argsOf = (team) => SECTIONS[team] ?? SECTIONS['still-true'];

test('every team stands in README.md, begins as a workflow script, and its example prints', () => {
  assert.deepEqual(Object.keys(SECTIONS).sort(), [...TEAMS].sort());
  for (const team of TEAMS) {
    assert.match(readFileSync(join(HERE, `${team}.js`), 'utf8'), /^export const meta = \{\n  name: 'news-/, team);
    for (const more of [[], ['--full']]) {
      const {code, end} = print(team, argsOf(team), ...more);
      assert.equal(code, 0, `${team} ${more}: ${end}`);
      assert.match(end, /[1-9]\d* messages/);
    }
  }
});

test('no order lies there that nobody reads', () => {
  const orders = readdirSync(join(HERE, 'orders'));
  const texts = [...TEAMS.map((t) => join(HERE, `${t}.js`)), ...orders.map((o) => join(HERE, 'orders', o))].map((f) =>
    readFileSync(f, 'utf8'),
  );
  // blind-lips and blind-face are put together out of "about"; an order is named with its ending in an order, without it in a team
  const read = (name) => texts.some((t) => t.includes(`\`${name}.md\``) || t.includes(`'${name}'`)) || name.startsWith('blind-');
  assert.deepEqual(
    orders.map((o) => o.slice(0, -3)).filter((o) => !['common', 'look-a'].includes(o) && !read(o)),
    [],
  );
});

test('who looks at a finished film knows that its script was yours, for all films or for one', () => {
  for (const team of ['grade', 'viewers', 'last-check']) {
    const args = argsOf(team);
    const said = (more, film) =>
      print(team, {...args, script: undefined, ...more, films: args.films.map((f) => ({...f, ...film}))}).said;
    assert.match(said({}, {}), /^SCRIPT: write$/m, team);
    assert.match(said({script: 'own'}, {}), /^SCRIPT: own$/m, team);
    assert.match(said({}, {script: 'own'}), /^SCRIPT: own$/m, team);
  }
});

test('a stranger who votes for the opening gets no other paper, and a missing argument is named', () => {
  const {said} = print('story', argsOf('story'), '--full');
  const stranger = said.split(/={100}\n\d+\. /).find((m) => m.startsWith('stranger 1'));
  assert.ok(stranger && !stranger.includes('----- RULES.md -----'));
  const {code, end} = print('grade', {...argsOf('grade'), films: [{slug: 'robot-washes-dishes'}]});
  assert.equal(code, 2);
  assert.match(end, /"name" is missing/);
});
