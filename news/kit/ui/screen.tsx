/** Putting a UI canvas on a photographed screen (from the realism notes), and the glass over it. */
import {clamp, easeInOut, lerp, type Pt} from './time';

export type Quad = [Pt, Pt, Pt, Pt];

/**
 * Maps a w x h canvas onto the quad TL, TR, BR, BL (parent px). `css` goes on the canvas with
 * transformOrigin '0 0'; `at` gives where a canvas point lands (to start effects exactly on the glass).
 */
export function onQuad(w: number, h: number, q: Quad): {css: string; at: (x: number, y: number) => Pt} {
  const src: Pt[] = [
    [0, 0],
    [w, 0],
    [w, h],
    [0, h],
  ];
  const M: number[][] = [];
  src.forEach(([x, y], i) => {
    const [u, v] = q[i]!;
    M.push([x, y, 1, 0, 0, 0, -u * x, -u * y, u], [0, 0, 0, x, y, 1, -v * x, -v * y, v]);
  });
  for (let c = 0; c < 8; c++) {
    let p = c;
    for (let r = c + 1; r < 8; r++) if (Math.abs(M[r]![c]!) > Math.abs(M[p]![c]!)) p = r;
    [M[c], M[p]] = [M[p]!, M[c]!];
    for (let r = 0; r < 8; r++) {
      if (r === c) continue;
      const k = M[r]![c]! / M[c]![c]!;
      for (let j = c; j < 9; j++) M[r]![j] = M[r]![j]! - k * M[c]![j]!;
    }
  }
  const [a, b, c, d, e, f, g, i] = M.map((row, n) => row[8]! / row[n]!) as [
    number,
    number,
    number,
    number,
    number,
    number,
    number,
    number,
  ];
  return {
    css: `matrix3d(${a},${d},0,${g},${b},${e},0,${i},0,0,1,0,${c},${f},0,1)`,
    at: (x, y) => [(a * x + b * y + c) / (g * x + i * y + 1), (d * x + e * y + f) / (g * x + i * y + 1)],
  };
}

/** The quad pushed outward by `px`, so the canvas runs under the plate's edge and no seam can show. */
export const grow = (q: Quad, px: number): Quad => {
  const cx = (q[0][0] + q[1][0] + q[2][0] + q[3][0]) / 4;
  const cy = (q[0][1] + q[1][1] + q[2][1] + q[3][1]) / 4;
  return q.map(([x, y]) => {
    const k = 1 + px / Math.hypot(x - cx, y - cy);
    return [cx + (x - cx) * k, cy + (y - cy) * k];
  }) as Quad;
};

/** A window lifting off the glass: 86% of the size, `up` px higher, its top edge 6% narrower. */
export const liftQuad = (
  q: Quad,
  p: number,
  {scale = 0.86, up = 90, narrow = 0.06}: {scale?: number; up?: number; narrow?: number} = {},
): Quad => {
  const e = easeInOut(clamp(p));
  const cx = (q[0][0] + q[1][0] + q[2][0] + q[3][0]) / 4;
  const cy = (q[0][1] + q[1][1] + q[2][1] + q[3][1]) / 4;
  const lifted = q.map(([x, y]) => [cx + (x - cx) * scale, cy + (y - cy) * scale - up] as Pt) as Quad;
  const inset = ((lifted[1][0] - lifted[0][0]) * narrow) / 2;
  lifted[0] = [lifted[0][0] + inset, lifted[0][1]];
  lifted[1] = [lifted[1][0] - inset, lifted[1][1]];
  return q.map(([x, y], i) => [lerp(x, lifted[i]![0], e), lerp(y, lifted[i]![1], e)]) as Quad;
};

/**
 * What makes a flat UI read as a screen in a room: the panel is a little dimmer than paper white, the lamp and the
 * window lie on the glass as two soft lights, a faint band of reflection drifts across, and the edges fall off.
 * `dim` 0..1 is how much the room takes off the panel's white; `lamp` 0..1 how strongly the room shows on the glass.
 */
export const Glass = ({
  shift = 0,
  width,
  height,
  dim = 0.1,
  lamp = 1,
}: {
  shift?: number;
  width: number;
  height: number;
  dim?: number;
  lamp?: number;
}) => (
  <div style={{position: 'absolute', left: 0, top: 0, width, height, overflow: 'hidden', pointerEvents: 'none'}}>
    {dim > 0 && (
      <div
        style={{
          position: 'absolute',
          left: 0,
          top: 0,
          width,
          height,
          background: `rgb(${Math.round(255 * (1 - dim))},${Math.round(255 * (1 - dim * 0.96))},${Math.round(255 * (1 - dim * 0.82))})`,
          mixBlendMode: 'multiply',
        }}
      />
    )}
    {lamp > 0 && (
      <>
        <div
          style={{
            position: 'absolute',
            left: 0,
            top: 0,
            width,
            height,
            background: `radial-gradient(ellipse 62% 85% at 4% 12%, rgba(255,206,150,${0.13 * lamp}) 0%, rgba(255,206,150,0) 70%)`,
            mixBlendMode: 'screen',
          }}
        />
        <div
          style={{
            position: 'absolute',
            left: 0,
            top: 0,
            width,
            height,
            background: `linear-gradient(104deg, rgba(190,212,255,0) 58%, rgba(190,212,255,${0.09 * lamp}) 100%)`,
            mixBlendMode: 'screen',
          }}
        />
      </>
    )}
    <div
      style={{
        position: 'absolute',
        left: -width + shift,
        top: 0,
        width: width * 3,
        height,
        background:
          'linear-gradient(115deg, transparent 44%, rgba(255,255,255,.07) 49%, rgba(255,255,255,.02) 53%, transparent 57%)',
      }}
    />
    <div style={{position: 'absolute', left: 0, top: 0, width, height, boxShadow: 'inset 0 0 46px rgba(0,0,0,.26)'}} />
  </div>
);
