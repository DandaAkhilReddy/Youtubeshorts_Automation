/** The spoken words, one line, always in the same band. Cards are cut, sized and coloured by core/captions.ts; the pill sits on the latest word begun. */
import {PAD} from '../core/captions-pad';
import {splitGold} from '../core/look';
import type {Card} from '../core/types';
import {CAPTION, CAPTION_PRESENTER, CAPTION_SEAM, FORM, type Style} from '../core/zones';
import {SANS, TELUGU} from '../ui/fonts';
import {exactText} from '../ui/text';
import {prog} from '../ui/time';
import {C} from '../ui/tokens';

const PILL = {danger: C.danger, success: C.success};
export const Captions = ({
  f,
  cards,
  presenter,
  style,
}: {
  f: number;
  cards: Card[];
  presenter: boolean;
  style?: Style;
}) => {
  const card = cards.find((c) => f >= c.from && f < c.to);
  if (!card) return null;
  const {size, tokens} = card;
  const bold = Boolean(FORM); // in the daily forms: letters a little fatter, a stronger edge
  const [x0, y0, x1, y1] = style === 'split' ? CAPTION_SEAM : presenter ? CAPTION_PRESENTER : CAPTION;
  const half = Math.max(500, (x1 - x0) / 2 + 60);
  // line box: 1.18 em, baseline at 0.94; the card stands in the middle of its band by its pill
  const box = card.pill
    ? {top: size * (0.94 - card.pill.up), bottom: size * (0.24 - card.pill.down)}
    : {top: size * 0.04, bottom: size * 0.02};
  const lift = card.pill ? size * ((card.pill.up - card.pill.down) / 2 - 0.35) : 0;
  const active = tokens.filter((w) => w.frame <= f).pop();
  return (
    <div
      style={{
        position: 'absolute',
        left: (card.mid ?? (x0 + x1) / 2) - half,
        top: (y0 + y1) / 2 - 100,
        width: 2 * half,
        height: 200,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        fontFamily: `${SANS}, ${TELUGU}`,
        fontSize: size,
        fontWeight: 800,
        lineHeight: 1.18,
        pointerEvents: 'none',
      }}
    >
      <div
        data-caption={card.text}
        style={{display: 'flex', whiteSpace: 'pre', transform: lift ? `translateY(${lift}px)` : undefined}}
      >
        {tokens.map((word, i) => {
          const on = word === active;
          const colour = word.tone ? PILL[word.tone] : C.gold;
          // 1.00 to 1.08 in three frames; a long word grows 14 px at most, so its pill never covers a neighbour
          const pop = on ? 1 + Math.min(0.08, 14 / (word.width + 2 * PAD * size)) * prog(f, word.frame, 3) : 1;
          const ink = on ? (colour === C.gold ? C.ink : C.paper) : splitGold(word.text).length > 1 ? C.gold : C.paper;
          // Telugu letters are joined by the font: only Latin words are drawn without kerning
          const exact = /^[\x20-\x7e]*$/.test(word.text) ? exactText : undefined;
          return (
            <span
              key={i}
              data-word
              style={{
                position: 'relative',
                display: 'inline-block',
                padding: `0 ${size * PAD}px`,
                transform: `scale(${pop})`,
                zIndex: on ? 2 : 1,
                ...exact,
              }}
            >
              {on && (
                <span
                  data-pill
                  style={{
                    position: 'absolute',
                    left: size * 0.035,
                    right: size * 0.035,
                    ...box,
                    borderRadius: 16,
                    background: colour,
                    boxShadow: '0 8px 20px rgba(11,15,23,.5)',
                  }}
                />
              )}
              {!on && (
                <span
                  style={{
                    position: 'absolute',
                    left: size * PAD,
                    top: 0,
                    WebkitTextStroke: `${Math.round(size * (bold ? 0.2 : 0.14))}px ${C.stroke}`,
                    ...(bold ? {strokeLinejoin: 'round' as const} : {}),
                    color: C.stroke,
                    textShadow: '0 6px 18px rgba(11,15,23,.75)',
                  }}
                >
                  {word.text}
                </span>
              )}
              <span
                style={{
                  position: 'relative',
                  color: ink,
                  ...(bold ? {WebkitTextStroke: `${(size * 0.022).toFixed(2)}px ${ink}`} : {}),
                }}
              >
                {word.text}
              </span>
            </span>
          );
        })}
      </div>
    </div>
  );
};
