/**
 * The presenter in a room, not in front of the film. "split": the picture above, a soft dark seam, below it the presenter. "alone":
 * they fill the screen, with a big line above their head. Both are whole from their first frame to their last. The room is a
 * picture file that is out of focus already (render/behind.py), their pictures have the room's light (render/fit.py).
 */
import {Img, staticFile} from 'remotion';
import {pillOf} from '../core/captions';
import type {PlannedBig, PlannedMoment} from '../core/types';
import {BIG, EYES, FORM, H, JUMP, PRESENTER, PLACE, ROW, SEAM, THEN, UPPER, W} from '../core/zones';
import {TELUGU} from '../ui/fonts';
import {SERIF} from '../ui/serif';
import {exactText} from '../ui/text';
import {clamp, easeInOut, easeOut, prog} from '../ui/time';
import {C} from '../ui/tokens';
import type {Hosts} from './Host';
import {Lit} from './Lit';
import {FULL} from './Stage';

export type Rooms = Record<string, {file: string; /** Where its lamp is. */ lamp: 'left' | 'right'}>;
type P = {
  f: number;
  moment: PlannedMoment;
  host?: Hosts[string];
  room?: Rooms[string];
  /** false: only the room (--nohost). */ figure: boolean;
};

/** How much nearer the camera has come: slowly over the whole moment, and at once at the word that counts. */
const push = ({f, moment}: P): number => {
  const slow = (0.045 * (f - moment.from)) / Math.max(60, moment.frames);
  const jump = moment.big ? 0.06 * easeOut(prog(f, moment.big.hit - 1, 3)) : 0;
  return 1 + slow + jump;
};
const splitPush = ({f, moment}: P): number =>
  FORM
    ? (moment.near ?? 1) * (1 + (JUMP.drift * (f - moment.from)) / Math.max(60, moment.frames))
    : 1 + (0.03 * (f - moment.from)) / Math.max(60, moment.frames);
/** A "split" film: the height of their eyes. The camera jumps nearer about this point, room and all, like a cut-in of the same take. */
const eyes = (canvas = 1290): number => PLACE.split.head + EYES * canvas * PLACE.split.k;

/** The room behind them: further away, so it comes nearer more slowly. */
export const Behind = (p: P) => {
  const split = p.moment.style === 'split';
  const cutIn = split && FORM;
  const k = cutIn ? splitPush(p) : 1 + ((split ? splitPush(p) : push(p)) - 1) * 0.5;
  const top = split ? SEAM - (UPPER ? 12 : 40) : 0;
  const fade = `linear-gradient(180deg, transparent 0, #000 ${UPPER ? 40 : 130}px)`;
  // where the picture above begins to go dark, and where it is gone: with "upper" it keeps its light down to the seam
  const dark = UPPER ? [-70, -20, 4, 28] : [-150, -70, 0, 60];
  const [a, b, c, d] = dark.map((x) => SEAM + x);
  return (
    <>
      {/* the picture above goes dark towards the seam */}
      {split && (
        <div
          style={{
            ...FULL,
            background: `linear-gradient(180deg, rgba(5,7,11,0) ${a}px, rgba(5,7,11,.55) ${b}px, rgba(5,7,11,.94) ${c}px, #05070B ${d}px)`,
          }}
        />
      )}
      <div
        style={{
          position: 'absolute',
          left: 0,
          top,
          width: W,
          height: H - top,
          overflow: 'hidden',
          ...(split ? {maskImage: fade, WebkitMaskImage: fade} : {}),
        }}
      >
        {p.room && (
          <Img
            src={staticFile(p.room.file)}
            style={{
              position: 'absolute',
              left: 0,
              top: 0,
              width: W,
              height: H - top,
              objectFit: 'cover',
              transform: `scale(${(split ? 1 : 1.01) * k})`,
              transformOrigin: cutIn ? `50% ${eyes() - top}px` : '50% 40%',
            }}
          />
        )}
      </div>
    </>
  );
};

/** The presenter, their hair beginning at `head`, `k` stage px per px of their canvas; it grows from the top of the head, so that they never come nearer to what is written above. */
const Person = ({p, k, head, s}: {p: P; k: number; head: number; s: number}) => {
  const {f, moment, host: h, room} = p;
  if (!p.figure) return null;
  const n = String(h ? clamp(f - moment.from + h.offset, 0, h.frames - 1) : 0).padStart(4, '0');
  const [cw, ch] = h?.canvas ?? [1200, 1290];
  const at = h?.head ?? {top: 0.01, mid: 0.434};
  const left = W / 2 - at.mid * cw * k;
  const top = head - at.top * ch * k;
  // the shadow (and the grey figure) are drawn for the layer's place on the whole stage
  const r = k / PRESENTER.k;
  const layer = (dx: number, dy: number) => ({
    ...FULL,
    transformOrigin: '0 0',
    transform: `translate(${left - PRESENTER.left * r + dx}px, ${top - PRESENTER.top * r + dy}px) scale(${r})`,
  });
  const away = room?.lamp === 'right' ? -1 : 1;
  // "upper": they come up from below, without a swing (nearly there after four pictures: their first word has to be seen), and go down
  // again before the picture takes the whole screen
  const up = moment.rise ? (1 - prog(f, moment.from - 1, 12)) ** 5 : 0;
  const down = moment.sink ? prog(f, moment.to - 8, 8) ** 2 : 0;
  const lift = up || down ? `translateY(${Math.round(760 * (up + down))}px) ` : '';
  return (
    <div style={{...FULL, transform: `${lift}scale(${s})`, transformOrigin: `${W / 2}px ${FORM ? eyes() : head}px`}}>
      <Img
        src={staticFile(h ? `${h.dir}/shadow/${moment.id}/s-${n}.webp` : 'presenter/figure-shadow.webp')}
        style={layer(26 * away * r, 12 * r)}
      />
      {h?.live ? (
        <Lit
          src={`${h.dir}/host/${moment.id}/f-${n}.webp`}
          lamp={room?.lamp ?? 'left'}
          share={h.live}
          box={{left, top, width: cw * k, height: ch * k}}
        />
      ) : h ? (
        <Img
          src={staticFile(`${h.dir}/${h.fit ? 'fit' : 'host'}/${moment.id}/f-${n}.webp`)}
          style={{position: 'absolute', left, top, width: cw * k, height: ch * k}}
        />
      ) : (
        <Img src={staticFile('presenter/figure.webp')} style={{...layer(0, 0), width: W}} />
      )}
    </div>
  );
};

export const Split = (p: P) => (
  <>
    <Person p={p} {...PLACE.split} s={splitPush(p)} />
    <div
      style={{...FULL, background: `linear-gradient(180deg, rgba(5,7,11,0) ${H - 420}px, rgba(5,7,11,.5) ${H}px)`}}
    />
  </>
);
export const Alone = (p: P) => (
  <>
    {/* behind the big line the room is a little darker */}
    <div
      style={{
        ...FULL,
        background: 'linear-gradient(180deg, rgba(5,7,11,.3) 0, rgba(5,7,11,.2) 420px, rgba(5,7,11,0) 760px)',
      }}
    />
    <Person p={p} k={PLACE.alone.k * (p.moment.near ?? 1)} head={PLACE.alone.head} s={push(p)} />
    <div
      style={{
        ...FULL,
        background: `linear-gradient(180deg, rgba(5,7,11,0) ${H * 0.62}px, rgba(5,7,11,.44) ${H * 0.76}px, rgba(5,7,11,.82) ${H}px)`,
      }}
    />
  </>
);

const FACE = {
  fontFamily: `${SERIF}, ${TELUGU}`,
  fontWeight: 700,
  whiteSpace: 'pre',
  ...exactText,
  textShadow: '0 3px 6px rgba(4,6,10,.55), 0 6px 34px rgba(4,6,10,.7)',
} as const;
/** The spoken words, large above the head; each comes with the voice, at the place it keeps. */
export const BigLine = ({f, big}: {f: number; big: PlannedBig}) => {
  const {rows, size, then} = big;
  // Telugu joins letters below the line: such a last row stands higher, so its tails stay clear of the hair (English: 0)
  const lift = Math.max(0, pillOf((rows[rows.length - 1] ?? []).map((w) => w.text)).down - 0.24) * size;
  const comes = (frame: number) => ({
    opacity: prog(f, frame - 2, 3),
    transform: `translateY(${22 * (1 - easeOut(prog(f, frame - 2, 5)))}px)`,
  });
  return (
    <>
      <div
        data-big
        style={{
          ...FACE,
          position: 'absolute',
          left: 0,
          top: BIG[3] - rows.length * size * ROW - lift,
          width: W,
          fontSize: size,
          lineHeight: ROW,
          color: C.paper,
        }}
      >
        {rows.map((row, i) => (
          <div key={i} style={{display: 'flex', justifyContent: 'center'}}>
            {row.map((w, j) => (
              <span key={j}>
                {j > 0 && ' '}
                <span style={{display: 'inline-block', ...comes(w.frame), ...(w.yellow ? {color: C.gold} : {})}}>
                  <span
                    style={{
                      display: 'inline-block',
                      transform: w.yellow
                        ? `scale(${1 + Math.min(0.14, 0.42 / w.text.length) * (1 - easeInOut(prog(f, w.frame - 1, 6)))})`
                        : undefined,
                    }}
                  >
                    {w.text}
                  </span>
                </span>
              </span>
            ))}
          </div>
        ))}
      </div>
      {/* the shirt is white too */}
      {then && (
        <div
          style={{
            ...FULL,
            background: `radial-gradient(ellipse 430px 150px at 50% ${(THEN[1] + THEN[3]) / 2}px, rgba(5,7,11,.62) 0, rgba(5,7,11,.4) 50%, rgba(5,7,11,0) 100%)`,
            opacity: prog(f, then.frame - 3, 5),
          }}
        />
      )}
      {then && f >= then.frame - 2 && (
        <div
          data-then
          style={{
            ...FACE,
            position: 'absolute',
            left: THEN[0],
            width: THEN[2] - THEN[0],
            top: (THEN[1] + THEN[3]) / 2 - 55,
            textAlign: 'center',
            fontSize: 96,
            lineHeight: '110px',
            color: C.paper,
            ...comes(then.frame),
          }}
        >
          {then.text}
        </div>
      )}
    </>
  );
};
