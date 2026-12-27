/**
 * The source of a story: a white page of our own (who said it, when, the words themselves) lying in front of one of our
 * photographs, which is out of focus and dark. A yellow marker runs over the words while they are spoken; a pen rings the
 * date; stamps land on it. Not a copy of anybody's page: our card, our type.
 * Everything of the page is laid out in its own px (WIDE across), then turned a little in space and put on the stage.
 */
import {Img, staticFile} from 'remotion';
import {actsOf, PAST} from '../core/acts';
import type {Acts, Crop, PlannedAct, PlannedShot, ShotDef, ShotProps} from '../core/types';
import {FORM, SUBJECT, W, type Zone} from '../core/zones';
import {comesAt} from '../screens/desk-window';
import {SANS} from '../ui/fonts';
import {MarkerStroke, PenRing, type Box} from '../ui/Marker';
import {onQuad} from '../ui/screen';
import {Stamp} from '../ui/Stamp';
import {anekWidth, exactText, type Weight} from '../ui/text';
import {backOut, bump, clamp, easeInOut, easeOut, hash, lerp, prog, type Pt} from '../ui/time';
import {camCss, look, sway} from '../video/camera';
import {fitBox, framing as onPlate, type Framing} from '../video/framing';
import {Flash} from '../video/fx';
import {Keep} from '../video/Keep';
import {photoBox, plateOf} from '../video/plates';
import {flashOf, leanOf} from '../video/room';
import {FULL, Stage} from '../video/Stage';

const F = 1 / 30;
const WIDE = 1500;
const PAD = 126;
const INK = '#171B26';
const SUB = '#565E70';
const VIOLET = '#6546E0';
type Extra = {
  title: string;
  publisher: string;
  date?: string;
  lines?: string[];
  note?: string;
  label?: string;
  light?: number;
};
const extraOf = (shot: PlannedShot) => shot.extra as unknown as Extra;

// ---------------------------------------------------------------- the page

type W1 = {text: string; box: Box};
type Row = {
  name: string;
  kind: 'label' | 'title' | 'from' | 'line' | 'note';
  size: number;
  weight: Weight;
  y: number;
  h: number;
  words: W1[];
  n?: number;
};
type Page = {h: number; rows: Row[]; rules: number[]; stamps: Box[]; scale: number};
const plain = (s: string) =>
  s
    .normalize('NFC')
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}]/gu, '');
const wrap = (text: string, room: number, size: number, weight: Weight): string[] =>
  text.split(' ').reduce<string[]>((a, w) => {
    const last = a[a.length - 1];
    if (last !== undefined && anekWidth(`${last} ${w}`, size, weight) <= room) a[a.length - 1] = `${last} ${w}`;
    else a.push(w);
    return a;
  }, []);
const setRow = (text: string, x: number, y: number, size: number, weight: Weight, lead: number): W1[] => {
  let at = x;
  return text.split(' ').map((w) => {
    const width = anekWidth(w, size, weight);
    const out = {text: w, box: {x: at, y: y + (size * lead - size) / 2 - size * 0.02, w: width, h: size * 1.04}};
    at += width + anekWidth(' ', size, weight);
    return out;
  });
};
/** The page for a place `tall` times as high as wide: the title as large as everything together allows. */
const layPage = (x: Extra, stamps: number, tall: number): Page => {
  const room = WIDE - 2 * PAD;
  const most = WIDE * tall;
  const lines = x.lines ?? [];
  const make = (title: number, k: number): Page => {
    const rows: Row[] = [];
    const rules: number[] = [];
    let y = PAD * k * 0.72;
    const add = (
      name: string,
      kind: Row['kind'],
      text: string,
      size: number,
      weight: Weight,
      lead: number,
      n?: number,
    ) => {
      for (const l of wrap(text, room, size, weight)) {
        rows.push({name, kind, size, weight, y, h: size * lead, words: setRow(l, PAD, y, size, weight, lead), n});
        y += size * lead;
      }
    };
    add('label', 'label', (x.label ?? 'FROM THE SOURCE').toUpperCase(), 50 * k, 800, 1.2);
    y += 34 * k;
    add('title', 'title', x.title, title, 800, 1.13);
    y += 30 * k;
    add('from', 'from', [x.publisher, x.date].filter(Boolean).join(', '), 74 * k, 500, 1.2);
    if (lines.length) {
      y += 38 * k;
      rules.push(y);
      y += 40 * k;
    }
    lines.forEach((l, i) => {
      add(`line${i + 1}`, 'line', l, 78 * k, 700, 1.2, i + 1);
      y += 20 * k;
    });
    const places: Box[] = [];
    if (stamps) {
      const sh = 236 * k;
      y += 44 * k;
      for (let i = 0; i < stamps; i++) {
        places.push({x: i % 2 ? WIDE - PAD * 0.45 - 1080 : PAD * 0.7, y, w: 1080, h: sh});
        y += sh * 0.98;
      }
    }
    if (x.note) {
      y += 48 * k;
      add('note', 'note', x.note, 46 * k, 500, 1.2);
    }
    return {h: y + PAD * 0.66 * k, rows, rules, stamps: places, scale: k};
  };
  for (let title = 168, k = 1; ; title -= 4) {
    if (title < 96) {
      title = 120;
      k -= 0.06;
    }
    const p = make(title, k);
    if (
      (p.h <= most &&
        p.rows.filter((r) => r.kind === 'title').length <= 4 &&
        p.rows.every((r) => {
          const l = r.words[r.words.length - 1]!.box;
          return l.x + l.w <= WIDE - PAD + 1;
        })) ||
      k < 0.6
    )
      return p;
  }
};

// ---------------------------------------------------------------- words on the page

/** Where these words stand: one box a row. Null: they are not there. */
const findWords = (page: Page, words: string, only?: string): Box[] | null => {
  const want = words.split(/\s+/).map(plain).filter(Boolean);
  if (!want.length) return null;
  const names = [...new Set(page.rows.map((r) => r.name))].filter((n) => (only ? n === only : n !== 'label'));
  for (const name of names) {
    const all = page.rows
      .flatMap((r, row) => (r.name === name ? r.words.map((w) => ({...w, row, size: r.size, weight: r.weight})) : []))
      .filter((w) => plain(w.text));
    const at = all.findIndex((_, i) => want.every((w, k) => plain(all[i + k]?.text ?? '') === w));
    if (at < 0) continue;
    const hit = all.slice(at, at + want.length);
    const out: (Box & {row: number})[] = [];
    hit.forEach((w, i) => {
      // the comma or the dot after the last word is not marked
      const text = i === hit.length - 1 ? w.text.replace(/[^\p{L}\p{N})]+$/u, '') : w.text;
      const width = anekWidth(text, w.size, w.weight);
      const last = out[out.length - 1];
      if (last?.row === w.row) last.w = w.box.x + width - last.x;
      else out.push({x: w.box.x, y: w.box.y, w: width, h: w.box.h, row: w.row});
    });
    return out;
  }
  return null;
};
const rowsOf = (page: Page, name: string): Box[] =>
  page.rows
    .filter((r) => r.name === name)
    .map((r) => {
      const [a, b] = [r.words[0]!.box, r.words[r.words.length - 1]!.box];
      return {x: a.x, y: a.y, w: b.x + b.w - a.x, h: a.h};
    });
/** What a mark or a ring is about. */
const targets = (page: Page, x: Extra, a: {act: string; words?: unknown; line?: unknown}): Box[] | null =>
  a.words !== undefined
    ? findWords(page, String(a.words))
    : a.line !== undefined
      ? rowsOf(page, `line${String(a.line)}`)
      : a.act === 'ring' && x.date
        ? findWords(page, x.date, 'from')
        : a.act === 'mark'
          ? rowsOf(page, 'title')
          : null;
const around = (b: Box[], more = 0): Box => {
  const [x0, y0] = [Math.min(...b.map((r) => r.x)), Math.min(...b.map((r) => r.y))];
  return {
    x: x0 - more,
    y: y0 - more,
    w: Math.max(...b.map((r) => r.x + r.w)) - x0 + 2 * more,
    h: Math.max(...b.map((r) => r.y + r.h)) - y0 + 2 * more,
  };
};
/** Words are read at about this many letters a second when nobody says how long. */
const READ = 17;
type Beat = [number, number];
/** How far the pen is on every row at time t: with the spoken words, else evenly to `until`, else as fast as one reads. */
const strokes = (t: number, a: PlannedAct, boxes: Box[], words: string): number[] => {
  const total = boxes.reduce((s, b) => s + b.w, 0);
  const beats = a.beats as Beat[] | undefined;
  let done: number;
  if (a.at <= PAST) done = 1;
  else if (beats?.length) {
    const list = words.split(/\s+/).filter((w) => plain(w));
    const len = list.map((w) => anekWidth(`${w} `, 1, 800));
    const sum = len.reduce((s, v) => s + v, 0);
    // the pen is a hair ahead of the voice, and goes on over the gap between two words
    done = beats.reduce((s, [from], i) => {
      const next = beats[i + 1]?.[0] ?? beats[i]![1] - 0.03;
      return s + (len[i]! / sum) * prog(t, from - 2 * F, Math.max(0.1, next - from));
    }, 0);
  } else
    done =
      easeInOut(prog(t, a.at - F, (a.until ?? a.at + Math.max(0.36, words.length / READ)) - a.at)) * 0.5 +
      prog(t, a.at - F, (a.until ?? a.at + Math.max(0.36, words.length / READ)) - a.at) * 0.5;
  let px = done * total;
  return boxes.map((b) => {
    const p = clamp(px / b.w);
    px -= b.w;
    return p;
  });
};

// ---------------------------------------------------------------- the page in space

const FULL_PAGE: Zone = [52, 404, 1028, 1322];
/** Where the page has its place: over the whole picture it reaches higher up than the subject, its title stands in the subject. */
const placeOf = (zone: Zone): Zone =>
  zone.every((v, i) => v === SUBJECT[i]) ? (FORM ? [52, zone[1], 1028, zone[3]] : FULL_PAGE) : zone;
const stampsOf = (acts: Acts) => acts.list.filter((a) => a.act === 'stamp');
const pageOf = (shot: PlannedShot, zone: Zone, acts = actsOf(shot.acts)) => {
  const z = placeOf(zone);
  return layPage(extraOf(shot), stampsOf(acts).length, (z[3] - z[1]) / (z[2] - z[0]));
};
const boxOfPart = (shot: PlannedShot, page: Page, name: string): Box | null => {
  if (name === 'all' || name === 'page') return {x: 0, y: 0, w: WIDE, h: page.h};
  if (/^stamp\d*$/.test(name)) return page.stamps[Number(name.slice(5) || page.stamps.length) - 1] ?? null;
  if (name === 'date') {
    const d = extraOf(shot).date;
    const f = d && findWords(page, d, 'from');
    return f ? around(f) : null;
  }
  const rows = rowsOf(page, name === 'publisher' ? 'from' : name);
  return rows.length ? around(rows) : null;
};
/** The words the shot is about: the last mark or ring until its end, else the title. */
const about = (shot: PlannedShot, page: Page): Box => {
  const last = shot.acts.filter((a) => (a.act === 'mark' || a.act === 'ring') && a.frame < shot.to).pop();
  const b = last && targets(page, extraOf(shot), last);
  return b ? around(b) : around(rowsOf(page, 'title'));
};
const framingOf = (shot: PlannedShot, crop: Crop, zone: Zone): Framing => {
  const page = pageOf(shot, zone);
  const z = placeOf(zone);
  const whole = (fill: number): Framing => ({
    s: (fill * (z[2] - z[0])) / WIDE,
    focus: [WIDE / 2, page.h / 2],
    at: [W / 2, (z[1] + z[3]) / 2],
  });
  const close = (b: Box): Framing => {
    // the page's margins go out of the picture, its words never do
    const s = clamp(
      (0.9 * (zone[2] - zone[0])) / b.w,
      whole(1.16).s,
      Math.min(946 / (WIDE - 2 * PAD), (0.8 * (zone[3] - zone[1])) / b.h),
    );
    return {s, focus: [WIDE / 2, b.y + b.h / 2], at: [W / 2, (zone[1] + zone[3]) / 2 - 20]};
  };
  if (typeof crop === 'object') {
    if (crop.part) {
      const b = boxOfPart(shot, page, crop.part);
      if (!b) throw new Error(`shot ${shot.id}: the page has no part "${crop.part}"`);
      return /^(all|page)$/.test(crop.part) ? whole(1) : close(b);
    }
    return whole(1);
  }
  return crop === 'line' ? close(about(shot, page)) : whole(crop === 'wide' ? 0.8 : crop === 'mid' ? 0.9 : 1);
};
/** The page's corners on the stage: turned round its middle (degrees), seen from `EYE` px away. */
const EYE = 2900;
const quadAt = (
  f: Framing,
  h: number,
  rx: number,
  ry: number,
  rz: number,
  dx: number,
  dy: number,
): [Pt, Pt, Pt, Pt] => {
  const [sx, cx, sy, cy, sz, cz] = [rx, ry, rz].flatMap((d) => [
    Math.sin((d * Math.PI) / 180),
    Math.cos((d * Math.PI) / 180),
  ]) as [number, number, number, number, number, number];
  return (
    [
      [0, 0],
      [WIDE, 0],
      [WIDE, h],
      [0, h],
    ] as Pt[]
  ).map(([u, v]) => {
    let x = (u - f.focus[0]) * f.s;
    let y = (v - f.focus[1]) * f.s;
    [x, y] = [x * cz - y * sz, x * sz + y * cz];
    let z = -y * sx;
    y *= cx;
    [x, z] = [x * cy + z * sy, z * cy - x * sy];
    const k = EYE / (EYE + z);
    return [f.at[0] + x * k + dx, f.at[1] + y * k + dy] as Pt;
  }) as [Pt, Pt, Pt, Pt];
};

const Source = ({t, shot, acts, zone, cut}: ShotProps) => {
  const x = extraOf(shot);
  const page = pageOf(shot, zone, acts);
  const k = page.scale;
  const lean = leanOf(t, acts);
  // where the page is: its framing, the snap of a closer shot, a lean, and all the while a slow push
  const mix = (a: Framing, b: Framing, p: number): Framing => ({
    s: lerp(a.s, b.s, p),
    focus: [lerp(a.focus[0], b.focus[0], p), lerp(a.focus[1], b.focus[1], p)],
    at: [lerp(a.at[0], b.at[0], p), lerp(a.at[1], b.at[1], p)],
  });
  let f = framingOf(shot, shot.crop, zone);
  if (shot.before && t < cut + 0.1) f = mix(framingOf(shot, shot.before, zone), f, easeOut(prog(t, cut - F, 4 * F)));
  if (lean && t > lean.at) f = mix(f, framingOf(shot, lean.to, zone), easeInOut(clamp((t - lean.at) / lean.dur)));
  const push = shot.move === 'hold' && !shot.before ? 0 : shot.move === 'out' ? -0.012 : 0.012;
  f = {...f, s: f.s * (1 + push * Math.min(t, 6))};
  // it comes up and settles; a stamp knocks it
  const come = easeOut(prog(t, -2 * F, 0.62));
  const hits = stampsOf(acts).reduce((s, a) => s + (a.at > PAST ? bump(t, a.at, 0.2) : 0), 0);
  const near = f.s / framingOf(shot, 'screen', zone).s; // close up it lies flatter, or its rows run away
  const flat = 1 / near ** 1.5;
  const hand = sway(t, (shot.zero % 7) + 1, 0.8);
  const quad = quadAt(
    f,
    page.h,
    (lerp(13, 2.6, come) + 1.6 * hits) * flat,
    (lerp(-17, -4.4, come) + 0.9 * Math.min(t, 5)) * flat,
    lerp(-3.2, -0.9, come) * flat,
    hand.x,
    lerp(120, 0, come) + hand.y + 5 * hits,
  );
  const map = onQuad(WIDE, page.h, quad);
  // the photograph behind: far away, so it moves less
  const plate = plateOf(shot.plate);
  const [px, py, pw, ph] = photoBox(shot.plate);
  const far = onPlate(
    {...shot, screens: {}, moment: null},
    Object.keys(plate.screens).length || plate.subject ? 'wide' : 'screen',
    SUBJECT,
    {},
  );
  const cam = look(
    t,
    (shot.zero % 7) + 1,
    shot.plate,
    far.s * (1 + 0.008 * Math.min(t, 6)) * (1 + 0.05 * (near - 1)),
    far.focus,
    far.at,
  );
  const light = Number(x.light ?? 0.6);
  const flash = flashOf(t, acts);
  const kept =
    shot.keep === 'none' || (lean && t < lean.at + lean.dur + 0.03) || (shot.before && t < cut + 0.1) || come < 0.98
      ? null
      : typeof shot.keep === 'string'
        ? boxOfPart(shot, page, shot.keep)
        : /^\{"part/.test(JSON.stringify(shot.crop))
          ? boxOfPart(shot, page, (shot.crop as {part: string}).part)
          : about(shot, page);
  // one short word: what stands beside it is read with it
  if (kept && kept.w * f.s < 270) kept.w = 270 / f.s;
  const lit = (name: string, n?: number) =>
    n === undefined ? 1 : prog(t, comesAt(acts, 'line', 'line', n, x.lines?.length ?? 0), 0.22);
  return (
    <Stage>
      <div
        style={{
          position: 'absolute',
          left: 0,
          top: 0,
          width: 0,
          height: 0,
          transformOrigin: '0 0',
          transform: camCss(cam),
        }}
      >
        <div data-photo={shot.plate} style={{position: 'absolute', left: px, top: py, width: pw, height: ph}} />
        <Img
          src={staticFile(`soft/${shot.plate}.webp`)}
          style={{
            position: 'absolute',
            left: px,
            top: py,
            width: pw,
            height: ph,
            filter: `brightness(${light}) saturate(1.15)`,
          }}
        />
      </div>
      {/* the paper throws its light back into the room */}
      <div
        style={{
          ...FULL,
          background: `radial-gradient(ellipse 760px 700px at ${f.at[0]}px ${f.at[1]}px, rgba(255,244,222,.2) 30%, rgba(255,244,222,0) 100%)`,
          mixBlendMode: 'screen',
          opacity: come,
        }}
      />
      <div
        data-canvas=""
        style={{
          position: 'absolute',
          left: 0,
          top: 0,
          width: WIDE,
          height: page.h,
          transformOrigin: '0 0',
          transform: map.css,
        }}
      >
        <div
          style={{
            position: 'absolute',
            left: 14,
            top: 26,
            width: WIDE - 28,
            height: page.h - 20,
            borderRadius: 16,
            background: '#000',
            opacity: 0.55,
            boxShadow: '0 70px 150px 50px rgba(0,0,0,.72), 0 24px 50px 10px rgba(0,0,0,.6)',
          }}
        />
        {/* a second sheet under it, a little out of line */}
        <div
          style={{
            position: 'absolute',
            left: 0,
            top: 0,
            width: WIDE,
            height: page.h,
            borderRadius: 14,
            background: 'linear-gradient(180deg, #CFCBC1, #B4AFA3)',
            transformOrigin: '20% 100%',
            transform: 'rotate(.75deg) translate(7px, 9px)',
            boxShadow: '0 10px 26px rgba(0,0,0,.4)',
          }}
        />
        <div
          style={{
            position: 'absolute',
            left: 0,
            top: 0,
            width: WIDE,
            height: page.h,
            borderRadius: 14,
            overflow: 'hidden',
            background: 'linear-gradient(158deg, #FFFFFC 0%, #FEFCF7 50%, #F3F0E8 100%)',
            boxShadow: '0 3px 10px rgba(0,0,0,.35)',
            fontFamily: SANS,
            whiteSpace: 'pre',
          }}
        >
          {/* marker first, the ink over it */}
          {acts.list
            .filter((a) => a.act === 'mark' && t >= a.at - 2 * F)
            .map((a, i) => {
              const b = targets(page, x, a) ?? [];
              const words =
                a.words !== undefined
                  ? String(a.words)
                  : a.line !== undefined
                    ? (x.lines?.[Number(a.line) - 1] ?? '')
                    : x.title;
              return strokes(t, a, b, words).map((p, n) => (
                <MarkerStroke key={`${i}.${n}`} box={b[n]!} p={p} seed={3 * i + n + 1} />
              ));
            })}
          {page.rules.map((y) => (
            <div
              key={y}
              style={{position: 'absolute', left: PAD, top: y, width: WIDE - 2 * PAD, height: 4, background: '#D6D2C8'}}
            />
          ))}
          {page.rows.map((r, i) => {
            const p = lit(r.name, r.n);
            if (p <= 0) return null;
            const a = r.words[0]!.box;
            const color = r.kind === 'label' ? VIOLET : r.kind === 'title' || r.kind === 'line' ? INK : SUB;
            return (
              <div
                key={i}
                style={{
                  position: 'absolute',
                  left: a.x,
                  top: r.y + (1 - easeOut(p)) * 34,
                  height: r.h,
                  lineHeight: `${r.h}px`,
                  fontSize: r.size,
                  fontWeight: r.weight,
                  color,
                  opacity: p,
                  ...exactText,
                }}
              >
                {r.words.map((w) => w.text).join(' ')}
              </div>
            );
          })}
          {/* grain of the paper, and the lamp of the room on it */}
          <Img
            src={staticFile('gen/grain3.png')}
            style={{
              position: 'absolute',
              left: 0,
              top: 0,
              width: 2160,
              height: 3840,
              mixBlendMode: 'overlay',
              opacity: 0.3,
            }}
          />
          <div
            style={{
              position: 'absolute',
              left: 0,
              top: 0,
              width: WIDE,
              height: page.h,
              background:
                'radial-gradient(ellipse 90% 90% at 12% 4%, rgba(255,236,200,.22) 0%, rgba(255,236,200,0) 60%), linear-gradient(115deg, rgba(30,34,60,0) 62%, rgba(30,34,60,.1) 100%)',
              mixBlendMode: 'multiply',
            }}
          />
          {/* a soft gleam runs over it as it settles */}
          <div
            style={{
              position: 'absolute',
              left: lerp(-900, WIDE + 300, easeInOut(prog(t, 0.05, 0.9))),
              top: -200,
              width: 420,
              height: page.h + 400,
              transform: 'rotate(14deg)',
              background: 'linear-gradient(90deg, rgba(255,255,255,0), rgba(255,255,255,.75), rgba(255,255,255,0))',
              opacity: shot.before ? 0 : 0.8,
            }}
          />
        </div>
        {acts.list
          .filter((a) => a.act === 'ring' && t >= a.at)
          .map((a, i) => {
            const b = targets(page, x, a);
            return (
              b && (
                <PenRing
                  key={i}
                  box={around(b)}
                  p={
                    easeInOut(prog(t, a.at, a.until !== undefined ? a.until - a.at : 0.42)) * 0.6 +
                    prog(t, a.at, a.until !== undefined ? a.until - a.at : 0.42) * 0.4
                  }
                  width={10 * k}
                />
              )
            );
          })}
        {stampsOf(acts).map((a, i) => {
          const b = page.stamps[i]!;
          const land = prog(t, a.at - 2 * F, 3 * F);
          const tone = {good: '#0F7F54', bad: '#C4222F', plain: '#2B3F96'}[String(a.tone ?? 'plain')]!;
          const wide = Math.min(b.w, anekWidth(String(a.text), b.h * 0.62, 800) + b.h * 0.62);
          return (
            land > 0 && (
              <div
                key={i}
                style={{position: 'absolute', left: i % 2 ? b.x + b.w - wide : b.x, top: b.y, mixBlendMode: 'multiply'}}
              >
                <Stamp
                  text={String(a.text)}
                  color={tone}
                  w={wide}
                  h={b.h}
                  rot={(i % 2 ? 2.6 : -3.4) + hash(i, 5)}
                  p={backOut(land, 0.6)}
                  id={`src-stamp${i}`}
                />
              </div>
            )
          );
        })}
      </div>
      {kept && (
        <Keep
          id={shot.plate}
          quad={
            (
              [
                [kept.x, kept.y],
                [kept.x + kept.w, kept.y],
                [kept.x + kept.w, kept.y + kept.h],
                [kept.x, kept.y + kept.h],
              ] as Pt[]
            ).map(([u, v]) => map.at(u, v)) as [Pt, Pt, Pt, Pt]
          }
        />
      )}
      <Flash alpha={flash.alpha + (shot.enter === 'flash' ? 0.8 * bump(t + 0.1, 0, 0.2) : 0)} color={flash.color} />
    </Stage>
  );
};

const partNames = (shot: PlannedShot): string[] => [
  'page',
  'label',
  'title',
  'publisher',
  ...(extraOf(shot).date ? ['date'] : []),
  ...(extraOf(shot).lines ?? []).map((_, i) => `line${i + 1}`),
  ...(extraOf(shot).note ? ['note'] : []),
  ...stampsOf(actsOf(shot.acts)).flatMap((_, i) => (i ? [`stamp${i + 1}`] : ['stamp', 'stamp1'])),
];
export const source: ShotDef = {
  use: 'source',
  does: 'where the story comes from: a white page of our own over a photograph out of focus. Any photograph (dark halls and streets are best)',
  fields: {
    'title!': 'the title, word for word; about 60 letters',
    'publisher!': 'who published it: "Meta newsroom"',
    date: '"21 Dec 2026"',
    lines: 'up to 3 short lines under it, about 60 letters each',
    note: 'small line at the foot: "Our card. Title of the page."',
    label: 'the small line on top, "FROM THE SOURCE"',
    light: 'how bright the photograph behind is, 0.6',
  },
  acts: {
    land: {does: 'only heard: the page comes down (at "@start")', sound: 'card@-18', args: {}, frames: 6},
    mark: {
      does: 'the yellow marker runs over words, letter by letter while they are spoken',
      sound: 'marker@-22',
      args: {
        words: 'words as they stand on the page (title, publisher, date, lines)',
        line: 'or a whole line of "lines", from 1; without both: the title',
      },
      says: 'words',
      frames: 12,
    },
    ring: {
      does: 'a pen draws a ring round words',
      sound: 'paper_tap@-26',
      args: {words: 'words as they stand on the page; without them: the date'},
      frames: 13,
    },
    line: {
      does: 'a line of "lines" appears (without a number the last ones wait, in order)',
      sound: 'pop@-24',
      args: {line: 'its number, from 1'},
      frames: 8,
    },
    stamp: {
      does: 'a rubber stamp lands on the page; a second one under it',
      sound: 'stamp_thud@-14 + slap@-24',
      args: {'text!': '"NOT TESTED BY US"', tone: 'plain (blue, usual), good (green) or bad (red)'},
      frames: 9,
    },
  },
  parts: partNames,
  framing: framingOf,
  check: (shot) => {
    const x = extraOf(shot);
    const out: string[] = [];
    if (typeof x.title !== 'string' || typeof x.publisher !== 'string') return ['"title" and "publisher" are texts'];
    if (x.lines !== undefined && !Array.isArray(x.lines)) return ['"lines" is a list of texts'];
    if (x.title.length > 84) out.push(`the title has ${x.title.length} letters, 84 at most`);
    if ((x.lines?.length ?? 0) > 3) out.push(`${x.lines!.length} lines; 3 at most can be read`);
    for (const l of x.lines ?? []) if (l.length > 70) out.push(`"${l}" is too long for a line (70 letters)`);
    if (typeof shot.crop === 'object' && !shot.crop.part)
      out.push('the page takes the framings "screen", "line", "mid", "wide" or {"part"}');
    const page = pageOf(shot, SUBJECT);
    if (page.scale < 0.72) out.push('too much on one page: a shorter title, fewer lines or one stamp less');
    if (stampsOf(actsOf(shot.acts)).length > 2) out.push('two stamps at most');
    for (const a of shot.acts) {
      if ((a.act === 'mark' || a.act === 'ring') && !targets(page, x, a)?.length)
        out.push(
          a.act === 'ring' && a.words === undefined
            ? '"ring" without "words" goes round the date, and there is none'
            : `"${a.act}": the words "${String(a.words ?? a.line)}" do not stand on the page like that`,
        );
      if (a.act === 'stamp' && String(a.text).length > 20)
        out.push(`the stamp "${String(a.text)}" is too long (20 letters)`);
      if (a.act === 'stamp' && !['plain', 'good', 'bad', undefined].includes(a.tone as string))
        out.push(`the tone of a stamp is plain, good or bad, not ${JSON.stringify(a.tone)}`);
    }
    return out;
  },
  draw: (p) => <Source {...p} />,
};
