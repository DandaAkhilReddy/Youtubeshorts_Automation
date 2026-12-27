/** The AI model's monitor in its violet hall: its lights work with it, lights bring it text and carry its answer away. */
import {useMemo} from 'react';
import type {ShotDef, ShotProps} from '../core/types';
import {writing, type ModelData} from '../screens/model';
import {Leds} from '../ui/Travel';
import {bump, clamp, lerp, prog, type Pt} from '../ui/time';
import {C} from '../ui/tokens';
import {FLIGHT_ACTS, Flights} from '../video/Flight';
import {Glow, MONITOR} from '../video/Plate';
import {pointsOf, sizeOf} from '../video/plates';
import {ScreenShot} from '../video/ScreenShot';

/** The front of the racks is a mirror image of itself: one side stands nearer the lamp, the other falls into the dark. */
const HallShade = () => (
  <>
    <div
      style={{
        position: 'absolute',
        left: 0,
        top: -MORE,
        width: 1440,
        height: 520 + MORE,
        background: shade(520, MORE, 0),
      }}
    />
    <div style={{position: 'absolute', left: 0, top: 520, width: 170, height: 740, background: 'rgba(6,7,12,.72)'}} />
    <div
      style={{
        position: 'absolute',
        left: 0,
        top: 1260,
        width: 1440,
        height: 1300 + MORE,
        background: shade(1300, 0, MORE),
      }}
    />
  </>
);
const MORE = 1200; // plate px the taller photograph goes on above and below
/** The shade of a box 1440 x h, unchanged there, in a box that is `up` higher and `down` lower. */
const shade = (h: number, up: number, down: number): string => {
  const [sin, cos] = [Math.sin((97 * Math.PI) / 180), -Math.cos((97 * Math.PI) / 180)];
  const [was, is] = [1440 * sin + h * cos, 1440 * sin + (h + up + down) * cos];
  const at = (p: number) => `${((p - 0.5) * was + ((up - down) / 2) * cos + is / 2).toFixed(1)}px`;
  return `linear-gradient(97deg, rgba(6,7,12,.86) ${at(0)}, rgba(6,7,12,.66) ${at(0.22)}, rgba(6,7,12,.12) ${at(0.55)}, rgba(6,7,12,0) ${at(0.75)})`;
};

const Monitor = (p: ShotProps) => {
  const {t, shot, acts} = p;
  const [w, h] = sizeOf(shot.plate);
  const leds = useMemo(
    () => (pointsOf<Pt[]>(shot.plate, 'amberLeds') ?? []).map(([x, y]) => ({x, y, color: C.database})),
    [shot.plate],
  );
  const data = shot.screens.main;
  // the hall works while the model reads or writes, while numbers run, or as long as `work` says
  const own = acts.get('work');
  const hard = own ? prog(t, own.at, 0.15) * (own.until !== undefined ? 1 - prog(t, own.until, 0.3) : 1) : 0;
  const model = data?.app === 'model' && writing(data as unknown as ModelData, acts, t) ? 1 : 0;
  const sums = data?.app === 'bits' && t >= acts.at('multiply') ? 1 : 0;
  const busy = Math.max(model, sums, hard);
  const lights = prog(t, acts.when('wake'), 2 / 30);
  const power = acts.has('wake') ? bump(t, acts.at('wake'), 0.4) : 0;
  const strong = Math.max(sums, hard);
  const k = w / 1440;
  return (
    <>
      <ScreenShot
        p={p}
        spill={shot.plate === 'racks' ? '#9B7BFF' : undefined}
        look={{...MONITOR, bloom: '#9B7BFF', bloomAlpha: 0.3 * lights + 0.2 * power + 0.1 * strong}}
        dim={0.5 * (1 - lights)}
      >
        {(ts) => (
          <>
            {shot.plate === 'racks' && <HallShade />}
            {busy > 0 &&
              [0, 1].map((side) => (
                <Glow
                  key={side}
                  x={(side ? 1370 : 70) * k}
                  y={lerp(-200, h - 160, (ts * (0.9 + 0.7 * strong) + side * 0.5) % 1)}
                  rx={260 * k}
                  ry={420 * k}
                  color="#A585FF"
                  alpha={busy * (side ? 0.2 : 0.1) * (1 + 1.2 * strong)}
                />
              ))}
            <Glow
              x={w * 0.45}
              y={h * 0.35}
              rx={w * 0.47}
              ry={h * 0.34}
              color="#8E6BFF"
              alpha={0.08 * lights + 0.35 * power + strong * (0.1 + 0.05 * Math.sin(ts * 19))}
            />
            {leds.length > 0 && <Leds t={ts} points={leds} duty={clamp(0.2 + 0.55 * busy)} width={w} height={h} />}
          </>
        )}
      </ScreenShot>
      <Flights p={p} />
    </>
  );
};
export const monitor: ShotDef = {
  use: 'monitor',
  does: 'the AI model\'s monitor in the data hall. Photographs: racks (from the front), model_bay (from the side). Screens: model, bits, cipher (with "dark": true)',
  fields: {},
  acts: {
    ...FLIGHT_ACTS,
    work: {
      does: 'the hall works hard, its lights race, for good or "until"',
      sound: 'riser_soft@-24',
      args: {},
      frames: 20,
    },
  },
  check: (s) => (s.screens.main ? [] : ['a monitor needs a "screen"']),
  draw: (p) => <Monitor {...p} />,
};
