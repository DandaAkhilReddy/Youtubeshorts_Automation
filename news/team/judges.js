export const meta = {
  name: 'news-judges',
  description:
    'Blind test: four fresh judges grade several versions of the presenter without knowing how each one was made. For the lips of one sentence, or for the whole face.',
  phases: [{title: 'Judge'}],
};
// args: {home, about: 'lips' | 'face', portrait: '/absolute/portrait.png', sheets: ['/absolute/sheet-1.jpg', ...], letters: ['A', 'B', ...], sentence?, sounds?, work?}
// The key (which letter is which version) stays with you: never name it here
const NEEDED = ['home', 'about', 'portrait', 'sheets', 'letters'];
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
if (!['lips', 'face'].includes(A.about)) throw new Error("args: about is 'lips' or 'face'");
if (A.about === 'lips') need(A, 'args for the lips', ['sentence']);
const text = {type: 'string'};
const grade = (what) => ({type: 'number', minimum: 1, maximum: 10, description: `1 to 10, halves allowed: ${what}`});
const GRADES = {
  type: 'object',
  required: ['grades', 'best', 'summary'],
  properties: {
    best: {
      type: 'array',
      items: text,
      description: 'the letters from best to weakest (lips), or the best letter of each sheet (face)',
    },
    summary: {type: 'string', description: 'two sentences: what separates the best from the weakest'},
    grades: {
      type: 'array',
      items: {
        type: 'object',
        required: ['sheet', 'letter', 'lips', 'human', 'same', 'fault', 'where'],
        properties: {
          sheet: {type: 'string', description: 'its file name; "all" when a letter stands on one sheet only'},
          letter: {type: 'string', enum: A.letters},
          lips: grade('lips, teeth and jaw move like those of a real speaker and fit the words'),
          human: grade('a camera recording of a real, friendly person?'),
          same: grade('exactly the approved face, hair and clean look'),
          fault: {type: 'string', description: 'the worst thing, or "none"'},
          where: {type: 'string', description: 'the time or picture of the worst mouth, or "none"'},
        },
      },
    },
  },
};
const JUDGES = {
  speech: 'a speech therapist who knows exactly what lips, teeth and the lower jaw do at every sound',
  casting:
    'a casting director who has seen thousands of real people speak: alive, relaxed, friendly, and the mouth like a real one',
  viewer:
    'an ordinary viewer on a phone who quickly feels that something is "AI": teeth that are too wide or too bright, dead or half-shut eyes, lips that do not meet, a frozen or wobbling head',
  ...(A.about === 'lips'
    ? {
        dubbing:
          'a dubbing editor who throws out every take whose mouth does not fit the word, also for a tenth of a second',
      }
    : {
        photographer:
          'a portrait photographer: light, skin, eyes, whether the face keeps its shape and the picture stays clean and sharp',
      }),
};
const values = {PORTRAIT: A.portrait, SHEETS: A.sheets, LETTERS: A.letters, SENTENCE: A.sentence, SOUNDS: A.sounds};
const judged = await parallel(
  Object.entries(JUDGES).map(
    ([judge, WHO]) =>
      () =>
        agent(order(`blind-${A.about}`, {...values, WHO}), {
          label: `judge: ${judge}`,
          phase: 'Judge',
          effort: 'medium',
          schema: GRADES,
        }).then((r) => r && {judge, ...r}),
  ),
);
const came = judged.filter(Boolean);
if (came.length < 4) log(`only ${came.length} of 4 judges came back`);
// The middle of all grades for each letter, best first: look at the single faults too, one fault can count more than half a point
const mean = (letter, field) => {
  const n = came.flatMap((j) => j.grades.filter((g) => g.letter === letter).map((g) => g[field]));
  return n.length ? Math.round((n.reduce((a, b) => a + b, 0) / n.length) * 100) / 100 : null;
};
const table =
  A.sheets.length > 1 && A.about === 'face'
    ? 'the letters may be mixed anew on every sheet: join the grades with your key'
    : A.letters
        .map((letter) => ({
          letter,
          lips: mean(letter, 'lips'),
          human: mean(letter, 'human'),
          same: mean(letter, 'same'),
        }))
        .sort((a, b) => b.lips + b.human - (a.lips + a.human));
return {table, judges: came};
