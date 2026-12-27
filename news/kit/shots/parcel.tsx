/** A parcel in the courier's hall: it rolls to us, its label is read by a scanner, a stamp comes down on it. */
import {splitGold} from '../core/look';
import type {ShotDef, ShotProps} from '../core/types';
import {InkStamp, ShippingLabel} from '../ui/Labels';
import {anekWidth} from '../ui/text';
import {bump, easeOut, lerp, prog, type Pt} from '../ui/time';
import {shake} from '../video/camera';
import {Smear} from '../video/fx';
import {Cut} from '../video/pieces';
import {Glow, Warp} from '../video/Plate';
import {bounds, paperOf, plateOf, pointsOf} from '../video/plates';
import {ScreenShot} from '../video/ScreenShot';

const F = 1 / 30;
/** The parcel that rolls in is a layer of its own: its label has another name. */
const labelOf = (plate: string) => (plateOf(plate).paper.label ? 'label' : 'parcelLabel');
const [LW, LH] = [747, 650];
type Extra = {title: string; to?: string; from?: string; code?: string; side?: boolean};
/** The highlighter over the gold value of the big line, label px; none without one. */
const goldAt = (title: string) => {
  const size = Math.min(150, 700 / (0.62 * title.length));
  const [a, gold, b] = splitGold(title);
  if (gold === undefined) return null;
  const wide = (s: string) => anekWidth(s, size, 800) + 2 * s.length;
  const x = (LW - wide(title)) / 2 + wide(a ?? '');
  void b;
  return {x: x - 12, y: 355 - size * 0.48, w: wide(gold) + 20, h: size * 0.94};
};
const Label = ({x, t, p}: {x: Extra; t: number; p: ShotProps}) => {
  const {shot, acts} = p;
  const quad = paperOf(shot.plate, labelOf(shot.plate));
  const gold = goldAt(x.title);
  const mark = gold ? easeOut(prog(t, acts.when('mark'), 5 * F)) : 0;
  const scan = acts.get('scan');
  const s = scan ? prog(t, scan.at, scan.until !== undefined ? scan.until - scan.at : 0.7) : 0;
  const line = lerp(455, 600, 0.5 - 0.5 * Math.cos(s * Math.PI * 3));
  const stamp = acts.get('stamp');
  const inked = stamp && t >= stamp.at + 1.5 * F;
  return (
    <>
      {gold && mark > 0 && (
        <Warp quad={quad} w={LW} h={LH}>
          <div
            style={{
              position: 'absolute',
              left: gold.x,
              top: gold.y,
              width: gold.w * mark,
              height: gold.h,
              background: 'rgba(255,212,8,.94)',
              clipPath: 'polygon(3% 5%, 97% 0, 100% 45%, 98% 97%, 2% 100%, 0 52%)',
            }}
          />
        </Warp>
      )}
      <Warp quad={quad} w={LW} h={LH} style={{mixBlendMode: 'multiply'}}>
        <ShippingLabel title={x.title} to={x.to} from={x.from} code={x.code} />
        {inked && (
          <div style={{position: 'absolute', left: 170, top: 4}}>
            <InkStamp width={450} height={104} text={String(stamp.text ?? 'SHIPPED')} />
          </div>
        )}
        {scan && t >= scan.at && s < 1 && (
          <div
            style={{
              position: 'absolute',
              left: 0,
              top: line - 40,
              width: LW,
              height: 80,
              background:
                'linear-gradient(180deg, rgba(255,40,30,0) 0%, rgba(255,40,30,.45) 42%, rgba(255,0,0,1) 48%, rgba(255,0,0,1) 52%, rgba(255,40,30,.45) 58%, rgba(255,40,30,0) 100%)',
            }}
          />
        )}
      </Warp>
      {gold &&
        acts.has('mark') &&
        (() => {
          const b = bounds(quad);
          return (
            <Glow
              x={b[0] + ((gold.x + gold.w / 2) / LW) * b[2]}
              y={b[1] + ((gold.y + gold.h / 2) / LH) * b[3]}
              rx={210}
              ry={150}
              color="#FFE07A"
              alpha={0.55 * bump(t, acts.at('mark'), 0.45)}
            />
          );
        })()}
    </>
  );
};
const Parcel = (p: ShotProps) => {
  const {t, shot, acts} = p;
  const x = shot.extra as unknown as Extra;
  const plate = plateOf(shot.plate);
  const rolls = Boolean(plate.pieces.parcel);
  const far = pointsOf<Pt>(shot.plate, 'far') ?? [728, 1085];
  const roll = acts.at('roll');
  // it comes from the end of the belt (or from the left) and stands still at the cue
  const come = (ts: number) => (acts.has('roll') ? 1 - (1 - prog(ts, roll - 15 * F, 15 * F)) ** 2.6 : 1);
  const place = (ts: number) =>
    x.side ? {scale: 1, dx: -1500 * (1 - come(ts))} : {scale: 1 / lerp(3.4, 1, come(ts)), dx: 0};
  // the photograph with the stamp, until it has come down; then the one without
  const stamp = acts.at('stamp');
  const down = !plate.after || t >= stamp + 1.5 * F;
  const q = down && plate.after ? {...p, shot: {...shot, plate: plate.after as string}} : p;
  const hit = shake(t, stamp, 0.18, 6);
  const stop = shake(t, roll, 0.2, 4);
  const drop = acts.has('stamp') && !down ? 14 * prog(t, stamp - 0.13, 0.16) ** 3 : 0;
  const picture = (ts: number) => {
    const at = place(ts);
    return (
      <ScreenShot
        p={{
          ...q,
          t: ts,
          shot: {
            ...q.shot,
            keep: shot.keep ?? (come(t) < 1 ? 'none' : bounds(paperOf(shot.plate, labelOf(shot.plate)))),
          },
        }}
        dim={0.34}
        jolt={{x: hit.x + stop.x, y: hit.y + stop.y + drop}}
        over={() =>
          rolls && (
            <>
              <Cut plate={shot.plate} piece="shadow" blend="multiply" scale={at.scale} dx={at.dx} origin={far} />
              <Cut plate={shot.plate} piece="parcel" scale={at.scale} dx={at.dx} origin={far} dim={0.27}>
                <Label x={x} t={ts} p={p} />
              </Cut>
            </>
          )
        }
      >
        {() => !rolls && <Label x={x} t={ts} p={q} />}
      </ScreenShot>
    );
  };
  return come(t) < 1 && t < roll && t > roll - 16 * F ? (
    <Smear t={t} samples={6} shutter={0.7} soften={x.side ? [3, 0] : undefined}>
      {picture}
    </Smear>
  ) : (
    picture(t)
  );
};
export const parcel: ShotDef = {
  use: 'parcel',
  does: "a parcel with its shipping label in the courier's hall. Photographs: conveyor_empty (it can roll in), parcel (it stands there), stamp (a gloved hand stamps it)",
  fields: {
    'title!': 'the big line: "ORDER 42"',
    to: 'the address, two lines: "Mom\\n14 Lake Road"',
    from: 'the sender, default "YOUR SHOP"',
    code: 'small print under the bars',
    side: 'true: it rolls in from the left instead of from the end of the belt',
  },
  acts: {
    roll: {
      does: 'the parcel rolls in and stops at the cue (conveyor_empty)',
      sound: 'tap_stop@-18',
      args: {},
      frames: 8,
    },
    mark: {does: 'the gold value gets its highlighter only now', sound: 'glint@-24', args: {}, frames: 12},
    scan: {does: "a scanner's red line runs over the bars", sound: 'scan_short@-20', args: {}, frames: 20},
    stamp: {
      does: 'the stamp comes down and leaves its ink (stamp)',
      sound: 'stamp_thud@-12',
      args: {text: 'the ink, default "SHIPPED"'},
      frames: 12,
    },
  },
  crop: 'mid',
  check: (s, plate) => [
    ...(plate.paper.label || plate.paper.parcelLabel
      ? []
      : [`the photograph ${s.plate} has no parcel label; use conveyor_empty, parcel or stamp`]),
    ...(s.acts.some((a) => a.act === 'roll') && !plate.pieces.parcel
      ? ['only on conveyor_empty can the parcel roll in']
      : []),
    ...(s.acts.some((a) => a.act === 'stamp') && !plate.after
      ? ['only the photograph "stamp" has the hand with the stamp']
      : []),
    ...(((s.extra.title as string) ?? '').length > 13
      ? [`"${String(s.extra.title)}" is too long for the big line (13 letters)`]
      : []),
  ],
  draw: (p) => <Parcel {...p} />,
};
