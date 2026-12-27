/** A highlighter pen: strokes under a text, drawn by a hand. Edges uneven, the same every time; the letters lie over it and stay readable. */
import {clamp, hash} from './time';

export type Box = {x: number; y: number; w: number; h: number};
export const YELLOW = '#FFDD26';
/** One stroke over `box` (its px), `p` 0..1 of its way: where the pen is now is its slanted, darker end. */
export const MarkerStroke = ({
  box: {x, y, w, h},
  p,
  seed = 1,
  color = YELLOW,
  alpha = 1,
}: {
  box: Box;
  p: number;
  seed?: number;
  color?: string;
  alpha?: number;
}) => {
  if (p <= 0) return null;
  const over = h * 0.13;
  const [x0, x1] = [-over, -over + (w + 2 * over) * clamp(p)];
  const steps = Math.max(2, Math.round((w + 2 * over) / (h * 0.8)));
  const jag = (k: number, side: number) => (hash(seed * 31 + k, side) - 0.5) * h * 0.085;
  const xs = Array.from({length: steps + 1}, (_, k) => -over + ((w + 2 * over) * k) / steps).filter(
    (v) => v < x1 - h * 0.1,
  );
  // the pen rises a little along its way, as a hand does
  const lean = (v: number) =>
    -h * 0.035 * Math.sin((Math.PI * (v + over)) / (w + 2 * over)) - (0.02 * h * v) / Math.max(1, w);
  const top = [
    ...xs.map((v, k) => [v + (k ? 0 : h * 0.1), h * 0.05 + jag(k, 1) + lean(v)]),
    [x1 + h * 0.07, h * 0.04 + jag(77, 1) + lean(x1)],
  ];
  const low = [
    [x1 - h * 0.05, h * 0.99 + jag(77, 2) + lean(x1)],
    ...xs.map((v, k) => [v - (k ? 0 : h * 0.03), h * 0.98 + jag(k, 2) + lean(v)]).reverse(),
  ];
  const curve = (q: number[][]) =>
    q
      .slice(1)
      .map((b, i) => {
        const a = q[i]!;
        return `Q${a[0]!.toFixed(1)} ${a[1]!.toFixed(1)} ${((a[0]! + b[0]!) / 2).toFixed(1)} ${((a[1]! + b[1]!) / 2).toFixed(1)}`;
      })
      .join('') + `L${q[q.length - 1]!.map((v) => v.toFixed(1)).join(' ')}`;
  const d = `M${top[0]!.map((v) => v.toFixed(1)).join(' ')}${curve(top)}L${low[0]!.map((v) => v.toFixed(1)).join(' ')}${curve(low)}Z`;
  return (
    <svg
      width={w}
      height={h}
      viewBox={`0 0 ${w} ${h}`}
      style={{position: 'absolute', left: x, top: y, overflow: 'visible', opacity: alpha, pointerEvents: 'none'}}
    >
      <path d={d} fill={color} />
      {/* the felt tip leaves its streaks: more ink along the lower edge, less in one line higher up */}
      <path
        d={`M${x0 + h * 0.1} ${h * 0.86}L${x1 - h * 0.03} ${h * 0.84 + lean(x1)}`}
        stroke="#F2B800"
        strokeOpacity={0.34}
        strokeWidth={h * 0.13}
        fill="none"
      />
      <path
        d={`M${x0 + h * 0.2} ${h * 0.3}L${x1 - h * 0.02} ${h * 0.27 + lean(x1)}`}
        stroke="#FFF3A8"
        strokeOpacity={0.5}
        strokeWidth={h * 0.07}
        fill="none"
      />
      {p < 1 && (
        <path
          d={`M${x1 + h * 0.03} ${h * 0.08}L${x1 - h * 0.08} ${h * 0.95}`}
          stroke="#EFB400"
          strokeOpacity={0.55}
          strokeWidth={h * 0.1}
          fill="none"
        />
      )}
    </svg>
  );
};

/** A ring drawn round something with a pen: once round and a little over its own beginning. */
export const PenRing = ({
  box: {x, y, w, h},
  p,
  color = '#D2333F',
  width = 9,
}: {
  box: Box;
  p: number;
  color?: string;
  width?: number;
}) => {
  if (p <= 0) return null;
  const [rx, ry] = [w / 2 + h * 0.42, h * 0.86];
  const n = 60;
  const turn = 2 * Math.PI * 1.1;
  const pts = Array.from({length: n + 1}, (_, i) => {
    const a = -2.5 + (turn * i) / n;
    const r = 1 + 0.045 * Math.sin(2 * a + 0.6) + 0.07 * (i / n - 0.5);
    return [w / 2 + rx * r * Math.cos(a), h / 2 + ry * r * Math.sin(a) + 0.05 * h * Math.sin(a * 0.5)];
  });
  const d = pts.map((q, i) => `${i ? 'L' : 'M'}${q[0]!.toFixed(1)} ${q[1]!.toFixed(1)}`).join('');
  return (
    <svg
      width={w}
      height={h}
      viewBox={`0 0 ${w} ${h}`}
      style={{position: 'absolute', left: x, top: y, overflow: 'visible', pointerEvents: 'none'}}
    >
      <path
        d={d}
        pathLength={1}
        fill="none"
        stroke={color}
        strokeWidth={width}
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeDasharray="1 2"
        strokeDashoffset={1 - clamp(p)}
        opacity={0.92}
      />
    </svg>
  );
};
