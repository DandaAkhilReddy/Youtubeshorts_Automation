/** A hand pushes a plug the last centimetre into its port: a USB-C plug into a phone, a hand-made adapter into a laptop. */
import type {ShotDef, ShotProps} from '../core/types';
import {bump, easeInOut, lerp, prog, type Pt} from '../ui/time';
import {shake} from '../video/camera';
import {Smear} from '../video/fx';
import {F, without} from '../video/machines';
import {Cut, Lamp} from '../video/pieces';
import {Glow, PHONE} from '../video/Plate';
import {plateOf} from '../video/plates';
import {Print} from '../video/room';
import {ScreenShot} from '../video/ScreenShot';

/**
 * Per photograph: how far the hand's piece lies from home when the plug is out and when it is in, and where it shines
 * then. `bare`: what of the empty desk is laid over the hand's place; `tip`: what of the hand shows once it is in.
 */
type Way = {
  piece: string;
  out: Pt;
  in: Pt;
  paper?: string;
  light: {at: Pt; r: [number, number]; color: string; stays: boolean};
  lamp?: Pt;
  bare?: Pt[];
  tip?: Pt[];
};
const WAYS: Record<string, Way> = {
  usbc: {
    piece: 'hand',
    out: [0, 0],
    in: [-6, -98],
    light: {at: [900, 1180], r: [420, 260], color: '#4BE08F', stays: true},
    bare: [
      [-600, 1052],
      [1014, 1052],
      [1014, -600],
      [2500, -600],
      [2500, 3000],
      [-600, 3000],
    ],
    tip: [
      [-600, 1059],
      [874, 1059],
      [874, -600],
      [2500, -600],
      [2500, 3000],
      [-600, 3000],
    ],
  },
  conn_laptop: {
    piece: 'adapter',
    out: [46, 22],
    in: [0, 0],
    paper: 'tag',
    light: {at: [930, 700], r: [260, 260], color: '#9FE9FF', stays: false},
    lamp: [1010, 735],
  },
};

const Plugin = (p: ShotProps) => {
  const {t, shot, acts, cut} = p;
  const way = WAYS[shot.plate]!;
  const plate = plateOf(shot.plate);
  const dim = 1 - Number(plate.exposure ?? 1);
  const seat = acts.when('plugin');
  const into = (ts: number) =>
    0.2 * easeInOut(prog(ts, Math.min(cut, seat - 9 * F), 7 * F)) + 0.8 * easeInOut(prog(ts, seat - 6 * F, 6 * F));
  const picture = (ts: number) => {
    const q = into(ts);
    const [dx, dy] = [lerp(way.out[0], way.in[0], q), lerp(way.out[1], way.in[1], q)];
    const on = seat < -900 ? 1 : prog(ts, seat + 2 * F, 5 * F);
    return (
      <ScreenShot p={without(p, way.paper ? [way.paper] : [])} look={PHONE} sway={1.4} jolt={shake(ts, seat, 0.2, 6)}>
        {() => (
          <>
            {plate.pieces.bare && <Cut plate={shot.plate} piece="bare" dim={dim} outline={way.bare} />}
            {plate.pieces[`${way.piece}_shadow`] && (
              <Cut plate={shot.plate} piece={`${way.piece}_shadow`} blend="multiply" dx={dx} dy={dy} />
            )}
            <Cut plate={shot.plate} piece={way.piece} dx={dx} dy={dy} dim={dim} outline={way.tip}>
              {way.paper && shot.print[way.paper] && (
                <Print plate={shot.plate} paper={way.paper} lines={shot.print[way.paper]!} />
              )}
              {way.lamp && <Lamp x={way.lamp[0]} y={way.lamp[1]} r={8} color="#7FE3FF" alpha={on} />}
            </Cut>
            <Glow
              x={way.light.at[0]}
              y={way.light.at[1]}
              rx={way.light.r[0]}
              ry={way.light.r[1]}
              color={way.light.color}
              alpha={way.light.stays ? 0.42 * on * (0.75 + 0.25 * Math.sin(ts * 6)) : 0.4 * bump(ts, seat, 0.35)}
            />
          </>
        )}
      </ScreenShot>
    );
  };
  const moving = t > Math.min(cut, seat - 9 * F) && t < seat + F;
  return moving ? (
    <Smear t={t} samples={6} shutter={0.7}>
      {(ts) => picture(ts)}
    </Smear>
  ) : (
    picture(t)
  );
};

export const plugin: ShotDef = {
  use: 'plugin',
  does: 'a hand pushes a plug into its port. Photographs: usbc (USB-C into a phone; its screen may show battery), conn_laptop (a hand-made adapter into a laptop; print "tag")',
  fields: {},
  acts: {
    plugin: {
      does: 'the plug is in at the cue; without it, it is in from the start',
      sound: 'plug_click@-15',
      args: {},
      frames: 8,
    },
  },
  crop: 'screen',
  check: (s, plate) => [
    ...(WAYS[s.plate] ? [] : [`"plugin" is for the photographs ${Object.keys(WAYS).join(', ')}`]),
    ...(WAYS[s.plate]?.paper && s.print[WAYS[s.plate]!.paper!] && !plate.paper[WAYS[s.plate]!.paper!]
      ? ['no paper there']
      : []),
  ],
  draw: (p) => <Plugin {...p} />,
};
