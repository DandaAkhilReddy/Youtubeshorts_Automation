// judges.js: a team of judges who do not know which model made what. A workflow for Claude Code (its Workflow tool).
//
// args: {job: 'blind', portrait: '/…/portrait.png', dir: '<round>/blind', letters: {T1: 4, T2: 4}}      after sheets.py blind
//       {job: 'grade', portrait: '/…/portrait.png', dir: '<sheets folder>', sheets: 7}                  after sheets.py grade
// It gives back a list with one answer for each judge: save it as answers.json for verdict.py.
// Without Claude Code: give the same words and the same sheets to four people. Never show them key.json.
export const meta = {
  name: 'presenter-judges',
  description: 'Fresh judges grade clips of the presenter without knowing which version made them',
  phases: [{title: 'Judge'}],
};
const A = typeof args === 'string' ? JSON.parse(args) : args;
const grade = (what) => ({type: 'number', description: `1 to 10, halves allowed: ${what}`});
const HUMAN = 'could this be a camera recording of a real person speaking? eyes, eyelids, brows, mouth, teeth, skin';
const SAME = 'exactly the face of the portrait in every picture: hair, nose, beard, shape';
const FAULT = {type: 'string', description: 'the worst thing in a few words, or "none"'};
const list = (name, item, more = {}) => ({
  type: 'object',
  required: [name, ...Object.keys(more)],
  properties: {
    ...more,
    [name]: {type: 'array', items: {type: 'object', required: Object.keys(item), properties: item}},
  },
});
const FAULTS = `Typical faults of such models: a worried look, the inner brows drawn up the whole time; wide bared teeth, a white band instead of teeth, comb-like teeth; a black hole in an open "o"; eyes half shut, looking past the camera, or two eyes that differ; a frozen face; a head that changes its shape; smeared lips. A blink in one or two pictures is natural and no fault.`;
const WHO = {
  photographer:
    'a portrait photographer: light, skin, eyes, whether the face keeps its shape and the picture stays clean',
  casting:
    'a casting director who has seen thousands of real people speak: is this expression alive, relaxed and right for a friendly news presenter',
  speech:
    'a speech therapist who knows how real lips, teeth and the lower jaw move: in calm speech the upper teeth are mostly covered, the lower jaw does the work, lips are never pulled up into a grin',
  viewer: 'an ordinary viewer on a phone who quickly feels that something is "AI"',
};

const blind = () =>
  Object.entries(WHO).map(
    ([name, who]) =>
      () =>
        agent(
          `Blind test. A presenter was filmed or computed in several ways. You do not know which way made which clip, and the letters are mixed anew on every sheet. You are ${who}.
Look with the Read tool first at the face: ${A.portrait} (the clothes differ between clips). Then at every sheet: ${Object.entries(
            A.letters,
          )
            .map(([t, n]) => `${A.dir}/${t}.jpg (letters A to ${String.fromCharCode(64 + n)})`)
            .join(', ')}.
On a sheet every letter has two rows: above 12 pictures over the whole clip, below 18 pictures of the mouth one after the other, 0.08 seconds apart. All letters of a sheet speak the same sentence.
${FAULTS}
Compare the letters of a sheet with each other and use the whole scale: the best and the weakest must be at least two points apart when you see a difference, the same grade when you really see none. Grade EVERY letter of EVERY sheet. Change no files, and do not look for a key.`,
          {
            label: `judge:${name}`,
            phase: 'Judge',
            schema: list(
              'grades',
              {
                sheet: {type: 'string'},
                letter: {type: 'string'},
                human: grade(HUMAN),
                mouth: grade('lips, teeth and jaw move like those of a real speaker'),
                same: grade(SAME),
                fault: FAULT,
              },
              {summary: {type: 'string', description: 'two sentences: what separates the best from the weakest'}},
            ),
          },
        ),
  );

const gradeAll = () => {
  const all = Array.from({length: A.sheets}, (_, i) => i + 1);
  const groups = Math.ceil(A.sheets / 3);
  const jobs = [];
  for (const who of ['photographer', 'casting'])
    for (let g = 0; g < groups; g++) {
      // two judges for every clip, and never the same three sheets together
      const mine = all.filter((n) => (who === 'casting' ? (n - 1) % groups === g : Math.floor((n - 1) / 3) === g));
      if (mine.length) jobs.push([who, mine]);
    }
  return jobs.map(
    ([who, mine]) =>
      () =>
        agent(
          `You grade short clips of one presenter. A video model will be trained on the best ones: a fault that you let through will be learned. You are ${WHO[who]}.
Look with the Read tool first at the face: ${A.portrait}. Then at these sheets: ${mine.map((n) => `${A.dir}/${String(n).padStart(2, '0')}.jpg`).join(', ')}. Every row is one clip (its number above it): ten pictures, about a quarter of a second apart.
${FAULTS}
Be strict: 9 or 10 only for clips that you would believe to be a real recording; about a third of all clips should get 5 or less for "human". Grade EVERY row. Change no files.`,
          {
            label: `grade:${who} ${mine.join(' ')}`,
            phase: 'Judge',
            schema: list('clips', {
              n: {type: 'string', description: 'the three-digit number of the clip'},
              human: grade(HUMAN),
              same: grade(SAME),
              fault: FAULT,
            }),
          },
        ),
  );
};

return (await parallel(A.job === 'grade' ? gradeAll() : blind())).filter(Boolean);
