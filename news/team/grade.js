export const meta = {
  name: 'news-grade',
  description:
    'The ten checks of a finished film, 10 points each: a new viewer for every film, a checker who looks for news about the story, and a doubter who tests every pass and every fault. The number of the doubter counts. Changes nothing.',
  phases: [
    {title: 'View', detail: 'one viewer for every film, has never heard of the story'},
    {title: 'Look again', detail: 'one checker a story'},
    {title: 'Doubt', detail: 'one doubter a story'},
  ],
};
// args: {home, today, workshop: 'w1', languages?: ['en', 'te'], script?: 'own' | 'write', watch?: 'folder for the sheets of finish_watch.py, usual: WORK/watch', look?: 'A', work?,
//        films: [{slug, name, date, files: {en: '/absolute/film.mp4', te: '...'}, languages?: ['en'] when only this one is ready}]}
// In a second or third round start it anew and never tell anybody here that there was an earlier number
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
const languages = (f) => f.languages ?? A.languages ?? ['en'];
A.films.forEach((f) => {
  need(f, 'a film', ['slug', 'name', 'date', 'files']);
  need(f.files, `${f.slug}, files`, languages(f));
});
const CHECKS = 'STOP, NO WAY, TRUE, REAL, ONLY OURS, HOLD, ON THE WORD, THE FACE, WORDS, READY'.split(', ');
const NEEDS = [
  'nothing',
  'another picture, title or label',
  'a text or a cover',
  'a cut in the film',
  'a new clip of the presenter (costs money)',
  'a new voice (costs money)',
];
const text = {type: 'string'};
const strict = (properties) => ({
  type: 'object',
  additionalProperties: false,
  required: Object.keys(properties),
  properties,
});
const TEN = {
  type: 'array',
  minItems: 10,
  maxItems: 10,
  description: 'the ten checks in their order, n = 1 to 10',
  items: strict({
    n: {type: 'integer', minimum: 1, maximum: 10},
    passed: {type: 'boolean'},
    proof: {type: 'string', description: 'the second, the picture or the source with its exact words; no proof = not passed'},
    missing: {type: 'string', description: 'not passed: what exactly fails, each place with its second; passed: empty'},
    fix: {type: 'string', description: 'not passed: the smallest repair (shot, what instead); passed: empty'},
    needs: {type: 'string', enum: NEEDS},
  }),
};
const VIEW = strict({
  after3seconds: {
    type: 'string',
    description: 'after the first three seconds only: who is seen and what is unbelievable; "I do not know" when it is not clear',
  },
  hold: {
    type: 'array',
    description: 'one entry for every 10 seconds of the film, to its end',
    items: strict({from: {type: 'number'}, to: {type: 'number'}, kept: text}),
  },
  swipe: {type: 'string', description: 'the second at which you would swipe on, and why; "nowhere" only when it is true'},
  checks: TEN,
  best: text,
});
const NEWS = strict({
  looked: {type: 'string', description: 'the time in the line "Looked:" of fresh.md, UTC'},
  result: {type: 'string', enum: ['nothing new', 'small change', 'the voice is false now']},
  news: {type: 'string', description: 'what is new since the recording, each with source and time; empty when nothing'},
  places: {type: 'string', description: 'the exact label for each language and its shot; or the false sentence and what is true'},
  searched: text,
});
const DOUBT = (langs) =>
  strict({
    films: {
      type: 'array',
      items: strict({
        lang: {type: 'string', enum: langs},
        checks: TEN,
        publish: {
          type: 'boolean',
          description: 'false when check 3 fails, a rule about sources is broken or a private person can be recognised',
        },
        why: {type: 'string', description: 'what you changed against the viewer, and why'},
      }),
    },
  });
const SHOP = `${WORK}/${A.workshop}`;
const values = (f) => ({
  TODAY: A.today,
  NAME: f.name,
  SLUG: f.slug,
  DATE: f.date,
  LOOK: LOOK === 'A' ? 'A: read look-a.md beside your order, it goes before film.md' : undefined,
  WATCH: `${A.watch ?? `${WORK}/watch`}/${f.slug}`,
  STORY: `${WORK}/days/${f.date}/${f.slug}`,
  POSTING: `${WORK}/days/${f.date}/${f.slug}/posting`,
  SHOP,
  FILM: `${SHOP}/data/${f.slug}`,
  EFFECTS: `${SHOP}/vfx/${f.slug}`,
  SCRIPT: f.script ?? A.script ?? 'write',
});
const run = (name, f, phase, label, more, reports, schema) =>
  agent(order(name, {...values(f), ...more}, reports), {label, phase, effort: 'medium', schema});
const points = (checks) => checks.filter((c) => c.passed).length * 10;

return await parallel(
  A.films.map((f) => async () => {
    const langs = languages(f);
    const [news, ...views] = await parallel([
      () => run('still-true', f, 'Look again', `still true: ${f.slug}`, {LANGUAGES: langs}, {}, NEWS),
      ...langs.map(
        (l) => () =>
          run('grade-view', f, 'View', `view: ${f.slug} ${l}`, {LANGUAGE: l, 'THE FILM': f.files[l]}, {}, VIEW),
      ),
    ]);
    const seen = langs.map((lang, i) => ({lang, view: views[i]})).filter((v) => v.view);
    if (seen.length < langs.length) log(`${f.slug}: only ${seen.length} of ${langs.length} viewers came back`);
    const there = seen.map((v) => v.lang);
    const doubt = seen.length
      ? await run(
          'grade-doubt',
          f,
          'Doubt',
          `doubt: ${f.slug}`,
          {LANGUAGES: there, 'THE FILMS': Object.fromEntries(there.map((l) => [l, f.files[l]]))},
          {'THE VIEWERS': seen, 'THE CHECKER, THE SECOND LOOK FOR NEWS': news},
          DOUBT(there),
        )
      : null;
    return {
      slug: f.slug,
      news: news ?? 'nobody looked for news: check 3 cannot be passed, start this story again',
      films: langs.map((lang) => {
        const view = seen.find((v) => v.lang === lang)?.view;
        const own = doubt?.films.find((d) => d.lang === lang);
        // Without the second look for news nobody can prove that the film is still true
        const checks = own?.checks.map((c) =>
          !news && c.n === 3 && c.passed
            ? {...c, passed: false, missing: 'the second look for news did not come', fix: 'grade it again', needs: 'nothing'}
            : c,
        );
        return {
          lang,
          score: checks ? points(checks) : 'nobody tested it: grade it again, this is no round',
          viewer: view ? points(view.checks) : null,
          publish: checks ? own.publish && checks.every((c) => c.n !== 3 || c.passed) : false,
          after3seconds: view?.after3seconds,
          swipe: view?.swipe,
          hold: view?.hold,
          failed: checks?.filter((c) => !c.passed).map((c) => ({name: CHECKS[c.n - 1], ...c})),
          why: own?.why,
        };
      }),
    };
  }),
);
