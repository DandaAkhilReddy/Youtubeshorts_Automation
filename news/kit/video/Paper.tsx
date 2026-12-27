/**
 * Print on blank paper that is in the photograph: our text warped onto the paper's quad and multiplied into it, so the
 * paper's shading, curl and grain show through the ink. `reveal` uncovers it from the bottom edge up, as a label printer does.
 */
import type {CSSProperties, ReactNode} from 'react';
import {splitGold} from '../core/look';
import {BOTH, MONO} from '../ui/fonts';
import {anekWidth, monoWidth} from '../ui/text';
import type {Quad} from '../ui/screen';
import {hash} from '../ui/time';
import {Warp} from './Plate';

export const INK = '#1B1F27';

export const Paper = ({
  quad,
  w = 800,
  h,
  reveal = 1,
  alpha = 0.92,
  style,
  children,
}: {
  quad: Quad;
  /** Canvas px across; the height follows the quad unless given. */ w?: number;
  h?: number;
  reveal?: number;
  alpha?: number;
  style?: CSSProperties;
  children: ReactNode;
}) => {
  const d = (a: number, b: number) => Math.hypot(quad[a]![0] - quad[b]![0], quad[a]![1] - quad[b]![1]);
  const height = h ?? Math.round((w * (d(0, 3) + d(1, 2))) / (d(0, 1) + d(3, 2)));
  return (
    <Warp quad={quad} w={w} h={height} style={{mixBlendMode: 'multiply'}}>
      <div
        data-paper=""
        style={{
          position: 'absolute',
          left: 0,
          top: 0,
          width: w,
          height,
          opacity: alpha,
          color: INK,
          fontFamily: BOTH,
          clipPath: reveal < 1 ? `inset(0 0 ${(1 - reveal) * 100}% 0)` : undefined,
          ...style,
        }}
      >
        {children}
      </div>
    </Warp>
  );
};

/** One line of print, centred at (x, y) on the paper's canvas and never wider than `max`. */
export const Line = ({
  x,
  y,
  size,
  text,
  max,
  mono = false,
  weight = 800,
  mark = true,
}: {
  x: number;
  y: number;
  size: number;
  text: string;
  max?: number;
  mono?: boolean;
  weight?: 500 | 700 | 800;
  /** Highlight the film's gold value. */ mark?: boolean;
}) => {
  const width = mono ? monoWidth(text, 1000) : anekWidth(text, 1000, weight);
  const s = max ? Math.min(size, (max * 1000) / width) : size;
  return (
    <div
      style={{
        position: 'absolute',
        left: x,
        top: y,
        transform: 'translate(-50%, -50%)',
        fontFamily: mono ? MONO : BOTH,
        fontSize: s,
        fontWeight: weight === 800 && mono ? 700 : weight,
        lineHeight: 1,
        whiteSpace: 'pre',
      }}
    >
      {mark ? splitGold(text).map((part, i) => (i % 2 ? <Marker key={i} size={s} text={part} /> : part)) : text}
    </div>
  );
};

/** The gold value under a stroke of highlighter: a little wider than the digits, its ends uneven. */
const Marker = ({size, text}: {size: number; text: string}) => (
  <span style={{position: 'relative'}}>
    <span
      style={{
        position: 'absolute',
        left: -size * 0.12,
        right: -size * 0.12,
        top: -size * 0.06,
        bottom: -size * 0.04,
        background: 'rgba(255,214,10,.75)',
        clipPath: `polygon(${2 + 3 * hash(1)}% 6%, 97% 0, 100% 42%, 98% 96%, ${3 + 2 * hash(2)}% 100%, 0 55%)`,
      }}
    />
    <span style={{position: 'relative'}}>{text}</span>
  </span>
);
