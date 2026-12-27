/**
 * A server's terminal, 960 px wide. Logs print whole; only a line that begins with "$ " is typed. Lines are measured and
 * shrink rather than run off the glass. Colour inside a line: [key:orders-mcp] [dim:...] [ok:...] [bad:...] [word:...].
 */
import {letters, typed} from '../core/acts';
import {splitGold} from '../core/look';
import type {Acts, ScreenDef} from '../core/types';
import {MONO, SANS} from '../ui/fonts';
import {caretOn, prog, type Rect} from '../ui/time';
import {C} from '../ui/tokens';
import {marked} from './mark';

type Tone = 'text' | 'dim' | 'key' | 'ok' | 'bad' | 'gold' | 'word';
type Line = string | {text: string; size?: 'big' | 'wide' | 'small'; note?: string; under?: string};
export type TerminalData = {app: 'terminal'; tab?: string; lines: Line[]; bottom?: boolean};

const W = 960;
const TONES: Record<Tone, {color: string; weight?: number; background?: string}> = {
  text: {color: '#E6EEFB'},
  dim: {color: '#A3B0CB'},
  key: {color: '#63E0EE', weight: 700},
  ok: {color: '#4FD6A4', weight: 700},
  bad: {color: '#FF6B73', weight: 700},
  gold: {color: C.ink, weight: 700, background: C.gold},
  word: {color: '#B49CFF', weight: 700},
};
const SIZES = {big: 74, wide: 60, small: 46} as const;
const PAD = 26;
const obj = (l: Line) => (typeof l === 'string' ? {text: l} : l);
/** "[key:orders-mcp]  [dim:listening]" -> coloured pieces; the film's gold value colours itself. */
export const segments = (text: string): [string, Tone][] =>
  text
    .split(/(\[(?:text|dim|key|ok|bad|gold|word):[^\]]*\])/)
    .filter(Boolean)
    .flatMap((part): [string, Tone][] => {
      const m = part.match(/^\[(\w+):([^\]]*)\]$/);
      const [body, tone] = m ? [m[2]!, m[1] as Tone] : [part, 'text' as Tone];
      return splitGold(body)
        .map((p, i): [string, Tone] => [p, i % 2 ? 'gold' : tone])
        .filter(([p]) => p);
    });
const plain = (text: string) =>
  segments(text)
    .map(([p]) => p)
    .join('');
const command = (l: Line) => (obj(l).text.startsWith('$ ') ? obj(l).text.slice(2) : null);
const measure = (l: Line) => {
  const o = obj(l);
  const gold = segments(o.text).some(([, tone]) => tone === 'gold') ? 20 : 0;
  const note = o.note ? 24 + o.note.length * 0.6 * 38 : 0;
  return {
    size: Math.min(
      SIZES[o.size ?? 'small'],
      (W - 2 * PAD - note - gold) /
        (Math.max(command(l) !== null ? 16 : 1, plain(o.text).length + (command(l) !== null ? 1 : 0)) * 0.6),
    ),
    under: o.under ? Math.min(42, (W - 2 * PAD) / (o.under.length * 0.6)) : 0,
  };
};
/** Where every line lies; the page is laid out for all of them from the start, so nothing jumps when one prints. */
const layout = (d: TerminalData, H: number) => {
  const BAR = d.bottom ? 62 : 84;
  const all = d.lines.map((l) => {
    const m = measure(l);
    return {
      l: obj(l),
      cmd: command(l),
      m,
      h: m.size * 1.32 + (m.under ? m.under * 1.3 : 0) + ((obj(l).size ?? 'small') === 'small' ? 6 : 12),
    };
  });
  const total = all.reduce((s, r) => s + r.h, 0);
  const s = Math.min(1, (H - BAR - 16) / total);
  let y = d.bottom ? H - total * s - 14 : BAR + 12;
  return {BAR, s, rows: all.map((r) => ({...r, y: (y += r.h * s) - r.h * s}))};
};
/** When line n (from 1) is there: with its `print` or `type` action, else from the start. An action without `line` takes the next line in order. */
const times = (d: TerminalData, acts: Acts): number[] => {
  const come = acts.list.filter((a) => a.act === 'print' || a.act === 'type');
  const taken = new Map<number, number>();
  const free = come.filter((a) => a.line === undefined);
  for (const a of come) if (a.line !== undefined) taken.set(Number(a.line), a.at);
  // actions without a number bring the last lines, in order
  const open = d.lines
    .map((_, i) => i + 1)
    .filter((n) => !taken.has(n))
    .slice(-free.length || d.lines.length);
  free.forEach((a, k) => open[k] !== undefined && taken.set(open[k]!, a.at));
  return d.lines.map((_, i) => taken.get(i + 1) ?? -1000);
};

const draw: ScreenDef<TerminalData>['draw'] = ({t, w, h, data, acts}) => {
  const tab = data.tab ?? 'YOUR SERVER';
  const out = w / W;
  const H = h / out;
  const {BAR, s, rows: all} = layout(data, H);
  const at = times(data, acts);
  const rows = all.map((r, i) => ({
    ...r,
    at: at[i]!,
    typing: acts.list.find((a) => a.act === 'type' && Math.abs(a.at - at[i]!) < 1e-9),
  }));
  const shown = rows.filter((r) => t >= r.at - 1e-6);
  const last = shown[shown.length - 1];
  const next = last ? rows[rows.indexOf(last) + 1] : rows[0];
  const server = tab === tab.toUpperCase();
  const lights = acts.list.filter((a) => a.act === 'light');
  return (
    <div style={{position: 'relative', width: w, height: h, overflow: 'hidden', background: C.off}}>
      <div
        style={{
          position: 'absolute',
          left: 0,
          top: 0,
          width: W,
          height: H,
          transform: `scale(${out})`,
          transformOrigin: '0 0',
          background: 'radial-gradient(ellipse 90% 100% at 50% 30%, #131D31 0%, #0E1522 100%)',
          fontFamily: MONO,
          color: '#E6EEFB',
          opacity: prog(t, acts.when('wake') - 1 / 30, 0.17),
          whiteSpace: 'pre',
        }}
      >
        <div
          style={{
            position: 'absolute',
            left: 0,
            top: 0,
            width: W,
            height: BAR,
            background: '#0A101C',
            borderBottom: `2px solid ${C.monitorLine}`,
            boxSizing: 'border-box',
          }}
        >
          <div
            style={{
              position: 'absolute',
              left: 14,
              top: 8,
              height: BAR - 10,
              padding: '0 24px',
              display: 'flex',
              alignItems: 'center',
              gap: 16,
              borderRadius: '14px 14px 0 0',
              background: '#131D31',
              fontFamily: SANS,
              fontSize: data.bottom ? 38 : 54,
              fontWeight: 800,
              letterSpacing: server ? 1 : 0,
            }}
          >
            <span
              style={{
                width: 20,
                height: 20,
                borderRadius: 10,
                background: server ? C.server : '#8391AE',
                boxShadow: server ? `0 0 14px ${C.server}` : undefined,
              }}
            />
            <span style={{color: server ? '#7FE6F2' : '#C3CEE2'}}>{tab}</span>
          </div>
        </div>
        {shown.map(({l, cmd, m, h: rowH, y, at: when, typing}, i) => {
          const fresh = when > -100 && !typing ? 1 - prog(t, when + 0.1, 0.35) : 0;
          const light = lights.reduce(
            (v, a) => (Number(a.line) === rows.indexOf(shown[i]!) + 1 ? Math.max(v, prog(t, a.at, 0.1)) : v),
            0,
          );
          const segs = segments(l.text);
          const bad = segs.some(([, tone]) => tone === 'bad');
          const x = light > 0 || bad ? PAD - 10 : PAD;
          const text = cmd === null ? null : typing ? typed(t, cmd, 'key', typing) : cmd;
          return (
            <div key={i} style={{position: 'absolute', left: 0, top: y, width: W, height: rowH * s}}>
              <div
                style={{
                  position: 'absolute',
                  left: 0,
                  top: 0,
                  width: W,
                  height: rowH,
                  transform: `scale(${s})`,
                  transformOrigin: '0 0',
                  background: bad
                    ? `rgba(217,67,78,${0.2 + 0.25 * fresh})`
                    : fresh > 0 || light > 0
                      ? `rgba(63,208,224,${Math.max(0.26 * fresh, 0.24 * light)})`
                      : undefined,
                  borderLeft: light > 0 || bad ? `10px solid ${bad ? C.danger : C.server}` : undefined,
                  boxSizing: 'border-box',
                }}
              >
                <div
                  style={{
                    position: 'absolute',
                    left: x,
                    top: 4,
                    height: m.size * 1.32,
                    display: 'flex',
                    alignItems: 'center',
                    fontSize: m.size,
                    fontWeight: (l.size ?? 'small') === 'small' ? 500 : 700,
                  }}
                >
                  {text !== null ? (
                    <>
                      <span style={{color: '#A3B0CB'}}>$ </span>
                      <span>{text}</span>
                      {i === shown.length - 1 && (
                        <span
                          style={{
                            width: m.size * 0.5,
                            height: m.size * 0.95,
                            marginLeft: 4,
                            background: C.server,
                            opacity:
                              (typing && t < (letters(cmd!, 'key', typing).pop() ?? 0) + 0.3) || caretOn(t) ? 0.9 : 0,
                          }}
                        />
                      )}
                    </>
                  ) : (
                    segs.map(([part, tone], j) => {
                      const c = TONES[tone];
                      return (
                        <span
                          key={j}
                          style={{
                            color: c.color,
                            fontWeight: c.weight,
                            background: c.background,
                            borderRadius: c.background ? 10 : 0,
                            padding: c.background ? '0 10px' : 0,
                            lineHeight: 1.1,
                          }}
                        >
                          {part}
                        </span>
                      );
                    })
                  )}
                  {l.note && (
                    <span style={{marginLeft: 24, fontSize: 38, fontWeight: 500, color: '#A3B0CB'}}>{l.note}</span>
                  )}
                </div>
                {l.under && (
                  <div
                    style={{
                      position: 'absolute',
                      left: x + 2,
                      top: m.size * 1.32,
                      height: m.under * 1.3,
                      display: 'flex',
                      alignItems: 'center',
                      fontSize: m.under,
                      fontWeight: 500,
                      color: bad ? '#FFC2C5' : '#A3B0CB',
                    }}
                  >
                    {l.under}
                  </div>
                )}
              </div>
            </div>
          );
        })}
        {last?.cmd == null &&
          (next || rows.length === shown.length) &&
          (() => {
            const cy = last ? last.y + last.h * s : BAR + 12;
            return cy + 44 < H ? (
              <div
                style={{
                  position: 'absolute',
                  left: PAD + 2,
                  top: cy + 6,
                  width: 24,
                  height: Math.min(42, H - cy - 10),
                  background: C.server,
                  opacity: caretOn(t) ? 0.9 : 0,
                }}
              />
            ) : null;
          })()}
      </div>
    </div>
  );
};

const lineArg = {line: 'number of the line, from 1; without it the last lines come, in order'};
export const terminal: ScreenDef<TerminalData> = marked(
  {
    app: 'terminal',
    does: "a server's terminal or anybody's command line",
    fields: {
      'lines!':
        '1 to 7 lines: text, or {text, size: big|wide|small, note, under}. "$ ..." is a command. [key:..] [dim:..] [ok:..] [bad:..] [word:..] colour a part',
      tab: 'name on the tab: CAPITALS for a server (default YOUR SERVER), small for a plain "terminal"',
      bottom: 'true: the lines sit at the bottom, above typing hands',
    },
    acts: {
      type: {
        does: 'a "$ " line is typed',
        args: lineArg,
        types: (d, a, all) => {
          const at = times(d, all);
          const i = a.line !== undefined ? Number(a.line) - 1 : at.findIndex((x) => Math.abs(x - a.at) < 1e-9);
          const text = d.lines[i] === undefined ? null : command(d.lines[i]!);
          return text === null ? null : {text, kind: 'key'};
        },
      },
      print: {does: 'a line prints', sound: 'term_tick@-21', args: lineArg},
      light: {does: 'a line lights up', sound: 'glint@-24', args: {'line!': 'number of the line, from 1'}},
      wake: {does: 'the screen comes on', sound: 'relay_tick@-20', args: {}},
    },
    check: (d) => {
      if (!Array.isArray(d.lines) || !d.lines.length) return ['"lines" is a list of at least one line'];
      const out = d.lines.length > 7 ? [`${d.lines.length} lines; 7 at most can be read`] : [];
      for (const l of d.lines) {
        const m = measure(l);
        if (m.size < 34)
          out.push(
            `the line "${plain(obj(l).text)}"${obj(l).note ? ' with its note' : ''} is too long: ${Math.round(m.size)} px letters, 34 at least (about 44 letters)`,
          );
        if (obj(l).under && m.under < 28) out.push(`"${obj(l).under}" under a line is too long (about 54 letters)`);
      }
      return out;
    },
    line: (d, acts) => {
      const a = acts.list.filter((x) => x.line !== undefined).pop();
      return `line${a ? a.line : d.lines.length}`;
    },
    parts: ({w, h, data}) => {
      const k = w / W;
      const {s, rows} = layout(data, h / k);
      return Object.fromEntries(
        rows.map((r, i): [string, Rect] => [`line${i + 1}`, {x: 0, y: r.y * k, w, h: r.h * s * k}]),
      );
    },
    draw,
  },
  (_, H, phone) => (phone ? {y: H - 40, middle: true} : {y: 46}),
);
