/**
 * Small real pictures side by side (the pictures of a test: day 1 beside day 28, one group beside another): each in its own
 * cell, never larger than it can bear, with its name, and under it a thick bar with the number that was measured. One picture
 * file may hold a row of fields (day 1, 7, 14 ...): `n` says which is seen, `run` lets them pass by. What is on the pictures
 * stays as it is; words, bars and rings are ours and lie over or beside them.
 */
import {Img, staticFile} from 'remotion';
import {actsOf, PAST} from '../core/acts';
import type {Acts, Crop, PlannedShot, ShotDef, ShotProps} from '../core/types';
import {FORM, W, type Zone} from '../core/zones';
import {BOTH} from '../ui/fonts';
import type {Box} from '../ui/Marker';
import {exactText} from '../ui/text';
import {clamp, easeInOut, easeOut, lerp, prog} from '../ui/time';
import {Keep} from '../video/Keep';
import type {ShotExtras} from '../core/schema';
import {itemsOf, Scene, sourceOf, widthOf, type Extra, extraOf} from './real';

const F = 1 / 30;
type Cell = {
  /** Which picture of the set, from 1. */ of?: number;
  /** Which field of it, from 1; without it the whole picture. */ n?: number;
  name?: string;
  under?: string;
  share?: number;
  number?: string;
  tone?: string;
  /** The point that stays in the middle, shares of the field. */ eye?: [number, number];
};
type Data = Extra & {
  cells?: Cell[];
  fields?: number;
  names?: string[];
  tag?: string;
  note?: string;
  /** The bars under each other, all with one full width, their groups' names in them. */ rows?: boolean;
  total?: {share: number; number: string; text: string; tone?: string};
};
const TONES: Record<string, string> = {green: '#1FA85F', amber: '#D98514', grey: '#77839A', red: '#D8383F'};
const SHADE = '0 2px 5px rgba(4,6,12,.8), 0 0 18px rgba(4,6,12,.6)';
const telugu = (x: string) => /[\u0c00-\u0c7f]/.test(x);
const fit = (text: string, room: number, size: number, weight: 500 | 700 | 800 = 800) =>
  Math.min(size, (size * room) / Math.max(1, widthOf(text, size, weight)));

const dataOf = (shot: PlannedShot): Data => extraOf<Data>(shot);
const cellsOf = (shot: PlannedShot): Cell[] => dataOf(shot).cells ?? [];
const chosen = (crop: Crop | undefined): number =>
  typeof crop === 'object' && /^cell\d$/.test(crop.part ?? '') ? Number(crop.part!.slice(4)) - 1 : -1;
/** Rows of bars: how high one is, and the space all of them take; `near`: they are what is looked at. */
const rowsOf = (n: number, near: boolean) => {
  const h = near ? 150 : 84;
  return {h, all: n * (h + 12) + 4};
};
const onRows = (crop: Crop | undefined): boolean => typeof crop === 'object' && crop.part === 'rows';
/** The cells' places for a framing: all alike, or one larger and the others smaller. */
const places = (cells: Cell[], near: number, zone: Zone, total = false, rows = 0): Box[] => {
  const high = zone[3] < 1100; // above the presenter
  const low = (rows || (cells.some((c) => c.share !== undefined) ? 110 : 0)) + (total ? 152 : 0);
  const under = !rows && cells.some((c) => c.under);
  const [y0, y1] = high
    ? [184, (zone[3] < 950 ? 850 : 950) - low - (under ? 54 : 0)]
    : FORM
      ? [194, zone[3] - 60 - low - (under ? 54 : 0)]
      : [380, 1290 - low - (under ? 54 : 0)];
  const n = cells.length;
  const gap = n > 3 ? 10 : 24;
  const room = 960 - gap * (n - 1);
  if (n === 1) {
    const w = near === 0 ? 720 : 600;
    return [{x: (W - w) / 2, y: y0, w, h: y1 - y0}];
  }
  const h = n > 3 ? Math.min(y1 - y0, 440) : y1 - y0;
  const big = near < 0 ? room / n : (room / n) * (n === 2 ? 1.24 : 1.5);
  let x = 60;
  return cells.map((_, i) => {
    const w = near < 0 ? room / n : i === near ? big : (room - big) / (n - 1);
    const b = {x, y: y0 + (y1 - y0 - h) / 2, w, h};
    x += w + gap;
    return b;
  });
};
/** Which field a cell shows at time t (between two while they pass). */
const fieldAt = (t: number, acts: Acts, i: number, c: Cell, of: number): number => {
  const a = acts.list.find((x) => x.act === 'run' && Number(x.cell ?? 1) === i + 1);
  if (!a || c.n === undefined) return c.n ?? 1;
  const p = a.at <= PAST ? 1 : prog(t, a.at, a.until !== undefined ? a.until - a.at : 1.2);
  return lerp(c.n, Number(a.to ?? of), p);
};

const Fields = (p: ShotProps) => {
  const {t, shot, acts, zone, cut} = p;
  const x = dataOf(shot);
  const cells = cellsOf(shot);
  const items = itemsOf(shot.plate);
  const of = x.fields ?? 5;
  const go = shot.before !== undefined ? easeOut(prog(t, cut - F, 5 * F)) : 1;
  const [rowA, rowB] = [shot.before ?? shot.crop, shot.crop].map((c) =>
    x.rows ? rowsOf(cells.length, onRows(c)) : {h: 0, all: 0},
  ) as [{h: number; all: number}, {h: number; all: number}];
  const [a, b] = [
    places(cells, chosen(shot.before ?? shot.crop), zone, !!x.total, rowA.all),
    places(cells, chosen(shot.crop), zone, !!x.total, rowB.all),
  ];
  const [split, foot] = [zone[3] < 1100, zone[3] < 950 ? 860 : zone[3] < 1100 ? 960 : FORM ? zone[3] - 44 : 1296];
  const top = split || FORM ? 104 : 290;
  const tagW = x.tag ? widthOf(x.tag, 50, 800) + 40 : 0;
  const titleSize = x.title ? fit(x.title, 960 - tagW - (tagW ? 24 : 0), x.note ? 50 : 58) : 0;
  const who = sourceOf(shot, items[(cells[0]?.of ?? 1) - 1]!);
  const src = `Source: ${who}${x.when && !who.endsWith(x.when) ? `, ${x.when}` : ''}`;
  const push = 1 + 0.012 * Math.min(6, t);
  return (
    <Scene p={p} item={items[0]!}>
      {cells.map((c, i) => {
        const item = items[(c.of ?? 1) - 1]!;
        const come = acts.list.find((q) => q.act === 'come' && Number(q.cell ?? 1) === i + 1);
        const on = come ? easeOut(prog(t, come.at - 2 * F, 0.28)) : 1;
        if (on <= 0) return null;
        const g = {
          x: lerp(a[i]!.x, b[i]!.x, go),
          y: lerp(a[i]!.y, b[i]!.y, go),
          w: lerp(a[i]!.w, b[i]!.w, go),
          h: lerp(a[i]!.h, b[i]!.h, go),
        };
        const whole = c.n === undefined;
        const [fw, fh] = [item.size[0] / (whole ? 1 : of), item.size[1]];
        const inset = whole ? 0 : 0.03; // the thin frame round the row stays outside
        const s = Math.max(g.w / (fw * (1 - 2 * inset)), g.h / (fh * (1 - 2 * inset))) * push;
        const eye = c.eye ?? [0.5, whole ? 0.5 : 0.56];
        const off = (len: number, room: number, share: number, rim: number) =>
          clamp(room / 2 - len * share, room - len * (1 - rim), -len * rim);
        const [ox, oy] = [off(fw * s, g.w, eye[0]!, inset), off(fh * s, g.h, eye[1]!, inset)];
        const at = fieldAt(t, acts, i, c, of);
        const [k0, mix] = [
          Math.min(of, Math.floor(at + 1e-6)),
          easeInOut(clamp((at - Math.floor(at + 1e-6) - 0.45) / 0.55)),
        ];
        const name = x.rows
          ? (c.name ?? c.under)
          : whole
            ? c.name
            : (x.names?.[Math.min(of, k0 + (mix >= 0.5 ? 1 : 0)) - 1] ?? c.name); // a day is named when it is what one sees
        const bar = acts.list
          .filter((q) => q.act === 'bar' && Number(q.cell ?? 1) === i + 1 && t >= q.at - 2 * F)
          .pop();
        const waits = acts.list.some((q) => q.act === 'bar' && Number(q.cell ?? 1) === i + 1 && q.at > PAST);
        const grown = bar
          ? bar.at <= PAST
            ? 1
            : easeOut(prog(t, bar.at - 2 * F, bar.until !== undefined ? bar.until - bar.at : 0.7))
          : waits
            ? 0
            : 1;
        const share = c.share !== undefined ? lerp(Number(bar?.from ?? 0), c.share, grown) : 0;
        const dim = acts.list.filter((q) => q.act === 'look' && t >= q.at - 2 * F).pop();
        const dark =
          dim && Number(dim.cell ?? 1) !== i + 1 ? 0.55 * (dim.at <= PAST ? 1 : prog(t, dim.at - 2 * F, 0.2)) : 0;
        const ring = acts.list
          .filter((q) => q.act === 'ring' && Number(q.cell ?? 1) === i + 1 && t >= q.at - 2 * F)
          .pop();
        const ask = acts.list.find((q) => q.act === 'ask' && Number(q.cell ?? 1) === i + 1);
        const nameSize = name ? fit(name, g.w - 44, cells.length > 3 ? 40 : 48) : 0;
        const by = g.y + g.h + (c.under ? 58 : 12);
        const num = grown > 0.93 ? c.number : ''; // never a number that nobody measured
        const shown = c.share === undefined || !waits || bar;
        const gone = ring ? acts.list.find((q) => q.act === 'off' && q.at >= ring.at) : undefined;
        const r = ring ? (Array.isArray(ring.box) ? (ring.box as number[]) : [0.3, 0.3, 0.4, 0.55]) : null;
        return (
          <div key={i} style={{position: 'absolute', left: 0, top: (1 - on) * 46, opacity: Math.min(1, on * 1.6)}}>
            <div
              style={{
                position: 'absolute',
                left: g.x,
                top: g.y,
                width: g.w,
                height: g.h,
                overflow: 'hidden',
                borderRadius: 14,
                background: '#fff',
                boxShadow: '0 18px 60px rgba(0,0,0,.5), 0 0 0 2px rgba(255,255,255,.5)',
              }}
            >
              {(mix > 0 && k0 < of && !whole ? [k0, k0 + 1] : [k0]).map((k, j) => (
                <div
                  key={k}
                  style={{
                    position: 'absolute',
                    left: 0,
                    top: 0,
                    width: g.w,
                    height: g.h,
                    overflow: 'hidden',
                    opacity: j ? mix : 1,
                  }}
                >
                  <Img
                    src={staticFile(item.photo)}
                    style={{
                      position: 'absolute',
                      left: 0,
                      top: 0,
                      width: item.size[0],
                      height: item.size[1],
                      transformOrigin: '0 0',
                      transform: `translate(${ox - (whole ? 0 : (k - 1) * fw * s)}px, ${oy}px) scale(${s})`,
                    }}
                  />
                </div>
              ))}
              {dark > 0 && (
                <div
                  style={{
                    position: 'absolute',
                    left: 0,
                    top: 0,
                    width: g.w,
                    height: g.h,
                    background: `rgba(6,9,16,${dark})`,
                  }}
                />
              )}
              {name && (
                <div
                  data-tag={name}
                  style={{
                    position: 'absolute',
                    left: 12,
                    top: g.h - nameSize * 1.42 - 12,
                    height: nameSize * 1.42,
                    lineHeight: `${nameSize * 1.5}px`,
                    padding: '0 14px',
                    borderRadius: 10,
                    background: 'rgba(10,14,22,.88)',
                    color: '#fff',
                    fontFamily: BOTH,
                    fontWeight: 800,
                    fontSize: nameSize,
                    whiteSpace: 'pre',
                    ...exactText,
                  }}
                >
                  {name}
                </div>
              )}
              {ask && t >= ask.at - F && (
                <div
                  style={{
                    position: 'absolute',
                    left: (Number(ask.x ?? 0.5) - 0.5) * g.w,
                    top: g.h * 0.24,
                    width: g.w,
                    textAlign: 'center',
                    fontFamily: BOTH,
                    fontWeight: 800,
                    fontSize: 300,
                    lineHeight: 1,
                    color: '#FFDD26',
                    textShadow: '0 6px 26px rgba(4,6,12,.75), 0 0 4px rgba(4,6,12,.9)',
                    transform: `scale(${lerp(0.6, 1, easeOut(prog(t, ask.at - F, 0.22)))})`,
                  }}
                >
                  ?
                </div>
              )}
              {shot.keep !== 'none' && i === Math.max(0, chosen(shot.crop)) && t > cut + 0.25 && on >= 1 && (
                <Keep
                  id={`cell${i + 1}`}
                  quad={[
                    [4, 4],
                    [g.w - 4, 4],
                    [g.w - 4, g.h - 4],
                    [4, g.h - 4],
                  ]}
                />
              )}
            </div>
            {r && (
              <svg
                style={{
                  position: 'absolute',
                  left: 0,
                  top: 0,
                  width: 1,
                  height: 1,
                  overflow: 'visible',
                  opacity: gone ? 1 - prog(t, gone.at - F, 0.12) : 1,
                }}
              >
                {[
                  'rgba(6,8,14,.5)',
                  String({yellow: '#FFDD26', white: '#fff', green: '#2FD67B'}[String(ring!.tone ?? '')] ?? '#FF3B3F'),
                ].map((col, j) => (
                  <ellipse
                    key={j}
                    cx={g.x + (r[0]! + r[2]! / 2) * g.w}
                    cy={g.y + (r[1]! + r[3]! / 2) * g.h}
                    rx={(r[2]! / 2) * g.w}
                    ry={(r[3]! / 2) * g.h}
                    transform={`rotate(-4 ${g.x + g.w / 2} ${g.y + g.h / 2})`}
                    fill="none"
                    stroke={col}
                    strokeWidth={j ? 10 : 17}
                    strokeLinecap="round"
                    pathLength={1}
                    strokeDasharray="1 2"
                    strokeDashoffset={1 - (ring!.at <= PAST ? 1 : easeInOut(prog(t, ring!.at - F, 0.42)))}
                  />
                ))}
              </svg>
            )}
            {c.under && !x.rows && (
              <div
                data-tag={c.under}
                style={{
                  position: 'absolute',
                  left: g.x,
                  top: g.y + g.h + 6,
                  width: g.w,
                  height: 50,
                  lineHeight: '54px',
                  textAlign: 'center',
                  fontFamily: BOTH,
                  fontWeight: 800,
                  fontSize: fit(c.under, g.w - 8, 42),
                  color: '#FAFBFF',
                  whiteSpace: 'pre',
                  textShadow: SHADE,
                  ...exactText,
                }}
              >
                {c.under}
              </div>
            )}
            {x.rows &&
              c.share !== undefined &&
              (() => {
                const [h, all] = [lerp(rowA.h, rowB.h, go), lerp(rowA.all, rowB.all, go)];
                const [y, big] = [
                  foot - 10 - all + i * (h + 12) + 8,
                  fit(c.number ?? '', 500, Math.min(112, h * 0.72)),
                ];
                const numW = widthOf(c.number ?? '', big, 800);
                const label = c.under ?? c.name ?? '';
                const free = 960 * (1 - (c.share ?? 0) / 100) - 40; // beside the end of its own bar when there is room, else on it
                const lw = fit(
                  label,
                  free > 180 ? Math.min(free, 960 - 72 - numW) : 960 - 72 - numW,
                  Math.min(56, h * 0.5),
                );
                return (
                  <div
                    style={{
                      position: 'absolute',
                      left: 60,
                      top: y,
                      width: 960,
                      height: h,
                      borderRadius: 14,
                      overflow: 'hidden',
                      background: 'rgba(232,238,250,.2)',
                      boxShadow: '0 0 0 2px rgba(255,255,255,.35)',
                    }}
                  >
                    <div
                      style={{
                        position: 'absolute',
                        left: 0,
                        top: 0,
                        width: (960 * share) / 100,
                        height: h,
                        background: TONES[c.tone ?? 'green'] ?? c.tone,
                      }}
                    />
                    <div
                      data-tag={num || '?'}
                      style={{
                        position: 'absolute',
                        left: 22,
                        top: 0,
                        height: h,
                        lineHeight: `${h * 1.07}px`,
                        fontFamily: BOTH,
                        fontWeight: 800,
                        fontSize: big,
                        color: '#fff',
                        whiteSpace: 'pre',
                        textShadow: SHADE,
                        opacity: num || !bar ? 1 : 0,
                        ...exactText,
                      }}
                    >
                      {num || '?'}
                    </div>
                    <div
                      data-tag={label}
                      style={{
                        position: 'absolute',
                        right: 22,
                        top: 0,
                        height: h,
                        lineHeight: `${h * 1.07}px`,
                        fontFamily: BOTH,
                        fontWeight: 800,
                        fontSize: lw,
                        color: '#fff',
                        whiteSpace: 'pre',
                        textShadow: SHADE,
                        ...exactText,
                      }}
                    >
                      {label}
                    </div>
                  </div>
                );
              })()}
            {!x.rows && c.share !== undefined && shown && (
              <div
                style={{
                  position: 'absolute',
                  left: g.x,
                  top: by,
                  width: g.w,
                  height: 92,
                  borderRadius: 14,
                  overflow: 'hidden',
                  background: 'rgba(232,238,250,.2)',
                  boxShadow: '0 0 0 2px rgba(255,255,255,.35)',
                }}
              >
                <div
                  style={{
                    position: 'absolute',
                    left: 0,
                    top: 0,
                    width: (g.w * share) / 100,
                    height: 92,
                    background: TONES[c.tone ?? 'green'] ?? c.tone,
                  }}
                />
                <div
                  data-tag={c.number}
                  style={{
                    position: 'absolute',
                    left: 16,
                    top: 0,
                    height: 92,
                    lineHeight: '100px',
                    fontFamily: BOTH,
                    fontWeight: 800,
                    fontSize: fit(c.number ?? '', g.w - 32, 66),
                    color: '#fff',
                    whiteSpace: 'pre',
                    textShadow: SHADE,
                    opacity: Math.min(1, grown * 3),
                    ...exactText,
                  }}
                >
                  {num}
                </div>
              </div>
            )}
          </div>
        );
      })}
      {x.total &&
        (() => {
          const q = acts.get('sum');
          const g = q
            ? q.at <= PAST
              ? 1
              : easeOut(prog(t, q.at - 2 * F, q.until !== undefined ? q.until - q.at : 0.7))
            : 1;
          const [w, y] = [fit(x.total.number, 620, 112), foot - 150];
          return (
            <div
              style={{
                position: 'absolute',
                left: 60,
                top: y,
                width: 960,
                height: 138,
                borderRadius: 16,
                overflow: 'hidden',
                background: 'rgba(232,238,250,.2)',
                boxShadow: '0 0 0 2px rgba(255,255,255,.35)',
              }}
            >
              <div
                style={{
                  position: 'absolute',
                  left: 0,
                  top: 0,
                  width: (960 * x.total.share * g) / 100,
                  height: 138,
                  background: TONES[x.total.tone ?? 'green'] ?? x.total.tone,
                }}
              />
              <div
                data-tag={x.total.number}
                style={{
                  position: 'absolute',
                  left: 24,
                  top: 0,
                  height: 138,
                  lineHeight: '150px',
                  fontFamily: BOTH,
                  fontWeight: 800,
                  fontSize: w,
                  color: '#fff',
                  whiteSpace: 'pre',
                  textShadow: SHADE,
                  opacity: g > 0.93 ? 1 : 0,
                  ...exactText,
                }}
              >
                {x.total.number}
              </div>
              {x.total.text.split('\n').map((l, i, all) => (
                <div
                  key={i}
                  data-tag={l}
                  style={{
                    position: 'absolute',
                    right: 24,
                    top: (138 - all.length * 50) / 2 + i * 50,
                    height: 50,
                    lineHeight: '54px',
                    textAlign: 'right',
                    fontFamily: BOTH,
                    fontWeight: 800,
                    fontSize: fit(l, 380, 40),
                    color: '#fff',
                    whiteSpace: 'pre',
                    textShadow: SHADE,
                    ...exactText,
                  }}
                >
                  {l}
                </div>
              ))}
            </div>
          );
        })()}
      {x.tag && (
        <div
          data-tag={x.tag}
          style={{
            position: 'absolute',
            left: 60,
            top,
            width: tagW,
            height: 66,
            lineHeight: telugu(x.tag) ? '72px' : '70px',
            textAlign: 'center',
            borderRadius: 10,
            background: '#FFDD26',
            color: '#141A26',
            fontFamily: BOTH,
            fontWeight: 800,
            fontSize: 50,
            whiteSpace: 'pre',
            boxShadow: '0 4px 16px rgba(4,6,12,.4)',
            ...exactText,
          }}
        >
          {x.tag}
        </div>
      )}
      {x.title && (
        <div
          data-tag={x.title}
          style={{
            position: 'absolute',
            left: 60 + tagW + (tagW ? 24 : 0),
            top,
            height: 66,
            lineHeight: '72px',
            fontFamily: BOTH,
            fontWeight: 800,
            fontSize: titleSize,
            color: '#FAFBFF',
            whiteSpace: 'pre',
            textShadow: SHADE,
            ...exactText,
          }}
        >
          {x.title}
        </div>
      )}
      {x.note &&
        (() => {
          const used = tagW + (tagW ? 24 : 0) + (x.title ? widthOf(x.title, titleSize, 800) + 28 : 0);
          const size = fit(x.note, 960 - used, 36, 700);
          return (
            <div
              data-tag={x.note}
              style={{
                position: 'absolute',
                left: 60 + used,
                top: top + 4,
                height: 62,
                lineHeight: '68px',
                fontFamily: BOTH,
                fontWeight: 700,
                fontSize: size,
                color: '#FFE36A',
                whiteSpace: 'pre',
                textShadow: SHADE,
                ...exactText,
              }}
            >
              {x.note}
            </div>
          );
        })()}
      <div
        data-tag={src}
        style={{
          position: 'absolute',
          left: 60,
          top: foot,
          height: 42,
          lineHeight: '46px',
          fontFamily: BOTH,
          fontWeight: 500,
          fontSize: fit(src, 876, 31, 500),
          color: 'rgba(250,251,255,.92)',
          whiteSpace: 'pre',
          textShadow: SHADE,
          ...exactText,
        }}
      >
        {src}
      </div>
    </Scene>
  );
};

/** The most a cell's picture is enlarged in 4K, where it stands. */
const enlarged = (shot: PlannedShot, zone: Zone) => {
  const [x, cells, items] = [dataOf(shot), cellsOf(shot), itemsOf(shot.plate)];
  const at = places(
    cells,
    chosen(shot.crop),
    zone,
    !!x.total,
    x.rows ? rowsOf(cells.length, onRows(shot.crop)).all : 0,
  );
  const times = Math.max(
    ...cells.map((c, i) => {
      const [w, h] = items[(c.of ?? 1) - 1]!.size;
      const k = c.n === undefined ? 1 : 0.94;
      return 2 * Math.max(at[i]!.w / ((w / (c.n === undefined ? 1 : (x.fields ?? 5))) * k), at[i]!.h / (h * k));
    }),
  );
  return {times, wider: 'Fewer cells side by side make each larger, more make them smaller'};
};

export const fields: ShotDef & ShotExtras = {
  enlarged,
  use: 'fields',
  does: 'one to five small real pictures side by side (day 1 and day 28, one group and another), each with its name and a thick bar with its number; `plate` is a photograph or a set made by real/import.py',
  fields: {
    'cells!':
      'one to five: {of: which picture of the set (1), n: which field of it (none: the whole picture), name, under: a text under it, share: 0 to 100 (a bar), number: "about 98 %", tone: green, amber, grey, red, eye: [x, y] shares that stay in the middle}',
    fields: 'how many fields a picture file has side by side (5)',
    names: 'the name of every field: ["DAY 1", "DAY 7", ...]',
    tag: 'one loud word at the top left: "MICE"',
    title: 'a few large words beside it',
    total:
      'one number for all, a large bar under the cells: {share: 98, number: "about 98 %", text: "of the shaved\\npatch", tone}',
    note: 'a smaller text beside the title',
    rows: 'true: the bars stand under each other, all with the same full width (groups that are compared); crop {"part": "rows"} makes them large',
    source: 'who made it; usual: the credit of the piece',
    when: 'its date',
  },
  acts: {
    run: {
      does: 'the fields of a cell pass by up to the last',
      sound: 'slide_scrape@-30',
      args: {cell: 'which (1)', to: 'up to this field (the last)'},
      frames: 20,
    },
    come: {does: 'a cell lands; before it is not there', sound: 'card@-20', args: {cell: 'which (1)'}, frames: 8},
    bar: {
      does: 'its bar grows, then its number stands there',
      sound: 'pop@-24',
      args: {cell: 'which (1)', from: 'from this share (0); it may fall'},
      frames: 20,
    },
    sum: {does: 'the bar of "total" grows, then its number stands there', sound: 'pop@-24', args: {}, frames: 20},
    look: {does: 'the other cells go darker', args: {cell: 'which stays bright (1)'}, frames: 6},
    ring: {
      does: 'a pen draws a ring',
      sound: 'paper_tap@-26',
      args: {cell: 'which (1)', box: '[x, y, w, h], shares of the cell', tone: 'red, yellow, white, green'},
      frames: 13,
    },
    ask: {
      does: 'a large question mark on it',
      sound: 'pop@-20',
      args: {cell: 'which (1)', x: 'its middle, share of the width (0.5)'},
      frames: 7,
    },
    off: {does: 'rings go away', args: {}, frames: 5},
  },
  parts: (shot) => ['all', ...(dataOf(shot).rows ? ['rows'] : []), ...cellsOf(shot).map((_, i) => `cell${i + 1}`)],
  framing: (shot, crop, zone) => {
    if (onRows(crop)) return {s: 1.7, focus: [W / 2, 700], at: [W / 2, 700]};
    const near = chosen(crop);
    const n = cellsOf(shot);
    const [all, b] = [places(n, -1, zone, !!dataOf(shot).total), places(n, near, zone, !!dataOf(shot).total)];
    const i = Math.max(0, near);
    return {
      s: near < 0 ? 1 : b[i]!.w / all[i]!.w,
      focus: [all[i]!.x + all[i]!.w / 2, all[i]!.y + all[i]!.h / 2],
      at: [b[i]!.x + b[i]!.w / 2, b[i]!.y + b[i]!.h / 2],
    };
  },
  check: (shot, plate) => {
    if (!(plate as {real?: unknown}).real) return ['"fields" shows real pictures: "film.id", made by real/import.py'];
    const x = dataOf(shot);
    const list = x.cells;
    if (!Array.isArray(list) || !list.length || list.length > 5) return ['"cells" is a list of one to five'];
    const out: string[] = [];
    const items = itemsOf(shot.plate);
    list.forEach((c, i) => {
      for (const k of Object.keys(c))
        if (!['of', 'n', 'name', 'under', 'share', 'number', 'tone', 'eye'].includes(k))
          out.push(`cell ${i + 1}: unknown "${k}"`);
      if (!items[(c.of ?? 1) - 1]) out.push(`cell ${i + 1}: ${shot.plate} has ${items.length} pictures`);
      if (c.n !== undefined && !(c.n >= 1 && c.n <= (x.fields ?? 5)))
        out.push(`cell ${i + 1}: there is no field ${c.n}`);
      if ((c.share === undefined) !== (c.number === undefined))
        out.push(`cell ${i + 1}: "share" and "number" go together`);
    });
    for (const a of actsOf(shot.acts).list)
      if (a.cell !== undefined && !list[Number(a.cell) - 1]) out.push(`"${a.act}": there is no cell ${String(a.cell)}`);
    return out;
  },
  draw: (p) => <Fields {...p} />,
};
