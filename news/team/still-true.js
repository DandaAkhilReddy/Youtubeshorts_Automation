export const meta = {
  name: 'news-still-true',
  description:
    'The second look for news: is everything that the films say and show still true at this hour, and what has happened since the recording? Changes no film.',
  phases: [{title: 'Look again', detail: 'one checker a story'}],
};
// args: {home, today, workshop: 'w1', languages?: ['en', 'te'], work?, films: [{slug, name, date, note?}]}
// While the effects are made: a label costs nothing then. The team grade.js looks once more, shortly, at the end
const NEEDED = ['home', 'today', 'workshop', 'films'];
// ---- the same lines in every team script: a workflow script cannot import or read a file, so the orders are files that each agent reads itself
const A = typeof args === 'string' ? JSON.parse(args) : (args ?? {});
const need = (o, what, names) =>
  names.forEach((n) => {
    if (o?.[n] === undefined) throw new Error(`${what}: "${n}" is missing (see news/team/README.md)`);
  });
need(A, 'args', NEEDED);
if (!/^(\/|[A-Za-z]:)/.test(A.home)) throw new Error('args: "home" has to be the absolute path of the repository');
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
const NEWS = {
  type: 'object',
  additionalProperties: false,
  required: ['looked', 'result', 'news', 'places', 'searched'],
  properties: {
    looked: {type: 'string', description: 'the time in the line "Looked:" of fresh.md, UTC'},
    result: {type: 'string', enum: ['nothing new', 'small change', 'the voice is false now']},
    news: {type: 'string', description: 'what is new since the recording, each with source and time; empty when nothing'},
    places: {type: 'string', description: 'the exact label for each language and its shot; or the false sentence and what is true'},
    searched: text,
  },
};
const SHOP = `${WORK}/${A.workshop}`;
return await parallel(
  A.films.map((f) => () => {
    const values = {
      TODAY: A.today,
      NAME: f.name,
      SLUG: f.slug,
      DATE: f.date,
      LANGUAGES: languages,
      STORY: `${WORK}/days/${f.date}/${f.slug}`,
      SHOP,
      FILM: `${SHOP}/data/${f.slug}`,
      EFFECTS: `${SHOP}/vfx/${f.slug}`,
      NOTE: f.note,
    };
    return agent(order('still-true', values), {
      label: `still true: ${f.slug}`,
      phase: 'Look again',
      effort: 'medium',
      schema: NEWS,
    }).then((r) => ({slug: f.slug, ...(r ?? {error: 'no checker came back: nobody has looked'})}));
  }),
);
