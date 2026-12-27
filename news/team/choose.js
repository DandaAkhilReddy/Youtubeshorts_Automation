export const meta = {
  name: 'news-choose',
  description:
    'Finds the most viral true stories of the day: four finders that look in different places, then one editor who chooses. Free, public pages only.',
  phases: [
    {title: 'Find', detail: 'four finders, each with another lens'},
    {title: 'Choose', detail: 'one editor'},
  ],
};
// args: {home, date, now, count?: 3, kinds?: [...], old?: ['headlines of the last weeks'], work?}
const NEEDED = ['home', 'date', 'now'];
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
const count = A.count ?? 3;
const KINDS = A.kinds ?? [
  'crazy AI, robots or other technology',
  'a wild moment that a film shows',
  'a surprising story from one country (science, nature, a record, a machine)',
];
const LENSES = {
  posts:
    'WHAT IS BIGGEST ON X today, worldwide: trends of many countries (trends24.in, getdaytrends.com and pages like them), posts and videos that news sites call viral, with their views and likes (python3 news/tools/xpost.py read <address> shows the public numbers of a post).',
  video:
    'WHAT IS WATCHED MOST on YouTube (also Shorts), Instagram and TikTok in the last 48 hours: view numbers and how fast they grow, from public result pages and rankings.',
  front:
    'WHAT EVERYBODY SHARES: the top posts of the last 24 hours on Reddit (r/all, r/nextfuckinglevel, r/interestingasfuck, r/Damnthatsinteresting, r/singularity, r/BeAmazed) with their votes, Hacker News, Google Trends of several countries.',
  world:
    'WHAT NEWSPAPERS OF MANY COUNTRIES carry at the same time: the surprising story that stands on many sites in the same two days (AP Oddities, UPI Odd News, BBC, Reuters, Times of India, SCMP, NHK, Korea Herald, SoraNews24, Guinness World Records): count the sites.',
};
const text = {type: 'string'};
const FOUND = {
  type: 'object',
  required: ['stories'],
  properties: {
    stories: {
      type: 'array',
      maxItems: 8,
      items: {
        type: 'object',
        required: ['headline', 'what', 'when', 'where', 'why', 'proof', 'video', 'score'],
        properties: {
          headline: text,
          what: {type: 'string', description: 'three sentences: what happened, with names and numbers'},
          when: {type: 'string', description: 'day of the event and of the report'},
          where: text,
          why: {type: 'string', description: 'why people share it, with real numbers'},
          proof: {
            type: 'array',
            items: text,
            description: 'addresses that you opened yourself, the first-hand one first',
          },
          video: {type: 'string', description: 'the moving picture that exists of it, with its address'},
          score: {type: 'number', description: '0 to 100: how many views it can get, by its real numbers'},
        },
      },
    },
  },
};
const values = {DATE: A.date, NOW: A.now, KINDS, OLD: A.old};

phase('Find');
const found = await parallel(
  Object.entries(LENSES).map(
    ([lens, what]) =>
      () =>
        agent(order('find', {...values, LENS: what}), {
          label: `find: ${lens}`,
          phase: 'Find',
          effort: 'medium',
          schema: FOUND,
        }).then((r) => r && {lens, ...r}),
  ),
);
const candidates = found.filter(Boolean);
if (candidates.length < 4) log(`only ${candidates.length} of 4 finders came back`);
phase('Choose');
const choice = await agent(order('choose', {...values, COUNT: count}, {'THE CANDIDATES OF THE FINDERS': candidates}), {
  label: 'choose',
  phase: 'Choose',
  effort: 'medium',
});
return {
  choice,
  file: `${WORK}/days/${A.date}/chosen.json`,
  seen: candidates.map((c) => ({lens: c.lens, headlines: c.stories.map((s) => s.headline)})),
};
