/**
 * The act "share" of a real picture (clip, picture, post) and of `art`: "send this to one friend". A white bent arrow, our
 * own drawing, on a round button of dark glass; beside it a few words. It flies in on its word, gives one small push the way
 * it points, and stays until the shot ends. It is laid over the finished picture, so no shot type knows of it, and only a
 * film that uses it is drawn with this file (shots/index.ts, "// +sharing"; render/lib.mjs, codeOf).
 */
import {PAST} from '../core/acts';
import type {ActSpec, ShotDef, ShotProps} from '../core/types';
import {ABOVE, ABOVE_SEAM, CAPTION, CAPTION_SEAM, FORM, WIDE, type Zone} from '../core/zones';
import {BOTH} from '../ui/fonts';
import {exactText} from '../ui/text';
import {backOut, bump, easeInOut, easeOut, lerp, prog} from '../ui/time';
import {widthOf} from './real';

const F = 1 / 30;
/** What check calls the button (render/check.mjs). */
export const BUTTON = 'share arrow';
/** The shot types that have it: those that show a piece of the film's own material. */
export const SHARED = ['clip', 'picture', 'post', 'art'];
const PLACES = ['right', 'left', 'high-right', 'high-left'];
const same = (a: Zone, b: Zone): boolean => a.every((v, i) => v === b[i]);
const isTelugu = (text: string): boolean => /[\u0c00-\u0c7f]/.test(text);
/**
 * Button and words in the free part of the picture: under label, title and note, over the source line of a card and the
 * caption, left of YouTube's buttons where those are. `x`, `y`: the button's middle, `r` its radius, `room`: for the words.
 */
export const shareBox = (place: string, zone: Zone): {x: number; y: number; r: number; right: boolean; room: number} => {
  const split = !WIDE && same(zone, ABOVE_SEAM);
  const above = !WIDE && same(zone, ABOVE);
  const r = split ? 80 : 92;
  const right = !place.endsWith('left');
  const low = WIDE
    ? 800
    : split
      ? CAPTION_SEAM[1] - 66
      : above
        ? 926
        : FORM
          ? CAPTION[1] - 70
          : CAPTION[1] - 130;
  const high = WIDE ? 380 : split ? 540 : above ? 640 : FORM ? 760 : 660;
  const y = place.startsWith('high') ? high : low - r;
  const [x0, x1] = WIDE ? [zone[0], zone[2]] : [60, y + r > 940 ? 928 : 1020];
  return {x: right ? x1 - r : x0 + r, y, r, right, room: Math.min(660, x1 - x0 - 2 * r - 60)};
};
/** The arrow in a square of 100: a head with round corners, a tail that comes up in a bow and grows. */
const HEAD = 'M54 17L88 45L54 73L54 57C37 57 24 63 13 79C14 53 28 34 54 32Z';

const Share = ({p}: {p: ShotProps}) => {
  const {t, acts, zone} = p;
  const a = acts.get('share');
  if (!a || t < a.at - 2 * F - 1e-6) return null;
  const {x, y, r, right, room} = shareBox(String(a.place ?? 'right'), zone);
  const past = a.at <= PAST;
  const fly = past ? 1 : easeOut(prog(t, a.at - 3 * F, 11 * F));
  const size = past ? 1 : lerp(0.5, 1, backOut(prog(t, a.at - 3 * F, 13 * F)));
  const push = past ? 0 : bump(t, a.at + 13 * F, 13 * F) ** 1.5;
  const on = past ? 1 : prog(t, a.at - 3 * F, 5 * F);
  const [cx, cy] = [x - (1 - fly) * (right ? 250 : 130), y + (1 - fly) * 64];
  const q = r * size * (1 + 0.045 * push);
  const text = a.text === undefined ? '' : String(a.text);
  const letters = text ? Math.min(48, (48 * room) / widthOf(text, 48, 800)) : 0;
  const wide = text ? widthOf(text, letters, 800) : 0;
  const high = isTelugu(text) ? 96 : 88;
  const come = past ? 1 : easeInOut(prog(t, a.at + 5 * F, 9 * F));
  // the plate begins behind the button and grows out of it
  const plate = (r + 26 + wide + 34) * lerp(0.35, 1, come);
  const there = fly > 0.995;
  return (
    <>
      {text && come > 0 && (
        <div
          data-tag={come > 0.95 ? text : undefined}
          style={{
            position: 'absolute',
            left: right ? x - plate : x,
            top: y - high / 2,
            width: plate,
            height: high,
            borderRadius: high / 2,
            overflow: 'hidden',
            background: 'rgba(10,14,22,.86)',
            boxShadow: '0 0 0 1.5px rgba(255,255,255,.2), 0 10px 30px rgba(4,6,12,.4)',
            opacity: Math.min(1, come * 2),
          }}
        >
          <div
            style={{
              position: 'absolute',
              [right ? 'left' : 'right']: 34,
              top: 0,
              height: high,
              lineHeight: `${high + 5}px`,
              width: wide,
              fontFamily: BOTH,
              fontWeight: 800,
              fontSize: letters,
              color: '#FAFBFF',
              whiteSpace: 'pre',
              opacity: prog(come, 0.45, 0.5),
              ...exactText,
            }}
          >
            {text}
          </div>
        </div>
      )}
      <div
        data-tag={there ? BUTTON : undefined}
        style={{
          position: 'absolute',
          left: cx - q,
          top: cy - q,
          width: 2 * q,
          height: 2 * q,
          borderRadius: q,
          opacity: on,
          boxShadow: '0 12px 38px 4px rgba(4,6,12,.5), 0 2px 8px rgba(4,6,12,.45)',
        }}
      >
        <svg
          width={2 * q}
          height={2 * q}
          viewBox="0 0 200 200"
          style={{position: 'absolute', left: 0, top: 0, overflow: 'visible'}}
        >
          <defs>
            <linearGradient id="share-glass" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor="#2C374E" />
              <stop offset="0.55" stopColor="#141B29" />
              <stop offset="1" stopColor="#0A0E16" />
            </linearGradient>
            <linearGradient id="share-rim" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor="#fff" stopOpacity={0.62} />
              <stop offset="0.5" stopColor="#fff" stopOpacity={0.16} />
              <stop offset="1" stopColor="#fff" stopOpacity={0.26} />
            </linearGradient>
            <radialGradient id="share-shine" cx="0.5" cy="0.02" r="0.62">
              <stop offset="0" stopColor="#fff" stopOpacity={0.3} />
              <stop offset="0.45" stopColor="#fff" stopOpacity={0.1} />
              <stop offset="1" stopColor="#fff" stopOpacity={0} />
            </radialGradient>
          </defs>
          <circle cx={100} cy={100} r={100} fill="url(#share-glass)" />
          <circle cx={100} cy={100} r={100} fill="url(#share-shine)" />
          <circle cx={100} cy={100} r={98.4} fill="none" stroke="url(#share-rim)" strokeWidth={3.2} />
          <g
            transform={`translate(${100 + 17 * push} ${100 - 2 * push}) rotate(${-16 * (1 - fly)}) scale(1.36) translate(-51 -47)`}
          >
            <path d={HEAD} fill="#fff" stroke="#fff" strokeWidth={7} strokeLinejoin="round" />
          </g>
        </svg>
      </div>
    </>
  );
};

const TEXT = /^[\x20-\x7e’‘“”…–—\u0c00-\u0c7f\u200c]*$/;
const ACT: ActSpec = {
  does: 'the share arrow flies in, gives one small push and stays until the shot ends: "send this to one friend"',
  sound: 'bubble@-22',
  args: {
    text: 'one to four words beside it, English or Telugu: "TO ONE FRIEND"',
    place:
      'right (usual: low at the right, over the caption), left, high-right, high-left: where it covers no face',
  },
  frames: 26,
};
export const withShare = (def: ShotDef): ShotDef =>
  !SHARED.includes(def.use)
    ? def
    : {
        ...def,
        acts: {...def.acts, share: ACT},
        check: (shot, plate) => {
          const out = def.check?.(shot, plate) ?? [];
          const all = shot.acts.filter((a) => a.act === 'share');
          if (all.length > 1) out.push('"share" stands there once and stays: one in a shot');
          for (const a of all) {
            if (a.until !== undefined) out.push('"share" stays until the shot ends: no "until"');
            if (a.place !== undefined && !PLACES.includes(String(a.place)))
              out.push(`"share": "place" is ${PLACES.join(', ')}, not ${JSON.stringify(a.place)}`);
            if (a.text === undefined) continue;
            if (typeof a.text !== 'string' || !a.text.trim()) {
              out.push('"share": "text" is one to four words; leave it away for the arrow alone');
              continue;
            }
            const words = a.text.trim().split(/\s+/).length;
            const long = Array.from(a.text).length;
            if (words > 4) out.push(`"share": "${a.text}" has ${words} words, 4 at most`);
            if (long > 24) out.push(`"share": "${a.text}" has ${long} letters, 24 at most`);
            if (!TEXT.test(a.text))
              out.push(`"share": "${a.text}" has a character that is neither Latin nor Telugu`);
          }
          return out;
        },
        draw: (p) => (
          <>
            {def.draw(p)}
            <Share p={p} />
          </>
        ),
      };
