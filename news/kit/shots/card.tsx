/** A hand holds a printed card in front of the laptop: a tool, an ID, a certificate, a scrambled message. Lines light up; another card can come. */
import type {PlannedAct, PlateData, ShotDef, ShotProps} from '../core/types';
import {onQuad} from '../ui/screen';
import {backOut, bump, clamp, easeInOut, easeOut, lerp, prog, type Pt, type Rect} from '../ui/time';
import {anekWidth} from '../ui/text';
import {SANS} from '../ui/fonts';
import {INK, Paper} from '../video/Paper';
import {Cut} from '../video/pieces';
import {LAPTOP, Warp} from '../video/Plate';
import {bounds, paperOf} from '../video/plates';
import {badPrint, layPrint, PrintList, type Laid, type PrintLine} from '../video/print-list';
import {ScreenShot} from '../video/ScreenShot';

const F = 1 / 30;
const [CW, CH] = [800, 593];
const SWAP = 9 * F; // down, and up again with the other card
type Extra = {lines: PrintLine[]; next?: PrintLine[]; align?: 'left' | 'center'};
const rectOf = (l: Laid, align?: string): Rect => {
  if (l.kind !== 'text') return l.r;
  const w = Math.min(l.r.w, l.right ? l.r.w : l.code ? l.text!.length * 0.6 * l.size : anekWidth(l.text!, l.size, 800));
  return {x: align === 'center' ? l.r.x + (l.r.w - w) / 2 : l.r.x, y: l.r.y + l.r.h * 0.04, w, h: l.r.h * 0.92};
};

/** Ink of a rubber stamp: uneven, turned, multiplied in. */
const Ink = ({text, p, tone, signed}: {text: string; p: number; tone: string; signed: boolean}) => {
  const s = Math.min(signed ? 170 : 118, 560 / (anekWidth(text, 1, 800) + 0.7));
  const w = s * (anekWidth(text, 1, 800) + 0.9);
  return (
    <svg
      width={w}
      height={s * 1.5}
      viewBox={`0 0 ${w} ${s * 1.5}`}
      style={{
        position: 'absolute',
        left: (signed ? 430 : 340) - w / 2,
        top: signed ? CH / 2 - s * 0.6 : CH - s * 1.5 - 30,
        overflow: 'visible',
        transform: `rotate(-7deg) scale(${lerp(1.5, 1, p)})`,
        opacity: clamp(p * 1.4),
      }}
    >
      <defs>
        <filter id="card-ink" x="-5%" y="-10%" width="110%" height="120%">
          <feTurbulence type="fractalNoise" baseFrequency="0.8" numOctaves="2" seed="9" result="n" />
          <feColorMatrix
            in="n"
            type="matrix"
            values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 -2.4 1.75"
            result="holes"
          />
          <feComposite in="SourceGraphic" in2="holes" operator="in" />
        </filter>
      </defs>
      <g filter="url(#card-ink)" fill="none" stroke={tone}>
        <rect x="5" y="5" width={w - 10} height={s * 1.5 - 10} rx={s * 0.16} strokeWidth={s * 0.09} />
        <text
          x={w / 2}
          y={s * 0.77}
          textAnchor="middle"
          dominantBaseline="central"
          fontFamily={SANS}
          fontSize={s}
          fontWeight={800}
          fill={tone}
          stroke="none"
        >
          {text}
        </text>
      </g>
    </svg>
  );
};
/** A signature runs over its line under the print, as if a pen wrote it. The same hand every time. */
const SIGN =
  'M8 62C22 20 40 4 46 18S22 76 30 80 70 30 82 34 66 74 78 74 104 40 112 44 100 76 114 72 134 36 142 42 134 78 150 70C170 58 176 18 192 14S182 86 196 82 222 46 232 48 226 76 240 72 258 50 268 54 270 76 286 68 330 40 372 52';
const Signature = ({p, text}: {p: number; text?: string}) => (
  <div style={{position: 'absolute', left: 56, top: CH - 172, width: 600, height: 150}}>
    <div style={{position: 'absolute', left: 0, top: 88, width: 520, height: 4, background: INK, opacity: 0.55}} />
    <svg
      width={400}
      height={100}
      viewBox="0 0 400 100"
      style={{position: 'absolute', left: 30, top: 0, overflow: 'visible'}}
    >
      <path
        d={SIGN}
        pathLength={1}
        fill="none"
        stroke="#1F3A8A"
        strokeWidth={7}
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeDasharray="1 2"
        strokeDashoffset={1 - p}
        opacity={p > 0 ? 1 : 0}
      />
    </svg>
    {text && (
      <div
        style={{
          position: 'absolute',
          left: 0,
          top: 96,
          fontFamily: SANS,
          fontSize: 50,
          lineHeight: 1.1,
          fontWeight: 700,
          color: INK,
          whiteSpace: 'pre',
        }}
      >
        {text}
      </div>
    )}
  </div>
);
const Card = (p: ShotProps) => {
  const {shot, acts} = p;
  const x = shot.extra as unknown as Extra;
  const quad = paperOf(shot.plate, 'card');
  const swap = acts.at('swap');
  const second = (t: number) => Boolean(x.next) && t >= swap;
  const sign = acts.get('sign');
  const laid = (t: number) => layPrint(second(t) ? x.next! : x.lines, CW, CH, {bottom: sign ? 176 : 74});
  const wave = shot.id.length + (shot.from % 7);
  /** Where the hand is: from below at `bring`, down and up at `swap`, away at `away`; never quite still. */
  const hand = (t: number) => {
    const up = acts.has('bring') ? easeOut(prog(t, acts.at('bring') - 4 * F, 10 * F)) : 1;
    const dip = bump(t, swap - SWAP, 2 * SWAP) ** 0.7;
    const off = Math.max(1 - up, dip, easeInOut(prog(t, acts.at('away'), 8 * F)));
    return {
      dx: 4 * Math.sin(2 * Math.PI * 0.31 * t + wave) + 1.6 * Math.sin(2 * Math.PI * 0.83 * t + 2 * wave) + 90 * off,
      dy:
        4 * Math.sin(2 * Math.PI * 0.37 * t + 1.3 * wave) +
        1.5 * Math.sin(2 * Math.PI * 0.97 * t) +
        1150 * off +
        650 * dip +
        7 * bump(t, acts.at('stamp'), 0.16),
      rot: 0.28 * Math.sin(2 * Math.PI * 0.27 * t + 0.7 * wave) + 7 * off,
      origin: [1700, 1900] as Pt,
      off,
    };
  };
  const lights = (t: number): {a: PlannedAct; v: number}[] =>
    acts.list
      .filter((a) => a.act === 'light' && t >= a.at - F && a.at > swap === second(t))
      .map((a, i, all) => ({a, v: prog(t, a.at - F, 3 * F) * (i === all.length - 1 ? 1 : 0.45)}));
  const now = laid(p.t);
  const lit = lights(p.t);
  const at = onQuad(CW, CH, quad).at;
  const last = lit[lit.length - 1];
  // what has to be readable: the lit line, else the print
  const box = (r: Rect): [number, number, number, number] =>
    bounds([at(r.x, r.y), at(r.x + r.w, r.y), at(r.x + r.w, r.y + r.h), at(r.x, r.y + r.h)]);
  const keepLine = last && now[Number(last.a.line) - 1];
  const h = hand(p.t);
  const keep =
    shot.keep ??
    (h.off > 0.03
      ? 'none'
      : box(
          keepLine
            ? rectOf(keepLine, x.align)
            : {
                x: now[0]!.r.x,
                y: now[0]!.r.y,
                w: CW - 2 * now[0]!.r.x,
                h: now[now.length - 1]!.r.y + now[now.length - 1]!.r.h - now[0]!.r.y,
              },
        ));
  const stamp = acts.get('stamp');
  return (
    <ScreenShot
      p={{...p, shot: {...shot, keep}}}
      look={LAPTOP}
      over={(t) => {
        const m = hand(t);
        const rows = laid(t);
        const on = lights(t);
        const shade = 0.5 * (on.length ? Math.max(...on.map((l) => l.v)) : 0);
        return (
          <>
            <Cut plate={shot.plate} piece="bare" />
            <Cut plate={shot.plate} piece="card" dx={m.dx} dy={m.dy} rot={m.rot} origin={m.origin}>
              <Paper quad={quad} w={CW} h={CH}>
                <PrintList laid={rows} align={x.align} />
                {sign && (
                  <Signature
                    p={prog(t, sign.at, sign.until !== undefined ? sign.until - sign.at : 0.6)}
                    text={sign.text as string | undefined}
                  />
                )}
                {stamp && t >= stamp.at - 2 * F && (
                  <Ink
                    text={String(stamp.text)}
                    p={backOut(prog(t, stamp.at - 2 * F, 3 * F))}
                    tone={stamp.tone === 'bad' ? '#B3262F' : '#0E7A52'}
                    signed={Boolean(sign)}
                  />
                )}
              </Paper>
              {shade > 0 && (
                <Warp quad={quad} w={CW} h={CH} style={{mixBlendMode: 'multiply'}}>
                  <div
                    style={{
                      position: 'absolute',
                      left: 0,
                      top: 0,
                      width: CW,
                      height: CH,
                      background: '#9A9184',
                      opacity: shade,
                    }}
                  />
                </Warp>
              )}
              {on.length > 0 && (
                <Warp quad={quad} w={CW} h={CH} style={{mixBlendMode: 'color-dodge'}}>
                  {on.map(({a, v}, i) => {
                    const l = rows[Number(a.line) - 1];
                    if (!l) return null;
                    const r = rectOf(l, x.align);
                    return (
                      <div
                        key={i}
                        style={{
                          position: 'absolute',
                          left: r.x - 26,
                          top: r.y - 8,
                          width: r.w + 52,
                          height: r.h + 16,
                          borderRadius: 40,
                          background: '#6A665E',
                          boxShadow: '0 0 30px 16px #6A665E',
                          opacity: v,
                        }}
                      />
                    );
                  })}
                </Warp>
              )}
            </Cut>
            <Cut plate={shot.plate} piece="thumb" dx={m.dx} dy={m.dy} rot={m.rot} origin={m.origin} />
          </>
        );
      }}
    />
  );
};
const LINES =
  '"---" is a rule, {"text", "size": big|mid|small, "code": true, "right": "2.0 s"} says more; the first line is big';
export const card: ShotDef = {
  use: 'card',
  does: 'a hand holds a printed card over the laptop: a tool, an ID, a certificate, a scrambled message. Photograph: card_hand',
  fields: {
    'lines!': `up to 5 lines of print: text; ${LINES}`,
    next: 'the lines of a second card, for "swap"',
    align: 'left (usual) or center',
  },
  acts: {
    bring: {
      does: 'the hand brings the card up into the picture',
      sound: 'sleeve@-24 + paper_take@-22',
      args: {},
      frames: 10,
    },
    light: {
      does: 'a line stands in the light, the rest in shade',
      sound: 'glint@-25',
      args: {'line!': 'number in the list, from 1; rules count'},
      frames: 10,
    },
    swap: {
      does: 'the hand goes down and comes back with the other card ("next")',
      sound: 'paper_take@-20',
      args: {},
      frames: 12,
    },
    stamp: {
      does: 'a stamp on the card',
      sound: 'stamp_thud@-14',
      args: {'text!': '"SIGNED"', tone: 'good (green, usual) or bad (red)'},
      frames: 10,
    },
    sign: {
      does: 'a pen signs on the line under the print',
      sound: 'paper_tap@-24',
      args: {text: 'small words under the line: "signed by Trusty CA"'},
      frames: 20,
    },
    away: {does: 'the hand takes the card away', sound: 'sleeve@-24', args: {}, frames: 8},
  },
  crop: 'screen',
  check: (s, plate: PlateData) => {
    const x = s.extra as unknown as Extra;
    if (!plate.paper.card || !plate.pieces.card)
      return [`the photograph ${s.plate} has no hand with a card; use card_hand`];
    return [
      ...badPrint(x.lines, 5),
      ...(x.next ? badPrint(x.next, 5) : []),
      ...(s.acts.some((a) => a.act === 'swap') && !x.next
        ? ['"swap" needs the lines of the other card in "next"']
        : []),
      ...s.acts
        .filter(
          (a) =>
            a.act === 'light' &&
            !(Number(a.line) >= 1 && Number(a.line) <= Math.max(x.lines?.length ?? 0, x.next?.length ?? 0)),
        )
        .map((a) => `"light": there is no line ${String(a.line)}`),
    ];
  },
  draw: (p) => <Card {...p} />,
};
