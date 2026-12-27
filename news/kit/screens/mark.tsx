/**
 * "our drawing": the small grey word on a screen whose words are ours. One optional field, `mark`, for phones, laptops and
 * terminals: a screen file wraps its definition in marked(...) and has it. Without the field nothing is another picture.
 */
import type {Extras} from '../core/schema';
import type {ScreenDef, ScreenProps} from '../core/types';
import {BOTH} from '../ui/fonts';

/** Where it stands on a canvas that is 1200 px wide (a phone: 590): its middle at height `y`; at the right edge, or in the middle. */
type Spot = {y: number; middle?: boolean};
type Where = (p: ScreenProps<any>, H: number, phone: boolean) => Spot | null;
const FIELD =
  'a small grey word at a quiet place, English or Telugu, 18 letters at most: "our drawing". For every screen whose words are ours and could be taken for real ones';
const DARK = new Set(['terminal', 'editor', 'table']);
const LETTERS = /^[\x20-\x7e’\u0c00-\u0c7f\u200c]+$/;
/** A phone: between the clock and the battery. A laptop: the lower right corner. */
const usual: Where = (_, H, phone) => (phone ? {y: 40, middle: true} : {y: H - 36});

export const markProblems = (v: unknown): string[] =>
  v === undefined || v === ''
    ? []
    : typeof v !== 'string' || !v.trim()
      ? ['"mark" is a short text: "our drawing"']
      : !LETTERS.test(v)
        ? [`"mark": "${v}" has a character that is neither plain Latin nor Telugu`]
        : Array.from(v).length > 18
          ? [`"mark" has ${Array.from(v).length} letters, 18 at most`]
          : [];

export function marked<D>(def: ScreenDef<D> & Extras<D>, where: Where = usual): ScreenDef<D> & Extras<D> {
  return {
    ...def,
    fields: {...def.fields, mark: FIELD},
    check: (d) => [...(def.check?.(d) ?? []), ...markProblems((d as {mark?: unknown}).mark)],
    draw: (p) => {
      const word = (p.data as {mark?: string}).mark;
      const {w, h, t, acts} = p;
      const phone = h > 1.2 * w;
      const k = w / (phone ? 590 : 1200);
      const at = word && !(acts.has('wake') && t < acts.at('wake')) ? where(p, h / k, phone) : null;
      if (!word || !at) return def.draw(p);
      const size = phone ? 32 : 38;
      const dark = DARK.has(def.app) || (p.data as {dark?: boolean}).dark === true;
      const telugu = /[\u0c00-\u0c7f]/.test(word);
      return (
        <div style={{position: 'relative', width: w, height: h, overflow: 'hidden'}}>
          {def.draw(p)}
          <div
            style={{
              position: 'absolute',
              left: 0,
              top: 0,
              width: w / k,
              transform: `scale(${k})`,
              transformOrigin: '0 0',
            }}
          >
            <div
              data-mark={word}
              style={{
                position: 'absolute',
                ...(at.middle ? {left: 0, right: 0, margin: '0 auto', width: 'fit-content'} : {right: 20}),
                top: at.y - size * 0.7,
                height: size * 1.4,
                lineHeight: `${size * (telugu ? 1.54 : 1.48)}px`,
                padding: `0 ${size * 0.45}px`,
                borderRadius: size * 0.7,
                background: dark ? 'rgba(20,28,44,.9)' : 'rgba(236,240,248,.92)',
                color: dark ? '#A3AFC8' : '#65728E',
                fontFamily: BOTH,
                fontSize: size,
                fontWeight: 600,
                letterSpacing: 0,
                whiteSpace: 'pre',
              }}
            >
              {word}
            </div>
          </div>
        </div>
      );
    },
  };
}
