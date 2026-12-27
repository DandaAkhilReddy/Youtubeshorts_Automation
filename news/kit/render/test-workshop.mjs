// A workshop of its own for the tests: import it BEFORE lib.mjs. The tests need no photograph, no film and no setting of yours: the
// three whole films of fixtures/ (data only: shots, narrations, the times of their words) are planned here, and what has to be a
// picture is drawn by code. It is made once, in the fast folder, and again when the kit or the fixtures have changed.
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import {dirname, join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {FAST} from '../../tools/where.mjs';

const KIT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const hash = createHash('sha256');
const read = (dir) => {
  for (const e of readdirSync(dir, {withFileTypes: true}).sort((a, b) => (a.name < b.name ? -1 : 1)))
    if (e.isDirectory()) read(join(dir, e.name));
    else if (!e.name.startsWith('.')) hash.update(e.name).update(readFileSync(join(dir, e.name)));
};
for (const d of ['fixtures', 'core', 'shots', 'screens', 'plates', 'ui']) read(join(KIT, d));
hash.update(readFileSync(join(KIT, 'render/lib.mjs'))).update(readFileSync(join(KIT, 'render/stand_ins.py')));
const home = join(FAST, `kit-test-${hash.digest('hex').slice(0, 12)}`);
const FILMS = ['what-is-mcp', 'mcp-call-network', 'mcp-call-hardware'];

if (!existsSync(join(home, 'ready'))) {
  mkdirSync(FAST, {recursive: true});
  for (const old of readdirSync(FAST))
    if (/^kit-test-[0-9a-f]{12}$/.test(old) && join(FAST, old) !== home)
      rmSync(join(FAST, old), {recursive: true, force: true});
  // several test files begin at the same time: each makes its own, the first one that is finished stays
  const part = mkdtempSync(join(FAST, 'kit-testing-'));
  cpSync(join(KIT, 'fixtures'), join(part, 'data'), {recursive: true});
  const settings = {
    data: 'data',
    work: join(home, 'work'),
    photos: {},
    channel: {en: {name: 'yourname'}, te: {name: 'yourname'}},
  };
  writeFileSync(join(part, 'kit.local.json'), JSON.stringify(settings));
  // while it is made, its work lies in it as well
  writeFileSync(join(part, 'making.json'), JSON.stringify({...settings, work: join(part, 'work')}));
  const run = (...list) => {
    const r = spawnSync(process.execPath, [join(KIT, 'kit.mjs'), ...list], {
      encoding: 'utf8',
      env: {...process.env, KIT_CONFIG: join(part, 'making.json')},
    });
    if (!existsSync(join(part, 'data/photos.json')))
      throw new Error(`the workshop of the tests could not be made:\n${r.stdout}${r.stderr}`);
    return r;
  };
  run('photos', '--build');
  for (const film of FILMS)
    for (const lang of ['en', 'te']) {
      const r = run('plan', film, lang);
      if (!existsSync(join(part, 'data', film, lang, 'plan.json')))
        throw new Error(`${film} ${lang}:\n${r.stdout}${r.stderr}`);
    }
  mkdirSync(join(part, 'work'), {recursive: true});
  writeFileSync(join(part, 'ready'), '');
  try {
    renameSync(part, home);
  } catch {
    rmSync(part, {recursive: true, force: true}); // another one was quicker
  }
}
process.env.KIT_CONFIG = join(home, 'kit.local.json');
process.env.KIT_QUIET = '1';
