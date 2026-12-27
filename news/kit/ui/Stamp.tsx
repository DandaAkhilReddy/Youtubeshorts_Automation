/** A rubber stamp's verdict, slammed on: uneven ink, a little turned. For paper on a screen; `p` 0..1 is its landing. */
import {SANS} from './fonts';
import {anekWidth} from './text';
import {easeOut, lerp} from './time';

export const Stamp = ({
  text,
  color,
  w,
  h,
  rot = -5,
  p = 1,
  id = 'stamp',
}: {
  text: string;
  color: string;
  w: number;
  h: number;
  rot?: number;
  p?: number;
  id?: string;
}) => {
  if (p <= 0) return null;
  const size = Math.min(h * 0.62, ((w - h * 0.5) / Math.max(1, anekWidth(text, 1000, 800))) * 1000);
  return (
    <svg
      width={w}
      height={h}
      viewBox={`0 0 ${w} ${h}`}
      style={{
        display: 'block',
        overflow: 'visible',
        opacity: Math.min(1, p * 2),
        transform: `rotate(${rot}deg) scale(${lerp(1.7, 1, easeOut(p))})`,
        transformOrigin: '50% 50%',
      }}
    >
      <defs>
        <filter id={id} x="-5%" y="-10%" width="110%" height="120%">
          <feTurbulence type="fractalNoise" baseFrequency="0.55" numOctaves="2" seed="7" result="n" />
          <feColorMatrix
            in="n"
            type="matrix"
            values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 -2.2 1.85"
            result="holes"
          />
          <feComposite in="SourceGraphic" in2="holes" operator="in" />
        </filter>
      </defs>
      <g filter={`url(#${id})`}>
        <rect
          x={h * 0.06}
          y={h * 0.06}
          width={w - h * 0.12}
          height={h * 0.88}
          rx={h * 0.14}
          fill="none"
          stroke={color}
          strokeWidth={h * 0.075}
        />
        <text
          x={w / 2}
          y={h * 0.53}
          textAnchor="middle"
          dominantBaseline="central"
          fontFamily={SANS}
          fontSize={size}
          fontWeight="800"
          fill={color}
        >
          {text}
        </text>
      </g>
    </svg>
  );
};
