/**
 * A light that comes from outside the picture (or along a cable of the photograph) and lands on a part of the screen, or
 * leaves it: what joins two shots. Any shot type: spread FLIGHT_ACTS into its `acts`, draw <Flights p={p} /> after its ScreenShot.
 */
import type {ActSpec, ShotProps} from '../core/types';
import {PAST} from '../core/acts';
import {H, W} from '../core/zones';
import {pointAlong, Packet, type ChipTone} from '../ui/Travel';
import {bump, easeOut, prog, type Pt} from '../ui/time';
import {toFrame} from './camera';
import {plateOf, screenPoint} from './plates';
import {camOf, partsOf} from './ScreenShot';
import {Over} from './Stage';

export const FLIGHT_ACTS: Record<string, ActSpec> = {
  arrive: {
    does: 'a light flies in and lands on the screen 8 frames later, or at "until"; give what it brings (dock, print, find) "after": 8',
    sound: 'data_whirr@-20',
    args: {
      part: 'the part of the screen it lands on (default: its middle)',
      from: 'left, right (usual), top, bottom',
      along: 'or a path of the photograph by name, such as "cable"',
      color: 'cyan, violet, amber, green, white',
      chip: 'a short text it carries',
    },
    frames: 14,
  },
  leave: {
    does: 'a light leaves the screen the same way, 10 frames or "until"',
    sound: 'data_whirr@-20',
    args: {
      part: 'the part it leaves from',
      to: 'left, right (usual), top, bottom',
      along: 'or a path of the photograph',
      color: 'as arrive',
      chip: 'a short text it carries',
    },
    frames: 12,
  },
};
const TONE_NAMES: Record<string, ChipTone> = {
  cyan: 'cyan',
  violet: 'violet',
  amber: 'amber',
  green: 'green',
  white: 'neutral',
};
const HEX: Record<ChipTone, string> = {
  cyan: '#7FE6F2',
  violet: '#B49CFF',
  amber: '#FFC56B',
  green: '#7FE8BE',
  neutral: '#F4F6FF',
};
/** A named path of a photograph; one of several with "cable.2". */
export const pathOf = (plate: string, name: string): Pt[] => {
  const points = plateOf(plate).points;
  const [key, sub] = name.split('.') as [string, string | undefined];
  const v = (points[key] ?? points[`${key}Path`]) as Pt[] | Record<string, Pt[]> | undefined;
  const p = Array.isArray(v) ? v : v?.[sub ?? Object.keys(v)[0]!];
  if (!Array.isArray(p))
    throw new Error(`photograph ${plate} has no path "${name}" (it has: ${Object.keys(points).join(', ') || 'none'})`);
  return p;
};
/** Seconds an arrival or a departure takes. */
export const flightTime = (a: {act: string; at: number; until?: number}) =>
  a.until !== undefined ? a.until - a.at : a.act === 'arrive' ? 8 / 30 : 10 / 30;

export const Flights = ({p, sway}: {p: ShotProps; sway?: number}) => {
  const {t, shot, acts} = p;
  const list = acts.list.filter(
    (a) => (a.act === 'arrive' || a.act === 'leave') && a.at > PAST && t >= a.at && t < a.at + flightTime(a) + 0.4,
  );
  if (!list.length) return null;
  const cam = camOf(p, t, {sway});
  const parts = partsOf(shot, acts);
  const screens = plateOf(shot.plate).screens;
  return (
    <Over>
      {list.map((a, i) => {
        const part = a.part ? parts[String(a.part)] : undefined;
        if (a.part && !part)
          throw new Error(
            `shot ${shot.id}: "${a.act}" to "${String(a.part)}", which is no part of the screen (there are: ${Object.keys(parts).join(', ')})`,
          );
        const id = part?.screen ?? String(a.on ?? Object.keys(screens)[0]);
        const [cw, ch] = screens[id]!.canvas;
        const goal = part
          ? screenPoint(shot.plate, cam, part.rect.x + part.rect.w / 2, part.rect.y + part.rect.h / 2, id)
          : screenPoint(shot.plate, cam, cw / 2, ch / 2, id);
        const side = String(a.from ?? a.to ?? 'right');
        const edge: Pt =
          side === 'left'
            ? [-80, goal[1] + 90]
            : side === 'top'
              ? [goal[0] + 120, -80]
              : side === 'bottom'
                ? [goal[0] - 60, H + 80]
                : [W + 80, goal[1] + 90];
        const cable = a.along ? pathOf(shot.plate, String(a.along)).map((q) => toFrame(cam, q)) : null;
        // a cable is traced from outside to the machine; the screen is one hop away
        const inward = cable ? [...cable, goal] : [edge, goal];
        const path = a.act === 'arrive' ? inward : [...inward].reverse();
        const dur = flightTime(a);
        const q = prog(t, a.at, dur);
        const tone = TONE_NAMES[String(a.color ?? 'cyan')] ?? 'cyan';
        const land = a.act === 'arrive' ? bump(t, a.at + dur - 1 / 30, 0.36) : bump(t, a.at - 1 / 30, 0.3);
        const [hx, hy] = goal;
        return (
          <div key={i}>
            {q < 1 && (
              <Packet
                width={W}
                height={H}
                id={`fly${i}`}
                path={path}
                progress={a.act === 'arrive' ? easeOut(q) : q * q}
                arc={cable ? 0 : 60}
                tone={tone}
                scale={1.8}
                chip={a.chip ? String(a.chip) : undefined}
                chipAt={[pointAlong(path, q)[0] > W - 380 ? -170 : 0, -100]}
                chipSize={27}
              />
            )}
            {land > 0 && (
              <div
                style={{
                  position: 'absolute',
                  left: hx - 340,
                  top: hy - 200,
                  width: 680,
                  height: 400,
                  background: `radial-gradient(ellipse at 50% 50%, ${HEX[tone]} 0%, transparent 68%)`,
                  opacity: 0.6 * land,
                  mixBlendMode: 'screen',
                }}
              />
            )}
          </div>
        );
      })}
    </Over>
  );
};
