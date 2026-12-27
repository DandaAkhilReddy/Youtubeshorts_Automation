/**
 * Lettering that belongs to the photographed things: the parcel's shipping label and its ink stamp, label tape on a
 * drawer front, a shelf edge and a chassis, a sign plate on the cage door, a flag on a cable. Each is drawn in plate
 * px on a real surface, lit like its room (never brighter than the photo around it), with a tight contact shadow;
 * none of them pops in or floats.
 */
import type {CSSProperties} from 'react';
import {MONO, SANS} from './fonts';
import {anekWidth} from './text';
import {hash} from './time';

const hexOf = (c: string) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));
/** A paper or tape colour under the room's light: `light` is the room's light as a colour, multiplied in. */
const lit = (base: string, light: string): string => {
  const [b, l] = [hexOf(base), hexOf(light)];
  return `rgb(${b.map((v, i) => Math.round((v * l[i]!) / 255)).join(',')})`;
};

// ---------------------------------------------------------------- the parcel's shipping label

const BARS = Array.from({length: 46}, (_, i) => 2 + Math.floor(hash(i, 42) * 4) * 2);

/**
 * A thermal shipping label, black print only, for the parcel's blank label: transparent, warped onto the label quad
 * and multiplied in, so the paper, its shading and its grain are the photo's own. The top band stays clear for the
 * ink stamp.
 */
export const ShippingLabel = ({
  width = 747,
  height = 650,
  title,
  to = 'A. Customer\n14 Lake Road',
  from = 'YOUR SHOP',
  code = 'SHOP 0042 2112 7',
}: {
  width?: number;
  height?: number;
  /** The sender. */ from?: string;
  /** The digits under the bars. */ code?: string;
  /** The big line, such as an order's number. */ title: string;
  to?: string;
}) => {
  const k = width / 747;
  const ink = '#16181D';
  const rule: CSSProperties = {
    position: 'absolute',
    left: 26 * k,
    width: width - 52 * k,
    height: 3 * k,
    background: ink,
  };
  let x = 0;
  return (
    <div style={{position: 'relative', width, height, fontFamily: SANS, color: ink, opacity: 0.92}}>
      <div
        style={{
          position: 'absolute',
          left: 30 * k,
          top: 34 * k,
          fontFamily: MONO,
          fontSize: 21 * k,
          fontWeight: 700,
          lineHeight: 1.25,
          whiteSpace: 'pre',
        }}
      >{`FROM\n${from}`}</div>
      <div
        style={{
          position: 'absolute',
          right: 30 * k,
          top: 26 * k,
          width: 92 * k,
          height: 70 * k,
          border: `4px solid ${ink}`,
          boxSizing: 'border-box',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          fontFamily: MONO,
          fontSize: 34 * k,
          fontWeight: 700,
        }}
      >
        D2
      </div>
      <div style={{...rule, top: 112 * k}} />
      <div
        style={{position: 'absolute', left: 30 * k, top: 124 * k, fontFamily: MONO, fontSize: 21 * k, fontWeight: 700}}
      >
        SHIP TO
      </div>
      <div
        style={{
          position: 'absolute',
          left: 30 * k,
          top: 150 * k,
          fontSize: 44 * k,
          fontWeight: 700,
          lineHeight: 1.12,
          whiteSpace: 'pre',
        }}
      >
        {to}
      </div>
      <div style={{...rule, top: 262 * k, height: 5 * k}} />
      <div
        style={{
          position: 'absolute',
          left: 0,
          top: 270 * k,
          width,
          height: 170 * k,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          fontSize: Math.min(150 * k, (700 * k) / (0.62 * title.length)),
          fontWeight: 800,
          letterSpacing: 2 * k,
          whiteSpace: 'pre',
          lineHeight: 1,
        }}
      >
        {title}
      </div>
      <div style={{...rule, top: 446 * k, height: 5 * k}} />
      <div
        style={{
          position: 'absolute',
          left: 58 * k,
          top: 470 * k,
          height: 112 * k,
          width: width - 116 * k,
          overflow: 'hidden',
        }}
      >
        {BARS.map((w, i) => {
          const left = x;
          x += (w + 3 + (i % 3)) * 1.62 * k;
          return (
            <span
              key={i}
              style={{position: 'absolute', left, top: 0, width: w * 1.3 * k, height: 112 * k, background: ink}}
            />
          );
        })}
      </div>
      <div
        style={{
          position: 'absolute',
          left: 0,
          top: 590 * k,
          width,
          textAlign: 'center',
          fontFamily: MONO,
          fontSize: 26 * k,
          fontWeight: 700,
          letterSpacing: 4 * k,
        }}
      >
        {code}
      </div>
    </div>
  );
};

/** The ink of a rubber stamp on the label's clear top band: uneven, a little turned, multiplied into the paper. */
export const InkStamp = ({
  width = 470,
  height = 104,
  text = 'SHIPPED  21 DEC',
}: {
  width?: number;
  height?: number;
  text?: string;
}) => (
  <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} style={{display: 'block', overflow: 'visible'}}>
    <defs>
      <filter id="ink" x="-5%" y="-10%" width="110%" height="120%">
        <feTurbulence type="fractalNoise" baseFrequency="0.85" numOctaves="2" seed="42" result="n" />
        <feColorMatrix in="n" type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 -2.4 1.75" result="holes" />
        <feComposite in="SourceGraphic" in2="holes" operator="in" result="worn" />
        <feDisplacementMap in="worn" in2="n" scale="2.5" />
      </filter>
    </defs>
    <g filter="url(#ink)" fill="none" stroke="#0E7A52" transform={`rotate(-3 ${width / 2} ${height / 2})`}>
      <rect x="5" y="5" width={width - 10} height={height - 10} rx="10" strokeWidth="7" />
      <text
        x={width / 2}
        y={height / 2 + 2}
        textAnchor="middle"
        dominantBaseline="central"
        fontFamily={SANS}
        fontSize={height * 0.56}
        fontWeight="800"
        fill="#0E7A52"
        stroke="none"
        style={{letterSpacing: 2}}
      >
        {text}
      </text>
    </g>
  </svg>
);

// ---------------------------------------------------------------- labels on real surfaces

export type RoomLight = {light: string; shadow?: number};

/** The size of a tape's letters: smaller when the words are long, never cut off. */
export const tapeSize = (text: string, w: number, h: number, size = h * 0.62): number =>
  Math.min(size, (w * 0.94) / (0.68 * Math.max(1, text.length)));
/**
 * A strip of label-maker tape, black capitals on white, stuck on a surface of the photo: `light` is the colour of the
 * room's light on that surface, so the tape is as dim and as tinted as what it is stuck to.
 */
export const Tape = ({
  x,
  y,
  w,
  h,
  text,
  light,
  rotate = 0,
  size: own,
}: {
  x: number;
  y: number;
  w: number;
  h: number;
  text: string;
  light: string;
  rotate?: number;
  size?: number;
}) => {
  const size = tapeSize(text, w, h, own);
  return (
    <div
      data-paper=""
      style={{position: 'absolute', left: x, top: y, width: w, height: h, transform: `rotate(${rotate}deg)`}}
    >
      <div
        style={{
          position: 'absolute',
          left: 3,
          top: 5,
          width: w,
          height: h,
          background: 'rgba(0,0,0,.55)',
          borderRadius: 4,
          filter: 'none',
          boxShadow: '0 0 6px 2px rgba(0,0,0,.5)',
        }}
      />
      <div
        style={{
          position: 'absolute',
          left: 0,
          top: 0,
          width: w,
          height: h,
          borderRadius: 3,
          background: `linear-gradient(180deg, ${lit('#F4F4F1', light)} 0%, ${lit('#E3E3DF', light)} 60%, ${lit('#CFCFCA', light)} 100%)`,
          boxShadow: 'inset 0 1px 0 rgba(255,255,255,.35), inset 0 -2px 2px rgba(0,0,0,.18)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          fontFamily: MONO,
          fontSize: size,
          fontWeight: 700,
          letterSpacing: size * 0.08,
          color: lit('#1B1D22', light),
          whiteSpace: 'pre',
          clipPath: 'polygon(0.6% 0, 100% 0, 99.2% 30%, 100% 62%, 99% 100%, 0 100%, 0.8% 55%, 0 22%)',
        }}
      >
        {text}
      </div>
    </div>
  );
};

/** A sign plate on the cage door: brushed metal, engraved black letters, a bolt in each corner. */
export const SignPlate = ({
  x,
  y,
  w,
  h,
  text,
  light,
}: {
  x: number;
  y: number;
  w: number;
  h: number;
  text: string;
  light: string;
}) => (
  <div data-paper="" style={{position: 'absolute', left: x, top: y, width: w, height: h}}>
    <div
      style={{
        position: 'absolute',
        left: 4,
        top: 8,
        width: w,
        height: h,
        borderRadius: 8,
        background: 'rgba(0,0,0,.6)',
        boxShadow: '0 0 10px 4px rgba(0,0,0,.55)',
      }}
    />
    <div
      style={{
        position: 'absolute',
        left: 0,
        top: 0,
        width: w,
        height: h,
        borderRadius: 7,
        background: `linear-gradient(176deg, ${lit('#D9D6CC', light)} 0%, ${lit('#BDBAB0', light)} 48%, ${lit('#A9A69C', light)} 100%)`,
        boxShadow: `inset 0 2px 0 rgba(255,255,255,.3), inset 0 -3px 3px rgba(0,0,0,.25), inset 0 0 0 3px ${lit('#8E8B82', light)}`,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        fontFamily: SANS,
        fontSize: Math.min(h * 0.5, (w * 0.84) / (anekWidth(text, 1, 800) + 0.07 * text.length)),
        fontWeight: 800,
        letterSpacing: h * 0.035,
        color: lit('#16181C', light),
        whiteSpace: 'pre',
        textShadow: '0 1px 0 rgba(255,255,255,.25)',
      }}
    >
      {text}
      {[
        [10, 10],
        [w - 24, 10],
        [10, h - 24],
        [w - 24, h - 24],
      ].map(([bx, by], i) => (
        <span
          key={i}
          style={{
            position: 'absolute',
            left: bx,
            top: by,
            width: 14,
            height: 14,
            borderRadius: 7,
            background: `radial-gradient(circle at 35% 30%, ${lit('#E8E6DE', light)} 0%, ${lit('#77746C', light)} 70%)`,
            boxShadow: '0 1px 2px rgba(0,0,0,.6)',
          }}
        />
      ))}
    </div>
  </div>
);

/** A red flag label wrapped round a cable: the port it should be in is empty. */
export const CableFlag = ({
  x,
  y,
  w = 300,
  h = 86,
  text,
  light,
  rotate = -4,
  side = 'right',
}: {
  x: number;
  y: number;
  w?: number;
  h?: number;
  text: string;
  light: string;
  rotate?: number;
  /** Which side of the cable the flag hangs on. */ side?: 'left' | 'right';
}) => (
  <div
    style={{
      position: 'absolute',
      left: x,
      top: y,
      width: w,
      height: h,
      transform: `rotate(${rotate}deg)`,
      transformOrigin: side === 'right' ? '0 50%' : '100% 50%',
    }}
  >
    <div
      style={{
        position: 'absolute',
        left: 5,
        top: 9,
        width: w,
        height: h,
        borderRadius: 6,
        background: 'rgba(0,0,0,.55)',
        boxShadow: '0 0 10px 3px rgba(0,0,0,.5)',
      }}
    />
    <div
      style={{
        position: 'absolute',
        left: 0,
        top: 0,
        width: w,
        height: h,
        borderRadius: side === 'right' ? '4px 8px 8px 4px' : '8px 4px 4px 8px',
        background: `linear-gradient(180deg, ${lit('#E24A54', light)} 0%, ${lit('#C5353F', light)} 100%)`,
        boxShadow: `inset 0 2px 0 rgba(255,255,255,.22), inset 0 -3px 3px rgba(0,0,0,.25), inset ${side === 'right' ? 10 : -10}px 0 8px -6px rgba(0,0,0,.45)`,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        fontFamily: MONO,
        fontSize: h * 0.42,
        fontWeight: 700,
        letterSpacing: 1,
        color: lit('#FBFBF8', light),
        whiteSpace: 'pre',
      }}
    >
      {text}
    </div>
  </div>
);
