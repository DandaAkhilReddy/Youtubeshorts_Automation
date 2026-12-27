/** The database behind its mesh: the cage open with a table on its monitor, the cage locked with a sign and something inside, or three cages side by side (database, files, code). */
import {useMemo} from 'react';
import {Img, staticFile} from 'remotion';
import type {ShotDef, ShotProps} from '../core/types';
import {splitGold} from '../core/look';
import {GoldValue, Leds, pointAlong} from '../ui/Travel';
import {bump, clamp, easeInOut, easeOut, hash, prog, type Pt} from '../ui/time';
import {C} from '../ui/tokens';
import {SignPlate} from '../ui/Labels';
import {FLIGHT_ACTS, Flights} from '../video/Flight';
import {F, without} from '../video/machines';
import {CableLight, Cut, Lamp, Shade} from '../video/pieces';
import {Glow, MONITOR} from '../video/Plate';
import {plateOf, pointsOf, sizeOf} from '../video/plates';
import {Print} from '../video/room';
import {ScreenShot} from '../video/ScreenShot';
import {SANS} from '../ui/fonts';

const Drives = ({t, plate, duty}: {t: number; plate: string; duty: number}) => {
  const [w, h] = sizeOf(plate);
  const leds = useMemo(
    () => (pointsOf<Pt[]>(plate, 'amberLeds') ?? []).map(([x, y]) => ({x, y, color: C.database})),
    [plate],
  );
  return <Leds t={t} points={leds} duty={duty} width={w} height={h} />;
};
const Open = (p: ShotProps) => {
  const {t, acts} = p;
  const known = prog(t, acts.when('known'), 0.12) * (acts.has('find') || acts.has('known') ? 1 : 0);
  const bad = prog(t, acts.at('refuse') + 0.33, 0.1);
  const color = bad > 0.5 ? '#FF6B73' : known > 0.5 && acts.has('known') ? '#3CC495' : '#FFB547';
  const busy = acts.list.some(
    (a) => ['find', 'known', 'add', 'refuse', 'work'].includes(a.act) && t >= a.at && t < a.at + 0.6,
  );
  return (
    <>
      <ScreenShot p={p} look={{...MONITOR, bloom: color, bloomAlpha: 0.4}} spill={color}>
        {(ts) => <Drives t={ts} plate={p.shot.plate} duty={busy ? 0.95 : 0.5} />}
      </ScreenShot>
      <Flights p={p} />
    </>
  );
};

/** Something behind the mesh: the value they are looking for, or a word. */
const INSIDE = {x: 740, y: 1880};
const MESH_MASK = `radial-gradient(ellipse 260px 160px at ${INSIDE.x - 500}px ${INSIDE.y - 1450}px, #000 80%, transparent 100%)`;
const Locked = (p: ShotProps) => {
  const {t, shot, acts} = p;
  const plate = plateOf(shot.plate);
  const hit = acts.at('rattle');
  const found = easeOut(prog(t, acts.when('show'), 0.16));
  const inside = shot.extra.inside === undefined ? null : String(shot.extra.inside);
  const mesh = plate.pieces.mesh;
  const d = t - hit;
  const jolt =
    d >= 0 && d < 0.4
      ? {x: 7 * Math.exp(-7 * d) * Math.sin(d * 82), y: 4 * Math.exp(-7 * d) * Math.sin(d * 120 + 1)}
      : {};
  return (
    <ScreenShot p={without(p, ['sign'])} dim={-0.12} jolt={jolt}>
      {(ts) => (
        <>
          <Drives t={ts} plate={shot.plate} duty={d > 0 && d < 0.4 ? 0.95 : 0.25} />
          {inside !== null && found > 0 && (
            <>
              <Glow x={INSIDE.x} y={INSIDE.y} rx={420} ry={260} color="#FFB547" alpha={0.18 + 0.3 * found} />
              {splitGold(inside).length > 1 ? (
                <GoldValue
                  text={inside}
                  x={INSIDE.x}
                  y={INSIDE.y}
                  size={190}
                  rot={-3}
                  glow={0.12}
                  opacity={0.35 + 0.6 * found}
                />
              ) : (
                <div
                  style={{
                    position: 'absolute',
                    left: INSIDE.x,
                    top: INSIDE.y,
                    transform: 'translate(-50%, -50%) rotate(-2deg)',
                    fontFamily: SANS,
                    fontSize: Math.min(150, 470 / (0.58 * inside.length)),
                    fontWeight: 800,
                    color: '#FFE3B0',
                    whiteSpace: 'pre',
                    opacity: 0.3 + 0.6 * found,
                  }}
                >
                  {inside}
                </div>
              )}
              {mesh && (
                <Img
                  src={staticFile(mesh.file)}
                  style={{
                    position: 'absolute',
                    left: mesh.box[0],
                    top: mesh.box[1],
                    width: mesh.box[2],
                    height: mesh.box[3],
                    filter: 'brightness(.8)',
                    WebkitMaskImage: MESH_MASK,
                    maskImage: MESH_MASK,
                  }}
                />
              )}
            </>
          )}
          {shot.print.sign && (
            <SignPlate x={330} y={1490} w={480} h={104} text={shot.print.sign.join(' ')} light="#8F8A7C" />
          )}
          <Glow x={245} y={1815} rx={200} color="#FFCE7A" alpha={0.6 * bump(ts, hit, 0.5)} />
        </>
      )}
    </ScreenShot>
  );
};

// ---------------------------------------------------------------- three cages

type Cage = 'near' | 'middle' | 'far';
const CAGES: Cage[] = ['near', 'middle', 'far'];
const LAMP: Record<Cage, Pt> = {near: [555, 1424], middle: [1124, 1344], far: [1534, 1310]};
const LIGHT: Record<Cage, string> = {near: '#FFFFFF', middle: '#FFC08A', far: '#A9D2FF'};
const DARK: Record<Cage, [number, number, number, number, number]> = {
  near: [590, 880, 420, 820, 0.45],
  middle: [1140, 900, 330, 760, 0.86],
  far: [1580, 870, 270, 700, 0.8],
};
const flick = (t: number, at: number): number =>
  t < at ? 0 : t < at + 0.07 ? 0.7 : t < at + 0.1 ? 0.25 : clamp(0.6 + 0.4 * prog(t, at + 0.1, 0.1));
const Drive = ({x, y, i, t}: {x: number; y: number; i: number; t: number}) => {
  const works = hash(i, 5) > 0.55;
  const a = (0.35 + 0.6 * hash(i, 3)) * (works ? (hash(i, Math.floor(t * 9 + i)) > 0.4 ? 1 : 0.35) : 1);
  return (
    <Glow
      x={x}
      y={y}
      rx={12 + 14 * hash(i, 9)}
      ry={10 + 10 * hash(i, 11)}
      color={hash(i, 13) > 0.75 ? '#FFD793' : C.database}
      alpha={a}
    />
  );
};
const Three = (p: ShotProps) => {
  const {t, shot, acts} = p;
  const move = acts.get('move');
  const drives = pointsOf<Pt[]>(shot.plate, 'nearLeds') ?? [];
  const cables = pointsOf<Record<Cage, Pt[]>>(shot.plate, 'cable')!;
  const last = (c: Cage, names: string[]) =>
    acts.list.filter((a) => names.includes(a.act) && a.cage === c && t >= a.at).pop();
  // dark until its light comes, if an action brings one
  const lit = (c: Cage) => {
    const a = acts.list.find((x) => x.act === 'lit' && x.cage === c);
    return a ? flick(t, a.at) : 1;
  };
  const moved = move ? prog(t, move.at, 13 * F) : 0;
  const moving = move && t >= move.at && moved < 1;
  const grind = moving ? {x: 1.6 * Math.sin(t * 131), y: 1.2 * Math.sin(t * 173)} : {};
  const lamp = (c: Cage) => {
    const a = last(c, ['connect', 'fail']);
    const on = lit(c);
    if (a?.act === 'fail')
      return (
        <Lamp
          x={LAMP[c][0]}
          y={LAMP[c][1]}
          r={10}
          color="#FF3B48"
          alpha={0.6 + 0.4 * Math.abs(Math.sin((t - a.at) * 9))}
        />
      );
    if (acts.list.some((x) => x.act === 'connect' && x.cage === c) && !(a && t >= a.at + 0.4)) return null;
    return <Lamp x={LAMP[c][0]} y={LAMP[c][1]} color="#4BE08F" alpha={on} />;
  };
  const nearParts = (
    <>
      {shot.print.near && (
        <Print
          plate={shot.plate}
          paper="near"
          lines={move && t >= move.at + 13 * F && move.to ? [shot.print.near[0]!, String(move.to)] : shot.print.near}
        />
      )}
      {drives.map(([x, y], i) => (
        <Drive key={i} x={x} y={y} i={i} t={t} />
      ))}
      <Glow x={600} y={1080} rx={330} ry={260} color="#FFA63A" alpha={0.16 * lit('near')} />
      {lamp('near')}
    </>
  );
  return (
    <ScreenShot p={without(p, ['near'])} dim={-0.22} jolt={grind}>
      {() => (
        <>
          {moved > 0 ? (
            <>
              <Cut plate={shot.plate} piece="behind_near" dim={-0.22} />
              <Cut
                plate={shot.plate}
                piece="near"
                dx={-42 * easeInOut(moved)}
                dy={moved > 0.93 ? 0.6 * Math.sin(t * 62) : 0}
                dim={-0.22}
              >
                {nearParts}
              </Cut>
            </>
          ) : (
            nearParts
          )}
          {shot.print.middle && moved > 0 && <Print plate={shot.plate} paper="middle" lines={shot.print.middle} />}
          {shot.print.far && moved > 0 && <Print plate={shot.plate} paper="far" lines={shot.print.far} />}
          {CAGES.map((c) => (
            <Shade
              key={c}
              x={DARK[c][0]}
              y={DARK[c][1]}
              rx={DARK[c][2]}
              ry={DARK[c][3]}
              alpha={DARK[c][4] * (1 - lit(c))}
            />
          ))}
          <Glow x={1150} y={700} rx={300} ry={460} color="#FFB56A" alpha={0.12 * lit('middle')} />
          <Glow x={1590} y={820} rx={230} ry={460} color="#86B8FF" alpha={0.2 * lit('far')} />
          {CAGES.map((c) => {
            const a = acts.list.filter((x) => x.act === 'connect' && x.cage === c).pop();
            const run = a ? prog(t, a.at, 0.4) : 0;
            return (
              <div key={c}>
                {run > 0 && run < 1 && (
                  <CableLight at={pointAlong(cables[c], run)} tone={LIGHT[c]} r={c === 'near' ? 135 : 95} />
                )}
                {c !== 'near' && lamp(c)}
                {a && (
                  <Glow
                    x={LAMP[c][0]}
                    y={LAMP[c][1]}
                    rx={170}
                    color="#B9FFD9"
                    alpha={0.6 * bump(t, a.at + 0.38, 0.3)}
                  />
                )}
              </div>
            );
          })}
        </>
      )}
    </ScreenShot>
  );
};

export const cage: ShotDef = {
  use: 'cage',
  does: 'databases behind mesh. Photographs: cage_open (its monitor shows a table, or any screen), cage_locked (shut; print "sign", field "inside"), sources3 (three cages; print "near" "middle" "far")',
  fields: {inside: 'cage_locked: the gold value or up to 4 letters lying behind the mesh ("42")'},
  acts: {
    ...FLIGHT_ACTS,
    work: {does: 'cage_open: the drives work', sound: 'server_thunk@-22', args: {}},
    show: {does: 'cage_locked: what is inside comes out of the dark', sound: 'glint@-24', args: {}},
    rattle: {
      does: 'cage_locked: somebody pulls at the door',
      sound: 'lock_rattle@-17 + mesh_clank@-20',
      args: {},
      frames: 12,
    },
    lit: {
      does: "sources3: a cage's light comes on, dark until then",
      sound: 'relay_tick@-20',
      args: {'cage!': 'near, middle or far'},
    },
    connect: {
      does: "sources3: a light runs up the cage's cable, its lamp turns green",
      sound: 'data_whirr@-21',
      args: {'cage!': 'near, middle or far'},
      frames: 16,
    },
    fail: {
      does: "sources3: the cage's lamp turns red",
      sound: 'wrong_buzz@-20',
      args: {'cage!': 'near, middle or far'},
    },
    move: {
      does: "sources3: the near cage is dragged a hand's width aside, its cable goes tight",
      sound: 'slide_scrape@-15',
      args: {to: 'the second line of its plate after that, such as a new address'},
      frames: 18,
    },
  },
  check: (s, plate) => [
    ...(String(s.extra.inside ?? '').length > 4
      ? [`"inside": "${String(s.extra.inside)}" cannot be read through the mesh; 4 letters or digits at most`]
      : []),
    ...(plate.screens.main && !s.screens.main ? [`the photograph ${s.plate} has a monitor: it needs a "screen"`] : []),
    ...(s.acts.some((a) => ['lit', 'connect', 'fail', 'move'].includes(a.act)) && !plate.pieces.near
      ? ['lit, connect, fail and move are for the photograph sources3']
      : []),
  ],
  draw: (p) =>
    plateOf(p.shot.plate).pieces.behind_near ? (
      <Three {...p} />
    ) : plateOf(p.shot.plate).screens.main ? (
      <Open {...p} />
    ) : (
      <Locked {...p} />
    ),
};
