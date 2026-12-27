/** A list of suspects, crossed off one by one with a stamp: whatever a film hunts for (a time thief, a bug, a bottleneck). */
import type {Acts, ScreenDef} from '../core/types';
import {Stamp} from '../ui/Stamp';
import {withGold} from '../ui/parts';
import {backOut, bump, clamp, prog, type Rect} from '../ui/time';
import {
  AppPage,
  appBoard,
  block,
  Card,
  comes,
  down,
  Ghost,
  DARK,
  fit,
  LIGHT,
  Sheet,
  Status,
  Text,
  toneOf,
  up,
} from './board';

type Row = {name: string; note?: string; tone?: string; verdict?: string};
export type SuspectsData = {app: 'suspects'; rows: Row[]; title?: string; name?: string; dark?: boolean};
const good = (v: string) => /not|no |ok|clear|safe|free/i.test(v);
const lay = (d: SuspectsData, w: number, h: number) => {
  const b = appBoard(d, w, h);
  const top = d.title ? (b.tall ? 250 : 156) : b.tall ? 120 : 36;
  const foot = b.tall ? Math.min(b.H - 60, 1030) : b.H - 30;
  const x = b.tall ? 24 : 50;
  const rh = Math.min(b.tall ? 200 : 180, (foot - top) / d.rows.length);
  return {...b, top, rows: d.rows.map((_, i): Rect => ({x, y: top + i * rh, w: b.W - 2 * x, h: rh - 14}))};
};
const draw: ScreenDef<SuspectsData>['draw'] = ({t, w, h, data, acts}) => {
  const {W, tall, rows, y0} = lay(data, w, h);
  const look = data.dark ? DARK : LIGHT;
  const title = data.title ? block(data.title, W - 90, tall ? 130 : 100, tall ? 78 : 88, tall ? 2 : 1) : null;
  const lit = acts.list.filter((a) => a.act === 'light' && t >= a.at).pop();
  return (
    <Sheet w={w} h={h} look={look}>
      <Status tall={tall} color={look.sub} />
      <AppPage d={data} y0={y0}>
        {title && (
          <Text
            x={tall ? W / 2 : 50}
            y={tall ? 100 : 34}
            align={tall ? 'center' : 'left'}
            size={title.size}
            text={title.lines}
          />
        )}
        {data.rows.map((s, i) => {
          const r = rows[i]!;
          const e = prog(t, comes(acts, 'row', i, data.rows.length), 0.18);
          if (e <= 0)
            return y0 ? (
              <div key={i}>
                <Card r={r} look={look} style={{opacity: 0.45, boxShadow: 'none'}} />
                <Ghost x={r.x + 30} y={r.y + r.h * 0.3} w={r.h * 0.4} h={r.h * 0.4} />
                <Ghost x={r.x + 60 + r.h * 0.4} y={r.y + r.h * 0.36} w={300 + 70 * ((i * 5) % 3)} h={r.h * 0.28} />
              </div>
            ) : null;
          const tone = toneOf(s.tone, 'violet');
          const hit = acts.list.filter((a) => a.act === 'stamp' && Number(a.row) - 1 === i).pop();
          const at = hit?.at ?? (s.verdict ? -1000 : Infinity);
          const verdict = String(hit?.text ?? s.verdict ?? '');
          const p = prog(t, at, 0.12);
          const clean = good(verdict);
          const ink = toneOf(hit?.tone ?? (clean ? 'green' : 'red'), 'red');
          const away = lit ? (Number(lit.row) - 1 === i ? 0 : 0.6 * prog(t, lit.at, 0.2)) : 0;
          const on = lit && Number(lit.row) - 1 === i ? prog(t, lit.at, 0.15) : 0;
          const face = Math.min(r.h - 34, tall ? 84 : 112);
          const sw = tall ? 262 : 430;
          const sh = tall ? Math.min(80, r.h * 0.46) : Math.min(112, r.h * 0.8);
          const size = fit(
            s.name,
            r.w - face - 90 - (tall ? 0 : sw * (verdict || at < Infinity ? 1 : 0.55)),
            tall ? 62 : s.note && r.h > 104 ? Math.min(78, (r.h - 12) / 1.88) : 78,
          );
          const knock = bump(t, at, 0.16);
          return (
            <div
              key={i}
              style={{
                position: 'absolute',
                left: 0,
                top: 0,
                opacity: clamp(e * 2) * (1 - away),
                transform: `translate(${(1 - backOut(e)) * -80}px, ${5 * knock}px) scale(${1 + 0.03 * bump(t, lit && on ? lit.at : Infinity, 0.3)})`,
                transformOrigin: `${W / 2}px ${r.y + r.h / 2}px`,
              }}
            >
              <Card
                r={r}
                look={look}
                border={on > 0 ? tone : undefined}
                style={on > 0 ? {boxShadow: `0 0 ${46 * on}px ${tone}`} : undefined}
              />
              <div
                style={{
                  position: 'absolute',
                  left: r.x + 24,
                  top: r.y + (r.h - face) / 2,
                  width: face,
                  height: face,
                  borderRadius: face / 2,
                  background: tone,
                  color: '#FAFBFF',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  fontSize: face * 0.62,
                  fontWeight: 800,
                }}
              >
                {i + 1}
              </div>
              <div
                style={{
                  position: 'absolute',
                  left: r.x + 24 + face + 26,
                  top: r.y,
                  height: r.h,
                  display: 'flex',
                  flexDirection: 'column',
                  justifyContent: tall && s.note ? 'flex-start' : 'center',
                  paddingTop: tall && s.note ? 12 : 0,
                  boxSizing: 'border-box',
                  opacity: p > 0 && clean ? 0.55 : 1,
                }}
              >
                <div
                  style={{
                    fontSize: size,
                    fontWeight: 800,
                    lineHeight: 1.1,
                    textDecoration: p >= 1 && clean ? 'line-through' : undefined,
                    textDecorationThickness: 7,
                  }}
                >
                  {withGold(s.name)}
                </div>
                {s.note && r.h > 104 && (
                  <div
                    style={{fontSize: Math.min(48, size * 0.66), fontWeight: 700, color: look.sub, lineHeight: 1.15}}
                  >
                    {withGold(s.note)}
                  </div>
                )}
              </div>
              {p > 0 && (
                <div
                  style={{
                    position: 'absolute',
                    left: r.x + r.w - sw - (tall ? 12 : 24),
                    top: tall ? r.y + r.h - sh - 8 : r.y + (r.h - sh) / 2,
                  }}
                >
                  <Stamp id={`stamp${i}`} text={verdict} color={ink} w={sw} h={sh} p={p} rot={i % 2 ? 4 : -5} />
                </div>
              )}
            </div>
          );
        })}
      </AppPage>
    </Sheet>
  );
};
export const suspects: ScreenDef<SuspectsData> = {
  app: 'suspects',
  does: 'a list of 2 to 4 suspects that get their verdict by stamp: NOT GUILTY crosses one off, GUILTY is red',
  fields: {
    'rows!':
      'in order: {name, note: a small line ("0.03 s"), tone: colour of its number, verdict: a stamp that is there already}',
    title: 'over it ("Who took 2 seconds?")',
    name: 'on a laptop: the app in the bar, default "Shop Assistant"',
    dark: 'true: for a monitor in a dark hall',
  },
  acts: {
    row: {does: 'the next suspect comes', sound: 'pop@-21', args: {}, frames: 10},
    stamp: {
      does: 'the verdict is stamped on a row',
      sound: 'stamp_thud@-15',
      args: {
        'row!': 'its number, from 1',
        'text!': '"NOT GUILTY", "GUILTY" ...',
        tone: 'red, green, amber; usual: by the words',
      },
      frames: 14,
    },
    light: {
      does: 'one row stays lit, the others step back',
      sound: 'glint@-25',
      args: {'row!': 'its number, from 1'},
      frames: 8,
    },
  },
  check: (d) => {
    if (!Array.isArray(d.rows) || d.rows.length < 2 || d.rows.length > 4 || d.rows.some((r) => !r?.name))
      return ['"rows" are 2 to 4 of {"name", "note"}'];
    return d.rows.filter((r) => r.name.length > 18).map((r) => `"${r.name}" is too long beside its stamp (18 letters)`);
  },
  line: () => 'rows',
  parts: ({w, h, data}) => {
    const {k, rows: rows0, W, tall, y0: under} = lay(data, w, h);
    const rows = rows0.map((r) => down(under, r));
    const last = rows[rows.length - 1]!;
    const y0 = data.title ? under + (tall ? 92 : 28) : rows[0]!.y;
    return {
      rows: up(k, {x: rows[0]!.x, y: rows[0]!.y, w: rows[0]!.w, h: last.y + last.h - rows[0]!.y}),
      ...Object.fromEntries(rows.map((r, i) => [`row${i + 1}`, up(k, r)])),
      all: up(k, {x: 14, y: y0, w: W - 28, h: last.y + last.h + 10 - y0}),
    };
  },
  draw,
};
export type {Acts};
