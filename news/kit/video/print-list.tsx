/** Lines of print laid out on a paper's canvas (px): sizes from the words, never wider than the paper, the whole never taller. */
import {splitGold} from '../core/look';
import {monoWidth, anekWidth} from '../ui/text';
import {easeOut, type Rect} from '../ui/time';
import {INK, Line} from './Paper';
import {MONO, SANS} from '../ui/fonts';

export type PrintLine =
  | string
  | {
      text: string;
      size?: 'huge' | 'big' | 'mid' | 'small';
      code?: boolean;
      /** Its right end: a price, a time. */ right?: string;
    }
  | {boxes: [number, number]};
/** "---" is a rule. {"boxes": [1, 10]}: ten boxes, the first one black. */
export type Laid = {
  i: number;
  kind: 'rule' | 'boxes' | 'text';
  r: Rect;
  size: number;
  text?: string;
  right?: string;
  code?: boolean;
  bold?: boolean;
  boxes?: [number, number];
};
const SIZE = {huge: 330, big: 132, mid: 84, small: 62} as const;

export function layPrint(
  lines: PrintLine[],
  w: number,
  h: number,
  {x = 56, y = 30, bottom = 30}: {x?: number; y?: number; bottom?: number} = {},
): Laid[] {
  const room = w - 2 * x;
  const raw = lines.map((l, i): Laid => {
    if (l === '---') return {i, kind: 'rule', r: {x, y: 0, w: room, h: 30}, size: 5};
    const o = typeof l === 'string' ? {text: l} : l;
    if ('boxes' in o) return {i, kind: 'boxes', r: {x, y: 0, w: room, h: 62}, size: 42, boxes: o.boxes};
    const t = o as {text: string; size?: keyof typeof SIZE; code?: boolean; right?: string};
    const code = t.code ?? /^[a-z]+[_.\/][\w.\/]*$/.test(t.text);
    const max = SIZE[t.size ?? (i === 0 ? 'big' : 'mid')];
    const gold = splitGold(t.text).length > 1 ? 0.3 : 0;
    const wide = (s: string) => (code ? monoWidth(s, 1) : anekWidth(s, 1, 800));
    const need = wide(t.text) + gold + (t.right ? wide(t.right) + 0.6 : 0);
    const size = Math.min(max, room / Math.max(0.1, need));
    return {
      i,
      kind: 'text',
      r: {x, y: 0, w: room, h: size * 1.14},
      size,
      text: t.text,
      right: t.right,
      code,
      bold: true,
    };
  });
  const total = raw.reduce((s, l) => s + l.r.h, 0);
  const free = h - y - bottom;
  const s = Math.min(1, free / total);
  let at = y + Math.max(0, (free - total * s) / 2);
  return raw.map((l) => {
    const r = {...l.r, y: at, h: l.r.h * s};
    at += r.h;
    return {...l, r, size: l.size * s};
  });
}
export const PrintList = ({
  laid,
  align = 'left',
  marks = {},
}: {
  laid: Laid[];
  align?: 'left' | 'center';
  /** Line number (from 1) -> 0..1: a stroke of highlighter over it, or over its right end. */ marks?: Record<
    number,
    number
  >;
}) => (
  <>
    {laid.map((l) => {
      const mid = l.r.y + l.r.h / 2;
      if (l.kind === 'rule')
        return (
          <div
            key={l.i}
            style={{position: 'absolute', left: l.r.x, top: mid - 2.5, width: l.r.w, height: 5, background: INK}}
          />
        );
      if (l.kind === 'boxes') {
        const [on, n] = l.boxes!;
        const step = Math.min(l.r.w / n, l.size * 1.4);
        return Array.from({length: n}, (_, k) => (
          <div
            key={`${l.i}-${k}`}
            style={{
              position: 'absolute',
              left: l.r.x + (l.r.w - step * n) / 2 + k * step + step * 0.14,
              top: mid - step * 0.36,
              width: step * 0.72,
              height: step * 0.72,
              boxSizing: 'border-box',
              border: `5px solid ${INK}`,
              background: k < on ? INK : 'none',
            }}
          />
        ));
      }
      const width =
        (l.code ? monoWidth(l.text!, l.size) : anekWidth(l.text!, l.size, 800)) +
        (splitGold(l.text!).length > 1 ? 0.24 * l.size : 0);
      const rw = l.right ? (l.code ? monoWidth(l.right, l.size) : anekWidth(l.right, l.size, 800)) : 0;
      const m = easeOut(marks[l.i + 1] ?? 0);
      const box = l.right
        ? {left: l.r.x + l.r.w - rw - l.size * 0.14, width: (rw + l.size * 0.28) * m}
        : {
            left: (align === 'center' ? l.r.x + (l.r.w - width) / 2 : l.r.x) - l.size * 0.12,
            width: (width + l.size * 0.24) * m,
          };
      const base = {
        position: 'absolute',
        top: l.r.y,
        height: l.r.h,
        display: 'flex',
        alignItems: 'center',
        fontFamily: l.code ? MONO : SANS,
        fontSize: l.size,
        fontWeight: l.code ? 700 : 800,
        lineHeight: 1,
        whiteSpace: 'pre',
      } as const;
      return (
        <div key={l.i}>
          {m > 0 && (
            <div
              style={{
                position: 'absolute',
                top: mid - l.size * 0.52,
                height: l.size * 1.04,
                ...box,
                background: 'rgba(255,212,8,.94)',
                clipPath: 'polygon(3% 5%, 97% 0, 100% 45%, 98% 97%, 2% 100%, 0 52%)',
              }}
            />
          )}
          {align === 'center' && !l.right ? (
            <Line x={l.r.x + l.r.w / 2} y={mid} size={l.size} text={l.text!} mono={l.code} mark={m === 0} />
          ) : (
            <Line x={l.r.x + width / 2} y={mid} size={l.size} text={l.text!} mono={l.code} mark={m === 0} />
          )}
          {l.right && <div style={{...base, right: undefined, left: l.r.x + l.r.w - rw}}>{l.right}</div>}
        </div>
      );
    })}
  </>
);
export const badPrint = (lines: unknown, most: number): string[] => {
  if (!Array.isArray(lines) || !lines.length) return ['"lines" is a list of at least one line'];
  const out =
    lines.filter((l) => l !== '---').length > most ? [`${lines.length} lines; ${most} at most can be read`] : [];
  for (const l of layPrint(lines as PrintLine[], 800, 480))
    if (l.kind === 'text' && l.size < 40)
      out.push(`the line "${l.text}" would be only ${Math.round(l.size)} px high; shorten it or take out another line`);
  return out;
};
