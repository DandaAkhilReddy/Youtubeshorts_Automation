/** Seven evenings of a week, for one person or two: which are free, the other's week over it, the one both have. Columns on a laptop, rows on a phone. */
import type {Acts, ScreenDef} from '../core/types';
import {SANS} from '../ui/fonts';
import {CalendarIcon, StatusGlyphs} from '../ui/icons';
import {CODE, mix, SHOP} from '../ui/look';
import {anekWidth, exactText} from '../ui/text';
import {backOut, bump, clamp, easeInOut, easeOut, lerp, prog, type Rect} from '../ui/time';
import {C} from '../ui/tokens';
import {clockParts} from '../core/look';
import {marked} from './mark';

const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
export type WeekData = {
  app: 'week';
  title?: string;
  free: string[] | Record<string, string[]>;
  time?: string;
  first?: string;
  dark?: boolean;
};
/** The first person's colour and the second's; what both have is green. */
const HUES = [
  {full: '#6D4FE0', soft: '#DDD5FB', dim: '#3B3368'},
  {full: '#128CA0', soft: '#C9EBF1', dim: '#1D4C57'},
];
const peopleOf = (d: WeekData): {name: string; free: string[]}[] =>
  Array.isArray(d.free)
    ? [{name: '', free: d.free}]
    : Object.entries(d.free ?? {}).map(([name, free]) => ({name, free}));
const daysOf = (d: WeekData) => {
  const k = Math.max(0, DAYS.indexOf(d.first ?? 'Mon'));
  return DAYS.map((_, i) => DAYS[(i + k) % 7]!);
};

/** `share` 0..1: how much of its room the second person's row has already; until it comes the first has all of it. */
const layout = (d: WeekData, w: number, h: number, share = 1) => {
  const tall = h > 1.2 * w;
  const W = tall ? 590 : 1200;
  const H = (h * W) / w;
  const people = peopleOf(d);
  const top = tall ? 84 : 0;
  const head: Rect = {x: 0, y: top, w: W, h: tall ? 118 : 132};
  const names = people.length > 1;
  const body = head.y + head.h + (tall ? (names ? 78 : 22) : 26);
  const pad = tall ? 22 : 34;
  const label = tall ? 132 : 84; // the day's name: beside its row, over its column
  const cells = DAYS.map((_, i): {day: Rect; slots: Rect[]; whole: Rect} => {
    if (tall) {
      const rh = (H - body - 26) / 7;
      const day = {x: pad, y: body + i * rh, w: label, h: rh - 14};
      const room = W - pad - label - pad;
      const each = (room - (people.length - 1) * 12) / people.length;
      return {
        day,
        slots: people.map((_, k) => ({
          x: pad + label + k * (each + 12),
          y: day.y,
          w: k === 0 ? room - (room - each) * share : each,
          h: day.h,
        })),
        whole: {x: pad - 8, y: day.y - 6, w: W - 2 * pad + 16, h: day.h + 12},
      };
    }
    const cw = (W - 2 * pad) / 7;
    const day = {x: pad + i * cw, y: body, w: cw - 14, h: label};
    const row = names ? 62 : 0; // the person's name over their row
    const room = H - body - label - 30;
    const each = (room - (people.length - 1) * 8) / people.length;
    return {
      day,
      slots: people.map((_, k) => ({
        x: day.x,
        y: body + label + k * (each + 8) + row,
        w: day.w,
        h: k === 0 ? room - row - (room - each) * share : each - row,
      })),
      whole: {x: day.x - 7, y: body - 4, w: day.w + 14, h: H - body - 18},
    };
  });
  return {tall, W, H, k: w / W, head, cells, people, names};
};
const freeAt = (d: WeekData, acts: Acts, who: number, nth: number, n: number): number => {
  const a = who === 0 ? acts.get('light') : acts.get('second');
  if (!a) return -1000;
  const from = a.at + (who ? 0.2 : 0);
  const step = a.until !== undefined ? (a.until - from) / Math.max(1, n - 0.5) : 0.16;
  return a.at <= -900 ? -1000 : from + nth * step;
};
const matchBox = (d: WeekData, acts: Acts, L: ReturnType<typeof layout>): Rect | null => {
  const day = acts.get('match')?.day;
  const i = daysOf(d).indexOf(String(day));
  return i < 0 ? null : L.cells[i]!.whole;
};

const draw: ScreenDef<WeekData>['draw'] = ({t, w, h, data: d, acts}) => {
  const L = layout(d, w, h, easeInOut(prog(t, acts.when('second'), 0.26)));
  const T = d.dark ? CODE : SHOP;
  const days = daysOf(d);
  const [, time] = clockParts();
  const match = acts.get('match');
  const m = match ? prog(t, match.at, 0.2) : 0;
  const both = days.findIndex((x) => x === match?.day);
  const second = acts.when('second');
  const title = d.title ?? 'Free evenings';
  const ts = Math.min(L.tall ? 54 : 70, (L.W - (L.tall ? 130 : 220)) / anekWidth(title, 1, 800));
  return (
    <div style={{position: 'relative', width: w, height: h, overflow: 'hidden', background: C.off}}>
      <div
        style={{
          position: 'absolute',
          left: 0,
          top: 0,
          width: L.W,
          height: L.H,
          transform: `scale(${L.k})`,
          transformOrigin: '0 0',
          background: T.ground,
          fontFamily: SANS,
          color: T.ink,
          whiteSpace: 'pre',
        }}
      >
        {L.tall && (
          <>
            <div style={{position: 'absolute', left: 44, top: 22, fontSize: 34, fontWeight: 700}}>{time}</div>
            <div style={{position: 'absolute', right: 40, top: 28}}>
              <StatusGlyphs color={T.ink} />
            </div>
          </>
        )}
        <div
          style={{
            position: 'absolute',
            left: 0,
            top: L.head.y,
            width: L.W,
            height: L.head.h,
            boxSizing: 'border-box',
            background: T.card,
            borderBottom: `2px solid ${T.line}`,
            display: 'flex',
            alignItems: 'center',
            gap: L.tall ? 16 : 24,
            paddingLeft: L.tall ? 24 : 42,
            fontSize: ts,
            fontWeight: 800,
          }}
        >
          <CalendarIcon size={ts * 1.1} color={T.accent} />
          <span>{title}</span>
        </div>
        {/* whose week it is */}
        {L.names &&
          L.people.map((p, k) => {
            const on = k ? prog(t, second, 0.2) : 1;
            const s = L.cells[0]!.slots[k]!;
            return (
              <div
                key={k}
                style={{
                  position: 'absolute',
                  left: s.x + (L.tall ? 0 : 4),
                  top: L.tall ? s.y - 66 : s.y - 60,
                  width: L.tall ? s.w : 900,
                  height: 54,
                  display: 'flex',
                  alignItems: 'center',
                  gap: 14,
                  fontSize: L.tall ? Math.min(42, (s.w - 40) / anekWidth(p.name, 1, 800)) : 50,
                  fontWeight: 800,
                  color: d.dark ? T.ink : HUES[k % 2]!.full,
                  opacity: on * (1 - m),
                  transform: `translateX(${(1 - easeOut(on)) * 60}px)`,
                }}
              >
                <span style={{width: 24, height: 24, borderRadius: 12, background: HUES[k % 2]!.full, flex: 'none'}} />
                {p.name}
              </div>
            );
          })}
        {L.cells.map((c, i) => {
          const name = days[i]!;
          const chosen = both === i;
          const fade = 1 - (chosen ? 0 : 0.62 * m);
          const freeNow = L.people.some((p, k) => {
            const n = p.free.indexOf(name);
            return n >= 0 && t >= freeAt(d, acts, k, n, p.free.length);
          });
          return (
            <div key={name} style={{opacity: fade}}>
              <div
                style={{
                  position: 'absolute',
                  left: c.day.x,
                  top: c.day.y,
                  width: c.day.w,
                  height: c.day.h,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: L.tall ? 'flex-start' : 'center',
                  paddingLeft: L.tall ? 8 : 0,
                  boxSizing: 'border-box',
                  fontSize: L.tall ? 54 : 62,
                  fontWeight: freeNow ? 800 : 700,
                  color: freeNow ? T.ink : T.sub,
                  ...exactText,
                }}
              >
                {name}
              </div>
              {c.slots.map((s, k) => {
                const hue = HUES[k % 2]!;
                const p = L.people[k]!;
                const nth = p.free.indexOf(name);
                const come = k ? prog(t, second + i * 0.025, 0.24) : 1;
                const at = freeAt(d, acts, k, nth, p.free.length);
                const lit = nth < 0 ? 0 : prog(t, at, 0.14);
                const glow = nth < 0 ? 0 : 0.35 + 0.65 * bump(t, at, 0.5);
                const fs = Math.min(L.tall ? 44 : 50, (s.w * 0.72) / anekWidth('free', 1, 800), s.h * 0.6);
                return (
                  come > 0 && (
                    <div
                      key={k}
                      style={{
                        position: 'absolute',
                        left: s.x,
                        top: s.y,
                        width: s.w,
                        height: s.h,
                        borderRadius: 20,
                        overflow: 'visible',
                        opacity: come,
                        transform: `translate(${L.tall ? (1 - easeOut(come)) * 240 : 0}px, ${L.tall ? 0 : (1 - easeOut(come)) * -220}px) scale(${1 + 0.07 * bump(t, at, 0.3)})`,
                        background: mix(d.dark ? '#262F39' : '#D3DAE6', hue.full, lit),
                        boxShadow:
                          lit > 0
                            ? `0 0 ${46 * glow * lit}px ${10 * glow * lit}px ${hue.full}99`
                            : `inset 0 0 0 2px ${d.dark ? '#36434F' : '#C3CCDB'}`,
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                      }}
                    >
                      {/* an evening that is taken: something stands there already */}
                      {lit < 1 && (
                        <div
                          style={{
                            position: 'absolute',
                            left: s.w * 0.16,
                            top: s.h * 0.5 - 7,
                            width: s.w * (0.42 + (0.26 * ((i * 5 + k * 3) % 3)) / 2),
                            height: 14,
                            borderRadius: 7,
                            background: d.dark ? '#4A5966' : '#A9B4C7',
                            opacity: 1 - lit,
                          }}
                        />
                      )}
                      {lit > 0 && (
                        <span style={{fontSize: fs, fontWeight: 800, color: C.paper, opacity: lit, ...exactText}}>
                          free
                        </span>
                      )}
                    </div>
                  )
                );
              })}
            </div>
          );
        })}
        {match &&
          m > 0 &&
          both >= 0 &&
          (() => {
            const c = L.cells[both]!.whole;
            const text = `${days[both]} ${d.time ?? ''}`.trim();
            const p = backOut(prog(t, match.at, 0.26), 1.3);
            const pulse = 0.5 + 0.5 * Math.cos(Math.max(0, t - match.at - 0.2) * 5);
            const fs = L.tall ? Math.min(104, (L.W - 130) / anekWidth(text, 1, 800)) : 150;
            const bw = anekWidth(text, fs, 800) + fs * 0.8;
            const bh = fs * 1.42;
            const cx = clamp(c.x + c.w / 2, bw / 2 + 26, L.W - bw / 2 - 26);
            const cy = L.tall
              ? clamp(c.y + c.h / 2, bh / 2, L.H - bh / 2 - 20)
              : (L.cells[0]!.slots[0]!.y + L.H - 30) / 2;
            return (
              <>
                <div
                  style={{
                    position: 'absolute',
                    left: c.x,
                    top: c.y,
                    width: c.w,
                    height: c.h,
                    borderRadius: 26,
                    boxShadow: `0 0 0 9px ${C.success}, 0 0 ${60 + 40 * pulse}px 22px rgba(40,200,130,.6)`,
                    opacity: clamp(m * 1.5),
                  }}
                />
                <div
                  style={{
                    position: 'absolute',
                    left: cx - bw / 2,
                    top: cy - bh / 2,
                    width: bw,
                    height: bh,
                    borderRadius: bh / 2,
                    background: 'linear-gradient(180deg, #25AF78, #15875A)',
                    boxShadow: `0 16px 40px rgba(6,40,26,.45), 0 0 ${70 + 50 * pulse}px 14px rgba(50,210,140,.55)`,
                    transform: `scale(${lerp(0.4, 1, p)})`,
                    opacity: clamp(m * 2),
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    fontSize: fs,
                    fontWeight: 800,
                    color: C.paper,
                    ...exactText,
                  }}
                >
                  {text}
                </div>
              </>
            );
          })()}
      </div>
    </div>
  );
};
export const week: ScreenDef<WeekData> = marked({
  app: 'week',
  does: 'a calendar: seven evenings of a week, the free ones of one person or two, and the one both have',
  fields: {
    'free!': '["Tue", "Thu"], or two people by name: {"You": ["Tue", "Thu"], "Ravi": ["Thu", "Sat"]}',
    title: 'default "Free evenings"',
    time: 'beside the day that fits: "7 pm"',
    first: 'the first day shown, default "Mon"',
    dark: 'true: a dark app',
  },
  acts: {
    light: {
      does: 'the free evenings light up one after the other (0.16 s each, or evenly to "until")',
      sound: 'letter_tick@-22',
      args: {},
      frames: 12,
    },
    second: {
      does: "the other person's week comes over it, its free evenings light up",
      sound: 'ui_slide@-22 + pop@-25',
      args: {},
      frames: 16,
    },
    match: {
      does: 'the evening both have glows, its day and time stand there large',
      sound: 'chime_yes@-17',
      args: {'day!': '"Thu"'},
      frames: 12,
    },
  },
  check: (d) => {
    const people = peopleOf(d);
    const out: string[] = [];
    if (people.length < 1 || people.length > 2) out.push('"free" holds one person or two');
    for (const p of people)
      for (const x of Array.isArray(p.free) ? p.free : ['?'])
        if (!DAYS.includes(x)) out.push(`"${x}" is no day (${DAYS.join(', ')})`);
    if (d.first !== undefined && !DAYS.includes(d.first)) out.push(`"first" is a day (${DAYS.join(', ')})`);
    if ((d.title?.length ?? 0) > 26) out.push('the title has 26 letters at most');
    for (const p of people) if (p.name.length > 14) out.push(`the name "${p.name}" is too long (14 letters)`);
    if ((d.time?.length ?? 0) > 8) out.push('"time" is short: "7 pm"');
    return out;
  },
  hints: (d, acts) => {
    const day = acts.get('match')?.day;
    return [
      ...(day !== undefined && !peopleOf(d).every((p) => p.free.includes(String(day)))
        ? [`"match" names ${String(day)}, but not everybody is free then`]
        : []),
      ...(peopleOf(d).length > 1 && !acts.has('second')
        ? ['both weeks are there from the start; "second" brings the other one']
        : []),
    ];
  },
  parts: ({w, h, data, acts}) => {
    const L = layout(data, w, h);
    const up = (r: Rect): Rect => ({x: r.x * L.k, y: r.y * L.k, w: r.w * L.k, h: r.h * L.k});
    const m = matchBox(data, acts, L);
    const [a, b] = [L.cells[0]!.whole, L.cells[6]!.whole];
    return {
      all: up({x: 0, y: L.head.y, w: L.W, h: L.H - L.head.y}),
      title: up(L.head),
      days: up({x: a.x, y: a.y, w: b.x + b.w - a.x, h: b.y + b.h - a.y}),
      ...Object.fromEntries(daysOf(data).map((d, i) => [d.toLowerCase(), up(L.cells[i]!.whole)])),
      ...(m ? {match: up(m)} : {}),
    };
  },
  line: () => 'days',
  draw,
});
