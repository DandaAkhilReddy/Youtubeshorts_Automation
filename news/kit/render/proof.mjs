// The proof that the upright films stay as they are: the plans of the three films of Day 1 (English, Telugu) and of the
// layouts example, and 40 fixed frames as PNG (half size), compared byte for byte.
//   node news/kit/render/proof.mjs before          once, from the untouched kit
//   node news/kit/render/proof.mjs                 draws them again and compares; ends with 1 when anything differs
//   --plans  only the plans (three seconds)          --only what-is-mcp-en-0020,...   some of the frames
import {renderStill} from '@remotion/renderer';
import {createHash} from 'node:crypto';
import {existsSync, mkdirSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {join, resolve} from 'node:path';
import {args, DATA, inTurns, json, makePlan, open, shotAt} from './lib.mjs';

const HOME = resolve(DATA, '../proof');
const FRAMES = {
  'what-is-mcp en': [
    20, 90, 152, 259, 375, 412, 498, 508, 651, 700, 745, 990, 1075, 1310, 1541, 1850, 2215, 4160, 5200,
  ],
  'what-is-mcp te': [100, 1330, 1500, 3500, 5160],
  'mcp-call-network en': [60, 262, 625, 1037, 2325, 2500, 3150],
  'mcp-call-network te': [250, 4010],
  'mcp-call-hardware en': [478, 885, 4067],
  'ex-layouts en': [10, 60, 100, 150],
};
const {opt, words} = args(process.argv.slice(2), ['plans']);
const first = words[0] === 'before';
const dir = join(HOME, first ? 'before' : 'after');
if (first && existsSync(dir)) throw new Error(`${dir} is there already: the proof is made once`);
rmSync(dir, {recursive: true, force: true});
mkdirSync(dir, {recursive: true});
const sha = (b) => createHash('sha256').update(b).digest('hex');
const names = [
  'what-is-mcp en',
  'what-is-mcp te',
  'mcp-call-network en',
  'mcp-call-network te',
  'mcp-call-hardware en',
  'mcp-call-hardware te',
  'ex-layouts en',
];
const plans = {};
for (const n of names) {
  plans[n] = await makePlan(...n.split(' '));
  writeFileSync(join(dir, `${n.replace(' ', '-')}.plan.json`), JSON.stringify(plans[n]));
}
const differ = [];
// other pictures that the untouched kit (commit dcac5b3) itself was seen to draw of a frame: {"file": [sha256]}. Only the untouched
// kit may add one: draw the frame there a dozen times and compare with proof/after
const also = existsSync(join(HOME, 'also.json')) ? json(join(HOME, 'also.json')) : {};
const same = (file) =>
  first ||
  (also[file] ?? []).includes(sha(readFileSync(join(dir, file)))) ||
  (existsSync(join(HOME, 'before', file)) &&
    sha(readFileSync(join(HOME, 'before', file))) === sha(readFileSync(join(dir, file))));
names.map((n) => `${n.replace(' ', '-')}.plan.json`).forEach((f) => same(f) || differ.push(f));
console.log(`plans: ${names.length - differ.length} of ${names.length} ${first ? 'saved' : 'the same'}`);
const TRIES = 40;
let [n, again] = [0, 0];
if (!opt.plans) {
  const all = Object.entries(FRAMES).flatMap(([k, l]) => l.map((f) => shotAt(plans[k], f)));
  for (const [k, whole] of Object.entries(FRAMES)) {
    const list = whole.filter(
      (f) => !opt.only || opt.only.split(',').includes(`${k.replace(' ', '-')}-${String(f).padStart(4, '0')}`),
    );
    if (!list.length) continue;
    const film = await open(plans[k], all, {});
    try {
      await inTurns(list, async (frame) => {
        const file = `${k.replace(' ', '-')}-${String(frame).padStart(4, '0')}.png`;
        // the browser is not exact: one and the same program gives one of a few pictures, some hundred px a shade apart. So a
        // frame is drawn until it has the saved one's bytes; a real change never gets there
        let tries = 0;
        do await renderStill({...film.common, frame, output: join(dir, file), imageFormat: 'png', scale: 0.5});
        while (++tries < (first ? 1 : TRIES) && !same(file));
        if (!same(file)) differ.push(file);
        again += tries - 1;
        n += 1;
      });
    } finally {
      await film.close();
    }
    console.log(`${k}: ${list.length} frames`);
  }
}
if (differ.length) console.log(`DIFFERENT: ${differ.join(', ')}`);
else if (!first) rmSync(dir, {recursive: true, force: true});
console.log(
  first
    ? `saved: ${n} frames in ${dir}`
    : differ.length
      ? `NOT the same: ${differ.length}`
      : `the same byte for byte: ${names.length} plans, ${n} frames${again ? ` (${again} drawn more than once)` : ''}`,
);
process.exit(differ.length ? 1 : 0);
