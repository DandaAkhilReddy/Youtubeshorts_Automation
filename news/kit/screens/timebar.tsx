/** Time as a bar: one length of it, divided into who used it; or several times beside each other at one true scale. */
import type {Acts, ScreenDef} from '../core/types';
import {WIDE} from '../core/zones';
import {withGold} from '../ui/parts';
import {backOut, bump, clamp, easeInOut, easeOut, prog, type Rect} from '../ui/time';
import {
  AppPage,
  appBoard,
  block,
  comes,
  down,
  Ghost,
  DARK,
  fit,
  goldWidth,
  LIGHT,
  Sheet,
  Status,
  Text,
  toneOf,
  up,
} from './board';

type Part = {name: string; s: number; value?: string; tone?: string};
export type TimebarData = {
  app: 'timebar';
  parts: Part[];
  view?: 'split' | 'compare';
  name?: string;
  title?: string;
  total?: string;
  dark?: boolean;
};
const say = (p: Part) =>
  p.value ?? (p.s >= 1 ? `${Number(p.s.toFixed(2))} s` : `${Number((p.s * 1000).toPrecision(3))} ms`);
const LEAST = 12;
/** Lengths of the parts on `room` px: true, but nothing thinner than can be seen. */
const lengths = (parts: Part[], room: number): number[] => {
  const all = parts.reduce((a, p) => a + p.s, 0);
  const small = parts.map((p) => (p.s / all) * room < LEAST);
  const left = room - small.filter(Boolean).length * LEAST;
  const rest = parts.reduce((a, p, i) => a + (small[i] ? 0 : p.s), 0);
  return parts.map((p, i) => (small[i] ? LEAST : (p.s / rest) * left));
};
const plan = (d: TimebarData, w: number, h: number) => {
  const b = appBoard(d, w, h);
  const {W, H, tall} = b;
  const n = d.parts.length;
  const top = tall ? (d.title ? 280 : 130) : d.title || d.total ? 170 : 60;
  const foot = tall ? H - 110 : H - 50;
  if (d.view === 'compare') {
    const rh = Math.min(tall ? 250 : 210, (Math.min(foot, 1060) - top) / n);
    const x = tall ? 36 : 60;
    return {...b, top, bar: null, rows: d.parts.map((_, i): Rect => ({x, y: top + i * rh, w: W - 2 * x, h: rh}))};
  }
  if (tall) {
    const bar = {x: 46, y: top, w: 130, h: Math.min(foot, 1010) - top};
    const rh = bar.h / n;
    return {...b, top, bar, rows: d.parts.map((_, i): Rect => ({x: 218, y: top + i * rh, w: W - 236, h: rh}))};
  }
  const bar = {x: 60, y: top, w: W - 120, h: 150};
  const y0 = bar.y + bar.h + 34;
  const rh = Math.min(116, (foot - y0) / n);
  return {...b, top, bar, rows: d.parts.map((_, i): Rect => ({x: 60, y: y0 + i * rh, w: W - 120, h: rh}))};
};
const on = (d: TimebarData, acts: Acts, i: number): number =>
  acts.has('part')
    ? comes(acts, 'part', i, d.parts.length)
    : acts.has('split')
      ? acts.at('split') + i * 0.12
      : comes(acts, 'part', i, d.parts.length);
/** 1 when it is not the one that is lit. */
const shade = (d: TimebarData, acts: Acts, t: number, i: number) => {
  const l = acts.list.filter((a) => a.act === 'light' && t >= a.at).pop();
  return l ? (Number(l.part) - 1 === i ? 0 : 0.68 * prog(t, l.at, 0.2)) : 0;
};
const draw: ScreenDef<TimebarData>['draw'] = ({t, w, h, data, acts}) => {
  const {W, tall, bar, rows, y0} = plan(data, w, h);
  const look = data.dark ? DARK : LIGHT;
  const max = Math.max(...data.parts.map((p) => p.s));
  const beat = (i: number) =>
    acts.list.filter((a) => a.act === 'light' && Number(a.part) - 1 === i).reduce((s, a) => s + bump(t, a.at, 0.35), 0);
  const total = data.total ?? '';
  const title = data.title
    ? tall
      ? block(data.title, W - 72, 150, 78, 2)
      : block(data.title, W - 160 - goldWidth(total, 92), 110, 88, 1)
    : null;
  const wake = acts.when('total');
  // one size of type for all names, so that rows read as one list
  const values = Math.min(tall && data.view === 'compare' ? 50 : 62, rows[0]!.h * 0.34);
  const names = Math.min(
    ...data.parts.map((p) => fit(p.name, rows[0]!.w - goldWidth(say(p), values) - 34, values, 700)),
  );
  return (
    <Sheet w={w} h={h} look={look}>
      <Status tall={tall} color={look.sub} />
      <AppPage d={data} y0={y0}>
        {title && (
          <Text x={tall ? 40 : 60} y={tall ? 96 : 150 - title.size * 1.2} size={title.size} text={title.lines} />
        )}
        {total && t >= wake && !tall && (
          <Text
            x={W - 60}
            y={44}
            align="right"
            size={92}
            text={total}
            style={{scale: String(1 + 0.12 * bump(t, wake, 0.3)), transformOrigin: '100% 60%'}}
          />
        )}
        {bar &&
          (() => {
            const len = lengths(data.parts, tall ? bar.h : bar.w);
            const drawn = easeOut(prog(t, acts.when('total'), 0.5));
            let at = 0;
            return (
              <>
                <div
                  style={{
                    position: 'absolute',
                    left: bar.x,
                    top: bar.y,
                    width: bar.w,
                    height: bar.h,
                    borderRadius: 26,
                    background: look.soft,
                    boxShadow: 'inset 0 4px 12px rgba(14,21,34,.22)',
                  }}
                />
                <div
                  style={{
                    position: 'absolute',
                    left: bar.x,
                    top: bar.y,
                    width: tall ? bar.w : bar.w * drawn,
                    height: tall ? bar.h * drawn : bar.h,
                    borderRadius: 26,
                    overflow: 'hidden',
                    background: '#94A1BA',
                  }}
                >
                  {data.parts.map((p, i) => {
                    const l = len[i]!;
                    const from = at;
                    at += l;
                    const e = easeInOut(prog(t, on(data, acts, i), 0.3));
                    if (e <= 0) return null;
                    const gap = 3;
                    return (
                      <div
                        key={i}
                        style={{
                          position: 'absolute',
                          left: tall ? 0 : from + gap,
                          top: tall ? from + gap : 0,
                          width: tall ? bar.w : Math.max(5, (l - 2 * gap) * e),
                          height: tall ? Math.max(5, (l - 2 * gap) * e) : bar.h,
                          background: `linear-gradient(180deg, ${toneOf(p.tone, 'grey')} 0%, ${toneOf(p.tone, 'grey')} 60%, rgba(10,16,30,.18) 130%), ${toneOf(p.tone, 'grey')}`,
                          opacity: 1 - 0.75 * shade(data, acts, t, i),
                          boxShadow: `0 0 0 ${gap}px ${look.card}`,
                        }}
                      />
                    );
                  })}
                </div>
                {total && tall && t >= wake && (
                  <Text x={bar.x + bar.w / 2} y={bar.y + bar.h + 12} align="center" size={56} text={total} />
                )}
              </>
            );
          })()}
        {data.parts.map((p, i) => {
          const r = rows[i]!;
          const e = prog(t, on(data, acts, i), 0.2);
          if (e <= 0)
            return y0 ? (
              <div key={i}>
                <Ghost x={r.x + 4} y={r.y + r.h * 0.34} w={150 + 60 * ((i * 7) % 4)} h={r.h * 0.3} />
                <Ghost x={r.x + r.w - 130} y={r.y + r.h * 0.34} w={126} h={r.h * 0.3} />
              </div>
            ) : null;
          const c = toneOf(p.tone, 'grey');
          const v = say(p);
          const alpha = clamp(e * 2) * (1 - shade(data, acts, t, i));
          const s = WIDE ? 1 : 1 + 0.05 * beat(i); // large and wide, a row that grows leaves the column of its numbers
          if (data.view === 'compare') {
            const g = easeOut(prog(t, on(data, acts, i), 0.45));
            const bh = Math.min(110, r.h * 0.46);
            const size = values;
            return (
              <div
                key={i}
                style={{
                  position: 'absolute',
                  left: r.x,
                  top: r.y,
                  width: r.w,
                  height: r.h,
                  opacity: alpha,
                  transform: `scale(${s})`,
                  transformOrigin: '0 50%',
                }}
              >
                <Text x={0} y={(size - names) * 0.9} size={names} weight={700} text={p.name} />
                <Text x={r.w} y={0} align="right" size={size} text={v} />
                <div
                  style={{
                    position: 'absolute',
                    left: 0,
                    top: size * 1.2,
                    width: r.w,
                    height: bh,
                    borderRadius: 18,
                    background: look.soft,
                  }}
                />
                <div
                  style={{
                    position: 'absolute',
                    left: 0,
                    top: size * 1.2,
                    width: Math.max(12, r.w * (p.s / max) * g),
                    height: bh,
                    borderRadius: Math.min(18, Math.max(6, (r.w * p.s) / max / 2)),
                    background: `linear-gradient(180deg, ${c}, ${c}), ${c}`,
                    boxShadow: `0 0 ${18 * beat(i)}px ${c}`,
                  }}
                />
              </div>
            );
          }
          if (tall) {
            const size = Math.min(58, r.h * 0.34);
            return (
              <div
                key={i}
                style={{
                  position: 'absolute',
                  left: r.x,
                  top: r.y,
                  width: r.w,
                  height: r.h,
                  display: 'flex',
                  flexDirection: 'column',
                  justifyContent: 'center',
                  opacity: alpha,
                  transform: `translateX(${(1 - backOut(e)) * 60}px) scale(${s})`,
                  transformOrigin: '0 50%',
                }}
              >
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 16,
                    fontSize: fit(p.name, r.w - 46, size, 700),
                    fontWeight: 700,
                    lineHeight: 1.12,
                  }}
                >
                  <span style={{width: 28, height: 28, borderRadius: 8, background: c, flex: 'none'}} />
                  {withGold(p.name)}
                </div>
                <div style={{fontSize: size * 1.18, fontWeight: 800, lineHeight: 1.1, marginLeft: 44, color: look.ink}}>
                  {withGold(v)}
                </div>
              </div>
            );
          }
          const size = Math.min(70, r.h * 0.66);
          return (
            <div
              key={i}
              style={{
                position: 'absolute',
                left: r.x,
                top: r.y,
                width: r.w,
                height: r.h,
                opacity: alpha,
                transform: `translateY(${(1 - backOut(e)) * 30}px) scale(${s})`,
                transformOrigin: '0 50%',
                borderBottom: i < data.parts.length - 1 ? `2px solid ${look.line}` : undefined,
                boxSizing: 'border-box',
                display: 'flex',
                alignItems: 'center',
                gap: 26,
              }}
            >
              <span style={{width: size * 0.62, height: size * 0.62, borderRadius: 11, background: c, flex: 'none'}} />
              <span
                style={{flex: 1, fontSize: fit(p.name, r.w - goldWidth(v, size) - 130, size, 700), fontWeight: 700}}
              >
                {withGold(p.name)}
              </span>
              <span style={{fontSize: size, fontWeight: 800}}>{withGold(v)}</span>
            </div>
          );
        })}
      </AppPage>
    </Sheet>
  );
};
export const timebar: ScreenDef<TimebarData> = {
  app: 'timebar',
  does: 'a bar of time divided into who used it, or ("view": "compare") several times beside each other, true to scale: milliseconds against a blink',
  fields: {
    'parts!':
      'in order, 2 to 5: {name, s: seconds, value: what to write instead of the number ("?"), tone: violet, cyan, amber, green, red, grey}',
    view: '"split" (usual) or "compare"',
    title: 'over it',
    total: 'the whole ("2.0 s")',
    name: 'on a laptop: the app in the bar, default "Shop Assistant"',
    dark: 'true: for a monitor in a dark hall',
  },
  acts: {
    total: {does: 'the whole bar is drawn, still undivided', sound: 'slide_scrape@-28', args: {}, frames: 15},
    split: {does: 'it falls into its parts, one after the other', sound: 'data_whirr@-22', args: {}, frames: 26},
    part: {does: 'the next part comes', sound: 'pop@-22', args: {}, frames: 12},
    light: {
      does: 'one part stays lit, the others step back',
      sound: 'glint@-25',
      args: {'part!': 'its number, from 1'},
      frames: 8,
    },
  },
  check: (d) => {
    if (
      !Array.isArray(d.parts) ||
      d.parts.length < 1 ||
      d.parts.length > 5 ||
      d.parts.some((p) => typeof p?.s !== 'number' || !p.name)
    )
      return ['"parts" are 1 to 5 of {"name", "s": seconds}'];
    return d.parts.filter((p) => p.name.length > 24).map((p) => `"${p.name}" is too long for a row (24 letters)`);
  },
  line: (d) => (d.view === 'compare' ? 'rows' : 'bar'),
  parts: ({w, h, data}) => {
    const {k, bar: bar0, rows: rows0, W, tall, top, y0: under} = plan(data, w, h);
    const [bar, rows] = [bar0 && down(under, bar0), rows0.map((r) => down(under, r))];
    const last = rows[rows.length - 1]!;
    const y0 = under + (data.title || data.total ? (tall ? 90 : 40) : top);
    return {
      ...(bar ? {bar: up(k, bar)} : {}),
      rows: up(k, {x: rows[0]!.x, y: rows[0]!.y, w: rows[0]!.w, h: last.y + last.h - rows[0]!.y}),
      ...Object.fromEntries(rows.map((r, i) => [`part${i + 1}`, up(k, r)])),
      all: up(k, {x: 30, y: y0, w: W - 60, h: Math.max(last.y + last.h, bar ? bar.y + bar.h : 0) - y0}),
    };
  },
  draw,
};
