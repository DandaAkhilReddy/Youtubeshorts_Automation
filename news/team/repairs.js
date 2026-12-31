export const meta = {
  name: 'news-repairs',
  description:
    'Small, exact repairs in the data of finished films, each looked at on stills. Nothing is drawn in 4K here.',
  phases: [{title: 'Repair', detail: 'one repairer a film, all languages'}],
};
// args: {home, workshop: 'w1', languages?: ['en', 'te'], watch?: 'the same folder as for viewers.js', look?: 'A', work?, films: [{slug, date, todo: ['exact repair', ...]}]}
const NEEDED = ['home', 'workshop', 'films'];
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
A.films.forEach((f) => need(f, 'a film', ['slug', 'date', 'todo']));
const text = {type: 'string'};
const DONE = {
  type: 'object',
  additionalProperties: false,
  required: ['film', 'changed', 'pieces', 'seen', 'open'],
  properties: {
    film: text,
    changed: {type: 'array', items: text, description: 'each change: file, line, old, new'},
    pieces: {
      type: 'object',
      additionalProperties: false,
      required: languages,
      properties: Object.fromEntries(languages.map((l) => [l, {type: 'array', items: text}])),
      description: 'for each language the ids of the pieces (05, 11a, ...) whose picture REALLY changed',
    },
    seen: {type: 'string', description: 'what you saw on the stills of every changed place'},
    open: {type: 'array', items: text, description: 'what could not be done or looks doubtful'},
  },
};
const SHOP = `${WORK}/${A.workshop}`;
return await parallel(
  A.films.map((f) => () => {
    const values = {
      SLUG: f.slug,
      DATE: f.date,
      LANGUAGES: languages,
      LOOK: LOOK === 'A' ? 'A: read look-a.md beside your order, it goes before film.md' : undefined,
      SHOP,
      FILM: `${SHOP}/data/${f.slug}`,
      STORY: `${WORK}/days/${f.date}/${f.slug}`,
      WATCH: `${A.watch ?? `${WORK}/watch`}/${f.slug}`,
    };
    const todo = f.todo.map((t, i) => `${i + 1}. ${t}`).join('\n');
    return agent(order('small-repairs', {...values, 'THE REPAIRS': `\n${todo}`}), {
      label: `repair: ${f.slug}`,
      phase: 'Repair',
      effort: 'medium',
      schema: DONE,
    });
  }),
);
