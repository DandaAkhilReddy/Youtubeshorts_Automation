/**
 * What can happen in every shot, whatever its type: the camera leans or shakes, a lamp comes on, a light runs, a
 * photographed piece moves, a word is printed on paper. `Room` draws the ones that lie on the photograph (plate px).
 */
import {PAST} from '../core/acts';
import type {Acts, ActSpec, Crop, PlannedShot} from '../core/types';
import {Tape} from '../ui/Labels';
import {pointAlong} from '../ui/Travel';
import {bump, clamp, easeInOut, lerp, prog, type Pt} from '../ui/time';
import {shake, type Jolt} from './camera';
import {CableLight, Cut, Lamp} from './pieces';
import {bounds, paperOf, plateOf, pointsOf} from './plates';
import {Line, Paper} from './Paper';
import {Folded, Worn} from './worn';

export const ROOM_ACTS: Record<string, ActSpec> = {
  lean: {
    does: 'the camera leans to another framing in 8 frames, or "until" a cue',
    args: {'to!': 'a crop, as in "crop"'},
    frames: 12,
  },
  shake: {does: 'a short shake of the camera', args: {}},
  flash: {does: 'a wash of light over everything', args: {color: 'a colour'}},
  lamp: {does: 'the room is dark until now; its light flickers on', sound: 'relay_tick@-20', args: {}, frames: 8},
  glow: {
    does: 'a light at a place of the photograph; a list of points lights up in a wave',
    args: {
      'spot!': 'a point of the photograph by name, or [x, y] in its px',
      color: 'cyan, violet, amber, green, red, white',
      r: 'radius in plate px (default 14; 9 in a list)',
      blink: 'true: only a blink',
    },
    frames: 8,
  },
  run: {
    does: 'a light runs along a path of the photograph',
    sound: 'data_whirr@-20',
    args: {
      'path!': 'a path of the photograph by name, or [[x, y], ...]',
      color: 'as glow',
      back: 'true: the other way',
      stay: 'true: it stays at the end and trembles until "dark"',
    },
    frames: 12,
  },
  only: {
    does: 'one part of the screen stays in the light, everything else goes dark',
    args: {'part!': 'a part of the screen'},
    frames: 8,
  },
  dark: {does: 'the lights lit so far go out', sound: 'thud@-12.5', args: {}, frames: 9},
  piece: {
    does: 'a cut-out piece of the photograph moves',
    sound: 'cable_rustle@-26',
    args: {'piece!': 'its name', 'by!': '[dx, dy] from where the photograph has it', rot: 'degrees'},
    frames: 14,
  },
  sound: {
    does: 'only heard: a sound of its own',
    args: {
      'name!':
        '"thud@-14", several with " + "; kit.mjs sounds lists the names. A travelling one (riser, drone, data_whirr) runs to "until", else to the next sound',
    },
    frames: 0,
  },
  hush: {
    does: 'only heard: the room goes nearly quiet until a cue, else to the end of the shot',
    args: {db: 'how far down (-16); null: whole silence'},
    frames: 0,
  },
  stop: {does: 'only heard: everything stops, for 11 frames or until a cue', args: {}, frames: 0},
  swap: {does: 'the photograph changes to its second state (a lock opens, a plug is in)', args: {'piece!': 'its name'}},
};
export const TONES: Record<string, string> = {
  cyan: '#7FD8FF',
  violet: '#A585FF',
  amber: '#FFB547',
  green: '#4BE08F',
  red: '#FF5A66',
  white: '#F4F6FF',
};
const tone = (v: unknown, or = 'cyan') => TONES[String(v ?? or)] ?? String(v);

export const leanOf = (t: number, acts: Acts): {at: number; to: Crop; dur: number} | undefined => {
  const a = acts.list.filter((x) => x.act === 'lean' && t >= x.at).pop();
  return a && {at: a.at, to: a.to as Crop, dur: a.until !== undefined ? a.until - a.at : 0.27};
};
export const joltOf = (t: number, acts: Acts): Jolt =>
  acts.list
    .filter((a) => a.act === 'shake')
    .reduce((j, a) => {
      const s = shake(t, a.at, 0.3, 9);
      return {x: (j.x ?? 0) + s.x, y: (j.y ?? 0) + s.y};
    }, {} as Jolt);
export const flashOf = (t: number, acts: Acts): {alpha: number; color: string} => {
  const a = acts.list.filter((x) => x.act === 'flash' && t >= x.at).pop();
  return {alpha: a ? 0.8 * (1 - prog(t, a.at, 0.2)) : 0, color: tone(a?.color, 'white')};
};
/** 0..1: how much of the room's light is on. */
export const lampOf = (t: number, acts: Acts): number => {
  if (!acts.has('lamp')) return 1;
  const f = Math.round((t - acts.at('lamp')) * 30);
  return f < 0 ? 0 : f >= 7 ? 1 : [0.75, 0.2, 0.9, 0.45, 0.8, 0.95, 1][f]!;
};

const isPt = (v: unknown): v is Pt => Array.isArray(v) && typeof v[0] === 'number';
const points = (plate: string, v: unknown): Pt[] => {
  const p = typeof v === 'string' ? pointsOf<unknown>(plate, v) : v;
  if (isPt(p)) return [p];
  if (Array.isArray(p)) return p as Pt[];
  if (p && typeof p === 'object') return Object.values(p) as Pt[];
  throw new Error(
    `photograph ${plate} has no point "${String(v)}" (it has: ${Object.keys(plateOf(plate).points).join(', ') || 'none'})`,
  );
};

type PaperLook = Record<
  string,
  {
    kind?: 'worn' | 'folded' | 'tape';
    tone?: string;
    screws?: number;
    /** The piece it lies on: it moves with it. */ on?: string;
    /** That piece is in the photograph as it was taken. */ shown?: boolean;
    /** Drawn even without words. */ blank?: boolean;
  }
>;
/** Words on one blank paper of the photograph, never wider than it, in the light of its room. */
export const Print = ({plate, paper, lines}: {plate: string; paper: string; lines: string[]}) => {
  const quad = paperOf(plate, paper);
  const l = ((plateOf(plate).paperLook ?? {}) as PaperLook)[paper] ?? {};
  const w = 800;
  const h = Math.round(
    (w *
      (Math.hypot(quad[0][0] - quad[3][0], quad[0][1] - quad[3][1]) +
        Math.hypot(quad[1][0] - quad[2][0], quad[1][1] - quad[2][1]))) /
      (Math.hypot(quad[0][0] - quad[1][0], quad[0][1] - quad[1][1]) +
        Math.hypot(quad[3][0] - quad[2][0], quad[3][1] - quad[2][1])),
  );
  const size = Math.min((h * 0.82) / Math.max(1, lines.length), 330);
  const step = Math.min(size * 1.12, h / (lines.length + 0.25));
  if (l.kind === 'tape') {
    const [x, y, tw, th] = bounds(quad);
    return <Tape x={x} y={y} w={tw} h={th} text={lines.join(' ')} light={l.tone ?? '#8391A3'} rotate={0.2} />;
  }
  return (
    <>
      {l.kind === 'folded' ? (
        <Folded quad={quad} />
      ) : l.kind === 'worn' ? (
        <Worn quad={quad} tone={l.tone ?? '#ADA18E'} w={w} h={h} screws={l.screws} />
      ) : null}
      <Paper quad={quad} w={w} h={h}>
        {lines.map((text, i) => (
          <Line
            key={i}
            x={w / 2}
            y={h / 2 + (i - (lines.length - 1) / 2) * step}
            size={size}
            max={w * 0.9}
            text={text}
          />
        ))}
      </Paper>
    </>
  );
};

/** Everything of the common actions that lies on the photograph. */
export const Room = ({t, shot, acts, dim = 0}: {t: number; shot: PlannedShot; acts: Acts; dim?: number}) => {
  const plate = plateOf(shot.plate);
  const looks = (plate.paperLook ?? {}) as PaperLook;
  const swapped = acts.list.filter((a) => a.act === 'swap' && t >= a.at).pop()?.piece as string | undefined;
  const moves = acts.list.filter((a) => a.act === 'piece');
  const moved = [...new Set(moves.map((a) => a.piece as string))];
  // `loose` in the photograph's entry: what else hangs there and is missing from its bare picture
  const names = moved.length ? [...new Set([...((plate.loose ?? []) as string[]), ...moved])] : [];
  const print = (on: string | undefined) =>
    [...new Set([...Object.keys(shot.print), ...Object.keys(looks).filter((k) => looks[k]!.blank)])]
      .filter((k) => looks[k]?.on === on)
      .map((k) => <Print key={k} plate={shot.plate} paper={k} lines={shot.print[k] ?? []} />);
  return (
    <>
      {swapped ? (
        <Cut plate={shot.plate} piece={swapped} dim={dim}>
          {print(swapped)}
        </Cut>
      ) : (
        <>
          {names.length > 0 && plate.pieces.bare && <Cut plate={shot.plate} piece="bare" dim={dim} />}
          {names.map((name) => {
            let [dx, dy, rot] = [0, 0, 0];
            for (const a of moves.filter((m) => m.piece === name)) {
              const p = easeInOut(prog(t, a.at, a.until !== undefined ? a.until - a.at : 0.47));
              const by = a.by as Pt;
              [dx, dy, rot] = [lerp(dx, by[0], p), lerp(dy, by[1], p), lerp(rot, Number(a.rot ?? 0), p)];
            }
            return (
              <Cut
                key={name}
                plate={shot.plate}
                piece={name}
                dx={dx}
                dy={dy}
                rot={rot}
                origin={(plate.pivot as Record<string, Pt> | undefined)?.[name]}
                dim={dim}
              >
                {print(name)}
              </Cut>
            );
          })}
          {Object.keys(looks)
            .filter((k) => looks[k]!.on && looks[k]!.shown && !names.includes(looks[k]!.on!) && shot.print[k])
            .map((k) => (
              <Print key={k} plate={shot.plate} paper={k} lines={shot.print[k]!} />
            ))}
        </>
      )}
      {print(undefined)}
      {acts.list.map((a, i) => {
        const dying = 1 - prog(t, acts.list.find((x) => x.act === 'dark' && x.at > a.at)?.at ?? Infinity, 0.3);
        if (a.act === 'glow' && t >= a.at) {
          const list = points(shot.plate, a.spot);
          const r = Number(a.r ?? (list.length > 1 ? 9 : 14));
          return list.map(([x, y], j) => {
            const at = a.at + (list.length > 1 ? (j / list.length) * 0.3 : 0);
            const alpha =
              a.at <= PAST
                ? 1
                : a.blink
                  ? bump(t, at, 0.2) + bump(t, at + 0.27, 0.2)
                  : t < at
                    ? 0
                    : clamp(0.6 + 0.4 * prog(t, at, 0.1));
            return (
              <Lamp
                key={`${i}-${j}`}
                x={x}
                y={y}
                r={r * (1 + 0.6 * bump(t, at, 0.3))}
                color={tone(a.color)}
                alpha={alpha * dying}
              />
            );
          });
        }
        if (a.act === 'run' && a.path !== undefined) {
          // a screen's own "run" (a stopwatch) has no path
          const dur = a.until !== undefined ? a.until - a.at : 0.4;
          const p = prog(t, a.at, dur);
          const path = points(shot.plate, a.path);
          if (t < a.at || (p >= 1 && !a.stay) || dying <= 0) return null;
          const still = p >= 1 && a.at > PAST ? 0.012 * Math.sin(t * 46) : 0; // it trembles where the cable ends
          return (
            <CableLight
              key={i}
              at={pointAlong(a.back ? [...path].reverse() : path, Math.min(1, p) - Math.abs(still))}
              tone={tone(a.color)}
              r={((a.stay ? 130 : 80) * plate.size[0]) / 1440}
              alpha={dying}
            />
          );
        }
        return null;
      })}
    </>
  );
};
