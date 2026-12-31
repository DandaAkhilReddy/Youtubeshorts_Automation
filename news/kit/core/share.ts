/** "share": the daily news films: look A or B, the presenter on the screen for so many percent of the time, most of the pictures real.
    Only a film whose film.json has "share" is counted; any other is planned as it always was. People come for what really happened: nine tenths of the pictures should be real videos, photographs and documents, the rest our own drawings. */
import type {Plan, PlannedShot, PlateData} from './types';

/** Percent of the seconds that are real: under `goal` the plan names the shots that are ours, under `least` it refuses the film (good films of ours had about 80). */
export const REAL = {goal: 90, least: 75};
/** The presenter on the screen: so many percent less or more than "share" are right; so many frames without them at most; a moment "alone" may be a whole short block; pictures a minute: one every 1.5 to 3 seconds, or with "upper": 60 the slow pace, one every 2.5 to 5. */
export const SHARE = {about: 6, without: 420, alone: 135, pace: [20, 40], slow: [12, 24]} as const;
const KIND: Record<string, string> = {
  clip: 'video',
  photo: 'photo',
  still: 'photo',
  chart: 'document',
  page: 'document',
  post: 'document',
  screenshot: 'document',
};
type Mark = {is?: string; of?: {real?: Mark}[]; label?: string | {en?: string; te?: string}};
const sec = (n: number) => `${(n / 30).toFixed(1)} s`;

/** video, photo, document, map, marked (a real picture with our marks on it): real; ours: drawings, "Illustration", our own scenes and screens, the presenter alone; stock: somebody's film that has nothing to do with the story. */
export function kindOf(shot: PlannedShot, plate: PlateData | undefined): string {
  if (shot.use === 'map') return 'map';
  if (!['clip', 'picture', 'post'].includes(shot.use)) return 'ours';
  const real = plate?.real as Mark | undefined;
  const own = real?.label;
  // the label of this language and the English one, each by itself: a Telugu label may begin with a Telugu word, the picture is the same
  const labels = [shot.extra?.label, typeof own === 'string' ? own : own?.en].filter(
    (x): x is string => typeof x === 'string',
  );
  if (labels.some((x) => /\bstock\b/i.test(x))) return 'stock';
  const pieces = real?.of ? real.of.map((x) => x.real) : [real];
  const kinds = pieces.map((x) => KIND[x?.is ?? '']);
  if (kinds.length && kinds.every(Boolean)) return kinds[0]!;
  // the real thing with something of ours on it says so itself: "Photo + our line", "Headline + calendar", "Drawing of the study"
  return real?.is === 'drawing' &&
    labels.some((x) => /^\s*(photo|real|headline|page|post|study|test photo|chart|figure|drawing of the)\b/i.test(x))
    ? 'marked'
    : 'ours';
}

/** Counts the seconds up to the finished last line (the subscribe card is nobody's story) and says it in the plan. */
export function realShare(plan: Plan, plates: Record<string, PlateData>): number {
  const {lang, notes, problems} = plan;
  const end = plan.moments.find((m) => m.line)?.from ?? plan.frames;
  const sum: Record<string, number> = {};
  const own: string[] = [];
  let all = 0;
  for (const x of plan.shots) {
    const n = Math.min(x.to, end) - x.from;
    if (n <= 0) continue;
    const k = kindOf(x, plates[x.plate]);
    sum[k] = (sum[k] ?? 0) + n;
    all += n;
    const what =
      x.use === 'presenter' ? 'the presenter alone' : ((plates[x.plate]?.real as Mark | undefined)?.is ?? x.use);
    if (k === 'ours' || k === 'stock') own.push(`${x.id} ${sec(n)} ${k === 'stock' ? 'stock' : what}`);
  }
  const of = (k: string) => (100 * (sum[k] ?? 0)) / Math.max(1, all);
  const real = 100 - of('ours') - of('stock');
  const parts = ['video', 'photo', 'document', 'marked', 'map', 'ours', 'stock']
    .filter((k) => sum[k])
    .map((k) => `${k} ${Math.round(of(k))}`)
    .join(', ');
  const line = `${lang}: real: ${Math.round(real)} percent of the seconds (${parts})`;
  if (Math.round(real) < REAL.least)
    problems.push(
      `${line}: ${REAL.least} at least, ${REAL.goal} is the goal. Ours or stock: ${own.join(', ')}. Put real pieces there: other stretches of the videos, photographs, lines of the documents`,
    );
  else
    notes.push(
      Math.round(real) < REAL.goal ? `${line}: ${REAL.goal} is the goal. Ours or stock: ${own.join(', ')}` : line,
    );
  return real;
}

/**
 * Wide real pictures that stand alone on the screen as a card on a plain dark ground: half of the picture is empty. Nothing is
 * broken, so it is no problem, but a new director does not see it before the film is drawn. In one line, with what helps.
 */
export function plainCards(plan: Plan, plates: Record<string, PlateData>): string[] {
  const plain = plan.shots.filter((x) => {
    const plate = plates[x.plate];
    const real = plate?.real as (Mark & {groundOf?: string}) | undefined;
    if (
      !plate ||
      x.moment ||
      !['clip', 'picture'].includes(x.use) ||
      !['clip', 'photo', 'still'].includes(real?.is ?? '')
    )
      return false;
    const framed = typeof x.crop === 'object' && 'box' in x.crop;
    return plate.size[0] / plate.size[1] > 1.2 && !real?.groundOf && !framed && x.extra?.fill === undefined;
  });
  if (!plan.share || plan.form || !plain.length) return [];
  return [
    `${plan.lang}: wide pictures alone on the screen, as a card with empty dark ground above and below: ${plain.map((x) => x.id).join(', ')}. In material.json "ground": "own" lays the picture itself, soft and large, behind the card (then "bring" again); a "crop": {"box": [x, y, 700, 800]} round the thing itself makes the card taller; a picture of 1140 lines or more fills the screen with "fill": true`,
  ];
}

/** How long the presenter is there, and how long they are away. Their blocks are chosen by news/tools/whole.py and paid: these are notes. */
export function presenterShare(plan: Plan): void {
  const {lang, notes, moments} = plan;
  const share = plan.share!;
  const there = (100 * moments.reduce((a, m) => a + m.frames, 0)) / Math.max(1, plan.frames);
  if (there < share - SHARE.about || there > share + SHARE.about)
    notes.push(
      `${lang}: the presenter is on the screen for ${Math.round(there)} percent of the time, ${share - SHARE.about} to ${share + SHARE.about} are right ("share": ${share}). Are all blocks of whole.py there, from their first cue to their last?`,
    );
  let at = 0;
  for (const [i, m] of [...moments, {id: 'the end', from: plan.frames, to: plan.frames}].entries()) {
    const n = m.from - at;
    if (Math.round(n / 3) > SHARE.without / 3)
      notes.push(
        `${lang}: ${sec(n)} without the presenter, from ${i ? moments[i - 1]!.id : 'the beginning'} to ${m.id} (f${at} to f${m.from}); ${sec(SHARE.without)} at most`,
      );
    at = Math.max(at, m.to);
  }
}
