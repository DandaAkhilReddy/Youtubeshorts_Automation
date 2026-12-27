/**
 * The body of every shot type: the photograph under its camera, the software on its screens, the common actions. A
 * shot type gives it a look and what it adds: `over` (hands, on the photo and under the screen's light) and `children`.
 */
import type {ReactNode} from 'react';
import {actsOf} from '../core/acts';
import type {Acts, PlannedShot, ShotProps} from '../core/types';
import {SCREENS} from '../screens';
import {bump, prog, type Rect} from '../ui/time';
import {type Cam, type Jolt} from './camera';
import {FULL, Stage} from './Stage';
import {partBox, shotCam, subjectOf, type Parts} from './framing';
import {Flash, Smear} from './fx';
import {Plate, type ScreenLook} from './Plate';
import {boxQuad, plateOf, screenPoint} from './plates';
import {flashOf, joltOf, lampOf, leanOf, Room} from './room';

const forScreen = (acts: Acts, id: string): Acts => actsOf(acts.list.filter((a) => a.on === undefined || a.on === id));
/** Apps laid out for a laptop: on a phone their type has to be twice as large. */
const WINDOWS = ['chat', 'list', 'cards', 'editor', 'form'];
const size = (shot: PlannedShot, id: string) => {
  const p = plateOf(shot.plate);
  const [w, h] = p.screens[id]!.canvas;
  return {
    w,
    h,
    big: Number(shot.extra.big ?? p.big ?? (h > 1.2 * w && WINDOWS.includes(shot.screens[id]!.app) ? 2 : 1)),
    cut: ((p.cut ?? 0) * w) / 1200,
  };
};
/** The software of one screen, drawn. */
export const software = (shot: PlannedShot, acts: Acts, t: number, id = 'main'): ReactNode => {
  const data = shot.screens[id];
  if (!data) return null;
  return SCREENS[data.app]!.draw({t, data, acts: forScreen(acts, id), ...size(shot, id)});
};
export const partsOf = (shot: PlannedShot, acts: Acts): Parts => {
  const out: Parts = {};
  const ids = Object.keys(shot.screens).filter((id) => plateOf(shot.plate).screens[id]);
  for (const id of ids) {
    const data = shot.screens[id]!;
    const own: Record<string, Rect> =
      SCREENS[data.app]!.parts?.({data, acts: forScreen(acts, id), ...size(shot, id)}) ?? {};
    for (const [k, rect] of Object.entries(own)) out[ids.length > 1 ? `${id}.${k}` : k] = {rect, screen: id};
  }
  return out;
};
/** What has happened by the end of this very shot: its closer shots' later actions do not choose its framing. */
const untilCut = (shot: PlannedShot, acts: Acts): Acts => actsOf(acts.list.filter((a) => a.frame < shot.to));
export const lineOf = (shot: PlannedShot, all: Acts): string | undefined => {
  const acts = untilCut(shot, all);
  const [id] = Object.keys(shot.screens);
  return id ? SCREENS[shot.screens[id]!.app]!.line?.(shot.screens[id]!, forScreen(acts, id)) : undefined;
};
/** Camera of the shot at time t, all common actions in it. For lights that leave a screen: screenPoint(plate, cam, x, y). */
export const camOf = (
  {shot, acts, zone, cut}: ShotProps,
  t: number,
  {jolt = {}, sway}: {jolt?: Jolt; sway?: number} = {},
): Cam => {
  const j = joltOf(t, acts);
  return shotCam(t, shot, zone, cut, {
    parts: partsOf(shot, acts),
    line: lineOf(shot, acts),
    lean: leanOf(t, acts),
    jolt: {...jolt, x: (jolt.x ?? 0) + (j.x ?? 0), y: (jolt.y ?? 0) + (j.y ?? 0)},
    sway,
  });
};
const keepOf = (shot: PlannedShot, acts: Acts, parts: Parts, t: number) => {
  // on its way between two framings there is nothing to measure; what the author names is meant for where the camera ends
  const lean = leanOf(t, acts);
  if (
    shot.keep === 'none' ||
    (lean && t < lean.at + lean.dur + 0.03) ||
    (shot.keep !== undefined && !lean && untilCut(shot, acts).has('lean'))
  )
    return undefined;
  if (Array.isArray(shot.keep)) return [boxQuad(shot.keep)];
  const crop = lean?.to ?? shot.crop;
  if (shot.keep === undefined && typeof crop === 'string' && plateOf(shot.plate).open?.includes(crop)) return undefined;
  const name =
    typeof shot.keep === 'string'
      ? shot.keep
      : crop === 'line'
        ? lineOf(shot, acts)
        : typeof crop === 'object'
          ? crop.part
          : undefined;
  const box =
    name && name !== 'screen' ? partBox(shot, parts, name) : typeof crop === 'object' && crop.box ? crop.box : null;
  if (name && name !== 'screen' && !box)
    throw new Error(
      `shot ${shot.id}: keep "${name}" is no part of the screen (there are: ${Object.keys(parts).join(', ')})`,
    );
  return [boxQuad(box ?? subjectOf(shot))];
};

/** `only`: one part of the screen stays in the light, everything else falls into the dark. */
const Only = ({p: {t, shot, acts}, cam, parts}: {p: ShotProps; cam: Cam; parts: Parts}) => {
  const a = acts.list.filter((x) => x.act === 'only' && t >= x.at).pop();
  if (!a) return null;
  const part = parts[String(a.part)];
  if (!part)
    throw new Error(
      `shot ${shot.id}: "only": the screen has no part "${String(a.part)}" (there are: ${Object.keys(parts).join(', ')})`,
    );
  const {x, y, w, h} = part.rect;
  const [x0, y0] = screenPoint(shot.plate, cam, x, y, part.screen);
  const [x1, y1] = screenPoint(shot.plate, cam, x + w, y + h, part.screen);
  const [rx, ry] = [Math.abs(x1 - x0) * 0.72 + 50, Math.abs(y1 - y0) * 0.72 + 70];
  const on = prog(t, a.at, 0.12) * (1 - prog(t, a.until ?? Infinity, 0.2));
  return (
    <div
      style={{
        ...FULL,
        background: `radial-gradient(ellipse ${rx}px ${ry}px at ${(x0 + x1) / 2}px ${(y0 + y1) / 2}px, rgba(8,10,16,0) 62%, rgba(8,10,16,.66) 150%, rgba(8,10,16,.74) 260%)`,
        opacity: on,
      }}
    />
  );
};

export type ScreenShotProps = {
  p: ShotProps;
  look?: ScreenLook;
  spill?: string;
  spillAlpha?: number;
  /** Below 0 brightens the photograph. */
  dim?: number;
  sway?: number;
  jolt?: Jolt;
  /** false: nothing on the plate's own screen (a floating phone draws it). */
  screens?: boolean;
  /** The shot type's own camera, instead of the crop's (dive). */
  cam?: Cam;
  over?: (t: number) => ReactNode;
  children?: (t: number) => ReactNode;
};
export const ScreenShot = ({
  p,
  look,
  spill,
  spillAlpha,
  dim = 0,
  sway,
  jolt,
  screens = true,
  cam,
  over,
  children,
}: ScreenShotProps) => {
  const {t, shot, acts} = p;
  const parts = partsOf(shot, acts);
  const lamp = lampOf(t, acts);
  const dark = dim + 1 - Number(plateOf(shot.plate).exposure ?? 1) + 0.72 * (1 - lamp);
  const flash = flashOf(t, acts);
  const ui = screens
    ? Object.fromEntries(Object.keys(shot.screens).map((id) => [id, software(shot, acts, t, id)]))
    : undefined;
  const picture = (ts: number) => (
    <Plate
      name={shot.plate}
      cam={cam ?? camOf(p, ts, {jolt, sway})}
      t={ts}
      screens={ui}
      look={look}
      spill={spill}
      spillAlpha={spillAlpha}
      dim={dark}
      keep={cam || (shot.before && t < p.cut + 0.1) ? undefined : keepOf(shot, acts, parts, t)}
      over={over?.(ts)}
    >
      <Room t={ts} shot={shot} acts={acts} dim={dark} />
      {children?.(ts)}
    </Plate>
  );
  // the few frames of a lean or a moving piece are blurred along their own path
  const fast = acts.list.some(
    (a) =>
      (a.act === 'lean' || a.act === 'piece') &&
      t > a.at &&
      t < (a.until ?? a.at + (a.act === 'lean' ? 0.27 : 0.47)) - 1e-6,
  );
  return (
    <Stage>
      {fast ? (
        <Smear t={t} samples={8} shutter={0.6} soften={[2, 2]}>
          {picture}
        </Smear>
      ) : (
        picture(t)
      )}
      <Only p={p} cam={cam ?? camOf(p, t, {jolt, sway})} parts={parts} />
      <Flash alpha={flash.alpha + (shot.enter === 'flash' ? 0.8 * bump(t + 0.1, 0, 0.2) : 0)} color={flash.color} />
    </Stage>
  );
};
