/**
 * A code editor of our own, dark: one file, two files one above the other, or the tree of a project. The lines in the
 * film's data are the code as it ends up; what an action types is missing until then. The code should be real.
 */
import type {ReactNode} from 'react';
import {typed, typedEnd} from '../core/acts';
import type {Acts, PlannedAct, ScreenDef} from '../core/types';
import {MONO, SANS} from '../ui/fonts';
import {CheckIcon, FileIcon} from '../ui/icons';
import {mix} from '../ui/look';
import {Caret, withGold} from '../ui/parts';
import {backOut, bump, clamp, easeOut, prog, type Rect} from '../ui/time';
import {C} from '../ui/tokens';
import {comesAt, pageOf, scaledAll, since, type Page} from './desk-window';
import {marked} from './mark';

type File = {name: string; lines: string[]; from?: number};
type Tone = 'ok' | 'bad' | 'dim';
export type EditorData = {
  app: 'editor';
  files?: File[];
  tree?: {folder?: string; files: string[]}[];
  numbers?: boolean;
  status?: string;
  tone?: Tone;
  bottom?: boolean;
};
const E = {
  ground: '#151A24',
  bar: '#0E121A',
  raise: '#1F2633',
  line: '#2C3546',
  text: '#DDE5F2',
  dim: '#7C889E',
  comment: '#86A08C',
  string: '#E3AC8B',
  key: '#A99BF2',
  call: '#7FC4E8',
  num: '#D9C27A',
  folder: '#8FA9E8',
};
const TONE: Record<Tone, string> = {ok: '#4FD6A4', bad: '#FF7A81', dim: E.dim};

/** Letters from outside, coloured as code. */
const paint = (line: string): ReactNode => {
  if (/^\s*(\/\/|#)/.test(line)) return <span style={{color: E.comment}}>{withGold(line)}</span>;
  return line
    .split(
      /("[^"]*"?|\b(?:const|let|def|class|return|for|if|else|while|import|from|async|await|function|new|true|false|null|None|True|False)\b|\b[a-zA-Z_.]+(?=\()|\b\d+(?:\.\d+)?\b)/,
    )
    .map((s, i) => {
      if (!(i % 2)) return <span key={i}>{withGold(s)}</span>;
      const color = s.startsWith('"')
        ? /^\s*:/.test(line.slice(line.indexOf(s) + s.length))
          ? E.call
          : E.string
        : /^\d/.test(s)
          ? E.num
          : /^(const|let|def|class|return|for|if|else|while|import|from|async|await|function|new|true|false|null|None|True|False)$/.test(
                s,
              )
            ? E.key
            : E.call;
      return (
        <span key={i} style={{color}}>
          {withGold(s)}
        </span>
      );
    });
};

// ---------------------------------------------------------------- the layout

type Row = {file: number; n: number; r: Rect};
const layout = (d: EditorData, P: Page, bottomed: boolean) => {
  const STATUS = d.status === undefined ? 0 : P.big ? 58 : 72;
  const TAB = P.big ? 58 : 74;
  // an editor has no app header; where the photograph shows little above the hands, its lines begin a little lower
  const top = bottomed ? 2.5 * (P.top - P.head) : 0;
  const area = P.H - top - STATUS;
  const rows: Row[] = [];
  const tabs: Rect[] = [];
  let size = 0;
  if (d.tree) {
    const all = d.tree.flatMap((f, k) => [
      ...(f.folder ? [{file: k, n: 0}] : []),
      ...f.files.map((_, i) => ({file: k, n: i + 1})),
    ]);
    const h = Math.min(150, (area - 24) / all.length);
    const y0 = top + (area - h * all.length) / 2;
    all.forEach((x, i) => rows.push({...x, r: {x: 0, y: y0 + i * h, w: P.W, h}}));
    const long = Math.max(...d.tree.flatMap((f) => f.files.map((n) => n.length)), 8);
    size = Math.min(P.big ? 66 : 84, h * 0.6, (P.W - 300) / (0.6 * long));
  } else {
    const files = d.files ?? [];
    const each = area / Math.max(1, files.length);
    const most = Math.max(...files.map((f) => f.lines.length), 1);
    const widest = Math.max(...files.flatMap((f) => f.lines.map((l) => l.length)), 6);
    const gutter = P.big ? 70 : 92;
    size = Math.min(P.big ? 68 : 80, (P.W - gutter - 40) / (0.6 * widest), (each - TAB - 14) / most / 1.18);
    const h = Math.min(size * (most > 7 ? 1.3 : 1.7), (each - TAB - 14) / most);
    files.forEach((f, k) => {
      const y = top + k * each;
      tabs.push({
        x: P.big ? 14 : 24,
        y: y + 8,
        w: Math.min(P.W - 60, 60 + (f.name.length * 0.6 + 1.2) * (TAB - 8) * 0.6),
        h: TAB - 8,
      });
      const free = each - TAB - 14 - h * f.lines.length;
      const y0 = y + TAB + 6 + (bottomed ? free * 0.8 : Math.min(free / 2, 40));
      f.lines.forEach((_, i) => rows.push({file: k, n: i + 1, r: {x: 0, y: y0 + i * h, w: P.W, h}}));
    });
  }
  return {STATUS, TAB, top, area, rows, tabs, size, gutter: P.big ? 70 : 92};
};
const parts: NonNullable<ScreenDef<EditorData>['parts']> = ({w, h, data, big, cut}) => {
  const P = pageOf(w, h, big, cut);
  const L = layout(data, P, data.bottom ?? cut > 0);
  const out: Record<string, Rect> = {all: {x: 0, y: L.top, w: P.W, h: P.H - L.top}};
  if (data.status !== undefined) out.status = {x: 0, y: P.H - L.STATUS, w: P.W * 0.7, h: L.STATUS};
  let item = 0;
  for (const {file, n, r} of L.rows) {
    if (data.tree) {
      if (n > 0) out[`item${(item += 1)}`] = {...r, w: P.W * 0.8};
    } else out[`${file ? 'b' : ''}line${n}`] = r;
  }
  L.tabs.forEach((r, i) => (out[i ? 'btab' : 'tab'] = r));
  if (data.tree?.some((f) => f.folder))
    out.folders = {x: 0, y: L.rows[0]!.r.y, w: P.W * 0.8, h: L.rows.reduce((s, x) => s + x.r.h, 0)};
  return scaledAll(out, P.k);
};

// ---------------------------------------------------------------- what is where at time t

const isFile = (a: PlannedAct, k: number) => Number(a.file ?? 1) === k + 1;
const lineText = (d: EditorData, a: PlannedAct): string | undefined =>
  d.files?.[Number(a.file ?? 1) - 1]?.lines[Number(a.line ?? 1) - 1];
/** When line n of file k is there: poured in after others, else from the start. */
const pouredAt = (d: EditorData, acts: Acts, k: number, n: number): number => {
  const a = acts.list.find((x) => x.act === 'pour' && isFile(x, k));
  if (!a || n < Number(a.line ?? 1)) return -1000;
  const first = Number(a.line ?? 1);
  const count = d.files![k]!.lines.length - first + 1;
  const step = a.until !== undefined ? (a.until - a.at) / Math.max(1, count) : 0.08;
  return a.at + (n - first) * step;
};

const draw: ScreenDef<EditorData>['draw'] = ({t, w, h, data: d, acts, big, cut}) => {
  const P = pageOf(w, h, big, cut);
  const L = layout(d, P, d.bottom ?? cut > 0);
  const said = acts.list.filter((a) => a.act === 'status' && t >= a.at).pop();
  const [status, tone] = said ? [String(said.text), (said.tone as Tone) ?? 'dim'] : [d.status, d.tone ?? 'dim'];
  const [ty, sz] = [L.size, L.size * 0.7];
  const total = (d.tree ?? []).reduce((s, f) => s + f.files.length, 0);
  const strike = acts.at('strike');
  let item = 0;
  const badFile = (k: number) =>
    acts.list.some(
      (a) =>
        a.act === 'break' &&
        isFile(a, k) &&
        t >= a.at &&
        !acts.list.some(
          (b) =>
            b.act === 'type' &&
            isFile(b, k) &&
            b.line === a.line &&
            b.at >= a.at &&
            t >= typedEnd(typedText(d, b), 'key', b),
        ),
    );
  return (
    <div style={{position: 'relative', width: w, height: h, overflow: 'hidden', background: C.off}}>
      <div
        style={{
          position: 'absolute',
          left: 0,
          top: 0,
          width: P.W,
          height: P.H,
          transform: `scale(${P.k})`,
          transformOrigin: '0 0',
          background: E.ground,
          color: E.text,
          fontFamily: MONO,
          whiteSpace: 'pre',
          opacity: prog(t, acts.when('wake') - 1 / 30, 5 / 30),
        }}
      >
        {L.tabs.map((r, k) => {
          const bad = badFile(k);
          return (
            <div key={k}>
              <div
                style={{
                  position: 'absolute',
                  left: 0,
                  top: r.y - 8,
                  width: P.W,
                  height: L.TAB,
                  background: E.bar,
                  borderTop: k ? `5px solid ${E.bar}` : undefined,
                }}
              />
              <div
                style={{
                  position: 'absolute',
                  left: r.x,
                  top: r.y,
                  height: r.h,
                  padding: `0 ${r.h * 0.4}px`,
                  display: 'flex',
                  alignItems: 'center',
                  gap: r.h * 0.22,
                  borderRadius: '16px 16px 0 0',
                  background: '#33405A',
                  color: E.text,
                  fontSize: r.h * 0.6,
                  fontWeight: 700,
                  borderTop: `4px solid ${bad ? C.danger : '#8FA9E8'}`,
                  boxSizing: 'border-box',
                }}
              >
                <FileIcon size={r.h * 0.6} color="#8FA9E8" />
                {d.files![k]!.name}
              </div>
            </div>
          );
        })}
        {L.rows.map(({file, n, r}) => {
          const key = `${file}-${n}`;
          if (d.tree) {
            const folder = d.tree[file]!;
            if (n === 0)
              return (
                <div
                  key={key}
                  style={{
                    position: 'absolute',
                    left: 46,
                    top: r.y,
                    height: r.h,
                    display: 'flex',
                    alignItems: 'center',
                    fontSize: ty * 0.86,
                    fontWeight: 700,
                    color: E.folder,
                  }}
                >
                  {folder.folder}
                </div>
              );
            const i = (item += 1);
            const come = prog(t, comesAt(acts, 'item', 'item', i, total), 0.16);
            const [bad, lit, tick] = [
              since(t, acts, 'break', 'item', i),
              since(t, acts, 'light', 'item', i),
              prog(t, acts.has('tick') ? comesAt(acts, 'tick', 'item', i, total) : Infinity, 0.16),
            ];
            const gone = prog(t, strike + (i - 1) * 0.05, 0.12);
            const box = Math.min(r.h * 0.76, 92);
            const x = folder.folder || d.numbers ? 46 : 40;
            return (
              <div
                key={key}
                style={{
                  position: 'absolute',
                  left: 0,
                  top: r.y,
                  width: P.W,
                  height: r.h,
                  display: 'flex',
                  alignItems: 'center',
                  opacity: come,
                  transform: `translateX(${(1 - easeOut(come)) * 60}px)`,
                  background:
                    bad >= 0
                      ? `rgba(217,67,78,${0.36 + 0.3 * bump(bad, 0, 0.4)})`
                      : tick > 0
                        ? 'rgba(79,214,164,.13)'
                        : lit >= 0
                          ? `rgba(169,155,242,${0.26 + 0.25 * bump(lit, 0, 0.4)})`
                          : undefined,
                }}
              >
                <span
                  style={{
                    marginLeft: x,
                    width: box,
                    height: box,
                    borderRadius: box * 0.26,
                    flex: 'none',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    background: bad >= 0 ? C.danger : d.numbers ? '#E6ECF8' : 'transparent',
                    color: bad >= 0 ? '#FFFFFF' : '#151A24',
                    fontSize: box * 0.72,
                    fontWeight: 700,
                  }}
                >
                  {d.numbers ? i : <FileIcon size={box * 0.8} color={bad >= 0 ? '#FFFFFF' : E.folder} />}
                </span>
                <span
                  style={{position: 'relative', marginLeft: 28, fontSize: ty, fontWeight: 700, opacity: 1 - 0.5 * gone}}
                >
                  {folder.files[n - 1]}
                  {gone > 0 && (
                    <span
                      style={{
                        position: 'absolute',
                        left: -8,
                        top: '52%',
                        height: 7,
                        width: `calc(${gone * 100}% + 16px)`,
                        borderRadius: 4,
                        background: C.danger,
                      }}
                    />
                  )}
                </span>
                {tick > 0 && (
                  <span
                    style={{
                      position: 'absolute',
                      right: P.big ? 36 : 80,
                      width: box,
                      height: box,
                      borderRadius: box,
                      background: C.success,
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      opacity: clamp(tick * 2),
                      transform: `scale(${backOut(tick, 2.4)})`,
                    }}
                  >
                    <CheckIcon size={box * 0.74} color="#F4FBF8" />
                  </span>
                )}
              </div>
            );
          }
          const f = d.files![file]!;
          const full = f.lines[n - 1]!;
          const from = pouredAt(d, acts, file, n);
          if (t < from) return null;
          const fresh = from > -900 ? 1 - prog(t, from, 0.25) : 0;
          const mine = acts.list.filter((a) => a.act === 'type' && isFile(a, file) && Number(a.line) === n);
          const act = mine[mine.length - 1];
          const lit = acts.list
            .filter((a) => a.act === 'light' && isFile(a, file) && Number(a.line) === n && t >= a.at)
            .pop();
          const broke = acts.list.find(
            (a) => a.act === 'break' && isFile(a, file) && Number(a.line) === n && t >= a.at,
          );
          let body: ReactNode = <span>{paint(full)}</span>;
          let done = false;
          let writing = false;
          if (act) {
            const text = typedText(d, act);
            const insert = act.insert !== undefined;
            const now = typed(t, text, 'key', act);
            done = t >= typedEnd(text, 'key', act);
            writing = t >= act.at - 0.3 && t < typedEnd(text, 'key', act) + 0.5;
            const i = insert ? full.indexOf(text) : 0;
            const caret = <Caret t={t} height={ty * 1.1} width={5} color="#FFFFFF" blink={!now || done} />;
            const [head, tail] = insert ? [full.slice(0, i), full.slice(i + text.length)] : ['', ''];
            body =
              insert && !done ? (
                <span>
                  {head}
                  <span style={{color: '#FFFFFF', background: now ? 'rgba(79,214,164,.28)' : undefined}}>{now}</span>
                  {caret}
                  {tail}
                </span>
              ) : (
                <span>
                  {done ? paint(full) : paint(now)}
                  {!insert || writing ? caret : null}
                </span>
              );
          }
          const bad = broke && !done;
          const flash = broke ? bump(t, broke.at, 0.5) : 0;
          const bg = bad
            ? `rgba(217,67,78,${0.36 + 0.3 * flash})`
            : broke && done
              ? 'rgba(79,214,164,.16)'
              : lit
                ? `rgba(169,155,242,${0.3 + 0.28 * bump(t, lit.at, 0.4)})`
                : fresh > 0
                  ? `rgba(143,169,232,${0.28 * fresh})`
                  : writing
                    ? 'rgba(143,169,232,.09)'
                    : undefined;
          return (
            <div
              key={key}
              style={{
                position: 'absolute',
                left: 0,
                top: r.y,
                width: P.W,
                height: r.h,
                background: bg,
                display: 'flex',
                alignItems: 'center',
                fontSize: ty,
                fontWeight: lit || bad ? 700 : 500,
                color: bad ? '#FF9CA1' : E.text,
              }}
            >
              <span
                style={{
                  width: L.gutter,
                  textAlign: 'right',
                  color: E.dim,
                  fontSize: sz,
                  fontWeight: 500,
                  paddingRight: 22,
                  boxSizing: 'border-box',
                  flex: 'none',
                }}
              >
                {(f.from ?? 1) + n - 1}
              </span>
              {body}
            </div>
          );
        })}
        {d.status !== undefined && (
          <div
            style={{
              position: 'absolute',
              left: 0,
              top: P.H - L.STATUS,
              width: P.W,
              height: L.STATUS,
              background: E.bar,
              borderTop: `2px solid ${E.line}`,
              boxSizing: 'border-box',
              display: 'flex',
              alignItems: 'center',
              gap: 18,
              padding: '0 40px',
              fontFamily: SANS,
              fontSize: L.STATUS * 0.64,
              fontWeight: 700,
              color: TONE[tone],
            }}
          >
            <span
              style={{
                width: 24,
                height: 24,
                borderRadius: 12,
                background: mix(
                  TONE[tone].startsWith('#') ? TONE[tone] : '#FFFFFF',
                  '#FFFFFF',
                  said ? 0.8 * bump(t, said.at, 0.3) : 0,
                ),
              }}
            />
            <span>{status}</span>
          </div>
        )}
      </div>
    </div>
  );
};
function typedText(d: EditorData, a: PlannedAct): string {
  return a.insert !== undefined ? String(a.insert) : (lineText(d, a) ?? '');
}
const file = {file: '2: the second file'};
export const editor: ScreenDef<EditorData> = marked({
  app: 'editor',
  does: "a dark code editor: one file, two one above the other, or a project's tree of files",
  fields: {
    files: '1 or 2 of {"name": "orders-db.js", "lines": [the code as it ends up], "from": number of the first line}',
    tree: 'instead: [{"folder": "servers/", "files": ["orders-mcp.js", ...]}]',
    numbers: 'true: the files of the tree are numbered',
    status: 'words at the bottom: "saved"',
    tone: 'their colour: ok, bad, dim',
    bottom: 'true: the lines sit low, above typing hands (they do by themselves on type_a)',
  },
  acts: {
    type: {
      does: 'a line is typed, or only a part of it',
      args: {'line!': 'number in the list, from 1', insert: 'the part that is typed into the line: "new-"', ...file},
      types: (d, a) => {
        const text = typedText(d, a);
        return text ? {text, kind: 'key'} : null;
      },
    },
    pour: {
      does: 'lines come one after another (with "until": just in time)',
      sound: 'data_whirr@-24',
      args: {line: 'the first that is not there yet, usual 1', ...file},
      frames: 20,
    },
    light: {
      does: 'a line or a file of the tree is marked and stays marked',
      sound: 'glint@-24',
      args: {line: 'number, from 1', item: 'of the tree', ...file},
      frames: 10,
    },
    break: {
      does: 'it turns red, until the line is typed anew',
      sound: 'wrong_buzz@-19',
      args: {line: 'number, from 1', item: 'of the tree', ...file},
      frames: 12,
    },
    item: {
      does: 'a file of the tree comes in',
      sound: 'pop@-22',
      args: {item: 'its number; else the last ones, in order'},
    },
    tick: {
      does: 'a file of the tree gets its green tick',
      sound: 'pop@-19',
      args: {item: 'its number; else in order'},
      frames: 8,
    },
    strike: {
      does: 'every file of the tree is struck out, one after another',
      sound: 'paper_tap@-18',
      args: {},
      frames: 16,
    },
    status: {does: 'the words at the bottom change', args: {'text!': 'words', tone: 'ok, bad, dim'}},
    wake: {does: 'the screen comes on', sound: 'pop@-22', args: {}},
  },
  check: (d) => {
    const out: string[] = [];
    if (!d.files?.length && !d.tree?.length) return ['an editor needs "files" or a "tree"'];
    if ((d.files?.length ?? 0) > 2) out.push('2 files at most');
    for (const f of d.files ?? []) {
      if (f.lines.length > (d.files!.length > 1 ? 4 : 10))
        out.push(`${f.name}: ${f.lines.length} lines; ${d.files!.length > 1 ? '4 a file with two files' : 10} at most`);
      for (const l of f.lines)
        if (l.length > 34) out.push(`${f.name}: the line "${l}" is ${l.length} letters; 34 at most can be read`);
    }
    if ((d.tree ?? []).reduce((s, f) => s + f.files.length + 1, 0) > 9)
      out.push('the tree is too long: 9 rows at most');
    return out;
  },
  parts,
  line: (d, acts) => {
    const a =
      acts.list.filter((x) => ['type', 'light', 'break'].includes(x.act) && x.at > -900).pop() ??
      acts.list.filter((x) => ['type', 'light', 'break'].includes(x.act)).pop();
    if (!a) return 'all';
    return a.item !== undefined
      ? `item${a.item}`
      : a.line !== undefined
        ? `${Number(a.file ?? 1) === 2 ? 'b' : ''}line${a.line}`
        : 'all';
  },
  draw,
});
