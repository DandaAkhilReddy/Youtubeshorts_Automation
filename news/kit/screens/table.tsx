/**
 * A table inside a database: a bar goes down the rows and stops on one, its cells are uncovered, a row is added or
 * refused. The answer is in the database all along: it is uncovered, never worked out.
 */
import type {Acts, ScreenDef} from '../core/types';
import {DIM, HEAD, headTop, onCanvas, Page, pageOf, TEXT} from '../ui/board';
import {MONO} from '../ui/fonts';
import {DatabaseIcon} from '../ui/icons';
import {withGold} from '../ui/parts';
import {monoWidth} from '../ui/text';
import {backOut, bump, easeInOut, easeOut, lerp, prog, type Rect} from '../ui/time';
import {C} from '../ui/tokens';
import {marked} from './mark';

type TableData = {
  app: 'table';
  title?: string;
  name?: string;
  columns: string[];
  rows: string[][];
  hide?: number;
  note?: string;
};
const TONES: Record<string, [string, string]> = {
  ok: [C.success, C.paper],
  bad: [C.danger, C.paper],
  wait: ['#3A4767', TEXT],
};
/** "[ok:shipped]" -> the word and its pill. */
const cell = (text: string): {text: string; pill?: [string, string]} => {
  const m = text.match(/^\[(ok|bad|wait):([^\]]*)\]$/);
  return m ? {text: m[2]!, pill: TONES[m[1]!]} : {text};
};
const plan = (d: TableData, W: number, H: number, tall: boolean) => {
  const top = headTop(tall) + HEAD + 10;
  const cols = d.columns.map(
    (c, i) => Math.max(c.length * 0.8, ...d.rows.map((r) => cell(r[i] ?? '').text.length)) + 2.2,
  );
  const sum = cols.reduce((a, b) => a + b, 0);
  const x = cols.map((_, i) => 28 + ((W - 40) * cols.slice(0, i).reduce((a, b) => a + b, 0)) / sum);
  const size = Math.min(54, (W - 40) / (sum * 0.6));
  const headH = 58;
  const noteH = d.note ? 92 : 6;
  const row = Math.min(104, (H - top - headH - noteH) / Math.max(3, d.rows.length));
  return {top, x, size: Math.min(size, row * 0.62), headH, row, noteH};
};
const rowRect = (d: TableData, i: number, W: number, H: number, tall: boolean): Rect => {
  const p = plan(d, W, H, tall);
  return {x: 12, y: p.top + p.headH + 6 + i * p.row, w: W - 24, h: p.row - 6};
};
/** When row n (from 1) comes: with its `add`, else it is there from the start. Rows without a number: the last ones, in order. */
const comes = (d: TableData, acts: Acts): number[] => {
  const add = acts.list.filter((a) => a.act === 'add' || a.act === 'refuse');
  const out = d.rows.map(() => -1000);
  const free = add.filter((a) => a.row === undefined);
  for (const a of add) if (a.row !== undefined) out[Number(a.row) - 1] = a.at;
  free.forEach((a, i) => (out[d.rows.length - free.length + i] = a.at));
  return out;
};

const draw: ScreenDef<TableData>['draw'] = ({t, w, h, data, acts}) => {
  const {W, H, tall} = pageOf(w, h);
  const p = plan(data, W, H, tall);
  const at = comes(data, acts);
  const known = acts.has('known') ? acts.at('known') : acts.has('find') ? Infinity : -1000;
  const open = easeOut(prog(t, known, 0.16));
  // the bar goes from row to row as it is told
  const finds = acts.list.filter((a) => a.act === 'find');
  let bar = finds.length ? -1 : -9;
  let target = -1;
  let on = 0;
  for (const a of finds) {
    const dur = a.until !== undefined ? a.until - a.at : 0.3;
    const to = Number(a.row) - 1;
    bar = lerp(bar, to, easeInOut(prog(t, a.at - 0.06, dur)));
    on = Math.max(on, prog(t, a.at - 0.06, 0.08));
    if (t >= a.at - 0.06 + dur * 0.8) target = to;
  }
  const green = target >= 0 && acts.has('known') && open > 0.5;
  const noteAt = acts.when('note');
  return (
    <Page
      w={w}
      h={h}
      title={data.title ?? 'YOUR DATABASE'}
      tone="amber"
      right={data.name && `table ${data.name}`}
      icon={<DatabaseIcon size={tall ? 50 : 62} color={C.database} />}
    >
      <div
        style={{
          position: 'absolute',
          left: 12,
          top: p.top,
          width: W - 24,
          height: p.headH,
          background: '#1B2740',
          borderRadius: '14px 14px 0 0',
        }}
      />
      {data.columns.map((c, i) => (
        <div
          key={c}
          style={{
            position: 'absolute',
            left: p.x[i],
            top: p.top,
            height: p.headH,
            display: 'flex',
            alignItems: 'center',
            fontFamily: MONO,
            fontSize: Math.min(38, p.size * 0.8),
            fontWeight: 500,
            color: DIM,
          }}
        >
          {c}
        </div>
      ))}
      {on > 0 &&
        (() => {
          const r = rowRect(data, bar, W, H, tall);
          const f = bump(t, known, 0.55);
          return (
            <div
              style={{
                position: 'absolute',
                left: r.x,
                top: r.y,
                width: r.w,
                height: r.h,
                boxSizing: 'border-box',
                opacity: on * (bar < -0.5 ? 0 : 1),
                borderLeft: `12px solid ${green ? C.success : C.database}`,
                background: green ? `rgba(30,158,106,${0.3 + 0.2 * f})` : 'rgba(255,181,71,.24)',
              }}
            />
          );
        })()}
      {data.rows.map((row, i) => {
        const r = rowRect(data, i, W, H, tall);
        if (t < at[i]!) return null;
        const act = acts.list.find((a) => (a.act === 'add' || a.act === 'refuse') && a.at === at[i]);
        const refused = act?.act === 'refuse';
        const come = at[i]! < -100 ? 1 : easeOut(prog(t, at[i]!, 0.2));
        const fresh = at[i]! < -100 ? 0 : 1 - prog(t, at[i]! + 0.2, 0.5);
        const out = refused ? prog(t, at[i]! + 0.33, 0.12) : 0;
        const light = acts.list
          .filter((a) => a.act === 'light' && Number(a.row) === i + 1)
          .reduce((v, a) => Math.max(v, 0.55 * prog(t, a.at, 0.1) + 0.45 * bump(t, a.at, 0.5)), 0);
        const mine = i === target;
        const dim = target >= 0 && !mine && !act && light === 0 ? 0.42 : 1;
        const shiver = refused
          ? 9 * Math.sin((t - at[i]! - 0.33) * 60) * (t > at[i]! + 0.33 ? Math.exp(-9 * (t - at[i]! - 0.33)) : 0)
          : 0;
        const covered = data.hide === i + 1 && open < 1;
        return (
          <div
            key={i}
            style={{
              position: 'absolute',
              left: shiver,
              top: r.y + 26 * (1 - come),
              width: W,
              height: r.h,
              opacity: Math.min(dim, come),
              fontFamily: MONO,
              fontSize: p.size,
              fontWeight: mine || act ? 700 : 500,
            }}
          >
            {(fresh > 0 || light > 0 || out > 0) && (
              <div
                style={{
                  position: 'absolute',
                  left: r.x,
                  top: 0,
                  width: r.w,
                  height: r.h,
                  borderRadius: 10,
                  background:
                    out > 0
                      ? `rgba(217,67,78,${0.38 * out})`
                      : `rgba(63,208,224,${Math.max(0.3 * fresh, 0.34 * light)})`,
                  boxShadow: out > 0 ? `inset 0 0 0 4px rgba(255,107,115,${out})` : undefined,
                }}
              />
            )}
            <div
              style={{position: 'absolute', left: 12, top: r.h + 2, width: r.w, height: 2, background: C.monitorLine}}
            />
            {row.map((v, j) => {
              const c = cell(v);
              if (covered && open <= 0 && j > 0) return null;
              const gone = out > 0 && j === row.length - 1 ? 1 - out : 1;
              const f = c.pill && data.hide === i + 1 ? bump(t, known, 0.55) : 0;
              return (
                <div
                  key={j}
                  style={{
                    position: 'absolute',
                    left: p.x[j],
                    top: 0,
                    height: r.h,
                    display: 'flex',
                    alignItems: 'center',
                    opacity: gone,
                  }}
                >
                  <span
                    style={
                      c.pill
                        ? {
                            background: c.pill[0],
                            color: c.pill[1],
                            borderRadius: 14,
                            padding: '0 14px',
                            marginLeft: -12,
                            lineHeight: 1.3,
                            fontWeight: 700,
                            boxShadow: f > 0 ? `0 0 ${20 + 50 * f}px rgba(60,196,149,${0.3 + 0.6 * f})` : undefined,
                            transform:
                              data.hide === i + 1
                                ? `scale(${1 + 0.12 * (1 - backOut(prog(t, known, 0.25), 3))})`
                                : undefined,
                          }
                        : {}
                    }
                  >
                    {withGold(c.text)}
                  </span>
                </div>
              );
            })}
            {covered && (
              <div
                style={{
                  position: 'absolute',
                  left: p.x[1]! - 16,
                  top: 6,
                  width: W - 12 - (p.x[1]! - 16),
                  height: r.h - 12,
                  overflow: 'hidden',
                }}
              >
                <div
                  style={{
                    position: 'absolute',
                    left: 0,
                    top: 0,
                    width: '100%',
                    height: '100%',
                    borderRadius: 12,
                    background: 'repeating-linear-gradient(115deg, #35425E 0 22px, #2C3851 22px 44px)',
                    transform: `translateX(${open * 101}%)`,
                  }}
                />
              </div>
            )}
            {out > 0 && (
              <div
                style={{
                  position: 'absolute',
                  right: 26,
                  top: 0,
                  height: r.h,
                  display: 'flex',
                  alignItems: 'center',
                  opacity: out,
                }}
              >
                <span
                  style={{
                    background: C.danger,
                    color: C.paper,
                    borderRadius: 14,
                    padding: '2px 18px',
                    fontSize: Math.min(44, p.size),
                    fontWeight: 700,
                    transform: `rotate(-3deg) scale(${lerp(1.5, 1, easeOut(out))})`,
                  }}
                >
                  {String(act?.says ?? 'not run')}
                </span>
              </div>
            )}
          </div>
        );
      })}
      {data.note && (
        <div
          style={{
            position: 'absolute',
            left: 28,
            top: H - p.noteH + 6,
            height: p.noteH - 18,
            display: 'flex',
            alignItems: 'center',
            fontSize: Math.min(54, ((W - 56) * 1.75) / data.note.length),
            fontWeight: 800,
            color: '#FFC56B',
            opacity: prog(t, noteAt, 0.12),
            transform: `scale(${lerp(0.94, 1, backOut(prog(t, noteAt, 0.25)))})`,
            transformOrigin: '0 50%',
          }}
        >
          {withGold(data.note)}
        </div>
      )}
    </Page>
  );
};

export const table: ScreenDef<TableData> = marked({
  app: 'table',
  does: 'a table inside a database: found, uncovered, a row added or refused',
  fields: {
    'columns!': '2 to 4 short names',
    'rows!': 'up to 5 rows of texts; "[ok:shipped]" "[bad:refunded]" "[wait:packing]" stand on a pill',
    title: 'default YOUR DATABASE',
    name: "the table's name",
    hide: 'number of the row whose cells (all but the first) are covered until `known`',
    note: 'a large line under the rows ("2 refunds paid"), with `note`',
  },
  acts: {
    find: {
      does: 'the bar goes down and stops on a row',
      sound: 'scan_short@-20',
      args: {'row!': 'number of the row, from 1'},
      frames: 12,
    },
    known: {does: 'the covered cells are uncovered', sound: 'ui_slide@-24 + chime_ok@-20', args: {}, frames: 10},
    add: {
      does: 'a new row is written; without a number the last rows, in order',
      sound: 'pop@-20',
      args: {row: 'number of the row'},
      frames: 10,
    },
    refuse: {
      does: 'a new row comes and is refused in red',
      sound: 'pop@-20 + wrong_buzz@-22',
      args: {row: 'number of the row', says: 'the word on it, default "not run"'},
      frames: 16,
    },
    light: {does: 'a row lights up', sound: 'glint@-24', args: {'row!': 'number of the row'}},
    note: {does: 'the line under the rows comes', sound: 'pop@-20', args: {}},
  },
  check: (d) => {
    if (!Array.isArray(d.columns) || !Array.isArray(d.rows) || d.columns.length < 2 || d.columns.length > 4)
      return ['"columns" has 2 to 4 names and "rows" one text for each'];
    const out = d.rows.length > 5 ? [`${d.rows.length} rows; 5 at most can be read`] : [];
    d.rows.forEach(
      (r, i) =>
        r.length !== d.columns.length && out.push(`row ${i + 1} has ${r.length} texts for ${d.columns.length} columns`),
    );
    const {size} = plan(d, 960, 523, false);
    if (size < 32)
      out.push(
        `the table is too wide or too long: ${Math.round(size)} px letters, 32 at least; fewer or shorter texts`,
      );
    if (monoWidth(d.note ?? '', 30) > 900) out.push('"note" is too long');
    return out;
  },
  line: (d, acts) => {
    const a = acts.list.filter((x) => x.row !== undefined).pop();
    return a ? `row${a.row}` : d.hide ? `row${d.hide}` : 'rows';
  },
  parts: ({w, h, data}) => {
    const {W, H, k, tall} = pageOf(w, h);
    const rows = data.rows.map((_, i) => rowRect(data, i, W, H, tall));
    const p = plan(data, W, H, tall);
    const last = rows[rows.length - 1]!;
    return {
      ...Object.fromEntries(rows.map((r, i) => [`row${i + 1}`, onCanvas(r, k)])),
      rows: onCanvas({x: 12, y: p.top, w: W - 24, h: last.y + last.h - p.top}, k),
      title: onCanvas({x: 20, y: headTop(tall), w: W - 40, h: HEAD}, k),
      ...(data.note ? {note: onCanvas({x: 20, y: H - p.noteH, w: W - 40, h: p.noteH}, k)} : {}),
    };
  },
  draw,
});
