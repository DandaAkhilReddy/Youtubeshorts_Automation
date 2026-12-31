/**
 * The daily forms, what the plan sets by itself and what it refuses. "split": the presenter below from the first frame to the last,
 * quick pictures above. "reel": that only in the presenter's moments, about 40 percent of the time; between them the pictures have the
 * whole screen, the voice and the captions go on.
 */
import type {Crop, Plan, PlannedShot, PlateData, Word} from './types';
import {CAPTION_SEAM, H, JUMP, SEAM, UPPER} from './zones';

/** Px of the place above the presenter's seam that a filling picture covers. */
export const high = (): number => SEAM + 62;
/** In frames. A picture above lasts 1.5 to 3 seconds; over 4 the plan refuses it, a flight of the map over 5. A moment of the presenter is one clip: 14 seconds at most. */
export const SPLIT = {quick: 42, slow: 90, longest: 120, flight: 150, moment: 420, words: 6, enlarged: 3.4, gone: 0.52};
/** The same with "upper": 60, the slow pace: a picture stays 2.5 to 5 seconds, a moving place of our own effects up to 7, none under 2. */
export const CALM = {quick: 60, slow: 150, longest: 210};
/** "reel", in frames. How long the presenter is there and away, and how much is real, is counted by share.ts as in every daily film. `loose`: so much a cut may lie beside the plan of the cutter (a shot that is too short begins up to 6 frames earlier). `flight`: a flight of the map, with its closer shots; `drawn`: an animated drawing of ours, the short awesome moment of the film. */
export const REEL = {shortest: 105, long: 255, gap: 90, loose: 8, blocks: [7, 10], flight: 210, drawn: 180};
/** Pieces of the graphics card for a clip of the presenter over so many frames of the film: 12 more before it (the model blinks there), one piece carries 87. The same sum as news/tools/whole.py. */
export const piecesOfClip = (frames: number): number =>
  Math.ceil(Math.max(Math.ceil(((frames + 12) * 5) / 6 - 1e-9) - 1, 1) / 72);
const sec = (n: number) => `${(n / 30).toFixed(1)} s`;
const count = (t: unknown): number =>
  typeof t === 'string' ? t.split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length : 0;

/** How a real piece stands above the seam when the author does not say it: from edge to edge when it is large enough and not too much of it is cut away. A chart, a drawing, a page keeps its own shape. */
export function fillsAbove(plate: PlateData, crop?: Crop): boolean | undefined {
  const real = plate.real as {is?: string; of?: unknown[]} | undefined;
  if (!real || real.of || !['clip', 'photo', 'still', 'illustration'].includes(real.is ?? '')) return undefined;
  const [w, h] = plate.size;
  const s = Math.max(1080 / w, high() / h);
  if (2 * s > SPLIT.enlarged || Math.max(1 - 1080 / (w * s), 1 - high() / (h * s)) > SPLIT.gone) return undefined;
  const box = typeof crop === 'object' ? crop.box : undefined;
  return box && (box[2] * s > 1090 || box[3] * s > high() + 10) ? undefined : true; // what the author wants to see is more than would be seen
}

/** The presenter's moments follow each other without a gap; every second one is a little nearer, so that a new clip is a jump cut. */
export function splitMoments(plan: Plan): void {
  const {lang, problems, moments} = plan;
  const words = (from: number, to: number) => {
    const t = plan.shots
      .filter((x) => x.to > from && x.from < to)
      .map((x) => x.words)
      .join(' ');
    return t.length > 70 ? `${t.slice(0, 70)} ...` : t;
  };
  const gap = (from: number, to: number) => {
    const [a, b] = [moments.filter((m) => m.to <= from).pop(), moments.find((m) => m.from >= to)];
    problems.push(
      `${lang}: nobody speaks below from f${from} to f${to} (${sec(to - from)}, "${words(from, to)}"): in a "split" film the presenter is there from the first frame to the last. ${a && b ? `Let ${a.id} end at the cue where ${b.id} begins ("to": "scene.cue")` : b ? `${b.id} has to begin at "@start" of the first scene` : `${a ? `${a.id} has` : 'The last moment has'} to end at "@end" of the last scene`}`,
    );
  };
  let at = 0;
  moments.forEach((m, i) => {
    if (m.from > at) gap(at, m.from);
    at = Math.max(at, m.to);
    if (m.style !== 'split')
      problems.push(`${lang}, moment ${m.id}: a "split" film has only moments with "style": "split"`);
    if (m.frames > SPLIT.moment)
      problems.push(
        `${lang}, moment ${m.id}: ${m.frames} frames (${sec(m.frames)}), ${SPLIT.moment} (14 s) at most: one clip of the presenter. Begin another moment at a sentence inside "${m.says.slice(0, 160)}"`,
      );
    if (i % 2) m.near = JUMP.near;
  });
  if (at < plan.frames) gap(at, plan.frames);
  if (moments.length && !moments[moments.length - 1]!.line)
    plan.notes.push(`${lang}: the last moment is no finished sentence ("line")`);
}

const ends = (w: string): boolean => /[.?!\u2026\u0964]["'\u201d\u2019)]*$/u.test(w);
/** "reel": where the presenter is and where not. Gives the frames at which the layout changes. */
export function reelMoments(plan: Plan, words: Word[]): number[] {
  const {lang, problems, notes, moments} = plan;
  const says = (from: number, to: number) => {
    const t = words
      .filter((w) => w.frame >= from && w.frame < to)
      .map((w) => w.text)
      .join(' ');
    return t.length > 90 ? `${t.slice(0, 90)} ...` : t;
  };
  if (!moments.length) {
    problems.push(
      `${lang}: a "reel" film needs the presenter's moments, S1, S2, ... ("style": "split"), about 40 percent of the time`,
    );
    return [];
  }
  moments.forEach((m, i) => {
    if (i % 2) m.near = JUMP.near;
    if (m.frames > SPLIT.moment)
      problems.push(
        `${lang}, moment ${m.id}: ${m.frames} frames (${sec(m.frames)}), ${SPLIT.moment} (14 s) at most: one clip of the presenter`,
      );
    else if (m.frames > REEL.long)
      notes.push(
        `${lang}, moment ${m.id}: ${sec(m.frames)}; ${sec(REEL.long)} are enough, then the picture has the whole screen again`,
      );
    if (!m.line && m.frames < REEL.shortest)
      (m.frames < REEL.shortest - REEL.loose ? problems : notes).push(
        `${lang}, moment ${m.id}: ${m.frames} frames (${sec(m.frames)}), ${REEL.shortest} (3.5 s) at least. Let it end at a later sentence than "${m.says.slice(-60)}"`,
      );
    for (const [f, what] of [
      [m.from, 'begins'],
      [m.to, 'ends'],
    ] as const) {
      const last = words.filter((w) => w.frame < f).pop();
      if (last && f < plan.frames && !ends(last.text))
        notes.push(
          `${lang}, moment ${m.id} ${what} inside a sentence, after "${says(f - 40, f)
            .split(' ')
            .slice(-3)
            .join(' ')}"`,
        );
    }
  });
  // the presenter's stretches: moments that follow each other without a gap are one
  const runs = moments.reduce<{from: number; to: number; id: string}[]>((a, m) => {
    const l = a[a.length - 1];
    if (l && m.from <= l.to) l.to = Math.max(l.to, m.to);
    else a.push({from: m.from, to: m.to, id: m.id});
    return a;
  }, []);
  const [first, last] = [runs[0]!, runs[runs.length - 1]!];
  if (first.from > 0)
    problems.push(
      `${lang}: the presenter is not on the first picture; ${moments[0]!.id} has to begin at "@start" of the first scene`,
    );
  if (last.to < plan.frames)
    problems.push(
      `${lang}: the presenter is not on the last picture; ${moments[moments.length - 1]!.id} has to end at "@end" of the last scene`,
    );
  runs.slice(1).forEach((r, i) => {
    const [from, to] = [runs[i]!.to, r.from];
    const n = to - from;
    if (n < REEL.gap)
      (n < REEL.gap - REEL.loose ? problems : notes).push(
        `${lang}: only ${sec(n)} between ${moments.filter((m) => m.to <= from).pop()!.id} and ${r.id}, 3 s at least (or none: one moment goes on where the other ends)`,
      );
  });
  const blocks = moments.filter((m) => !m.line).length;
  if (plan.frames > 3000 && (blocks < REEL.blocks[0]! || blocks > REEL.blocks[1]!))
    notes.push(`${lang}: ${blocks} moments of the presenter; ${REEL.blocks.join(' to ')} are wanted`);
  if (!moments[moments.length - 1]!.line) notes.push(`${lang}: the last moment is no finished sentence ("line")`);
  return runs.flatMap((r) => [r.from, r.to]).filter((f) => f > 0 && f < plan.frames);
}
type Settled =
  | {
      extra?: Record<string, unknown>;
      problems?: string[];
      band?: string;
      low?: number;
      middle?: boolean;
      strip?: boolean;
      cuts?: {after: number; second: number}[];
    }
  | undefined;
/** How the message about a piece that does not fill its place begins (shots/real.tsx). */
export const EMPTY = 'leaves empty space above and below its picture';
/** "reel": the change of the layout is a hard cut, and what a real piece does with the place it has. `older`: a film with "strips": true, where each piece that does not fill its place by itself stays the strip it was. */
export function reelPictures(
  plan: Plan,
  plates: Record<string, PlateData>,
  turns: number[],
  settle: (x: PlannedShot) => Settled,
  older = false,
): void {
  const {lang, problems, notes, shots} = plan;
  const low: string[] = [];
  let refused = false;
  const bands = new Map<string, string[]>();
  const [small, middle, strips]: string[][] = [[], [], []];
  /** Rings, arrows, names, light: they pointed at something in the other layout, now it stands elsewhere. By the clock of their picture: the frame from which on they are gone. */
  const gone = new Map<number, number>();
  const POINT = ['ring', 'arrow', 'name', 'light'];
  const real = (x: PlannedShot | undefined) =>
    x && ['clip', 'picture'].includes(x.use) && plates[x.plate]?.real ? x.plate : undefined;
  shots.forEach((x, i) => {
    if (turns.includes(x.from)) {
      if (['clip', 'picture', 'post'].includes(x.use)) gone.set(x.zero, x.from);
      delete x.before; // a closer shot goes on with the same video or flight, but the camera does not travel from one layout into the other
      if (x.enter === 'whip')
        problems.push(`${lang}, shot ${x.id}: the layout changes here, that is a hard cut; no whip`);
    } else
      for (const f of turns)
        if (f > x.from && f < x.to)
          problems.push(
            `${lang}, shot ${x.id}: the layout changes in its middle, at f${f}. Another shot has to begin there; the same video may go on: {"at": the cue, "closer": true, "crop": ...}`,
          );
    const last = gone.get(x.zero);
    if (last !== undefined) x.acts = x.acts.filter((a) => !(POINT.includes(a.act) && a.frame < last));
    const got = settle(older ? {...x, extra: {strip: 'as the film was begun', ...x.extra}} : x);
    if (got?.extra) x.extra = {...x.extra, ...got.extra};
    problems.push(...(got?.problems ?? []).map((m) => `${lang}, shot ${x.id}: ${m}`));
    refused ||= Boolean(got?.problems?.some((m) => m.startsWith(EMPTY)));
    if (got?.middle) middle!.push(`${x.id} ${x.plate}`);
    if (got?.strip) strips!.push(x.id);
    if (got?.band) {
      const k = `${x.plate} (${got.band})`;
      bands.set(k, [...(bands.get(k) ?? []), x.id]);
    } else if (got?.band === '') small!.push(x.id);
    for (const c of got?.cuts ?? [])
      notes.push(
        `${lang}, shot ${x.id}: ${sec(c.after)} after it begins its video changes to another scene (second ${c.second.toFixed(1)} of ${x.plate}). Look at the pictures after it; another "from", a slower "speed", or the next shot begins there`,
      );
    if ((got?.low ?? 0) > 0.1) low.push(`${x.id} (its lower ${Math.round(100 * got!.low!)}%)`);
    // in both layouts a page stands before a real picture, never on empty dark ground (an older film had it on the whole screen only)
    if (x.use === 'post' && !x.extra.under && !(older && x.style)) {
      const under =
        shots.slice(0, i).reverse().map(real).find(Boolean) ??
        shots
          .slice(i + 1)
          .map(real)
          .find(Boolean);
      if (under) x.extra = {...x.extra, under};
    }
  });
  if (small!.length)
    notes.push(
      `${lang}: these stand as wide as the screen over a soft copy of themselves (a set, or a number under it): ${small!.join(', ')}`,
    );
  if (middle!.length)
    notes.push(
      `${lang}: these wide pieces have no "crop", so they are cut out of their middle. Look at each one and give the upright box in which the thing itself stands: ${middle!.join('; ')}`,
    );
  if (strips!.length > 1 && !older)
    problems.push(
      `${lang}: ${strips!.length} pieces stand as strips with empty space above and below (${strips!.join(', ')}), one in a film at most: every picture fills its place`,
    );
  if (!older && (refused || middle!.length || strips!.length > 1))
    notes.push(
      `${lang}: only for a film that was drawn when such pieces still stood as strips: "strips": true at the top of film.json keeps every picture as it was`,
    );
  if (bands.size)
    notes.push(
      `${lang}: these fill the screen, but not all of their "crop" is seen; all of it with a box no larger than this: ${[...bands].map(([k, ids]) => `${ids.join(' ')} ${k}`).join('; ')}`,
    );
  if (low.length)
    notes.push(
      `${lang}: on the whole screen what the crop {"box"} names reaches under the caption, look at it: ${low.join(', ')}`,
    );
}

/** The pictures above: how long, how many words, and what of a filling piece nobody sees. */
export function splitPictures(plan: Plan, plates: Record<string, PlateData>): void {
  const {lang, problems, notes, shots} = plan;
  const form = `"${plan.form}"`;
  const reel = plan.form === 'reel';
  const [cut, top]: [string[], string[]] = [[], []];
  const [slow, quick]: [string[], string[]] = [[], []];
  const pace = UPPER ? CALM : SPLIT;
  for (const [i, x] of shots.entries()) {
    const n = x.to - x.from;
    const flies = x.use === 'map';
    const flight = reel ? REEL.flight : SPLIT.flight;
    const real = plates[x.plate]?.real as {is?: string} | undefined;
    const drawn = reel && x.use === 'clip' && real?.is === 'drawing';
    const most = flies ? flight : drawn ? Math.max(REEL.drawn, pace.longest) : pace.longest;
    if (n > most)
      problems.push(
        `${lang}, shot ${x.id}: ${n} frames (${sec(n)}), ${sec(most)} at most in a ${form} film${flies ? ' for a flight of the map' : ''}: another picture at a cue inside "${x.words}"`,
      );
    else if (n > pace.slow && !flies && !drawn) slow.push(`${x.id} ${sec(n)}`);
    // with "upper" the loop at the very end is 28 to 46 pictures long, as it should be
    const loop = UPPER && i === shots.length - 1 && x.scene === 'outro';
    if (n < pace.quick && !loop) quick.push(`${x.id} ${sec(n)}`);
    if (flies && x.enter !== 'closer') {
      let end = x.to;
      for (const y of shots.slice(i + 1)) {
        if (y.enter !== 'closer' || y.zero !== x.zero) break;
        end = y.to;
      }
      if (end - x.from > flight && end > x.to)
        notes.push(
          `${lang}, shot ${x.id}: the flight with its closer shots takes ${sec(end - x.from)}; ${flight / 30} s are enough, then a real picture`,
        );
    }
    if (count(x.extra.title) > SPLIT.words)
      problems.push(
        `${lang}, shot ${x.id}: "${String(x.extra.title)}" has ${count(x.extra.title)} words, ${SPLIT.words} at most: the caption is read at the same time`,
      );
    // words that stand there together: the title, its small line, names, tags
    const said = x.acts.filter(
      (a) =>
        a.act !== 'sound' &&
        typeof a.text === 'string' &&
        a.frame < x.to &&
        !x.acts.some((o) => o.act === 'off' && o.at > a.at && o.frame < x.to),
    );
    const all = count(x.extra.title) + count(x.extra.note) + said.reduce((k, a) => k + count(a.text), 0);
    if (all > SPLIT.words && count(x.extra.title) <= SPLIT.words)
      notes.push(`${lang}, shot ${x.id}: ${all} large words stand there together, ${SPLIT.words} are enough`);
    const p = plates[x.plate];
    // an upright drawing made for the whole screen, above the presenter: its top and its lower part are not seen
    if (
      reel &&
      x.style === 'split' &&
      x.extra.fill === undefined &&
      x.crop === 'screen' &&
      real?.is === 'drawing' &&
      p!.size[0] / p!.size[1] < 0.72
    ) {
      const s = 1080 / p!.size[0];
      const mid = (p!.size[1] * s) / 2;
      top.push(
        `${x.id} (rows ${Math.max(0, Math.round((mid - (SEAM + 62) / 2) / s))} to ${Math.round((mid - (SEAM + 62) / 2 + CAPTION_SEAM[1]) / s)} of ${p!.size[1]})`,
      );
    }
    if (x.extra.fill === true && x.crop === 'screen' && p?.real) {
      const tall = x.style === 'split' ? high() : H;
      const s = Math.max(1080 / p.size[0], tall / p.size[1]);
      const [w, h] = [1080 / (p.size[0] * s), tall / (p.size[1] * s)];
      if (Math.min(w, h) < 0.75)
        cut.push(`${x.id} (the middle ${Math.round(100 * Math.min(w, h))}% of its ${w < h ? 'width' : 'height'})`);
    }
  }
  if (slow.length) notes.push(`${lang}: over ${pace.slow / 30} s, better two pictures: ${slow.join(', ')}`);
  if (quick.length) notes.push(`${lang}: under ${pace.quick / 30} s, hardly seen: ${quick.join(', ')}`);
  if (top.length)
    notes.push(
      `${lang}: of these upright drawings only so much is seen above the presenter, the first 375 rows of it under label, title and source: ${top.join(', ')}. "crop": {"box"} without "stay" moves it down when there is free ground; better on the whole screen, or a second time, lower and more compact`,
    );
  if (cut.length)
    notes.push(
      `${lang}: these fill ${plan.form === 'reel' ? 'their place' : 'the upper half'} and are cut: ${cut.join(', ')}. "crop": {"box": [x, y, w, h]} says what has to be seen`,
    );
}
