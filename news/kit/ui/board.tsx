/** The page of our own server software: dark, a head with a name, everything in px of a 960 wide canvas (540 on an upright phone). */
import type {CSSProperties, ReactNode} from 'react';
import {MONO, SANS} from './fonts';
import {fitSize} from './text';
import {C} from './tokens';
import type {Rect} from './time';

export const DIM = '#A3B0CB';
export const TEXT = '#E6EEFB';
export const TONE_OF: Record<string, string> = {
  cyan: '#7FE6F2',
  violet: '#B49CFF',
  amber: '#FFC56B',
  green: '#4FD6A4',
  red: '#FF6B73',
  white: TEXT,
};
/** Size of the page in its own px, and canvas px per page px. */
export const pageOf = (w: number, h: number, own?: number): {W: number; H: number; k: number; tall: boolean} => {
  const tall = h > w * 1.1;
  const W = own ?? (tall ? 540 : 960);
  return {W, H: (h * W) / w, k: w / W, tall};
};
export const HEAD = 88;
/** Under the camera's hole and the clock on a phone. */
export const headTop = (tall: boolean) => (tall ? 64 : 0);
export const onCanvas = (r: Rect, k: number): Rect => ({x: r.x * k, y: r.y * k, w: r.w * k, h: r.h * k});

export const Page = ({
  w,
  h,
  W: own,
  title,
  right,
  tone = 'cyan',
  icon,
  tint,
  children,
}: {
  w: number;
  h: number;
  /** Width of the page in its own px: smaller is larger type. */ W?: number;
  title: string;
  right?: string;
  tone?: string;
  icon?: ReactNode;
  /** A wash over the page: colour with its alpha. */ tint?: string;
  children?: ReactNode;
}) => {
  const {W, H, k, tall} = pageOf(w, h, own);
  const color = TONE_OF[tone] ?? tone;
  const room = W - (icon ? 124 : 60) - (right && !tall ? right.length * 0.6 * 34 + 24 : 0);
  return (
    <div style={{position: 'relative', width: w, height: h, overflow: 'hidden', background: C.off}}>
      <div
        style={{
          position: 'absolute',
          left: 0,
          top: 0,
          width: W,
          height: H,
          transform: `scale(${k})`,
          transformOrigin: '0 0',
          background: 'radial-gradient(ellipse 90% 100% at 50% 30%, #16213A 0%, #0E1522 100%)',
          fontFamily: SANS,
          color: TEXT,
          whiteSpace: 'pre',
        }}
      >
        <div
          style={{
            position: 'absolute',
            left: 0,
            top: headTop(tall),
            width: W,
            height: HEAD,
            borderBottom: `2px solid ${C.monitorLine}`,
            boxSizing: 'border-box',
          }}
        >
          <div
            style={{
              position: 'absolute',
              left: 28,
              top: 0,
              height: HEAD - 2,
              display: 'flex',
              alignItems: 'center',
              gap: 16,
              color,
            }}
          >
            {icon}
            <span style={{fontSize: fitSize([title], room, tall ? 44 : 56, 800), fontWeight: 800, letterSpacing: 0.5}}>
              {title}
            </span>
          </div>
          {right && !tall && (
            <div
              style={{
                position: 'absolute',
                right: 28,
                top: 0,
                height: HEAD - 2,
                display: 'flex',
                alignItems: 'center',
                fontFamily: MONO,
                fontSize: 34,
                color: DIM,
              }}
            >
              {right}
            </div>
          )}
        </div>
        {children}
        {tint && <div style={{position: 'absolute', left: 0, top: 0, width: W, height: H, background: tint}} />}
      </div>
    </div>
  );
};
/** A panel on the page. */
export const Card = ({
  r,
  border = '#2C3A57',
  glow = 0,
  glowColor = 'rgba(127,230,242,.5)',
  bg = '#1C2A44',
  radius = 22,
  style,
  children,
}: {
  r: Rect;
  border?: string;
  glow?: number;
  glowColor?: string;
  bg?: string;
  radius?: number;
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
      background: bg,
      border: `2px solid ${border}`,
      boxShadow: glow > 0.01 ? `0 0 ${46 * glow}px ${glowColor}` : undefined,
      ...style,
    }}
  >
    {children}
  </div>
);
/** Our own padlock: `open` 0..1 lifts and turns the shackle. */
export const Padlock = ({size, color, open = 0}: {size: number; color: string; open?: number}) => (
  <svg width={size} height={size} viewBox="0 0 64 64" style={{display: 'block', flex: 'none', overflow: 'visible'}}>
    <path
      d="M18 30V20a14 14 0 0 1 28 0v10"
      fill="none"
      stroke={color}
      strokeWidth="7"
      strokeLinecap="round"
      transform={`translate(0 ${-7 * open}) rotate(${26 * open} 46 30)`}
    />
    <rect x="9" y="28" width="46" height="32" rx="8" fill={color} />
    <circle cx="32" cy="41" r="5" fill="#0E1522" />
    <path d="M32 43v8" stroke="#0E1522" strokeWidth="5" strokeLinecap="round" />
  </svg>
);
export const KeyMark = ({size, color}: {size: number; color: string}) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 64 64"
    fill="none"
    stroke={color}
    strokeWidth="7"
    strokeLinecap="round"
    strokeLinejoin="round"
    style={{display: 'block', flex: 'none'}}
  >
    <circle cx="19" cy="32" r="12" />
    <path d="M31 32h27v11M46 32v9" />
  </svg>
);
