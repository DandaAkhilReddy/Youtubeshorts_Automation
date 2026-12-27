/**
 * A message leaves one machine and arrives at another: the only time a wide film shows two photographs side by side
 * (PLAN 4.6). Two neighbouring shots become one with a `cross`, by rule; the day file's `fix` puts it right by hand.
 *   when     the first ends with something that goes (leave, send, allow, run along a path), the second begins with something
 *            that comes (arrive, result, think); both have a live screen, on two different machines, and the presenter is not there
 *   how many `max` in a film, 1.5 to 3 seconds each, 20 seconds between two (the answer to a request may come back sooner)
 * It draws nothing; video/Crossing.tsx does. The two views are settled with all others (video/wide.ts).
 */
import {PAST} from './acts';
import type {Cross, Photos, Plan, PlannedAct, PlannedShot} from './types';

const GIVES = ['leave', 'send', 'allow', 'run'];
const TAKES = ['arrive', 'result', 'think'];
export const CROSSING = {
  max: 8,
  least: 44,
  most: 90,
  apart: 600,
  /** Frames in which the edge comes in. */ open: 9,
  gap: 8,
};
/** Written by hand for the first shot of a pair: none here, or these parts, words, tone and edge; {} makes a pair where the rule sees none. */
export type CrossFix =
  | false
  | {edge?: number; from?: string; to?: string; chip?: string; tone?: Cross['message']['tone']};

type Data = {app: string; talk?: Record<string, unknown>[]; lines?: (string | {text: string})[]};
const screenOf = (x: PlannedShot) => Object.values(x.screens)[0] as Data | undefined;
const plain = (s: string) =>
  s
    .replace(/\[\w+:([^\]]*)\]/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
const goes = (x: PlannedShot): PlannedAct | undefined =>
  x.acts
    .filter(
      (a) =>
        GIVES.includes(a.act) &&
        a.at > PAST &&
        a.frame >= x.from &&
        a.frame < x.to &&
        (a.act !== 'run' || a.path !== undefined),
    )
    .pop();
const comes = (x: PlannedShot): boolean =>
  x.acts.some((a) => TAKES.includes(a.act) && a.at > PAST && a.frame >= x.from && a.frame < x.from + 16);
/** The last bubble of a kind in a chat: "call1". */
const bubble = (d: Data, kinds: string[]): {part: string; text: string} | null => {
  for (const kind of kinds) {
    const all = (d.talk ?? []).filter((m) => typeof m[kind] === 'string');
    if (all.length) return {part: `${kind}${all.length}`, text: String(all[all.length - 1]![kind])};
  }
  return null;
};
/** The line of a terminal: the one named, else the largest of the last lines that are there when the message goes. */
const row = (d: Data, x: PlannedShot, by: number, named?: string): {part: string; text: string} | null => {
  const lines = (d.lines ?? []).map((l) => (typeof l === 'string' ? {text: l, big: false} : {...l, big: 'size' in l}));
  if (!lines.length) return null;
  const late = new Set(
    x.acts.filter((a) => a.act === 'print' && a.frame > by && a.line !== undefined).map((a) => Number(a.line)),
  );
  const there = lines.map((l, i) => ({...l, n: i + 1})).filter((l) => !late.has(l.n));
  const hit = there.find((l) => `line${l.n}` === named) ?? there.filter((l) => l.big).pop() ?? there.pop();
  return hit ? {part: `line${hit.n}`, text: plain(hit.text)} : null;
};
/** Where the message leaves the first screen, and its words. */
const source = (x: PlannedShot, by: number) => {
  const d = screenOf(x)!;
  return d.app === 'terminal'
    ? row(d, x, by, typeof x.keep === 'string' ? x.keep : undefined)
    : bubble(d, ['call', 'you', 'ai']);
};
/** Where it lands: the line that prints with it, the bubble it brings. */
const target = (x: PlannedShot): string | undefined => {
  const d = screenOf(x)!;
  if (d.app !== 'terminal') return bubble(d, ['result', 'call', 'ai', 'you'])?.part;
  const print = x.acts.find((a) => a.act === 'print' && a.frame >= x.from);
  return print?.line !== undefined ? `line${print.line}` : `line${d.lines?.length ?? 1}`;
};
const upright = (x: PlannedShot) => x.use === 'phone';

const pairOf = (a: PlannedShot, b: PlannedShot, hand: Exclude<CrossFix, false> | undefined): Cross | null => {
  const from0 = Math.max(a.from, a.enter === 'closer' ? a.from + 14 : 0);
  const go = goes(a);
  // it lands with the thing it brings: the line that prints, the result, else a little after the words have come to the second machine
  const brings = b.acts.find(
    (x) => ['print', 'result', 'dock'].includes(x.act) && x.frame >= b.from && x.frame <= b.from + 14,
  );
  const land = brings?.frame ?? b.from + 7;
  const back = a.use === 'terminal' && b.use !== 'terminal';
  // an answer sets out at once: what it carries stands on the first machine from the cut, and a newcomer has time to follow it
  const at = Math.max(
    from0 + (back ? 4 : 2),
    Math.min(go?.frame ?? b.from - 12, land - 16, back ? Math.max(from0 + 4, land - 26) : Infinity),
  );
  const opens = Math.max(from0, Math.min(at - CROSSING.open, b.to - CROSSING.least)); // long enough to be understood
  if (b.to - opens > CROSSING.most || b.to - opens < CROSSING.least - 4) return null;
  if (back)
    a.acts = a.acts.map((x, i, all) =>
      x.act === 'print' && i === all.findIndex((y) => y.act === 'print') && x.frame < b.from && x.frame > at - 4
        ? {...x, frame: a.from - 12, at: (a.from - 12 - a.zero) / 30}
        : x,
    );
  const src = source(a, at);
  const chip = hand?.chip ?? (src && src.text.length <= 26 ? src.text : undefined);
  const to = hand?.to ?? target(b);
  // a result that lies on the second screen from the start comes with the message
  const kind =
    to?.match(/^result\d+$/) && !b.acts.some((x) => x.act === 'result')
      ? [{act: 'result', frame: land, at: (land - b.zero) / 30}]
      : [];
  // the second machine begins to think when it has something to think about
  const after = (x: PlannedAct): PlannedAct =>
    kind.length && x.act === 'think' && x.at > PAST && x.frame < land + 8
      ? {...x, frame: land + 8, at: (land + 8 - b.zero) / 30}
      : x;
  // the message over the edge is the only light on its way
  const quiet = (acts: PlannedAct[]) =>
    acts.filter((x) => x.act !== 'arrive' && x.act !== 'lean' && !(x.act === 'run' && x.path !== undefined));
  a.acts = quiet(a.acts).filter((x) => !(x.act === 'leave' && a.use === 'terminal'));
  const whole = {crop: 'screen' as const, keep: 'none', print: {}, moment: null};
  return {
    other: {
      ...b,
      ...whole,
      enter: 'cut',
      acts: [...quiet(b.acts).map(after), ...kind].sort((x, y) => x.frame - y.frame),
    },
    edge: hand?.edge ?? (upright(b) ? 1180 : upright(a) ? 740 : 960),
    opens,
    message: {
      at,
      frames: land - at,
      tone: hand?.tone ?? (back ? 'green' : 'cyan'),
      ...(chip ? {chip} : {}),
      ...((hand?.from ?? src?.part) ? {from: hand?.from ?? src!.part} : {}),
      ...(to ? {to} : {}),
    },
  };
};

/** Turns pairs of shots into crossings, in place, before the framing (settleWide); the plan's notes say which. `fix`: the day file's, by the first shot's id. */
export function crossDay(
  plan: Plan,
  photos: Photos,
  max = CROSSING.max,
  fix: Record<string, {cross?: CrossFix}> = {},
): void {
  const {shots} = plan;
  const done: {from: number; to: number; way: string}[] = [];
  // 20 seconds between two; only the answer to a request may come back sooner, the same way
  const free = (a: PlannedShot, b: PlannedShot) =>
    done.every(
      (c) =>
        a.from - c.to >= CROSSING.apart ||
        c.from - b.to >= CROSSING.apart ||
        (c.way === `${b.use} ${a.use}` && a.from >= c.to),
    );
  // by hand first, then what flies off by itself, then what is only sent or allowed: the clearer one gets the place
  for (const kinds of [[], ['leave', 'run'], ['send', 'allow']])
    for (let i = 0; i + 1 < shots.length && done.length < max; i++) {
      const [a, b] = [shots[i]!, shots[i + 1]!];
      const hand = fix[a.id]?.cross;
      if (hand === false || a.cross || b.cross) continue;
      if (a.moment || b.moment || b.enter === 'closer' || a.plate === b.plate || !screenOf(a) || !screenOf(b)) continue;
      if (
        kinds.length
          ? hand ||
            a.use === b.use ||
            a.scene !== b.scene ||
            !kinds.includes(goes(a)?.act ?? '') ||
            !comes(b) ||
            b.to - a.from < CROSSING.least ||
            !free(a, b)
          : !hand
      )
        continue;
      const cross = pairOf(a, b, hand);
      if (!cross) continue;
      // a laptop whose screen fills its photograph has no keys in a pane: the same one from further away
      if (cross.other.plate === 'screen' && a.plate !== 'hands' && photos.plates.hands) cross.other.plate = 'hands';
      a.cross = cross;
      a.to = b.to;
      shots.splice(i + 1, 1);
      done.push({from: a.from, to: b.to, way: `${a.use} ${b.use}`});
      plan.notes.push(
        `crossing ${a.id} and ${b.id}: "${cross.message.chip ?? 'a light'}" goes from the ${a.plate} to the ${cross.other.plate}, ${((b.to - cross.opens) / 30).toFixed(1)} s`,
      );
    }
}
