/** A form with one to three fields and a button: sign in, order, pay, refund, a request to send. After the press it can say what happened. */
import {typed, typedEnd} from '../core/acts';
import type {PlannedAct, ScreenDef} from '../core/types';
import {MONO, SANS} from '../ui/fonts';
import {Caret, withGold} from '../ui/parts';
import {monoWidth} from '../ui/text';
import {backOut, bump, clamp, easeOut, lerp, prog, type Rect} from '../ui/time';
import {C} from '../ui/tokens';
import {
  badIcon,
  fit,
  Icon,
  iconList,
  mouseAt,
  nameOf,
  pageOf,
  place,
  scaledAll,
  themeOf,
  Window,
  type Page,
} from './desk-window';
import {marked} from './mark';

type Field = {label: string; value?: string; secret?: boolean};
export type FormData = {
  app: 'form';
  name?: string;
  dark?: boolean;
  title: string;
  icon?: string;
  fields?: Field[];
  button?: string;
  tone?: 'danger' | 'plain';
  done?: {title: string; line?: string; tone?: 'good' | 'bad'};
};

const layout = (d: FormData, P: Page) => {
  const n = d.fields?.length ?? 0;
  const w = Math.min(P.W - 2 * (P.big ? 22 : 90), 980);
  const pad = P.big ? 26 : 44;
  const room = P.H - P.top - (P.big ? 24 : 40);
  const want = {title: P.big ? 74 : 104, field: P.big ? 122 : 142, button: d.button ? (P.big ? 104 : 126) : 0};
  const s = Math.min(1, (room - pad) / (want.title + n * want.field + want.button));
  const [title, field, button] = [want.title * s, want.field * s, want.button * s];
  const h = title + n * field + button + pad;
  const [x, y] = [(P.W - w) / 2, P.top + (P.H - P.top - h) / 2];
  const at = y + pad * 0.4;
  return {
    s,
    pad,
    card: {x, y, w, h} as Rect,
    title: {x: x + pad, y: at, w: w - 2 * pad, h: title} as Rect,
    fields: (d.fields ?? []).map(
      (_, i): Rect => ({x: x + pad, y: at + title + i * field, w: w - 2 * pad, h: field - 14 * s}),
    ),
    button: {x: x + pad, y: at + title + n * field + 6 * s, w: w - 2 * pad, h: button - 14 * s} as Rect,
  };
};
const parts: NonNullable<ScreenDef<FormData>['parts']> = ({w, h, data, big, cut}) => {
  const P = pageOf(w, h, big, cut);
  const L = layout(data, P);
  return scaledAll(
    {
      all: L.card,
      title: L.title,
      ...(data.button ? {button: L.button} : {}),
      ...(data.done ? {done: L.card} : {}),
      ...Object.fromEntries(L.fields.map((r, i) => [`field${i + 1}`, r])),
    },
    P.k,
  );
};
/** The field an action types into: the one it names, or the last ones in order. */
const fieldOf = (d: FormData, list: PlannedAct[], a: PlannedAct): number => {
  if (a.field !== undefined) return Number(a.field) - 1;
  const mine = list.filter((x) => x.act === 'type' && x.field === undefined);
  return (d.fields?.length ?? 0) - mine.length + mine.findIndex((x) => x === a || x.at === a.at);
};
const shown = (f: Field, text: string) => (f.secret ? '•'.repeat(Array.from(text).length) : text);

const draw: ScreenDef<FormData>['draw'] = (props) => {
  const {t, w, h, data: d, acts, big, cut} = props;
  const P = pageOf(w, h, big, cut);
  const T = themeOf(d.dark);
  const L = layout(d, P);
  const down = bump(t, acts.at('press') - 0.04, 0.24);
  const pressed = t >= acts.at('press');
  const done = d.done && acts.has('done') ? prog(t, acts.at('done'), 0.2) : 0;
  const red = d.tone === 'danger';
  const doneBad = d.done?.tone === 'bad';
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
          borderRadius: 38,
          background: T.card,
          boxShadow: `0 24px 60px rgba(14,21,34,.2), inset 0 0 0 2px ${T.line}`,
        }}
      />
      <div
        style={{
          ...place(L.title),
          display: 'flex',
          alignItems: 'center',
          gap: 20,
          fontWeight: 800,
          fontSize: fit(d.title, L.title.w - (d.icon ? 90 : 0), (P.big ? 52 : 66) * L.s, 800),
        }}
      >
        {d.icon && <Icon name={d.icon} size={(P.big ? 54 : 68) * L.s} color={T.accent} />}
        <span>{withGold(d.title)}</span>
      </div>
      {(d.fields ?? []).map((f, i) => {
        const r = L.fields[i]!;
        const act = acts.list.find((a) => a.act === 'type' && fieldOf(d, acts.list, a) === i);
        const text = shown(f, act ? typed(t, f.value ?? '', 'key', act) : (f.value ?? ''));
        const focus =
          act !== undefined &&
          t >= act.at - 0.1 &&
          !pressed &&
          t < (acts.list.filter((a) => a.act === 'type' && a.at > act.at)[0]?.at ?? Infinity) - 0.1;
        const lab = Math.min(P.big ? 34 : 40, r.h * 0.32);
        const boxH = r.h - lab * 1.25;
        const code = !f.secret && /[_.@/]/.test(f.value ?? '') && !/ /.test(f.value ?? '');
        const max = Math.min(P.big ? 48 : 56, boxH * 0.66);
        const size = code
          ? Math.min(max, (r.w - 70) / monoWidth(f.value ?? 'x', 1))
          : f.secret
            ? max
            : fit(f.value ?? 'x', r.w - 80, max, 700);
        const lit = acts.list
          .filter((a) => a.act === 'light' && a.part === `field${i + 1}`)
          .reduce((s, a) => s + bump(t, a.at, 0.6), 0);
        return (
          <div key={i} style={{...place(r)}}>
            <div
              style={{
                position: 'absolute',
                left: 6,
                top: 0,
                height: lab * 1.2,
                display: 'flex',
                alignItems: 'center',
                fontSize: lab,
                fontWeight: 500,
                color: T.sub,
              }}
            >
              {f.label}
            </div>
            <div
              style={{
                position: 'absolute',
                left: 0,
                top: lab * 1.25,
                width: r.w,
                height: boxH,
                boxSizing: 'border-box',
                borderRadius: 20,
                background: T.field,
                border: `4px solid ${focus || lit > 0 ? (d.dark ? T.accent : C.model) : T.line}`,
                boxShadow: lit > 0 ? `0 0 ${50 * lit}px rgba(155,123,255,.8)` : undefined,
                padding: '0 24px',
                display: 'flex',
                alignItems: 'center',
                fontFamily: code ? MONO : SANS,
                fontSize: size,
                fontWeight: 700,
              }}
            >
              <span>{withGold(text)}</span>
              {focus && (
                <Caret t={t} height={size * 1.05} color={T.accent} blink={t > typedEnd(f.value ?? '', 'key', act!)} />
              )}
            </div>
          </div>
        );
      })}
      {d.button && (
        <div
          style={{
            ...place(L.button),
            borderRadius: L.button.h / 2.6,
            background: red ? C.danger : C.violet,
            color: C.paper,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            fontSize: fit(d.button, L.button.w - 60, Math.min(P.big ? 52 : 62, L.button.h * 0.56), 800),
            fontWeight: 800,
            transform: `translateY(${5 * down}px) scale(${1 - 0.03 * down})`,
            boxShadow: down > 0.2 ? 'inset 0 8px 18px rgba(0,0,0,.35)' : '0 10px 22px rgba(14,21,34,.25)',
          }}
        >
          <span>{withGold(d.button)}</span>
        </div>
      )}
      {d.done && done > 0 && (
        <div
          style={{
            ...place(L.card),
            borderRadius: 38,
            background: T.card,
            opacity: clamp(done * 2),
            boxShadow: `inset 0 0 0 5px ${doneBad ? C.danger : C.success}, 0 0 ${70 * bump(t, acts.at('done'), 0.6)}px ${doneBad ? 'rgba(217,67,78,.8)' : 'rgba(60,196,149,.8)'}`,
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            gap: L.card.h * 0.04,
          }}
        >
          <div
            style={{
              width: L.card.h * 0.3,
              height: L.card.h * 0.3,
              borderRadius: '50%',
              background: doneBad ? C.danger : C.success,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              transform: `scale(${lerp(0.4, 1, backOut(done, 2.2))})`,
            }}
          >
            <Icon name={doneBad ? 'cross' : 'check'} size={L.card.h * 0.2} color={C.paper} />
          </div>
          <div
            style={{
              fontSize: fit(d.done.title, L.card.w - 90, P.big ? 68 : 88, 800),
              fontWeight: 800,
              lineHeight: 1.15,
              transform: `translateY(${(1 - easeOut(done)) * 20}px)`,
            }}
          >
            {withGold(d.done.title)}
          </div>
          {d.done.line && (
            <div
              style={{
                fontSize: fit(d.done.line, L.card.w - 90, P.big ? 42 : 52, 500),
                fontWeight: 500,
                color: T.sub,
                lineHeight: 1.15,
              }}
            >
              {withGold(d.done.line)}
            </div>
          )}
        </div>
      )}
    </Window>
  );
};
export const form: ScreenDef<FormData> = marked({
  app: 'form',
  does: 'a form with up to three fields and a button: sign in, order, pay, refund; then a page that says what happened',
  fields: {
    'title!': '"Refund"',
    fields: '1 to 3 of {"label", "value", "secret": true for dots}',
    button: '"Pay again"',
    tone: 'danger: a red button',
    done: 'after `done`: {"title", "line", "tone": good|bad}',
    icon: iconList,
    name: 'the app, default "Shop Assistant"',
    dark: 'true: the second app',
  },
  acts: {
    type: {
      does: 'a field is typed (without a number the last ones, in order)',
      args: {field: 'its number, from 1'},
      types: (d, a, all) => {
        const f = d.fields?.[fieldOf(d, all.list, a)];
        return f?.value ? {text: f.value, kind: 'key'} : null;
      },
    },
    press: {does: 'the button goes down', sound: 'click@-16', args: {}, frames: 8},
    done: {does: 'the page says what happened', sound: 'pop@-18', args: {}, frames: 10},
    light: {does: 'a field glows once', sound: 'glint@-24', args: {'part!': 'field1 ...'}, frames: 14},
    point: {does: 'the mouse goes to a part', args: {'to!': 'field1 ..., button, title'}, frames: 12},
    wake: {does: 'the screen comes on', sound: 'pop@-22', args: {}},
  },
  check: (d) => [
    ...((d.fields?.length ?? 0) > 3 ? ['3 fields at most'] : []),
    ...badIcon(d.icon),
    ...(d.fields ?? []).flatMap((f) => [
      ...((f.value?.length ?? 0) > 30 ? [`"${f.value}" is too long for a field (30 letters)`] : []),
    ]),
    ...(d.title.length > 28 ? [`the title "${d.title}" is too long (28 letters)`] : []),
  ],
  parts,
  line: (d, acts) => {
    const last = acts.list.filter((a) => a.at > -900).pop();
    return last?.act === 'done'
      ? 'done'
      : last?.act === 'press' && d.button
        ? 'button'
        : last?.act === 'type'
          ? `field${fieldOf(d, acts.list, last) + 1}`
          : (nameOf(acts, 'light', 'part') ?? 'all');
  },
  draw,
});
