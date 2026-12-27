/**
 * The world outside: people, streets, towers, fibers, halls. The photograph lives a little by itself (city lights and
 * lamps on racks twinkle, a tower's red light blinks, cars run along a road, rain falls, sand runs, a watch ticks: what a
 * photograph has is in its entry, `life` and `points`), and the actions draw what cannot be photographed: radio, light in a cable, a message on its way.
 */
import type {ReactNode} from 'react';
import type {ActSpec, Crop, PlannedAct, PlateData, ShotDef, ShotProps} from '../core/types';
import {DataChip, Packet, pointAlong, type ChipTone} from '../ui/Travel';
import {wordWidth} from '../core/captions';
import {BOTH} from '../ui/fonts';
import {C} from '../ui/tokens';
import {bump, clamp, easeInOut, easeOut, frameOf, hash, lerp, prog, type Pt} from '../ui/time';
import {Glow, LAPTOP} from '../video/Plate';
import {Cut} from '../video/pieces';
import {plateOf} from '../video/plates';
import {TONES} from '../video/room';
import {ABOVE, CAPTION, W, WIDE} from '../core/zones';
import {anekWidth} from '../ui/text';
import {toFrame} from '../video/camera';
import {shotCam} from '../video/framing';
import {partsOf, ScreenShot} from '../video/ScreenShot';

/** A light in the photograph: x, y, radius, colour. */
type Light = [number, number, number, string];
type Flow = {path: string; color?: string; n?: number; speed?: number; r?: number; back?: boolean};
export type Life = {
  /** How the plate's `lights` twinkle. */
  twinkle?: 'city' | 'led' | 'fiber';
  /** Red lamps that blink: names of points. */
  beacons?: string;
  flows?: Flow[];
  rain?: number;
  /** Where the sand falls: [x, top, bottom]. */
  sand?: [number, number, number];
  /** The watch's face: [x, y, length of its hand]; the piece "dial" is the face without the photographed one. */
  second?: [number, number, number];
  /** The light of a phone on a face or a hand: [x, y, rx, ry]. */
  shine?: [number, number, number, number];
};
const lifeOf = (p: PlateData): Life => (p.life ?? {}) as Life;
const color = (v: unknown, or = 'cyan') => TONES[String(v ?? or)] ?? String(v);
const chipTone = (v: unknown): ChipTone =>
  (({violet: 'violet', cyan: 'cyan', green: 'green', amber: 'amber'}) as Record<string, ChipTone>)[
    String(v ?? 'cyan')
  ] ?? 'neutral';
const isPt = (v: unknown): v is Pt =>
  Array.isArray(v) && v.length === 2 && typeof v[0] === 'number' && typeof v[1] === 'number';
const spot = (p: PlateData, v: unknown): Pt | null => {
  const q = typeof v === 'string' ? p.points[v] : v;
  return isPt(q) ? q : Array.isArray(q) && isPt(q[0]) ? q[0] : null;
};
const path = (p: PlateData, v: unknown): Pt[] | null => {
  const q = typeof v === 'string' ? p.points[v] : v;
  return Array.isArray(q) && q.length > 1 && q.every(isPt) ? (q as Pt[]) : null;
};

const Dots = ({w, h, children}: {w: number; h: number; children: ReactNode}) => (
  <svg
    width={w}
    height={h}
    style={{position: 'absolute', left: 0, top: 0, overflow: 'visible', mixBlendMode: 'screen', pointerEvents: 'none'}}
  >
    {children}
  </svg>
);
/** One soft light: core and halo as flat circles, cheap enough for a hundred of them. */
const Spark = ({x, y, r, c, a}: {x: number; y: number; r: number; c: string; a: number}) =>
  a <= 0.01 ? null : (
    <g opacity={a}>
      <circle cx={x} cy={y} r={r * 2.6} fill={c} opacity="0.12" />
      <circle cx={x} cy={y} r={r * 1.7} fill={c} opacity="0.25" />
      <circle cx={x} cy={y} r={r} fill={c} opacity="0.7" />
      <circle cx={x} cy={y} r={r * 0.45} fill="#FFFFFF" />
    </g>
  );
const Stream = ({
  pts,
  t,
  c,
  n,
  speed,
  r,
  back,
  a = 1,
}: {
  pts: Pt[];
  t: number;
  c: string;
  n: number;
  speed: number;
  r: number;
  back?: boolean;
  a?: number;
}) => (
  <>
    {Array.from({length: n}, (_, i) => {
      const u = ((((i + 0.6 * hash(i, 9)) / n + t * speed * (0.85 + 0.3 * hash(i, 3))) % 1) + 1) % 1;
      const [x, y] = pointAlong(pts, back ? 1 - u : u);
      return (
        <Spark key={i} x={x} y={y} r={r * (0.7 + 0.6 * hash(i, 5))} c={c} a={a * Math.min(1, u * 8, (1 - u) * 8)} />
      );
    })}
  </>
);

const Alive = ({
  t,
  plate,
  w,
  h,
  burst,
  still,
}: {
  t: number;
  plate: PlateData;
  w: number;
  h: number;
  burst: number;
  still: boolean;
}) => {
  const life = lifeOf(plate);
  const lights = (life.twinkle && Array.isArray(plate.points.lights) ? plate.points.lights : []) as Light[];
  const f = frameOf(t);
  const beacons = life.beacons ? ((plate.points[life.beacons] ?? []) as Pt[]) : [];
  const blink = Math.max(0, Math.sin((t + 0.25) * Math.PI * 1.5)) ** 0.6;
  return (
    <>
      <Dots w={w} h={h}>
        {!still &&
          lights.map(([x, y, r, c], i) => {
            const k = hash(i, 1);
            const a =
              life.twinkle === 'led'
                ? hash(i, Math.floor((f + i * 2) / (3 + (i % 4)))) > 0.62
                  ? 0.75
                  : 0
                : life.twinkle === 'fiber'
                  ? 0.12 + 0.55 * Math.max(0, Math.sin(t * (2.2 + 2 * k) + k * 40)) ** 2
                  : 0.5 * Math.max(0, Math.sin(t * (1.4 + 2.4 * k) + k * 40)) ** 3;
            // a pulse of light arrives: the far ends of the fibers light one after the other, from right to left
            const p = burst > -900 ? bump(t, burst + (1 - x / w) * 0.4 + 0.1 * k, 0.3) : 0;
            return <Spark key={i} x={x} y={y} r={r * (1 + 0.9 * p)} c={c} a={Math.min(1, a + p)} />;
          })}
        {!still &&
          (life.flows ?? []).map((q, i) => {
            const pts = path(plate, q.path);
            return (
              pts && (
                <Stream
                  key={i}
                  pts={pts}
                  t={t}
                  c={color(q.color, 'white')}
                  n={q.n ?? 12}
                  speed={q.speed ?? 0.12}
                  r={q.r ?? 5}
                  back={q.back}
                  a={0.7}
                />
              )
            );
          })}
        {beacons.map(([x, y], i) => (
          <Spark key={i} x={x} y={y} r={8 + 3 * blink} c="#FF4A42" a={0.15 + 0.85 * blink} />
        ))}
      </Dots>
      {life.shine && (
        <Glow
          x={life.shine[0]}
          y={life.shine[1]}
          rx={life.shine[2]}
          ry={life.shine[3]}
          color="#BCD0FF"
          alpha={0.07 + 0.05 * hash(Math.floor(f / 5), 2)}
        />
      )}
      {life.sand &&
        (() => {
          const [x, y0, y1] = life.sand;
          return (
            <svg width={w} height={h} style={{position: 'absolute', left: 0, top: 0, overflow: 'visible'}}>
              {Array.from({length: 46}, (_, i) => {
                const u = (t * 1.5 + hash(i, 1)) % 1;
                const s = u * u;
                return (
                  <circle
                    key={i}
                    cx={x + (hash(i, 2) - 0.5) * (3 + 7 * s)}
                    cy={lerp(y0, y1, s)}
                    r={1.3 + 1.3 * hash(i, 3)}
                    fill={i % 3 ? '#C9A27A' : '#F1D6B4'}
                    opacity="0.9"
                  />
                );
              })}
              {Array.from({length: 16}, (_, i) => {
                const u = (t * 2.2 + hash(i, 6)) % 1;
                const s = i % 2 ? 1 : -1;
                return (
                  <circle
                    key={i}
                    cx={x + s * (4 + 60 * u * (0.5 + hash(i, 7)))}
                    cy={y1 - 5 + 34 * u - 14 * Math.sin(Math.PI * u)}
                    r="1.6"
                    fill="#E3BD92"
                    opacity={1 - u}
                  />
                );
              })}
            </svg>
          );
        })()}
      {life.rain && (
        <svg width={w} height={h} style={{position: 'absolute', left: 0, top: 0, overflow: 'visible'}}>
          {Array.from({length: Math.round(90 * life.rain)}, (_, i) => {
            const near = hash(i, 4);
            const u = (t * (1.5 + 1.3 * near) + hash(i, 1)) % 1;
            const x = hash(i, 2) * (w + 160) - 40 - 50 * u;
            const y = lerp(-140, h + 40, u);
            const l = 40 + 70 * near;
            return (
              <line
                key={i}
                x1={x}
                y1={y}
                x2={x - l * 0.045}
                y2={y + l}
                stroke="#D6E2FF"
                strokeWidth={1 + 1.6 * near}
                opacity={0.12 + 0.2 * near}
                strokeLinecap="round"
              />
            );
          })}
        </svg>
      )}
    </>
  );
};
/** Radio: rings that leave a point and fade; towards a target only the part of them that goes there. */
const Rings = ({
  t,
  at,
  from,
  to,
  c,
  k,
  count,
  reach,
}: {
  t: number;
  at: number;
  from: Pt;
  to: Pt | null;
  c: string;
  k: number;
  count: number;
  reach: number;
}) => {
  const life = 1.25;
  const every = 0.27;
  const far = reach || (to ? Math.hypot(to[0] - from[0], to[1] - from[1]) : 620 * k);
  const dir = to ? Math.atan2(to[1] - from[1], to[0] - from[0]) : 0;
  const open = to ? 0.62 : Math.PI;
  return (
    <>
      {Array.from({length: count}, (_, i) => {
        const u = prog(t, at + i * every, life);
        if (u <= 0 || u >= 1) return null;
        const r = 26 * k + far * easeOut(u) * 0.98;
        const a = Math.min(1, u * 7) * (1 - u) ** 1.15;
        const arc = to
          ? `M${from[0] + r * Math.cos(dir - open)} ${from[1] + r * Math.sin(dir - open)}A${r} ${r} 0 0 1 ${from[0] + r * Math.cos(dir + open)} ${from[1] + r * Math.sin(dir + open)}`
          : `M${from[0] - r} ${from[1]}a${r} ${r} 0 1 1 ${2 * r} 0a${r} ${r} 0 1 1 ${-2 * r} 0`;
        return (
          <g key={i} fill="none" stroke={c} strokeLinecap="round" opacity={a}>
            <path d={arc} strokeWidth={34 * k} opacity="0.1" />
            <path d={arc} strokeWidth={15 * k} opacity="0.26" />
            <path d={arc} strokeWidth={5 * k} />
          </g>
        );
      })}
      <Spark
        x={from[0]}
        y={from[1]}
        r={11 * k * (1 + 0.5 * bump((t - at) % every, 0, every))}
        c={c}
        a={t >= at && t < at + count * every + 0.4 ? 0.9 : 0}
      />
    </>
  );
};
const isTelugu = (text: string) => /[\u0c00-\u0c7f]/.test(text);
/** Width of a tag's words: Telugu ones by their own rules, in the face they are drawn in. */
const tagWidth = (text: string, size: number): number =>
  isTelugu(text)
    ? text.split(' ').reduce((n, x) => n + wordWidth(x, size), anekWidth(' ', size, 800) * (text.split(' ').length - 1))
    : anekWidth(text, size, 700);
/** The label of a tag. With Telugu words it is in the kit's Telugu face, its letters joined as they are written: no spacing, more height for the signs over and under them. */
const TagChip = ({text, color, tone, size}: {text: string; color: string; tone: ChipTone; size: number}) =>
  !isTelugu(text) ? (
    <DataChip text={text} tone={tone} size={size} mono={false} />
  ) : (
    <div
      style={{
        display: 'inline-block',
        padding: `${size * 0.22}px ${size * 0.6}px`,
        borderRadius: size * 1.2,
        background: 'rgba(14,21,34,.92)',
        border: `4px solid ${color}`,
        color: C.paper,
        fontFamily: BOTH,
        fontSize: size,
        fontWeight: 800,
        letterSpacing: 0,
        whiteSpace: 'pre',
        lineHeight: 1.5,
        boxShadow: `0 0 ${size * 0.7}px ${color}88, 0 10px 24px rgba(0,0,0,.35)`,
      }}
    >
      {text}
    </div>
  );
/** Where a tag's label stands: on the side the author names, else on another one, so that all of it is in the picture and off the caption and the face. */
type TagPlace = {d: number; s: Pt; by: Pt};
const tagPlace = (p: ShotProps, a: PlannedAct, at: Pt, k: number): TagPlace => {
  const lean = p.acts.list.filter((x) => x.act === 'lean' && x.at <= a.at + 0.3).pop();
  const cam = shotCam(
    p.cut + 1,
    {...p.shot, before: undefined, ...(lean ? {crop: lean.to as Crop} : {})},
    p.zone,
    p.cut,
    {parts: partsOf(p.shot, p.acts), sway: 0},
  );
  const size = Number(a.size ?? 56) * k;
  const [w, h] = [
    (tagWidth(String(a.text), size) + 1.24 * size + 8) * cam.s,
    ((isTelugu(String(a.text)) ? 1.94 : 1.74) * size + 8) * cam.s,
  ];
  const [x, y] = toFrame(cam, at);
  const low = p.shot.moment ? ABOVE[3] : CAPTION[1] - 8;
  const far = Number(a.far ?? 150) * k;
  const wish = String(a.side ?? 'up');
  const sides: Record<string, Pt> = {up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0]};
  const boxAt = (s: Pt, d: number): [number, number, number, number] => {
    const [cx, cy] = [x + s[0] * (d * cam.s + w / 2), y + s[1] * (d * cam.s + h / 2)];
    return [cx - w / 2, cy - h / 2, cx + w / 2, cy + h / 2];
  };
  const edge = (b: number[]) => (!WIDE && b[3]! > 950 && !p.shot.moment ? 940 : W - 30);
  const over = (b: number[]): Pt => [
    Math.max(0, 30 - b[0]!) - Math.max(0, b[2]! - edge(b)),
    Math.max(0, 70 - b[1]!) - Math.max(0, b[3]! - low),
  ];
  const tries = [wish, ...Object.keys(sides).filter((n) => n !== wish)].flatMap((n) =>
    [far, far * 0.55].map((d) => ({d, s: sides[n] ?? sides.up!})),
  );
  // a small push along the edge is better than another side
  const cost = (q: {d: number; s: Pt}) => {
    const [dx, dy] = over(boxAt(q.s, q.d));
    return q.s[0] === 0
      ? Math.abs(dy) * 10 + Math.max(0, Math.abs(dx) - w * 0.35) * 10
      : Math.abs(dx) * 10 + Math.max(0, Math.abs(dy) - h * 0.35) * 10;
  };
  const best = tries.reduce((m, q) => (cost(q) < cost(m) - 1 ? q : m));
  const [dx, dy] = over(boxAt(best.s, best.d));
  return {...best, by: [dx / cam.s + Number(a.dx ?? 0), dy / cam.s]};
};
const World = (given: ShotProps) => {
  const {t, shot, acts} = given;
  const plate = plateOf(shot.plate);
  // what has to stay readable in a picture that fills the whole screen is its heart (`core`), not all of it; null: nothing, the picture is the ground of a drawing
  const heart =
    shot.keep === undefined &&
    plate.core !== undefined &&
    !Object.keys(shot.screens).length &&
    typeof shot.crop === 'string' &&
    !acts.has('lean');
  const p = heart
    ? {...given, shot: {...shot, keep: (plate.core as [number, number, number, number] | null) ?? 'none'}}
    : given;
  const [w, h] = plate.size;
  const k = w / 1080;
  const life = lifeOf(plate);
  const quiet = shot.extra.still === true;
  const look = acts.list.filter((a) => a.act === 'spot' && t >= a.at).pop();
  const dial = life.second;
  const race = acts.get('race');
  // a watch: five ticks a second; "race" lets its hand run round
  const turn = (ts: number) => {
    const slow = 6 * (Math.floor(ts * 5) / 5);
    if (!race) return slow;
    const dur = race.until !== undefined ? race.until - race.at : 1.4;
    return slow + 360 * Number(race.turns ?? 1) * easeInOut(prog(ts, race.at, dur));
  };
  const ping = acts.list.filter((a) => a.act === 'ping' && t >= a.at).pop();
  return (
    <ScreenShot
      p={p}
      look={LAPTOP}
      dim={1 - Number(shot.extra.exposure ?? 1)}
      sway={1.3}
      spill={plate.fg ? '#C9D6FF' : undefined}
    >
      {(ts) => (
        <>
          <Alive t={ts} plate={plate} w={w} h={h} burst={acts.has('burst') ? acts.at('burst') : -1000} still={quiet} />
          {dial && (
            <>
              {plate.pieces.dial && <Cut plate={shot.plate} piece="dial" />}
              <div
                style={{
                  position: 'absolute',
                  left: dial[0] - 1.6,
                  top: dial[1] - dial[2],
                  width: 3.2,
                  height: dial[2] * 1.28,
                  transformOrigin: `1.6px ${dial[2]}px`,
                  transform: `rotate(${274 + turn(ts)}deg)`,
                  background: 'linear-gradient(180deg, #F2E9D8, #C9B48C 80%)',
                  borderRadius: 2,
                  boxShadow: '1px 2px 3px rgba(0,0,0,.55)',
                }}
              />
              <div
                style={{
                  position: 'absolute',
                  left: dial[0] - 6,
                  top: dial[1] - 6,
                  width: 12,
                  height: 12,
                  borderRadius: 6,
                  background: '#D9C9A6',
                }}
              />
            </>
          )}
          {ping && life.shine && (
            <>
              <Glow
                x={life.shine[0]}
                y={life.shine[1]}
                rx={life.shine[2] * 1.15}
                ry={life.shine[3] * 1.15}
                color="#DCE7FF"
                alpha={0.32 * prog(ts, ping.at, 0.08) - 0.14 * prog(ts, ping.at + 0.3, 0.6)}
              />
            </>
          )}
          {ping && spot(plate, 'phone') && (
            <Glow
              x={spot(plate, 'phone')![0]}
              y={spot(plate, 'phone')![1] - 34 * k}
              rx={95 * k}
              ry={70 * k}
              color="#DCE7FF"
              alpha={0.42 * prog(ts, ping.at, 0.06) - 0.2 * prog(ts, ping.at + 0.25, 0.5)}
            />
          )}
          <Dots w={w} h={h}>
            {acts.list.map((a, i) => {
              if (t < a.at - 0.01) return null;
              if (a.act === 'signal') {
                const from = spot(plate, a.from);
                if (!from) return null;
                return (
                  <Rings
                    key={i}
                    t={ts}
                    at={a.at}
                    from={from}
                    to={a.to === undefined ? null : spot(plate, a.to)}
                    c={color(a.color)}
                    k={k}
                    count={
                      a.until !== undefined ? Math.max(1, Math.round((a.until - a.at) / 0.27)) : Number(a.count ?? 5)
                    }
                    reach={Number(a.reach ?? 0)}
                  />
                );
              }
              if (a.act === 'stream') {
                const pts = path(plate, a.path);
                const end = a.until ?? Infinity;
                return (
                  pts && (
                    <Stream
                      key={i}
                      pts={pts}
                      t={ts - a.at}
                      c={color(a.color)}
                      n={Number(a.n ?? 14)}
                      speed={Number(a.speed ?? 0.9)}
                      r={7 * k}
                      back={a.back === true}
                      a={prog(ts, a.at, 0.2) * (1 - prog(ts, end, 0.25))}
                    />
                  )
                );
              }
              return null;
            })}
          </Dots>
          {look &&
            (() => {
              const at = spot(plate, look.spot);
              if (!at) return null;
              const r = Number(look.r ?? 260);
              const a =
                easeOut(prog(ts, look.at, 0.25)) * (1 - (look.until !== undefined ? prog(ts, look.until, 0.25) : 0));
              return (
                <div
                  style={{
                    position: 'absolute',
                    left: -w,
                    top: -h,
                    width: 3 * w,
                    height: 3 * h,
                    background: `radial-gradient(circle at ${at[0] + w}px ${at[1] + h}px, rgba(4,6,12,0) ${r * 0.72}px, rgba(4,6,12,.5) ${r * 1.15}px, rgba(4,6,12,.76) ${r * 2.2}px)`,
                    opacity: a,
                  }}
                />
              );
            })()}
          {acts.list.map((a, i) => {
            if (a.act === 'send' && t >= a.at) {
              const [from, to] = [spot(plate, a.from), spot(plate, a.to)];
              const pts = path(plate, a.path) ?? (from && to ? [from, to] : null);
              if (!pts) return null;
              const dur = a.until !== undefined ? a.until - a.at : 0.7;
              const u = prog(ts, a.at, dur);
              const fade = a.stay ? 1 : 1 - prog(ts, a.at + dur, 0.15);
              return (
                <Packet
                  key={i}
                  id={`pk${i}`}
                  path={a.back ? [...pts].reverse() : pts}
                  progress={easeInOut(u)}
                  arc={pts.length === 2 ? Number(a.arc ?? 120) * k : 0}
                  tone={chipTone(a.color)}
                  chip={a.chip === undefined ? undefined : String(a.chip)}
                  chipMono={a.mono !== false}
                  chipSize={Number(a.size ?? 46) * k}
                  chipAt={[0, -78 * k]}
                  scale={0.6 + 0.4 * Math.min(1, u * 6)}
                  opacity={clamp((ts - a.at) * 12) * fade}
                  width={w}
                  height={h}
                />
              );
            }
            if (a.act === 'tag' && t >= a.at) {
              const at = spot(plate, a.spot);
              if (!at) return null;
              const e = easeOut(prog(ts, a.at, 0.16));
              const gone = a.until !== undefined ? 1 - prog(ts, a.until, 0.12) : 1;
              const {
                d,
                s: [sx, sy],
                by,
              } = tagPlace(p, a, at, k);
              const c = color(a.color);
              return (
                <div key={i} style={{position: 'absolute', left: 0, top: 0, opacity: gone}}>
                  <Dots w={w} h={h}>
                    <line
                      x1={at[0]}
                      y1={at[1]}
                      x2={at[0] + (sx * d + (sy === 0 ? 0 : Number(a.dx ?? 0))) * e}
                      y2={at[1] + sy * d * e}
                      stroke={c}
                      strokeWidth={5 * k}
                      strokeLinecap="round"
                    />
                    <Spark x={at[0]} y={at[1]} r={12 * k * (1 + 0.6 * bump(ts, a.at, 0.3))} c={c} a={e} />
                  </Dots>
                  <div
                    data-tag={String(a.text)}
                    style={{
                      position: 'absolute',
                      left: at[0] + sx * d + by[0],
                      top: at[1] + sy * d + by[1],
                      transform: `translate(${sx === 0 ? '-50%' : sx < 0 ? '-100%' : '0'}, ${sy === 0 ? '-50%' : sy < 0 ? '-100%' : '0'}) scale(${lerp(0.7, 1, e)})`,
                      transformOrigin: `${sx === 0 ? 50 : sx < 0 ? 100 : 0}% ${sy === 0 ? 50 : sy < 0 ? 100 : 0}%`,
                      opacity: e,
                    }}
                  >
                    <TagChip text={String(a.text)} color={c} tone={chipTone(a.color)} size={Number(a.size ?? 56) * k} />
                  </div>
                </div>
              );
            }
            return null;
          })}
        </>
      )}
    </ScreenShot>
  );
};
const ACTS: Record<string, ActSpec> = {
  signal: {
    does: 'radio rings leave a place; with "to" only towards it; "until" they stop',
    sound: 'router_blips@-24',
    args: {
      'from!': 'a point by name (phone, antenna ...) or [x, y]',
      to: 'a point',
      color: 'cyan, violet, amber, green, red, white',
      count: 'how many rings (5)',
      reach: 'how far, photograph px',
    },
    frames: 20,
  },
  send: {
    does: 'a message flies from one place to another, or along a path; "until" it arrives (else 0.7 s)',
    sound: 'data_whirr@-20',
    args: {
      from: 'a point',
      to: 'a point',
      path: 'or a path of the photograph',
      chip: 'its words ("order 42?")',
      mono: 'false for a sentence',
      color: 'as signal',
      arc: 'how high it bows (120)',
      size: 'type size (46)',
      back: 'true: the other way',
      stay: 'true: it stays where it lands',
    },
    frames: 20,
  },
  stream: {
    does: 'many lights run along a path, until its end or "until"',
    sound: 'data_whirr@-22',
    args: {
      'path!': 'a path of the photograph by name, or points',
      color: 'as signal',
      n: 'how many (14)',
      speed: 'paths a second (0.9)',
      back: 'true: the other way',
    },
    frames: 20,
  },
  burst: {
    does: 'a pulse of light: the lights of the photograph fire in a wave (fiber tips, racks)',
    sound: 'data_whirr@-18',
    args: {},
    frames: 16,
  },
  ping: {
    does: 'the phone in the picture lights up, and the face over it',
    sound: 'message_ding@-20',
    args: {},
    frames: 12,
  },
  spot: {
    does: 'everything but one place falls into the dark (the stranger)',
    sound: 'low_hit@-20',
    args: {'spot!': 'a point', r: 'radius (260)'},
    frames: 10,
  },
  tag: {
    does: 'a lit label at a place: "MODEL", "200 km"',
    sound: 'tag_tick@-20',
    args: {
      'spot!': 'a point',
      'text!': 'one to three words',
      side: 'up, down, left, right; another one by itself when the label would leave the picture',
      color: 'as signal',
      far: 'px away (150)',
      dx: 'the label this many px to the right (minus: left), its line then slants',
      size: 'type size (56)',
    },
    frames: 8,
  },
  race: {
    does: 'the second hand of the watch runs round',
    sound: 'tick@-18',
    args: {turns: 'how often (1)'},
    frames: 20,
  },
};
export const world: ShotDef = {
  use: 'world',
  does: 'the world outside, alive: people with phones, cafe, bus stop, crowd, queue, watch, hourglass, cell towers, city, highway, fibers, data center halls and buildings',
  fields: {exposure: 'brightness of the picture, 1 = as it is', still: 'true: nothing twinkles or moves by itself'},
  acts: ACTS,
  crop: 'mid',
  check: (s, plate) =>
    s.acts.flatMap((a) => {
      const say = (arg: string, ok: unknown) =>
        ok
          ? []
          : [
              `"${a.act}": the photograph ${s.plate} has no ${arg} "${JSON.stringify(a[arg])}" (it has: ${Object.keys(plate.points).join(', ') || 'none'}; or give [x, y])`,
            ];
      if (a.act === 'signal')
        return [...say('from', spot(plate, a.from)), ...(a.to === undefined ? [] : say('to', spot(plate, a.to)))];
      if (a.act === 'send')
        return a.path !== undefined
          ? say('path', path(plate, a.path))
          : [...say('from', spot(plate, a.from)), ...say('to', spot(plate, a.to))];
      if (a.act === 'stream') return say('path', path(plate, a.path));
      if (a.act === 'spot' || a.act === 'tag') return say('spot', spot(plate, a.spot));
      if (a.act === 'ping')
        return say('phone', spot(plate, 'phone')).map(() => `"ping": no phone is known in the photograph ${s.plate}`);
      if (a.act === 'race') return lifeOf(plate).second ? [] : ['"race": only a photograph with a watch (wristwatch)'];
      return [];
    }),
  draw: (p) => <World {...p} />,
};
