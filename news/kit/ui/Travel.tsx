/**
 * The thing that travels: a point of light with a short trail and a frosted chip carrying its text. All in the
 * coordinates of whatever it is drawn over (frame or plate px); it lights what it passes (use screen blending).
 */
import {MONO, SANS} from './fonts';
import {withGold} from './parts';
import {clamp, frameOf, hash, lerp, type Pt} from './time';
import {C} from './tokens';

export type ChipTone = 'violet' | 'cyan' | 'green' | 'amber' | 'neutral';
export const TONE: Record<ChipTone, string> = {
  violet: C.model,
  cyan: C.server,
  green: C.success,
  amber: C.database,
  neutral: C.monitorText,
};

/** The chip on its own (also what lifts off a bubble or docks into a monitor). */
export const DataChip = ({
  text,
  tone = 'violet',
  size = 40,
  mono = true,
  opacity = 1,
  scale = 1,
}: {
  text: string;
  tone?: ChipTone;
  size?: number;
  mono?: boolean;
  opacity?: number;
  scale?: number;
}) => (
  <div
    style={{
      display: 'inline-block',
      padding: `${size * 0.22}px ${size * 0.6}px`,
      borderRadius: size * 1.2,
      background: 'rgba(14,21,34,.92)',
      border: `4px solid ${TONE[tone]}`,
      color: C.paper,
      fontFamily: mono ? MONO : SANS,
      fontSize: size,
      fontWeight: 700,
      whiteSpace: 'pre',
      lineHeight: 1.3,
      opacity,
      transform: `scale(${scale})`,
      boxShadow: `0 0 ${size * 0.7}px ${TONE[tone]}88, 0 10px 24px rgba(0,0,0,.35)`,
    }}
  >
    {withGold(text)}
  </div>
);

/**
 * The one gold thing that travels: lit. It lifts off a screen and rides in a packet's chip,
 * so the viewer follows one object from place to place.
 */
export const GoldValue = ({
  text,
  x,
  y,
  size,
  rot = 0,
  glow = 1,
  opacity = 1,
}: {
  text: string;
  x: number;
  y: number;
  size: number;
  rot?: number;
  glow?: number;
  opacity?: number;
}) =>
  opacity <= 0 ? null : (
    <div style={{position: 'absolute', left: x, top: y, transform: `translate(-50%, -50%) rotate(${rot}deg)`, opacity}}>
      <div
        style={{
          fontFamily: SANS,
          fontSize: size,
          fontWeight: 800,
          lineHeight: 1.1,
          padding: `0 ${size * 0.17}px`,
          borderRadius: size * 0.2,
          background: C.gold,
          color: C.ink,
          whiteSpace: 'pre',
          boxShadow: `0 0 ${size * 0.95 * glow}px rgba(255,214,10,${0.7 * glow}), 0 0 ${size * 0.3 * glow}px rgba(255,240,170,${0.9 * glow}), 0 ${size * 0.12}px ${size * 0.3}px rgba(0,0,0,.45)`,
        }}
      >
        {text}
      </div>
    </div>
  );

const catmull = (a: number, b: number, c: number, d: number, u: number) =>
  0.5 * (2 * b + (-a + c) * u + (2 * a - 5 * b + 4 * c - d) * u * u + (-a + 3 * b - 3 * c + d) * u * u * u);

/** The point at share `p` (by length) of a smooth path through `points`; two points and `arc` make a bow upward. */
export const pointAlong = (points: Pt[], p: number, arc = 0): Pt => {
  const samples: Pt[] = [];
  if (points.length === 2) {
    const [a, b] = points as [Pt, Pt];
    const c: Pt = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2 - 2 * arc];
    for (let i = 0; i <= 80; i++) {
      const u = i / 80;
      samples.push([
        lerp(lerp(a[0], c[0], u), lerp(c[0], b[0], u), u),
        lerp(lerp(a[1], c[1], u), lerp(c[1], b[1], u), u),
      ]);
    }
  } else {
    for (let s = 0; s < points.length - 1; s++) {
      const [p0, p1, p2, p3] = [
        points[Math.max(0, s - 1)]!,
        points[s]!,
        points[s + 1]!,
        points[Math.min(points.length - 1, s + 2)]!,
      ];
      for (let i = 0; i <= 30; i++)
        samples.push([catmull(p0[0], p1[0], p2[0], p3[0], i / 30), catmull(p0[1], p1[1], p2[1], p3[1], i / 30)]);
    }
  }
  const lengths = [0];
  for (let i = 1; i < samples.length; i++)
    lengths.push(
      lengths[i - 1]! + Math.hypot(samples[i]![0] - samples[i - 1]![0], samples[i]![1] - samples[i - 1]![1]),
    );
  const want = clamp(p) * lengths[lengths.length - 1]!;
  let i = 1;
  while (i < samples.length - 1 && lengths[i]! < want) i++;
  const span = lengths[i]! - lengths[i - 1]! || 1;
  const u = clamp((want - lengths[i - 1]!) / span);
  return [lerp(samples[i - 1]![0], samples[i]![0], u), lerp(samples[i - 1]![1], samples[i]![1], u)];
};

export type PacketProps = {
  path: Pt[];
  progress: number;
  tone?: ChipTone;
  arc?: number;
  chip?: string;
  /** Offset of the chip's centre from the point of light. */
  chipAt?: Pt;
  chipSize?: number;
  /** false for a sentence, such as the question itself. */
  chipMono?: boolean;
  scale?: number;
  opacity?: number;
  width?: number;
  height?: number;
  id?: string;
};

export const Packet = ({
  path,
  progress,
  tone = 'violet',
  arc = 0,
  chip,
  chipAt = [0, -74],
  chipSize = 40,
  chipMono = true,
  scale = 1,
  opacity = 1,
  width = 1080,
  height = 1920,
  id = 'packet',
}: PacketProps) => {
  if (opacity <= 0) return null;
  const color = TONE[tone];
  const head = pointAlong(path, progress, arc);
  const trail = Array.from({length: 12}, (_, i) => ({i, at: progress - (i + 1) * 0.018})).filter((s) => s.at > 0);
  return (
    <div style={{position: 'absolute', left: 0, top: 0, width, height, opacity, pointerEvents: 'none'}}>
      <svg
        width={width}
        height={height}
        style={{position: 'absolute', left: 0, top: 0, overflow: 'visible', mixBlendMode: 'screen'}}
      >
        <defs>
          <radialGradient id={`${id}-glow`}>
            <stop offset="0" stopColor={color} stopOpacity="0.85" />
            <stop offset="0.35" stopColor={color} stopOpacity="0.32" />
            <stop offset="1" stopColor={color} stopOpacity="0" />
          </radialGradient>
        </defs>
        <circle cx={head[0]} cy={head[1]} r={86 * scale} fill={`url(#${id}-glow)`} />
        {trail.map(({i, at}) => {
          const [x, y] = pointAlong(path, at, arc);
          return (
            <circle key={i} cx={x} cy={y} r={(12 - i * 0.75) * scale} fill={color} opacity={0.75 * (1 - i / 12)} />
          );
        })}
        <circle cx={head[0]} cy={head[1]} r={17 * scale} fill={color} opacity="0.7" />
        <circle cx={head[0]} cy={head[1]} r={8 * scale} fill={C.paper} />
      </svg>
      {chip && (
        <div
          style={{
            position: 'absolute',
            left: head[0] + chipAt[0],
            top: head[1] + chipAt[1],
            transform: `translate(-50%, -50%) scale(${scale})`,
          }}
        >
          <DataChip text={chip} tone={tone} size={chipSize} mono={chipMono} />
        </div>
      )}
    </div>
  );
};

/** A pulse running along a cable traced on a photo: `d` is the path, progress 0..1. */
export const CablePulse = ({
  d,
  progress,
  tone = 'cyan',
  width = 1080,
  height = 1920,
}: {
  d: string;
  progress: number;
  tone?: ChipTone;
  width?: number;
  height?: number;
}) => {
  if (progress <= 0 || progress >= 1.09) return null;
  const color = TONE[tone];
  return (
    <svg
      width={width}
      height={height}
      style={{position: 'absolute', left: 0, top: 0, overflow: 'visible', mixBlendMode: 'screen'}}
    >
      {[
        [22, 0.18, color],
        [10, 0.45, color],
        [4, 1, C.paper],
      ].map(([w, o, stroke], i) => (
        <path
          key={i}
          d={d}
          fill="none"
          stroke={stroke as string}
          strokeOpacity={o as number}
          strokeWidth={w as number}
          strokeLinecap="round"
          pathLength={1000}
          strokeDasharray="90 2000"
          strokeDashoffset={90 - progress * 1000}
        />
      ))}
    </svg>
  );
};

export type Led = {x: number; y: number; color?: string};

/**
 * Server, router and cage lights on a photo (plate px): a 4 px core in a 14 px halo, screen blended. Each is on by
 * chance for 3 frames at a time (`duty` 0.15 idle, 0.75 busy); those within `radius` of `hot` (a packet) are lit.
 */
export const Leds = ({
  t,
  points,
  duty = 0.15,
  hot,
  radius = 110,
  width = 1080,
  height = 1920,
}: {
  t: number;
  points: Led[];
  duty?: number;
  hot?: Pt;
  radius?: number;
  width?: number;
  height?: number;
}) => (
  <svg
    width={width}
    height={height}
    style={{position: 'absolute', left: 0, top: 0, overflow: 'visible', mixBlendMode: 'screen', pointerEvents: 'none'}}
  >
    {points.map((p, i) => {
      const near = hot ? clamp(1 - Math.hypot(p.x - hot[0], p.y - hot[1]) / radius) : 0;
      if (near === 0 && hash(i, Math.floor(frameOf(t) / 3)) >= duty) return null;
      const color = p.color ?? C.server;
      return (
        <g key={i}>
          <circle cx={p.x} cy={p.y} r={7 + 6 * near} fill={color} opacity={0.32 + 0.2 * near} />
          <circle cx={p.x} cy={p.y} r={2} fill={color} />
          <circle cx={p.x} cy={p.y} r={1} fill={C.paper} opacity={0.8} />
        </g>
      );
    })}
  </svg>
);
