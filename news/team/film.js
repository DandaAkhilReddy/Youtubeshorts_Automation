export const meta = {
  name: 'news-film',
  description:
    'One film a story as data, in every language, on the recorded voices: a director, a reviewer with fresh eyes, a repairer. No voice, no graphics card, nothing bought or posted.',
  phases: [{title: 'Direct'}, {title: 'Review'}, {title: 'Repair'}],
};
// args: {home, date, workshop: 'w1', clock: 'Thu 15 Jan 10:14', languages?: ['en', 'te'], outfit?, models?: ['absolute path of the data of a finished film'], look?: 'A', work?,
//        begin?: 'direct' | 'review' | 'repair', films: [{slug, title, note?}]}
// film.json has to be begun already (the presenter's blocks S1, S2, ... stand in it). begin 'repair': a film whose repairs were cut off and never seen
const NEEDED = ['home', 'date', 'workshop', 'clock', 'films'];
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
const begin = ['direct', 'review', 'repair'].indexOf(A.begin ?? 'direct');
if (begin < 0) throw new Error("args: begin is 'direct', 'review' or 'repair'");
const text = {type: 'string'};
const REVIEW = {
  type: 'object',
  required: ['verdict', 'stop', 'leave', 'findings'],
  properties: {
    verdict: text,
    stop: {type: 'string', description: 'would the first second stop your thumb, and why'},
    leave: {type: 'array', items: text, description: 'language, second, why you would leave there'},
    findings: {
      type: 'array',
      items: {
        type: 'object',
        required: ['lang', 'where', 'problem', 'fix', 'weight'],
        properties: {
          lang: text,
          where: {type: 'string', description: 'shot id and frames'},
          problem: text,
          fix: text,
          weight: {type: 'string', enum: ['high', 'medium', 'low']},
        },
      },
    },
  },
};
const SHOP = `${WORK}/${A.workshop}`;
const values = (f) => ({
  DATE: A.date,
  SLUG: f.slug,
  TITLE: f.title,
  STORY: `${WORK}/days/${A.date}/${f.slug}`,
  SHOP,
  FILM: `${SHOP}/data/${f.slug}`,
  LANGUAGES: languages,
  LOOK: LOOK === 'A' ? 'A: read look-a.md beside your order, it goes before film.md' : undefined,
  CLOCK: A.clock,
  OUTFIT: A.outfit,
  MODELS: A.models,
  NOTE: f.note,
});
A.films.forEach((f) => need(f, 'a film', ['slug', 'title']));
const run = (name, f, phase, reports, more = {}) =>
  agent(order(name, values(f), reports), {label: `${name}: ${f.slug}`, phase, effort: 'medium', ...more});

return await pipeline(
  A.films,
  (f) => (begin > 0 ? 'made before: read SHOTS.md and film.json' : run('direct', f, 'Direct')),
  async (director, f) => ({
    director,
    review:
      begin > 1
        ? 'made before: read REVIEW.json, when it is there'
        : await run('review', f, 'Review', {'THE DIRECTOR': director}, {schema: REVIEW}),
  }),
  async (r, f) => ({
    slug: f.slug,
    ...r,
    final: await run('repair', f, 'Repair', {'THE DIRECTOR': r.director, 'THE REVIEWER': r.review}),
  }),
);
