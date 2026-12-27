/** A page of rows in an app: the tools of a server, permissions, settings with switches, files. One design for all of them. */
import type {ScreenDef} from '../core/types';
import {MONO} from '../ui/fonts';
import {mix} from '../ui/look';
import {withGold} from '../ui/parts';
import {anekWidth, monoWidth} from '../ui/text';
import {bump, clamp, easeInOut, easeOut, prog, type Rect} from '../ui/time';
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

type Row = {
  name: string;
  note?: string;
  icon?: string;
  badge?: string;
  tone?: 'good' | 'danger' | 'plain';
  on?: boolean;
  tick?: boolean;
  code?: boolean;
};
export type ListData = {app: 'list'; name?: string; dark?: boolean; title?: string; icon?: string; rows: Row[]};

const layout = (d: ListData, P: Page) => {
  const n = d.rows.length;
  const pad = P.big ? 16 : 26;
  const card: Rect = {x: P.big ? 20 : 60, y: P.top + pad, w: P.W - 2 * (P.big ? 20 : 60), h: P.H - P.top - 2 * pad};
  const head = d.title ? (P.big ? 84 : 104) : 14;
  const gap = P.big ? 12 : 16;
  const h = Math.min(200, (card.h - head - 14) / n - gap);
  const used = head + n * (h + gap) + 12;
  card.y += (card.h - used) / 2;
  card.h = used;
  const rows = d.rows.map((_, i): Rect => ({x: card.x + 20, y: card.y + head + i * (h + gap), w: card.w - 40, h}));
  return {card, head, h, rows, tall: h > (P.big ? 96 : 118)};
};
const parts: NonNullable<ScreenDef<ListData>['parts']> = ({w, h, data, big, cut}) => {
  const P = pageOf(w, h, big, cut);
  const L = layout(data, P);
  const out: Record<string, Rect> = {all: L.card, title: {x: L.card.x, y: L.card.y, w: L.card.w, h: L.head}};
  L.rows.forEach((r, i) => {
    out[`row${i + 1}`] = r;
    if (data.rows[i]!.on !== undefined)
      out[`switch${i + 1}`] = {x: r.x + r.w - 150, y: r.y + r.h / 2 - 36, w: 126, h: 72};
  });
  return scaledAll(out, P.k);
};
const draw: ScreenDef<ListData>['draw'] = (props) => {
  const {t, w, h, data: d, acts, big, cut} = props;
  const P = pageOf(w, h, big, cut);
  const T = themeOf(d.dark);
  const L = layout(d, P);
  const away = easeInOut(prog(t, acts.at('leave'), 0.34));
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
      <div
        style={{
          ...place(L.card),
          background: T.card,
          borderRadius: 36,
          boxShadow: `0 18px 44px rgba(14,21,34,.16), inset 0 0 0 2px ${T.line}`,
        }}
      />
      {d.title && (
        <div
          style={{
            ...place({...L.card, h: L.head}),
            paddingLeft: 32,
            display: 'flex',
            alignItems: 'center',
            gap: 18,
            fontSize: fit(d.title, L.card.w - (d.icon ? 150 : 70), P.big ? 48 : 60, 800),
            fontWeight: 800,
          }}
        >
          {d.icon && <Icon name={d.icon} size={P.big ? 50 : 62} color={d.dark ? T.accent : '#12808E'} />}
          <span>{withGold(d.title)}</span>
        </div>
      )}
      {(() => {
        const worst = d.rows.reduce((v, _, i) => {
          const a = since(t, acts, 'alarm', 'row', i + 1);
          return Math.max(v, a < 0 ? 0 : clamp(a / 0.12));
        }, 0);
        return worst > 0 ? (
          <div
            style={{
              position: 'absolute',
              left: 0,
              top: 0,
              width: P.W,
              height: P.H,
              background: '#D9434E',
              opacity: 0.11 * worst,
            }}
          />
        ) : null;
      })()}
      {d.rows.map((row, i) => {
        const r = L.rows[i]!;
        const come = prog(t, comesAt(acts, 'row', 'row', i + 1, d.rows.length), 0.2);
        const [lit, press] = [since(t, acts, 'light', 'row', i + 1), since(t, acts, 'press', 'row', i + 1)];
        const alarm = since(t, acts, 'alarm', 'row', i + 1);
        const flips = acts.list.filter((a) => a.act === 'toggle' && Number(a.row) === i + 1 && t >= a.at);
        const was = (row.on ?? false) !== (flips.length % 2 === 1);
        const flip = flips.length ? easeInOut(prog(t, flips[flips.length - 1]!.at, 0.16)) : 1;
        const on = was ? flip : 1 - flip;
        const red = alarm < 0 ? 0 : clamp(alarm / 0.1);
        const word = acts.list.find((a) => a.act === 'alarm' && Number(a.row) === i + 1)?.text as string | undefined;
        const said = acts.list.find((a) => a.act === 'alarm' && Number(a.row) === i + 1)?.note as string | undefined;
        const note = red > 0.5 && said ? said : row.note;
        const glow = lit < 0 ? 0 : clamp(lit / 0.1);
        const down = press < 0 ? 0 : bump(press, 0, 0.22);
        const mono = row.code ?? /^[a-z]+[_.\/-][\w.\/-]*$/.test(row.name);
        const ink = red > 0.5 ? C.paper : T.ink;
        const icon = Math.min(70, r.h * 0.52);
        const x = row.icon ? 28 + icon + 24 : 30;
        const badge = red > 0.5 && word ? word : row.badge;
        const bs = Math.min(P.big ? 34 : 42, r.h * 0.34);
        const badgeW = badge ? anekWidth(badge, bs, 700) + 48 : 0;
        const ticks = acts.list.find((a) => a.act === 'tick' && Number(a.row) === i + 1);
        const ticked = ticks ? prog(t, ticks.at, 0.2) : row.tick ? 1 : 0;
        const round = Math.min(P.big ? 84 : 96, r.h * 0.62);
        const right =
          row.tick !== undefined || ticks ? round + 44 : row.on !== undefined ? 160 : badge ? badgeW + 24 : 24;
        const room = r.w - x - right - 14;
        const two = Boolean(note);
        const max = Math.min(P.big ? 50 : 62, r.h * (two ? 0.4 : 0.52));
        const size = mono ? Math.min(max, room / monoWidth(row.name, 1)) : fit(row.name, room, max, 700);
        const ns = note ? fit(note, room, Math.min(P.big ? 36 : 46, r.h * 0.27), 500) : 0;
        const tone = row.tone ?? 'plain';
        const [bg, fg] =
          red > 0.5
            ? [C.ink, C.paper]
            : tone === 'good'
              ? [T.okGround, T.ok]
              : tone === 'danger'
                ? d.dark
                  ? ['#4A2A2E', '#FF9BA1']
                  : ['#F3D9D3', '#8E2F2A']
                : [T.yours, T.ink];
        return (
          <div
            key={i}
            style={{
              ...place(r),
              borderRadius: 26,
              background: mix(d.dark ? T.raised : '#E4E9F3', C.danger, red),
              opacity: clamp(come * 2) * (1 - clamp((away - 0.6) / 0.4)),
              transform: `translate(${(1 - easeOut(come)) * 70}px, ${-away * (300 + 110 * i)}px) scale(${1 - 0.03 * down + 0.03 * bump(alarm, 0, 0.25) - 0.3 * away})`,
              boxShadow:
                away > 0
                  ? `0 0 ${80 * away}px ${C.model}`
                  : glow > 0
                    ? `inset 0 0 0 5px ${d.dark ? T.accent : C.model}, 0 0 ${40 * glow + 50 * bump(lit, 0, 0.5)}px rgba(155,123,255,.55)`
                    : red > 0
                      ? `0 0 ${70 * red}px rgba(217,67,78,.65)`
                      : undefined,
            }}
          >
            {row.icon && (
              <div style={{position: 'absolute', left: 28, top: (r.h - icon) / 2}}>
                <Icon
                  name={row.icon}
                  size={icon}
                  color={red > 0.5 ? C.paper : tone === 'danger' ? C.danger : T.accent}
                />
              </div>
            )}
            <div
              style={{
                position: 'absolute',
                left: x,
                top: two ? r.h * 0.1 : 0,
                height: two ? r.h * 0.46 : r.h,
                display: 'flex',
                alignItems: 'center',
                fontFamily: mono ? MONO : undefined,
                fontSize: size,
                fontWeight: 700,
                color: ink,
              }}
            >
              <span>{withGold(row.name)}</span>
            </div>
            {note && (
              <div
                style={{
                  position: 'absolute',
                  left: x + 2,
                  top: r.h * 0.55,
                  height: r.h * 0.34,
                  display: 'flex',
                  alignItems: 'center',
                  fontSize: ns,
                  fontWeight: 500,
                  color: red > 0.5 ? '#FFE3E4' : T.sub,
                }}
              >
                <span>{withGold(note)}</span>
              </div>
            )}
            {row.tick !== undefined || ticks ? (
              <div
                style={{
                  position: 'absolute',
                  right: 26,
                  top: (r.h - round) / 2,
                  width: round,
                  height: round,
                  borderRadius: round,
                  boxSizing: 'border-box',
                  border: `6px solid ${mix(d.dark ? '#51606E' : '#A9B2C4', C.success, ticked)}`,
                  background: mix(d.dark ? T.raised : '#E4E9F3', C.success, ticked),
                  boxShadow: `0 0 ${70 * bump(t, ticks?.at ?? 1e6, 0.7)}px 14px rgba(50,210,140,.75)`,
                  transform: `scale(${1 + 0.22 * bump(t, ticks?.at ?? 1e6, 0.34)})`,
                }}
              >
                <svg viewBox="0 0 24 24" width="100%" height="100%" style={{display: 'block'}}>
                  <path
                    d="M5.500 12.500l4.500 4.500L18.500 7.500"
                    pathLength={1}
                    fill="none"
                    stroke={C.paper}
                    strokeWidth={3.4}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeDasharray="1 2"
                    strokeDashoffset={1 - easeOut(ticked)}
                    opacity={ticked > 0 ? 1 : 0}
                  />
                </svg>
              </div>
            ) : row.on !== undefined ? (
              <div
                style={{
                  position: 'absolute',
                  right: 24,
                  top: r.h / 2 - 33,
                  width: 122,
                  height: 66,
                  borderRadius: 33,
                  background: mix(d.dark ? '#51606E' : '#A9B2C4', C.success, on),
                  boxShadow: 'inset 0 3px 8px rgba(0,0,0,.25)',
                }}
              >
                <div
                  style={{
                    position: 'absolute',
                    left: 6 + 56 * on,
                    top: 6,
                    width: 54,
                    height: 54,
                    borderRadius: 27,
                    background: C.paper,
                    boxShadow: '0 3px 8px rgba(0,0,0,.35)',
                  }}
                />
              </div>
            ) : badge ? (
              <div
                style={{
                  position: 'absolute',
                  right: 20,
                  top: (r.h - bs * 1.6) / 2,
                  height: bs * 1.6,
                  width: badgeW,
                  borderRadius: bs,
                  background: bg,
                  color: fg,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  fontSize: bs,
                  fontWeight: 700,
                }}
              >
                {badge}
              </div>
            ) : null}
          </div>
        );
      })}
    </Window>
  );
};
const row = {'row!': 'number of the row, from 1'};
export const list: ScreenDef<ListData> = marked({
  app: 'list',
  does: 'a page of rows in an app: tools of a server, permissions, settings with switches, files',
  fields: {
    'rows!': `1 to 4 rows: {"name", "note", "icon", "badge": "reads only", "tone": good|danger|plain, "on": true for a switch, "tick": false for a round place for a tick (true: ticked already), "code": true for typewriter letters}. Icons: ${iconList}`,
    title: 'over the rows, "Tools from your server"',
    icon: 'beside the title',
    name: 'the app, default "Shop Assistant"',
    dark: 'true: the second app',
  },
  acts: {
    row: {
      does: 'a row slides in (without a number the last ones wait, in order)',
      sound: 'pop@-22',
      args: {row: 'its number, from 1'},
      frames: 8,
    },
    light: {does: 'a row gets a glowing frame and keeps it', sound: 'glint@-24', args: row, frames: 10},
    toggle: {does: "the row's switch flips", sound: 'click@-18', args: row, frames: 8},
    tick: {does: 'the row gets its green tick', sound: 'chime_ok@-21', args: row, frames: 8},
    press: {does: 'the row is pressed', sound: 'click@-18', args: row, frames: 8},
    alarm: {
      does: 'the row turns red',
      sound: 'wrong_buzz@-20',
      args: {...row, text: 'its badge then: "not run"', note: 'its small line then: "Order 42 CANCELLED"'},
      frames: 14,
    },
    point: {does: 'the mouse goes to a part', args: {'to!': 'row1 ..., switch1 ..., title'}, frames: 12},
    leave: {does: 'the rows lift off the screen as light', sound: 'whoosh_in@-20', args: {}, frames: 11},
    wake: {does: 'the screen comes on', sound: 'pop@-22', args: {}},
  },
  check: (d) => {
    if (!Array.isArray(d.rows) || !d.rows.length) return ['"rows" is a list of at least one row'];
    return [
      ...(d.rows.length > 4 ? [`${d.rows.length} rows; 4 at most can be read`] : []),
      ...d.rows.flatMap((r) => [
        ...badIcon(r.icon),
        ...(r.name.length > 26 ? [`"${r.name}" is too long for a row (26 letters)`] : []),
        ...((r.note?.length ?? 0) > 40 ? [`"${r.note}" is too long under a row (40 letters)`] : []),
        ...((r.badge?.length ?? 0) > 14 ? [`the badge "${r.badge}" is too long (14 letters)`] : []),
      ]),
      ...badIcon(d.icon),
    ];
  },
  parts,
  line: (_, acts) => {
    const n = ['alarm', 'toggle', 'press', 'light'].map((a) => nameOf(acts, a, 'row')).find(Boolean);
    return n ? `row${n}` : 'all';
  },
  draw,
});
