export const meta = {
  name: 'news-effects',
  description:
    'The effects of one film that is finished with ordinary cuts: a planner chooses the shots, artists make them in every language, a judge who has not seen the making looks at them in the film, a repairer finishes. Free, on your own computer; nothing is drawn in 4K here.',
  phases: [
    {title: 'Plan', detail: 'one planner'},
    {title: 'Make', detail: 'one artist for each group of shots'},
    {title: 'Judge', detail: 'one pair of fresh eyes, changes nothing'},
    {title: 'Repair', detail: 'one repairer'},
  ],
};
// args: {home, date, workshop: 'w1', slug, title, now: 'Thu 15 Jan 2026, 14:00', until?: '15:00', languages?: ['en', 'te'], artists?: 3, groups?: [['hook', 'loop'], ['post', 'number']], note?, work?}
// One film a run: painting needs the whole computer. With "groups" PLAN.md and shots.json are there already and nobody plans
const NEEDED = ['home', 'date', 'workshop', 'slug', 'title', 'now'];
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
const artists = A.artists ?? 3;
if (!Number.isInteger(artists) || artists < 1 || artists > 4) throw new Error('args: artists is 1 to 4');
const text = {type: 'string'};
const list = (items) => ({type: 'array', items});
const strict = (properties) => ({
  type: 'object',
  additionalProperties: false,
  required: Object.keys(properties),
  properties,
});
const PLAN = strict({
  groups: list({...list(text), description: 'the names of the shots of one artist'}),
  seconds: strict(Object.fromEntries(languages.map((l) => [l, {type: 'number'}]))),
  why: {type: 'string', description: 'two sentences: the idea that holds the effects of this film together'},
});
const MADE = strict({
  shots: list(
    strict({
      shot: text,
      lang: {type: 'string', enum: languages},
      drawn: {type: 'boolean', description: 'the finished piece is there and you looked at its sheet'},
      pictures: {type: 'string', description: 'what stands on which picture, in at most three lines'},
      sounds: list(strict({name: text, picture: {type: 'integer'}, why: text})),
      edge: {
        type: 'string',
        description: "what goes over the edge of the story's picture, on which pictures; empty for the whole screen",
      },
      early: {type: 'string', description: 'where the camera leaves a real picture before or after its cut, in pictures'},
    }),
  ),
  unhappy: {type: 'string', description: 'everything that is not good yet, honestly; "nothing" if nothing'},
});
const SEEN = strict({
  verdict: text,
  findings: list(
    strict({
      shot: text,
      lang: {type: 'string', enum: [...languages, 'all']},
      picture: {type: 'integer', description: 'the picture of the film'},
      what: text,
      fix: {type: 'string', description: 'the smallest change, or "leave it out": the ordinary cut is there'},
      weight: {type: 'string', enum: ['must', 'small']},
    }),
  ),
  best: {type: 'string', description: 'the strongest three moments'},
});
const DONE = strict({
  laid: list(text),
  left_out: list(text),
  repaired: list(text),
  mix: {type: 'string', description: 'for each language the line of the mix: how far the voice is over the rest'},
  open: {type: 'string', description: 'faults that are still there, with shot, language and picture; "nothing" if nothing'},
});
const SHOP = `${WORK}/${A.workshop}`;
const values = {
  DATE: A.date,
  NOW: A.now,
  UNTIL: A.until ?? 'one hour after NOW',
  SLUG: A.slug,
  TITLE: A.title,
  LANGUAGES: languages,
  STORY: `${WORK}/days/${A.date}/${A.slug}`,
  SHOP,
  FILM: `${SHOP}/data/${A.slug}`,
  EFFECTS: `${SHOP}/vfx/${A.slug}`,
  NOTE: A.note,
};
const run = (name, phase, label, more, reports, schema) =>
  agent(order(name, {...values, ...more}, reports), {label, phase, effort: 'high', schema});

let groups = A.groups;
if (!groups) {
  phase('Plan');
  const plan = await run('effects-plan', 'Plan', `plan: ${A.slug}`, {ARTISTS: artists}, {}, PLAN);
  if (!plan) return {slug: A.slug, error: 'no plan came back: the film keeps its ordinary cuts'};
  groups = plan.groups;
  log(`${groups.flat().length} shots with effects: ${JSON.stringify(plan.seconds)} seconds`);
}
phase('Make');
const made = await parallel(
  groups.map((g) => () => run('effects-make', 'Make', `make: ${g.join(' + ')}`, {'YOUR SHOTS': g}, {}, MADE)),
);
const came = made.filter(Boolean);
if (came.length < groups.length) log(`only ${came.length} of ${groups.length} artists came back`);
if (!came.length) return {slug: A.slug, groups, error: 'no artist came back: the film keeps its ordinary cuts'};
// The judge gets the names of the shots, not the artists' own words about them: fresh eyes
phase('Judge');
const seen = await run('effects-judge', 'Judge', `judge: ${A.slug}`, {SHOTS: groups.flat()}, {}, SEEN);
phase('Repair');
const final = await run(
  'effects-repair',
  'Repair',
  `repair: ${A.slug}`,
  {SHOTS: groups.flat()},
  {'THE ARTISTS': came, 'THE JUDGE': seen},
  DONE,
);
return {slug: A.slug, groups, made: came, seen, final: final ?? 'no repairer came back: look at the film yourself'};
