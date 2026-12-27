/** The label printer on the desk prints a label, line by line: the day, a bill, a receipt, a queue number. */
import type {ShotDef, ShotProps} from '../core/types';
import {bump, easeInOut, easeOut, lerp, prog, type Pt} from '../ui/time';
import {Paper} from '../video/Paper';
import {Cut} from '../video/pieces';
import {Glow, LAPTOP} from '../video/Plate';
import {bounds, paperOf, pointsOf} from '../video/plates';
import {badPrint, layPrint, PrintList, type PrintLine} from '../video/print-list';
import {ScreenShot} from '../video/ScreenShot';

const F = 1 / 30;
const [PW, PH] = [800, 482];
type Extra = {lines: PrintLine[]; align?: 'left' | 'center'};
const Printer = (p: ShotProps) => {
  const {shot, acts} = p;
  const x = shot.extra as unknown as Extra;
  const laid = layPrint(x.lines, PW, PH, {x: 50, y: 20, bottom: 24});
  const quad = paperOf(shot.plate, 'label');
  const slot: [Pt, Pt] = [
    [quad[3][0] + 2, quad[3][1] + 1],
    [quad[2][0] + 5, quad[2][1] + 2],
  ];
  const full = quad[3][1] - quad[0][1];
  const led = pointsOf<Pt>(shot.plate, 'led')!;
  const feeds = acts.list.filter((a) => a.act === 'feed');
  /** How much of the label is out of the slot, 0..1: it comes in small steps, the lines of every `feed`. */
  const out = (t: number): number => {
    if (!feeds.length) return 1;
    let v = 0.05;
    feeds.forEach((a, i) => {
      const n = Number(a.to ?? (i === feeds.length - 1 ? laid.length : i + 1));
      const l = laid[Math.min(n, laid.length) - 1]!;
      const goal = n >= laid.length ? 1 : (l.r.y + l.r.h + 4) / PH;
      const dur = a.until !== undefined ? a.until - a.at : 5 * F + (goal - v) * 18 * F;
      v = lerp(v, goal, easeInOut(prog(t, a.at, dur)));
    });
    return Math.round(v * 110) / 110;
  };
  const snip = (t: number) => easeOut(prog(t, acts.at('snip'), 3 * F));
  const o = out(p.t);
  const b = bounds(quad);
  const show = full * o;
  const marks = Object.fromEntries(
    acts.list.filter((a) => a.act === 'mark').map((a) => [Number(a.line), prog(p.t, a.at, 6 * F)]),
  );
  const keep =
    shot.keep ??
    (o > 0.3 && !acts.list.some((a) => a.act === 'feed' && p.t < a.at + 0.3 && p.t >= a.at)
      ? ([b[0], quad[0][1] + full - show, b[2], show] as [number, number, number, number])
      : 'none');
  return (
    <ScreenShot
      p={{...p, shot: {...shot, keep}}}
      look={LAPTOP}
      dim={0.2}
      jolt={{y: 4 * bump(p.t, acts.at('snip'), 0.14)}}
      over={(t) => {
        const v = out(t);
        const moving = Math.abs(out(t + F) - out(t - F)) > 0.001;
        const s = snip(t);
        return (
          <>
            <Cut plate={shot.plate} piece="bare" dim={0.2} />
            <Cut
              plate={shot.plate}
              piece="label"
              dy={full * (1 - v) - 5 * s}
              dx={moving ? 1.6 * Math.sin(t * 190) : 0}
              rot={0.35 * s}
              origin={[(slot[0][0] + slot[1][0]) / 2, slot[0][1]]}
              dim={0.12}
              clipAt={{line: slot, keep: 'above'}}
            >
              <Paper quad={quad} w={PW} h={PH}>
                <PrintList laid={laid} align={x.align ?? 'center'} marks={marks} />
              </Paper>
            </Cut>
            <Glow
              x={led[0]}
              y={led[1]}
              rx={moving ? 50 : 34}
              color="#FFB547"
              alpha={moving ? 0.5 + 0.5 * Math.sin(t * 40) : 0.28}
            />
            <Glow
              x={(slot[0][0] + slot[1][0]) / 2}
              y={slot[0][1]}
              rx={620}
              ry={90}
              color="#FFE3B8"
              alpha={moving ? 0.2 : 0}
            />
          </>
        );
      }}
    />
  );
};
export const printer: ShotDef = {
  use: 'printer',
  does: 'the label printer feeds out a label: the day, a bill with prices or times, a receipt, a queue number. Photograph: printer',
  fields: {
    'lines!':
      'up to 6 lines of print: text, "---" a rule, {"text", "right": "2.0 s", "size": huge|big|mid|small, "code": true}, {"boxes": [1, 10]} ten boxes with the first black',
    align: 'center (usual) or left; a line with "right" uses the whole width',
  },
  acts: {
    feed: {
      does: 'the label comes out up to a line; the first one starts with nothing out',
      sound: 'label_feed@-19',
      args: {to: 'number of that line, rules count; the last feed: all of it'},
      frames: 14,
    },
    mark: {
      does: 'a stroke of highlighter over a line, or over its right end',
      sound: 'glint@-24',
      args: {'line!': 'number of the line'},
      frames: 10,
    },
    snip: {does: 'the label is cut off', sound: 'cutter_snip@-18', args: {}, frames: 6},
  },
  check: (s, plate) => {
    if (!plate.paper.label || !plate.pieces.label) return [`the photograph ${s.plate} is no printer; use "printer"`];
    return badPrint((s.extra as unknown as Extra).lines, 6);
  },
  draw: (p) => <Printer {...p} />,
};
