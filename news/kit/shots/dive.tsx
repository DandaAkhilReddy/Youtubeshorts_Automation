/**
 * The camera leaves the room: into the glass of the laptop until the picture is light, out at the router, down its
 * cable (`desk`); along the cable into the black hole in the wall (`cable_out`). Two shots in a row, or either alone.
 */
import type {ShotDef, ShotProps} from '../core/types';
import {pointAlong} from '../ui/Travel';
import {easeInOut, lerp, prog, type Pt} from '../ui/time';
import {H, W} from '../core/zones';
import {look, type Cam} from '../video/camera';
import {Flash, Smear} from '../video/fx';
import {CableLight} from '../video/pieces';
import {Glow, LAPTOP} from '../video/Plate';
import {plateOf, pointsOf, quadOf} from '../video/plates';
import {TONES} from '../video/room';
import {camOf, ScreenShot} from '../video/ScreenShot';
import {midOf} from '../video/machines';

const F = 1 / 30;
const easeIn = (p: number) => p ** 2.4;
const Dive = (p: ShotProps) => {
  const {t, shot, acts, end, zone} = p;
  const glass = quadOf(shot.plate);
  const into = acts.at('into');
  const out = Math.min(acts.at('out'), end + 1);
  const cable = pointsOf<Pt[]>(shot.plate, 'routerCable') ?? [];
  const dots = pointsOf<Pt[]>(shot.plate, 'routerLedDots') ?? [];
  const router: Pt = dots.length
    ? [dots.reduce((s, d) => s + d[0], 0) / dots.length, dots.reduce((s, d) => s + d[1], 0) / dots.length]
    : [0, 0];
  const at: Pt = [W / 2, (zone[1] + zone[3]) / 2];
  const cam = (ts: number): Cam => {
    if (ts >= out) {
      const q = prog(ts, out, end - out);
      const run = pointAlong([router, ...cable], easeInOut(q) * 0.5);
      return look(ts, 14, shot.plate, lerp(1.7, 2.1, q), run, [W / 2, (H * 920) / 1920]);
    }
    const rest = camOf(p, Math.min(ts, into));
    if (ts < into) return rest;
    const q = prog(ts, into, Math.min(out, end) - into);
    const goal = midOf(glass);
    const s = rest.s * Math.exp(3.2 * easeIn(q));
    const from: Pt = [goal[0] * rest.s + rest.tx, goal[1] * rest.s + rest.ty];
    return look(ts, 13, shot.plate, s, goal, [lerp(from[0], at[0], easeInOut(q)), lerp(from[1], at[1], easeInOut(q))]);
  };
  const picture = (ts: number) => (
    <ScreenShot p={p} look={{...LAPTOP, bloomAlpha: 0.3 + 0.4 * prog(ts, into, 0.6)}} spill="#C9D6FF" cam={cam(ts)}>
      {() =>
        ts < out ? null : (
          <>
            {dots.map(([x, y], i) => (
              <Glow key={i} x={x} y={y} rx={24} color="#8FF3FF" alpha={ts >= out + i * 0.6 * F ? 1 : 0} />
            ))}
            <Glow x={router[0]} y={router[1]} rx={210} ry={120} color="#7FD8FF" alpha={0.6} />
            {cable.length > 1 && (
              <CableLight
                at={pointAlong([router, ...cable], prog(ts, out + 2 * F, end - out - F))}
                tone={TONES.cyan!}
                r={90}
              />
            )}
          </>
        )
      }
    </ScreenShot>
  );
  const fast = t > into + 4 * F;
  return (
    <>
      {fast ? (
        <Smear t={t} samples={8} shutter={0.8} soften={[2, 2]}>
          {(ts) => picture(t < out ? Math.min(ts, out - 1e-4) : Math.max(ts, out))}
        </Smear>
      ) : (
        picture(t)
      )}
      {/* the jump through the glass is made of its light */}
      <Flash
        alpha={t < out ? 0.8 * easeIn(prog(t, Math.min(out, end) - 5 * F, 5 * F)) : 0.8 * (1 - prog(t, out, 4 * F))}
        color="#EAF0FF"
      />
    </>
  );
};

const Hole = (p: ShotProps) => {
  const {t, shot, acts, end} = p;
  const run = pointsOf<Pt[]>(shot.plate, 'cable')!;
  const hole = pointsOf<Pt>(shot.plate, 'hole')!;
  const a = acts.get('into');
  const from = a?.at ?? 0;
  const to = a?.until ?? end;
  const half = run.slice(Math.floor(run.length / 2));
  const cam = (ts: number): Cam => {
    const q = prog(ts, from, to - from);
    const head = pointAlong(half, prog(ts, from, (to - from) * 0.55));
    const e = easeInOut(q);
    return look(
      ts,
      15,
      shot.plate,
      0.72 * Math.exp(2.25 * q ** 2),
      [lerp(head[0], hole[0], e), lerp(head[1], hole[1], e)],
      [W / 2, (H * 860) / 1920],
    );
  };
  const picture = (ts: number) => {
    const q = prog(ts, from - F, (to - from) * 0.6);
    return (
      <ScreenShot p={p} cam={cam(ts)}>
        {() => (
          <CableLight
            at={pointAlong(half, q)}
            tone={TONES[String(a?.color ?? 'cyan')] ?? String(a?.color)}
            r={110}
            alpha={1 - prog(q, 0.9, 0.1)}
          />
        )}
      </ScreenShot>
    );
  };
  return (
    <>
      <Smear t={t} samples={10} shutter={0.55} soften={[2, 2]}>
        {picture}
      </Smear>
    </>
  );
};

export const dive: ShotDef = {
  use: 'dive',
  does: 'the camera leaves the room. Photographs: desk (into the laptop\'s glass, out at the router, down its cable; needs a "screen"), cable_out (with the light into the hole in the wall). 16 to 40 frames each',
  fields: {},
  acts: {
    into: {
      does: 'the camera goes in: into the glass until "out", or into the hole until "until" (else the end of the shot)',
      sound: 'riser@-17 + whoosh@-19',
      args: {color: 'cable_out: colour of the light: cyan (usual), violet'},
      frames: 12,
    },
    out: {
      does: 'desk: it comes out at the router and follows a light down the cable',
      sound: 'glass_chime@-24 + data_whirr@-20',
      args: {},
      frames: 8,
    },
  },
  crop: 'wide',
  check: (s, plate) => [
    ...(plate.points.hole || plate.points.routerCable ? [] : [`"dive" is for the photographs desk and cable_out`]),
    ...(plate.points.routerCable && !s.screens.main ? ['the laptop needs a "screen"'] : []),
    ...(plate.points.routerCable && !s.acts.some((a) => a.act === 'into') ? ['needs the action "into"'] : []),
  ],
  draw: (p) => (plateOf(p.shot.plate).points.hole ? <Hole {...p} /> : <Dive {...p} />),
};
