/** Photographed pieces that move (with their shadow, clip and exposure), light and dark laid on a photo. Plate px. */
import type {CSSProperties, ReactNode} from 'react';
import {Img, staticFile} from 'remotion';
import type {Quad} from '../ui/screen';
import type {Pt} from '../ui/time';
import {Glow, Warp} from './Plate';
import {grown, plateOf} from './plates';

/** A piece of a plate at an offset from where the photograph has it (plate px); a whole second picture is a piece too. */
export const Cut = ({
  plate,
  piece,
  dx = 0,
  dy = 0,
  rot = 0,
  scale = 1,
  origin = [0, 0],
  opacity = 1,
  dim = 0,
  blend,
  clipAt,
  outline,
  children,
}: {
  plate: string;
  piece: string;
  dx?: number;
  dy?: number;
  rot?: number;
  scale?: number;
  origin?: Pt;
  opacity?: number;
  dim?: number;
  blend?: 'multiply';
  /** Nothing of the piece shows below (or, 'below', above) the line through these two points: a slot, a phone's edge. */ clipAt?: {
    line: [Pt, Pt];
    keep: 'above' | 'below';
  };
  /** Or the outline of what shows (plate px). */ outline?: Pt[];
  children?: ReactNode;
}) => {
  const e = plateOf(plate);
  const p = e.pieces[piece];
  if (!p) throw new Error(`plate ${plate} has no piece "${piece}"`);
  const [w, h] = e.size;
  const g = grown(p.file, p.box);
  const [x, y, bw, bh] = g.box;
  const full: CSSProperties = {position: 'absolute', left: 0, top: 0, width: w, height: h};
  const clip = outline
    ? `polygon(${outline.map(([a, b]) => `${a}px ${b}px`).join(', ')})`
    : clipAt &&
      (() => {
        const [[x0, y0], [x1, y1]] = clipAt.line;
        const at = (xx: number) => y0 + ((y1 - y0) * (xx - x0)) / (x1 - x0);
        const far = clipAt.keep === 'above' ? -600 : h + 1200;
        return `polygon(-600px ${at(-600)}px, ${w + 600}px ${at(w + 600)}px, ${w + 600}px ${far}px, -600px ${far}px)`;
      })();
  return (
    <div style={{...full, clipPath: clip, mixBlendMode: blend, opacity}}>
      <div
        style={{
          ...full,
          transformOrigin: `${origin[0]}px ${origin[1]}px`,
          transform: `translate(${dx}px, ${dy}px) rotate(${rot}deg) scale(${scale})`,
        }}
      >
        <Img
          src={staticFile(g.file)}
          style={{
            position: 'absolute',
            left: x,
            top: y,
            width: bw,
            height: bh,
            filter: dim ? `brightness(${1 - dim})` : undefined,
          }}
        />
        {children}
      </div>
    </div>
  );
};

/** A soft patch of dark on the photo: a lamp that is not on yet. */
export const Shade = ({x, y, rx, ry = rx, alpha}: {x: number; y: number; rx: number; ry?: number; alpha: number}) =>
  alpha <= 0.002 ? null : (
    <div
      style={{
        position: 'absolute',
        left: x - rx,
        top: y - ry,
        width: 2 * rx,
        height: 2 * ry,
        background: 'radial-gradient(ellipse at 50% 50%, #06080C 0%, #06080C 45%, transparent 70%)',
        opacity: alpha,
      }}
    />
  );

/** Paper that is in shadow: its quad and a soft edge round it, multiplied down. */
export const Dull = ({quad, alpha}: {quad: Quad; alpha: number}) =>
  alpha <= 0.002 ? null : (
    <Warp
      quad={quad}
      w={100}
      h={200}
      style={{
        overflow: 'visible',
        background: '#3A3531',
        boxShadow: '0 0 14px 14px #3A3531',
        opacity: alpha,
        mixBlendMode: 'multiply',
      }}
    />
  );

/** A small lamp on a device: core and halo. */
export const Lamp = ({
  x,
  y,
  r = 9,
  color,
  alpha = 1,
}: {
  x: number;
  y: number;
  r?: number;
  color: string;
  alpha?: number;
}) => (
  <>
    <Glow x={x} y={y} rx={r * 7} color={color} alpha={0.6 * alpha} />
    <Glow x={x} y={y} rx={r * 1.7} color={color} alpha={alpha} />
    <Glow x={x} y={y} rx={r} color="#FFFFFF" alpha={0.9 * alpha} />
  </>
);

/** Light running inside a photographed cable: it brightens the cable along its path, no drawn line. */
export const CableLight = ({at, tone, r = 90, alpha = 1}: {at: Pt; tone: string; r?: number; alpha?: number}) => (
  <>
    <Glow x={at[0]} y={at[1]} rx={r * 1.9} color={tone} alpha={0.5 * alpha} />
    <Glow x={at[0]} y={at[1]} rx={r * 0.55} color={tone} alpha={0.9 * alpha} />
    <Glow x={at[0]} y={at[1]} rx={r * 0.24} color="#FFFFFF" alpha={alpha} />
  </>
);

/** The right hand of the `hands` photograph, off the trackpad: moved, lifted (its shadow stays behind), over an empty desk. */
export const RightHand = ({plate, dx, dy, lift = 0}: {plate: string; dx: number; dy: number; lift?: number}) =>
  dx === 0 && dy === 0 && lift === 0 ? null : (
    <>
      <Cut plate={plate} piece="bare" />
      <Cut
        plate={plate}
        piece="hand_shadow"
        blend="multiply"
        dx={dx + lift * 0.9}
        dy={dy + lift * 0.9}
        opacity={1 - Math.min(0.5, lift / 40)}
      />
      <Cut plate={plate} piece="hand_right" dx={dx} dy={dy - lift} />
    </>
  );
