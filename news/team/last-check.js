export const meta = {
  name: 'news-last-check',
  description:
    'The small last look after a tiny repair of a graded film (one title, one crop, one label): one new doubter with the old list of faults in hand. For everything larger: grade.js again. Changes nothing.',
  phases: [{title: 'Last check', detail: 'one doubter a story'}],
};
// args: {home, today, workshop: 'w1', languages?: ['en', 'te'], script?: 'own' | 'write', watch?: 'folder for the sheets of finish_watch.py, usual: WORK/watch', look?: 'A', work?,
//        films: [{slug, name, date, files: {en: '/absolute/film.mp4', te: '...'}, before: 'the old numbers and faults, word for word', repaired: 'what was changed: shot, seconds, the old and the new thing'}]}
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
  need(f, 'a film', ['slug', 'name', 'date', 'files', 'before', 'repaired']);
  need(f.files, `${f.slug}, files`, languages);
});
const text = {type: 'string'};
const strict = (properties) => ({
  type: 'object',
  additionalProperties: false,
  required: Object.keys(properties),
  properties,
});
const LAST = strict({
  films: {
    type: 'array',
    items: strict({
      lang: {type: 'string', enum: languages},
      repaired: {type: 'boolean', description: 'the old fault is really gone in the finished film'},
      score: {type: 'integer', description: '100 minus 10 for every one of the ten checks that is not passed now'},
      publish: {type: 'boolean'},
      faults: {
        type: 'array',
        description: 'only what makes a check fail',
        items: strict({check: {type: 'integer', minimum: 1, maximum: 10}, where: text, what: text, fix: text}),
      },
      why: text,
    }),
  },
});
const SHOP = `${WORK}/${A.workshop}`;
return await parallel(
  A.films.map((f) => () => {
    const values = {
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
      EFFECTS: `${SHOP}/vfx/${f.slug}`,
      SCRIPT: f.script ?? A.script ?? 'write',
      BEFORE: f.before,
      REPAIRED: f.repaired,
    };
    return agent(order('last-check', values), {
      label: `last check: ${f.slug}`,
      phase: 'Last check',
      effort: 'medium',
      schema: LAST,
    }).then((r) => ({slug: f.slug, ...(r ?? {error: 'no doubter came back: the repair has NOT been looked at'})}));
  }),
);
