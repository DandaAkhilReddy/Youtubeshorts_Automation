/** What stands in a data center and inside a phone: aisles of racks, GPUs, a processor, a phone's board. Their lights race, their chips glow, a word on a chip's lid is unlocked. */
import type {ShotDef, ShotProps} from '../core/types';
import {morph} from '../ui/scramble';
import {bump, clamp, frameOf, hash, prog, type Pt} from '../ui/time';
import {TONES} from '../video/room';
import {Busy, Etched, without} from '../video/machines';
import {Glow} from '../video/Plate';
import {paperOf, plateOf, pointsOf} from '../video/plates';
import {ScreenShot} from '../video/ScreenShot';

const Hardware = (p: ShotProps) => {
  const {t, shot, acts} = p;
  const plate = plateOf(shot.plate);
  const [w, h] = plate.size;
  const k = w / 1216;
  const leds = pointsOf<Pt[]>(shot.plate, 'leds') ?? [];
  const cores = pointsOf<Pt[]>(shot.plate, 'cores') ?? [];
  const size = Number(pointsOf<number>(shot.plate, 'coreSize') ?? 120);
  const run = acts.get('work');
  const work = run ? prog(t, run.at, 0.2) * (run.until !== undefined ? 1 - prog(t, run.until, 0.3) : 1) : 0;
  const tone = TONES[String(run?.color ?? 'cyan')] ?? String(run?.color);
  const lid = shot.print.lid;
  const turn = acts.get('turn');
  const lines =
    lid &&
    (turn
      ? lid.map((l, i) =>
          morph(
            t,
            l,
            (Array.isArray(turn.to) ? (turn.to as string[])[i] : i ? '' : String(turn.to)) ?? '',
            turn.at,
            (turn.until ?? turn.at + 0.7) - turn.at,
          ),
        )
      : lid);
  const lidGlow = Math.max(
    work * (0.7 + 0.3 * Math.sin(t * 15)),
    turn ? prog(t, turn.at, 0.1) : 0,
    bump(t, acts.at('light'), 0.5),
  );
  return (
    <ScreenShot p={without(p, ['lid'])} sway={1.3} dim={1 - Number(shot.extra.exposure ?? 1)}>
      {(ts) => (
        <>
          <Busy t={ts} points={leds} work={work} r={Number(pointsOf<number>(shot.plate, 'ledSize') ?? 15) * k} />
          {cores.map(([x, y], i) => {
            // the chips take turns, faster than one can follow: that is how the work looks
            const beat = work > 0 ? (hash(i, Math.floor(frameOf(ts) / 3)) > 0.35 ? 1 : 0.35) : 0;
            const one = acts.list
              .filter((a) => a.act === 'core' && Number(a.n) === i + 1)
              .reduce((v, a) => Math.max(v, 0.6 * prog(ts, a.at, 0.12) + 0.4 * bump(ts, a.at, 0.5)), 0);
            const a = Math.max(work * beat * 0.8, one);
            return a > 0 ? (
              <g key={i}>
                <Glow x={x} y={y} rx={size * 1.7} ry={size * 1.25} color={tone} alpha={0.8 * a} />
                <Glow x={x} y={y} rx={size * 0.8} ry={size * 0.55} color="#E9F8FF" alpha={0.6 * a} />
              </g>
            ) : null;
          })}
          {work > 0 && (
            <Glow
              x={w * 0.6}
              y={h * 0.45}
              rx={w * 0.8}
              ry={h * 0.5}
              color={tone}
              alpha={0.07 * work * (0.8 + 0.2 * Math.sin(ts * 17))}
            />
          )}
          {lines && <Etched quad={paperOf(shot.plate, 'lid')} lines={lines} glow={clamp(lidGlow)} color={tone} />}
        </>
      )}
    </ScreenShot>
  );
};
export const hardware: ShotDef = {
  use: 'hardware',
  does: 'data center and chips, whole screen (these photographs get soft closer up). Photographs: dc_aisle_blue, dc_aisle_bright (racks), gpu_tray, gpu_row (GPUs), chip_macro (a processor; print "lid": its engraving), phone_board (inside a phone), server racks of switch_cables; the ones ending in _2 have their upper half empty',
  fields: {exposure: 'brightness of the picture, 1 = as it is'},
  acts: {
    work: {
      does: 'its lights race and its chips glow, for good or "until"',
      sound: 'data_whirr@-20',
      args: {color: 'cyan (usual), violet, amber, green'},
      frames: 20,
    },
    core: {does: 'one chip lights up', sound: 'blip_up@-22', args: {'n!': 'its number, from the nearest'}},
    turn: {
      does: 'the engraving turns into another text, letter by letter',
      sound: 'letter_tick@-23',
      args: {'to!': 'the text, or a list for several lines'},
      frames: 22,
    },
    light: {does: 'the engraving flares once', sound: 'glint@-23', args: {}},
  },
  crop: 'wide',
  check: (s, plate) => [
    ...(s.acts.some((a) => a.act === 'turn') && !s.print.lid ? ['"turn" needs print "lid"'] : []),
    ...(!plate.points.leds && !plate.points.cores
      ? [`nothing is measured on the photograph ${s.plate}: its lights will not move; use "photo"`]
      : []),
  ],
  draw: (p) => <Hardware {...p} />,
};
