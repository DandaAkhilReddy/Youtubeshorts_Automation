#!/usr/bin/env node
/**
 * print.mjs: shows the messages of a team without starting it. Two uses:
 *   - you do not use Claude Code: give the printed messages, one after the other, to the assistant that you use
 *   - you want to see what a team will be told, or whether your arguments are right
 *
 *   node news/team/print.mjs <team> <args.json> [--full]
 *
 * <team>       choose | story | film | effects | still-true | doubt | package | grade | viewers | repairs | last-check | judges
 * <args.json>  a file with the arguments of the team (news/team/README.md has an example for each)
 * --full       puts the text of the orders and of RULES.md (for the effects also vfx/README.md) into each message, for an
 *              assistant that cannot read your files
 *
 * Needs only Node. Makes nothing, calls nobody, costs nothing. Where a message needs the report of an earlier step,
 * the line "<put here the report of ...>" stands in its place.
 */
import {existsSync, readFileSync} from 'node:fs';
import {dirname, join} from 'node:path';
import {fileURLToPath} from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const TEAMS = [
  ...['choose', 'story', 'film', 'effects', 'still-true', 'doubt'],
  ...['package', 'grade', 'viewers', 'repairs', 'last-check', 'judges'],
];
const [team, file] = process.argv.slice(2).filter((a) => !a.startsWith('--'));
const full = process.argv.includes('--full');
const stop = (why) => {
  console.error(why);
  process.exit(2);
};
if (!TEAMS.includes(team) || !file) stop(`node news/team/print.mjs <${TEAMS.join('|')}> <args.json> [--full]`);
if (!existsSync(file)) stop(`${file}: there is no such file`);

let args;
try {
  args = JSON.parse(readFileSync(file, 'utf8'));
} catch (error) {
  stop(`${file} is not JSON: ${error.message}`);
}

/** An answer that fits the schema of a step, so that the steps after it are shown too. */
const example = (schema, label) => {
  if (!schema) return `<put here the report of "${label}">`;
  if (schema.enum) return schema.enum[0];
  if (schema.type === 'object') {
    return Object.fromEntries(Object.entries(schema.properties ?? {}).map(([k, v]) => [k, example(v, label)]));
  }
  if (schema.type === 'array') return [example(schema.items, label)];
  if (schema.type === 'boolean') return false;
  if (schema.type === 'number' || schema.type === 'integer') return 1;
  return `<put here the report of "${label}">`;
};

let count = 0;
const agent = async (message, {label, schema} = {}) => {
  count += 1;
  const files = [...message.matchAll(/\S+\/news\/team\/orders\/[a-z-]+\.md/g)].map((m) => m[0]);
  for (const f of files) {
    if (!existsSync(join(HERE, 'orders', f.split('/').at(-1)))) stop(`${label}: the order ${f} does not exist`);
  }
  console.log(`\n${'='.repeat(100)}\n${count}. ${label}\n${'='.repeat(100)}\n${message}`);
  if (schema) console.log(`\nANSWER AS JSON IN THIS FORM:\n${JSON.stringify(schema)}`);
  if (full) {
    // An order may send its reader to further files beside it: these are added too
    const names = files.map((f) => f.split('/').at(-1));
    for (const name of names) {
      const text = readFileSync(join(HERE, 'orders', name), 'utf8');
      for (const [, more] of text.matchAll(/`([a-z-]+\.md)`/g)) {
        if (existsSync(join(HERE, 'orders', more)) && !names.includes(more)) names.push(more);
      }
      console.log(`\n----- ${name} -----\n${text}`);
    }
    // The blind judges and the strangers of a contest need no other paper than their order
    const blind = names.some((n) => n.startsWith('blind-') || n === 'stranger.md');
    const papers = blind ? [] : names.includes('effects.md') ? ['RULES.md', 'vfx/README.md'] : ['RULES.md'];
    for (const p of papers) console.log(`\n----- ${p} -----\n${readFileSync(join(HERE, '..', p), 'utf8')}`);
  }
  return example(schema, label);
};
const parallel = (thunks) =>
  thunks.reduce(async (done, thunk) => [...(await done), await thunk()], Promise.resolve([]));
const pipeline = async (items, ...stages) => {
  const out = [];
  for (const [i, item] of items.entries()) {
    let value = item;
    for (const stage of stages) value = await stage(value, item, i);
    out.push(value);
  }
  return out;
};

const code = readFileSync(join(HERE, `${team}.js`), 'utf8').replace('export const meta', 'const meta');
const AsyncFunction = (async () => {}).constructor;
try {
  await new AsyncFunction('args', 'agent', 'parallel', 'pipeline', 'phase', 'log', code)(
    args,
    agent,
    parallel,
    pipeline,
    () => {},
    () => {},
  );
} catch (error) {
  stop(`${team}: ${error.message}`);
}
console.error(`${count} messages. Nothing was started.`);
