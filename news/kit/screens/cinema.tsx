/**
 * A film that plays on a screen: a big wall screen, a laptop, a phone. Its cards of large words over a warm evening, one
 * after the other, a bar with the time; dark and waiting before it, red when it starts by mistake. A word can stand covered
 * until a cue and be rubbed out and written anew. On a screen that is out of focus only its words are drawn.
 */
import {type CSSProperties, type ReactNode} from 'react';
import {clusters} from '../../../src/video/kit/text';
import {indicWidth, scriptOf, WIDTH_SLACK} from '../../../src/video/kit/scripts';
import {actsOf, letters, PAST} from '../core/acts';
import {splitGold} from '../core/look';
import type {Extras} from '../core/schema';
import type {Acts, PlannedAct, ScreenDef} from '../core/types';
import {BOTH, TELUGU} from '../ui/fonts';
import {mix} from '../ui/look';
import {SERIF} from '../ui/serif';
import {SERIF_CHARS, SERIF_WIDTHS} from '../ui/serif-widths.gen';
import {anekWidth} from '../ui/text';
import {bump, caretOn, clamp, easeInOut, hash, lerp, prog, type Rect} from '../ui/time';
import {C} from '../ui/tokens';
import {pageOf, Window} from './desk-window';

export type FilmCard = {lines: string[]; by?: string};
export type CinemaData = {
  app: 'cinema';
  cards?: FilmCard[];
  off?: boolean;
  sign?: boolean;
  name?: string;
  length?: string;
  time?: string;
  playing?: boolean;
  hidden?: string | string[];
  clear?: 'left' | 'right';
  veil?: 'blur' | 'cover';
  /** Set by the planner from the photograph. */ soft?: boolean;
};
type Canvas = {w: number; h: number; big: number; cut: number};

// ---------------------------------------------------------------- colours: the kit's own, deep and warm

const see = (c: string, a: number) => mix(c, c, 0).replace('rgb(', 'rgba(').replace(')', `,${a})`);
const INK = mix(C.paper, C.database, 0.13);
const DUSK = `linear-gradient(180deg, ${mix(mix(C.danger, C.violet, 0.5), C.off, 0.84)} 0%, ${mix(C.danger, C.off, 0.76)} 46%, ${mix(mix(C.danger, C.database, 0.42), C.off, 0.53)} 82%, ${mix(mix(C.danger, C.database, 0.6), C.off, 0.34)} 100%)`;
const RED = `linear-gradient(180deg, ${mix(C.danger, C.off, 0.44)} 0%, ${mix(mix(C.danger, C.database, 0.06), C.off, 0.1)} 50%, ${mix(mix(C.danger, C.database, 0.12), C.off, 0.34)} 100%)`;
const DARK = `radial-gradient(ellipse 80% 90% at 50% 46%, ${mix(C.off, C.monitorLine, 0.42)} 0%, ${mix(C.off, C.monitorLine, 0.1)} 100%)`;

// ---------------------------------------------------------------- words

type Tok = {text: string; gold: boolean; space: boolean; lead: string; core: string; tail: string};
const bare = (s: string) =>
  s
    .normalize('NFC')
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}]/gu, '');
/** "and [[Ramesh]]," -> its words; what stands in [[ ]] and the film's gold value are gold. */
const tokens = (line: string): Tok[] => {
  const out: Tok[] = [];
  let space = false;
  line
    .split(/\[\[(.*?)\]\]/)
    .flatMap((r, i) => (i % 2 ? [[r, true] as const] : splitGold(r).map((p, n) => [p, n % 2 === 1] as const)))
    .forEach(([run, gold]) =>
      run.split(/(\s+)/).forEach((text) => {
        if (!text) return;
        if (/^\s+$/.test(text)) return void (space = true);
        const [, lead, core, tail] = text.match(/^([^\p{L}\p{M}\p{N}]*)(.*?)([^\p{L}\p{M}\p{N}]*)$/su)!;
        out.push({text, gold, space: space && out.length > 0, lead: lead!, core: core!, tail: tail!});
        space = false;
      }),
    );
  return out;
};
const at = new Map(Array.from(SERIF_CHARS, (c, i) => [c, SERIF_WIDTHS[i]!] as const));
const wide = (text: string, size: number): number => {
  const script = scriptOf(text);
  return script
    ? indicWidth(text, size, script, ['heavy']) * (1 + WIDTH_SLACK)
    : (Array.from(text).reduce((s, c) => s + (at.get(c) ?? 600), 0) * size) / 1000;
};
const GAP = wide(' ', 1);

const onCard = (a: PlannedAct, card: number) => a.card === undefined || Number(a.card) === card + 1;
const spans = (a: PlannedAct, from: string, to: string): number[] =>
  letters('x'.repeat(clusters(from).length + clusters(to).length), 'phone', a);
/** A word that is rubbed out and written anew: what stands there at time t, and how wide its place is (at size 1). */
const wordAt = (
  tok: Tok,
  card: number,
  acts: Acts,
  t: number,
): {text: string; room: number | null; writing: boolean} => {
  let text = tok.core;
  let room: number | null = null;
  for (const a of acts.list) {
    if (a.act !== 'write' || !onCard(a, card) || bare(String(a.word)) !== bare(text)) continue;
    const to = String(a.to);
    room = wide(text, 1); // its place is measured from the first frame on, so that nothing jumps when the writing begins
    if (a.at <= PAST) {
      text = to;
      room = wide(to, 1);
      continue;
    }
    if (t < a.at - 1e-6) break;
    const [old, neu] = [clusters(text), clusters(to)];
    const all = spans(a, text, to);
    const n = all.filter((x) => x <= t + 1e-6).length;
    const last = all[all.length - 1]!;
    if (n < all.length || t < last + 0.25) {
      const p = easeInOut(prog(t, all[Math.max(0, old.length - 1)]!, Math.max(0.2, last - all[old.length - 1]! + 0.2)));
      return {
        text: n <= old.length ? old.slice(0, old.length - n).join('') : neu.slice(0, n - old.length).join(''),
        room: Math.max(lerp(room, wide(to, 1), p), n > old.length ? wide(neu.slice(0, n - old.length).join(''), 1) : 0),
        writing: true,
      };
    }
    text = to;
    room = wide(to, 1);
  }
  return {text, room, writing: false};
};
/** Everything that stands in this word's place in the course of the shot. */
const namesOf = (tok: Tok, card: number, acts: Acts): string[] => {
  const out = [tok.core];
  for (const a of acts.list)
    if (a.act === 'write' && onCard(a, card) && bare(String(a.word)) === bare(out[out.length - 1]!))
      out.push(String(a.to));
  return out;
};
/** How far a word is covered, 0..1. What `show` brings is covered before it. */
const veilAt = (tok: Tok, card: number, data: CinemaData, acts: Acts, t: number): number => {
  const names = namesOf(tok, card, acts).map(bare);
  if (!names[0]) return 0;
  const mine = acts.list.filter(
    (a) => (a.act === 'show' || a.act === 'hide') && onCard(a, card) && names.includes(bare(String(a.word))),
  );
  let v = [data.hidden ?? []].flat().some((x) => names.includes(bare(x))) || mine[0]?.act === 'show' ? 1 : 0;
  for (const a of mine) if (t >= a.at) v = lerp(v, a.act === 'hide' ? 1 : 0, easeInOut(prog(t, a.at, 0.3)));
  return v;
};

// ---------------------------------------------------------------- where everything stands

const PHONE = 590;
const stage = (d: CinemaData, {w, h, big, cut}: Canvas, acts: Acts) => {
  const tall = h > 1.2 * w;
  const W = (tall ? PHONE : 1200) / big;
  const k = w / W;
  const H = h / k;
  const page = d.name ? pageOf(w, h, 1200 / W, 0) : null;
  const top = page?.head ?? 0;
  const bar = !d.soft && d.length !== undefined;
  // a phone's lower part lies under the thumbs and the caption: its film stands in the upper half
  const foot = tall ? top + (H - top) * 0.5 : H;
  const line = foot - (tall ? 30 : 62);
  const label = acts.list.some((a) => a.act === 'alarm' && a.text !== undefined) ? (tall ? 84 : 122) : 0;
  const pad = tall ? 30 : 56;
  // something stands before a side of the screen: the words keep out of a fifth of it
  const free = d.clear ? 0.2 * W : 0;
  return {
    tall,
    W,
    H,
    k,
    page,
    top,
    bar,
    line,
    label,
    pad,
    room: W - 2 * pad - free,
    mid: W / 2 + (d.clear === 'left' ? free / 2 : -free / 2),
    y0: Math.max(top, cut / k) + 20 + label,
    y1: bar || (!d.soft && acts.has('pause')) ? line - (tall ? 40 : 46) : foot - 22,
  };
};
type Stage = ReturnType<typeof stage>;
const LARGE = {wide: 176, tall: 122};
/** As large as a server's large lines at least: 74 of 960. */
const LEAST = {wide: 92, tall: 60};
const layCard = (card: FilmCard, n: number, L: Stage, acts: Acts) => {
  const rows = card.lines.map((l) => {
    const toks = tokens(l);
    const width = toks.reduce(
      (s, x) =>
        s +
        (x.space ? GAP : 0) +
        wide(x.lead, 1) +
        wide(x.tail, 1) +
        Math.max(...namesOf(x, n, acts).map((v) => wide(v, 1))),
      0,
    );
    return {toks, width, high: toks.some((x) => namesOf(x, n, acts).some(scriptOf)) ? 1.42 : 1.16};
  });
  const {room} = L;
  const by = card.by
    ? Math.min(
        L.tall ? 44 : 62,
        room /
          Math.max(
            0.01,
            card.by
              .split(' ')
              .reduce((s, w, i) => s + (i ? 0.25 : 0) + (scriptOf(w) ? wide(w, 1) : anekWidth(w, 1, 700)), 0),
          ),
      )
    : 0;
  // Telugu letters reach far below their line
  const gap = rows[rows.length - 1]!.high > 1.2 ? 26 : 12;
  const under = by * 1.5 + (by ? gap : 0);
  const high = rows.reduce((s, r) => s + r.high, 0);
  const size = Math.min(
    L.tall ? LARGE.tall : LARGE.wide,
    room / Math.max(0.01, ...rows.map((r) => r.width)),
    (L.y1 - L.y0 - under) / high,
  );
  let y = (L.y0 + L.y1 - high * size - under) / 2;
  const placed = rows.map((r) => {
    const o = {...r, y, h: r.high * size};
    y += o.h;
    return o;
  });
  return {rows: placed, size, by, byY: y + gap, end: y + under};
};

// ---------------------------------------------------------------- the film's own time

const seconds = (s: string): number => {
  const [m, x] = s.split(':').map(Number);
  return m! * 60 + x!;
};
const clock = (s: number): string => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
/** Is there a picture, does it run, how long has it run. */
const stateAt = (d: CinemaData, acts: Acts, t: number) => {
  const first = acts.list.find((a) => a.act === 'play' || a.act === 'pause');
  let on = d.off ? 0 : 1;
  let lit = !d.off;
  let runs = lit && (d.playing ?? first?.act === 'pause');
  let since = 0;
  let ran = 0;
  let red = 0;
  let still = !runs && d.length !== undefined && lit ? 1 : 0;
  for (const a of acts.list) {
    if (t < a.at - 1e-6) break;
    const when = Math.max(0, a.at);
    const stop = () => {
      if (runs) ran += when - since;
      runs = false;
    };
    const go = () => {
      if (!runs) since = when;
      runs = true;
    };
    if (['play', 'wake', 'alarm'].includes(a.act) && !lit) {
      lit = true;
      on = prog(t, a.at - 1 / 30, 0.3);
      if (a.act !== 'wake') go();
    }
    if (a.act === 'play') {
      go();
      still *= 1 - prog(t, a.at, 0.2);
    }
    if (a.act === 'pause') {
      stop();
      still = prog(t, a.at, 0.2);
    }
    if (a.act === 'alarm') {
      go();
      still *= 1 - prog(t, a.at, 0.2);
    }
    if (a.act === 'alarm') red = Math.max(red, prog(t, a.at, 0.16));
    if (a.act === 'off') {
      stop();
      lit = false;
      on *= 1 - prog(t, a.at, 0.25);
      red *= 1 - prog(t, a.at, 0.25);
    }
  }
  return {on, lit, runs, ran: ran + (runs ? Math.max(0, t - since) : 0), red, still};
};
/** The last cards wait for their `next`, in order. */
const cardsAt = (n: number, acts: Acts, t: number): {i: number; alpha: number; rise: number}[] => {
  const turns = acts.list.filter((a) => a.act === 'next').slice(0, Math.max(0, n - 1)); // a later closer shot may bring more cards, and their `next`
  const start = n - 1 - turns.length;
  return Array.from({length: n}, (_, i) => {
    if (i < start) return {i, alpha: 0, rise: 0};
    const [come, go] = [i === start ? undefined : turns[i - start - 1], turns[i - start]];
    const into = come && come.at > PAST ? easeInOut(prog(t, come.at + 0.2, 0.33)) : 1;
    return {i, alpha: into * (go ? 1 - easeInOut(prog(t, go.at, 0.3)) : 1), rise: 1 - into};
  }).filter((c) => c.alpha > 0.002);
};

// ---------------------------------------------------------------- drawing

/** Strings of lights far behind the words, out of focus; they drift while the film runs. */
const Lights = ({
  W,
  H,
  top,
  ran,
  soft,
  red,
}: {
  W: number;
  H: number;
  top: number;
  ran: number;
  soft?: boolean;
  red: number;
}) => {
  const n = 17;
  const tall = H > W;
  const discs = Array.from({length: n}, (_, i) => {
    const low = i % 3 === 2;
    const r = (tall ? 0.09 : 0.052) * W * (0.55 + 0.9 * hash(i, 3));
    const x = ((i + 0.5 + 0.7 * (hash(i, 1) - 0.5)) / n) * W * 1.04 - 0.02 * W;
    // two garlands hang from above, some lights stand low
    const y = low
      ? H - (H - top) * (0.02 + 0.13 * hash(i, 2))
      : top + (H - top) * (0.04 + 0.1 * Math.abs(Math.sin((Math.PI * 2 * x) / W)) + 0.05 * hash(i, 2));
    const c = see(
      mix(mix(C.database, C.danger, 0.45 * hash(i, 5)), C.danger, 0.6 * red),
      (low ? 0.2 : 0.3) * (0.6 + 0.6 * hash(i, 4)),
    );
    const edge = soft ? `${c} 0%, transparent 72%` : `${c} 0%, ${c} 58%, transparent 66%`;
    return `radial-gradient(circle ${r.toFixed(1)}px at ${(x + (ran * (6 + 9 * hash(i, 6)) * W) / 1200).toFixed(2)}px ${(y - (ran * 3 * W) / 1200).toFixed(2)}px, ${edge})`;
  });
  return <div style={{position: 'absolute', inset: 0, background: discs.join(', ')}} />;
};
const Triangle = ({size, color}: {size: number; color: string}) => (
  <svg width={size} height={size} viewBox="0 0 24 24" style={{display: 'block', overflow: 'visible'}}>
    <path
      d="M8 5.200v13.600a.9.9 0 0 0 1.400.75l10.200-6.800a.9.9 0 0 0 0-1.500L9.400 4.450A.9.9 0 0 0 8 5.200z"
      fill={color}
    />
  </svg>
);
const Bars = ({size, color}: {size: number; color: string}) => (
  <svg width={size} height={size} viewBox="0 0 24 24" style={{display: 'block'}}>
    <rect x="6" y="4.500" width="4.400" height="15" rx="1.300" fill={color} />
    <rect x="13.600" y="4.500" width="4.400" height="15" rx="1.300" fill={color} />
  </svg>
);

/** Where the picture itself is out of focus a covered word is a row of soft spots of light, one for each letter. */
const smudge = (n: number, color: string) =>
  Array.from(
    {length: n},
    (_, i) =>
      `radial-gradient(ellipse ${(62 / n).toFixed(1)}% ${(i ? 27 : 38) + 7 * (i % 3)}% at ${(12 + (76 * (i + 0.5)) / n).toFixed(1)}% ${i % 2 ? 54 : 51}%, ${see(color, 0.5)} 0%, ${see(color, 0.3)} 45%, transparent 100%)`,
  ).join(', ');

const Word = ({
  tok,
  card,
  data,
  acts,
  t,
  size,
}: {
  tok: Tok;
  card: number;
  data: CinemaData;
  acts: Acts;
  t: number;
  size: number;
}) => {
  const {text, room, writing} = wordAt(tok, card, acts, t);
  const v = veilAt(tok, card, data, acts, t);
  const color = tok.gold ? C.gold : INK;
  const shade: CSSProperties = {
    color,
    textShadow: tok.gold
      ? `0 0 ${size * 0.34}px ${see(C.gold, 0.42)}, 0 ${size * 0.03}px ${size * 0.12}px ${see(C.off, 0.6)}`
      : `0 ${size * 0.03}px ${size * 0.14}px ${see(C.off, 0.62)}`,
  };
  const space = tok.space ? ' ' : '';
  const place: CSSProperties =
    room === null
      ? {position: 'relative', display: 'inline-block'}
      : {position: 'relative', display: 'inline-block', width: room * size, textAlign: 'left', fontKerning: 'none'};
  const cover = data.veil === 'cover' && !data.soft;
  return (
    <>
      {space}
      <span style={shade}>{tok.lead}</span>
      <span style={{...place, ...shade}}>
        {v < 1 && <span style={{opacity: 1 - v}}>{text}</span>}
        {writing && !data.soft && (
          <span style={{display: 'inline-block', width: 0, height: 0, position: 'relative'}}>
            <span
              style={{
                position: 'absolute',
                left: size * 0.03,
                bottom: -size * 0.12,
                width: Math.max(5, size * 0.055),
                height: size * 0.92,
                borderRadius: size * 0.03,
                background: color,
                opacity: caretOn(t) ? 1 : 0.55,
              }}
            />
          </span>
        )}
        {/* its letters are not drawn, only their light: nobody reads them */}
        {v > 0 && !cover && !data.soft && (
          <span
            style={{
              position: v < 1 ? 'absolute' : 'relative',
              left: 0,
              top: 0,
              opacity: v,
              WebkitTextFillColor: 'transparent',
              textShadow: `0 0 ${size * 0.5}px ${color}, 0 0 ${size * 0.36}px ${see(color, 0.6)}`,
            }}
          >
            {text}
          </span>
        )}
        {v > 0 && (cover || data.soft) && (
          <span style={{visibility: 'hidden', position: v < 1 ? 'absolute' : 'relative', left: 0, top: 0}}>{text}</span>
        )}
        {v > 0 && data.soft && (
          <span
            style={{
              position: 'absolute',
              left: -size * 0.3,
              right: -size * 0.3,
              top: 0,
              bottom: 0,
              opacity: v,
              background: smudge(clusters(text).length, color),
            }}
          />
        )}
        {v > 0 && cover && (
          <span
            style={{
              position: 'absolute',
              left: -size * 0.1,
              width: `calc(${100 * v}% + ${size * 0.2 * v}px)`,
              top: '9%',
              bottom: '7%',
              borderRadius: size * 0.12,
              background: `linear-gradient(180deg, ${mix(C.database, C.paper, 0.22)}, ${mix(C.database, C.danger, 0.24)})`,
              boxShadow: `0 ${size * 0.04}px ${size * 0.16}px ${see(C.off, 0.55)}`,
            }}
          />
        )}
      </span>
      {tok.tail && (
        <span style={{...shade, position: 'relative', left: slack(tok, card, acts, t) * size}}>{tok.tail}</span>
      )}
    </>
  );
};

/** While a word is written the comma after it stands behind its last letter, as in any text: how far it moves (at size 1). */
const slack = (tok: Tok | undefined, card: number, acts: Acts, t: number): number => {
  if (!tok) return 0;
  const {text, room, writing} = wordAt(tok, card, acts, t);
  return writing ? Math.min(0, wide(text, 1) - room!) : 0;
};

const Card = ({
  data,
  i,
  L,
  acts,
  t,
  alpha,
  rise,
}: {
  data: CinemaData;
  i: number;
  L: Stage;
  acts: Acts;
  t: number;
  alpha: number;
  rise: number;
}): ReactNode => {
  const card = data.cards![i]!;
  const c = layCard(card, i, L, acts);
  return (
    <div
      style={{
        position: 'absolute',
        inset: 0,
        opacity: alpha,
        transform: `translateY(${rise * 14}px)`,
        textAlign: 'center',
        whiteSpace: 'pre',
      }}
    >
      {c.rows.map((r, n) => (
        <div
          key={n}
          style={{
            position: 'absolute',
            left: L.mid - L.W / 2,
            top: r.y,
            width: L.W,
            height: r.h,
            lineHeight: `${r.h}px`,
            fontFamily: `${SERIF}, ${TELUGU}`,
            fontWeight: 700,
            fontSize: c.size,
          }}
        >
          {r.toks.map((tok, k) => {
            const word = <Word key={k} tok={tok} card={i} data={data} acts={acts} t={t} size={c.size} />;
            // "[[Ramesh]],": the comma is a piece of its own
            const by = tok.core || tok.space ? 0 : slack(r.toks[k - 1], i, acts, t);
            return by ? (
              <span key={k} style={{position: 'relative', left: by * c.size}}>
                {word}
              </span>
            ) : (
              word
            );
          })}
        </div>
      ))}
      {card.by && (
        <div
          style={{
            position: 'absolute',
            left: L.mid - L.W / 2,
            top: c.byY,
            width: L.W,
            height: c.by * 1.5,
            lineHeight: `${c.by * 1.5}px`,
            fontFamily: BOTH,
            fontWeight: 700,
            fontSize: c.by,
            color: mix(INK, C.database, 0.42),
            textShadow: `0 2px ${c.by * 0.2}px ${see(C.off, 0.7)}`,
          }}
        >
          {splitGold(card.by).map((p, n) =>
            n % 2 ? (
              <span key={n} style={{color: C.gold}}>
                {p}
              </span>
            ) : (
              p
            ),
          )}
        </div>
      )}
    </div>
  );
};

const draw: ScreenDef<CinemaData>['draw'] = ({t, w, h, data, acts, big, cut}) => {
  const L = stage(data, {w, h, big, cut}, acts);
  const s = stateAt(data, acts, t);
  const {W, H, top} = L;
  const signs = acts.list.filter((a) => a.act === 'sign');
  const waits =
    signs.reduce(
      (v, a) => Math.max(v, easeInOut(prog(t, a.at, 0.3)) * (1 - easeInOut(prog(t, a.until ?? a.at + 1.1, 0.35)))),
      data.sign ? 1 : 0,
    ) *
    (1 - s.on);
  const alarm = acts.get('alarm');
  const hit = alarm && alarm.at > PAST ? bump(t, alarm.at, 0.3) + 0.6 * bump(t, alarm.at + 0.3, 0.3) : 0;
  const mid = {x: L.mid, y: L.tall ? (L.y0 + L.y1) / 2 : (top + H) / 2};
  const total = data.length === undefined ? 0 : seconds(data.length);
  const now = Math.min(total || Infinity, seconds(data.time ?? '0:00') + s.ran);
  const type = L.tall ? 38 : 50;
  const side = L.tall ? 34 : 60;
  const disc = L.tall ? 62 : 86;
  const slot = Math.max(anekWidth(clock(Math.max(total, now)), type, 700), anekWidth('0:00', type, 700));
  const from = side + disc + 14 + slot + 22;
  const upto = W - side - slot - 34;
  const tone = mix(C.database, C.paper, 0.75 * s.red);
  const label = alarm?.text === undefined ? null : String(alarm.text);
  const labelSize = label === null ? 0 : Math.min(L.tall ? 48 : 70, (L.room - 90) / Math.max(0.01, labelWide(label)));
  const picture = (
    <>
      <div style={{position: 'absolute', left: 0, top: 0, width: W, height: H, background: DARK}} />
      {s.on > 0 && (
        <div style={{position: 'absolute', left: 0, top: 0, width: W, height: H, opacity: s.on}}>
          <div style={{position: 'absolute', left: 0, top, width: W, height: H - top, background: DUSK}} />
          {s.red > 0 && (
            <div
              style={{position: 'absolute', left: 0, top, width: W, height: H - top, background: RED, opacity: s.red}}
            />
          )}
          <Lights W={W} H={H} top={top} ran={s.ran} soft={data.soft} red={s.red} />
          {/* calm behind the words, darker towards the corners */}
          <div
            style={{
              position: 'absolute',
              left: 0,
              top,
              width: W,
              height: H - top,
              background: `radial-gradient(ellipse 62% 52% at 50% ${(100 * (mid.y - top)) / (H - top)}%, ${see(C.off, 0.34 - 0.2 * s.red)} 0%, transparent 100%), radial-gradient(ellipse 78% 82% at 50% 50%, transparent 52%, ${see(C.off, 0.62 - 0.2 * s.red)} 100%)`,
            }}
          />
          {s.still > 0 && (
            <div
              style={{
                position: 'absolute',
                left: 0,
                top,
                width: W,
                height: H - top,
                background: see(C.off, 0.4 * s.still),
              }}
            />
          )}
          {(data.cards ?? []).length > 0 &&
            cardsAt(data.cards!.length, acts, t).map((c) => (
              <Card key={c.i} data={data} L={L} acts={acts} t={t} {...c} />
            ))}
          {label !== null && t >= alarm!.at && (
            <div
              style={{
                position: 'absolute',
                left: L.mid - W / 2,
                top: L.y0 - L.label,
                width: W,
                height: L.label,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                transform: `scale(${1 + 0.06 * hit})`,
                opacity: s.red,
              }}
            >
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: labelSize * 0.3,
                  height: labelSize * 1.42,
                  padding: `0 ${labelSize * 0.5}px`,
                  borderRadius: labelSize,
                  background: data.soft ? undefined : C.paper,
                  color: data.soft ? INK : C.danger,
                  fontFamily: BOTH,
                  fontWeight: 800,
                  fontSize: labelSize,
                  whiteSpace: 'pre',
                }}
              >
                {label}
              </div>
            </div>
          )}
          {hit > 0 && (
            <div
              style={{
                position: 'absolute',
                left: 0,
                top,
                width: W,
                height: H - top,
                background: `radial-gradient(ellipse 80% 80% at 50% 50%, transparent 40%, ${see(mix(C.danger, C.paper, 0.25), 0.6)} 100%)`,
                opacity: clamp(hit),
              }}
            />
          )}
          {!data.soft && (L.bar || s.still > 0) && (
            <div
              style={{
                position: 'absolute',
                left: side,
                top: L.line - disc / 2,
                width: disc,
                height: disc,
                borderRadius: disc,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                background: see(INK, s.still * 0.94),
              }}
            >
              {s.runs ? (
                <Triangle size={disc * 0.62} color={INK} />
              ) : (
                <Bars size={disc * (0.56 + 0.06 * s.still)} color={mix(INK, C.off, s.still)} />
              )}
            </div>
          )}
          {L.bar && (
            <div
              style={{
                fontFamily: BOTH,
                fontWeight: 700,
                fontSize: type,
                color: INK,
                whiteSpace: 'pre',
                textShadow: `0 2px 10px ${see(C.off, 0.7)}`,
              }}
            >
              <div
                style={{
                  position: 'absolute',
                  left: side + disc + 14,
                  top: L.line - type * 0.7,
                  lineHeight: `${type * 1.4}px`,
                }}
              >
                {clock(now)}
              </div>
              <div
                style={{
                  position: 'absolute',
                  left: upto + 34,
                  top: L.line - type * 0.7,
                  lineHeight: `${type * 1.4}px`,
                  opacity: 0.8,
                }}
              >
                {data.length}
              </div>
              <div
                style={{
                  position: 'absolute',
                  left: from,
                  top: L.line - 5,
                  width: upto - from,
                  height: 10,
                  borderRadius: 5,
                  background: see(INK, 0.3),
                }}
              />
              <div
                style={{
                  position: 'absolute',
                  left: from,
                  top: L.line - 5,
                  width: ((upto - from) * now) / total,
                  height: 10,
                  borderRadius: 5,
                  background: tone,
                }}
              />
              <div
                style={{
                  position: 'absolute',
                  left: from + ((upto - from) * now) / total - 14,
                  top: L.line - 14,
                  width: 28,
                  height: 28,
                  borderRadius: 14,
                  background: tone,
                  boxShadow: `0 2px 8px ${see(C.off, 0.6)}`,
                }}
              />
            </div>
          )}
        </div>
      )}
      {waits > 0.002 &&
        !data.soft &&
        (() => {
          const r = L.tall ? 128 : 168;
          return (
            <div
              style={{
                position: 'absolute',
                left: mid.x - r / 2,
                top: mid.y - r / 2,
                width: r,
                height: r,
                boxSizing: 'border-box',
                borderRadius: r,
                border: `6px solid ${see(INK, 0.62)}`,
                background: see(INK, 0.07),
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                opacity: waits * (0.86 + 0.14 * Math.sin(t * 3)),
                transform: `scale(${lerp(0.9, 1, waits)})`,
              }}
            >
              <Triangle size={r * 0.5} color={see(INK, 0.8)} />
            </div>
          );
        })()}
    </>
  );
  if (L.page)
    return (
      <Window t={t} w={w} h={h} page={L.page} name={data.name!} acts={actsOf([])} big={big}>
        {picture}
      </Window>
    );
  return (
    <div style={{position: 'relative', width: w, height: h, overflow: 'hidden', background: C.off}}>
      <div
        style={{
          position: 'absolute',
          left: 0,
          top: 0,
          width: W,
          height: H,
          transform: `scale(${L.k})`,
          transformOrigin: '0 0',
          overflow: 'hidden',
        }}
      >
        {picture}
      </div>
    </div>
  );
};
const labelWide = (s: string) =>
  s.split(' ').reduce((v, w, i) => v + (i ? 0.25 : 0) + (scriptOf(w) ? wide(w, 1) : anekWidth(w, 1, 800)), 0);

// ---------------------------------------------------------------- what an author may write

const word = {
  'word!': 'the word on the card, as it stands there',
  card: 'number of the card, from 1; needed when the word stands on two',
};
const time = (v: unknown) => typeof v === 'string' && /^\d{1,2}:[0-5]\d$/.test(v);
const legible = (s: string): string | undefined =>
  clusters(s).find((c) => !scriptOf(c) && c !== '\u200c' && Array.from(c).some((x) => !at.has(x)));

export const cinema: ScreenDef<CinemaData> & Extras<CinemaData> = {
  app: 'cinema',
  does: 'a film that plays on a wall screen, a laptop or a phone: cards of large words over a warm evening, a bar with its time',
  telugu: true,
  fields: {
    cards:
      'the film, in order: {"lines": one to three lines of large words, "by": a small line under them}. [[Ramesh]] is gold',
    off: 'true: dark and waiting, until "play", "wake" or "alarm"',
    sign: 'true, with "off": the quiet play sign is there from the start',
    name: "the name in the app's header, in a laptop's window or on a phone; without it (a wall screen) the film fills the screen",
    length: '"1:36": how long the film is; it brings the bar with the time',
    time: '"0:12": where the film stands when the shot begins (default "0:00")',
    playing: 'true: it runs from the first frame on (also when its first action is "pause")',
    hidden: 'a word, or several, that stands covered from the start; a word with "show" does so by itself',
    clear:
      '"right" or "left": the words keep out of a fifth of the screen at that side, where something stands before it (a raised hand)',
    veil: 'how: "blur" (default) or "cover", a strip over it',
    soft: "set by itself where the photograph's screen is out of focus: only words are drawn, no bar and no signs",
  },
  acts: {
    play: {
      does: 'it runs, from the dark or after a pause; the bar goes on',
      sound: 'click@-21 + relay_tick@-22',
      args: {},
      frames: 12,
    },
    pause: {does: 'it stops, the picture a little darker', sound: 'click@-20', args: {}, frames: 8},
    wake: {
      does: 'the dark screen shows its picture, which does not run yet',
      sound: 'relay_tick@-20',
      args: {},
      frames: 10,
    },
    off: {does: 'the screen goes dark', sound: 'power_down@-24', args: {}, frames: 8},
    sign: {
      does: 'on the dark screen the quiet play sign comes and goes again ("until": when it goes; default after a second)',
      sound: 'glint@-26',
      args: {},
      frames: 10,
    },
    next: {
      does: 'the next card comes, softly (the last ones wait, in order)',
      sound: 'ui_slide@-27',
      args: {},
      frames: 16,
    },
    hide: {does: 'a word is covered', sound: 'tag_tick@-24', args: word, frames: 9},
    show: {does: 'the covered word can be read', sound: 'glint@-21', args: word, frames: 9},
    write: {
      does: 'a word is rubbed out letter by letter and another one written',
      args: {...word, 'to!': 'the new word'},
      types: (d, a) => {
        const [from, to] = [String(a.word ?? ''), String(a.to ?? '')];
        // one letter's sound for each sign that goes and comes
        return {text: [...clusters(from), ...clusters(to)].map((c) => Array.from(c)[0]).join(''), kind: 'phone'};
      },
    },
    alarm: {
      does: 'the picture turns red: it runs, and it should not',
      sound: 'wrong_buzz@-18',
      args: {text: 'a few words over it, "Too early!"'},
      frames: 14,
    },
  },
  check: (d) => {
    const out: string[] = [];
    if (d.cards === undefined ? !d.off : !Array.isArray(d.cards) || !d.cards.length)
      return [
        '"cards" is a list of at least one card: {"lines": ["Dear Priya", "and [[Ravi]]"]}; only a film that is "off" goes without',
      ];
    for (const [i, c] of (d.cards ?? []).entries()) {
      const K = `card ${i + 1}`;
      if (
        !c ||
        typeof c !== 'object' ||
        !Array.isArray(c.lines) ||
        !c.lines.length ||
        c.lines.some((l) => typeof l !== 'string' || !l.trim())
      ) {
        out.push(`${K}: "lines" is a list of one to three texts`);
        continue;
      }
      if (c.lines.length > 3)
        out.push(`${K}: ${c.lines.length} lines; three at most can be read. Put the rest on the next card`);
      if (c.by !== undefined && typeof c.by !== 'string') out.push(`${K}: "by" is one small line of text`);
      for (const k of Object.keys(c))
        if (!['lines', 'by'].includes(k)) out.push(`${K}: unknown field "${k}" (known: lines, by)`);
      for (const l of c.lines) {
        if (l.replace(/\[\[[^[\]]+\]\]/g, '').match(/\[\[|\]\]/))
          out.push(`${K}: "${l}": a gold word stands between [[ and ]]`);
        const strange = legible(l);
        if (strange) out.push(`${K}: "${l}": the film's letters have no "${strange}"`);
      }
    }
    if (d.length !== undefined && !(time(d.length) && seconds(d.length) > 0))
      out.push(`"length" is a time like "1:36", not ${JSON.stringify(d.length)}`);
    if (d.time !== undefined && !time(d.time)) out.push(`"time" is a time like "0:12", not ${JSON.stringify(d.time)}`);
    if (d.time !== undefined && d.length === undefined)
      out.push('"time" is shown on the bar, and only "length" brings the bar');
    if (time(d.time) && time(d.length) && seconds(d.time!) > seconds(d.length!))
      out.push(`"time" ${d.time} is after the film's end, ${d.length}`);
    if (d.veil !== undefined && !['blur', 'cover'].includes(d.veil))
      out.push(`"veil" is "blur" or "cover", not ${JSON.stringify(d.veil)}`);
    if (d.clear !== undefined && !['left', 'right'].includes(d.clear))
      out.push(`"clear" is "left" or "right", not ${JSON.stringify(d.clear)}`);
    for (const k of ['off', 'sign', 'playing'] as const)
      if (d[k] !== undefined && typeof d[k] !== 'boolean') out.push(`"${k}" is true or false, without quotes`);
    if (d.sign && !d.off) out.push('"sign" stands on a dark screen: it needs "off": true');
    if (d.playing && d.off)
      out.push('"playing" and "off" exclude each other; a dark film starts with the action "play"');
    if (d.name !== undefined && (typeof d.name !== 'string' || !d.name.trim() || d.name.length > 24))
      out.push(`"name" is a short name for the header (24 letters at most), not ${JSON.stringify(d.name)}`);
    return out;
  },
  refuse: (d, acts, size, now) => {
    const out: string[] = [];
    const cards = d.cards ?? [];
    const L = stage(d, size, acts);
    const least = L.tall ? LEAST.tall : LEAST.wide;
    cards.forEach((c, i) => {
      const K = `card ${i + 1}`;
      const x = layCard(c, i, L, acts);
      if (x.size >= least) return;
      const row = x.rows.reduce((a, b) => (b.width > a.width ? b : a));
      const long = L.room / row.width < least;
      out.push(
        long
          ? `${K}: "${c.lines[x.rows.indexOf(row)]}" is too long for this screen: ${Math.round(L.room / row.width)} px letters, ${least} at least. Cut it into two lines or take fewer words`
          : `${K}: ${c.lines.length} lines${c.by ? ' with a small one under them' : ''} are too high for this screen: ${Math.round(x.size)} px letters, ${least} at least. Take a line away${L.bar ? ', or the bar ("length")' : ''}`,
      );
    });
    cards.forEach((c, i) => {
      if (c.by && layCard(c, i, L, acts).by < (L.tall ? 30 : 42))
        out.push(`card ${i + 1}: the small line "${c.by}" is too long for this screen`);
    });
    const turns = now.list.filter((a) => a.act === 'next').length;
    if (turns > Math.max(0, cards.length - 1))
      out.push(
        `"next" comes ${turns} times, but there ${cards.length === 1 ? 'is 1 card' : `are ${cards.length} cards`}: each "next" brings one more`,
      );
    /** Every place where a name stands at some time in the shot. */
    const places = (name: string, card?: unknown) =>
      cards.flatMap((c, i) =>
        card !== undefined && Number(card) !== i + 1
          ? []
          : c.lines.flatMap((l) =>
              tokens(l).filter((x) => x.core && namesOf(x, i, acts).some((v) => bare(v) === bare(name))),
            ),
      );
    const find = (where: string, name: unknown, card?: unknown) => {
      if (typeof name !== 'string' || !bare(name))
        return void out.push(`${where}: "word" is a word of a card, not ${JSON.stringify(name)}`);
      const n = places(name, card).length;
      if (n !== 1)
        out.push(
          `${where}: "${name}" ${n ? `stands ${n} times on the cards; name its "card", and let it stand there once` : `is one word of a card${/\s/.test(name) ? ' (one at a time)' : ''}, and none says it`}`,
        );
    };
    for (const a of now.list) {
      if (['hide', 'show', 'write'].includes(a.act)) find(`action "${a.act}"`, a.word, a.card);
      if (a.act === 'write') {
        if (typeof a.to !== 'string' || !a.to.trim() || /\s/.test(a.to.trim()))
          out.push(`action "write": "to" is one word, not ${JSON.stringify(a.to)}`);
        else if (legible(a.to)) out.push(`action "write": the film's letters have no "${legible(a.to)}"`);
      }
      if (
        a.act === 'alarm' &&
        a.text !== undefined &&
        (typeof a.text !== 'string' || !a.text.trim() || (L.room - 90) / labelWide(a.text) < (L.tall ? 34 : 50))
      )
        out.push(`action "alarm": "text" is a few words (${JSON.stringify(a.text)} is too long)`);
      if (a.act === 'sign' && !d.off && !acts.has('off'))
        out.push('action "sign": the play sign stands on a dark screen; it needs "off": true');
      if (a.act === 'sign' && d.soft)
        out.push('action "sign": the screen of this photograph is out of focus, only words can be drawn on it');
    }
    for (const x of [d.hidden ?? []].flat())
      if (
        !cards.some((c, i) =>
          c.lines.some((l) => tokens(l).some((k) => namesOf(k, i, acts).some((v) => bare(v) === bare(String(x))))),
        )
      )
        out.push(`"hidden": no card says "${x}"`);
    if (d.sign && d.soft)
      out.push('"sign": the screen of this photograph is out of focus, only words can be drawn on it');
    if (!cards.length)
      for (const a of now.list)
        if (['play', 'wake', 'alarm'].includes(a.act)) {
          out.push(`action "${a.act}": the film has no "cards" to show`);
          break;
        }
    return out;
  },
  hints: (d, acts) => {
    const out: string[] = [];
    if (d.soft && (d.length !== undefined || d.name !== undefined))
      out.push('cinema: this screen is out of focus: its bar is not drawn; leave "length" and "name" away');
    if (d.off && !d.sign && d.cards && !['play', 'wake', 'alarm'].some((a) => acts.has(a)))
      out.push('cinema: the film has cards, but it stays "off"');
    return out;
  },
  line: (d) => (d.cards?.length ? 'card' : 'all'),
  parts: ({w, h, big, cut, data: d, acts}) => {
    const L = stage(d, {w, h, big, cut}, acts);
    const up = (r: Rect): Rect => ({x: r.x * L.k, y: r.y * L.k, w: r.w * L.k, h: r.h * L.k});
    const out: Record<string, Rect> = {
      all: up({x: 0, y: L.top, w: L.W, h: L.H - L.top}),
      ...(d.name ? {header: up({x: 0, y: 0, w: L.W, h: L.top})} : {}),
      ...(L.bar ? {bar: up({x: 20, y: L.line - 48, w: L.W - 40, h: 96})} : {}),
    };
    const n = (d.cards?.length ?? 0) - 1;
    if (n < 0) return out;
    // the card that is there when everything has come; the lines, `by` and `gold` mean that one
    const c = layCard(d.cards![n]!, n, L, acts);
    const boxes = c.rows.map(
      (r): Rect => ({x: L.mid - (r.width * c.size) / 2 - 12, y: r.y, w: r.width * c.size + 24, h: r.h}),
    );
    // `card` has room for every card of the shot: none is cut while the wishes change
    const turns = Math.min(n, acts.list.filter((a) => a.act === 'next').length);
    const all = d.cards!.slice(n - turns).map((x, i) => layCard(x, n - turns + i, L, acts));
    const left = Math.min(...all.flatMap((x) => x.rows.map((r) => L.mid - (r.width * x.size) / 2 - 12)));
    const [top, end] = [Math.min(...all.map((x) => x.rows[0]!.y)), Math.max(...all.map((x) => x.end))];
    const small: Record<string, Rect> = d.cards![n]!.by
      ? {by: up({x: L.mid - L.room / 2, y: c.byY, w: L.room, h: c.by * 1.5})}
      : {};
    const gold = c.rows.flatMap((r, i) => {
      let x = boxes[i]!.x + 12;
      return r.toks.flatMap((k) => {
        const own = Math.max(...namesOf(k, n, acts).map((v) => wide(v, 1)));
        const at0 = x + (k.space ? GAP * c.size : 0);
        x = at0 + (wide(k.lead, 1) + own + wide(k.tail, 1)) * c.size;
        return k.gold ? [{x: at0 - 16, y: r.y, w: x - at0 + 32, h: r.h}] : [];
      });
    })[0];
    return {
      ...out,
      ...small,
      ...(gold ? {gold: up(gold)} : {}),
      card: up({x: left, y: top, w: 2 * (L.mid - left), h: end - top}),
      ...Object.fromEntries(boxes.map((b, i) => [`line${i + 1}`, up(b)])),
    };
  },
  draw,
};
