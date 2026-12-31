/** A real video plays: somebody else's, a few seconds, with its source. Its pictures were made at 30 a second by real/import.py. */
import {Img, staticFile} from 'remotion';
import {actsOf, PAST} from '../core/acts';
import type {Acts, PlannedShot, ShotDef, ShotProps} from '../core/types';
import {FPS} from '../core/zones';
import type {ShotExtras} from '../core/schema';
import {
  aboutOf,
  camera,
  Counter,
  enlargedIn,
  extraOf,
  ownOf,
  FIELDS,
  isReal,
  itemsOf,
  KeepOn,
  Marks,
  PARTS,
  POINT_ACTS,
  MOST,
  problemsOf,
  onWhole,
  Round,
  Scene,
  settleOf,
  shapeOf,
  sourceOf,
  type Look,
} from './real';

type Extra = {
  from?: number;
  speed?: number;
  stay?: boolean;
  front?: unknown;
  behind?: unknown;
  shake?: unknown;
};
const LOOK: Look = {wide: 1080, most: MOST.clip};
const labelOf = (shot: PlannedShot) => extraOf(shot).label ?? 'Real video';
/** The second of the clip at time t of the shot. With an act `play` it stands still until then. */
export const clipTime = (t: number, x: Extra, acts: Acts): number => {
  let at = Number(x.from ?? 0);
  let speed = acts.has('play') ? 0 : Number(x.speed ?? 1);
  let last = 0;
  for (const a of acts.list) {
    if (!['play', 'freeze', 'slow'].includes(a.act) || a.at > t) continue;
    const when = Math.max(0, a.at);
    at += speed * Math.max(0, when - last);
    last = Math.max(last, when);
    speed = a.act === 'freeze' ? 0 : a.act === 'play' ? Number(a.speed ?? x.speed ?? 1) : Number(a.speed ?? 0.4);
    if (a.from !== undefined) at = Number(a.from);
  }
  return at + speed * Math.max(0, t - last);
};

/** Which picture of its piece a clip shows on frame f of the film. */
export const pictureOf = (shot: PlannedShot, f: number): number =>
  Math.max(0, Math.floor(clipTime((f - shot.zero) / FPS, extraOf<Extra>(shot), actsOf(shot.acts)) * FPS + 1e-4));

/** Where the video goes over to another scene (real/import.py: `cuts`, the first picture of each) while this shot plays it: frames after the shot begins, and the second of the clip. */
const cutsIn = (shot: PlannedShot): {after: number; second: number}[] => {
  const {cuts = [], frames = 1} = (itemsOf(shot.plate)[0]?.real ?? {}) as {cuts?: number[]; frames?: number};
  if (!cuts.length) return [];
  const acts = actsOf(shot.acts);
  const at = (f: number) =>
    Math.max(
      0,
      Math.min(frames - 1, Math.floor(clipTime((f - shot.zero) / FPS, extraOf<Extra>(shot), acts) * FPS + 1e-4)),
    );
  return cuts.flatMap((c) => {
    for (let f = shot.from + 1; f < shot.to; f++)
      if (at(f - 1) < c && at(f) >= c && at(f) - at(f - 1) < 8 /* a jump by "play" is the author's */)
        return [{after: f - shot.from, second: c / FPS}];
    return [];
  });
};

const Clip = (p: ShotProps) => {
  const {t, shot, acts, zone} = p;
  const item = itemsOf(shot.plate)[0]!;
  const {files = [], frames = 1} = item.real;
  const label = labelOf(shot);
  const n = Math.max(0, Math.min(frames - 1, Math.floor(clipTime(t, extraOf<Extra>(shot), acts) * FPS + 1e-4)));
  const ct = n / FPS;
  const about = aboutOf(shot, () => item, ct);
  const {frame} = camera(p, item.size, LOOK, label, about);
  const {box: b, s, x, y} = frame.card;
  const inset = b.w < 1070;
  return (
    <Scene p={p} item={item} soft={onWhole(zone) && !frame.fills ? files[n] : undefined}>
      <div
        style={{
          position: 'absolute',
          left: b.x,
          top: b.y,
          width: b.w,
          height: b.h,
          overflow: 'hidden',
          borderRadius: frame.fills || !inset ? 0 : 12,
          boxShadow: frame.fills ? undefined : '0 0 0 1.5px rgba(255,255,255,.16), 0 34px 90px 10px rgba(0,0,0,.55)',
          background: '#05070B',
        }}
      >
        <div style={{position: 'absolute', left: 0, top: 0, transform: `translate(${x}px, ${y}px)`}}>
          <Img
            src={staticFile(files[n]!)}
            style={{
              position: 'absolute',
              left: 0,
              top: 0,
              width: item.size[0],
              height: item.size[1],
              transformOrigin: '0 0',
              transform: `scale(${s})`,
            }}
          />
          <Marks t={t} item={item} acts={acts} s={s} ct={ct} />
          <KeepOn p={p} b={about} s={s} />
        </div>
      </div>
      <Round shot={shot} frame={frame} zone={zone} label={label} source={sourceOf(shot, item)} item={item} />
      {extraOf(shot).count && <Counter t={t} acts={acts} c={extraOf(shot).count!} zone={zone} />}
    </Scene>
  );
};

/** It moves by itself, so it may stand longer than other pictures. */
export const clip: ShotDef & ShotExtras = {
  own: ownOf,
  enlarged: (shot, zone) => {
    const item = itemsOf(shot.plate)[0]!;
    return enlargedIn(
      shot,
      'clip',
      item,
      LOOK,
      labelOf(shot),
      aboutOf(shot, () => item),
      zone,
    );
  },
  settle: (shot, zone) => {
    const cuts = cutsIn(shot);
    return {...settleOf(shot, zone, LOOK, labelOf(shot)), ...(cuts.length ? {cuts} : {})};
  },
  longest: 180,
  use: 'clip',
  does: 'a real video plays, with its source: upright ones from edge to edge, wide ones too in a "reel" film, else large on a quiet ground of their own colours. `plate` is "film.id", made by real/import.py',
  fields: {
    ...FIELDS,
    front:
      'only a piece of our effects: its second row of pictures, see-through, over the whole screen and in front of the presenter (drawn by "npm run news -- vfx draw", laid in by "vfx lay")',
    behind: 'the same, between the presenter and their room',
    shake:
      'only a piece of our effects: hits that shake the whole picture, the presenter too: [{picture: 45, k: 1}], picture = its number in the piece, k = how hard, 0.3 to 1.6',
    from: 'the second of the clip it begins at',
    speed: '1 (usual), 0.25 to 2',
    stay: 'true: its last picture may stand still when it is over',
  },
  acts: {
    ...POINT_ACTS,
    play: {
      does: 'it stands still until now, then it plays',
      args: {from: 'second of the clip', speed: '0.25 to 2'},
      frames: 10,
    },
    slow: {does: 'from now on slower', args: {speed: '0.4'}, frames: 10},
    freeze: {does: 'it stands still from now on', args: {}, frames: 4},
  },
  parts: () => PARTS,
  framing: (shot, crop, zone) => {
    const item = itemsOf(shot.plate)[0]!;
    return shapeOf(
      item.size,
      extraOf(shot),
      crop,
      zone,
      LOOK,
      labelOf(shot),
      aboutOf(shot, () => item),
    );
  },
  check: (shot, plate) => {
    const out = problemsOf(shot, 'clip', () => plate as never, LOOK, labelOf(shot));
    if (out.length) return out;
    const x = extraOf<Extra>(shot);
    const {frames = 0} = itemsOf(shot.plate)[0]!.real;
    const long = frames / FPS;
    const rate = (v: unknown, what: string) => {
      if (v !== undefined && !(typeof v === 'number' && v >= 0.25 && v <= 2)) out.push(`${what} is 0.25 to 2`);
    };
    rate(x.speed, '"speed"');
    for (const k of ['front', 'behind'] as const)
      if (x[k] !== undefined && !(typeof x[k] === 'string' && isReal(x[k])))
        out.push(`"${k}" is a layer that "npm run news -- vfx lay" has laid in, not ${JSON.stringify(x[k])}`);
    const hit = (h?: {picture?: unknown; k?: unknown}) =>
      Number(h?.picture) >= 0 && Number(h?.k ?? 1) > 0 && Number(h?.k ?? 1) <= 1.6;
    if (x.shake !== undefined && !(Array.isArray(x.shake) && x.shake.every(hit)))
      out.push('"shake" is [{"picture": 45, "k": 1}], k 1.6 at most');
    for (const a of shot.acts) if (a.act === 'play' || a.act === 'slow') rate(a.speed, `"${a.act}": "speed"`);
    if (x.from !== undefined && !(typeof x.from === 'number' && x.from >= 0 && x.from < long))
      out.push(`"from" is a second of the clip, which is ${long.toFixed(1)} s long`);
    if (out.length) return out;
    const acts: Acts = {
      list: shot.acts,
      has: (n) => shot.acts.some((a) => a.act === n),
      get: () => undefined,
      at: () => 0,
      when: () => PAST,
    };
    const [t0, t1] = [(shot.from - shot.zero) / FPS, (shot.to - shot.zero) / FPS];
    const over = clipTime(t1, x, acts) - long;
    if (over > 0.34 && !x.stay && clipTime(t1, x, acts) > clipTime(t1 - 0.1, x, acts))
      out.push(
        `the clip is ${long.toFixed(1)} s long and over ${over.toFixed(1)} s before the picture ends. An earlier "from", "speed": ${Math.max(0.25, ((long - clipTime(t0, x, acts)) / (t1 - t0)) * 0.98).toFixed(2)}, or "stay": true (its last picture stands still)`,
      );
    return out;
  },
  draw: (p) => <Clip {...p} />,
};
