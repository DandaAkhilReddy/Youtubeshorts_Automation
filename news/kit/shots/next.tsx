/** The parcel that brings the next video: it rolls in on the conveyor with a question mark, then its label shows the title and a scanner beeps. */
import {LOOK} from '../core/look';
import type {ShotDef, ShotProps} from '../core/types';
import {bump, easeOut, lerp, prog} from '../ui/time';
import {wrapWords} from '../ui/wrap';
import {Smear} from '../video/fx';
import {INK, Line, Paper} from '../video/Paper';
import {Cut} from '../video/pieces';
import {Glow, Warp} from '../video/Plate';
import {bounds, paperOf, plateOf} from '../video/plates';
import {ScreenShot} from '../video/ScreenShot';

const [LW, LH] = [747, 650];
const BARS = Array.from({length: 34}, (_, i) => ({x: 118 + i * 15.2, w: [3, 6, 4, 8, 3, 5][(i * 7 + (i % 5)) % 6]!}));
const paperName = (plate: {paper: Record<string, unknown>}) => ['label', 'parcelLabel'].find((k) => plate.paper[k]);
const Next = (p: ShotProps) => {
  const {t, shot, acts} = p;
  const plate = plateOf(shot.plate);
  const x = shot.extra as {title: string; over?: string; under?: string; bars?: false};
  const plain = x.bars === false; // the full video: larger words, each row as it is written, nothing that lies under the caption
  const quad = paperOf(shot.plate, paperName(plate)!);
  const [bx, by, bw, bh] = bounds(quad);
  const rolls = !!plate.pieces.parcel;
  const [roll, leave, scan] = [acts.get('roll'), acts.get('leave'), acts.get('scan')];
  const inEnd = roll ? (roll.until ?? roll.at + 0.55) : 0;
  const outEnd = leave ? (leave.until ?? leave.at + 0.5) : 0;
  const dxAt = (ts: number) =>
    (roll ? -1500 * (1 - easeOut(prog(ts, roll.at - 0.1, inEnd - roll.at + 0.1))) : 0) +
    (leave ? 1500 * prog(ts, leave.at, outEnd - leave.at) ** 2.2 : 0);
  const moving = (roll && t < inEnd - 0.06) || (leave && t > leave.at && t < outEnd);
  const reveal = acts.when('reveal');
  const beep = scan ? (scan.until ?? scan.at + 0.45) : Infinity;
  const line = scan ? prog(t, scan.at, beep - scan.at) : 0;
  const ok = bump(t, beep, 0.5);
  const sheen = acts.has('reveal') ? prog(t, reveal - 1 / 30, 0.4) : 0;
  const words = plain ? {lines: x.title.split('\n'), size: 150} : wrapWords(x.title.replaceAll('\n', ' '), 650, 112, 2);
  const [mid, row] = plain ? [344, 142] : [278, 112];
  const label = (ts: number) => (
    <>
      <Paper quad={quad} w={LW} h={LH}>
        <Line x={LW / 2} y={92} size={78} max={640} text={x.over ?? 'NEXT VIDEO'} />
        <div style={{position: 'absolute', left: 60, top: 146, width: LW - 120, height: 5, background: INK}} />
        {t >= reveal ? (
          words.lines.map((l, i) => (
            <Line
              key={i}
              x={LW / 2}
              y={mid + (i - (words.lines.length - 1) / 2) * row}
              size={words.size}
              max={650}
              text={l}
            />
          ))
        ) : (
          <Line x={LW / 2} y={284} size={230} max={650} text="?" />
        )}
        {!plain &&
          BARS.map((b, i) => (
            <div
              key={i}
              style={{position: 'absolute', left: b.x, top: 424, width: b.w, height: 120, background: INK}}
            />
          ))}
        <Line x={LW / 2} y={plain ? 560 : 592} size={44} max={600} text={x.under ?? `from ${LOOK.name}`} />
        {line > 0 && line < 1 && (
          <div
            style={{
              position: 'absolute',
              left: 0,
              top: 380 + 200 * line + 5 * Math.sin(ts * 40),
              width: LW,
              height: 10,
              background: '#FF2D3C',
              boxShadow: '0 0 40px 18px rgba(255,45,60,.55)',
            }}
          />
        )}
      </Paper>
      {sheen > 0 && sheen < 1 && (
        <Warp quad={quad} w={LW} h={LH}>
          <div
            style={{
              position: 'absolute',
              left: lerp(-300, LW + 60, sheen),
              top: -40,
              width: 240,
              height: LH + 80,
              transform: 'skewX(-18deg)',
              background: 'linear-gradient(90deg, transparent, rgba(255,250,235,.6), transparent)',
              mixBlendMode: 'screen',
            }}
          />
        </Warp>
      )}
    </>
  );
  const picture = (ts: number) => (
    <ScreenShot
      p={{...p, t: ts, shot: {...shot, keep: shot.keep ?? (moving ? 'none' : [bx, by, bw, bh])}}}
      dim={rolls ? 0.45 : 0.3}
      jolt={{x: roll ? 4 * bump(ts, inEnd, 0.15) : 0}}
    >
      {(q) => (
        <>
          {rolls ? (
            <>
              <Cut plate={shot.plate} piece="shadow" dx={dxAt(q)} blend="multiply" />
              <Cut plate={shot.plate} piece="parcel" dx={dxAt(q)} dim={0.12}>
                {label(q)}
              </Cut>
            </>
          ) : (
            label(q)
          )}
          <Glow x={bx + bw / 2} y={by + bh * 0.76} rx={bw * 0.7} ry={bh * 0.37} color="#6FE6B4" alpha={0.55 * ok} />
        </>
      )}
    </ScreenShot>
  );
  return moving ? (
    <Smear t={t} samples={7} shutter={0.8} soften={[4, 0]}>
      {picture}
    </Smear>
  ) : (
    picture(t)
  );
};
export const next: ShotDef = {
  use: 'next',
  does: 'the parcel that brings the next video. Photographs: conveyor_empty (it rolls in from the left), parcel (it stands there)',
  fields: {
    'title!': "the next video's title; it breaks into 1 or 2 lines by itself",
    over: '"NEXT VIDEO"',
    under: 'the small line, default "from" and the channel\'s name',
    bars: 'false: no bars, the title large, a row for each of its lines',
  },
  acts: {
    roll: {
      does: 'it rolls in and stops ("until", else 0.55 s); conveyor_empty',
      sound: 'rollers@-18',
      args: {},
      frames: 18,
    },
    leave: {does: 'it rolls on, out to the right; conveyor_empty', sound: 'rollers@-18', args: {}, frames: 14},
    reveal: {does: 'until now a question mark, now the title, with a gleam', sound: 'glint@-22', args: {}, frames: 12},
    scan: {does: "a scanner's red line runs over the code and beeps", sound: 'scan_short@-20', args: {}, frames: 18},
  },
  crop: 'screen',
  check: (s, plate) => [
    ...(paperName(plate) ? [] : [`the photograph ${s.plate} has no parcel label; use conveyor_empty or parcel`]),
    ...(s.acts.some((a) => a.act === 'roll' || a.act === 'leave') && !plate.pieces.parcel
      ? ['only on conveyor_empty can the parcel roll']
      : []),
  ],
  draw: (p) => <Next {...p} />,
};
