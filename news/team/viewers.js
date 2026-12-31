export const meta = {
  name: 'news-viewers',
  description:
    'Somebody who has never seen the finished film looks at it picture by picture before it is published; a second one tries to prove every reported fault wrong. Changes nothing.',
  phases: [
    {title: 'Watch', detail: 'one viewer a film, all languages'},
    {title: 'Prove', detail: 'a second pair of eyes on the reported faults'},
  ],
};
// args: {home, today, workshop: 'w1', languages?: ['en', 'te'], script?: 'own' | 'write', watch?: 'folder for the sheets of finish_watch.py, usual: WORK/watch', look?: 'A', work?,
//        films: [{slug, name, date, files: {en: '/absolute/film.mp4', te: '...'}}]}
const NEEDED = ['home', 'today', 'workshop', 'films'];
// ---- the same lines in every team script: a workflow script cannot import or read a file, so the orders are files that each agent reads itself
const A = typeof args === 'string' ? JSON.parse(args) : (args ?? {});
const need = (o, what, names) =>
  names.forEach((n) => {
    if (o?.[n] === undefined) throw new Error(`${what}: "${n}" is missing (see news/team/README.md)`);
  });
need(A, 'args', NEEDED);
if (!/^(\/|[A-Za-z]:)/.test(A.home)) throw new Error('args: "home" has to be the absolute path of the repository');
const LOOK = A.look ?? 'B';
if (!['A', 'B'].includes(LOOK)) throw new Error("args: look is 'B' (usual: the whole screen) or 'A'");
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
const languages = A.languages ?? ['en'];
A.films.forEach((f) => {
  need(f, 'a film', ['slug', 'name', 'date', 'files']);
  need(f.files, `${f.slug}, files`, languages);
});
const text = {type: 'string'};
const list = (items, more = {}) => ({type: 'array', items, ...more});
const strict = (properties) => ({
  type: 'object',
  additionalProperties: false,
  required: Object.keys(properties),
  properties,
});
const FAULT = strict({
  lang: {type: 'string', enum: [...languages, 'all']},
  frame: {type: 'integer'},
  seconds: {type: 'number'},
  what: text,
  proof: {
    type: 'string',
    description: 'how you know: the words on the picture, the line in proof.md, the address you opened',
  },
  fix: {type: 'string', description: 'the smallest change that puts it right'},
});
const WATCHED = strict({
  film: text,
  stop: strict({
    would: {type: 'boolean'},
    why: {type: 'string', description: 'would the first second stop your thumb, and what did it'},
  }),
  leave: list(FAULT, {maxItems: 4, description: 'where you would swipe on, worst first; empty when nowhere'}),
  rhythm: {
    type: 'string',
    description: 'does the presenter come and go like a beat, does a stretch drag (language, seconds)',
  },
  must: list(FAULT),
  nice: list(text, {maxItems: 6}),
  texts: list(text, {description: 'real faults in the posting texts or covers'}),
  verdict: {type: 'string', enum: ['post it', 'repair first']},
  best: {type: 'string', description: 'one sentence: what works best'},
});
const PROVED = strict({
  faults: list(
    strict({
      what: text,
      lang: text,
      frame: {type: 'integer'},
      real: {type: 'boolean'},
      weight: {type: 'string', enum: ['must be repaired before posting', 'small, may stay', 'not a fault']},
      why: text,
      fix: {type: 'string', description: 'exact: which field, old value, new value'},
      where: {type: 'string', description: 'the file and the shot id or line that makes it'},
    }),
  ),
});
const SHOP = `${WORK}/${A.workshop}`;
const values = (f) => ({
  TODAY: A.today,
  NAME: f.name,
  SLUG: f.slug,
  DATE: f.date,
  LANGUAGES: languages,
  LOOK: LOOK === 'A' ? 'A: read look-a.md beside your order, it goes before film.md' : undefined,
  'THE FILMS': f.files,
  WATCH: `${A.watch ?? `${WORK}/watch`}/${f.slug}`,
  STORY: `${WORK}/days/${f.date}/${f.slug}`,
  POSTING: `${WORK}/days/${f.date}/${f.slug}/posting`,
  SHOP,
  FILM: `${SHOP}/data/${f.slug}`,
  SCRIPT: f.script ?? A.script ?? 'write',
});

const seen = await pipeline(
  A.films,
  (f) =>
    agent(order('watch', values(f)), {label: `watch: ${f.slug}`, phase: 'Watch', effort: 'medium', schema: WATCHED}),
  async (r, f) => {
    if (!r) return {film: f.slug, error: 'no viewer came back: this film has NOT been watched'};
    if (!r.must.length && !r.texts.length && !r.leave.length && r.stop.would) return {...r, film: f.slug, proved: []};
    const {stop, rhythm, must, leave, texts} = r;
    const p = await agent(order('second-look', values(f), {'THE VIEWER': {stop, rhythm, must, leave, texts}}), {
      label: `prove: ${f.slug}`,
      phase: 'Prove',
      effort: 'medium',
      schema: PROVED,
    });
    return {
      ...r,
      film: f.slug,
      proved: p ? p.faults : 'the second pair of eyes did not come back: these faults are not checked',
    };
  },
);
return seen.map((s, i) => s ?? {film: A.films[i].slug, error: 'lost: this film has NOT been watched'});
