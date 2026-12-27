/** How two sides get the same key without ever sending it: each keeps a secret, only results cross the wire, both end with one key. */
import type {Acts, ScreenDef} from '../core/types';
import {Card, DIM, HEAD, headTop, KeyMark, onCanvas, Padlock, Page, pageOf} from '../ui/board';
import {MONO} from '../ui/fonts';
import {frameOf, backOut, bump, easeInOut, easeOut, hash, lerp, prog, type Rect} from '../ui/time';
import {C} from '../ui/tokens';

type Side = {name: string; secret: string; result: string};
type KeysData = {
  app: 'keys';
  left: Side;
  right: Side;
  key: string;
  side?: 'left' | 'right';
  title?: string;
  wire?: string;
};
/** One side alone stands on a small laptop of two: larger type. */
const widthOf = (d: KeysData) => (d.side ? 620 : undefined);
const lay = (d: KeysData, W: number, H: number, tall: boolean) => {
  const top = headTop(tall) + HEAD + 14;
  const one = d.side || tall;
  const cw = one ? W - 44 : 372;
  // the foot of a phone is under the caption
  const h = (tall && !d.side ? H * 0.84 : H) - top - 14;
  const col = (s: 'left' | 'right'): Rect =>
    one ? {x: 22, y: top, w: cw, h: d.side ? h : h / 2 - 8} : {x: s === 'left' ? 22 : W - 22 - cw, y: top, w: cw, h};
  if (one && !d.side) return {top, left: col('left'), right: {...col('right'), y: top + h / 2 + 8}};
  return {top, left: col('left'), right: col('right')};
};
/** Rows inside a column: name, secret, what came over the wire, key. One side alone has two large rows: its secret, and under it what the story has reached. */
const rowsOf = (r: Rect, one = false) =>
  one
    ? {name: r.y, secret: r.y + 10, got: r.y + 4 + r.h / 2, key: r.y + 4 + r.h / 2, h: r.h / 2 - 4}
    : {name: r.y + 8, secret: r.y + r.h * 0.22, got: r.y + r.h * 0.48, key: r.y + r.h * 0.74, h: r.h * 0.23};

const rolling = (value: string, t: number) =>
  Array.from(value, (c, i) => (/\d/.test(c) ? String(Math.floor(hash(i, frameOf(t)) * 10)) : c)).join('');
const draw: ScreenDef<KeysData>['draw'] = ({t, w, h, data, acts}) => {
  const {W, H, tall} = pageOf(w, h, widthOf(data));
  const L = lay(data, W, H, tall);
  // what comes later in the story is not there while only the first steps are told
  const later = (act: string, before: string[]) =>
    acts.has(act) ? acts.at(act) : before.some((b) => acts.has(b)) ? Infinity : -1000;
  const [secretAt, sendAt, keyAt] = [
    acts.when('secret'),
    later('swap', ['secret', 'math']),
    later('key', ['secret', 'math', 'swap', 'never']),
  ];
  const fly = acts.get('swap');
  const dur = fly?.until !== undefined ? fly.until - fly.at : 0.6;
  const cross = easeInOut(prog(t, sendAt, dur));
  const landed = t >= sendAt + dur - 0.05;
  const mathAt = acts.has('math') ? acts.at('math') : -1000;
  const math = mathAt < -100 ? 0 : prog(t, mathAt, 0.05) * (1 - prog(t, mathAt + 0.7, 0.1));
  const never = acts.has('never') ? prog(t, acts.at('never'), 0.12) : 0;
  const both = data.side === undefined;
  const column = (s: 'left' | 'right') => {
    const me = data[s];
    const other = data[s === 'left' ? 'right' : 'left'];
    const r = L[s];
    const y = rowsOf(r, !both);
    const secret = easeOut(prog(t, secretAt, 0.16));
    const same = backOut(prog(t, keyAt, 0.3));
    const line = (
      top: number,
      label: string,
      value: string,
      on: number,
      color: string,
      mark: 'lock' | 'in' | 'key',
      big = false,
    ) => (
      <div
        style={{
          position: 'absolute',
          left: r.x + 16,
          top,
          width: r.w - 32,
          height: y.h - 8,
          borderRadius: 16,
          background: big ? `rgba(79,214,164,${0.2 * on})` : '#121C30',
          border: `2px solid ${on > 0.5 ? color : '#26324A'}`,
          boxSizing: 'border-box',
          boxShadow: big && on > 0 ? `0 0 ${30 * on}px rgba(79,214,164,.5)` : undefined,
        }}
      >
        {both ? (
          <div
            style={{
              position: 'absolute',
              left: 18,
              top: 2,
              height: y.h * 0.4,
              display: 'flex',
              alignItems: 'center',
              fontSize: Math.min(30, y.h * 0.34),
              fontWeight: 700,
              color: DIM,
            }}
          >
            {label}
          </div>
        ) : (
          <div
            style={{
              position: 'absolute',
              right: 18,
              top: 0,
              height: y.h - 12,
              display: 'flex',
              alignItems: 'center',
              fontSize: 34,
              fontWeight: 700,
              color: DIM,
            }}
          >
            {label}
          </div>
        )}
        <div
          style={{
            position: 'absolute',
            left: 18,
            top: both ? y.h * 0.34 : 0,
            height: both ? y.h * 0.6 : y.h - 12,
            display: 'flex',
            alignItems: 'center',
            gap: 14,
            opacity: on,
            transform: `scale(${big ? lerp(0.7, 1, on) : 1})`,
            transformOrigin: '0 50%',
          }}
        >
          {mark === 'lock' ? (
            <Padlock size={y.h * 0.4} color={color} />
          ) : mark === 'key' ? (
            <KeyMark size={y.h * 0.52} color={color} />
          ) : null}
          <span
            style={{
              fontFamily: MONO,
              fontSize: Math.min(
                y.h * 0.5,
                (r.w - 32 - 40 - (both ? 0 : 200) - (mark === 'in' ? 0 : y.h * 0.62)) / (0.6 * value.length),
              ),
              fontWeight: 700,
              color,
            }}
          >
            {value}
          </span>
        </div>
      </div>
    );
    const mix = math > 0 && Math.floor(frameOf(t) / 2) % 2 === 0;
    return (
      <>
        <Card
          r={r}
          glow={mix ? 0.5 : both ? 0 : 0.1}
          glowColor="rgba(155,123,255,.5)"
          border={s === 'left' ? '#4A6BA8' : '#7A5FC9'}
        />
        {both && (
          <div
            style={{
              position: 'absolute',
              left: r.x + 20,
              top: y.name,
              height: r.h * 0.2 - 6,
              display: 'flex',
              alignItems: 'center',
              fontSize: Math.min(48, r.h * 0.13, (r.w - 40) / (0.56 * me.name.length)),
              fontWeight: 800,
              color: s === 'left' ? '#7FE6F2' : '#B49CFF',
            }}
          >
            {me.name}
          </div>
        )}
        {line(y.secret, both ? 'own secret, never sent' : 'own secret', me.secret, secret, '#FFC56B', 'lock')}
        {/* the secret stands still; what rolls is the result made of it, which may travel */}
        {(both || t < keyAt) &&
          (landed
            ? line(
                y.got,
                both ? `result from ${other.name.toLowerCase()}` : 'received',
                other.result,
                1,
                '#C6D1E6',
                'in',
              )
            : line(
                y.got,
                mathAt >= 0 && t >= mathAt ? 'own result' : both ? `result from ${other.name.toLowerCase()}` : 'result',
                math > 0 ? rolling(me.result, t) : me.result,
                mathAt >= 0 && t >= mathAt ? 1 : 0,
                '#FFFFFF',
                'in',
              ))}
        {(both || t >= keyAt) && line(y.key, 'the key', data.key, same, '#4FD6A4', 'key', true)}
      </>
    );
  };
  // the results on the wire, one each way
  const wire = both && !tall;
  const flying = cross > 0 && cross < 1;
  const y0 = rowsOf(L.left).got + rowsOf(L.left).h / 2;
  const x0 = L.left.x + L.left.w;
  const x1 = L.right.x;
  const chip = (text: string, x: number, y: number, color: string) => (
    <div
      style={{
        position: 'absolute',
        left: x,
        top: y,
        transform: 'translate(-50%, -50%)',
        padding: '4px 18px',
        borderRadius: 30,
        background: '#0E1522',
        border: `3px solid ${color}`,
        fontFamily: MONO,
        fontSize: 40,
        fontWeight: 700,
        color: '#F2F5FF',
        boxShadow: `0 0 26px ${color}`,
      }}
    >
      {text}
    </div>
  );
  return (
    <Page
      w={w}
      h={h}
      W={widthOf(data)}
      title={data.title ?? (data.side ? data[data.side].name : 'ONE KEY, NEVER SENT')}
      tone="green"
      icon={<KeyMark size={tall ? 48 : 58} color="#4FD6A4" />}
    >
      {data.side !== 'right' && column('left')}
      {data.side !== 'left' && column('right')}
      {wire && (
        <>
          <div
            style={{position: 'absolute', left: x0, top: y0 - 20, width: x1 - x0, height: 3, background: '#3E5683'}}
          />
          <div
            style={{position: 'absolute', left: x0, top: y0 + 20, width: x1 - x0, height: 3, background: '#3E5683'}}
          />
          <div
            style={{
              position: 'absolute',
              left: x0,
              top: y0 - 84,
              width: x1 - x0,
              textAlign: 'center',
              fontSize: 32,
              fontWeight: 700,
              color: DIM,
              lineHeight: 1.1,
            }}
          >
            {data.wire ?? 'internet'}
          </div>
          {never > 0 && (
            <div
              style={{
                position: 'absolute',
                left: (x0 + x1) / 2 - 62,
                top: rowsOf(L.left).key + 2,
                width: 124,
                height: 100,
                opacity: never,
                transform: `scale(${lerp(1.5, 1, easeOut(never))})`,
              }}
            >
              <div style={{position: 'absolute', left: 26, top: 10}}>
                <KeyMark size={72} color="#FF9AA0" />
              </div>
              <svg width={124} height={100} style={{position: 'absolute', left: 0, top: 0}}>
                <path d="M18 88 106 10" stroke={C.danger} strokeWidth="12" strokeLinecap="round" />
              </svg>
            </div>
          )}
        </>
      )}
      {both && flying && !tall && (
        <>
          {chip(data.left.result, lerp(x0 - 150, x1 + 170, cross), y0 - 19, '#7FE6F2')}
          {chip(data.right.result, lerp(x1 + 150, x0 - 170, cross), y0 + 42, '#B49CFF')}
        </>
      )}
      {both && flying && tall && (
        <>
          {chip(
            data.left.result,
            W * 0.3,
            lerp(L.left.y + L.left.h * 0.5, L.right.y + L.right.h * 0.6, cross),
            '#7FE6F2',
          )}
          {chip(
            data.right.result,
            W * 0.7,
            lerp(L.right.y + L.right.h * 0.5, L.left.y + L.left.h * 0.6, cross),
            '#B49CFF',
          )}
        </>
      )}
      {bump(t, keyAt, 0.6) > 0 && (
        <div
          style={{
            position: 'absolute',
            left: 0,
            top: 0,
            width: W,
            height: H,
            background: `rgba(79,214,164,${0.12 * bump(t, keyAt, 0.6)})`,
          }}
        />
      )}
    </Page>
  );
};
const sideCheck = (s: unknown, name: string): string[] =>
  s &&
  typeof s === 'object' &&
  ['name', 'secret', 'result'].every((k) => typeof (s as Record<string, unknown>)[k] === 'string')
    ? []
    : [`"${name}" needs {"name", "secret", "result"}, all texts`];
export const keys: ScreenDef<KeysData> = {
  app: 'keys',
  does: 'two sides make the same key: secrets stay, only results travel. Both on one screen, or one on each of two laptops ("side")',
  fields: {
    'left!': '{"name": "Your phone", "secret": "6", "result": "8"}',
    'right!': 'the same for the other side',
    'key!': 'the key both get ("2F9C")',
    side: '"left" or "right": only this side, for two laptops',
    title: 'the head',
    wire: 'the word over the wire, default "internet"',
  },
  acts: {
    secret: {does: 'both secrets appear', sound: 'lock_clunk@-22', args: {}},
    math: {
      does: 'both sides calculate: each result rolls under its secret, which stands still',
      sound: 'count_tick@-24',
      args: {},
      frames: 20,
    },
    swap: {does: 'the two results cross the wire', sound: 'data_whirr@-20', args: {}, frames: 20},
    never: {does: 'the key on the wire is crossed out', sound: 'wrong_buzz@-22', args: {}},
    key: {does: 'the same key appears on both sides', sound: 'key_jingle@-20 + chime_ok@-20', args: {}, frames: 12},
  },
  check: (d) => [
    ...sideCheck(d.left, 'left'),
    ...sideCheck(d.right, 'right'),
    ...([d.left, d.right].some((s) => (s?.name ?? '').length > 14) ? ["a side's name is longer than 14 letters"] : []),
  ],
  line: (d) => d.side ?? 'both',
  parts: ({w, h, data}) => {
    const {W, H, k, tall} = pageOf(w, h, widthOf(data));
    const L = lay(data, W, H, tall);
    return {
      left: onCanvas(L.left, k),
      right: onCanvas(L.right, k),
      both: onCanvas({x: 10, y: L.top - 6, w: W - 20, h: H - L.top}, k),
      key: onCanvas(
        {
          x: L.left.x,
          y: rowsOf(L.left).key,
          w: (data.side ? L.left.x + L.left.w : L.right.x + L.right.w) - L.left.x,
          h: rowsOf(L.left).h,
        },
        k,
      ),
    };
  },
  draw,
};
