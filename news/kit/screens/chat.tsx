/**
 * An AI chat app on a laptop, 1200 px wide and as tall as the photographed screen. `big` draws everything larger on a
 * smaller layout (the laptop is small in the picture); `cut` px at the top are outside the photograph. The talk is laid
 * out whole from the start, so nothing jumps: what an action brings is waiting for it, everything else is there.
 */
import type {CSSProperties, ReactNode} from 'react';
import {PAST, typed, typedEnd} from '../core/acts';
import {clockParts, splitGold} from '../core/look';
import type {Acts, PlannedAct, ScreenDef} from '../core/types';
import {BOTH, MONO, SANS} from '../ui/fonts';
import {AppMark, ArrowUp, BackChevron, CheckIcon, CodeMark, CrossIcon, ParcelIcon} from '../ui/icons';
import {CODE, mix, SHOP, type AppTheme} from '../ui/look';
import {Caret, Dots, Gold, Pointer, withGold} from '../ui/parts';
import {anekWidth, exactText, fitSize, monoWidth, type Weight} from '../ui/text';
import {backOut, bump, clamp, easeInOut, easeOut, lerp, prog, type Pt, type Rect} from '../ui/time';
import {C} from '../ui/tokens';
import {Status} from './board';
import {badIcon, Icon, iconList} from './desk-window';
import {ServersCard, serversHeight, serversRow, type ServersData} from './servers-card';
import {marked} from './mark';

type Item =
  | {you: string}
  | {ai: string; used?: string}
  | {call: string; tag?: string; allowed?: string}
  | {result: string}
  | {card: string};
type Kind = 'you' | 'ai' | 'call' | 'result' | 'card';
export type ChatData = {
  app: 'chat';
  name?: string;
  dark?: boolean;
  /** Another app: its colour, on its mark, its header and its buttons. */
  color?: string;
  icon?: string;
  /** A small word at the right of a phone's header: "Example". */
  mark?: string;
  hello?: string;
  box?: string;
  talk?: Item[];
  board?: {title: string; count: string; of: string; rows: [string, string][]};
  servers?: ServersData;
  ask?: {title: string; line?: string; note?: string; yes?: string; no?: string};
  notice?: NoticeData;
  code?: {file: string; lines: string[]; suggest?: string};
};
type NoticeData = {title: string; line?: string; tone?: 'danger' | 'good' | 'plain'};
const W0 = 1200;
/** The mark of an app that is neither of the two: an icon on its colour. */
const OwnMark = ({size, color, icon}: {size: number; color: string; icon: string}) => (
  <div
    style={{
      width: size,
      height: size,
      borderRadius: size / 2,
      background: color,
      color: C.paper,
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      flex: 'none',
    }}
  >
    <Icon name={icon} size={size * 0.7} color={C.paper} />
  </div>
);
/** What brings an item of the talk. */
const BRINGS: Record<Kind, string> = {you: 'send', ai: 'reply', call: 'call', result: 'result', card: 'card'};
const kindOf = (i: Item): Kind => Object.keys(i).find((k) => k in BRINGS) as Kind;
const textOf = (i: Item): string => (i as Record<string, string>)[kindOf(i)]!;

// ---------------------------------------------------------------- the layout

type Layout = {
  /** An upright phone: status bar and the header of a phone app. */ tall: boolean;
  W: number;
  H: number;
  k: number;
  head: number;
  input: number;
  top: number;
  bottom: number;
  area: number;
  big: boolean;
  m: number;
};
const layoutOf = (w: number, h: number, big: number, cut: number, input: boolean): Layout => {
  const compact = big > 1;
  const [W, H] = [W0 / big, (h * W0) / w / big];
  const tall = h > 1.2 * w;
  const head = tall ? 194 : compact ? 78 : 104;
  const inputH = input ? (compact ? 104 : 126) : 0;
  const top = Math.max(head, (cut * W0) / w / big);
  return {
    tall,
    W,
    H,
    k: (w / W0) * big,
    head,
    input: inputH,
    top,
    bottom: H - inputH,
    area: H - inputH - top,
    big: compact,
    m: compact ? 30 : 60,
  };
};
const goldText = (text: string, size: number, weight: Weight): number =>
  splitGold(text).reduce(
    (s, p, i) => s + (i % 2 ? anekWidth(p, size, 700) + 0.3 * size : anekWidth(p, size, weight)),
    0,
  );
const wrap = (text: string, size: number, weight: Weight, room: number, mono = false): string[] =>
  text.split(' ').reduce<string[]>((l, word) => {
    const last = l[l.length - 1];
    const wide = (s: string) => (mono ? monoWidth(s, size) + 0.4 * size : goldText(s, size, weight));
    if (last !== undefined && wide(`${last} ${word}`) <= room) l[l.length - 1] = `${last} ${word}`;
    else l.push(word);
    return l;
  }, []);
const replyX = (L: Layout) => (L.big ? L.m : L.m + 78);
type Placed = {item: Item; kind: Kind; n: number; r: Rect; size: number; lines: string[]; tag?: Rect; tagSize: number};
/** Every item of the talk in its place; `s` < 1 when it had to shrink to fit. */
const place = (d: ChatData, L: Layout): {items: Placed[]; s: number} => {
  const seen: Record<string, number> = {};
  let y = 0;
  const items = (d.talk ?? []).map((item): Placed => {
    const kind = kindOf(item);
    const n = (seen[kind] = (seen[kind] ?? 0) + 1);
    const x = kind === 'you' ? 0 : replyX(L);
    const room = L.W - x - L.m - (kind === 'you' ? L.m + 60 : 0) - 64;
    const text = textOf(item);
    const mono = kind === 'call' || kind === 'result';
    const tagSize = L.big ? 34 : 38;
    const weight: Weight = kind === 'you' ? 500 : 700;
    const max = {
      you: L.big ? 54 : 60,
      ai: L.big ? 60 : 68,
      call: L.big ? 52 : 62,
      result: L.big ? 46 : 54,
      card: L.big ? 46 : 54,
    }[kind];
    const wide = (s: number) =>
      mono ? monoWidth(text, s) + 0.5 * s : goldText(text, s, weight) + (kind === 'card' ? 46 : 0);
    // one line when it can be read, else two or three
    const one = Math.min(max, (room / wide(100)) * 100);
    const size = one >= max * 0.74 ? one : max * 0.8;
    const lines = one >= max * 0.74 ? [text] : wrap(text, size, weight, room, mono);
    const w =
      Math.max(
        ...lines.map((l) =>
          mono ? monoWidth(l, size) + (splitGold(l).length > 1 ? 0.5 * size : 0) : goldText(l, size, weight),
        ),
      ) +
      64 +
      (kind === 'card' ? 46 : 0);
    const h = lines.length * size * 1.24 + size * (kind === 'you' ? 0.36 : 0.6);
    let tag: Rect | undefined;
    if (kind === 'ai' && 'used' in item && item.used) {
      tag = {x, y, w: monoWidth(item.used, tagSize) + 40, h: tagSize * 1.45};
      y += tag.h + 10;
    }
    const r: Rect = {x: kind === 'you' ? L.W - L.m - w : x, y, w, h};
    y += h;
    if (kind === 'call') {
      const c = item as {tag?: string; allowed?: string};
      const words = [c.tag ?? 'not run yet', c.allowed ?? 'allowed by you'];
      const tw = Math.max(...words.map((s) => anekWidth(s, tagSize + 6, 700))) + 56;
      if (x + w + 22 + tw <= L.W - 16) tag = {x: x + w + 22, y: r.y + (h - 74) / 2, w: tw, h: 74};
      else {
        tag = {x: x + 4, y: y + 14, w: tw, h: 62};
        y += 76;
      }
    }
    y += 28;
    return {item, kind, n, r, size, lines, tag, tagSize};
  });
  const total = Math.max(0, y - 28);
  const room = L.area - 16;
  const s = Math.min(1, room / Math.max(1, total));
  const y0 = L.top + Math.max(8, (L.area - total * s) / 2);
  const up = (r: Rect): Rect => ({x: r.x, y: y0 + r.y * s, w: r.w, h: r.h * s});
  return {
    s,
    items: items.map((i) => ({...i, r: up(i.r), size: i.size * s, tag: i.tag && up(i.tag), tagSize: i.tagSize * s})),
  };
};
/** When an item comes: the last ones of a kind wait for the actions of that kind, in order. */
const comes = (d: ChatData, acts: Acts, kind: Kind, n: number): PlannedAct | undefined => {
  const total = (d.talk ?? []).filter((i) => kindOf(i) === kind).length;
  const list = acts.list.filter((a) => a.act === BRINGS[kind]);
  // typed and not sent in this shot: it is only in the box
  if (kind === 'you' && !list.length && acts.has('type'))
    return n === total ? {act: 'send', at: Infinity, frame: Infinity} : undefined;
  return list[n - 1 - (total - list.length)];
};
const waitingText = (d: ChatData): string => {
  const y = (d.talk ?? []).filter((i) => kindOf(i) === 'you').pop();
  return y ? textOf(y) : '';
};

const inputRect = (L: Layout): Rect => ({
  x: L.m - 14,
  y: L.bottom + (L.big ? 10 : 14),
  w: L.W - 2 * L.m + 28 - L.input + 12,
  h: L.big ? 82 : 96,
});
const sendRect = (L: Layout): Rect => {
  const r = inputRect(L);
  return {x: r.x + r.w + 14, y: r.y, w: r.h, h: r.h};
};
const boardOf = (L: Layout) => {
  const y0 = L.top + 14;
  const title = L.big ? 58 : 76;
  const y = y0 + title * 1.25 + 6;
  const h = L.H - y - (L.big ? 22 : 44);
  const left = L.big ? 230 : 340;
  const gap = L.big ? 18 : 28;
  return {y0, title, y, h, left, gap, w2: L.W - 2 * L.m - left - gap};
};
const serversAt = (L: Layout, d: ServersData) => {
  const w = Math.min(L.big ? 700 : 900, L.W - 48);
  const h = serversHeight(d);
  const s = Math.min(L.big ? 1 : 1.16, (L.H - L.top - 20) / h);
  return {s, w, h: h * s, x: (L.W - w * s) / 2, y: L.tall ? L.top + 18 : L.top + (L.H - L.top - h * s) / 2};
};
const askAt = (L: Layout) => {
  const s = Math.min(1, (L.H - L.top + L.head - 24) / 520, (L.W - 40) / 860);
  const [w, h] = [860 * s, 520 * s];
  const [x, y] = [(L.W - w) / 2, Math.max((L.H - h) / 2 + (L.big ? 0 : 10), L.top - L.head + 8)];
  return {
    s,
    box: {x, y, w, h},
    no: {x: x + 80 * s, y: y + 366 * s, w: 320 * s, h: 122 * s},
    yes: {x: x + 460 * s, y: y + 366 * s, w: 320 * s, h: 122 * s},
  };
};

const parts: NonNullable<ScreenDef<ChatData>['parts']> = ({w, h, data, big, cut}) => {
  const L = layoutOf(w, h, big, cut, !data.board);
  const up = (r: Rect): Rect => ({x: r.x * L.k, y: r.y * L.k, w: r.w * L.k, h: r.h * L.k});
  const out: Record<string, Rect> = {header: up({x: 0, y: 0, w: L.W, h: L.head})};
  if (!data.board) Object.assign(out, {box: up(inputRect(L)), button: up(sendRect(L))});
  for (const i of place(data, L).items) {
    out[`${i.kind}${i.n}`] = up(i.r);
    out[i.kind] = up(i.r);
    if (i.tag) out.tag = up(i.tag);
  }
  if (data.board) {
    const b = boardOf(L);
    Object.assign(out, {
      title: up({x: L.m, y: b.y0, w: goldText(data.board.title, b.title, 800) * 1.13, h: b.title * 1.25}),
      count: up({x: L.m, y: b.y, w: b.left, h: b.h}),
      rows: up({x: L.m + b.left + b.gap, y: b.y, w: b.w2, h: b.h}),
    });
  }
  if (data.servers) {
    const p = serversAt(L, data.servers);
    out.servers = up({x: p.x, y: p.y, w: p.w * p.s, h: p.h});
    data.servers.rows?.forEach((_, i) => {
      const r = serversRow(data.servers!, i, p.w);
      out[`row${i + 1}`] = up({x: p.x + r.x * p.s, y: p.y + r.y * p.s, w: r.w * p.s, h: r.h * p.s});
    });
  }
  if (data.notice) out.notice = up({x: 0, y: L.top, w: L.W, h: noticeHeight(L, data.notice)});
  if (data.ask) {
    const a = askAt(L);
    Object.assign(out, {ask: up(a.box), yes: up(a.yes), no: up(a.no)});
  }
  return out;
};

// ---------------------------------------------------------------- drawing

const spring = (p: number, from = 0.8): CSSProperties => ({
  opacity: clamp(p * 2),
  transform: `scale(${lerp(from, 1, backOut(p))})`,
});
const at = (r: Rect): CSSProperties => ({
  position: 'absolute',
  left: r.x,
  top: r.y,
  width: r.w,
  height: r.h,
  boxSizing: 'border-box',
});

const Talk = ({t, d, L, acts, T}: {t: number; d: ChatData; L: Layout; acts: Acts; T: AppTheme}) => {
  const {items} = place(d, L);
  const bubble: CSSProperties = {
    background: T.card,
    border: `2px solid ${T.line}`,
    borderRadius: '10px 32px 32px 32px',
    boxShadow: '0 10px 24px rgba(24,32,46,.08)',
  };
  const lights = (part: string) =>
    acts.list.filter((a) => a.act === 'light' && a.part === part).reduce((s, a) => s + bump(t, a.at, 0.5), 0);
  const Mark =
    d.icon || d.color
      ? ({size}: {size: number}) => <OwnMark size={size} color={d.color ?? C.violet} icon={d.icon ?? 'model'} />
      : d.dark
        ? CodeMark
        : ({size}: {size: number}) => <AppMark size={size} id="who" />;
  return (
    <>
      {items.map((i, k) => {
        const act = comes(d, acts, i.kind, i.n);
        const from = act?.at ?? PAST;
        const name = `${i.kind}${i.n}`;
        const glow = clamp(lights(name) + (items.filter((x) => x.kind === i.kind).pop() === i ? lights(i.kind) : 0));
        const ring: CSSProperties =
          glow > 0
            ? {
                boxShadow: `0 0 ${70 * glow}px rgba(155,123,255,${0.9 * glow}), 0 0 0 ${6 * glow}px rgba(155,123,255,.7)`,
              }
            : {};
        const row: CSSProperties = {
          ...at(i.r),
          padding: '0 32px',
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'center',
          fontSize: i.size,
          lineHeight: 1.24,
          whiteSpace: 'pre',
        };
        if (i.kind === 'you') {
          const p = act ? 0.55 + 0.45 * prog(t, from, 0.14) : 1;
          if (t < from) return null;
          const fly = act ? lerp(L.bottom - i.r.h - i.r.y, 0, easeOut(prog(t, from, 0.17))) : 0;
          return (
            <div
              key={k}
              style={{
                ...row,
                background: T.yours,
                borderRadius: '32px 32px 10px 32px',
                fontWeight: 500,
                boxShadow: '0 4px 12px rgba(24,32,46,.07)',
                ...spring(p),
                transform: `translateY(${fly}px) scale(${lerp(0.8, 1, backOut(p))})`,
                transformOrigin: '100% 100%',
                ...exactText,
                ...ring,
              }}
            >
              {i.lines.map((l, j) => (
                <div key={j}>{withGold(l)}</div>
              ))}
            </div>
          );
        }
        const mark = L.big ? null : (
          <div style={{position: 'absolute', left: L.m - 6, top: i.r.y + Math.min(20, (i.r.h - 62) / 2)}}>
            <Mark size={62} />
          </div>
        );
        if (i.kind === 'ai') {
          const think = acts.list.filter((a) => a.act === 'think' && a.at < from).pop();
          const dots = think && t >= think.at && t < from;
          if (t < from && !dots) return null;
          const all = textOf(i.item);
          let left = Array.from(act ? typed(t, all, 'token', act) : all).length;
          const done = left >= all.length;
          const used = (i.item as {used?: string}).used;
          const wide = done
            ? i.r.w
            : Math.min(
                i.r.w,
                Math.max(
                  190,
                  goldText(i.lines[0]!.slice(0, left), i.size, 700) + 90,
                  i.lines.length > 1 && left > i.lines[0]!.length ? i.r.w : 0,
                ),
              );
          return (
            <div key={k}>
              {mark}
              {used && !dots && i.tag && (
                <div
                  style={{
                    ...at(i.tag),
                    display: 'flex',
                    alignItems: 'center',
                    fontFamily: MONO,
                    fontSize: i.tagSize,
                    fontWeight: 700,
                    border: `3px solid ${T.accent}`,
                    borderRadius: i.tag.h / 2,
                    padding: '0 18px',
                    color: T.accent,
                    background: T.card,
                    whiteSpace: 'pre',
                  }}
                >
                  {used}
                </div>
              )}
              <div style={{...row, ...bubble, width: dots ? 190 : wide, fontWeight: 700, ...exactText, ...ring}}>
                {dots ? (
                  <Dots t={t} size={24} />
                ) : (
                  i.lines.map((l, j) => {
                    const n = Math.max(0, Math.min(l.length, left));
                    const here = !done && left >= 0 && left <= l.length;
                    left -= l.length + 1;
                    return (
                      <div key={j} style={{height: i.size * 1.24, display: 'flex', alignItems: 'center'}}>
                        {n > 0 && <span>{withGold(l.slice(0, n))}</span>}
                        {here && (
                          <span
                            style={{
                              width: 20,
                              height: i.size * 0.72,
                              marginLeft: 6,
                              borderRadius: 6,
                              background: C.model,
                            }}
                          />
                        )}
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          );
        }
        if (t < from) return null;
        const land = act ? prog(t, from, 0.2) : 1;
        if (i.kind === 'call') {
          const c = i.item as {tag?: string; allowed?: string};
          const yes = t >= acts.at('allow');
          const swap = bump(t, acts.at('allow'), 0.3);
          const gone = easeInOut(prog(t, acts.at('leave'), 0.3));
          const tag = act ? prog(t, from + 0.2, 0.16) : 1;
          const pulse = clamp(lights('tag'));
          return (
            <div key={k}>
              {mark}
              {gone > 0 && (
                <div
                  style={{
                    ...at(i.r),
                    borderRadius: '10px 32px 32px 32px',
                    border: `4px dashed ${T.faint}`,
                    opacity: 0.6 * gone,
                  }}
                />
              )}
              <div
                style={{
                  ...row,
                  ...bubble,
                  border: `4px solid ${gone > 0 ? C.server : C.model}`,
                  fontFamily: MONO,
                  fontWeight: 700,
                  ...spring(land, 0.7),
                  ...ring,
                  ...(gone > 0
                    ? {
                        opacity: 1 - gone,
                        transform: `translateX(${gone * 420}px) scale(${1 - 0.25 * gone})`,
                        boxShadow: `0 0 ${70 * gone}px ${C.server}`,
                      }
                    : null),
                }}
              >
                {i.lines.map((l, j) => (
                  <div key={j}>{withGold(l)}</div>
                ))}
              </div>
              {tag > 0 && i.tag && (
                <div
                  style={{
                    ...at(i.tag),
                    borderRadius: i.tag.h / 2,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    fontSize: i.tagSize + 6,
                    fontWeight: 700,
                    whiteSpace: 'pre',
                    background: yes ? T.okGround : d.dark ? T.raised : '#D4DBE8',
                    color: yes ? T.ok : d.dark ? T.ink : '#343D50',
                    opacity: clamp(tag * 2),
                    transform: `scale(${lerp(0.6, 1, backOut(tag)) * (1 + 0.12 * pulse + 0.1 * swap)})`,
                    transformOrigin: '10% 50%',
                    boxShadow: `0 0 0 ${5 * pulse}px rgba(109,79,224,${0.9 * pulse})`,
                  }}
                >
                  {yes ? (c.allowed ?? 'allowed by you') : (c.tag ?? 'not run yet')}
                </div>
              )}
            </div>
          );
        }
        const glad = act ? bump(t, from, 0.5) : 0;
        const slideIn = (1 - easeOut(land)) * (i.kind === 'result' ? 180 : -60);
        return (
          <div
            key={k}
            style={{
              ...row,
              border: `4px solid ${C.success}`,
              borderRadius: i.kind === 'card' ? 28 : '10px 32px 32px 32px',
              background: glad > 0 ? mix(T.card, d.dark ? '#1F4437' : '#CFF3E2', glad) : T.card,
              fontFamily: i.kind === 'result' ? MONO : SANS,
              fontWeight: 700,
              opacity: clamp(land * 2),
              transform: `translateX(${slideIn}px)`,
              boxShadow: `0 0 ${60 * glad}px rgba(60,196,149,.8), 0 12px 28px rgba(30,158,106,.18)`,
              ...ring,
            }}
          >
            {i.lines.map((l, j) => (
              <div key={j} style={{display: 'flex', alignItems: 'center'}}>
                {i.kind === 'card' && j === 0 && (
                  <span style={{width: 26, height: 26, borderRadius: 13, background: C.success, marginRight: 20}} />
                )}
                <span>{withGold(l)}</span>
              </div>
            ))}
          </div>
        );
      })}
    </>
  );
};

const Board = ({
  t,
  d,
  L,
  acts,
  T,
}: {
  t: number;
  d: NonNullable<ChatData['board']>;
  L: Layout;
  acts: Acts;
  T: AppTheme;
}) => {
  const b = boardOf(L);
  const row = b.h / d.rows.length;
  const fs = Math.min(
    L.big ? 50 : 60,
    row * 0.5,
    ...d.rows.map(([a, s]) => (b.w2 - 130) / (anekWidth(a, 1, 700) + 0.74 * anekWidth(s, 1, 700) + 1.2)),
  );
  const card: CSSProperties = {
    position: 'absolute',
    top: b.y,
    height: b.h,
    background: T.card,
    border: `2px solid ${T.line}`,
    borderRadius: 30,
    boxSizing: 'border-box',
    boxShadow: '0 12px 28px rgba(24,32,46,.08)',
    overflow: 'hidden',
  };
  const count = fitSize([d.count], b.left - 40, L.big ? 140 : 200, 800);
  return (
    <>
      <div
        style={{
          position: 'absolute',
          left: L.m,
          top: b.y0,
          fontSize: b.title,
          fontWeight: 800,
          lineHeight: 1.25,
          whiteSpace: 'pre',
          transform: `scale(${1 + 0.13 * easeOut(prog(t, acts.at('grow'), 0.3))})`,
          transformOrigin: '0 55%',
        }}
      >
        {withGold(d.title)}
      </div>
      <div
        style={{
          ...card,
          left: L.m,
          width: b.left,
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <div style={{fontSize: count, fontWeight: 800, lineHeight: 1}}>{d.count}</div>
        <div
          style={{
            fontSize: fitSize([d.of], b.left - 30, L.big ? 38 : 52, 500),
            fontWeight: 500,
            color: T.sub,
            whiteSpace: 'pre',
          }}
        >
          {d.of}
        </div>
      </div>
      <div style={{...card, left: L.m + b.left + b.gap, width: b.w2}}>
        {d.rows.map(([name, state], i) => {
          const p = prog(t, acts.when('rows') + i * 0.1, 0.2);
          const good = /deliver|done|ok|paid|shipped|yes/i.test(state);
          return (
            <div
              key={i}
              style={{
                position: 'absolute',
                left: 26,
                right: 24,
                top: i * row,
                height: row,
                borderTop: i ? `2px solid ${T.line}` : 'none',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                whiteSpace: 'pre',
                fontSize: fs,
                fontWeight: 700,
                opacity: p,
                transform: `translateX(${(1 - easeOut(p)) * 50}px)`,
              }}
            >
              <span style={{display: 'flex', alignItems: 'center', gap: 16}}>
                <ParcelIcon size={fs * 0.95} color={T.sub} />
                <span>{withGold(name)}</span>
              </span>
              <span
                style={{
                  fontSize: fs * 0.74,
                  padding: '4px 22px',
                  borderRadius: 40,
                  background: good ? T.yours : '#F6DCC8',
                  color: good ? (T.ground === SHOP.ground ? '#2C4A6E' : T.ink) : '#8A4A14',
                }}
              >
                {state}
              </span>
            </div>
          );
        })}
      </div>
    </>
  );
};

/** "No" is pressed instead of "Yes". */
const refused = (acts: Acts): boolean => acts.get('press')?.answer === 'no';
const Ask = ({t, d, L, acts, T}: {t: number; d: NonNullable<ChatData['ask']>; L: Layout; acts: Acts; T: AppTheme}) => {
  const {box, s} = askAt(L);
  const open = acts.when('ask');
  const pressAt = acts.at('press');
  const shown = prog(t, open, 0.1);
  const appear = backOut(prog(t, open, 0.25), 2);
  const no = refused(acts);
  const press = no ? 0 : bump(t, pressAt - 0.04, 0.24);
  const nope = no ? clamp(prog(t, pressAt - 0.02, 0.06)) : 0;
  const chosen = !no && t >= pressAt ? 1 - prog(t, pressAt, 0.3) : 0;
  const leave = prog(t, pressAt + (no ? 0.3 : 0.2), 0.18);
  if (shown <= 0 || leave >= 1) return null;
  const btn: CSSProperties = {
    position: 'absolute',
    top: 366,
    width: 320,
    height: 122,
    borderRadius: 28,
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    fontSize: 70,
    fontWeight: 800,
  };
  // `like_this` in the title is a tool's name
  const title = d.title.split(/(\b[a-z]+_[a-z_]+\b)/);
  const wide = title.reduce((w, p, i) => w + (i % 2 ? monoWidth(p, 0.87) + 0.33 : anekWidth(p, 1, 800)), 0);
  const size = Math.min(74, 800 / wide);
  const notes = (d.note ?? '').split('\n');
  return (
    <>
      <div
        style={{
          position: 'absolute',
          left: 0,
          top: 0,
          width: L.W,
          height: L.H,
          background: C.monitor,
          opacity: 0.45 * shown * (1 - leave),
        }}
      />
      <div
        style={{
          position: 'absolute',
          left: box.x,
          top: box.y,
          width: 860,
          height: 520,
          transform: `translateY(${(1 - appear) * 60}px) scale(${s * lerp(0.82, 1, appear) * (1 - 0.06 * leave)})`,
          transformOrigin: '0 0',
          opacity: shown * (1 - leave),
          borderRadius: 40,
          background: T.card,
          boxShadow: '0 34px 90px rgba(14,21,34,.42)',
          whiteSpace: 'pre',
        }}
      >
        <div
          style={{
            position: 'absolute',
            left: 0,
            top: 26,
            width: 860,
            height: 96,
            display: 'flex',
            justifyContent: 'center',
            alignItems: 'center',
            fontSize: size,
            fontWeight: 800,
          }}
        >
          {title.map((p, i) =>
            i % 2 ? (
              <span
                key={i}
                style={{
                  fontFamily: MONO,
                  fontSize: size * 0.87,
                  fontWeight: 700,
                  background: d ? (T.ground === SHOP.ground ? '#E5E0FA' : T.raised) : '',
                  borderRadius: 16,
                  padding: '0 12px',
                }}
              >
                {p}
              </span>
            ) : (
              <span key={i}>{p}</span>
            ),
          )}
        </div>
        {d.line && (
          <div
            style={{
              position: 'absolute',
              left: 0,
              top: 134,
              width: 860,
              height: 76,
              display: 'flex',
              justifyContent: 'center',
              alignItems: 'center',
              fontFamily: MONO,
              fontSize: Math.min(54, 800 / (0.6 * d.line.length + 0.5)),
              color: T.sub,
            }}
          >
            {splitGold(d.line).map((p, i) =>
              i % 2 ? (
                <Gold key={i} style={{fontFamily: MONO}}>
                  {p}
                </Gold>
              ) : (
                <span key={i}>{p}</span>
              ),
            )}
          </div>
        )}
        {d.note && (
          <div
            style={{
              position: 'absolute',
              left: 0,
              top: d.line ? 224 : 170,
              width: 860,
              textAlign: 'center',
              fontSize: fitSize(notes, 800, 50, 500),
              fontWeight: 500,
              lineHeight: 1.14,
              color: T.sub,
            }}
          >
            {d.note}
          </div>
        )}
        <div
          style={{
            ...btn,
            left: 80,
            background: d ? (T.ground === SHOP.ground ? C.noButton : T.raised) : '',
            color: T.ink,
            ...(nope > 0
              ? {
                  background: C.danger,
                  color: C.paper,
                  transform: `translateY(${5 * nope}px) scale(${1 - 0.05 * nope})`,
                  boxShadow: `0 0 ${46 * nope}px rgba(217,67,78,.7)`,
                }
              : {}),
          }}
        >
          {d.no ?? 'No'}
        </div>
        <div
          style={{
            ...btn,
            left: 460,
            background: C.success,
            color: C.paper,
            transform: `translateY(${5 * press}px) scale(${1 - 0.06 * press})`,
            boxShadow:
              chosen > 0 ? `0 0 ${50 * chosen}px rgba(60,196,149,${0.8 * chosen})` : '0 10px 22px rgba(30,158,106,.35)',
          }}
        >
          {d.yes ?? 'Yes'}
        </div>
      </div>
    </>
  );
};

/** A bar across the app, under its header: something broke, or went well. */
const noticeHeight = (L: Layout, d: NoticeData): number => (d.line ? 168 : 124) * (L.big ? 0.94 : 1);
const Notice = ({t, d, L, acts, T}: {t: number; d: NoticeData; L: Layout; acts: Acts; T: AppTheme}) => {
  const from = acts.has('tell') ? acts.at('tell') : acts.when('notice');
  const p = prog(t, from, 0.12);
  if (p <= 0) return null;
  const h = noticeHeight(L, d);
  const tone = d.tone ?? 'danger';
  const [a, b, ink] =
    tone === 'danger'
      ? [C.danger, '#C23742', C.paper]
      : tone === 'good'
        ? [C.success, '#177F55', C.paper]
        : [T.raised, T.yours, T.ink];
  const Mark = tone === 'good' ? CheckIcon : CrossIcon;
  const x = tone === 'plain' ? 40 : 122;
  return (
    <div
      style={{
        position: 'absolute',
        left: 0,
        top: L.top,
        width: L.W,
        height: h + 4,
        overflow: 'hidden',
        whiteSpace: 'pre',
      }}
    >
      <div
        style={{
          position: 'absolute',
          left: 0,
          top: 0,
          width: L.W,
          height: h,
          background: `linear-gradient(180deg, ${mix(a, '#F6F8FC', 0.35 * bump(t, from, 0.4))}, ${b})`,
          color: ink,
          transform: `translateY(${(easeOut(p) - 1) * h}px)`,
        }}
      >
        {tone !== 'plain' && (
          <div style={{position: 'absolute', left: 26, top: (h - 76) / 2}}>
            <Mark size={76} color={ink} />
          </div>
        )}
        <div
          style={{
            position: 'absolute',
            left: x,
            top: d.line ? h * 0.08 : 0,
            height: d.line ? h * 0.52 : h,
            display: 'flex',
            alignItems: 'center',
            fontSize: fitSize([d.title], L.W - x - 28, 72, 800),
            fontWeight: 800,
          }}
        >
          <span>{withGold(d.title)}</span>
        </div>
        {d.line && (
          <div
            style={{
              position: 'absolute',
              left: x + 2,
              top: h * 0.58,
              height: h * 0.3,
              display: 'flex',
              alignItems: 'center',
              fontFamily: MONO,
              fontSize: Math.min(40, (L.W - x - 28) / (0.6 * d.line.length)),
              fontWeight: 500,
            }}
          >
            {d.line}
          </div>
        )}
      </div>
    </div>
  );
};

/** An app for code: the open file at the left, the greeting and the box at the right. `suggest` brings the app's own line. */
const CodePane = ({
  t,
  d,
  L,
  acts,
  T,
  hello,
}: {
  t: number;
  d: ChatData;
  L: Layout;
  acts: Acts;
  T: AppTheme;
  hello: string;
}) => {
  const code = d.code!;
  const split = Math.round(L.W * 0.5);
  const H = L.H - L.head;
  const all = [...code.lines, ...(code.suggest ? [code.suggest] : [])];
  const row = Math.min(62, (H - 92) / Math.max(6, all.length));
  const size = Math.min(40, row * 0.72, (split - 60) / (0.6 * Math.max(...all.map((l) => l.length))));
  const at = acts.when('suggest');
  const words = wrap(hello, 46, 700, L.W - split - 60);
  return (
    <div
      style={{
        position: 'absolute',
        left: 0,
        top: L.head,
        width: L.W,
        height: H,
        background: T.ground,
        whiteSpace: 'pre',
      }}
    >
      <div
        style={{
          position: 'absolute',
          left: 0,
          top: 0,
          width: split,
          height: H,
          background: d.dark ? '#141A20' : T.card,
          borderRight: `2px solid ${T.line}`,
          boxSizing: 'border-box',
          fontFamily: MONO,
        }}
      >
        <div
          style={{
            position: 'absolute',
            left: 18,
            top: 12,
            height: 52,
            padding: '0 16px',
            borderRadius: 12,
            background: T.raised,
            display: 'flex',
            alignItems: 'center',
            fontSize: 30,
            fontWeight: 700,
          }}
        >
          {code.file}
        </div>
        {code.lines.map((l, i) => (
          <div
            key={i}
            style={{
              position: 'absolute',
              left: 26,
              top: 76 + i * row,
              height: row,
              display: 'flex',
              alignItems: 'center',
              fontSize: size,
              fontWeight: 500,
              color: d.dark ? '#B9C7D4' : T.ink,
            }}
          >
            {l}
          </div>
        ))}
        {code.suggest && t >= at && (
          <div
            style={{
              position: 'absolute',
              left: 12,
              right: 12,
              top: 76 + code.lines.length * row,
              height: row,
              paddingLeft: 14,
              boxSizing: 'border-box',
              borderRadius: 8,
              display: 'flex',
              alignItems: 'center',
              fontSize: size,
              fontWeight: 700,
              color: t >= at + 0.3 ? T.accent : T.faint,
              background: `rgba(76,195,176,${0.12 + 0.3 * bump(t, at + 0.3, 0.4)})`,
            }}
          >
            {code.suggest}
          </div>
        )}
      </div>
      <div
        style={{
          position: 'absolute',
          left: split,
          top: 0,
          width: L.W - split,
          height: H - 100,
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          gap: 20,
          fontSize: 46,
          fontWeight: 700,
          lineHeight: 1.2,
          textAlign: 'center',
        }}
      >
        {H > 330 && !d.notice && (d.dark ? <CodeMark size={84} /> : <AppMark size={84} id="pane" />)}
        <div>
          {words.map((l, i) => (
            <div key={i}>{l}</div>
          ))}
        </div>
      </div>
      <div
        style={{
          position: 'absolute',
          left: split + 18,
          bottom: 18,
          width: L.W - split - 36,
          height: 70,
          boxSizing: 'border-box',
          borderRadius: 35,
          border: `3px solid ${T.line}`,
          background: T.field,
          display: 'flex',
          alignItems: 'center',
          paddingLeft: 24,
          fontSize: fitSize([d.box ?? 'Ask about your code'], L.W - split - 90, 36, 500),
          color: T.faint,
        }}
      >
        {d.box ?? 'Ask about your code'}
      </div>
    </div>
  );
};

/** Where the mouse pointer is (canvas px), or null. Several `point` actions make one path. */
export const pointerAt = (
  t: number,
  acts: Acts,
  p: Record<string, Rect>,
  w: number,
  h: number,
): {at: Pt; ibeam: boolean} | null => {
  const list = acts.list.filter((a) => a.act === 'point');
  if (!list.length) return null;
  const spot = (to: unknown): Pt => {
    const r = p[String(to)];
    if (!r)
      throw new Error(`"point": the screen has no part "${String(to)}" (there are: ${Object.keys(p).join(', ')})`);
    return [r.x + r.w * 0.7, r.y + r.h * 0.55];
  };
  let pos: Pt = [w * 0.68, h * 0.4];
  let to = '';
  for (const a of list) {
    const e = easeInOut(prog(t, a.at, a.until !== undefined ? a.until - a.at : 0.35));
    const goal = spot(a.to);
    pos = [lerp(pos[0], goal[0], e), lerp(pos[1], goal[1], e)];
    if (e > 0.98) to = String(a.to);
  }
  return {at: pos, ibeam: to === 'box'};
};

const draw: ScreenDef<ChatData>['draw'] = (props) => {
  const {t, w, h, data: d, acts, big, cut} = props;
  const base = d.dark ? CODE : SHOP;
  const T = d.color ? {...base, accent: d.color} : base;
  const own = d.color ?? (d.dark ? T.accent : C.violet);
  const L = layoutOf(w, h, big, cut, !d.board);
  const mine = (size: number, id: string) =>
    d.icon || d.color ? (
      <OwnMark size={size} color={d.color ?? C.violet} icon={d.icon ?? 'model'} />
    ) : d.dark ? (
      <CodeMark size={size} />
    ) : (
      <AppMark size={size} id={id} />
    );
  const [date, time] = clockParts();
  const mark = L.tall ? 78 : L.big ? 48 : 62;
  const name = d.name ?? 'Shop Assistant';
  const title = L.tall
    ? fitSize([name], L.W - 200 - (d.mark ? anekWidth(d.mark, 34, 700) + 60 : 0), 50, 700)
    : L.big
      ? 42
      : 52;
  const power = prog(t, acts.when('wake') - 1 / 30, 5 / 30) * (1 - prog(t, acts.at('sleep'), 3 / 30));
  const pointer = pointerAt(t, acts, parts(props), w, h);
  const placed = place(d, L).items;
  const anything = placed.some(
    (i) => t >= Math.min(comes(d, acts, i.kind, i.n)?.at ?? PAST, i.kind === 'ai' ? acts.at('think') : Infinity),
  );
  const type = acts.get('type');
  const text = type && t < acts.at('send') ? typed(t, waitingText(d), 'key', type) : '';
  const focus = t >= acts.at('focus') || t >= acts.at('type') || t < (acts.has('send') ? acts.at('send') : -Infinity);
  const press = bump(t, acts.at('send') - 0.03, 0.2);
  const hello = d.hello ?? 'Hi! Ask me about your shop.';
  let body: ReactNode = null;
  if (d.board) body = <Board t={t} d={d.board} L={L} acts={acts} T={T} />;
  else if (anything) body = <Talk t={t} d={d} L={L} acts={acts} T={T} />;
  else if (!(L.tall && d.servers && t >= acts.when('open'))) {
    const size = fitSize([hello], L.W - 2 * L.m, L.big ? 54 : 66, 700);
    const m = L.area > 330 ? (L.big ? 96 : 132) : 0;
    const under = d.notice ? noticeHeight(L, d.notice) : 0;
    const y = L.top + under + (L.area - under - ((under ? 0 : m) + (m && !under ? 34 : 0) + size * 1.2)) / 2;
    body = (
      <div
        style={{
          position: 'absolute',
          left: 0,
          top: y,
          width: L.W,
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          gap: 34,
          fontSize: size,
          lineHeight: 1.2,
          fontWeight: 700,
          whiteSpace: 'pre',
        }}
      >
        {m > 0 && !under && mine(m, 'greet')}
        {hello}
      </div>
    );
  }
  const r = inputRect(L);
  const s = sendRect(L);
  const fs = Math.min(L.big ? 48 : 56, ((r.w - 100) / Math.max(1, goldText(waitingText(d), 100, 500))) * 100);
  const sv = d.servers && serversAt(L, d.servers);
  const open = acts.when('open');
  return (
    <div style={{position: 'relative', width: w, height: h, overflow: 'hidden', background: C.off}}>
      {power > 0 && (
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
            color: T.ink,
            fontFamily: SANS,
            opacity: power,
          }}
        >
          {body}
          <div
            style={{
              position: 'absolute',
              left: 0,
              top: 0,
              width: L.W,
              height: L.head,
              boxSizing: 'border-box',
              background: T.card,
              borderBottom: `2px solid ${T.line}`,
              whiteSpace: 'pre',
            }}
          >
            {L.tall && (
              <>
                {d.color && (
                  <div
                    style={{
                      position: 'absolute',
                      left: 0,
                      top: 0,
                      width: L.W,
                      height: L.head,
                      background: d.color,
                      opacity: 0.12,
                    }}
                  />
                )}
                <Status tall color={T.ink} />
                <div style={{position: 'absolute', left: 14, top: 78 + 34}}>
                  <BackChevron size={48} color={own} />
                </div>
              </>
            )}
            <div
              style={{
                position: 'absolute',
                left: L.tall ? 74 : L.m - 6,
                top: L.tall ? 78 + (114 - mark) / 2 : (L.head - mark) / 2,
              }}
            >
              {mine(mark, 'hdr')}
            </div>
            <div
              style={{
                position: 'absolute',
                left: (L.tall ? 74 : L.m) + mark + (L.tall ? 18 : 12),
                top: L.tall ? 78 : 0,
                height: L.tall ? 114 : L.head,
                display: 'flex',
                alignItems: 'center',
                fontSize: title,
                fontWeight: 700,
              }}
            >
              {name}
            </div>
            {L.tall && d.mark && (
              <div
                style={{
                  position: 'absolute',
                  right: 26,
                  top: 78 + 31,
                  height: 52,
                  padding: '0 20px',
                  borderRadius: 26,
                  border: `3px solid ${T.sub}`,
                  color: T.sub,
                  boxSizing: 'border-box',
                  display: 'flex',
                  alignItems: 'center',
                  fontSize: 34,
                  fontWeight: 700,
                  fontFamily: BOTH,
                }}
              >
                {d.mark}
              </div>
            )}
            {!L.tall &&
              anekWidth(name, title, 700) + anekWidth(`${date} ${time}`, L.big ? 32 : 44, 500) + mark + 2 * L.m + 60 <
                L.W &&
              (() => {
                const glow = acts.has('date')
                  ? clamp(prog(t, acts.at('date'), 0.12) * (1 - prog(t, acts.at('date') + 0.75, 0.25)))
                  : 0;
                return (
                  <div
                    style={{
                      position: 'absolute',
                      right: L.m - 10,
                      top: 0,
                      height: L.head,
                      display: 'flex',
                      alignItems: 'center',
                      fontSize: L.big ? 32 : 44,
                      fontWeight: 500,
                      color: T.sub,
                    }}
                  >
                    <span
                      style={{
                        padding: '0 10px',
                        borderRadius: 14,
                        background: `rgba(155,123,255,${0.34 * glow})`,
                        boxShadow: `0 0 ${34 * glow}px rgba(155,123,255,${0.8 * glow})`,
                        color: glow > 0.3 ? T.ink : T.sub,
                      }}
                    >
                      {date}
                    </span>
                    <span style={{paddingRight: 10}}> {time}</span>
                  </div>
                );
              })()}
          </div>
          {!d.board && (
            <>
              <div
                style={{
                  position: 'absolute',
                  left: 0,
                  top: L.bottom,
                  width: L.W,
                  height: L.input,
                  boxSizing: 'border-box',
                  background: T.card,
                  borderTop: `2px solid ${T.line}`,
                }}
              />
              <div
                style={{
                  ...at(r),
                  borderRadius: r.h / 2,
                  background: T.field,
                  border: `4px solid ${focus ? (d.dark || d.color ? own : C.model) : T.line}`,
                  display: 'flex',
                  alignItems: 'center',
                  paddingLeft: 34,
                  fontSize: fs,
                  fontWeight: 500,
                  overflow: 'hidden',
                  whiteSpace: 'pre',
                }}
              >
                {text && <span style={exactText}>{withGold(text)}</span>}
                {focus && <Caret t={t} height={fs * 1.08} color={own} />}
                {!text && (
                  <span style={{color: T.faint, marginLeft: focus ? 6 : 0}}>{d.box ?? 'Ask about your shop'}</span>
                )}
              </div>
              <div
                style={{
                  ...at(s),
                  borderRadius: s.h / 2,
                  background: d.dark || d.color ? own : text || press > 0 ? C.violet : '#C5BBEF',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  transform: `scale(${1 - 0.14 * press})`,
                }}
              >
                <ArrowUp size={s.h * 0.56} color={C.paper} />
              </div>
            </>
          )}
          {d.code && !anything && <CodePane t={t} d={d} L={L} acts={acts} T={T} hello={hello} />}
          {d.servers && sv && (
            <>
              <div
                style={{
                  position: 'absolute',
                  left: 0,
                  top: 0,
                  width: L.W,
                  height: L.H,
                  background: d.dark ? '#0A0E12' : C.monitor,
                  opacity: (L.tall ? 0.06 : d.dark ? 0.5 : 0.34) * prog(t, open, 0.16),
                }}
              />
              <div
                style={{
                  position: 'absolute',
                  left: sv.x,
                  top: sv.y,
                  transform: `scale(${sv.s})`,
                  transformOrigin: '0 0',
                }}
              >
                <ServersCard
                  t={t}
                  w={sv.w}
                  theme={T}
                  d={d.servers}
                  at={{open, paste: acts.when('paste'), add: acts.at('add'), connect: acts.when('connect')}}
                />
              </div>
            </>
          )}
          {d.notice && <Notice t={t} d={d.notice} L={L} acts={acts} T={T} />}
          {d.ask && <Ask t={t} d={d.ask} L={L} acts={acts} T={T} />}
        </div>
      )}
      {power > 0 && pointer && (
        <div style={{position: 'absolute', left: 0, top: 0, transform: `scale(${w / W0})`, transformOrigin: '0 0'}}>
          <Pointer
            x={(pointer.at[0] * W0) / w}
            y={(pointer.at[1] * W0) / w}
            kind={pointer.ibeam ? 'ibeam' : 'arrow'}
            scale={big * 1.05}
          />
        </div>
      )}
    </div>
  );
};

export const chat: ScreenDef<ChatData> = marked(
  {
    app: 'chat',
    does: 'an AI chat app on a laptop, light (Shop Assistant) or dark (a second app); with a talk, a morning board, a Servers card or a question with Yes and No',
    fields: {
      name: 'the app\'s made-up name, default "Shop Assistant"',
      color: 'another app: the colour of its mark, header and buttons ("#B8395F")',
      icon: `another app: the icon in its mark, default model. Icons: ${iconList}`,
      dark: 'true: the second app, dark slate',
      mark: 'a small word at the right of a phone\'s header: "Example" on a screen of ours in a story about a real app',
      hello: 'greeting of the empty chat',
      box: 'grey words in the empty box',
      talk: 'the chat in order: {"you": text}, {"ai": text, "used": "used find_order"}, {"call": "find_order 42", "tag": "not run yet", "allowed": "allowed by you"}, {"result": text}, {"card": text}',
      board:
        'instead of a chat: {"title", "count": "12", "of": "orders today", "rows": [["Order 40", "delivered"], ...]}',
      servers:
        'a card over the chat: {"title", "tag": "MCP", "add": address or "" for an empty field, "rows": [{"name", "address", "state"}]}',
      ask: 'a question over the chat: {"title": "Run find_order?", "line": "order_number: 42", "note": "Reads your orders.\\nChanges nothing.", "yes", "no"}',
      notice:
        'a bar under the header: {"title": "Orders connector broke", "line": "cannot reach db.shop.example", "tone": danger|good|plain}',
      code: 'an app for code: the open file at the left of the empty chat: {"file": "checkout.js", "lines": ["let total = 0;", ...], "suggest": "the line the app adds"}',
    },
    acts: {
      notice: {does: 'the notice bar drops in', sound: 'wrong_buzz@-19', args: {}, frames: 10},
      tell: {
        does: 'the same bar, for news that is not bad: a friendly sound',
        sound: 'chime_ok@-22',
        args: {},
        frames: 10,
      },
      suggest: {does: 'the app adds its line to the open file', sound: 'key_click@-15', args: {}, frames: 12},
      wake: {does: 'the screen comes on', sound: 'pop@-22', args: {}},
      sleep: {does: 'the screen goes dark', sound: 'power_down@-20', args: {}},
      focus: {does: 'the box is clicked, its caret blinks', sound: 'pop@-22', args: {}},
      point: {
        does: 'the mouse goes to a part',
        args: {'to!': 'a part: box, button, yes, no, you, ai, call, row1 ...'},
        frames: 12,
      },
      type: {
        does: 'your last "you" is typed into the box',
        args: {from: 'letters that are there already when it begins', upto: 'it stops after that many letters'},
        types: (d) => ({text: waitingText(d), kind: 'key'}),
      },
      send: {does: 'your message flies up', sound: 'bubble@-22', args: {}},
      think: {does: 'three dots', args: {}},
      reply: {
        does: 'the "ai" text streams',
        args: {},
        types: (d, a, all) => {
          const list = (d.talk ?? []).filter((i) => kindOf(i) === 'ai');
          const k = all.list.filter((x) => x.act === 'reply').findIndex((x) => x === a || x.at === a.at);
          const i = list[list.length - all.list.filter((x) => x.act === 'reply').length + k];
          return i ? {text: textOf(i), kind: 'token'} : null;
        },
      },
      call: {does: 'the tool call lands in the chat', sound: 'pop@-20', args: {}, frames: 12},
      allow: {does: "the call's tag turns green", sound: 'confirm@-18', args: {}},
      leave: {does: 'the call flies off to the server', sound: 'whoosh_in@-20', args: {}, frames: 9},
      result: {does: "the tool's result lands", sound: 'blip_up@-20', args: {}},
      card: {does: 'the green card slides in', sound: 'pop@-20', args: {}},
      light: {
        does: 'a part glows once',
        sound: 'glint@-24',
        args: {'part!': 'you, ai, call, tag, result or card (with a number: ai1)'},
        frames: 14,
      },
      rows: {does: "the board's rows come in one by one", args: {}, frames: 12},
      grow: {does: "the board's title grows a little", args: {}},
      open: {does: 'the Servers card opens', sound: 'pop@-20', args: {}},
      paste: {does: 'the address drops into its field', sound: 'glint@-26', args: {}},
      add: {does: 'Add is pressed', sound: 'glint@-26', args: {}},
      connect: {does: 'the last server row is there, green', sound: 'plug_click@-18', args: {}},
      ask: {does: 'the question opens', sound: 'pop@-18', args: {}, frames: 10},
      press: {
        does: 'Yes goes down and the question closes',
        sound: 'click@-16',
        args: {answer: '"no": No is pressed instead, in red'},
        frames: 12,
      },
      date: {does: 'the date in the header glows', sound: 'glint@-24', args: {}, frames: 24},
    },
    check: (d) => {
      const out: string[] = [
        ...badIcon(d.icon),
        ...(d.color && !/^#[0-9A-Fa-f]{6}$/.test(d.color) ? [`"color" is like "#B8395F", not "${d.color}"`] : []),
      ];
      for (const i of d.talk ?? [])
        if (!kindOf(i) || typeof textOf(i) !== 'string')
          out.push(`this item of "talk" is none of you, ai, call, result, card: ${JSON.stringify(i)}`);
      if (out.length) return out;
      const {s, items} = place(d, layoutOf(1200, 795, 1, 0, true));
      if (s < 0.78)
        out.push(
          `too much talk for one screen (it would shrink to ${Math.round(s * 100)}%): leave out what the words are not about`,
        );
      for (const i of items)
        if (i.lines.length > 2)
          out.push(`"${textOf(i.item)}" needs ${i.lines.length} lines; two at most (about 55 letters)`);
      if (d.board && d.board.rows.length > 4) out.push('a board has 4 rows at most');
      if (d.servers && (d.servers.rows?.length ?? 0) > 4) out.push('the Servers card has 4 rows at most');
      return out;
    },
    line: (d, acts) => {
      const last = acts.list.filter((a) => a.at > PAST).pop();
      if (last?.act === 'light' || last?.act === 'point') return String(last.part ?? last.to);
      if (last?.act === 'notice' || last?.act === 'tell') return 'notice';
      if (d.ask) return 'ask';
      if (d.servers) return 'servers';
      if (d.board) return 'rows';
      if (last && ['focus', 'type'].includes(last.act)) return 'box';
      const byAct = Object.entries(BRINGS).find(([, a]) => a === last?.act)?.[0];
      return byAct ?? (d.talk?.length ? kindOf(d.talk[d.talk.length - 1]!) : 'box');
    },
    parts,
    draw,
  },
  (_, H, phone) => (phone ? null : {y: 148}),
);
export const typingEnd = (d: ChatData, acts: Acts): number => {
  const a = acts.get('type');
  return a ? typedEnd(waitingText(d), 'key', a) : PAST;
};
export {waitingText};
