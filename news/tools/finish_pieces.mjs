/**
 * finish_pieces.mjs: which pieces a film is made of, and which file belongs to which piece.
 *
 *   node news/tools/finish_pieces.mjs <workshop> <film> <lang> <out.json> [--plain | --hd]
 *
 * The kit names a finished piece after everything it is drawn from (code, plan, photographs, the presenter's pictures):
 * a piece whose name is there does not have to be drawn again. This program asks the kit for these names, for the plan
 * as it lies in plan.json now. Run "plan" first when film.json has changed.
 * --plain: ids and pictures only, without names; quick, and the presenter's pictures may be missing.
 * --hd: the pieces of the film as it is drawn in 1080 (finish_film.py --hd), else those in 4K.
 *
 * Makes: [{id, scene, moment, from, to, file, there}], the frames counted from the beginning of the film.
 * Needs: news/kit. finish_lib.py calls it; by hand it is seldom needed.
 */
import {existsSync, readFileSync, writeFileSync} from 'node:fs';
import {register} from 'node:module';
import {join, resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {KIT, ROOT, shop} from './where.mjs';

const [workshop, film, lang, target, ...options] = process.argv.slice(2);
if (!target) {
  console.error(readFileSync(new URL(import.meta.url), 'utf8').match(/\/\*\*([\s\S]*?)\*\//)[1]);
  process.exit(2);
}
const plain = options.includes('--plain');
const uhd = !options.includes('--hd');
const out = resolve(target);
const local = join(shop(workshop), 'kit.local.json');
const stop = (text) => {
  console.error(text);
  process.exit(1);
};
if (!existsSync(join(KIT, 'render/lib.mjs'))) stop(`the film kit is not there: ${KIT}`);
if (!existsSync(local)) stop(`no workshop "${workshop}": ${local} is missing`);
process.env.KIT_CONFIG = local;
process.chdir(ROOT);
const load = (file) => import(pathToFileURL(join(KIT, 'render', file)));

// The two functions that name a piece live inside the kit's render.mjs. A copy of them here would be wrong after the next
// change of the kit, without anybody seeing it. So the kit's own file is loaded, and the two are handed out as well.
const hook = `export async function load(url, context, next) {
  const made = await next(url, context);
  if (!url.endsWith('/kit/render/render.mjs')) return made;
  const text = String(made.source);
  const more = ['printOf', 'encode'].filter((n) => !new RegExp('export\\\\s+(const|function)\\\\s+' + n + '\\\\b').test(text));
  return {...made, source: text + (more.length ? '\\nexport {' + more.join(', ') + '};' : '')};
}`;
register(`data:text/javascript,${encodeURIComponent(hook)}`);

const lib = await load('lib.mjs');
const planFile = join(lib.langDir(film, lang), 'plan.json');
if (!existsSync(planFile)) stop(`no plan yet: ${planFile} ("plan ${film} ${lang}" makes it)`);
const plan = lib.json(planFile);
const folder = join(lib.WORK, 'pieces', `${film}-${lang}${uhd ? '-uhd' : ''}`);
let name = () => null;
if (!plain) {
  const {hostsOf} = await load('host.mjs');
  const {printOf, encode} = await load('render.mjs');
  const code = encode({uhd}, plan.format === 'wide');
  const {hosts} = hostsOf(plan);
  name = (p) => join(folder, `${p.scene}-${printOf(p, plan, hosts, code)}.mp4`);
}
const list = lib.piecesOf(plan).map((p) => {
  const file = name(p);
  return {
    id: p.id,
    scene: p.scene,
    moment: p.moment ?? null,
    from: p.from,
    to: p.to,
    file,
    there: Boolean(file && existsSync(file)),
    folder,
  };
});
writeFileSync(out, JSON.stringify(list, null, 1));
const there = list.filter((p) => p.there);
const pictures = (l) => l.reduce((sum, p) => sum + p.to - p.from, 0);
console.log(
  plain
    ? `${film} ${lang}: ${list.length} pieces, ${pictures(list)} pictures`
    : `${film} ${lang}: ${there.length} of ${list.length} pieces are drawn, ${pictures(there)} of ${pictures(list)} pictures`,
);
