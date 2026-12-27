/**
 * A radio wave on an instrument: a plain wave first, then its height and its timing carry bits, two in every beat
 * (first bit: taller, second bit: later). Simplified from real radio, which uses more steps of the same two things.
 */
import type {Acts, ScreenDef} from '../core/types';
import {MONO} from '../ui/fonts';
import {clamp, easeInOut, frameOf, hash, lerp, prog, bump, type Rect} from '../ui/time';
import {board, DARK, fit, Sheet, Status, Text, toneOf, up} from './board';

export type WaveData = {
  app: 'wave';
  bits?: string;
  title?: string;
  note?: string;
  view?: 'plain' | 'height' | 'timing' | 'both';
};
const pairs = (d: WaveData): string[] => (d.bits ?? '10 01 11 00').replaceAll(/[^01]/g, '').match(/.{2}/g) ?? ['10'];
const CYCLES = 2;
const layout = (d: WaveData, w: number, h: number) => {
  const b = board(w, h);
  const n = b.tall ? Math.min(3, pairs(d).length) : Math.min(5, pairs(d).length);
  const x = b.tall ? 24 : 50;
  const y = d.title ? (b.tall ? 230 : 150) : b.tall ? 120 : 50;
  const foot = b.tall ? Math.min(b.H - 60, 1010) : b.H - 46;
  const chips = b.tall ? 100 : 104;
  const box: Rect = {x, y, w: b.W - 2 * x, h: foot - y - chips - 20 - (d.note ? 84 : 0)};
  return {...b, n, box, chips: {x, y: box.y + box.h + 20, w: box.w, h: chips}, noteY: foot - 60};
};
/** How far the wave carries in height and in timing (0..1 each), and how loud the noise is. */
const mods = (d: WaveData, acts: Acts, t: number) => {
  const v = d.view ?? 'both';
  const p = (act: string, has: boolean) => (acts.has(act) ? easeInOut(prog(t, acts.at(act), 0.4)) : has ? 1 : 0);
  return {
    tall: p('taller', v === 'height' || v === 'both'),
    late: p('later', v === 'timing' || v === 'both'),
    noise: acts.has('noise') ? prog(t, acts.at('noise'), 0.25) : 0,
  };
};
const draw: ScreenDef<WaveData>['draw'] = ({t, w, h, data, acts}) => {
  const {W, tall, n, box, chips, noteY} = layout(data, w, h);
  const bits = pairs(data).slice(0, n);
  const m = mods(data, acts, t);
  const slot = box.w / n;
  const mid = box.y + box.h / 2;
  const A = box.h * 0.43;
  const shown = acts.has('run')
    ? prog(t, acts.at('run'), (acts.get('run')!.until ?? acts.at('run') + 0.8) - acts.at('run'))
    : 1;
  const f = frameOf(t);
  // the value of a bit at x, melting into the next beat's over a third of a beat
  const bit = (x: number, k: 0 | 1) => {
    const u = x / slot;
    const i = clamp(Math.floor(u), 0, n - 1);
    const at = (j: number) => Number(bits[clamp(j, 0, n - 1)]![k]);
    const e = u - i;
    const melt = (p: number) => p * p * (3 - 2 * p);
    return e > 0.84
      ? lerp(at(i), at(i + 1), melt((e - 0.84) / 0.32))
      : e < 0.16 && i > 0
        ? lerp(at(i - 1), at(i), melt(0.5 + e / 0.32))
        : at(i);
  };
  const y = (x: number, tallest: number, late: number) => {
    const amp = lerp(0.62, lerp(0.42, 1, bit(x, 0)), tallest);
    const phase = Math.PI * 0.9 * bit(x, 1) * late;
    const hiss = m.noise * 0.34 * (hash(Math.round(x), f) - 0.5);
    return mid - A * (amp * Math.sin((2 * Math.PI * CYCLES * x) / slot - phase) + hiss);
  };
  const path = (tallest: number, late: number, to = 1) => {
    let d = '';
    const step = 4;
    for (let x = 0; x <= box.w * to; x += step)
      d += `${d ? 'L' : 'M'}${(box.x + x).toFixed(1)} ${y(x, tallest, late).toFixed(1)}`;
    return d;
  };
  const real = path(m.tall, m.late, shown);
  const headX = box.w * shown;
  const scan = ((t * 0.55) % 1) * box.w;
  const color = toneOf('cyan');
  const second = toneOf('amber');
  return (
    <Sheet w={w} h={h} look={DARK}>
      <Status tall={tall} color={DARK.sub} />
      {data.title && (
        <Text
          x={tall ? W / 2 : 52}
          y={tall ? 118 : 36}
          align={tall ? 'center' : 'left'}
          size={fit(data.title, tall ? W - 60 : W - 100, 80)}
          text={data.title}
        />
      )}
      <div
        style={{
          position: 'absolute',
          left: box.x,
          top: box.y,
          width: box.w,
          height: box.h,
          borderRadius: 24,
          background: '#0B1220',
          boxShadow: `inset 0 0 0 3px ${DARK.line}`,
        }}
      />
      <svg width={W} height={box.y + box.h + 10} style={{position: 'absolute', left: 0, top: 0}}>
        {Array.from({length: 5}, (_, i) => (
          <line
            key={i}
            x1={box.x + 8}
            x2={box.x + box.w - 8}
            y1={box.y + ((i + 1) * box.h) / 6}
            y2={box.y + ((i + 1) * box.h) / 6}
            stroke="#1E2B44"
            strokeWidth="2"
          />
        ))}
        {Array.from({length: n - 1}, (_, i) => (
          <line
            key={i}
            x1={box.x + (i + 1) * slot}
            x2={box.x + (i + 1) * slot}
            y1={box.y + 10}
            y2={box.y + box.h - 10}
            stroke="#41547A"
            strokeWidth="3"
            strokeDasharray="10 12"
            opacity={Math.max(m.tall, m.late)}
          />
        ))}
        {(m.tall > 0 || m.late > 0) && (
          <path d={path(0, 0)} fill="none" stroke="#8A9BBE" strokeWidth="5" strokeDasharray="8 12" opacity="0.75" />
        )}
        <path d={real} fill="none" stroke={color} strokeWidth="22" strokeLinejoin="round" opacity="0.18" />
        <path d={real} fill="none" stroke={color} strokeWidth="9" strokeLinejoin="round" strokeLinecap="round" />
        {shown > 0 && shown < 1 && <circle cx={box.x + headX} cy={y(headX, m.tall, m.late)} r="15" fill="#F2F5FC" />}
        {shown >= 1 && (
          <>
            <circle cx={box.x + scan} cy={y(scan, m.tall, m.late)} r="26" fill={color} opacity="0.35" />
            <circle cx={box.x + scan} cy={y(scan, m.tall, m.late)} r="11" fill="#F2F5FC" />
          </>
        )}
      </svg>
      {bits.map((b, i) => {
        const at = acts.has('bits') ? acts.at('bits') + i * 0.12 : -1000;
        const e = prog(t, at, 0.18);
        const size = Math.min(96, slot * 0.42);
        return e > 0 ? (
          <div
            key={i}
            style={{
              position: 'absolute',
              left: chips.x + i * slot,
              top: chips.y,
              width: slot,
              height: chips.h,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              opacity: e,
              transform: `translateY(${(1 - e) * -30}px) scale(${1 + 0.15 * bump(t, at, 0.3)})`,
            }}
          >
            <div
              style={{
                display: 'flex',
                background: DARK.card,
                borderRadius: 18,
                border: `3px solid ${DARK.line}`,
                padding: '0 18px',
                fontFamily: MONO,
                fontSize: size,
                fontWeight: 700,
                lineHeight: 1.16,
                gap: 4,
              }}
            >
              <span style={{color}}>{b[0]}</span>
              <span style={{color: second}}>{b[1]}</span>
            </div>
          </div>
        ) : null;
      })}
      {data.note && (
        <Text
          x={W / 2}
          y={noteY}
          align="center"
          size={fit(data.note, W - 80, 48, 700)}
          weight={700}
          color={DARK.sub}
          text={data.note}
        />
      )}
    </Sheet>
  );
};
export const wave: ScreenDef<WaveData> = {
  app: 'wave',
  does: 'a radio wave on an instrument whose height and timing carry bits, two in every beat; the dashed line is the plain wave',
  fields: {
    bits: 'pairs, "10 01 11 00": the first bit is "taller", the second "later"; 3 pairs on a phone, 5 on a laptop',
    title: 'over it',
    note: 'a line under it',
    view: 'what it carries from the start: "plain", "height", "timing", "both" (usual); an action brings its own',
  },
  acts: {
    run: {does: 'the wave is drawn from left to right; "until" its end', sound: 'data_whirr@-22', args: {}, frames: 24},
    taller: {does: 'its beats grow and shrink: the first bits', sound: 'ui_slide@-22', args: {}, frames: 14},
    later: {does: 'its beats shift in time: the second bits', sound: 'ui_slide@-22', args: {}, frames: 14},
    bits: {does: 'the bits appear under their beats', sound: 'tag_tick@-22', args: {}, frames: 18},
    noise: {does: 'it drowns in noise', sound: 'router_blips@-26', args: {}, frames: 10},
  },
  check: (d) => (d.bits !== undefined && !/^[01 ]+$/.test(d.bits) ? ['"bits" are pairs of 0 and 1: "10 01 11"'] : []),
  line: () => 'wave',
  parts: ({w, h, data}) => {
    const {k, box, chips, W, tall} = layout(data, w, h);
    const y0 = data.title ? (tall ? 110 : 34) : box.y;
    return {wave: up(k, box), bits: up(k, chips), all: up(k, {x: 14, y: y0, w: W - 28, h: chips.y + chips.h - y0})};
  },
  draw,
};
