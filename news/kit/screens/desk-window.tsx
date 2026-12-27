/** What the desk's app pages (list, cards, form) share: the window with its header, its layout, names of icons, the mouse. */
import type {ReactNode} from 'react';
import {clockParts} from '../core/look';
import type {Acts} from '../core/types';
import {SANS} from '../ui/fonts';
import {
  AppMark,
  StatusGlyphs,
  BankIcon,
  CalendarIcon,
  CancelIcon,
  CheckIcon,
  CodeMark,
  CrossIcon,
  DatabaseIcon,
  FileIcon,
  ParcelIcon,
  SearchIcon,
  ServerIcon,
  StockIcon,
} from '../ui/icons';
import {CODE, SHOP, type AppTheme} from '../ui/look';
import {Pointer} from '../ui/parts';
import {anekWidth, type Weight} from '../ui/text';
import {easeInOut, lerp, prog, type Pt, type Rect} from '../ui/time';
import {C} from '../ui/tokens';

export const W0 = 1200;
export type Page = {
  W: number;
  H: number;
  k: number;
  /** Where the header ends. */ head: number;
  /** An upright phone: the height of its status bar above the header, else 0. */ bar: number;
  top: number;
  m: number;
  big: boolean;
};
/** The page is laid out on a canvas W wide and drawn `k` times larger; `cut` canvas px at the top stand high above typing hands: the page keeps a little away from there. */
export const pageOf = (w: number, h: number, big: number, cut: number): Page => {
  const [W, H] = [W0 / big, (h * W0) / w / big];
  const bar = h > 1.55 * w ? Math.round(W * 0.115) : 0;
  const head = bar + (big > 1 ? (bar ? 92 : 78) : 104);
  return {
    W,
    H,
    k: (w / W0) * big,
    head,
    bar,
    top: head + 0.12 * Math.max(0, (cut * W0) / w / big - head),
    m: big > 1 ? 30 : 56,
    big: big > 1,
  };
};
export const scaled = (r: Rect, k: number): Rect => ({x: r.x * k, y: r.y * k, w: r.w * k, h: r.h * k});
export const scaledAll = (o: Record<string, Rect>, k: number): Record<string, Rect> =>
  Object.fromEntries(Object.entries(o).map(([n, r]) => [n, scaled(r, k)]));
export const place = (r: Rect) =>
  ({position: 'absolute', left: r.x, top: r.y, width: r.w, height: r.h, boxSizing: 'border-box'}) as const;
export const themeOf = (dark?: boolean): AppTheme => (dark ? CODE : SHOP);

// ---------------------------------------------------------------- icons by name

type I = {size: number; color?: string};
const line =
  (d: ReactNode, w = 2) =>
  ({size, color = 'currentColor'}: I) => (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke={color}
      strokeWidth={w}
      strokeLinecap="round"
      strokeLinejoin="round"
      style={{display: 'block', flex: 'none'}}
    >
      {d}
    </svg>
  );
export const ICONS: Record<string, (p: I) => ReactNode> = {
  parcel: ParcelIcon,
  calendar: CalendarIcon,
  stock: StockIcon,
  bank: BankIcon,
  search: SearchIcon,
  cancel: CancelIcon,
  server: ServerIcon,
  database: DatabaseIcon,
  file: FileIcon,
  check: CheckIcon,
  cross: CrossIcon,
  radio: line(
    <path d="M12 11.500v9M8.500 21h7M12 11.500a1.600 1.600 0 1 0 0-.01M7.700 14a5.500 5.500 0 0 1 0-6.600M16.300 14a5.500 5.500 0 0 0 0-6.600M5 16.200a9.500 9.500 0 0 1 0-11M19 16.200a9.500 9.500 0 0 0 0-11" />,
  ),
  cable: line(<path d="M9 3v5M15 3v5M6.500 8h11v3.500a5.500 5.500 0 0 1-11 0zM12 17v4.500" />),
  model: line(
    <path d="M12 3.500c.9 5.200 3.300 7.600 8.500 8.500-5.200.9-7.600 3.300-8.500 8.500-.9-5.200-3.300-7.600-8.500-8.500 5.200-.9 7.600-3.300 8.500-8.500z" />,
  ),
  phone: line(
    <>
      <rect x="6.500" y="2.500" width="11" height="19" rx="2.500" />
      <path d="M10.500 18.500h3" />
    </>,
  ),
  laptop: line(
    <>
      <rect x="5" y="4.500" width="14" height="10.500" rx="1.500" />
      <path d="M2.500 19h19" />
    </>,
  ),
  cloud: line(
    <path d="M7 18.500a4.300 4.300 0 0 1-.4-8.600 5.700 5.700 0 0 1 10.900 1.100 3.800 3.800 0 0 1 .2 7.500z" />,
  ),
  clock: line(
    <>
      <circle cx="12" cy="12" r="8.500" />
      <path d="M12 7v5l3.500 2" />
    </>,
  ),
  lock: line(
    <>
      <rect x="5" y="10.500" width="14" height="10" rx="2" />
      <path d="M8 10.500V7.500a4 4 0 0 1 8 0v3M12 14.500v2.500" />
    </>,
  ),
  key: line(
    <>
      <circle cx="8" cy="15.500" r="4" />
      <path d="M11 12.500 19.500 4M15.500 8l3 3" />
    </>,
  ),
  person: line(
    <>
      <circle cx="12" cy="8" r="4" />
      <path d="M4.500 20.500c1-4.500 4-6.500 7.500-6.500s6.500 2 7.500 6.500" />
    </>,
  ),
  money: line(
    <>
      <rect x="3" y="6.500" width="18" height="11" rx="2" />
      <circle cx="12" cy="12" r="2.600" />
    </>,
  ),
  mail: line(
    <>
      <rect x="3" y="5.500" width="18" height="13" rx="2" />
      <path d="m4 7.500 8 6 8-6" />
    </>,
  ),
  code: line(<path d="m8.500 7-5 5 5 5M15.500 7l5 5-5 5" />, 2.4),
  picture: line(
    <>
      <rect x="3.500" y="4.500" width="17" height="15" rx="2" />
      <path d="m4 17 5-5 3.500 3.500L16 12l4.500 4.500M9 9h.01" />
    </>,
  ),
  music: line(
    <>
      <circle cx="7" cy="17.500" r="2.800" />
      <circle cx="17" cy="15.500" r="2.800" />
      <path d="M9.800 17.500V6l10-2v11.500" />
    </>,
  ),
  chat: line(
    <path d="M6 4.500h12a2.500 2.500 0 0 1 2.500 2.500v7a2.500 2.500 0 0 1-2.500 2.500h-6L7.500 20.500v-4H6A2.500 2.500 0 0 1 3.500 14V7A2.500 2.500 0 0 1 6 4.500z" />,
  ),
  shop: line(
    <path d="M4.500 10v10h15V10M3 9.500 5 4h14l2 5.500c-1.500 2-3.500 2-4.500 0-1 2-3.500 2-4.500 0-1 2-3.500 2-4.500 0-1 2-3 2-4.500 0zM10 20v-5h4v5" />,
  ),
  question: line(<path d="M8 9a4 4 0 1 1 6 3.500c-1.500.9-2 1.500-2 3M12 19.500h.01" />, 2.6),
};
export const Icon = ({name, ...p}: I & {name: string}) => <>{ICONS[name]?.(p)}</>;
export const iconList = Object.keys(ICONS).join(', ');
export const badIcon = (name?: string): string[] =>
  name && !ICONS[name] ? [`no icon "${name}" (there are: ${iconList})`] : [];

// ---------------------------------------------------------------- the window

/** The largest size up to `max` at which `text` fits `room`; at least 1. */
export const fit = (text: string, room: number, max: number, weight: Weight): number =>
  Math.min(max, room / Math.max(0.01, anekWidth(text, 1, weight)));
/** The mouse goes to the parts its `point` actions name. Canvas px. */
export const mouseAt = (t: number, acts: Acts, p: Record<string, Rect>, w: number, h: number): Pt | null => {
  const list = acts.list.filter((a) => a.act === 'point');
  if (!list.length) return null;
  let pos: Pt = [w * 0.62, h * 0.36];
  for (const a of list) {
    const r = p[String(a.to)];
    if (!r)
      throw new Error(`"point": the screen has no part "${String(a.to)}" (there are: ${Object.keys(p).join(', ')})`);
    const e = easeInOut(prog(t, a.at, a.until !== undefined ? a.until - a.at : 0.35));
    pos = [lerp(pos[0], r.x + r.w * 0.72, e), lerp(pos[1], r.y + r.h * 0.6, e)];
  }
  return pos;
};
export const Window = ({
  t,
  w,
  h,
  page,
  dark,
  name,
  acts,
  mouse,
  big,
  children,
}: {
  t: number;
  w: number;
  h: number;
  page: Page;
  dark?: boolean;
  name: string;
  acts: Acts;
  mouse?: Pt | null;
  big: number;
  children: ReactNode;
}) => {
  const T = themeOf(dark);
  const [date, time] = clockParts();
  const row = {top: page.bar, height: page.head - page.bar};
  const mark = page.big ? (page.bar ? 58 : 48) : 62;
  const title = page.big ? (page.bar ? 46 : 42) : 52;
  const small = page.big ? 32 : 44;
  const power = prog(t, acts.when('wake') - 1 / 30, 5 / 30);
  return (
    <div style={{position: 'relative', width: w, height: h, overflow: 'hidden', background: C.off}}>
      {power > 0 && (
        <div
          style={{
            position: 'absolute',
            left: 0,
            top: 0,
            width: page.W,
            height: page.H,
            transform: `scale(${page.k})`,
            transformOrigin: '0 0',
            background: T.ground,
            color: T.ink,
            fontFamily: SANS,
            opacity: power,
            whiteSpace: 'pre',
          }}
        >
          {children}
          <div
            style={{
              position: 'absolute',
              left: 0,
              top: 0,
              width: page.W,
              height: page.head,
              boxSizing: 'border-box',
              background: T.card,
              borderBottom: `2px solid ${T.line}`,
            }}
          >
            {page.bar > 0 && (
              <div
                style={{
                  position: 'absolute',
                  left: page.W * 0.085,
                  top: page.bar * 0.34,
                  right: page.W * 0.075,
                  height: page.bar * 0.6,
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  fontSize: page.W * 0.053,
                  fontWeight: 600,
                }}
              >
                <span>{time}</span>
                <StatusGlyphs color={T.ink} scale={page.W / 720} />
              </div>
            )}
            <div style={{position: 'absolute', left: page.m - 6, top: row.top + (row.height - mark) / 2}}>
              {dark ? <CodeMark size={mark} /> : <AppMark size={mark} id="win" />}
            </div>
            <div
              style={{
                position: 'absolute',
                left: page.m + mark + 12,
                ...row,
                display: 'flex',
                alignItems: 'center',
                fontSize: title,
                fontWeight: 700,
              }}
            >
              {name}
            </div>
            {!page.bar &&
              anekWidth(name, title, 700) + anekWidth(`${date} ${time}`, small, 500) + mark + 2 * page.m + 40 <
                page.W && (
                <div
                  style={{
                    position: 'absolute',
                    right: page.m,
                    top: 0,
                    height: page.head,
                    display: 'flex',
                    alignItems: 'center',
                    fontSize: small,
                    fontWeight: 500,
                    color: T.sub,
                  }}
                >
                  {date} {time}
                </div>
              )}
          </div>
        </div>
      )}
      {power > 0 && mouse && (
        <div style={{position: 'absolute', left: 0, top: 0, transform: `scale(${w / W0})`, transformOrigin: '0 0'}}>
          <Pointer x={(mouse[0] * W0) / w} y={(mouse[1] * W0) / w} scale={big * 1.05} />
        </div>
      )}
    </div>
  );
};
/** The nth thing of a kind waits for the actions that bring it (the last ones, in order), or for the one that names it. */
export const comesAt = (acts: Acts, act: string, arg: string, n: number, total: number): number => {
  const list = acts.list.filter((a) => a.act === act);
  const own = list.find((a) => Number(a[arg]) === n);
  if (own) return own.at;
  const free = list.filter((a) => a[arg] === undefined);
  const named = new Set(list.map((a) => Number(a[arg])));
  const open = Array.from({length: total}, (_, i) => i + 1).filter((i) => !named.has(i));
  const k = open.indexOf(n) - (open.length - free.length);
  return k >= 0 ? free[k]!.at : -1000;
};
/** Seconds since the last action `act` that names thing n; negative when none has. */
export const since = (t: number, acts: Acts, act: string, arg: string, n: number): number => {
  const a = acts.list.filter((x) => x.act === act && Number(x[arg]) === n && t >= x.at).pop();
  return a ? t - a.at : -1;
};
export const nameOf = (acts: Acts, act: string, arg: string): string | undefined => {
  const a = acts.list.filter((x) => x.act === act && x[arg] !== undefined && x.at > -900).pop();
  return a && String(a[arg]);
};
