/**
 * The field "word" of our own photo-like pictures (world, photo, laptop, phone ...): one small quiet word on them,
 * "Illustration", as the shot type `art` always has it. It is laid over the finished picture, so no shot type knows of it,
 * and only a film that uses it is drawn with this file (shots/index.ts, "// +small"; render/lib.mjs, codeOf).
 */
import type {PlannedShot, ShotDef, ShotProps} from '../core/types';
import {ABOVE_SEAM, FORM, H, SUBJECT, W, WIDE, type Zone} from '../core/zones';
import {BOTH} from '../ui/fonts';
import {exactText} from '../ui/text';
import {widthOf} from './real';

type Corner = 'left' | 'right' | 'low';
type Word = true | string | {text?: string; at?: Corner};
const HIGH = 44;
/** What stands there and where; null: nothing. */
export const smallOf = (shot: PlannedShot): {text: string; at: Corner} | null => {
  const v = shot.extra.word as Word | undefined;
  if (!v) return null;
  return typeof v === 'object'
    ? {text: v.text ?? 'Illustration', at: v.at ?? 'left'}
    : {text: v === true ? 'Illustration' : v, at: 'left'};
};
/** Its box: under the phone's own rows at the top, or low, over the caption (the presenter, the seam). */
const placeOf = (text: string, at: Corner, zone: Zone): {x: number; y: number; w: number} => {
  const w = widthOf(text, 28, 700) + 30;
  const split = zone.every((v, i) => v === ABOVE_SEAM[i]);
  const low = WIDE ? H - 190 : zone === SUBJECT ? (FORM ? zone[3] - 60 : 1266) : split ? 850 : zone[3] - 60;
  return {x: at === 'right' ? W - 60 - w : 60, y: at === 'low' ? low : WIDE ? 48 : split || FORM ? 118 : 178, w};
};
const Small = ({p}: {p: ShotProps}) => {
  const s = smallOf(p.shot);
  if (!s) return null;
  const {x, y, w} = placeOf(s.text, s.at, p.zone);
  return (
    <div
      data-tag={s.text}
      style={{
        position: 'absolute',
        left: x,
        top: y,
        width: w,
        height: HIGH,
        lineHeight: '47px',
        textAlign: 'center',
        borderRadius: 8,
        background: 'rgba(12,16,26,.72)',
        boxShadow: '0 0 0 1.5px rgba(255,255,255,.35)',
        color: '#F4F6FA',
        fontFamily: BOTH,
        fontWeight: 700,
        fontSize: 28,
        whiteSpace: 'pre',
        ...exactText,
      }}
    >
      {s.text}
    </div>
  );
};
/** Those that have a label or a source of their own, or are no picture of ours. */
const NOT = new Set(['clip', 'picture', 'post', 'fields', 'art', 'map', 'presenter', 'chapter']);
export const withWord = (def: ShotDef): ShotDef =>
  NOT.has(def.use)
    ? def
    : {
        ...def,
        fields: {
          ...def.fields,
          word: 'a small quiet word on our own photo-like picture: true ("Illustration") or a text; {"text", "at": "left" (usual), "right" or "low"} when something stands there',
        },
        check: (shot, plate) => {
          const out = def.check?.(shot, plate) ?? [];
          const v = shot.extra.word as Word | undefined;
          if (v === undefined) return out;
          const s = v && ['string', 'object', 'boolean'].includes(typeof v) && !Array.isArray(v) ? smallOf(shot) : null;
          if (!s || typeof s.text !== 'string' || !s.text)
            return [...out, '"word" is true, a short text, or {"text", "at"}; leave it away for none'];
          if (Array.from(s.text).length > 24) out.push(`"word" has ${Array.from(s.text).length} letters, 24 at most`);
          if (!['left', 'right', 'low'].includes(s.at)) out.push('"word": "at" is left, right or low');
          if (typeof v === 'object')
            for (const k of Object.keys(v))
              if (!['text', 'at'].includes(k)) out.push(`"word": unknown "${k}" (known: text, at)`);
          return out;
        },
        draw: (p) => (
          <>
            {def.draw(p)}
            <Small p={p} />
          </>
        ),
      };
