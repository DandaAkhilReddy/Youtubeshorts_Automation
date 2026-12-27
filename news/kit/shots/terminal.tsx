/** A server's monitor in its closet with the boxes under it: they work when a line comes, wake one by one, go down in red; a light runs over the floor to the database cage. */
import {useMemo} from 'react';
import {PAST} from '../core/acts';
import {CAPTION, CAPTION_PRESENTER, W} from '../core/zones';
import type {ShotDef, ShotProps} from '../core/types';
import {Leds, pointAlong} from '../ui/Travel';
import {bump, clamp, easeOut, hash, lerp, prog, type Pt} from '../ui/time';
import {C} from '../ui/tokens';
import {FLIGHT_ACTS, Flights, flightTime, pathOf} from '../video/Flight';
import {F} from '../video/machines';
import {CableLight} from '../video/pieces';
import {Glow, TERMINAL} from '../video/Plate';
import {paperOf, pointsOf, quadOf, sizeOf} from '../video/plates';
import {toFrame} from '../video/camera';
import {shotCam} from '../video/framing';
import {partsOf, ScreenShot} from '../video/ScreenShot';

/** Where each box is: its lights, its middle, the cable that ends in it. */
type Box = {xs: number[]; y0: number; y1: number; x0: number; x1: number};
const boxesOf = (plate: string): Box[] => {
  const x = pointsOf<number[]>(plate, 'ledX');
  const y = pointsOf<Record<string, number[]>>(plate, 'ledY');
  if (x && y) return Object.values(y).map((v) => ({xs: x, y0: v[0]!, y1: v[v.length - 1]!, x0: 300, x1: 1580}));
  const l = pointsOf<Pt[]>(plate, 'blueLeds') ?? [];
  if (!l.length) return [];
  const xs = [...new Set(l.map((q) => q[0]))];
  return [
    {
      xs,
      y0: Math.min(...l.map((q) => q[1])),
      y1: Math.max(...l.map((q) => q[1])),
      x0: Math.min(...xs) - 180,
      x1: Math.max(...xs) + 120,
    },
  ];
};

const Terminal = (p: ShotProps) => {
  const {shot, acts, t, zone} = p;
  const [w, h] = sizeOf(shot.plate);
  const boxes = useMemo(() => boxesOf(shot.plate), [shot.plate]);
  const three = boxes.length > 1;
  const leds = useMemo(
    () => (three ? [] : (pointsOf<Pt[]>(shot.plate, 'blueLeds') ?? []).map(([x, y]) => ({x, y, color: '#59B8FF'}))),
    [shot.plate, three],
  );
  // the box works a moment after every line that comes, and after a light has come in
  const busy =
    acts.list.some(
      (a) => (a.act === 'print' || a.act === 'light' || a.act === 'share') && t >= a.at && t < a.at + 0.5,
    ) || acts.list.some((a) => a.act === 'arrive' && t >= a.at + flightTime(a) && t < a.at + flightTime(a) + 0.5);
  const mine = (n: number, act: string) =>
    acts.list.filter((a) => a.act === act && (a.box === undefined || Number(a.box) === n + 1));
  const reach = acts.get('reach');
  const amber = pointsOf<Pt[]>(shot.plate, 'amber');
  // a printed name half under the caption or the channel's name is noise: such a label is left out here
  const free = useMemo(() => {
    if (acts.has('lean')) return shot.print;
    const cam = shotCam(0, {...shot, before: undefined}, zone, -1, {parts: partsOf(shot, acts), sway: 0});
    return Object.fromEntries(
      Object.entries(shot.print).filter(([name]) => {
        const q = paperOf(shot.plate, name).map((v) => toFrame(cam, v));
        const [x0, x1, y1] = [
          Math.min(...q.map((v) => v[0])),
          Math.max(...q.map((v) => v[0])),
          Math.max(...q.map((v) => v[1])),
        ];
        return x0 > 4 && x1 < W - 4 && y1 < (shot.moment ? CAPTION_PRESENTER : CAPTION)[1] + 12;
      }),
    );
  }, [shot, acts, zone]);
  const labels = {...p, shot: {...shot, labels: Object.keys(shot.print), print: free}};
  const red = acts.list
    .filter((a) => a.act === 'down')
    .some((a) => t >= a.at && !acts.list.some((b) => b.act === 'boot' && b.at > a.at && t >= b.at));
  // what lands on the screen washes the rack under it: a line, a light that comes in, an answer
  const landed = acts.list.reduce((v, a) => {
    if (a.at <= PAST || !['print', 'arrive', 'find', 'share', 'pass'].includes(a.act)) return v;
    const at = a.act === 'arrive' ? a.at + flightTime(a) : a.at;
    return Math.max(v, prog(t, at - F, 0.1) * (1 - 0.72 * easeOut(prog(t, at + 0.45, 0.8))));
  }, 0);
  const wash = red ? 0 : landed;
  const glass = quadOf(shot.plate);
  const gw = glass[2][0] - glass[3][0];
  return (
    <>
      <ScreenShot
        p={labels}
        look={{...TERMINAL, bloom: red ? '#FF6B73' : wash > 0.3 ? '#3FD0E0' : '#7FC4E8', bloomAlpha: 0.4 + 0.25 * wash}}
        spill={red ? '#FF6B73' : wash > 0.3 ? '#3FD0E0' : '#7FC4E8'}
        spillAlpha={0.14 + 0.26 * wash}
      >
        {(ts) => (
          <>
            {wash > 0 && (
              <Glow
                x={(glass[2][0] + glass[3][0]) / 2}
                y={(glass[2][1] + glass[3][1]) / 2 + (three ? 0.2 : 0.33) * gw}
                rx={0.67 * gw}
                ry={0.14 * gw}
                color="#3FD0E0"
                alpha={0.5 * wash}
              />
            )}
            {boxes.map((b, i) => {
              // on or off: the last `boot` or `down` before now; a box with a `boot` still to come is dark
              const [boots, downs, wakes] = [mine(i, 'boot'), mine(i, 'down'), mine(i, 'wave')];
              const last = [...boots, ...downs].filter((a) => ts >= a.at).sort((a, c) => c.at - a.at)[0];
              const on = last ? (last.act === 'boot' ? prog(ts, last.at, 0.2) : 0) : boots.length ? 0 : 1;
              const dead = last?.act === 'down' ? prog(ts, last.at, 0.06) : 0;
              const wave = [...boots, ...wakes].reduce(
                (v, a) => (ts >= a.at && ts < a.at + 0.5 ? prog(ts, a.at, 0.36) : v),
                0,
              );
              // after the wave the lamps stay bright for 13 frames, then calm down
              const flare = [...boots, ...wakes].reduce(
                (v, a) => (a.at > PAST && ts >= a.at ? Math.max(v, 1 - prog(ts, a.at + 0.7, 0.3)) : v),
                0,
              );
              const passed = (x: number, a = [...boots, ...wakes].filter((q) => ts >= q.at).pop()) =>
                a ? clamp((lerp(b.x0 - 150, b.x1 + 150, prog(ts, a.at, 0.27)) - x) / 120) : 0;
              const mid = (b.y0 + b.y1) / 2;
              const k = w / 1920;
              return (
                <div key={i}>
                  {/* the photograph has every light on: a box that is off gets its lights covered */}
                  {(three || on < 1) &&
                    on < 1 &&
                    b.xs.map((x) => (
                      <div
                        key={x}
                        style={{
                          position: 'absolute',
                          left: x - 34 * k,
                          top: b.y0 - 34 * k,
                          width: 68 * k,
                          height: b.y1 - b.y0 + 68 * k,
                          background: 'radial-gradient(ellipse at 50% 50%, rgba(9,12,17,1) 45%, rgba(9,12,17,0) 72%)',
                          opacity: 1 - on,
                        }}
                      />
                    ))}
                  {three &&
                    on > 0 &&
                    b.xs.map((x, j) => (
                      <Glow
                        key={x}
                        x={x}
                        y={mid}
                        rx={60}
                        ry={70}
                        color="#69B9FF"
                        alpha={
                          on *
                          ((0.12 + 0.4 * hash(i * 5 + j, 3)) *
                            (hash(i * 5 + j, 17 + Math.floor(ts * (3 + 2 * i))) > 0.35 ? 1 : 0.3) +
                            (busy ? 0.3 : 0) +
                            0.6 * bump(wave * 5, j + 0.2, 1.6))
                        }
                      />
                    ))}
                  {flare > 0 &&
                    !dead &&
                    (three
                      ? b.xs.map((x) => (
                          <Glow
                            key={`f${x}`}
                            x={x}
                            y={mid}
                            rx={74 * k}
                            ry={84 * k}
                            color="#7FD8FF"
                            alpha={0.85 * flare * passed(x)}
                          />
                        ))
                      : leds.map(({x, y}, j) => (
                          <Glow key={`f${j}`} x={x} y={y} rx={46} ry={26} color="#7FD8FF" alpha={flare * passed(x)} />
                        )))}
                  {flare > 0 && !dead && (
                    <Glow
                      x={(b.x0 + b.x1) / 2}
                      y={mid}
                      rx={(b.x1 - b.x0) * 0.66}
                      ry={(three ? 90 : 190) * (three ? k : 1)}
                      color="#7FD8FF"
                      alpha={0.33 * flare * passed((b.x0 + b.x1) / 2)}
                    />
                  )}
                  {wave > 0 && wave < 1 && (
                    <Glow
                      x={lerp(b.x0, b.x1, wave)}
                      y={mid}
                      rx={260 * k * 1.1}
                      ry={90 * k}
                      color="#9FE4FF"
                      alpha={0.75 * Math.sin(Math.PI * clamp(wave * 1.05))}
                    />
                  )}
                  {dead > 0 &&
                    b.xs.map((x) => (
                      <Glow
                        key={x}
                        x={x}
                        y={mid}
                        rx={56 * k * 1.2}
                        ry={70 * k}
                        color="#FF4A55"
                        alpha={dead * (0.45 + 0.4 * Math.abs(Math.sin((ts - last!.at) * 7)))}
                      />
                    ))}
                </div>
              );
            })}
            {leds.length > 0 && !red && <Leds t={ts} points={leds} duty={busy ? 0.8 : 0.25} width={w} height={h} />}
            {reach &&
              amber &&
              (() => {
                const dur = reach.until !== undefined ? reach.until - reach.at : 0.6;
                const run = prog(ts, reach.at, dur);
                const lit = prog(ts, reach.at + dur, 5 * F);
                const path = pathOf(shot.plate, 'path');
                return (
                  <>
                    <div
                      style={{
                        position: 'absolute',
                        left: 1130,
                        top: 60,
                        width: 720,
                        height: 1350,
                        background: 'radial-gradient(ellipse at 55% 50%, #06080C 0%, #06080C 40%, transparent 70%)',
                        opacity: 0.55 * (1 - lit),
                      }}
                    />
                    {run > 0 && run < 1 && <CableLight at={pointAlong(path, run)} tone="#7FD8FF" r={80} />}
                    <Leds
                      t={ts}
                      points={amber.map(([x, y]) => ({x, y, color: C.database}))}
                      duty={lit > 0 ? 0.8 : 0}
                      width={w}
                      height={h}
                    />
                    <Glow
                      x={1560}
                      y={760}
                      rx={360}
                      ry={560}
                      color="#FFA63A"
                      alpha={0.22 * lit + 0.4 * bump(ts, reach.at + dur, 0.35)}
                    />
                  </>
                );
              })()}
            {acts.list.map((a, i) => {
              // a light that comes along a cable wakes the box it goes into
              if (a.act !== 'arrive' || !a.along) return null;
              const end = pathOf(shot.plate, String(a.along)).slice(-1)[0]!;
              return (
                <Glow
                  key={i}
                  x={end[0]}
                  y={end[1]}
                  rx={170}
                  color="#8FF3FF"
                  alpha={0.8 * bump(ts, a.at + flightTime(a) * 0.7, 0.4) * easeOut(1)}
                />
              );
            })}
          </>
        )}
      </ScreenShot>
      <Flights p={p} />
    </>
  );
};
export const terminal: ShotDef = {
  use: 'terminal',
  does: 'a server\'s monitor. Photographs: server (one box, close; crop "box" and print "tape" for its name), servers3 (three boxes, print "1" "2" "3"), server_cage (box and database cage, print "cage"). Screens: terminal, traffic, cipher, certificate',
  fields: {},
  acts: {
    ...FLIGHT_ACTS,
    wave: {
      does: 'the lights of a box wake in a wave',
      sound: 'server_thunk@-20',
      args: {box: 'its number from the top, 1 to 3; all without it'},
      frames: 11,
    },
    boot: {
      does: 'a box that was dark until now comes on',
      sound: 'power_on@-16',
      args: {box: 'its number; all without it'},
      frames: 11,
    },
    down: {
      does: 'a box goes down: its lights turn red',
      sound: 'power_down@-16',
      args: {box: 'its number; all without it'},
      frames: 12,
    },
    reach: {
      does: 'server_cage: a light runs over the floor into the cage, which wakes',
      sound: 'data_whirr@-20',
      args: {},
      frames: 26,
    },
  },
  check: (s, plate) => [
    ...(s.screens.main ? [] : ['a terminal needs a "screen"']),
    ...(s.acts.some((a) => a.act === 'reach') && !plate.points.path
      ? ['"reach" needs the photograph server_cage']
      : []),
  ],
  draw: (p) => <Terminal {...p} />,
};
