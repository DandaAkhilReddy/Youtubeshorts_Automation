/** A drawn video game of our own (a lake in the evening, small robots), and a crowd that is counted: how many of how many. Always marked "Drawing". */
import type {Acts, ScreenDef} from '../core/types';
import {SANS} from '../ui/fonts';
import {anekWidth} from '../ui/text';
import {backOut, bump, clamp, easeInOut, easeOut, hash, lerp, prog, type Rect} from '../ui/time';
import {C} from '../ui/tokens';

export type GameData = {
  app: 'game';
  view?: 'world' | 'crowd' | 'song';
  n?: number;
  gone?: number;
  word?: string;
  lit?: number;
  litWord?: string;
  under?: string;
  mark?: string;
  sign?: string;
  thing?: 'robot' | 'page';
  couple?: boolean;
};
const HUES = ['#8F7BFF', '#35C4D4', '#FF8E72', '#F2B441', '#5CC78A', '#E878B0', '#6FA0FF', '#C7D06B'];
type Spot = {x: number; y: number; s: number; back: boolean};
const size = (w: number, h: number) => {
  const tall = h > 1.2 * w;
  const W = tall ? 590 : 1200;
  return {tall, W, H: (h * W) / w, k: w / W};
};

/** Where everybody stands: the last row in front. */
const spots = (n: number, W: number, H: number, tall: boolean, couple = false): Spot[] => {
  if (couple) {
    // the first two large under the arch, the others in two groups beside them
    const big = tall ? 2.2 : 3.5;
    const two = [-1, 1].map((k) => ({x: W / 2 + k * big * 34, y: H * (tall ? 0.6 : 0.95), s: big, back: false}));
    const s = tall ? 0.82 : 1.42;
    const rest = Array.from({length: Math.max(0, n - 2)}, (_, i) => {
      const side = i % 2 ? 1 : -1;
      const k = Math.floor(i / 2);
      const c = k % (tall ? 2 : 3);
      const r = Math.floor(k / (tall ? 2 : 3));
      const edge = tall ? 34 : 62;
      return {
        x: W / 2 + side * (W / 2 - edge - c * s * 62 - (r % 2) * s * 20),
        y: H * (tall ? 0.45 : 0.62) + r * (tall ? 80 : 124),
        s,
        back: true,
      };
    });
    return [...two, ...rest];
  }
  if (n <= 3) {
    const s = tall ? 2.5 : 4.5;
    const gap = tall ? 172 : 400;
    const mid = tall ? W * 0.32 : W / 2;
    return Array.from({length: n}, (_, i) => ({
      x: mid + (i - (n - 1) / 2) * gap,
      y: H * (tall ? 0.565 : 0.93),
      s,
      back: false,
    }));
  }
  const cols = tall ? 6 : 9;
  const rows = Math.ceil(n / cols);
  const out: Spot[] = [];
  let left = n;
  for (let r = 0; r < rows; r++) {
    const here = r === rows - 1 ? left : Math.min(left, cols - ((rows - 1 - r) % 2));
    left -= here;
    const s = (tall ? 1.12 : 1.5) + r * (tall ? 0.09 : 0.2);
    const gap = Math.min((W - (tall ? 24 : 50)) / Math.max(1, here), 124 * s);
    for (let i = 0; i < here; i++)
      out.push({
        x: W / 2 + (i - (here - 1) / 2) * gap,
        y: H * (tall ? 0.455 : 0.715) + r * (tall ? 112 : 192),
        s,
        back: r < rows - 1,
      });
  }
  return out;
};
const Heart = ({x, y, s, o = 1, c = '#FF5C7A'}: {x: number; y: number; s: number; o?: number; c?: string}) => (
  <path
    transform={`translate(${x} ${y}) scale(${s})`}
    opacity={o}
    fill={c}
    d="M0 9 C-14 -1 -12 -12 -5.5 -12 C-2 -12 0 -9 0 -7 C0 -9 2 -12 5.5 -12 C12 -12 14 -1 0 9 Z"
  />
);
/** A robot of blocks, 78 px high at scale 1, its feet at the origin. */
const Robot = ({
  x,
  y,
  s,
  c,
  t,
  i,
  step = 0,
  dim = 0,
}: {
  x: number;
  y: number;
  s: number;
  c: string;
  t: number;
  i: number;
  step?: number;
  dim?: number;
}) => {
  const hop = step > 0 ? Math.abs(Math.sin(t * 11 + i)) * 7 : Math.max(0, Math.sin(t * 3.1 + i * 1.9)) * 3;
  const leg = step > 0 ? Math.sin(t * 11 + i) * 5 : 0;
  const blink = (t * 0.9 + hash(i, 7) * 3) % 3 < 0.1 ? 0.15 : 1;
  return (
    <g transform={`translate(${x} ${y}) scale(${s})`} opacity={1 - dim}>
      <ellipse cx={0} cy={1} rx={24} ry={5} fill="#05040C" opacity={0.42} />
      <g transform={`translate(0 ${-hop})`}>
        <rect x={-14} y={-13 + Math.max(0, leg)} width={10} height={13 - Math.max(0, leg)} fill="#39345A" />
        <rect x={4} y={-13 + Math.max(0, -leg)} width={10} height={13 - Math.max(0, -leg)} fill="#39345A" />
        <rect x={-19} y={-39} width={38} height={27} rx={4} fill={c} />
        <rect x={-19} y={-39} width={38} height={9} rx={4} fill="#FFFFFF" opacity={0.2} />
        <rect x={-26} y={-37} width={7} height={18} rx={3} fill={c} />
        <rect x={19} y={-37} width={7} height={18} rx={3} fill={c} />
        <rect x={-22} y={-72} width={44} height={31} rx={6} fill={c} />
        <rect x={-17} y={-66} width={34} height={19} rx={4} fill="#161229" />
        <rect x={-11} y={-61} width={7} height={9 * blink} fill="#FFF3C9" />
        <rect x={4} y={-61} width={7} height={9 * blink} fill="#FFF3C9" />
        <rect x={-1.5} y={-80} width={3} height={9} fill={c} />
        <circle cx={0} cy={-82} r={4} fill="#FFE28A" />
      </g>
    </g>
  );
};
/** A guest: a round head, one plain colour, nothing that says who. */
const Person = ({x, y, s, t, i, step}: {x: number; y: number; s: number; t: number; i: number; step: number}) => {
  const hop = step > 0 ? Math.abs(Math.sin(t * 10 + i)) * 6 : 0;
  const leg = step > 0 ? Math.sin(t * 10 + i) * 6 : 0;
  return (
    <g transform={`translate(${x} ${y}) scale(${s})`}>
      <ellipse cx={0} cy={1} rx={24} ry={5} fill="#05040C" opacity={0.42} />
      <g transform={`translate(0 ${-hop})`}>
        <rect x={-13} y={-17 + Math.max(0, leg)} width={11} height={17 - Math.max(0, leg)} fill="#B9BFD2" />
        <rect x={2} y={-17 + Math.max(0, -leg)} width={11} height={17 - Math.max(0, -leg)} fill="#B9BFD2" />
        <path d="M-20 -14 L-20 -36 Q-20 -48 0 -48 Q20 -48 20 -36 L20 -14 Z" fill={C.paper} />
        <circle cx={0} cy={-65} r={17} fill={C.paper} />
      </g>
    </g>
  );
};
const Tag = ({
  x,
  y,
  text,
  fs,
  c = '#FFFFFF',
  p = 1,
  W,
}: {
  x: number;
  y: number;
  text: string;
  fs: number;
  c?: string;
  p?: number;
  W: number;
}) => {
  const rows = text.split('\n');
  const up = (rows.length - 1) * fs * 1.12;
  const w = Math.max(...rows.map((l) => anekWidth(l, fs, 800))) + fs * 0.9;
  const cx = clamp(x, w / 2 + 14, W - w / 2 - 14);
  return p > 0 ? (
    <g transform={`translate(${cx} ${y}) scale(${backOut(p, 1.2)})`}>
      <path d={`M${clamp(x - cx, -w / 2 + 30, w / 2 - 30) - 13} ${fs * 0.7} l13 20 l13 -20 Z`} fill={c} />
      <rect x={-w / 2} y={-fs * 0.76 - up} width={w} height={fs * 1.52 + up} rx={fs * 0.36} fill={c} />
      {rows.map((l, i) => (
        <text
          key={i}
          x={0}
          y={fs * 0.35 - up + i * fs * 1.12}
          textAnchor="middle"
          fontSize={fs}
          fontWeight={800}
          fill="#17122B"
        >
          {l}
        </text>
      ))}
    </g>
  ) : null;
};
const guestSpot = (W: number, H: number, tall: boolean) => ({
  x: tall ? W * 0.8 : W * 0.5,
  y: H * (tall ? 0.575 : 0.985),
  s: tall ? 2.7 : 2.4,
});

function World({t, W, H, tall, d, acts}: {t: number; W: number; H: number; tall: boolean; d: GameData; acts: Acts}) {
  const n = d.n ?? 17;
  const shore = H * (tall ? 0.35 : 0.44);
  const lake = H * (tall ? 0.23 : 0.25);
  const all = spots(n, W, H, tall, d.couple);
  const come = acts.get('come');
  const wed = acts.at('wed');
  const leave = acts.get('leave');
  const guest = acts.get('guest');
  const say = acts.get('say');
  const visit = acts.get('visit');
  const love = prog(t, wed, 0.4);
  const moon = tall ? ([W * 0.74, H * 0.12, 40] as const) : ([W * 0.8, H * 0.13, 44] as const);
  const going = leave
    ? all
        .map((_, i) => i)
        .sort((a, b) => all[b]!.x - all[a]!.x)
        .slice(0, Number(leave.n ?? 5))
    : [];
  const arch = d.couple
    ? {x: W / 2, y: H * (tall ? 0.6 : 0.95), w: tall ? 340 : 560, h: tall ? 330 : 500}
    : {x: W / 2, y: shore + (tall ? 34 : 40), w: tall ? 230 : 280, h: tall ? 190 : 200};
  const few = n <= 3;
  return (
    <>
      <defs>
        <linearGradient id="gsky" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#2A2358" />
          <stop offset="0.55" stopColor="#7A4A86" />
          <stop offset="1" stopColor="#F2A066" />
        </linearGradient>
        <linearGradient id="glake" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#E59A78" />
          <stop offset="0.35" stopColor="#6D5A9A" />
          <stop offset="1" stopColor="#2C3A72" />
        </linearGradient>
        <linearGradient id="gland" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#3E7A5E" />
          <stop offset="1" stopColor="#1D3F3A" />
        </linearGradient>
      </defs>
      <rect width={W} height={lake + 2} fill="url(#gsky)" />
      {Array.from({length: 26}, (_, i) => (
        <rect
          key={i}
          x={hash(i, 1) * W}
          y={hash(i, 2) * lake * 0.6}
          width={4}
          height={4}
          fill="#FFF3D0"
          opacity={0.25 + 0.5 * Math.max(0, Math.sin(t * 2 + i * 9))}
        />
      ))}
      <circle cx={moon[0]} cy={moon[1]} r={moon[2] * 1.7} fill="#FFE9B0" opacity={0.14} />
      <circle cx={moon[0]} cy={moon[1]} r={moon[2]} fill="#FFF0C4" />
      <path
        d={`M0 ${lake} L0 ${lake - 60} L${W * 0.14} ${lake - 120} L${W * 0.3} ${lake - 40} L${W * 0.46} ${lake - 96} L${W * 0.62} ${lake - 34} L${W * 0.8} ${lake - 110} L${W} ${lake - 50} L${W} ${lake} Z`}
        fill="#4A3A72"
      />
      <rect y={lake} width={W} height={shore - lake + 30} fill="url(#glake)" />
      {Array.from({length: 26}, (_, i) => {
        const y = lake + 10 + (i / 26) * (shore - lake);
        const a = Math.sin(t * 2.4 + i * 1.7);
        return (
          <rect
            key={i}
            x={moon[0] - 46 + a * 16 - i * 1.2}
            y={y}
            width={92 + i * 2.4 + a * 20}
            height={4}
            rx={2}
            fill="#FFE9B0"
            opacity={0.5 - i * 0.012}
          />
        );
      })}
      {Array.from({length: 22}, (_, i) => {
        const y = lake + 14 + hash(i, 4) * (shore - lake - 10);
        return (
          <rect
            key={i}
            x={((hash(i, 3) * W + t * 22) % (W + 80)) - 80}
            y={y}
            width={50 + 40 * hash(i, 5)}
            height={3}
            fill="#FFFFFF"
            opacity={0.16}
          />
        );
      })}
      <path
        d={`M0 ${shore + 10} Q${W * 0.25} ${shore - 18} ${W * 0.5} ${shore + 6} T${W} ${shore - 4} L${W} ${H} L0 ${H} Z`}
        fill="url(#gland)"
      />
      {Array.from({length: 34}, (_, i) => (
        <rect
          key={i}
          x={hash(i, 11) * W}
          y={shore + 30 + hash(i, 12) * (H - shore - 40)}
          width={5}
          height={11}
          fill={i % 4 ? '#5FA67B' : '#F2B441'}
          opacity={0.6}
        />
      ))}
      {/* lamps on a string, over the shore */}
      {[0, 1].map((k) => {
        const x0 = k ? W * 0.5 : 0;
        const x1 = k ? W : W * 0.5;
        const y0 = shore - (tall ? 215 : 206);
        return (
          <g key={k}>
            <path
              d={`M${x0} ${y0} Q${(x0 + x1) / 2} ${y0 + 84} ${x1} ${y0}`}
              stroke="#2A2145"
              strokeWidth={3}
              fill="none"
            />
            {Array.from({length: tall ? 5 : 8}, (_, i) => {
              const u = (i + 0.5) / (tall ? 5 : 8);
              const x = lerp(x0, x1, u);
              const y = y0 + 4 * 42 * u * (1 - u);
              const g = 0.65 + 0.35 * Math.sin(t * 3 + i * 2 + k);
              return (
                <g key={i}>
                  <circle cx={x} cy={y + 9} r={18} fill="#FFC861" opacity={0.25 * g} />
                  <circle cx={x} cy={y + 9} r={8} fill="#FFDf94" opacity={0.6 + 0.4 * g} />
                </g>
              );
            })}
          </g>
        );
      })}
      {!few && (
        <g>
          <path
            d={`M${arch.x - arch.w / 2} ${arch.y} L${arch.x - arch.w / 2} ${arch.y - arch.h * 0.6} Q${arch.x} ${arch.y - arch.h * 1.35} ${arch.x + arch.w / 2} ${arch.y - arch.h * 0.6} L${arch.x + arch.w / 2} ${arch.y}`}
            fill="none"
            stroke="#7A4A2A"
            strokeWidth={12}
          />
          {Array.from({length: 23}, (_, i) => {
            const u = i / 22;
            const side = u < 0.25 ? 0 : u > 0.75 ? 2 : 1;
            const v = side === 0 ? u / 0.25 : side === 2 ? (1 - u) / 0.25 : (u - 0.25) / 0.5;
            const x = side === 1 ? arch.x - arch.w / 2 + arch.w * v : arch.x + ((side ? 1 : -1) * arch.w) / 2;
            const y = side === 1 ? arch.y - arch.h * 0.6 - arch.h * 0.375 * 4 * v * (1 - v) : arch.y - arch.h * 0.6 * v;
            return <circle key={i} cx={x} cy={y} r={d.couple ? 24 : 14} fill={i % 2 ? '#F59A2B' : '#FFC23D'} />;
          })}
        </g>
      )}
      {all
        .map((q, i) => [q, i] as const)
        .sort((a, b) => Number(b[0].back) - Number(a[0].back) || a[1] - b[1])
        .map(([q, i]) => {
          const at = come
            ? come.at + (come.until !== undefined ? ((come.until - come.at) * 0.75 * i) / Math.max(1, n - 1) : i * 0.03)
            : -1000;
          const side = q.x < W / 2 ? -1 : 1;
          const p = come ? prog(t, at, 0.42) : 1;
          const g = going.indexOf(i);
          const out = g >= 0 ? prog(t, (leave?.at ?? 0) + g * 0.12, 1.5) : 0;
          const gone = i >= n - (d.gone ?? 0);
          if (p <= 0 || out >= 1 || gone) return null;
          const x = lerp(q.x + side * W * 0.45, q.x, easeOut(p)) + easeInOut(out) * (W + 160 - q.x);
          // couples turn to each other: they lean in
          const pair = i % 2 ? -1 : 1;
          return (
            <g key={i}>
              <Robot
                x={x + pair * love * 5 * q.s}
                y={q.y}
                s={q.s}
                c={HUES[i % HUES.length]!}
                t={t}
                i={i}
                step={(come && p < 1) || out > 0 ? 1 : 0}
              />
              {love > 0 && out === 0 && (
                <Heart
                  x={q.x + pair * 14 * q.s}
                  y={q.y - 104 * q.s - Math.abs(Math.sin(t * 2.6 + i)) * 10}
                  s={0.95 * q.s * backOut(prog(t, wed + 0.04 * i, 0.25))}
                />
              )}
            </g>
          );
        })}
      {love > 0 &&
        Array.from({length: tall ? 34 : 56}, (_, i) => {
          const v = 0.28 + 0.2 * hash(i, 22);
          const u = (t - wed) * v - hash(i, 21) * 0.7;
          return u > 0 && u < 1 ? (
            <rect
              key={i}
              x={hash(i, 20) * W + Math.sin(t * 2 + i) * 26}
              y={u * (H + 40) - 20}
              width={13}
              height={13}
              rx={4}
              transform={`rotate(${(t * 90 + i * 40) % 360} ${hash(i, 20) * W + Math.sin(t * 2 + i) * 26} ${u * (H + 40) - 20})`}
              fill={['#FFC23D', '#FF8A3D', '#FF6E8E'][i % 3]}
              opacity={0.95}
            />
          ) : null;
        })}
      {visit &&
        Array.from({length: Number(visit.n ?? 3)}, (_, i) => {
          const k = Number(visit.n ?? 3);
          const p = prog(t, visit.at + i * 0.14, 0.7);
          const s = tall ? 1.9 : 2.5;
          return (
            p > 0 && (
              <Person
                key={i}
                x={lerp(-90, W * (0.5 + (i - (k - 1) / 2) * (tall ? 0.26 : 0.2)), easeOut(p))}
                y={H * 0.985}
                s={s}
                t={t}
                i={i}
                step={p < 1 ? 1 : 0}
              />
            )
          );
        })}
      {visit && (
        <Tag
          x={W / 2}
          y={H * 0.985 - (tall ? 1.9 : 2.5) * 88 - 56}
          text={String(visit.text ?? 'COLLEAGUES')}
          fs={tall ? 50 : 84}
          c="#FFE08A"
          p={prog(t, visit.at + 0.45, 0.2)}
          W={W}
        />
      )}
      {guest &&
        (() => {
          const g = guestSpot(W, H, tall);
          const p = prog(t, guest.at, 0.6);
          const bub = say ? prog(t, say.at, 0.2) : 0;
          const top = g.y - g.s * 86;
          return (
            <>
              {p > 0 && <Person x={lerp(-90, g.x, easeOut(p))} y={g.y} s={g.s} t={t} i={3} step={p < 1 ? 1 : 0} />}
              {bub < 0.5 && (
                <Tag
                  x={g.x}
                  y={top - 50}
                  text={String(guest.text ?? 'A HUMAN')}
                  fs={tall ? 58 : 76}
                  c="#FFE08A"
                  p={prog(t, guest.at + 0.35, 0.2)}
                  W={W}
                />
              )}
              {say && bub > 0 && (
                <Tag
                  x={g.x}
                  y={top - 50}
                  text={String(say.text)}
                  fs={Math.min(
                    tall ? 66 : 84,
                    (W - 50) /
                      (Math.max(
                        ...String(say.text)
                          .split('\n')
                          .map((l) => anekWidth(l, 1, 800)),
                      ) +
                        0.9),
                  )}
                  p={bub}
                  W={W}
                />
              )}
            </>
          );
        })()}
      {d.sign && (
        <text
          x={W / 2}
          y={tall ? 150 : 96}
          textAnchor="middle"
          fontSize={Math.min(tall ? 74 : 96, (W - 80) / anekWidth(d.sign, 1, 800))}
          fontWeight={800}
          fill="#FFF3D0"
        >
          {d.sign}
        </text>
      )}
    </>
  );
}
const gridOf = (n: number, W: number, H: number, tall: boolean) => {
  const area: Rect = tall
    ? {x: 26, y: H * 0.47, w: W - 52, h: H * 0.5}
    : {x: W * 0.36, y: 30, w: W * 0.64 - 20, h: H - 50};
  let best = {cols: 1, cell: 0};
  for (let cols = 1; cols <= n; cols++) {
    const cell = Math.min(area.w / cols, area.h / Math.ceil(n / cols));
    if (cell > best.cell) best = {cols, cell};
  }
  const rows = Math.ceil(n / best.cols);
  return {...best, rows, x: area.x + (area.w - best.cols * best.cell) / 2, y: area.y + (area.h - rows * best.cell) / 2};
};
function Crowd({t, W, H, tall, d, acts}: {t: number; W: number; H: number; tall: boolean; d: GameData; acts: Acts}) {
  const n = d.n ?? 17;
  const g = gridOf(n, W, H, tall);
  const come = acts.get('come');
  const mark = acts.get('mark');
  const here = (i: number) =>
    come ? prog(t, come.at + (((come.until ?? come.at + 0.8) - come.at) * 0.85 * i) / Math.max(1, n - 1), 0.2) : 1;
  const lit = d.lit ?? 0;
  // which ones: spread over the grid, always the same
  const order = Array.from({length: n}, (_, i) => i).sort((a, b) => hash(a, 31) - hash(b, 31));
  const litAt = (i: number) => {
    const k = order.indexOf(i);
    return mark && k < lit
      ? mark.at + (((mark.until ?? mark.at + 0.9) - mark.at) * 0.9 * k) / Math.max(1, lit - 1)
      : Infinity;
  };
  const counted =
    mark && t >= mark.at
      ? order.slice(0, lit).filter((i) => t >= litAt(i)).length
      : Array.from({length: n}, (_, i) => i).filter((i) => here(i) > 0).length;
  const on = mark && t >= mark.at;
  const word = (on ? d.litWord : d.word) ?? '';
  const last = on ? (mark.until ?? mark.at + 0.9) : (come?.until ?? 0);
  const col = tall ? W - 60 : W * 0.32;
  const mid = tall ? W / 2 : 34 + col / 2;
  const fs = Math.min(tall ? 300 : 330, col / anekWidth(String(on ? lit : n), 1, 800));
  const ws = Math.min(tall ? 74 : 84, col / Math.max(0.1, anekWidth(word, 1, 800)));
  const us = d.under ? Math.min(tall ? 50 : 56, col / anekWidth(d.under, 1, 700)) : 0;
  const y = tall ? H * 0.27 : H * 0.52;
  return (
    <>
      <defs>
        <linearGradient id="gcrowd" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#F3F0FF" />
          <stop offset="1" stopColor="#DAD9F2" />
        </linearGradient>
      </defs>
      <rect width={W} height={H} fill="url(#gcrowd)" />
      <g transform={`translate(${mid} ${y}) scale(${1 + 0.1 * bump(t, last, 0.35)})`}>
        <text
          x={0}
          y={0}
          textAnchor="middle"
          fontSize={fs}
          fontWeight={800}
          fill={on ? (d.thing === 'page' ? '#6A3FE0' : '#D32F55') : '#1D1838'}
        >
          {Math.max(1, counted)}
        </text>
      </g>
      <text x={mid} y={y + ws * 1.12} textAnchor="middle" fontSize={ws} fontWeight={800} fill="#1D1838">
        {word}
      </text>
      {d.under && (on || !mark) && (
        <text x={mid} y={y + ws * 1.12 + us * 1.4} textAnchor="middle" fontSize={us} fontWeight={700} fill="#565078">
          {d.under}
        </text>
      )}
      {Array.from({length: n}, (_, i) => {
        const p = here(i);
        const l = prog(t, litAt(i), 0.18);
        const x = g.x + ((i % g.cols) + 0.5) * g.cell;
        const yy = g.y + (Math.floor(i / g.cols) + 0.5) * g.cell;
        const s = (g.cell / 84) * backOut(p, 1.4);
        if (p <= 0) return null;
        if (d.thing === 'page')
          return (
            <g key={i} transform={`translate(${x} ${yy}) scale(${s})`} opacity={on ? 0.42 + 0.58 * l : 1}>
              <rect x={-27} y={-34} width={54} height={68} rx={8} fill={l > 0 ? '#7B52EA' : '#A9ACD0'} />
              <rect x={-17} y={-20} width={34} height={6} rx={3} fill={l > 0 ? '#F1EBFF' : '#4E578A'} />
              <rect x={-17} y={-7} width={26} height={6} rx={3} fill={l > 0 ? '#F1EBFF' : '#4E578A'} />
              {l > 0 && (
                <g transform={`translate(2 17) scale(${backOut(l)})`} fill="#FFD45C">
                  <path d="M-17 10 q0 -18 13 -20 l1 5 q-6 2 -6 6 h7 v9 Z" />
                  <path d="M1 10 q0 -18 13 -20 l1 5 q-6 2 -6 6 h7 v9 Z" />
                </g>
              )}
            </g>
          );
        return (
          <g key={i} opacity={on ? 0.32 + 0.68 * l : 1}>
            <Robot x={x} y={yy + 40 * (g.cell / 84)} s={s * 0.94} c={HUES[i % HUES.length]!} t={t} i={i} />
            {l > 0 && <Heart x={x + 27 * s} y={yy - 26 * s} s={1.5 * s * backOut(l)} />}
          </g>
        );
      })}
    </>
  );
}
/** A song that plays: its bars, its line of time, notes that rise. */
function Song({t, W, H, d, acts}: {t: number; W: number; H: number; d: GameData; acts: Acts}) {
  const play = acts.when('play');
  const on = prog(t, play, 0.25);
  const n = 26;
  const bw = (W - 120) / n;
  const mid = H * 0.57;
  return (
    <>
      <defs>
        <linearGradient id="gsong" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#FFB26B" />
          <stop offset="0.5" stopColor="#E8608C" />
          <stop offset="1" stopColor="#6F52D9" />
        </linearGradient>
      </defs>
      <rect width={W} height={H} fill="url(#gsong)" />
      <text
        x={60}
        y={H * 0.24}
        fontSize={Math.min(104, (W - 120) / anekWidth(d.sign ?? 'A new song', 1, 800))}
        fontWeight={800}
        fill={C.paper}
      >
        {d.sign ?? 'A new song'}
      </text>
      {Array.from({length: n}, (_, i) => {
        const v =
          0.18 +
          0.82 *
            Math.abs(Math.sin(t * (3.2 + 2.6 * hash(i, 40)) + i * 0.9)) *
            (0.45 + 0.55 * Math.sin((Math.PI * (i + 0.5)) / n));
        const h = lerp(26, H * 0.5 * v, on);
        return (
          <rect
            key={i}
            x={60 + i * bw + bw * 0.16}
            y={mid - h / 2}
            width={bw * 0.68}
            height={h}
            rx={bw * 0.3}
            fill="#FFF6EC"
            opacity={0.95}
          />
        );
      })}
      <rect x={60} y={H * 0.88} width={W - 120} height={14} rx={7} fill="#FFFFFF" opacity={0.35} />
      <rect
        x={60}
        y={H * 0.88}
        width={(W - 120) * clamp(0.04 + Math.max(0, t - Math.max(0, play)) * 0.3)}
        height={14}
        rx={7}
        fill={C.paper}
      />
      {Array.from({length: 7}, (_, i) => {
        const u = (t - Math.max(0, play)) * 0.75 - i * 0.16;
        return on > 0 && u > 0 && u < 1 ? (
          <g
            key={i}
            transform={`translate(${W * (0.12 + 0.8 * hash(i, 41)) + Math.sin(t * 4 + i) * 16} ${lerp(H * 0.8, H * 0.1, u)}) scale(2.3)`}
            opacity={Math.sin(Math.PI * u)}
          >
            <ellipse cx={0} cy={0} rx={11} ry={8} fill="#2B1650" transform="rotate(-18)" />
            <rect x={8} y={-42} width={4.5} height={42} fill="#2B1650" />
            <path d="M12 -42 q16 6 12 22 q-2 -10 -12 -12 Z" fill="#2B1650" />
          </g>
        ) : null;
      })}
    </>
  );
}
const badge = (tall: boolean) => ({fs: tall ? 34 : 44});

export const game: ScreenDef<GameData> = {
  app: 'game',
  does: 'a drawn video game of our own: small robots by a lake in the evening ("world"), or a crowd of them that is counted ("crowd"); marked "Drawing" by itself',
  fields: {
    view: '"world" (usual), "crowd" or "song"',
    n: 'how many robots (17); up to 3 stand there large',
    word: 'crowd: under the number ("AI agents")',
    lit: 'crowd: how many `mark` lights',
    litWord: 'crowd: the word then ("proposed")',
    under: 'crowd: a small line ("of 17")',
    thing: 'crowd: "page" instead of robots',
    mark: 'the small word in the corner, default "Drawing"; "" for none',
    sign: 'world: large words in the sky; song: its title',
    gone: 'world: this many have left already',
    couple: 'true: world: the first two large under a large arch, the others beside them',
  },
  acts: {
    come: {does: 'they come one after the other ("until" the last)', sound: 'pop@-25', args: {}, frames: 24},
    wed: {does: 'world: hearts over everybody, petals fall', sound: 'chime_yes@-17', args: {}, frames: 14},
    guest: {
      does: 'world: a human walks in to the front',
      sound: 'ui_slide@-22',
      args: {text: 'the tag over them, default "A HUMAN"'},
      frames: 20,
    },
    say: {does: 'world: the guest says something', sound: 'pop@-20', args: {'text!': 'about 26 letters'}, frames: 8},
    visit: {
      does: 'world: several humans walk in to the front',
      sound: 'ui_slide@-22',
      args: {n: 'how many (3)', text: 'their tag, default "COLLEAGUES"'},
      frames: 22,
    },
    leave: {does: 'world: some walk away to the right', sound: 'ui_slide@-23', args: {n: 'how many (5)'}, frames: 30},
    play: {does: 'song: it plays, notes rise', sound: 'glass_chime@-20', args: {}, frames: 14},
    mark: {
      does: 'crowd: `lit` of them light up (a heart; a page: a quotation mark), the number counts ("until" the last)',
      sound: 'pop@-23',
      args: {},
      frames: 26,
    },
  },
  check: (d) => {
    const out: string[] = [];
    if ((d.n ?? 17) < 1 || (d.n ?? 17) > 60) out.push('"n" is 1 to 60');
    if ((d.lit ?? 0) > (d.n ?? 17)) out.push('"lit" is more than there are');
    if ((d.sign?.length ?? 0) > 20) out.push('"sign" has 20 letters at most');
    return out;
  },
  parts: ({w, h, data}): Record<string, Rect> => {
    const {tall, W, H, k} = size(w, h);
    const up = (r: Rect): Rect => ({x: r.x * k, y: r.y * k, w: r.w * k, h: r.h * k});
    if (data.view !== undefined && data.view !== 'world')
      return {
        all: up({x: 10, y: 10, w: W - 20, h: H - 20}),
        count: up(tall ? {x: 20, y: H * 0.08, w: W - 40, h: H * 0.32} : {x: 20, y: H * 0.12, w: W * 0.39, h: H * 0.62}),
      };
    const q = spots(data.n ?? 17, W, H, tall, data.couple);
    const top = Math.min(...q.map((s) => s.y - 100 * s.s));
    const [x0, x1] = [Math.min(...q.map((s) => s.x - 36 * s.s)), Math.max(...q.map((s) => s.x + 36 * s.s))];
    const g = guestSpot(W, H, tall);
    return {
      all: up({x: 10, y: 10, w: W - 20, h: H - 20}),
      figures: up({x: x0, y: top, w: x1 - x0, h: Math.min(H, Math.max(...q.map((s) => s.y))) - top}),
      guest: up({x: g.x - 250, y: g.y - g.s * 86 - 100, w: 500, h: g.s * 86 + 100}),
    };
  },
  line: (d) => (d.view === 'crowd' ? 'all' : 'figures'),
  draw: ({t, w, h, data, acts}) => {
    const {tall, W, H} = size(w, h);
    const b = badge(tall);
    const word = data.mark ?? 'Drawing';
    const bw = word ? anekWidth(word, b.fs, 700) + 34 : 0;
    return (
      <div style={{position: 'relative', width: w, height: h, overflow: 'hidden', background: C.off}}>
        <svg
          viewBox={`0 0 ${W} ${H}`}
          width={w}
          height={h}
          style={{position: 'absolute', left: 0, top: 0, fontFamily: SANS}}
        >
          {data.view === 'song' ? (
            <Song t={t} W={W} H={H} d={data} acts={acts} />
          ) : data.view === 'crowd' ? (
            <Crowd t={t} W={W} H={H} tall={tall} d={data} acts={acts} />
          ) : (
            <World t={t} W={W} H={H} tall={tall} d={data} acts={acts} />
          )}
          {word && (
            <g transform={`translate(${tall ? 34 : 24} ${tall ? 70 : 22})`}>
              <rect width={bw} height={b.fs * 1.35} rx={12} fill="#0E0B1F" opacity={0.62} />
              <text x={bw / 2} y={b.fs * 1.0} textAnchor="middle" fontSize={b.fs} fontWeight={700} fill="#F3EEFF">
                {word}
              </text>
            </g>
          )}
        </svg>
      </div>
    );
  },
};
