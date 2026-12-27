/**
 * Two AIs that talk to each other. On one screen: the whole talk, line after line, each with the name of who said it, and
 * a marker over what is read. With `side`: the screen of ONE of the two, its name large and its last messages; that is
 * what the shot type `pair` puts on two machines.
 */
import type {Acts, ScreenDef} from '../core/types';
import {clockParts} from '../core/look';
import {SANS} from '../ui/fonts';
import {CheckIcon, StatusGlyphs} from '../ui/icons';
import {MarkerStroke} from '../ui/Marker';
import {Dots} from '../ui/parts';
import {anekWidth, exactText} from '../ui/text';
import {backOut, bump, clamp, easeInOut, easeOut, lerp, prog, type Rect} from '../ui/time';
import {C} from '../ui/tokens';
import {marked} from './mark';

export type Side = 'left' | 'right';
export type Said = {left: string} | {right: string};
export type TalkData = {
  app: 'talk';
  talk: Said[];
  names?: {left: string; right: string};
  title?: string;
  side?: Side;
  ask?: {left?: string; right?: string};
  button?: string;
  dark?: boolean;
  asleep?: boolean;
};
/** The two voices: yours warm violet, the other one cyan. Light on a dark screen, and their ink on a light one. */
export const HUE: Record<Side, {light: string; full: string; deep: string}> = {
  left: {light: '#B9A6FF', full: '#7B5CF0', deep: '#5B3FD6'},
  right: {light: '#7FE3F2', full: '#1597AE', deep: '#0F7587'},
};
export const sideOf = (s: Said): Side => ('left' in s ? 'left' : 'right');
export const textOf = (s: Said): string => ('left' in s ? s.left : s.right);
const NAMES = {left: 'YOUR AI', right: 'THE OTHER AI'};
const wrap = (text: string, room: number, size: number): string[] =>
  text.split(' ').reduce<string[]>((a, w) => {
    const last = a[a.length - 1];
    if (last !== undefined && anekWidth(`${last} ${w}`, size, 700) <= room) a[a.length - 1] = `${last} ${w}`;
    else a.push(w);
    return a;
  }, []);

/** Seconds a message is on its way from one machine to the other. */
export const FLY = 0.46;
/** When message n (from 0) sets off; -1000 when no action brings it. The last ones wait, in order. */
export const saysAt = (acts: Acts, n: number, total: number): {at: number; lands: number; from: number} => {
  const list = acts.list.filter((a) => a.act === 'say');
  const named = list.find((a) => Number(a.n) === n + 1);
  const free = list.filter((a) => a.n === undefined);
  const open = Array.from({length: total}, (_, i) => i).filter((i) => !list.some((a) => Number(a.n) === i + 1));
  const a = named ?? free[open.indexOf(n) - (open.length - free.length)];
  if (!a || a.at <= -900) return {at: -1000, lands: -1000, from: 0};
  const from = clamp(Number(a.from ?? 0), 0, 0.9);
  // `to`: only so far on its way at `until`; it is still in the air there
  const to = clamp(Number(a.to ?? 1), from + 0.05, 1);
  return {
    at: a.at,
    lands: a.until === undefined ? a.at + FLY * (1 - from) : a.at + ((a.until - a.at) * (1 - from)) / (to - from),
    from,
  };
};
const orbOf = (side: Side, t: number, size: number, busy: number) => {
  const c = HUE[side];
  const breathe = 1 + 0.04 * Math.sin(t * 2.6 + (side === 'left' ? 0 : 1.7)) + 0.1 * busy;
  return (
    <div style={{position: 'relative', width: size, height: size, flex: 'none'}}>
      <div
        style={{
          position: 'absolute',
          left: -size * 0.3,
          top: -size * 0.3,
          width: size * 1.6,
          height: size * 1.6,
          borderRadius: size,
          background: `radial-gradient(circle, ${c.full} 0%, transparent 66%)`,
          opacity: 0.5 + 0.5 * busy,
          transform: `scale(${breathe})`,
        }}
      />
      <div
        style={{
          position: 'absolute',
          left: 0,
          top: 0,
          width: size,
          height: size,
          borderRadius: size,
          background: `radial-gradient(circle at 34% 28%, #FFFFFF 0%, ${c.light} 26%, ${c.full} 62%, ${c.deep} 100%)`,
          transform: `scale(${breathe})`,
        }}
      />
    </div>
  );
};

// ---------------------------------------------------------------- the whole talk on one screen

const list = (d: TalkData, w: number, h: number) => {
  const tall = h > 1.2 * w;
  const W = tall ? 590 : 1200;
  const H = (h * W) / w;
  const top = tall ? 84 : 0;
  const head: Rect = {x: 0, y: top, w: W, h: tall ? 112 : 116};
  const pad = tall ? 26 : 60;
  const room = W - 2 * pad - (tall ? 30 : 60);
  const y0 = head.y + head.h + 22;
  const make = (size: number) => {
    let y = y0;
    const rows = d.talk.map((s) => {
      const lines = wrap(textOf(s), room, size);
      const r = {side: sideOf(s), lines, y, h: size * 0.86 + lines.length * size * 1.22 + size * 0.42};
      y += r.h + size * 0.3;
      return r;
    });
    return {rows, size, end: y};
  };
  let L = make(tall ? 66 : 92);
  while (L.end > H - 18 && L.size > (tall ? 38 : 50)) L = make(L.size - 2);
  return {tall, W, H, k: w / W, head, pad, room, ...L};
};
const Transcript = ({t, w, h, data: d, acts}: {t: number; w: number; h: number; data: TalkData; acts: Acts}) => {
  const L = list(d, w, h);
  const names = d.names ?? NAMES;
  const title = d.title ?? 'Their talk';
  const [, time] = clockParts();
  const free = acts.list.filter((a) => a.act === 'mark' && a.n === undefined).pop();
  const sizes = L.rows.map((r) => r.lines.reduce((s, l) => s + l.length, 0) + 4);
  const all = sizes.reduce((s, v) => s + v, 0);
  /** How far the marker is over row i. */
  const marked = (i: number): number => {
    const a = acts.list.filter((x) => x.act === 'mark' && Number(x.n) === i + 1).pop();
    if (a) return easeInOut(prog(t, a.at, a.until !== undefined ? a.until - a.at : 0.25 + sizes[i]! / 45));
    if (!free) return 0;
    const dur = free.until !== undefined ? free.until - free.at : all / 40;
    const before = sizes.slice(0, i).reduce((s, v) => s + v, 0);
    return prog(t, free.at + (dur * before) / all, (dur * (sizes[i]! - 3)) / all);
  };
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
          background: '#F3F5FA',
          fontFamily: SANS,
          color: C.ink,
          whiteSpace: 'pre',
        }}
      >
        {L.rows.map((r, i) => {
          const come = prog(t, saysAt(acts, i, d.talk.length).at, 0.2);
          if (come <= 0) return null;
          const c = HUE[r.side];
          const m = marked(i);
          const line = L.size * 1.22;
          const total = r.lines.reduce((s, l) => s + anekWidth(l, L.size, 700), 0);
          let gone = m * total;
          return (
            <div
              key={i}
              style={{
                position: 'absolute',
                left: L.pad,
                top: r.y,
                width: L.W - 2 * L.pad,
                height: r.h,
                opacity: clamp(come * 2),
                transform: `translateY(${(1 - backOut(come, 1)) * 50}px)`,
              }}
            >
              <div
                style={{
                  position: 'absolute',
                  left: 0,
                  top: 4,
                  width: 9,
                  height: r.h - 16,
                  borderRadius: 5,
                  background: c.full,
                }}
              />
              <div
                style={{
                  position: 'absolute',
                  left: 28,
                  top: 0,
                  height: L.size * 0.8,
                  display: 'flex',
                  alignItems: 'center',
                  fontSize: Math.max(30, L.size * 0.6),
                  fontWeight: 800,
                  color: c.deep,
                }}
              >
                {names[r.side]}
              </div>
              {r.lines.map((l, n) => {
                const width = anekWidth(l, L.size, 700);
                const p = clamp(gone / width);
                gone -= width;
                const y = L.size * 0.86 + n * line;
                return (
                  <div key={n}>
                    <MarkerStroke
                      box={{x: 28, y: y + line * 0.07, w: width, h: L.size * 1.06}}
                      p={p}
                      seed={5 * i + n + 2}
                    />
                    <div
                      style={{
                        position: 'absolute',
                        left: 28,
                        top: y,
                        height: line,
                        lineHeight: `${line}px`,
                        fontSize: L.size,
                        fontWeight: 700,
                        ...exactText,
                      }}
                    >
                      {l}
                    </div>
                  </div>
                );
              })}
            </div>
          );
        })}
        {L.tall && (
          <div style={{position: 'absolute', left: 0, top: 0, width: L.W, height: 86, background: C.card}}>
            <div style={{position: 'absolute', left: 44, top: 22, fontSize: 34, fontWeight: 700}}>{time}</div>
            <div style={{position: 'absolute', right: 40, top: 28}}>
              <StatusGlyphs color={C.ink} />
            </div>
          </div>
        )}
        <div
          style={{
            position: 'absolute',
            left: 0,
            top: L.head.y,
            width: L.W,
            height: L.head.h,
            boxSizing: 'border-box',
            background: C.card,
            borderBottom: `2px solid ${C.line}`,
            display: 'flex',
            alignItems: 'center',
            paddingLeft: L.pad,
            gap: 14,
            fontSize: Math.min(56, (L.W - 2 * L.pad - 110) / anekWidth(title, 1, 800)),
            fontWeight: 800,
          }}
        >
          <div style={{display: 'flex', gap: 0}}>
            {orbOf('left', t, 40, 0)}
            <div style={{marginLeft: -10}}>{orbOf('right', t, 40, 0)}</div>
          </div>
          <span>{title}</span>
        </div>
      </div>
    </div>
  );
};

// ---------------------------------------------------------------- one of the two

const S = 1000;
export const HEAD = 172;
const tallOf = (w: number, h: number): boolean => h > 1.2 * w;
/** Where the messages stand on this machine at time t: the newest whole at the foot, older ones above it while there is room. */
export const bubbles = (d: TalkData, w: number, h: number, acts: Acts, t: number) => {
  const H = (h * S) / w;
  const size = 102;
  const room = S - 2 * 34 - 2 * 40;
  const shown = d.talk.map((s, i) => {
    const mine = sideOf(s) === d.side;
    const {at, lands} = saysAt(acts, i, d.talk.length);
    return {i, mine, text: textOf(s), at: mine ? at : lands};
  });
  const box = (text: string) => {
    let z = size;
    let lines = wrap(text, room, z);
    while ((lines.length > 3 || lines.some((l) => anekWidth(l, z, 700) > room)) && z > 72) {
      z -= 4;
      lines = wrap(text, room, z);
    }
    return {
      size: z,
      lines,
      w: Math.max(...lines.map((l) => anekWidth(l, z, 700))) + 80,
      h: lines.length * z * 1.12 + 42,
    };
  };
  const there = shown.filter((m) => t >= m.at);
  // a new message pushes the old ones up as it comes
  // on an upright phone the talk begins under the name, as in a chat: its lower half lies under the caption
  let y = tallOf(w, h)
    ? HEAD + 34 + there.reduce((v, m) => v + (box(m.text).h + 26) * (m.at <= -900 ? 1 : easeOut(prog(t, m.at, 0.2))), 0)
    : H - 34;
  const out: (ReturnType<typeof box> & {i: number; mine: boolean; at: number; x: number; y: number; p: number})[] = [];
  for (const m of [...there].reverse()) {
    const b = box(m.text);
    const p = m.at <= -900 ? 1 : prog(t, m.at, 0.2);
    y -= b.h * easeOut(p);
    out.push({...b, i: m.i, mine: m.mine, at: m.at, p, x: m.mine ? S - 34 - b.w : 34, y});
    y -= 26 * easeOut(p);
  }
  return {H, list: out};
};
const One = ({t, w, h, data: d, acts}: {t: number; w: number; h: number; data: TalkData; acts: Acts}) => {
  const side = d.side!;
  const c = HUE[side];
  const k = w / S;
  const {H, list: all} = bubbles(d, w, h, acts, t);
  const name = (d.names ?? NAMES)[side];
  const wake = acts.list.find((a) => a.act === 'wake' && (a.side === undefined || a.side === side));
  const power = wake ? prog(t, wake.at, 0.3) : d.asleep ? 0 : 1;
  const ask = d.ask?.[side];
  const yes = acts.list.find((a) => a.act === 'yes' && (a.side === undefined || a.side === side));
  const said = yes ? prog(t, yes.at, 0.16) : 0;
  const think = acts.list.find((a) => a.act === 'think' && (a.side === undefined || a.side === side) && t >= a.at);
  const next = Math.min(
    Infinity,
    ...d.talk
      .map((s, i) => (sideOf(s) === side ? saysAt(acts, i, d.talk.length).at : Infinity))
      .filter((v) => v > (think?.at ?? 0)),
  );
  const thinking = think && t < next && t < (think.until ?? Infinity);
  const busy = all.reduce((v, m) => Math.max(v, m.at > -900 ? bump(t, m.at - 0.03, 0.6) : 0), thinking ? 0.6 : 0);
  const [bg0, bg1, ink] = d.dark ? ['#1B2233', '#0D111C', '#F1F3FA'] : ['#F8FAFE', '#DEE5F1', C.ink];
  // its name stands large in the middle until the first message sets off
  const tall = tallOf(w, h);
  const quiet = !all.length && !ask && !d.talk.some((_, i) => t >= saysAt(acts, i, d.talk.length).at);
  const ns = Math.min(quiet ? 176 : 124, (S - (quiet ? 90 : 230)) / anekWidth(name, 1, 800));
  const q = ask
    ? (() => {
        let z = 104;
        while (wrap(ask, S - 110, z).length > 2 || wrap(ask, S - 110, z).some((l) => anekWidth(l, z, 700) > S - 110))
          z -= 4;
        return {z, lines: wrap(ask, S - 110, z)};
      })()
    : null;
  return (
    <div style={{position: 'relative', width: w, height: h, overflow: 'hidden', background: C.off}}>
      {power > 0 && (
        <div
          style={{
            position: 'absolute',
            left: 0,
            top: 0,
            width: S,
            height: H,
            transform: `scale(${k})`,
            transformOrigin: '0 0',
            background: `radial-gradient(ellipse 90% 90% at 50% ${quiet ? 40 : 0}%, ${bg0} 0%, ${bg1} 100%)`,
            fontFamily: SANS,
            color: ink,
            whiteSpace: 'pre',
            opacity: power,
            filter: wake ? `brightness(${1 + 0.8 * bump(t, wake.at, 0.35)})` : undefined,
          }}
        >
          {quiet ? (
            <>
              <div
                style={{
                  position: 'absolute',
                  left: S / 2 - 105,
                  top: H * (tall ? 0.29 : 0.4) - 125,
                  transform: `scale(${lerp(0.5, 1, backOut(power))})`,
                }}
              >
                {orbOf(side, t, 210, wake ? bump(t, wake.at, 0.9) : 0)}
              </div>
              <div
                style={{
                  position: 'absolute',
                  left: 0,
                  top: H * (tall ? 0.39 : 0.66),
                  width: S,
                  textAlign: 'center',
                  fontSize: ns,
                  lineHeight: 1.1,
                  fontWeight: 800,
                }}
              >
                {name}
              </div>
            </>
          ) : (
            <>
              {all.map((m) => (
                <div
                  key={m.i}
                  style={{
                    position: 'absolute',
                    left: m.x,
                    top: m.y,
                    width: m.w,
                    height: m.h,
                    boxSizing: 'border-box',
                    padding: '0 40px',
                    borderRadius: m.mine ? '46px 46px 12px 46px' : '46px 46px 46px 12px',
                    background: m.mine
                      ? `linear-gradient(180deg, ${c.full}, ${c.deep})`
                      : HUE[side === 'left' ? 'right' : 'left'].deep,
                    color: '#FFFFFF',
                    display: 'flex',
                    flexDirection: 'column',
                    justifyContent: 'center',
                    fontSize: m.size,
                    lineHeight: 1.12,
                    fontWeight: 700,
                    opacity: clamp(m.p * 2.5) * clamp((m.y - HEAD) / 24 + 0.5),
                    transform: `scale(${lerp(0.7, 1, backOut(m.p))})`,
                    transformOrigin: m.mine ? '100% 100%' : '0 100%',
                    boxShadow: `0 0 ${90 * bump(t, m.at, 0.7)}px ${26 * bump(t, m.at, 0.7)}px ${HUE[m.mine ? side : side === 'left' ? 'right' : 'left'].light}`,
                    ...exactText,
                  }}
                >
                  {m.lines.map((l, n) => (
                    <div key={n}>{l}</div>
                  ))}
                </div>
              ))}
              {thinking && (
                <div
                  style={{
                    position: 'absolute',
                    right: 34,
                    top: tall
                      ? (all.length ? Math.max(...all.map((m) => m.y + m.h)) : HEAD) + 26
                      : Math.max(HEAD + 14, (all[0]?.y ?? H) - 124),
                    width: 190,
                    height: 104,
                    borderRadius: 46,
                    background: c.deep,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  <Dots t={t} size={26} color="#FFFFFF" />
                </div>
              )}
              {q && (
                <>
                  <div
                    style={{
                      position: 'absolute',
                      left: 0,
                      top: HEAD + 20,
                      width: S,
                      textAlign: 'center',
                      fontSize: q.z,
                      lineHeight: 1.12,
                      fontWeight: 700,
                    }}
                  >
                    {q.lines.map((l, n) => (
                      <div key={n}>{l}</div>
                    ))}
                  </div>
                  <div
                    style={{
                      position: 'absolute',
                      left: S / 2 - 250,
                      top: H - 200,
                      width: 500,
                      height: 160,
                      borderRadius: 80,
                      background:
                        said > 0
                          ? `linear-gradient(180deg, #25AF78, #15875A)`
                          : `linear-gradient(180deg, ${c.full}, ${c.deep})`,
                      color: '#FFFFFF',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: 22,
                      fontSize: 116,
                      fontWeight: 800,
                      transform: `scale(${1 - 0.1 * (yes ? bump(t, yes.at - 0.07, 0.2) : 0) + 0.04 * said})`,
                      boxShadow:
                        said > 0
                          ? `0 0 ${60 + 60 * bump(t, yes!.at, 0.6)}px 16px rgba(50,210,140,.6)`
                          : '0 12px 30px rgba(0,0,0,.25)',
                    }}
                  >
                    {said > 0 && <CheckIcon size={116} color="#FFFFFF" />}
                    {d.button ?? 'Yes'}
                  </div>
                </>
              )}
              <div
                style={{
                  position: 'absolute',
                  left: 0,
                  top: 0,
                  width: S,
                  height: HEAD,
                  background: d.dark ? 'rgba(27,34,51,.96)' : 'rgba(248,250,254,.97)',
                  borderBottom: `3px solid ${d.dark ? '#33405C' : C.line}`,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 34,
                  fontSize: ns,
                  fontWeight: 800,
                }}
              >
                {orbOf(side, t, 92, busy)}
                <span>{name}</span>
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
};

export const talk: ScreenDef<TalkData> = marked({
  app: 'talk',
  does: 'what two AIs say to each other, line after line with their names, on one phone or laptop (on two machines: shot type "pair")',
  fields: {
    'talk!': 'in order, each {"left": text} (yours) or {"right": text} (the other one)',
    names: '{"left": "YOUR AI", "right": "FRIEND\'S AI"}',
    title: 'over the talk, default "Their talk"',
    side: 'only one of the two: "left" or "right" (pair does it)',
    ask: 'with side: {"left": "Connect with Ravi?"} and a Yes button',
    button: 'its word, default "Yes"',
    dark: 'with side: a dark screen',
    asleep: 'with side: dark until "wake"',
  },
  acts: {
    say: {
      does: 'a message comes (without n the last ones wait, in order)',
      sound: 'fly@-22 + bubble@-24',
      args: {
        n: 'its number, from 1',
        from: 'pair: this share of its way is done already, 0 to 0.9: it is in the air on the first frame',
        to: 'pair, with "until": only this share of its way is done then, 0 to 1: it is still in the air on the last frame',
      },
      frames: 16,
    },
    mark: {
      does: 'the marker runs over a message; without n over all of them, one after the other, to "until"',
      sound: 'marker@-23',
      args: {n: 'its number, from 1'},
      frames: 14,
    },
    think: {does: 'three dots: it is working', args: {side: 'left or right'}, frames: 6},
    yes: {
      does: 'the Yes button is pressed and turns green',
      sound: 'click@-18 + confirm@-22',
      args: {side: 'left or right; without it both'},
      frames: 8,
    },
    wake: {
      does: 'the dark screen comes on',
      sound: 'power_on@-24',
      args: {side: 'left or right; without it both'},
      frames: 10,
    },
  },
  check: (d) => {
    if (!Array.isArray(d.talk) || d.talk.some((s) => typeof textOf(s) !== 'string'))
      return ['"talk" is a list of {"left": text} or {"right": text}'];
    const out: string[] = [];
    if (!d.side && !d.talk.length) out.push('"talk" is empty');
    for (const s of d.talk)
      if (textOf(s).length > 44) out.push(`"${textOf(s)}" is too long for a message (44 letters)`);
    if (!d.side && d.talk.length > 6) out.push(`${d.talk.length} messages; 6 at most can be read`);
    return out;
  },
  parts: ({w, h, data: d, acts}) => {
    if (d.side) {
      const k = w / S;
      const {H, list: all} = bubbles(d, w, h, acts, 1e5);
      const up = (r: Rect): Rect => ({x: r.x * k, y: r.y * k, w: r.w * k, h: r.h * k});
      return {
        all: {x: 0, y: 0, w, h},
        name: up({x: 0, y: 0, w: S, h: HEAD}),
        ...(d.ask?.[d.side] ? {yes: up({x: S / 2 - 250, y: H - 200, w: 500, h: 160})} : {}),
        ...Object.fromEntries(all.filter((m) => m.y > 0).map((m) => [`m${m.i + 1}`, up(m)])),
      };
    }
    const L = list(d, w, h);
    const up = (r: Rect): Rect => ({x: r.x * L.k, y: r.y * L.k, w: r.w * L.k, h: r.h * L.k});
    const end = L.rows[L.rows.length - 1]!;
    return {
      all: up({x: 0, y: L.head.y, w: L.W, h: end.y + end.h - L.head.y}),
      talk: up({x: 8, y: L.rows[0]!.y - 8, w: L.W - 16, h: end.y + end.h - L.rows[0]!.y + 8}),
      title: up(L.head),
      ...Object.fromEntries(L.rows.map((r, i) => [`m${i + 1}`, up({x: 8, y: r.y - 4, w: L.W - 16, h: r.h})])),
    };
  },
  line: () => 'all',
  draw: (p) => (p.data.side ? <One {...p} /> : <Transcript {...p} />),
});
