/** Rules of a whole film that need no frame: sameness. */
import type {Plan, PlannedShot} from './types';

/** A piece of our own effects (VFX): a finished clip over the story's real pictures, one for each language. Its plate says so: "<film>.vfx-<shot>-<en|te>". */
export const isVfx = (plate: unknown): boolean => String(plate ?? '').includes('.vfx-');
/** The same video goes on over the cut without a gap, held still, in the same framing (only its label or source is another one): nothing jumps. */
const goesOn = (a: PlannedShot, b: PlannedShot): boolean =>
  [a, b].every(
    (x) =>
      x.use === 'clip' &&
      x.move === 'hold' &&
      x.extra.speed === undefined &&
      !x.acts.some((y) => ['freeze', 'slow', 'play'].includes(y.act)),
  ) &&
  JSON.stringify(a.crop) === JSON.stringify(b.crop) &&
  Math.abs(Number(b.extra.from) - Number(a.extra.from ?? 0) - (b.from - a.from) / 30) < 0.002;

export function sameness(plan: Plan): string[] {
  const out: string[] = [];
  const total = plan.frames;
  const share = new Map<string, number>();
  const crops = new Map<string, string[]>();
  const live = new Set<string>();
  const framed = (x: Plan['shots'][number]) => `${JSON.stringify(x.crop)} ${x.moment !== null}`;
  plan.shots.forEach((x, i) => {
    if (x.use === 'map') return; // every flight is another picture
    share.set(x.plate, (share.get(x.plate) ?? 0) + x.to - x.from);
    if (x.use === 'presenter') return; // the presenter alone: the room behind them is the same one every time
    const key = `${x.plate}, crop ${typeof x.crop === 'string' ? x.crop : JSON.stringify(x.crop)}`;
    if (Object.keys(x.screens).length) live.add(key);
    if (x.enter !== 'closer') crops.set(key, [...(crops.get(key) ?? []), x.id]);
    const prev = plan.shots[i - 1];
    // a scene cannot begin with a closer shot: there a clearly other framing does the same
    if (
      prev &&
      prev.use !== 'presenter' &&
      prev.plate === x.plate &&
      x.enter !== 'closer' &&
      !goesOn(prev, x) &&
      (prev.scene === x.scene || framed(prev) === framed(x))
    )
      out.push(
        `${x.id}: the same photograph (${x.plate}) as ${prev.id} just before it, but no closer shot: the picture jumps. ${prev.scene === x.scene ? 'Set "closer": true' : 'Give one of the two another crop'} or take another photograph`,
      );
  });
  // a share only means something in a whole film
  if (total >= 120 * 30)
    for (const [plate, n] of share)
      if (n / total > 0.12)
        out.push(`the photograph ${plate} fills ${((100 * n) / total).toFixed(0)}% of the film, 12% at most`);
  // a photograph with a live screen shows something else every time: one shot in ten (a good film of three minutes: hands 13 of 146); any other picture 4 times
  for (const [key, ids] of crops) {
    const most = live.has(key) ? Math.max(3, Math.ceil(plan.shots.length / 10)) : 4;
    // one flight of our effects runs under several shots, each with its own label
    if (ids.length > most && !isVfx(key))
      out.push(`${key} is shown ${ids.length} times (${ids.join(', ')}), ${most} at most`);
  }
  return out;
}

/** A closer shot whose own crop is never seen, because the lean of the shot before it goes on (a film without "version": 2). Said by plan and check, not written into the plan. */
export function unseen(plan: Plan): string[] {
  return plan.shots.flatMap((x) => {
    if (x.enter !== 'closer' || x.use === 'map' || x.use === 'art') return [];
    const lean = x.acts.filter((a) => a.act === 'lean' && a.frame < x.to).pop();
    if (!lean || lean.frame >= x.from || JSON.stringify(lean.to) === JSON.stringify(x.crop)) return [];
    return [
      `${plan.lang}, shot ${x.id}: its crop ${JSON.stringify(x.crop)} is never seen: the camera stays where the lean before it went (${JSON.stringify(lean.to)}). "version": 2 at the top of film.json lets a closer shot go to its own crop; or leave the lean out, or give the closer shot a lean of its own`,
    ];
  });
}

const OURS = new Set([
  'world',
  'photo',
  'laptop',
  'phone',
  'monitor',
  'hardware',
  'cable',
  'cage',
  'terminal',
  'printer',
  'parcel',
  'lock',
  'dive',
  'plugin',
  'pair',
]);
const COMMON_NAMES =
  /^(I|I'm|I'll|AI|AIs|Subscribe|Follow|Wi-Fi|WhatsApp|Internet|OK|TV|PC|SIM|OTP|UPI|GPS|ATM|GPU|CPU|Yes|No|Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday|January|February|March|April|May|June|July|August|September|October|November|December|English|Telugu)$/;
/** Names in a text: words with a large first letter that do not begin a sentence. */
const namesIn = (text: string): string[] =>
  [...text.matchAll(/(?<![.?!:]["'”’]?)\s([A-Z][\p{L}\p{M}'’-]+)/gu)]
    .map((m) => m[1]!.replace(/['’]s$/, ''))
    .filter((n) => !COMMON_NAMES.test(n));
/** Our own photo-like pictures beside the name of a real place, company or event, with nothing on them that says they are ours: to look at, no fault. */
export function unmarked(plan: Plan, channel = ''): string[] {
  const places = new Set(
    plan.shots.flatMap((x) =>
      Object.values((x.extra.map as {places?: Record<string, {name?: string}>} | undefined)?.places ?? {})
        .map((p) => p?.name)
        .filter(
          (n): n is string => typeof n === 'string' && n.length > 2 && n.split(' ').every((w) => /^[^\p{Ll}]/u.test(w)),
        ),
    ),
  );
  const seen = new Map<string, {ids: string[]; names: Set<string>}>();
  for (const x of plan.shots) {
    if (!OURS.has(x.use) || x.extra.word || Object.values(x.screens).some((d) => (d as {mark?: string}).mark)) continue; // its screen says "our drawing" already
    const texts = [
      x.words,
      ...x.acts.filter((a) => typeof a.text === 'string' && a.frame < x.to).map((a) => String(a.text)),
    ];
    const names = [
      ...texts.flatMap((v) => [...places].filter((n) => v.includes(n))),
      ...namesIn(` ${x.about}`),
      ...namesIn(x.words),
    ];
    const real = names.filter((n) => !channel.includes(n));
    if (!real.length) continue;
    const e = seen.get(x.plate) ?? {ids: [], names: new Set<string>()};
    e.ids.push(x.id);
    real.forEach((n) => e.names.add(n));
    seen.set(x.plate, e);
  }
  return [...seen].map(
    ([plate, {ids, names}]) =>
      `${ids.join(', ')}: our own picture (${plate}) beside ${[...names].slice(0, 4).join(', ')}. If a viewer could take it for the real one: "word": true (a small "Illustration")`,
  );
}
/** Real pieces whose true kind nobody has said (imported before material.json had it), and drawings of ours without any label. */
export function kinds(
  plan: Plan,
  pieceOf: (plate: string) => {is?: string; of?: {real: {is?: string}}[]} | undefined,
): {unsaid: string[]; silent: string[]} {
  const [unsaid, silent] = [new Set<string>(), new Set<string>()];
  for (const x of plan.shots) {
    const real = pieceOf(x.plate);
    if (!real) continue;
    const all = real.of ? real.of.map((i) => i.real.is) : [real.is];
    if (all.some((k) => !k)) unsaid.add(x.plate);
    if (x.extra.label === '' && all.some((k) => k && ['drawing', 'illustration', 'chart'].includes(k)))
      silent.add(x.id);
  }
  return {unsaid: [...unsaid], silent: [...silent]};
}
