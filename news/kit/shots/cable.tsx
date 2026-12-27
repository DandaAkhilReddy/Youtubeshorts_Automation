/** Cables: ports and plugs, one torn out, six in a tangle, one that leaves the house, glass fiber, the back of a switch. Lights run in them. */
import type {ShotDef, ShotProps} from '../core/types';
import {pointAlong} from '../ui/Travel';
import {bump, clamp, easeInOut, hash, lerp, prog, type Pt} from '../ui/time';
import {TONES} from '../video/room';
import {F, midOf, paperNames, Tag, without} from '../video/machines';
import {CableLight, Cut, Dull, Lamp} from '../video/pieces';
import {Glow, Warp} from '../video/Plate';
import {Line} from '../video/Paper';
import {bounds, paperOf, plateOf, pointsOf} from '../video/plates';
import {shake} from '../video/camera';
import {Smear} from '../video/fx';
import {Print} from '../video/room';
import {FULL} from '../video/Stage';
import {ScreenShot} from '../video/ScreenShot';
import {Worn} from '../video/worn';

const color = (v: unknown, or = 'cyan') => TONES[String(v ?? or)] ?? String(v);
/** Every traced cable of the photograph, by name. */
const cablesOf = (plate: string): Record<string, Pt[]> => {
  const c =
    pointsOf<Record<string, Pt[]> | Pt[]>(plate, 'cables') ??
    pointsOf<Record<string, Pt[]> | Pt[]>(plate, 'cable') ??
    pointsOf<Pt[]>(plate, 'cablePath');
  return !c ? {} : Array.isArray(c) ? {cable: c} : c;
};
/** Light in the cables: `pulse` once along one or all, `stream` one after another until the shot ends or "until". */
const Lights = ({t, p}: {t: number; p: ShotProps}) => {
  const {shot, acts} = p;
  const cables = cablesOf(shot.plate);
  const names = Object.keys(cables);
  const k = plateOf(shot.plate).size[0] / 1440;
  return (
    <>
      {acts.list
        .filter((a) => (a.act === 'pulse' || a.act === 'stream') && t >= a.at)
        .map((a, i) => {
          const list = a.cable === undefined ? names : [String(a.cable)];
          const stream = a.act === 'stream';
          const dur = !stream && a.until !== undefined ? a.until - a.at : 0.5;
          const over = stream && a.until !== undefined ? 1 - prog(t, a.until, 0.15) : 1;
          return list.map((name, j) => {
            const path = cables[name];
            if (!path) throw new Error(`photograph ${shot.plate} has no cable "${name}" (it has: ${names.join(', ')})`);
            const way = a.back ? [...path].reverse() : path;
            const heads = stream
              ? [0, 1, 2]
                  .map((n) => (t - a.at) / 0.9 - n / 3 - j * 0.13)
                  .filter((q) => q > 0)
                  .map((q) => q % 1)
              : [prog(t, a.at + (a.cable === undefined ? 0 : 0), dur)];
            return heads.map((q, n) =>
              q > 0 && q < 1 ? (
                <CableLight
                  key={`${i}-${j}-${n}`}
                  at={pointAlong(way, q)}
                  tone={color(a.color)}
                  r={(stream ? 60 : 80) * k * Number(plateOf(shot.plate).cableWidth ?? 1)}
                  alpha={over * Math.min(1, 6 * q, 6 * (1 - q) + 0.25)}
                />
              ) : null,
            );
          });
        })}
    </>
  );
};

// ---------------------------------------------------------------- two ports, two plugs

/** The plate over the ports in the light: the name is bright, a gleam runs over it once. */
const Lit = ({plate, lines, t}: {plate: string; lines: string[]; t: number}) => {
  const quad = paperOf(plate, 'label');
  const [x, y, w, h] = bounds(quad);
  const on = prog(t, 0, 0.12);
  const go = prog(t, 0.04, 0.45);
  return (
    <>
      <Glow
        x={x + w / 2}
        y={y + h / 2}
        rx={w * 0.95}
        ry={h * 1.7}
        color="#DDEBFF"
        alpha={0.3 * on + 0.35 * bump(t, 0, 0.5)}
      />
      <Warp quad={quad} w={800} h={Math.round((800 * h) / w)} style={{borderRadius: 26}}>
        <div
          style={{
            position: 'absolute',
            left: 0,
            top: 0,
            width: '100%',
            height: '100%',
            opacity: on,
            background: 'linear-gradient(180deg, #F7FAFF 0%, #DCE6F5 55%, #BFCCE0 100%)',
          }}
        />
        <div
          style={{
            position: 'absolute',
            left: 0,
            top: 0,
            width: '100%',
            height: '100%',
            opacity: on,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            color: '#141A24',
          }}
        >
          <Line
            x={400}
            y={(400 * h) / w}
            size={Math.min(330, (656 * h) / w)}
            max={720}
            text={lines.join(' ')}
            mark={false}
          />
        </div>
        <div
          style={{
            position: 'absolute',
            left: -260 + 1060 * go,
            top: '-20%',
            width: 170,
            height: '140%',
            transform: 'skewX(-18deg)',
            background: 'linear-gradient(90deg, rgba(255,255,255,0), rgba(255,255,255,.95), rgba(255,255,255,0))',
            opacity: go < 1 ? 1 : 0,
          }}
        />
      </Warp>
    </>
  );
};
const [SHORT_OF, HOME] = [-112, -269];
const below = (y: number): Pt[] => [
  [0, y],
  [2000, y],
  [2000, 2800],
  [0, 2800],
];
const above = (y: number): Pt[] => [
  [0, 0],
  [2000, 0],
  [2000, y],
  [0, y],
];
const Ports = (p: ShotProps) => {
  const {t, shot, acts} = p;
  const plate = plateOf(shot.plate);
  const dim = 1 - Number(plate.exposure ?? 1);
  const isIn = shot.plate === 'port_in';
  const click = isIn ? -1000 : acts.at('plug');
  const near = acts.get('near');
  const [left, right] = [
    pointsOf<Record<string, Pt>>(shot.plate, 'lights')!.left!,
    pointsOf<Record<string, Pt>>(shot.plate, 'lights')!.right!,
  ];
  const lampColor = color(acts.get('link')?.color ?? shot.extra.lamp, 'green');
  const shine = acts.get('light');
  const link = acts.has('link') ? bump(t, acts.at('link'), 0.45) : 0;
  const upAt = (ts: number) =>
    lerp(
      near ? lerp(0, SHORT_OF, easeInOut(prog(ts, near.at, (near.until ?? near.at + 0.6) - near.at))) : 0,
      HOME,
      easeInOut(prog(ts, click - 3 * F, 3 * F)),
    );
  const print = (paper: string) => (
    <Print plate="port_out" paper={paper} lines={shot.print[paper === 'flagRightIn' ? 'flagRight' : paper] ?? []} />
  );
  const names = ['label', 'flagLeft', 'flagRight', 'flagRightIn'];
  // with both plugs in, the right flag hangs elsewhere: the author names it "flagRight" all the same
  const {flagRight, ...others} = shot.print;
  const inside: ShotProps = {...p, shot: {...shot, print: {...others, ...(flagRight ? {flagRightIn: flagRight} : {})}}};
  // the photographs' own marks are drawn here, on the plug where it is
  const picture = (ts: number) => {
    const home = ts >= click;
    const up = upAt(ts);
    return (
      <ScreenShot p={isIn ? inside : without(p, names)} sway={1.4} jolt={{...shake(ts, click, 0.27, 8)}}>
        {() => (
          <>
            {!isIn &&
              (home ? (
                <Cut plate={shot.plate} piece="in" dim={dim}>
                  {print('flagRightIn')}
                </Cut>
              ) : (
                <>
                  <Cut plate={shot.plate} piece="bare" dim={dim} />
                  {/* on the click only the plug's head goes on up; the cable and its flag stay, the slack was in the hand */}
                  <Cut
                    plate={shot.plate}
                    piece="plug"
                    dy={Math.max(up, SHORT_OF)}
                    dim={dim}
                    outline={up < SHORT_OF ? below(1150) : undefined}
                  >
                    {print('flagRight')}
                  </Cut>
                  {up < SHORT_OF && (
                    <Cut plate={shot.plate} piece="plug" dy={up} dim={dim} outline={above(1470 + up)} />
                  )}
                </>
              ))}
            {!isIn && print('label')}
            {!isIn && print('flagLeft')}
            {shine && shot.print.label && ts >= shine.at && (
              <Lit plate={shot.plate} lines={shot.print.label} t={ts - shine.at} />
            )}
            <Lights t={ts} p={p} />
            <Lamp x={left[0]} y={left[1]} r={7 + 7 * link} color={lampColor} alpha={0.9} />
            {home && <Lamp x={right[0]} y={right[1]} r={7 + 6 * bump(ts, click, 0.3) + 7 * link} color={lampColor} />}
            <Glow x={1130} y={900} rx={420} color="#B9FFD9" alpha={0.55 * bump(ts, click - F, 0.28)} />
            {shine &&
              [left, right].map(([x, y], i) => (
                <Glow
                  key={`s${i}`}
                  x={x}
                  y={y}
                  rx={34 + 90 * bump(ts, shine.at, 0.5)}
                  color={lampColor}
                  alpha={0.75 * prog(ts, shine.at, 0.12)}
                />
              ))}
            {link > 0 &&
              [828, 1170].map((x) => (
                <Glow key={x} x={x} y={890} rx={150} ry={120} color="#8FF3FF" alpha={0.55 * link} />
              ))}
          </>
        )}
      </ScreenShot>
    );
  };
  const moving =
    !isIn && ((near && t > near.at && t < (near.until ?? near.at + 0.6)) || (t > click - 3 * F && t < click));
  return moving ? (
    <Smear t={t} samples={5} shutter={0.7}>
      {(ts) => picture(t < click ? Math.min(ts, click - 0.001) : ts)}
    </Smear>
  ) : (
    picture(t)
  );
};

// ---------------------------------------------------------------- two plugs torn out of a panel

const TAG_TONE = '#C9C2B4';
const Floor = () => (
  <div style={{...FULL, background: 'linear-gradient(180deg, rgba(5,6,9,0) 64%, rgba(5,6,9,.62) 92%)'}} />
); // drawn, never kept: the stage has two sizes
const Snap = (p: ShotProps) => {
  const {t, shot, acts, cut} = p;
  const snap = acts.at('snap');
  const pull = snap - 2 * F;
  const out = t >= pull;
  const q = without(p, ['left', 'right']);
  const tags = (state: '' | 'Out', key: 'left' | 'right') =>
    shot.print[key] && (
      <>
        <Worn quad={paperOf(shot.plate, key + state)} tone={TAG_TONE} w={155} h={310} shadow={0} scuffs={2} />
        <Tag quad={paperOf(shot.plate, key + state)} lines={shot.print[key]!} />
      </>
    );
  const lamps = (ts: number, which: string) =>
    pointsOf<Pt[]>(shot.plate, which)!.map(([x, y], i) => (
      <Lamp
        key={i}
        x={x}
        y={y}
        r={11}
        color={
          ts < pull + i * F ? (snap < Infinity && Math.sin(ts * 90 + i) < -0.3 ? '#FFB547' : '#4BE08F') : '#FF3B48'
        }
      />
    ));
  if (!out) {
    const k = snap < Infinity ? prog(t, cut, Math.max(0.1, pull - cut)) : 0;
    return (
      <>
        <ScreenShot p={q} dim={-0.65} jolt={{x: 6 * k * Math.sin(t * 170), y: 4 * k * Math.sin(t * 143)}}>
          {(ts) => (
            <>
              {tags('', 'left')}
              {tags('', 'right')}
              {lamps(ts, 'lights')}
              <Lights t={ts} p={p} />
            </>
          )}
        </ScreenShot>
        <Floor />
      </>
    );
  }
  const picture = (ts: number) => {
    const fall = prog(ts, pull, 5 * F);
    const d = Math.max(0, ts - pull - 5 * F);
    const swing = (amp: number, hz: number) => amp * Math.exp(-4.5 * d) * Math.sin(2 * Math.PI * hz * d);
    const up = -500 * (1 - fall * fall);
    return (
      <ScreenShot p={{...q, t: ts, shot: {...q.shot}}} dim={-0.65} jolt={shake(ts, snap, 0.3, 14)}>
        {() => (
          <>
            <Cut plate="snap_in" piece="gone" dim={-0.65} />
            {(['left', 'right'] as const).map((key, i) => {
              const rot = (i ? 5 : -6) * (1 - fall) + swing(i ? -3.4 : 4, i ? 2.7 : 2.3);
              const [c, n, sx] = [Math.cos((rot * Math.PI) / 180), Math.sin((rot * Math.PI) / 180), i ? 91 : -88];
              const place = {
                dx: (i ? -34 : 40) * (1 - fall),
                dy: up + 26 * Math.exp(-7 * d) * Math.sin(20 * d),
                rot,
                origin: (i ? [1400, 2080] : [700, 2080]) as Pt,
                dim: -0.65,
              };
              return (
                <div key={key}>
                  <Cut plate="snap_in" piece={key} {...place}>
                    {tags('Out', key)}
                  </Cut>
                  {/* the cable runs on below while it is still up */}
                  {fall < 1 && (
                    <Cut
                      plate="snap_in"
                      piece={key}
                      {...place}
                      dx={place.dx + sx * c - 338 * n}
                      dy={place.dy + sx * n + 338 * c}
                      outline={[
                        [0, 2345 + up],
                        [1920, 2345 + up],
                        [1920, 2900],
                        [0, 2900],
                      ]}
                    />
                  )}
                </div>
              );
            })}
            {lamps(ts, 'outLights')}
            {pointsOf<Pt[]>(shot.plate, 'outSockets')!.map(([x, y], i) => (
              <Glow key={i} x={x} y={y} rx={150} color="#FFE9C8" alpha={0.6 * bump(ts, pull + F, 0.1)} />
            ))}
            <Glow x={990} y={420} rx={420} color="#FF3B48" alpha={0.08 + 0.16 * bump(ts, snap, 0.4)} />
          </>
        )}
      </ScreenShot>
    );
  };
  return (
    <>
      {t < pull + 6 * F ? (
        <Smear t={t} samples={7} shutter={0.75} soften={[0, 2]}>
          {picture}
        </Smear>
      ) : (
        picture(t)
      )}
      <Floor />
    </>
  );
};

// ---------------------------------------------------------------- tags in a tangle, counted

const Tangle = (p: ShotProps) => {
  const {shot, acts} = p;
  const order = Object.keys(shot.print);
  const at = pointsOf<Record<string, Pt>>(shot.plate, 'connectors') ?? {};
  const all = acts.list.filter((a) => a.act === 'tag');
  // tag n is in the dark until it is counted; the ones nobody counts are lit
  const when = (i: number) => {
    const a = all.find((x, k) =>
      x.to === undefined ? Number(x.n ?? k + 1) === i + 1 : i + 1 >= Number(x.n ?? 1) && i + 1 <= Number(x.to),
    );
    if (!a) return -1000;
    if (a.to === undefined) return a.at;
    const [first, last] = [Number(a.n ?? 1), Number(a.to)];
    return a.at + ((i + 1 - first) / Math.max(1, last - first)) * ((a.until ?? a.at + (last - first) * 5 * F) - a.at);
  };
  return (
    <ScreenShot p={without(p, paperNames(plateOf(shot.plate)))} dim={0.1}>
      {(ts) => (
        <>
          {order.map((key, i) => {
            const quad = paperOf(shot.plate, key);
            const [x, y] = midOf(quad);
            const on = prog(ts, when(i) - F, 2 * F);
            const [cx, cy] = at[key] ?? [x, y];
            const out = acts.list.find((a) => a.act === 'unplug' && ts >= a.at);
            return (
              <div key={key}>
                <Tag quad={quad} lines={shot.print[key]!} />
                <Dull quad={quad} alpha={0.72 * (1 - on)} />
                <Glow x={x} y={y} rx={260} color="#FFE9C4" alpha={0.6 * bump(ts, when(i) - F, 0.24)} />
                {on > 0 && at[key] && (
                  <Lamp
                    x={cx}
                    y={Math.max(cy, 60)}
                    r={9}
                    color={out ? '#FF3B48' : cx > 900 ? '#B9A6FF' : '#6BE3D0'}
                    alpha={on}
                  />
                )}
              </div>
            );
          })}
          <Lights t={ts} p={p} />
        </>
      )}
    </ScreenShot>
  );
};

// ---------------------------------------------------------------- fiber, a switch, any traced cable

const Fibers = ({t, p}: {t: number; p: ShotProps}) => {
  const {shot, acts} = p;
  const tips = pointsOf<Pt[]>(shot.plate, 'tips');
  const root = pointsOf<Pt>(shot.plate, 'root');
  const a = acts.get('flash');
  const s = acts.get('fibers');
  if (!tips || !root) return null;
  return (
    <>
      {s &&
        t >= s.at &&
        tips.map((tip, i) => {
          // every glass fiber carries its own flashes, from the bundle out to its end
          const q = ((t - s.at) / 0.42 - hash(i, 3)) / 1.3;
          if (q < 0 || (s.until !== undefined && t > s.until)) return null;
          const u = (q % 1) * 1.3;
          const k = 0.45 + 0.55 * clamp(u);
          const [x, y] = [lerp(root[0], tip[0], k), lerp(root[1], tip[1], k)];
          const end = u >= 1 ? 1 - (u - 1) / 0.3 : 0;
          return u < 1 ? (
            <g key={i}>
              <Glow x={x} y={y} rx={36} color={color(s.color, '#9FD4FF')} alpha={0.9} />
              <Glow
                x={lerp(root[0], tip[0], k - 0.02)}
                y={lerp(root[1], tip[1], k - 0.02)}
                rx={26}
                color="#5FA8FF"
                alpha={0.6}
              />
            </g>
          ) : (
            <Glow key={i} x={tip[0]} y={tip[1]} rx={46} color="#E6F4FF" alpha={end} />
          );
        })}
      {a &&
        tips.map((tip, i) => (
          <Glow
            key={`f${i}`}
            x={tip[0]}
            y={tip[1]}
            rx={60}
            color="#CDE8FF"
            alpha={bump(t, a.at + 0.006 * i * (60 / tips.length), 0.25)}
          />
        ))}
    </>
  );
};
const Plain = (p: ShotProps) => {
  const {shot, acts} = p;
  const leds = pointsOf<Pt[]>(shot.plate, 'leds') ?? [];
  const busy = acts.has('stream') || acts.has('fibers') ? 1 : 0;
  return (
    <ScreenShot p={p} sway={1.3}>
      {(ts) => (
        <>
          {leds.map(([x, y], i) =>
            hash(i, Math.floor(ts * 10)) < 0.15 + 0.4 * busy ? (
              <Glow
                key={i}
                x={x}
                y={y}
                rx={20 + 12 * hash(i, 3)}
                color={hash(i, 4) > 0.85 ? '#FFC566' : '#9BFF7A'}
                alpha={0.9}
              />
            ) : null,
          )}
          <Fibers t={ts} p={p} />
          <Lights t={ts} p={p} />
        </>
      )}
    </ScreenShot>
  );
};

export const cable: ShotDef = {
  use: 'cable',
  does: 'cables and plugs. Photographs: port_out (one plug in, one hanging), port_in (both in), snap_in (two plugs that can be torn out), tangle6 (six cables with tags), plug, cable_out (leaves the house), fiber_tips, switch_cables',
  fields: {lamp: 'colour of the port lamps, default green; amber before anything works'},
  acts: {
    pulse: {
      does: 'a light runs once along a cable, or all of them',
      sound: 'data_whirr@-21',
      args: {
        cable: 'its name; all without it',
        color: 'cyan, violet, amber, green, red, white',
        back: 'true: the other way',
      },
      frames: 15,
    },
    stream: {
      does: 'light after light, to the end or "until"',
      sound: 'data_whirr@-21',
      args: {cable: 'its name', color: 'as pulse', back: 'true: the other way'},
      frames: 20,
    },
    fibers: {
      does: 'fiber_tips: every glass fiber carries flashes to its end',
      sound: 'data_whirr@-20',
      args: {color: 'as pulse'},
      frames: 20,
    },
    near: {
      does: 'port_out: the loose plug rises and stops just under the port',
      sound: 'cable_rustle@-24',
      args: {},
      frames: 18,
    },
    plug: {does: 'port_out: it goes in at the cue, its lamp comes on', sound: 'plug_click@-13', args: {}, frames: 10},
    light: {
      does: 'port_out, port_in: the plate with the name lights up, a gleam runs over it, the lamps glow',
      sound: 'glint@-18',
      args: {},
      frames: 14,
    },
    link: {does: 'the port lamps flare once', sound: 'router_blips@-22', args: {color: 'their colour from now on'}},
    snap: {
      does: 'snap_in: both plugs are torn out and swing, the lamps go red',
      sound: 'cable_snap@-13',
      args: {},
      frames: 16,
    },
    tag: {
      does: 'tangle6: the next tag is counted: dark until then',
      sound: 'count_tick@-19',
      args: {n: 'its number, in the order of "print"', to: 'count from n (1) to this one, evenly, the last at "until"'},
    },
    unplug: {does: "tangle6: the connectors' lamps go red", sound: 'plug_out@-18', args: {}},
  },
  crop: 'screen',
  check: (s, plate) => {
    const has = (a: string) => s.acts.some((x) => x.act === a);
    return [
      ...((has('plug') || has('near')) && s.plate !== 'port_out'
        ? ['"plug" and "near" are for the photograph port_out']
        : []),
      ...(has('light') && !(s.print.label && plate.paper.label)
        ? ['"light" needs the print "label" on port_out or port_in']
        : []),
      ...(has('snap') && s.plate !== 'snap_in' ? ['"snap" is for the photograph snap_in'] : []),
      ...(has('fibers') && !plate.points.tips ? ['"fibers" is for the photographs fiber_tips and fiber_tips_2'] : []),
      ...((has('pulse') || has('stream')) && !plate.points.cables && !plate.points.cable && !plate.points.cablePath
        ? [`no cable is traced on the photograph ${s.plate}; use "run" with your own points`]
        : []),
    ];
  },
  draw: (p) =>
    p.shot.plate === 'port_out' || p.shot.plate === 'port_in' ? (
      <Ports {...p} />
    ) : p.shot.plate === 'snap_in' ? (
      <Snap {...p} />
    ) : plateOf(p.shot.plate).points.connectors ? (
      <Tangle {...p} />
    ) : (
      <Plain {...p} />
    ),
};
