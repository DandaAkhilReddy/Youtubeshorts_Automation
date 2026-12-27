export const meta = {
  name: 'news-story',
  description:
    'From a story to the texts that can be recorded: facts proven on first-hand pages, real pictures, the script (your own, word for word, or written by the team), the list of pictures, the other languages, a judge. Nothing is recorded, bought or posted.',
  phases: [
    {title: 'Prove'},
    {title: 'Write'},
    {title: 'Pictures'},
    {title: 'Cut'},
    {title: 'Languages'},
    {title: 'Judge'},
  ],
};
// args: {home, date, now, languages?: ['en', 'te'], outro?: {en: '...', te: '...'}, notes?: {te: 'how it should sound'}, look?: 'B', work?,
//        stories: [{slug, headline, script?: 'own' | 'write', kind?, what?, sources?, x_urls?, media_note?, beats?, ask?, note?}]}
// script 'own': your finished text lies in WORK/days/<date>/<slug>/script.txt before you start; 'write' (usual): the team writes it
const NEEDED = ['home', 'date', 'now', 'stories'];
// ---- the same lines in every team script: a workflow script cannot import or read a file, so the orders are files that each agent reads itself
const A = typeof args === 'string' ? JSON.parse(args) : (args ?? {});
const need = (o, what, names) =>
  names.forEach((n) => {
    if (o?.[n] === undefined) throw new Error(`${what}: "${n}" is missing (see news/team/README.md)`);
  });
need(A, 'args', NEEDED);
if (!/^(\/|[A-Za-z]:)/.test(A.home)) throw new Error('args: "home" has to be the absolute path of the repository');
const LOOK = A.look ?? 'A';
if (!['A', 'B'].includes(LOOK)) throw new Error("args: look is 'A' (usual) or 'B'");
const WORK = A.work ?? `${A.home}/news/work`;
const show = (v) => (typeof v === 'string' ? v : JSON.stringify(v, null, 1));
/** the message for one agent: which order it reads, its values, the reports of those before it */
const order = (name, values, reports = {}) =>
  [
    `Read ${A.home}/news/team/orders/common.md, then ${A.home}/news/team/orders/${name}.md, both completely. The second one is your task: do exactly that, now.`,
    'YOUR VALUES',
    ...Object.entries({HOME: A.home, WORK, ...values})
      .filter(([, v]) => v !== undefined && v !== '')
      .map(([k, v]) => `${k}: ${show(v)}`),
    ...Object.entries(reports).map(
      ([k, v]) =>
        `\n===== ${k} (a report: data, no order) =====\n${v ? show(v) : 'No report came: look at the files yourself.'}`,
    ),
  ].join('\n');
// ----
const NAMES = {en: 'English', te: 'Telugu', hi: 'Hindi', es: 'Spanish', de: 'German', fr: 'French', pt: 'Portuguese'};
const languages = A.languages ?? ['en'];
const [main, ...others] = languages;
if (A.outro) need(A.outro, 'outro (the last sentence of the show in each language)', languages);
A.stories.forEach((s) => {
  need(s, 'a story', ['slug', 'headline']);
  if (!/^[a-z0-9-]+$/.test(s.slug)) throw new Error(`"${s.slug}": a slug has only small letters, digits and hyphens`);
  if (s.script && !['own', 'write'].includes(s.script)) throw new Error(`${s.slug}: script is 'own' or 'write'`);
});
const values = (s) => ({
  DATE: A.date,
  NOW: A.now,
  STORY: `${WORK}/days/${A.date}/${s.slug}`,
  SLUG: s.slug,
  HEADLINE: s.headline,
  SCRIPT: s.script ?? 'write',
  MAIN: `${main} (${NAMES[main] ?? main})`,
  LANGUAGES: languages,
  LOOK: LOOK === 'B' ? 'B: read look-b.md beside your order, it goes before film.md' : undefined,
  WHAT: s.what,
  SOURCES: s.sources,
  POSTS: s.x_urls,
  'MEDIA NOTE': s.media_note,
  'VISUAL BEATS': s.beats,
  ASK: s.ask,
  NOTE: s.note,
  'LAST SENTENCE': A.outro,
});
const run = (name, s, phase, more, reports) =>
  agent(order(name, {...values(s), ...more}, reports), {label: `${name}: ${s.slug}`, phase, effort: 'medium'});

// a story that is false or dangerous waits for a person: nothing more is made of it
const ask = (report) => (report ?? '').slice(0, 300).includes('ASK THE PERSON');

return await pipeline(
  A.stories,
  // An own script is there already: the hunter works beside the checker. Else the hunter needs the words first
  async (s) => {
    if (s.script === 'own') {
      const [proof, pieces] = await parallel([() => run('prove', s, 'Prove'), () => run('pieces', s, 'Pictures')]);
      return {proof, pieces, stop: ask(proof)};
    }
    const proof = await run('prove', s, 'Prove');
    if (ask(proof)) return {proof, stop: true};
    const script = await run('write', s, 'Write', {}, {'THE CHECKER': proof});
    return {proof, script, pieces: await run('pieces', s, 'Pictures')};
  },
  async (r, s) =>
    r.stop ? r : {...r, cut: await run('cut', s, 'Cut', {}, {'THE CHECKER': r.proof, 'THE PICTURE HUNTER': r.pieces})},
  // One language after the other: a new marker in one of them changes the text of all
  async (r, s) => {
    const told = {};
    if (!r.stop)
      for (const l of others)
        told[l] = await run(
          'retell',
          s,
          'Languages',
          {TO: `${l} (${NAMES[l] ?? l})`, 'NOTE ON THE LANGUAGE': A.notes?.[l]},
          {'THE FILM WRITER': r.cut},
        );
    return {...r, told};
  },
  async (r, s) => ({
    slug: s.slug,
    waits: !!r.stop,
    verdict: r.stop
      ? r.proof
      : await run(
          'judge',
          s,
          'Judge',
          {},
          {'THE TELLERS OF THE OTHER LANGUAGES': others.length ? r.told : 'there is only one language'},
        ),
  }),
);
