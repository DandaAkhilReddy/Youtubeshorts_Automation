/**
 * What the drawn boards share (clock, timebar, wave, bits, cipher, keys, suspects, guess, pay, comments ...): one canvas
 * that is 590 wide on a phone and 1200 wide on a laptop or a monitor, its light or dark ground, tones, a padlock, and
 * the rule for "the last ones wait": n things and k actions bring the last k of them, in order.
 */
import type {CSSProperties, ReactNode} from 'react';
import {PAST} from '../core/acts';
import {clockParts, splitGold} from '../core/look';
import type {Acts} from '../core/types';
import {BOTH} from '../ui/fonts';
import {AppMark, StatusGlyphs} from '../ui/icons';
import {withGold} from '../ui/parts';
import {anekWidth, type Weight} from '../ui/text';
import {lerp, type Rect} from '../ui/time';
import {C} from '../ui/tokens';

export const TONES = {
  violet: '#8B6CF6',
  cyan: '#2FBBD0',
  amber: '#F2A33A',
  green: '#2FA873',
  red: '#E2505B',
  grey: '#7C8AA6',
} as const;
export type Tone = keyof typeof TONES;
export const toneOf = (v: unknown, or: Tone = 'violet'): string => TONES[v as Tone] ?? TONES[or];
export const LIGHT = {
  ground: 'linear-gradient(180deg, #F3F5FA 0%, #DFE5F0 100%)',
  card: C.card as string,
  ink: C.ink as string,
  sub: C.sub as string,
  line: '#C9D2E2',
  soft: '#E3E8F2',
};
export const DARK = {
  ground: 'radial-gradient(ellipse 90% 80% at 50% 38%, #18233A 0%, #0E1522 100%)',
  card: '#1B2740',
  ink: '#F2F5FC',
  sub: '#A9B7D2',
  line: '#33425F',
  soft: '#25324C',
};
export type Look = typeof LIGHT;

export const board = (w: number, h: number) => {
  const tall = w < h;
  const W = tall ? 590 : 1200;
  return {W, H: (h * W) / w, k: w / W, tall};
};
/** On a laptop a light board is a page of an app: a bar with its mark, name and clock, the board under it. */
export const APP_BAR = 92;
export type Framed = {dark?: boolean; name?: string};
export const appBoard = (d: Framed, w: number, h: number) => {
  const b = board(w, h);
  const y0 = b.tall || d.dark ? 0 : APP_BAR;
  return {...b, H: b.H - y0, y0};
};
export const down = (y0: number, r: Rect): Rect => ({...r, y: r.y + y0});
/** The bar, and the board's own px under it. */
export const AppPage = ({d, y0, children}: {d: Framed; y0: number; children: ReactNode}) => {
  if (!y0) return <>{children}</>;
  const [date, time] = clockParts();
  const name = d.name ?? 'Shop Assistant';
  return (
    <>
      <div style={{position: 'absolute', left: 0, top: y0, width: '100%', height: `calc(100% - ${y0}px)`}}>
        {children}
      </div>
      <div
        style={{
          position: 'absolute',
          left: 0,
          top: 0,
          width: 1200,
          height: y0,
          boxSizing: 'border-box',
          background: C.card,
          borderBottom: `2px solid ${C.line}`,
        }}
      >
        <div style={{position: 'absolute', left: 50, top: (y0 - 58) / 2}}>
          <AppMark size={58} id="page" />
        </div>
        <div
          style={{
            position: 'absolute',
            left: 124,
            top: 0,
            height: y0,
            display: 'flex',
            alignItems: 'center',
            fontSize: 50,
            fontWeight: 700,
          }}
        >
          {name}
        </div>
        <div
          style={{
            position: 'absolute',
            right: 56,
            top: 0,
            height: y0,
            display: 'flex',
            alignItems: 'center',
            fontSize: 42,
            fontWeight: 500,
            color: C.sub,
          }}
        >
          {date} {time}
        </div>
      </div>
    </>
  );
};
/** A pale line where words will come. */
export const Ghost = ({x, y, w, h}: {x: number; y: number; w: number; h: number}) => (
  <div
    style={{
      position: 'absolute',
      left: x,
      top: y,
      width: w,
      height: h,
      borderRadius: h / 2,
      background: '#D3DBE8',
      opacity: 0.75,
    }}
  />
);
export const up = (k: number, r: Rect): Rect => ({x: r.x * k, y: r.y * k, w: r.w * k, h: r.h * k});
/** When thing i of n is brought by the actions called `act`: the last ones wait, the others are there. */
export const comes = (acts: Acts, act: string, i: number, n: number): number => {
  const list = acts.list.filter((a) => a.act === act);
  return list[i - (n - list.length)]?.at ?? PAST;
};
/** Width of a text with its gold value on a chip. */
export const goldWidth = (s: string, size: number, weight: Weight = 800) =>
  splitGold(s).reduce((w, p, i) => w + anekWidth(p, size, weight) + (i % 2 ? 0.3 * size : 0), 0);
export const fit = (s: string, room: number, max: number, weight: Weight = 800) =>
  Math.min(max, (room / Math.max(1, goldWidth(s, 100, weight))) * 100);
/** Lines of a text so that each fits `room` at `size`; "\n" breaks too. */
export const wrap = (text: string, room: number, size: number, weight: Weight = 800): string[] =>
  text.split('\n').flatMap((p) =>
    p.split(' ').reduce<string[]>((l, w) => {
      const last = l[l.length - 1];
      if (last !== undefined && goldWidth(`${last} ${w}`, size, weight) <= room) l[l.length - 1] = `${last} ${w}`;
      else l.push(w);
      return l;
    }, []),
  );
/** The largest type (to `max`) at which a text fits a box in at most `lines` lines. */
export const block = (
  text: string,
  w: number,
  h: number,
  max: number,
  lines = 3,
  weight: Weight = 800,
): {size: number; lines: string[]} => {
  for (let size = max; size > 24; size -= 2) {
    const l = wrap(text, w, size, weight);
    if (l.length <= lines && l.length * size * 1.14 <= h && l.every((x) => goldWidth(x, size, weight) <= w))
      return {size, lines: l};
  }
  return {size: 24, lines: wrap(text, w, 24, weight)};
};

export const Sheet = ({
  w,
  h,
  look,
  ground,
  children,
}: {
  w: number;
  h: number;
  look: Look;
  ground?: string;
  children: ReactNode;
}) => {
  const {W, H, k} = board(w, h);
  return (
    <div style={{position: 'relative', width: w, height: h, overflow: 'hidden'}}>
      <div
        style={{
          position: 'absolute',
          left: 0,
          top: 0,
          width: W,
          height: H,
          transform: `scale(${k})`,
          transformOrigin: '0 0',
          background: ground ?? look.ground,
          fontFamily: BOTH,
          color: look.ink,
          whiteSpace: 'pre',
          overflow: 'hidden',
        }}
      >
        {children}
      </div>
    </div>
  );
};
/** A phone's status bar; nothing on a laptop. */
export const Status = ({tall, color}: {tall: boolean; color: string}) =>
  tall ? (
    <>
      <div style={{position: 'absolute', left: 44, top: 22, fontSize: 34, fontWeight: 700, color}}>
        {clockParts()[1]}
      </div>
      <div style={{position: 'absolute', right: 40, top: 28}}>
        <StatusGlyphs color={color} />
      </div>
    </>
  ) : null;
/** Text of one or more lines, placed by its box: `x` is its left edge, middle or right edge. */
export const Text = ({
  x,
  y,
  size,
  text,
  color,
  align = 'left',
  weight = 800,
  style,
}: {
  x: number;
  y: number;
  size: number;
  text: string | string[];
  color?: string;
  align?: 'left' | 'center' | 'right';
  weight?: number;
  style?: CSSProperties;
}) => (
  <div
    style={{
      position: 'absolute',
      left: x,
      top: y,
      fontSize: size,
      fontWeight: weight,
      lineHeight: 1.14,
      color,
      textAlign: align,
      transform: align === 'left' ? undefined : `translateX(${align === 'center' ? -50 : -100}%)`,
      ...style,
    }}
  >
    {[text].flat().map((l, i) => (
      <div key={i}>{withGold(l)}</div>
    ))}
  </div>
);
export const Card = ({
  r,
  look,
  radius = 26,
  border,
  style,
  children,
}: {
  r: Rect;
  look: Look;
  radius?: number;
  border?: string;
  style?: CSSProperties;
  children?: ReactNode;
}) => (
  <div
    style={{
      position: 'absolute',
      left: r.x,
      top: r.y,
      width: r.w,
      height: r.h,
      boxSizing: 'border-box',
      borderRadius: radius,
      background: look.card,
      border: `4px solid ${border ?? look.line}`,
      boxShadow: '0 10px 24px rgba(14,21,34,.16)',
      ...style,
    }}
  >
    {children}
  </div>
);
/** A padlock; `open` 0..1 lifts and turns its shackle. */
export const Padlock = ({
  size,
  color,
  open = 0,
  style,
}: {
  size: number;
  color: string;
  open?: number;
  style?: CSSProperties;
}) => (
  <svg width={size} height={size} viewBox="0 0 64 64" style={{display: 'block', overflow: 'visible', ...style}}>
    <path
      d="M19 31V21a13 13 0 0 1 26 0v10"
      fill="none"
      stroke={color}
      strokeWidth="7"
      strokeLinecap="round"
      transform={`translate(0 ${lerp(0, -5, open)}) rotate(${lerp(0, 24, open)} 45 31)`}
    />
    <rect x="11" y="29" width="42" height="31" rx="7" fill={color} />
    <circle cx="32" cy="42" r="4.500" fill="rgba(10,14,22,.55)" />
    <path d="M32 44v7" stroke="rgba(10,14,22,.55)" strokeWidth="4" strokeLinecap="round" />
  </svg>
);
export const KeyIcon = ({size, color}: {size: number; color: string}) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 64 64"
    fill="none"
    stroke={color}
    strokeWidth="7"
    strokeLinecap="round"
    strokeLinejoin="round"
    style={{display: 'block'}}
  >
    <circle cx="20" cy="32" r="12" />
    <path d="M32 32h26M58 32v11M46 32v9" />
  </svg>
);
