/** Two to four large cards in an app: suspects, files, choices. They come one by one, one is picked, crossed out or stamped. */
import type {ScreenDef} from '../core/types';
import {MONO, SANS} from '../ui/fonts';
import {withGold} from '../ui/parts';
import {backOut, bump, clamp, easeOut, lerp, prog, type Rect} from '../ui/time';
import {C} from '../ui/tokens';
import {
  badIcon,
  comesAt,
  fit,
  Icon,
  iconList,
  mouseAt,
  nameOf,
  pageOf,
  place,
  scaledAll,
  since,
  themeOf,
  Window,
  type Page,
} from './desk-window';
import {marked} from './mark';

type Card = {title: string; line?: string; icon?: string; tone?: 'danger'};
export type CardsData = {app: 'cards'; name?: string; dark?: boolean; title?: string; cards: Card[]};

const layout = (d: CardsData, P: Page) => {
  const n = d.cards.length;
  const cols = n === 4 ? 2 : n;
  const lines = Math.ceil(n / cols);
  const pad = P.big ? 22 : 40;
  const gap = P.big ? 18 : 30;
  const title = d.title ? (P.big ? 72 : 96) : 0;
  const top = P.top + (title ? 8 : pad * 0.6);
  const w = (P.W - 2 * pad - (cols - 1) * gap) / cols;
  const h = (P.H - top - title - pad * 0.7 - (lines - 1) * gap) / lines;
  const cards = d.cards.map(
    (_, i): Rect => ({x: pad + (i % cols) * (w + gap), y: top + title + Math.floor(i / cols) * (h + gap), w, h}),
  );
  return {title: {x: pad, y: top, w: P.W - 2 * pad, h: title} as Rect, cards, wide: lines > 1};
};
const parts: NonNullable<ScreenDef<CardsData>['parts']> = ({w, h, data, big, cut}) => {
  const P = pageOf(w, h, big, cut);
  const L = layout(data, P);
  const last = L.cards[L.cards.length - 1]!;
  return scaledAll(
    {
      all: {x: L.title.x, y: L.title.y, w: L.title.w, h: last.y + last.h - L.title.y},
      title: L.title,
      ...Object.fromEntries(L.cards.map((r, i) => [`card${i + 1}`, r])),
    },
    P.k,
  );
};
const TONES = {good: '#0E7A52', bad: '#B3262F'} as const;
const draw: ScreenDef<CardsData>['draw'] = (props) => {
  const {t, w, h, data: d, acts, big, cut} = props;
  const P = pageOf(w, h, big, cut);
  const T = themeOf(d.dark);
  const L = layout(d, P);
  const pick = acts.list.filter((a) => a.act === 'pick' && t >= a.at).pop();
  const stamps = acts.has('stamp'); // room for them under the words of a tall card
  const picked = pick ? clamp((t - pick.at) / 0.16) : 0;
  return (
    <Window
      t={t}
      w={w}
      h={h}
      page={P}
      dark={d.dark}
      name={d.name ?? 'Shop Assistant'}
      acts={acts}
      mouse={mouseAt(t, acts, parts(props), w, h)}
      big={big}
    >
      {d.title && (
        <div
          style={{
            ...place(L.title),
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            fontSize: fit(d.title, L.title.w, P.big ? 52 : 68, 800),
            fontWeight: 800,
          }}
        >
          <span>{withGold(d.title)}</span>
        </div>
      )}
      {d.cards.map((c, i) => {
        const r = L.cards[i]!;
        const n = i + 1;
        const p = prog(t, comesAt(acts, 'card', 'card', n, d.cards.length), 0.2);
        if (p <= 0) return null;
        const lit = since(t, acts, 'light', 'card', n);
        const out = since(t, acts, 'out', 'card', n);
        const st = acts.list.filter((a) => a.act === 'stamp' && Number(a.card) === n && t >= a.at - 0.1).pop();
        const mine = pick && Number(pick.card) === n;
        const dim = Math.max(pick && !mine ? 0.55 * picked : 0, out < 0 ? 0 : 0.6 * clamp(out / 0.2));
        const ring = mine ? picked : lit < 0 ? 0 : bump(lit, 0, 0.6);
        const color = c.tone === 'danger' ? C.danger : T.accent;
        const wide = L.wide && r.w > 1.5 * r.h;
        const icon = c.icon
          ? wide
            ? Math.min(r.h * 0.42, r.w * 0.2)
            : Math.min(r.w * 0.46, r.h * (stamps ? 0.28 : c.line ? 0.38 : 0.46))
          : 0;
        const room = wide ? r.w - icon - (icon ? 94 : 60) : r.w - 44;
        const size = fit(c.title, room, wide ? Math.min(P.big ? 60 : 72, r.h * 0.34) : P.big ? 62 : 80, 800);
        const code = /[._/]/.test(c.line ?? '') && !/ /.test(c.line ?? '');
        const ls = c.line
          ? code
            ? Math.min(P.big ? 36 : 44, room / (0.6 * c.line.length))
            : fit(c.line, room, P.big ? 36 : 46, 500)
          : 0;
        const stamp = st && prog(t, st.at - 0.1, 0.1);
        const kick = st ? bump(t, st.at, 0.14) : 0;
        return (
          <div
            key={i}
            style={{
              ...place(r),
              borderRadius: 34,
              background: T.card,
              border: `4px solid ${ring > 0.2 ? color : T.line}`,
              boxShadow: `0 12px 30px rgba(14,21,34,.14)${ring > 0 ? `, 0 0 ${64 * ring}px ${c.tone === 'danger' ? 'rgba(217,67,78,.6)' : 'rgba(155,123,255,.75)'}` : ''}`,
              opacity: clamp(p * 2),
              transform: `translateY(${4 * kick}px) scale(${lerp(0.72, 1, backOut(p)) * (1 + 0.03 * ring) * (1 - 0.02 * kick)})`,
            }}
          >
            <div
              style={{
                position: 'absolute',
                left: 0,
                right: 0,
                top: 0,
                bottom: !wide && stamps ? r.h * 0.28 : 0,
                display: 'flex',
                flexDirection: wide ? 'row' : 'column',
                alignItems: 'center',
                justifyContent: 'center',
                gap: wide ? 26 : r.h * 0.05,
                opacity: 1 - dim,
              }}
            >
              {c.icon && <Icon name={c.icon} size={icon} color={color} />}
              <div
                style={{display: 'flex', flexDirection: 'column', alignItems: wide && icon ? 'flex-start' : 'center'}}
              >
                <div
                  style={{
                    fontSize: size,
                    fontWeight: 800,
                    lineHeight: 1.16,
                    color: c.tone === 'danger' ? C.danger : T.ink,
                  }}
                >
                  {withGold(c.title)}
                </div>
                {c.line && (
                  <div
                    style={{
                      fontFamily: code ? MONO : SANS,
                      fontSize: ls,
                      fontWeight: 500,
                      lineHeight: 1.25,
                      color: T.sub,
                    }}
                  >
                    {withGold(c.line)}
                  </div>
                )}
              </div>
            </div>
            {out >= 0 && (
              <svg
                width={r.w}
                height={r.h}
                viewBox={`0 0 ${r.w} ${r.h}`}
                style={{position: 'absolute', left: -4, top: -4}}
              >
                <path
                  d={`M${r.w * 0.14} ${r.h * 0.84}L${r.w * 0.86} ${r.h * 0.16}`}
                  stroke={C.danger}
                  strokeWidth={14}
                  strokeLinecap="round"
                  strokeDasharray={r.w + r.h}
                  strokeDashoffset={(r.w + r.h) * (1 - easeOut(clamp(out / 0.2)))}
                  fill="none"
                />
              </svg>
            )}
            {st &&
              stamp! > 0 &&
              (() => {
                const text = String(st.text);
                const words =
                  !wide && text.includes(' ')
                    ? [text.slice(0, text.lastIndexOf(' ')), text.slice(text.lastIndexOf(' ') + 1)]
                    : [text];
                const s = Math.min(
                  ...words.map((x) => fit(x, r.w * (wide ? 0.56 : 0.78), wide ? r.h * 0.34 : r.h * 0.12, 800)),
                );
                const ink = TONES[(st.tone as keyof typeof TONES) ?? 'good'];
                return (
                  <div
                    style={{
                      position: 'absolute',
                      left: wide ? '64%' : '50%',
                      top: wide ? '66%' : '80%',
                      transform: `translate(-50%, -50%) rotate(${wide ? -9 : -6}deg) scale(${lerp(1.7, 1, stamp!)})`,
                      opacity: clamp(stamp! * 1.4),
                      border: `${s * 0.11}px solid ${ink}`,
                      borderRadius: s * 0.22,
                      padding: `${s * 0.04}px ${s * 0.28}px`,
                      color: ink,
                      fontSize: s,
                      fontWeight: 800,
                      lineHeight: 1.08,
                      letterSpacing: 1,
                      textAlign: 'center',
                      background: d.dark ? 'rgba(28,35,43,.82)' : 'rgba(246,248,252,.86)',
                    }}
                  >
                    {words.join('\n')}
                  </div>
                );
              })()}
          </div>
        );
      })}
    </Window>
  );
};
const card = {'card!': 'number of the card, from 1'};
export const cards: ScreenDef<CardsData> = marked({
  app: 'cards',
  does: 'two to four large cards in an app: suspects, files, choices',
  fields: {
    'cards!': `2 to 4 of {"title", "line", "icon", "tone": "danger"}. Icons: ${iconList}`,
    title: 'over the cards: "Who is the thief?"',
    name: 'the app, default "Shop Assistant"',
    dark: 'true: the second app',
  },
  acts: {
    card: {
      does: 'a card springs up (without a number the last ones wait, in order)',
      sound: 'pop@-20',
      args: {card: 'its number, from 1'},
      frames: 8,
    },
    light: {does: 'a card glows once', sound: 'glint@-24', args: card, frames: 14},
    pick: {does: 'a card is chosen, the others go pale', sound: 'click@-17 + glint@-24', args: card, frames: 10},
    out: {does: 'a card is crossed out', sound: 'paper_tap@-18', args: card, frames: 10},
    stamp: {
      does: 'words are stamped on a card',
      sound: 'stamp_thud@-14',
      args: {...card, 'text!': '"NOT GUILTY"', tone: 'good (green, usual) or bad (red)'},
      frames: 10,
    },
    point: {does: 'the mouse goes to a part', args: {'to!': 'card1 ..., title'}, frames: 12},
    wake: {does: 'the screen comes on', sound: 'pop@-22', args: {}},
  },
  check: (d) => {
    if (!Array.isArray(d.cards) || d.cards.length < 2 || d.cards.length > 4)
      return ['"cards" is a list of 2 to 4 cards'];
    return d.cards.flatMap((c) => [
      ...badIcon(c.icon),
      ...((c.title?.length ?? 0) > 16 ? [`the card "${c.title}" is too long (16 letters)`] : []),
      ...((c.line?.length ?? 0) > 24 ? [`"${c.line}" on a card is too long (24 letters)`] : []),
    ]);
  },
  parts,
  line: (_, acts) => {
    const n = ['stamp', 'out', 'pick', 'light'].map((a) => nameOf(acts, a, 'card')).find(Boolean);
    return n ? `card${n}` : 'all';
  },
  draw,
});
