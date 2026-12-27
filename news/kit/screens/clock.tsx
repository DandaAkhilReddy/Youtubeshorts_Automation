/** A stopwatch: counts up or down on a ring, stops, runs over a limit. On a phone upright, on a laptop with its words beside it. */
import type {Acts, ScreenDef} from '../core/types';
import {WIDE} from '../core/zones';
import {ArrowUp} from '../ui/icons';
import {withGold} from '../ui/parts';
import {bump, clamp, lerp, prog, type Pt} from '../ui/time';
import {C} from '../ui/tokens';
import {block, board, DARK, fit, LIGHT, Sheet, Status, Text, toneOf, up} from './board';

export type ClockData = {
  app: 'clock';
  to: number;
  from?: number;
  unit?: string;
  decimals?: number;
  full?: number;
  title?: string;
  note?: string;
  tone?: string;
  light?: boolean;
};
const span = (d: ClockData, acts: Acts): [number, number] => {
  const a = acts.get('run');
  return a ? [a.at, a.until ?? a.at + Math.min(2.4, Math.abs(d.to - (d.from ?? 0)))] : [-1000, -999];
};
const place = (w: number, h: number) => {
  const b = board(w, h);
  const R = b.tall ? 226 : b.H * 0.36;
  const at: Pt = b.tall ? [b.W / 2, 590] : [b.W - R - 90, b.H * 0.5];
  return {...b, R, at};
};
const draw: ScreenDef<ClockData>['draw'] = ({t, w, h, data, acts}) => {
  const {W, H, tall, R, at} = place(w, h);
  const look = data.light ? LIGHT : DARK;
  const from = data.from ?? 0;
  const [a, b] = span(data, acts);
  const v = lerp(from, data.to, prog(t, a, b - a));
  const going = t >= a && t < b;
  const alarm = acts.get('alarm');
  const late = alarm !== undefined && t >= alarm.at;
  const full = data.full ?? (Math.max(Math.abs(from), Math.abs(data.to)) || 1);
  const color = late ? toneOf('red') : going ? toneOf(data.tone, 'cyan') : t < a ? look.sub : look.ink;
  const around = 2 * Math.PI * R;
  const pulse =
    0.5 * bump(t, b, 0.25) * (a > -900 ? 1 : 0) +
    bump(t, acts.at('pulse'), 0.4) +
    (late ? 0.6 * bump(t, alarm!.at, 0.3) : 0);
  const text = v.toFixed(data.decimals ?? 1);
  const size = Math.min(R * 0.98, (R * 1.62) / (0.56 * text.length));
  const shake = late ? 9 * Math.exp(-9 * (t - alarm!.at)) * Math.sin((t - alarm!.at) * 75) : 0;
  const p = clamp(v / full);
  const head: Pt = [at[0] + R * Math.sin(2 * Math.PI * p), at[1] - R * Math.cos(2 * Math.PI * p)];
  const title = data.title
    ? tall
      ? {size: fit(data.title, W - 70, 88), lines: [data.title]}
      : block(data.title, at[0] - R - 130, 300, 116)
    : null;
  const under = late ? String(alarm!.text ?? 'timeout') : (data.unit ?? 'seconds');
  return (
    <Sheet w={w} h={h} look={look}>
      <Status tall={tall} color={look.sub} />
      {title && (
        <Text
          x={tall ? W / 2 : 70}
          y={tall ? 170 : H * 0.5 - (title.lines.length * title.size * 1.14 + (data.note ? 80 : 0)) / 2}
          align={tall ? 'center' : 'left'}
          size={title.size}
          text={title.lines}
        />
      )}
      {data.note && (
        <Text
          x={tall ? W / 2 : 70}
          y={tall ? at[1] + R + 56 : H * 0.5 + ((title?.lines.length ?? 0) * (title?.size ?? 0) * 1.14) / 2 - 20}
          align={tall ? 'center' : 'left'}
          size={fit(data.note, tall ? W - 80 : at[0] - R - 130, 54, 700)}
          weight={700}
          color={look.sub}
          text={data.note}
        />
      )}
      <div
        style={{
          position: 'absolute',
          left: 0,
          top: 0,
          width: W,
          height: H,
          transform: `translateX(${shake}px) scale(${1 + 0.05 * pulse})`,
          transformOrigin: `${at[0]}px ${at[1]}px`,
        }}
      >
        <svg width={W} height={H} style={{position: 'absolute', left: 0, top: 0}}>
          {Array.from({length: 60}, (_, i) => {
            const s = Math.sin((i * Math.PI) / 30);
            const c = Math.cos((i * Math.PI) / 30);
            const r0 = R - (i % 5 ? 34 : 44);
            return (
              <line
                key={i}
                x1={at[0] + s * r0}
                y1={at[1] - c * r0}
                x2={at[0] + s * (R - 24)}
                y2={at[1] - c * (R - 24)}
                stroke={i / 60 <= p && p > 0 ? color : look.line}
                strokeWidth={i % 5 ? 3 : 6}
                strokeLinecap="round"
                opacity={0.8}
              />
            );
          })}
          <circle cx={at[0]} cy={at[1]} r={R} fill="none" stroke={look.soft} strokeWidth="24" />
          {p > 0.002 && (
            <circle
              cx={at[0]}
              cy={at[1]}
              r={R}
              fill="none"
              stroke={color}
              strokeWidth="24"
              strokeLinecap="round"
              strokeDasharray={`${around * p} ${around * 2}`}
              transform={`rotate(-90 ${at[0]} ${at[1]})`}
            />
          )}
          {going && (
            <>
              <circle cx={head[0]} cy={head[1]} r="30" fill={color} opacity="0.3" />
              <circle cx={head[0]} cy={head[1]} r="11" fill={C.paper} />
            </>
          )}
        </svg>
        <div
          style={{
            position: 'absolute',
            left: at[0] - R,
            top: at[1] - R * 0.62,
            width: 2 * R,
            height: R * 0.98,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            fontSize: size,
            fontWeight: 800,
            fontVariantNumeric: 'tabular-nums',
            color: late ? color : look.ink,
          }}
        >
          {text}
        </div>
        <div
          style={{
            position: 'absolute',
            left: at[0] - R,
            top: at[1] + R * 0.3,
            width: 2 * R,
            textAlign: 'center',
            fontSize: fit(under, R * 1.3, R * 0.27),
            fontWeight: late ? 800 : 700,
            lineHeight: 1.1,
            color: late ? color : look.sub,
          }}
        >
          {withGold(under)}
        </div>
      </div>
      {tall && !data.note && H > 1030 && !WIDE && (
        <div
          style={{
            position: 'absolute',
            left: W / 2 - 74,
            top: 900,
            width: 148,
            height: 148,
            borderRadius: 74,
            background: going ? C.danger : look.soft,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            transform: `scale(${1 - 0.1 * bump(t, b - 0.04, 0.2)})`,
          }}
        >
          {going || t >= b ? (
            <span style={{width: 52, height: 52, borderRadius: 10, background: C.paper, opacity: going ? 1 : 0.5}} />
          ) : (
            <ArrowUp size={70} color={look.ink} style={{transform: 'rotate(90deg)'}} />
          )}
        </div>
      )}
    </Sheet>
  );
};
export const clock: ScreenDef<ClockData> = {
  app: 'clock',
  does: 'a stopwatch or a countdown, on a phone, a laptop or a monitor',
  fields: {
    'to!': 'the number it ends at',
    from: 'the number it begins at (0)',
    unit: 'word under it ("seconds")',
    decimals: 'digits after the point (1)',
    full: 'the number that fills the ring',
    title: 'words over it (beside it on a laptop)',
    note: 'a small line',
    tone: 'cyan, violet, amber, green, red',
    light: 'true: a white ground',
  },
  acts: {
    run: {
      does: 'it runs from "from" to "to"; "until" the cue it stops at',
      sound: 'stopwatch_click@-20',
      args: {},
      frames: 12,
    },
    alarm: {
      does: 'the limit is reached: red, with a word',
      sound: 'wrong_buzz@-20',
      args: {text: 'the word under the number ("timeout")'},
      frames: 10,
    },
    pulse: {does: 'the number beats once', sound: 'ui_pulse@-24', args: {}},
  },
  check: (d) => (typeof d.to !== 'number' ? ['"to" is a number'] : []),
  line: () => 'ring',
  parts: ({w, h, data}) => {
    const {R, at, k, W, H, tall} = place(w, h);
    return {
      ring: up(k, {x: at[0] - R - 14, y: at[1] - R - 14, w: 2 * R + 28, h: 2 * R + 28}),
      all: up(
        k,
        tall
          ? {
              x: 20,
              y: data.title ? 160 : at[1] - R - 20,
              w: W - 40,
              h: at[1] + R + 20 - (data.title ? 160 : at[1] - R - 20),
            }
          : {x: 50, y: at[1] - R - 20, w: W - 100, h: Math.min(H, 2 * R + 40)},
      ),
    };
  },
  draw,
};
