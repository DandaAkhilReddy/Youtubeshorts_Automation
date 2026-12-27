/** A padlock close up: engraved, it swings, it rattles, a light runs over it, it opens with its key and tag. On a cage, or on a steel box. */
import type {ShotDef, ShotProps} from '../core/types';
import {bump, clamp, easeOut, hash, lerp, prog, type Pt} from '../ui/time';
import {WIDE} from '../core/zones';
import {SANS} from '../ui/fonts';
import {anekWidth} from '../ui/text';
import {shake} from '../video/camera';
import {F, without} from '../video/machines';
import {Line, Paper} from '../video/Paper';
import {Cut} from '../video/pieces';
import {Glow, Warp} from '../video/Plate';
import {paperOf, plateOf, pointsOf} from '../video/plates';
import {Flash} from '../video/fx';
import {ScreenShot} from '../video/ScreenShot';

const PIVOT: Pt = [790, 800];
/** Engraved and filled with pale enamel, its edge dark: read from across a room on brass that lies in the dark (a wide film). */
const Enamel = ({plate, paper, lines}: {plate: string; paper: string; lines: string[]}) => {
  const quad = paperOf(plate, paper);
  const [w, h] = [640, 860];
  return (
    <Warp quad={quad} w={w} h={h} style={{overflow: 'visible'}}>
      {lines.map((l, i) => {
        const size = Math.min(lines.length > 1 ? 120 : 200, (550 * 1000) / anekWidth(l, 1000, 800));
        return (
          <div
            key={i}
            style={{
              position: 'absolute',
              left: w / 2,
              top: (lines.length > 1 ? 210 : 275) + i * 130,
              transform: 'translate(-50%, -50%)',
              whiteSpace: 'pre',
              fontFamily: SANS,
              fontWeight: 800,
              fontSize: size,
              lineHeight: 1,
              letterSpacing: size * 0.012,
              color: '#FBEBC4',
              WebkitTextStroke: `${size * 0.055}px #1E1204`,
              paintOrder: 'stroke fill',
              textShadow: `0 ${size * 0.025}px 0 rgba(255,226,160,.55), 0 0 ${size * 0.16}px rgba(20,10,0,.7)`,
            }}
          >
            {l}
          </div>
        );
      })}
    </Warp>
  );
};
/** Words engraved in brass: dark, with a bright lower lip. */
const Engraved = ({plate, paper, lines}: {plate: string; paper: string; lines: string[]}) => (
  <Paper quad={paperOf(plate, paper)} w={640} alpha={0.8}>
    {lines.map((l, i) => (
      <Line
        key={i}
        x={320}
        y={(lines.length > 1 ? 210 : 275) + i * 120}
        size={lines.length > 1 ? 96 : 150}
        max={540}
        text={l}
      />
    ))}
  </Paper>
);
const Lock = (p: ShotProps) => {
  const {t, shot, acts} = p;
  const plate = plateOf(shot.plate);
  const loose = !!plate.pieces.padlock; // it hangs free of its photograph and can open
  const open = acts.at('open');
  const isOpen = loose && t >= open - 1e-6;
  const [swing, rattle] = [acts.at('swing'), acts.at('rattle')];
  const turn = (ts: number) => {
    const d = ts - swing + F;
    const s = d >= 0 ? 4.2 * Math.exp(-3.2 * d) * Math.cos(2 * Math.PI * 1.9 * d) : 0;
    const r = ts - rattle;
    const k = r >= 0 && r < 0.6 ? 2.6 * Math.exp(-6 * r) * Math.sin(r * 74) : 0;
    // the key turns: it shivers just before it gives
    return s + k + 1.4 * bump(ts, open - 0.26, 0.26) * Math.sin(ts * 90) + 0.2 * Math.sin(2.2 * ts);
  };
  const hit = shake(t, Math.min(open, t < open ? rattle : open), 0.3, loose ? 8 : 5);
  const glint = acts.has('glint') ? prog(t, acts.at('glint'), 11 * F) : 0;
  const light = acts.get('light');
  const sweep = light ? prog(t, light.at, (light.until ?? light.at + 0.6) - light.at) : 0;
  const leds = pointsOf<Pt[]>(shot.plate, 'leds') ?? [];
  const brass = shot.print.brass;
  const box = plate.subject ?? [420, 760, 600, 900];
  const a = lerp(Math.PI, 2 * Math.PI, glint);
  const arch = (pointsOf<number[]>(shot.plate, 'arch') ?? [725, 960, 185, 235]) as [number, number, number, number];
  const g: Pt = [arch[0] + arch[2] * Math.cos(a), arch[1] + arch[3] * Math.sin(a)];
  const shine = glint > 0 && glint < 1 && (
    <>
      <Glow x={g[0]} y={g[1]} rx={80} color="#FFF6DD" alpha={0.95 * Math.sin(Math.PI * glint)} />
      <Glow x={g[0]} y={g[1]} rx={26} color="#FFFFFF" alpha={Math.sin(Math.PI * glint)} />
    </>
  );
  const dim = 1 - Number(plate.exposure ?? 1);
  return (
    <>
      <ScreenShot p={without(p, ['brass', 'tag'])} sway={1.3} jolt={hit}>
        {(ts) => (
          <>
            {loose &&
              (isOpen ? (
                <Cut plate={shot.plate} piece="open" dim={dim} />
              ) : (
                <>
                  <Cut plate={shot.plate} piece="bare" dim={dim} />
                  <Cut plate={shot.plate} piece="padlock" rot={turn(ts)} origin={PIVOT} dim={dim}>
                    {brass && <Engraved plate={shot.plate} paper="brass" lines={brass} />}
                    {shine}
                  </Cut>
                  <Cut plate={shot.plate} piece="staple" dim={dim} />
                </>
              ))}
            {isOpen && brass && <Engraved plate={shot.plate} paper="openBrass" lines={brass} />}
            {isOpen && shot.print.tag && (
              <Paper quad={paperOf(shot.plate, 'tag')} w={370} h={370}>
                {shot.print.tag.map((l, i, all) => (
                  <Line key={i} x={185} y={(all.length > 1 ? 146 : 172) + i * 54} size={56} max={300} text={l} />
                ))}
              </Paper>
            )}
            {!loose &&
              brass &&
              (WIDE ? (
                <Enamel plate={shot.plate} paper="brass" lines={brass} />
              ) : (
                <Engraved plate={shot.plate} paper="brass" lines={brass} />
              ))}
            {!loose && shine}
            {leds.map(([x, y], i) => (
              <Glow
                key={i}
                x={x}
                y={y}
                rx={isOpen ? 120 : 80}
                color="#FFB547"
                alpha={
                  (isOpen ? 0.85 : 0.35 + 0.3 * bump(t, rattle, 0.6)) * (hash(i, Math.floor(ts * 10)) > 0.25 ? 1 : 0.3)
                }
              />
            ))}
            {sweep > 0 && sweep < 1 && !isOpen && (
              <Glow
                x={lerp(box[0] - box[2] * 0.6, box[0] + box[2] * (loose ? 1.3 : 1), easeOut(sweep))}
                y={box[1] + box[3] * 0.65}
                rx={box[2] * 0.6}
                ry={box[3] * 0.4}
                color={String(light!.color ?? '') === 'green' ? '#7FE8BE' : '#59DDEB'}
                alpha={0.6 * Math.min(1, 5 * (1 - sweep))}
              />
            )}
            {/* light out of the cage: a flash, then a hand's width at the edge of the door */}
            {isOpen && (
              <>
                <Glow
                  x={1300}
                  y={1000}
                  rx={1000}
                  ry={1100}
                  color="#FFA63A"
                  alpha={0.3 + 0.4 * bump(ts, open - 0.03, 0.4)}
                />
                <Glow
                  x={1010}
                  y={1050}
                  rx={lerp(30, 170, easeOut(prog(ts, open + 0.2, 0.4)))}
                  ry={1300}
                  color="#FFD08A"
                  alpha={0.85 * prog(ts, open + 0.2, 0.15)}
                />
              </>
            )}
          </>
        )}
      </ScreenShot>
      {isOpen && <Flash alpha={0.35 * clamp(1 - (t - open) / 0.12)} color="#FFB547" />}
    </>
  );
};
export const lock: ShotDef = {
  use: 'lock',
  does: 'a padlock, close. Photographs: lock_shut (on a cage; it can open, crop "key" shows key and tag), padlock_box (on a steel box, stays shut). print "brass": engraved words, "tag": 1 or 2 lines on the key\'s tag',
  fields: {},
  acts: {
    rattle: {does: 'somebody tries it, it holds', sound: 'lock_rattle@-16', args: {}, frames: 14},
    swing: {does: 'it hangs and swings out', sound: 'metal@-22', args: {}, frames: 20},
    glint: {does: 'a gleam runs over the shackle', sound: 'glint@-23', args: {}, frames: 12},
    light: {
      does: 'a light passes over the brass, as a request goes by, or "until"',
      sound: 'data_whirr@-22',
      args: {color: 'cyan (usual) or green'},
      frames: 16,
    },
    open: {
      does: 'lock_shut: the key turns and it opens',
      sound: 'lock_clunk@-14 + key_jingle@-20',
      args: {},
      frames: 16,
    },
  },
  crop: 'screen',
  check: (s, plate) => [
    ...(!plate.paper.brass ? [`the photograph ${s.plate} has no padlock; use lock_shut or padlock_box`] : []),
    ...(s.acts.some((a) => a.act === 'open' || a.act === 'swing') && !plate.pieces.padlock
      ? [`the padlock of ${s.plate} is one piece with its photograph: only lock_shut opens and swings`]
      : []),
  ],
  draw: (p) => <Lock {...p} />,
};
