/** Small shared pieces: the gold value, the caret, the waiting dots and the pointer. */
import {Fragment, type CSSProperties, type ReactNode} from 'react';
import {splitGold} from '../core/look';
import {C} from './tokens';
import {caretOn, frameOf} from './time';

/** The film's one gold value on its chip: the only gold thing on any screen. `size` is the font size around it. */
export const Gold = ({children, style}: {children: ReactNode; style?: CSSProperties}) => (
  <span
    style={{
      display: 'inline-block',
      background: C.gold,
      color: C.ink,
      borderRadius: '0.2em',
      padding: '0 0.14em',
      margin: '0 0.01em',
      fontWeight: 700,
      lineHeight: 1.08,
      ...style,
    }}
  >
    {children}
  </span>
);

/** A text with every gold value of the film on its chip. */
export const withGold = (text: string, style?: CSSProperties): ReactNode =>
  splitGold(text).map((part, i) =>
    i % 2 ? (
      <Gold key={i} style={style}>
        {part}
      </Gold>
    ) : (
      <Fragment key={i}>{part}</Fragment>
    ),
  );

export const Caret = ({
  t,
  height,
  color = C.violet,
  width = 4,
  blink = true,
}: {
  t: number;
  height: number;
  color?: string;
  width?: number;
  blink?: boolean;
}) => (
  <span
    style={{
      display: 'inline-block',
      width,
      height,
      marginLeft: 3,
      verticalAlign: 'middle',
      borderRadius: 2,
      background: color,
      opacity: !blink || caretOn(t) ? 1 : 0,
    }}
  />
);

/** Three dots that lift in turn while an answer is on its way. */
export const Dots = ({t, size = 18, color = C.faint}: {t: number; size?: number; color?: string}) => {
  const f = frameOf(t);
  return (
    <div style={{display: 'flex', gap: size * 0.7, alignItems: 'center', height: size * 2}}>
      {[0, 1, 2].map((i) => {
        const p = (((f - i * 4) % 18) + 18) % 18;
        const up = p < 9 ? Math.sin((Math.PI * p) / 9) : 0;
        return (
          <span
            key={i}
            style={{
              width: size,
              height: size,
              borderRadius: size,
              background: color,
              opacity: 0.45 + 0.55 * up,
              transform: `translateY(${-up * size * 0.55}px)`,
            }}
          />
        );
      })}
    </div>
  );
};

/** A mouse pointer drawn in the canvas: an arrow, or an I-beam over a text field. The hot spot is (x, y). */
export const Pointer = ({
  x,
  y,
  kind = 'arrow',
  scale = 1,
}: {
  x: number;
  y: number;
  kind?: 'arrow' | 'ibeam';
  scale?: number;
}) => (
  <svg
    width={60}
    height={70}
    viewBox="0 0 60 70"
    style={{
      position: 'absolute',
      left: x - 10,
      top: y - 8,
      overflow: 'visible',
      transform: `scale(${scale})`,
      transformOrigin: '10px 8px',
      filter: 'drop-shadow(0 3px 4px rgba(14,21,34,.35))',
    }}
  >
    {kind === 'arrow' ? (
      <path
        d="M10 8l0 40 10.5-9.5 7 16 8-3.5-7-15.5 13.5-.5z"
        fill={C.paper}
        stroke={C.stroke}
        strokeWidth="3"
        strokeLinejoin="round"
      />
    ) : (
      <path
        d="M0-14q10 0 10 7v28q0 7-10 7M20-14q-10 0-10 7v28q0 7 10 7M4 7h12"
        transform="translate(0 8)"
        fill="none"
        stroke={C.ink}
        strokeWidth="3.5"
        strokeLinecap="round"
      />
    )}
  </svg>
);
