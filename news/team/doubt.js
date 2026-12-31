export const meta = {
  name: 'news-doubt',
  description:
    'The doubter before the drawing: a fresh pair of eyes on the stills of a film, with the ten checks and eleven faults that were found too late before. A fault costs nothing now. Changes nothing.',
  phases: [{title: 'Doubt', detail: 'one doubter a story, all languages'}],
};
// args: {home, today, workshop: 'w1', languages?: ['en', 'te'], look?: 'A', work?, films: [{slug, name, date, note?: 'what is known and decided'}]}
// The effects are laid in, "plan" and "check" are without a problem, the stills of all shots are drawn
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
A.films.forEach((f) => need(f, 'a film', ['slug', 'name', 'date']));
const text = {type: 'string'};
const strict = (properties) => ({
  type: 'object',
  additionalProperties: false,
  required: Object.keys(properties),
  properties,
});
const WORDS = ['passed', 'not passed', 'cannot be seen yet'];
const FAULTS = strict({
  after3seconds: {type: 'string', description: 'after the first pictures only: who is seen, and what is unbelievable here'},
  checks: {
    type: 'array',
    minItems: 10,
    maxItems: 10,
    items: strict({
      n: {type: 'integer', minimum: 1, maximum: 10},
      ...Object.fromEntries(languages.map((l) => [l, {type: 'string', enum: WORDS}])),
      why: {type: 'string', description: 'the proof: shot, frame or source; short'},
    }),
  },
  faults: {
    type: 'array',
    maxItems: 12,
    items: strict({
      check: {type: 'integer', minimum: 1, maximum: 10},
      lang: {type: 'string', enum: [...languages, 'all']},
      shot: text,
      frame: {type: 'integer'},
      what: text,
      proof: {type: 'string', description: 'the picture you looked at (its file), or the source with its exact words'},
      fix: {type: 'string', description: 'the smallest repair: shot, field, what instead, with a piece that exists'},
      weight: {type: 'string', enum: ['high', 'medium', 'low']},
    }),
  },
  best: {type: 'string', description: 'the strongest moment, one sentence'},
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
      STORY: `${WORK}/days/${f.date}/${f.slug}`,
      POSTING: `${WORK}/days/${f.date}/${f.slug}/posting`,
      SHOP,
      FILM: `${SHOP}/data/${f.slug}`,
      EFFECTS: `${SHOP}/vfx/${f.slug}`,
      NOTE: f.note,
    };
    return agent(order('doubt', values), {
      label: `doubt: ${f.slug}`,
      phase: 'Doubt',
      effort: 'medium',
      schema: FAULTS,
    }).then((r) => ({slug: f.slug, ...(r ?? {error: 'no doubter came back: this film has NOT been looked at'})}));
  }),
);
