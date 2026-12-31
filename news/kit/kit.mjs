#!/usr/bin/env node
// One tool for every film. Run it from the repository's folder:   node news/kit/kit.mjs <command> <film> <en|te> [what] [options]
const HELP = `kit.mjs <command> <film> <en|te> [what...] [options]          (KIT.md explains the format)
  plan    <film> <lang>              checks film.json, sets every frame, says in plain words what to change
  check   <film> <lang> [what]       the same, then measures the frames: zones, presenter, texts, photographs;
                                     only shots that changed   --plain no frames  --again all of them;
                                     --only shop.2,M3,467-522  these alone, in seconds   --since <old plan.json>  what is another one since then;
                                     a full video: two frames a shot, every one when shots are named
  stills  <film> <lang> <what>       what: shop.2 | shop | M3 | moments | all | 467 | 467-522/5
                                     --three first, middle, last  --zones  --bare no captions  --nohost  --scale 0.5  --cols 8  --out dir
  render  <film> <lang> [what]       only what changed, then join, sound, verify   --status --only --excerpt --join --half --uhd --draft --sheets
                                     --uhd: for delivery, 2160x3840 (a full video 2560x1440); --concurrency n: tabs
  verify  <film> <lang>              the gate on the finished file: size, frames, sound, loudness, black, frozen   --uhd --sheets
  words   <film> <lang>              the times of every word: --take <folder with voice.wav, timing.json, script.json>, or --timing and --voice;
                                     finished sentences are laid in; nothing given: estimated from the text; --from <words.json> of a longer film
  mix     <film> <lang>              mix.wav: voice, sounds, rooms (render does it by itself when something changed)   --stems  --check  only when something changed
  captions <film> <lang>             every caption large on sheets, measured in the browser   --presenter on their chest
  host    <film> <lang>              the presenter's moments: what is needed and what is there; --from <cut pictures> [--prefix mt] [--clips <pieces.json>];
                                     --slim  a "split" or "reel" film: only what is seen of them, smaller files, equal ones once (a third of the room)
  sounds                             every sound there is
  new     <film> --script <story>    film.json with the narrations and cues of a story, no shots yet
  photos  [words...]                 searches the photographs;  --add <name> <file>  takes one of your own;  --build makes photos.json anew
  types                              every shot type, screen, action and field there is`;
const [command, ...rest] = process.argv.slice(2);
if (!command || command === 'help' || command === '--help') {
  console.log(HELP);
  process.exit(0);
}
const lib = await import('./render/lib.mjs');
const {opt, words} = lib.args(rest, [
  'three',
  'again',
  'zones',
  'bare',
  'nohost',
  'plain',
  'status',
  ...(command === 'check' ? [] : ['only']),
  'excerpt',
  'join',
  'half',
  'uhd',
  'draft',
  'sheets',
  'build',
  'stems',
  ...(command === 'mix' ? ['check'] : []),
  'presenter',
  'slim',
]);

const said = async (plan) => {
  const {plainCards, unseen, piecesOfClip} = await lib.core();
  const s = plan.shots;
  const len = s.map((x) => x.to - x.from);
  console.log(
    `${plan.film} ${plan.lang}: ${plan.frames} frames (${(plan.frames / 30).toFixed(1)} s${plan.estimated ? ', estimated from the text' : ''}), ${s.length} shots${s.length ? ` of ${Math.min(...len)} to ${Math.max(...len)} frames` : ''}, ${plan.moments.length} moments of the presenter (${(plan.moments.reduce((a, m) => a + m.frames, 0) / 30).toFixed(1)} s${plan.form === 'reel' ? `, ${((plan.moments.reduce((a, m) => a + m.frames, 0) / plan.frames) * 100).toFixed(0)} % of the film, about ${plan.moments.filter((m) => !m.line).reduce((a, m) => a + piecesOfClip(m.frames), 0)} pieces to buy` : ''}), ${plan.cards.length} captions, ${plan.sounds.length} sounds`,
  );
  for (const d of plan.dropped) console.log(`dropped: ${d}`);
  for (const n of plan.notes) console.log(`note: ${n}`);
  for (const n of [...unseen(plan), ...plainCards(plan, lib.photos.plates)]) console.log(`note: ${n}`);
};

async function main() {
  // a new workshop: its list of photographs is made by itself
  if (!lib.hasPhotos() && !(command === 'photos' && (opt.build || opt.add))) {
    (await import('./render/photos.mjs')).build();
    lib.readPhotos();
  }
  if (command === 'photos') {
    const p = await import('./render/photos.mjs');
    if (opt.add) return p.add(opt.add, words[0]);
    return opt.build ? p.build() : p.search(words);
  }
  if (command === 'types') {
    const {REGISTRY} = await lib.core();
    const acts = (a, pad) =>
      Object.entries(a).forEach(([k, v]) =>
        console.log(
          `${pad}${k}: ${v.does}${
            Object.keys(v.args ?? {}).length
              ? `  {${Object.entries(v.args)
                  .map(([n, d]) => `${n}: ${d}`)
                  .join('; ')}}`
              : ''
          }`,
        ),
      );
    const fields = (f, pad) => Object.entries(f).forEach(([k, v]) => console.log(`${pad}${k}  ${v}`));
    console.log('SHOT TYPES ("use")');
    for (const s of Object.values(REGISTRY.shots)) {
      console.log(`\n${s.use}: ${s.does}`);
      fields(s.fields, '  field ');
      acts(s.acts, '  act ');
    }
    console.log('\nIN EVERY SHOT');
    acts(REGISTRY.room, '  act ');
    console.log('\nSCREENS ("app"); ! = needed');
    for (const s of Object.values(REGISTRY.screens)) {
      console.log(`\n${s.app}: ${s.does}`);
      fields(s.fields, '  field ');
      acts(s.acts, '  act ');
    }
    return 0;
  }
  if (command === 'sounds') {
    for (const [k, v] of Object.entries((await lib.core()).SOUND_NAMES)) console.log(`${k}: ${v}`);
    console.log(
      '\nRECORDED: made of real recordings, which "npm run news -- sounds" fetches once, free. Until then a calculated sound of the same kind plays in its place.',
    );
    return 0;
  }
  if (command === 'new') return (await import('./render/voice.mjs')).begin(words[0], opt);
  const [film, lang, ...what] = words;
  if (!film || !['en', 'te'].includes(lang))
    throw new Error(`${command} needs a film and a language: kit.mjs ${command} <film> <en|te>\n\n${HELP}`);
  if (command === 'words') return (await import('./render/voice.mjs')).makeWords(film, lang, opt);
  if (command === 'captions') return (await import('./render/captions.mjs')).captions(film, lang, opt);
  const plan = await lib.makePlan(film, lang);
  if (command === 'plan') {
    await said(plan);
    for (const p of plan.problems) console.log(`PROBLEM ${p}`);
    if (opt.shots) console.log(plan.shots.map((s) => `${s.id}  f${s.from}-${s.to}  ${s.plate}  ${s.words}`).join('\n'));
    console.log(
      plan.problems.length ? `${plan.problems.length} problems` : `fine: ${lib.langDir(film, lang)}/plan.json`,
    );
    return plan.problems.length ? 1 : 0;
  }
  if (!plan.shots.length) {
    for (const p of plan.problems) console.log(`PROBLEM ${p}`);
    return 1;
  }
  if (command === 'stills') {
    if (plan.problems.length)
      console.log(`the plan has ${plan.problems.length} problems (kit.mjs plan ${film} ${lang}); drawn anyway`);
    return (await import('./render/stills.mjs')).stills(plan, what, opt);
  }
  if (command === 'check') {
    await said(plan);
    const bad = await (await import('./render/check.mjs')).check(plan, what, opt);
    console.log(
      bad
        ? `${bad} problem${bad === 1 ? '' : 's'}`
        : `all clear${plan.looked < plan.shots.length && !opt.plain ? `, but only ${plan.looked} of ${plan.shots.length} shots were looked at` : ''}`,
    );
    return bad ? 1 : 0;
  }
  if (command === 'mix') {
    const wav = (await import('./render/voice.mjs')).mixOf(plan, {force: !opt.check, stems: opt.stems});
    if (!wav && opt.check) return 0; // a film without any sound is allowed; the gate looks at it
    if (!wav) console.log('nothing to hear yet: kit.mjs words <film> <lang> --take <folder>');
    return wav ? 0 : 1;
  }
  if (command === 'host') return (await import('./render/host.mjs')).host(plan, opt);
  if (command === 'verify') return (await import('./render/render.mjs')).verify(plan, opt);
  if (command === 'render') return (await import('./render/render.mjs')).render(plan, what, opt);
  throw new Error(`no command "${command}"\n\n${HELP}`);
}
try {
  const code = await main();
  process.exit(typeof code === 'number' && code ? 1 : 0);
} catch (e) {
  console.error(`kit: ${process.env.KIT_DEBUG ? e.stack : (lib.diskFull(e) ?? e.message)}`);
  process.exit(1);
}
