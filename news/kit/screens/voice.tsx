/**
 * A spoken word on a phone, told without a technical word: its sound wave, cut into slices like a loaf of bread, the
 * slices as numbers, and all of it backwards on the friend's phone. The voice is one yellow light all through a film.
 */
import type {Acts, ScreenDef} from '../core/types';
import {MONO} from '../ui/fonts';
import {backOut, bump, clamp, easeInOut, easeOut, frameOf, lerp, prog, type Rect} from '../ui/time';
import {board, DARK, fit, Sheet, Status, Text, toneOf, up} from './board';

export type VoiceData = {
  app: 'voice';
  view?: 'say' | 'count' | 'join' | 'talk';
  title?: string;
  note?: string;
  word?: string;
  names?: string[];
  gap?: string;
  numbers?: string[];
  unit?: string;
  to?: number;
};
const NUMBERS = ['112', '98', '140', '121', '87', '133'];
const YELLOW = '#FFC94A';
const OTHER = '#5AD1E6';
const layout = (d: VoiceData, w: number, h: number) => {
  const b = board(w, h);
  const n = b.tall ? 5 : 6;
  const pad = b.tall ? 26 : 60;
  const box: Rect = b.tall
    ? {x: pad, y: 400, w: b.W - 2 * pad, h: 330}
    : {x: pad, y: 230, w: b.W - 2 * pad, h: Math.min(360, b.H - 330)};
  return {...b, n, box, titleY: b.tall ? 130 : 44};
};
/** The voice as bars: louder in its two syllables. 0..1 at share u of the word. */
const loud = (u: number, t: number) => {
  const two = Math.exp(-(((u - 0.24) / 0.13) ** 2)) * 0.72 + Math.exp(-(((u - 0.7) / 0.17) ** 2));
  return clamp(
    0.1 + 0.9 * two * (0.72 + 0.28 * Math.sin(u * 71) * Math.cos(u * 29)) * (1 + 0.09 * Math.sin(t * 9 + u * 21)),
  );
};
/** One bread slice: a flat loaf with a round top. */
const slicePath = (x: number, y: number, w: number, h: number) => {
  const r = Math.min(w * 0.36, h * 0.2);
  return `M${x + 0.09 * w} ${y + h - 10}V${y + 1.7 * r}C${x - 0.1 * w} ${y + 1.3 * r} ${x - 0.02 * w} ${y} ${x + 0.5 * w} ${y}S${x + 1.1 * w} ${y + 1.3 * r} ${x + 0.91 * w} ${y + 1.7 * r}V${y + h - 10}Q${x + 0.91 * w} ${y + h} ${x + 0.82 * w} ${y + h}H${x + 0.18 * w}Q${x + 0.09 * w} ${y + h} ${x + 0.09 * w} ${y + h - 10}Z`;
};
const draw: ScreenDef<VoiceData>['draw'] = ({t, w, h, data, acts}) => {
  const {W, H, tall, n, box, titleY} = layout(data, w, h);
  const view = data.view ?? 'say';
  const p = (act: string, dur: number, was = 0) => {
    const a = acts.get(act);
    return a ? prog(t, a.at, (a.until ?? a.at + dur) - a.at) : was;
  };
  const head = data.title && (
    <Text x={W / 2} y={titleY} align="center" size={fit(data.title, W - 56, tall ? 92 : 100)} text={data.title} />
  );
  const note = data.note && (
    <Text
      x={W / 2}
      y={box.y + box.h + (tall ? 60 : 34)}
      align="center"
      size={fit(data.note, W - 60, 56, 700)}
      weight={700}
      color={DARK.sub}
      text={data.note}
    />
  );

  // ---- how many slices in one second
  if (view === 'count') {
    const q = p('count', 1, 1);
    const to = data.to ?? 50;
    const R = tall ? 176 : 190;
    const [cx, cy] = tall ? [W / 2, 470] : [W * 0.27, H * 0.55];
    const around = 2 * Math.PI * R;
    const flow = ((t * 1.1) % 1) * (box.w / n);
    const [sy, sh] = tall ? [735, 176] : [H * 0.32, 300];
    const sx = tall ? 0 : W * 0.5;
    const sw = (W - sx) / (tall ? 5 : 4);
    return (
      <Sheet w={w} h={h} look={DARK}>
        <Status tall={tall} color={DARK.sub} />
        {head}
        <svg width={W} height={H} style={{position: 'absolute', left: 0, top: 0}}>
          <circle cx={cx} cy={cy} r={R} fill="none" stroke={DARK.soft} strokeWidth="24" />
          <circle
            cx={cx}
            cy={cy}
            r={R}
            fill="none"
            stroke={YELLOW}
            strokeWidth="24"
            strokeLinecap="round"
            strokeDasharray={`${around * q} ${around * 2}`}
            transform={`rotate(-90 ${cx} ${cy})`}
            opacity={q > 0 ? 1 : 0}
          />
          {Array.from({length: 7}, (_, i) => {
            const x = sx + (i - 1) * sw + flow * (sw / (box.w / n));
            return (
              <g key={i} opacity={x < sx - sw * 0.5 ? 0 : 1}>
                <path
                  d={slicePath(x + 6, sy, sw - 14, sh)}
                  fill="#F8E3B8"
                  stroke="#B9793B"
                  strokeWidth="9"
                  strokeLinejoin="round"
                />
                {[0.24, 0.38, 0.52, 0.66, 0.78].map((u, k) => {
                  const a = 0.36 * sh * loud((u + (i % 5)) / 5, t);
                  return (
                    <line
                      key={k}
                      x1={x + sw * u}
                      x2={x + sw * u}
                      y1={sy + sh * 0.6 - a}
                      y2={sy + sh * 0.6 + a}
                      stroke="#A2560E"
                      strokeWidth="9"
                      strokeLinecap="round"
                    />
                  );
                })}
              </g>
            );
          })}
        </svg>
        <div
          style={{
            position: 'absolute',
            left: cx - R,
            top: cy - R * 0.68,
            width: 2 * R,
            textAlign: 'center',
            fontSize: R * 0.95,
            lineHeight: 1,
            fontWeight: 800,
            fontVariantNumeric: 'tabular-nums',
            transform: `scale(${1 + 0.08 * bump(t, acts.has('count') ? (acts.get('count')!.until ?? acts.at('count') + 1) : -9, 0.3)})`,
          }}
        >
          {Math.round(to * easeOut(q))}
        </div>
        <div
          style={{
            position: 'absolute',
            left: cx - R,
            top: cy + R * 0.32,
            width: 2 * R,
            textAlign: 'center',
            fontSize: fit(data.unit ?? 'in 1 second', R * 1.42, 52, 700),
            fontWeight: 700,
            color: DARK.sub,
          }}
        >
          {data.unit ?? 'in 1 second'}
        </div>
        {data.note && (
          <Text
            x={W / 2}
            y={tall ? 960 : H - 90}
            align="center"
            size={fit(data.note, W - 60, 50, 700)}
            weight={700}
            color={DARK.sub}
            text={data.note}
          />
        )}
      </Sheet>
    );
  }

  // ---- a talk over a long way: my words, a gap, the friend's
  if (view === 'talk') {
    const [me, friend] = data.names ?? ['You', 'Friend'];
    const said = p('say', 0.7, 1);
    const gap = p('gap', 0.6, acts.has('answer') ? 0 : 1);
    const reply = p('answer', 0.7, 0);
    const row = (y: number, name: string, color: string, q: number, right: boolean) => (
      <div
        style={{
          position: 'absolute',
          left: right ? W * 0.2 : 24,
          top: y,
          width: W * 0.8 - 24,
          height: 230,
          opacity: q > 0 ? 1 : 0.22,
        }}
      >
        <div style={{fontSize: 50, fontWeight: 800, color, textAlign: right ? 'right' : 'left', lineHeight: 1.1}}>
          {name}
        </div>
        <div
          style={{
            position: 'absolute',
            left: 0,
            top: 62,
            right: 0,
            height: 160,
            borderRadius: 34,
            background: DARK.card,
            border: `4px solid ${q > 0 ? color : DARK.line}`,
            boxSizing: 'border-box',
          }}
        >
          <svg width={W * 0.8 - 32} height={152} style={{position: 'absolute', left: 0, top: 0}}>
            {Array.from({length: 22}, (_, i) => {
              const u = (i + 0.5) / 22;
              const a = u <= q ? 62 * loud(u, q < 1 ? t : 0) : 3;
              const x = 26 + u * (W * 0.8 - 84);
              return (
                <line
                  key={i}
                  x1={x}
                  x2={x}
                  y1={76 - a}
                  y2={76 + a}
                  stroke={color}
                  strokeWidth="10"
                  strokeLinecap="round"
                  opacity={u <= q ? 1 : 0.4}
                />
              );
            })}
          </svg>
        </div>
      </div>
    );
    const y0 = tall ? 260 : 150;
    return (
      <Sheet w={w} h={h} look={DARK}>
        <Status tall={tall} color={DARK.sub} />
        {head}
        {row(y0, me ?? 'You', YELLOW, said, false)}
        <div
          style={{
            position: 'absolute',
            left: 24,
            right: 24,
            top: y0 + 258,
            height: 176,
            borderRadius: 34,
            border: `6px dashed ${toneOf('red')}`,
            background: 'rgba(226,80,91,.16)',
            opacity: easeOut(clamp(gap * 3)),
            transform: `scale(${lerp(0.9, 1, backOut(clamp(gap * 2.5)))})`,
            boxSizing: 'border-box',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 22,
          }}
        >
          <span style={{fontSize: fit(data.gap ?? 'a little pause', W - 190, 78), fontWeight: 800, color: '#FFD9DC'}}>
            {data.gap ?? 'a little pause'}
          </span>
          {[0, 1, 2].map((i) => (
            <span
              key={i}
              style={{
                width: 18,
                height: 18,
                borderRadius: 9,
                background: '#FF8E97',
                opacity: 0.35 + 0.65 * clamp(Math.sin(t * 7 - i * 0.9)),
              }}
            />
          ))}
        </div>
        {row(y0 + 466, friend ?? 'Friend', OTHER, reply, true)}
      </Sheet>
    );
  }

  // ---- the word itself: a wave, slices, numbers; "join" begins at the numbers and goes back
  const back = view === 'join';
  const joined = back ? p('join', 0.9) : 0;
  const cut = back ? 1 - easeInOut(clamp(joined * 2 - 1)) : p('cut', 0.8);
  const bread = back ? 0 : easeInOut(p('bread', 0.35));
  const ran = p('say', 0.6, 1);
  const gapPx = tall ? 15 : 26;
  const slot = box.w / n;
  const nums = data.numbers ?? NUMBERS;
  const word = data.word ?? 'Hello';
  const hi = acts.has('hello') ? backOut(prog(t, acts.at('hello'), 0.28)) : back ? 0 : 1;
  const flip = (i: number) => {
    const a = acts.get('numbers');
    const turned = a
      ? easeInOut(prog(t, a.at + (i * ((a.until ?? a.at + 0.8) - a.at - 0.3)) / Math.max(1, n - 1), 0.3))
      : 0;
    return back ? 1 - easeInOut(clamp(joined * 2 * 1.4 - (i / n) * 0.4)) : turned;
  };
  const knife = !back && acts.has('cut') && cut > 0 && cut < 1 ? cut : null;
  return (
    <Sheet w={w} h={h} look={DARK}>
      <Status tall={tall} color={DARK.sub} />
      {head}
      <div
        style={{
          position: 'absolute',
          left: 0,
          width: W,
          top: box.y - (tall ? 150 : 116),
          textAlign: 'center',
          fontSize: tall ? 104 : 96,
          fontWeight: 800,
          lineHeight: 1.1,
          color: YELLOW,
          opacity: clamp(hi),
          transform: `scale(${lerp(0.6, 1, hi) * (1 + 0.05 * bump(t, acts.at('hello') + 0.28, 0.4))})`,
        }}
      >{`"${word}"`}</div>
      {Array.from({length: n}, (_, i) => {
        // the knife passes slice after slice: a slice opens its gap when it has passed
        const open = back ? cut : easeOut(clamp((cut * n - i) / 0.9));
        const f = flip(i);
        const x = box.x + i * slot;
        const g = (gapPx * open) / 2;
        const sq = Math.abs(Math.cos(Math.PI * f)); // a slice turns over
        const isNumber = f > 0.5;
        const lift = knife !== null ? -16 * bump(cut * n - i, 0, 1.2) : 0;
        const wide = slot - 2 * g;
        const mid = box.h * 0.55;
        return (
          <div
            key={i}
            style={{
              position: 'absolute',
              left: x + g,
              top: box.y + lift,
              width: wide,
              height: box.h,
              transform: `scaleX(${Math.max(0.04, sq)})`,
            }}
          >
            <svg width={wide} height={box.h} style={{position: 'absolute', left: 0, top: 0, overflow: 'visible'}}>
              <rect
                x="0"
                y="22"
                width={wide}
                height={box.h - 22}
                rx={20 * open}
                fill={isNumber ? '#2A2410' : DARK.card}
                stroke={isNumber || open > 0.5 ? YELLOW : 'none'}
                strokeOpacity={isNumber ? 1 : 0.55}
                strokeWidth="5"
                opacity={1 - bread}
              />
              <path
                d={slicePath(open > 0.02 ? 2 : -wide * 0.08, 0, open > 0.02 ? wide - 4 : wide * 1.16, box.h)}
                fill="#F8E3B8"
                stroke="#B9793B"
                strokeWidth="12"
                strokeLinejoin="round"
                opacity={isNumber ? 0 : bread}
              />
              {!isNumber &&
                Array.from({length: 5}, (_, k) => {
                  const u = (i + (k + 0.5) / 5) / n;
                  const a = 0.4 * box.h * loud(u, t) * (u <= ran ? 1 : 0.02);
                  const bx = ((k + 0.5) / 5) * wide;
                  return (
                    <line
                      key={k}
                      x1={bx}
                      x2={bx}
                      y1={mid - a}
                      y2={mid + a}
                      stroke={bread > 0.5 ? '#A2560E' : YELLOW}
                      strokeWidth={tall ? 11 : 16}
                      strokeLinecap="round"
                    />
                  );
                })}
            </svg>
            {isNumber && (
              <div
                style={{
                  position: 'absolute',
                  inset: '22px 0 0 0',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  fontFamily: MONO,
                  fontWeight: 700,
                  fontSize: Math.min(74, (slot - gapPx) * 0.47),
                  color: YELLOW,
                }}
              >
                {nums[i % nums.length]}
              </div>
            )}
          </div>
        );
      })}
      {knife !== null && (
        <div
          style={{
            position: 'absolute',
            left: box.x + box.w * knife - 5,
            top: box.y - 34,
            width: 10,
            height: box.h + 62,
            borderRadius: 5,
            background: 'linear-gradient(180deg, #FFFFFF, #B9C6DE)',
            boxShadow: '0 0 26px rgba(255,255,255,.75)',
            transform: `translateY(${10 * Math.sin(frameOf(t) * 1.3)}px)`,
          }}
        />
      )}
      {note}
    </Sheet>
  );
};
export const voice: ScreenDef<VoiceData> = {
  app: 'voice',
  does: 'a spoken word on a phone: its wave, cut into slices like bread, the slices as numbers, and backwards; how many slices a second; a talk with a gap',
  fields: {
    view: '"say" (usual), "count" slices in one second, "join" it begins as numbers and becomes the word again, "talk" you, a gap, the friend',
    title: 'over it',
    note: 'a small line under it',
    word: 'the spoken word (Hello)',
    names: 'talk: the two names, ["You", "Friend"]',
    gap: 'talk: the words in the gap',
    numbers: 'the numbers on the slices',
    to: 'count: the number (50)',
    unit: 'count: the words under it ("in 1 second")',
  },
  acts: {
    say: {does: 'the wave is drawn as the word is said', sound: 'data_whirr@-26', args: {}, frames: 18},
    cut: {does: 'a knife runs over the wave, it falls into slices', sound: 'ui_slide@-20', args: {}, frames: 24},
    bread: {does: 'the slices are slices of bread', sound: 'pop@-22', args: {}, frames: 11},
    numbers: {does: 'each slice turns over and is a number', sound: 'tag_tick@-20', args: {}, frames: 24},
    count: {does: 'the ring runs round once, the number counts up', sound: 'stopwatch_click@-20', args: {}, frames: 30},
    join: {does: 'the numbers are slices again, the slices close up', sound: 'ui_slide@-20', args: {}, frames: 27},
    hello: {does: 'the word stands over it, large', sound: 'ting@-20', args: {}, frames: 9},
    gap: {does: 'talk: the gap lights up', sound: 'pop@-22', args: {}, frames: 18},
    answer: {does: 'talk: the friend answers', sound: 'data_whirr@-26', args: {}, frames: 21},
  },
  check: (d) =>
    d.view !== undefined && !['say', 'count', 'join', 'talk'].includes(d.view)
      ? ['"view" is say, count, join or talk']
      : [],
  line: () => 'wave',
  parts: ({w, h, data}): Record<string, Rect> => {
    const {k, box, W, H, tall} = layout(data, w, h);
    const y0 = data.title ? (tall ? 126 : 40) : box.y - 160;
    if (data.view === 'count')
      return {
        wave: up(k, {x: 30, y: tall ? 280 : 80, w: W - 60, h: tall ? 640 : H - 160}),
        all: up(k, {x: 14, y: y0, w: W - 28, h: (tall ? 1020 : H - 20) - y0}),
      };
    if (data.view === 'talk')
      return {
        wave: up(k, {x: 14, y: tall ? 250 : 140, w: W - 28, h: 710}),
        gap: up(k, {x: 14, y: tall ? 510 : 400, w: W - 28, h: 190}),
        all: up(k, {x: 14, y: y0, w: W - 28, h: (tall ? 965 : H - 20) - y0}),
      };
    return {
      wave: up(k, {x: box.x, y: box.y - 20, w: box.w, h: box.h + 30}),
      word: up(k, {x: box.x, y: box.y - 156, w: box.w, h: box.h + 170}),
      all: up(k, {x: 14, y: y0, w: W - 28, h: box.y + box.h + (data.note ? 140 : 20) - y0}),
    };
  },
  draw,
};
