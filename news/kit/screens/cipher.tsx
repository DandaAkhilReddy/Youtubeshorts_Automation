/** A message that is locked: its letters turn to nonsense one by one, the address stays readable; the right key turns them back. */
import type {Acts, ScreenDef} from '../core/types';
import {MONO} from '../ui/fonts';
import {withGold} from '../ui/parts';
import {backOut, bump, easeInOut, frameOf, hash, prog, type Rect} from '../ui/time';
import {board, Card, DARK, fit, KeyIcon, LIGHT, Padlock, Sheet, Status, Text, toneOf, up} from './board';

export type CipherData = {
  app: 'cipher';
  text: string;
  code?: string;
  address?: string;
  title?: string;
  dark?: boolean;
  locked?: boolean;
};
const SIGNS = 'x7#q?K2%v&9zR@m4=Gw+8e';
/** Nonsense of the same length, always the same for the same text. */
export const codeOf = (d: {text: string; code?: string}): string =>
  Array.from(d.text, (c, i) =>
    d.code
      ? (d.code[i % d.code.length] ?? '#')
      : c === '\n'
        ? c
        : SIGNS[Math.floor(hash(i * 13 + c.charCodeAt(0), 5) * SIGNS.length)]!,
  ).join('');
const lay = (d: CipherData, w: number, h: number) => {
  const b = board(w, h);
  const {W, H, tall} = b;
  const y = d.title ? (tall ? 240 : 150) : tall ? 130 : 46;
  const card: Rect = {
    x: tall ? 26 : 60,
    y,
    w: W - (tall ? 52 : 120),
    h: Math.min(tall ? 640 : 999, H - y - (tall ? 90 : 46)),
  };
  const head = d.address ? (tall ? 120 : 126) : 0;
  const side = tall ? 0 : 210;
  const room = card.w - (tall ? 60 : 90) - side;
  const box = card.h - head - (tall ? 210 : 40);
  // whole words on a line, mono, as large as three lines allow
  const size0 = tall ? 92 : 128;
  let size = size0;
  let lines: string[] = [];
  for (; size >= 34; size -= 2) {
    const per = Math.floor(room / (0.6 * size));
    lines = d.text.split(' ').reduce<string[]>((l, word) => {
      const last = l[l.length - 1];
      if (last !== undefined && last.length + 1 + word.length <= per) l[l.length - 1] = `${last} ${word}`;
      else l.push(word);
      return l;
    }, []);
    if (lines.every((l) => l.length <= per) && lines.length * size * 1.25 <= box && lines.length <= (tall ? 4 : 3))
      break;
  }
  return {...b, card, head, side, size, lines, box};
};
/** 0 plain .. 1 locked, for letter i of n. */
const locked = (d: CipherData, acts: Acts, t: number, i: number, n: number): {p: number; busy: boolean} => {
  let [p, busy] = [d.locked || (!acts.has('lock') && acts.has('unlock')) ? 1 : 0, false];
  for (const a of acts.list.filter((x) => x.act === 'lock' || x.act === 'unlock')) {
    const dur = a.until !== undefined ? a.until - a.at : 0.55;
    const at = a.at + 0.1 + (i / n) * dur * 0.8;
    if (t >= at) {
      p = a.act === 'lock' ? 1 : 0;
      busy = t < at + 0.13;
    }
  }
  return {p, busy};
};
const draw: ScreenDef<CipherData>['draw'] = ({t, w, h, data, acts}) => {
  const {W, tall, card, head, side, size, lines} = lay(data, w, h);
  const look = data.dark ? DARK : LIGHT;
  const code = codeOf(data);
  const n = data.text.length;
  let shut = data.locked || (!acts.has('lock') && acts.has('unlock')) ? 1 : 0;
  for (const a of acts.list)
    if (a.act === 'lock') shut += (1 - shut) * easeInOut(prog(t, a.at, 0.25));
    else if (a.act === 'unlock') shut *= 1 - easeInOut(prog(t, a.at, 0.25));
  const no = acts.list.filter((a) => a.act === 'refuse' && t >= a.at).pop();
  const shake = no ? 14 * Math.exp(-7 * (t - no.at)) * Math.sin((t - no.at) * 62) : 0;
  const color = no ? toneOf('red') : shut > 0.5 ? toneOf('violet') : toneOf('green');
  const L = tall ? 150 : 170;
  const lock = tall
    ? {x: card.x + card.w / 2 - L / 2, y: card.y + card.h - 196}
    : {x: card.x + card.w - side + 6, y: card.y + head + (card.h - head - L) / 2 - (no ? 34 : 0)};
  const key = acts.has('unlock')
    ? prog(t, acts.at('unlock') - 0.2, 0.2) * (1 - prog(t, acts.at('unlock') + 0.25, 0.25))
    : 0;
  let k = 0;
  return (
    <Sheet w={w} h={h} look={look}>
      <Status tall={tall} color={look.sub} />
      {data.title && (
        <Text
          x={tall ? W / 2 : 60}
          y={tall ? 122 : 36}
          align={tall ? 'center' : 'left'}
          size={fit(data.title, W - 90, 80)}
          text={data.title}
        />
      )}
      <div style={{position: 'absolute', left: 0, top: 0, transform: `translateX(${shake}px)`}}>
        <Card
          r={card}
          look={look}
          border={shut > 0.5 || no ? color : look.line}
          radius={34}
          style={{boxShadow: `0 14px 34px rgba(14,21,34,.2), 0 0 ${40 * shut}px ${color}44`}}
        />
        {data.address && (
          <div
            style={{
              position: 'absolute',
              left: card.x + 4,
              top: card.y + 4,
              width: card.w - 8,
              height: head - 8,
              borderRadius: '30px 30px 0 0',
              background: look.soft,
              display: 'flex',
              alignItems: 'center',
              gap: 20,
              padding: '0 30px',
              boxSizing: 'border-box',
            }}
          >
            <span style={{fontSize: tall ? 40 : 50, fontWeight: 700, color: look.sub}}>to</span>
            <span
              style={{
                fontSize: fit(data.address, card.w - (tall ? 130 : 150), tall ? 48 : 64, 700),
                fontWeight: 700,
                borderBottom: `${
                  6 *
                  Math.min(
                    1,
                    acts.list.filter((a) => a.act === 'read').reduce((s, a) => s + prog(t, a.at, 0.2), 0),
                  )
                }px solid ${toneOf('green')}`,
              }}
            >
              {withGold(data.address)}
            </span>
          </div>
        )}
        <div
          style={{
            position: 'absolute',
            left: card.x + (tall ? 30 : 48),
            top: card.y + head + (tall ? 30 : (card.h - head - lines.length * size * 1.25) / 2),
            fontFamily: MONO,
            fontWeight: 700,
            fontSize: size,
            lineHeight: 1.25,
          }}
        >
          {lines.map((l, r) => {
            const cells = Array.from(l, (c) => ({c, i: k++}));
            k += 1; // the space at the break
            const plain = cells.every(({i}) => {
              const s = locked(data, acts, t, i, n);
              return s.p === 0 && !s.busy;
            });
            return (
              <div key={r} style={{height: size * 1.25}}>
                {plain
                  ? withGold(l)
                  : cells.map(({c, i}) => {
                      const s = locked(data, acts, t, i, n);
                      const show = s.busy ? SIGNS[Math.floor(hash(i, frameOf(t)) * SIGNS.length)] : s.p ? code[i] : c;
                      return (
                        <span
                          key={i}
                          style={{
                            display: 'inline-block',
                            width: '0.6em',
                            textAlign: 'center',
                            color: s.p || s.busy ? color : look.ink,
                          }}
                        >
                          {show}
                        </span>
                      );
                    })}
              </div>
            );
          })}
        </div>
        <div
          style={{
            position: 'absolute',
            left: lock.x,
            top: lock.y,
            transform: `scale(${1 + 0.16 * acts.list.filter((a) => a.act === 'lock' || a.act === 'unlock' || a.act === 'refuse').reduce((s, a) => s + bump(t, a.at + 0.1, 0.25), 0)})`,
          }}
        >
          <Padlock size={L} color={color} open={1 - shut} />
        </div>
        {key > 0 && (
          <div style={{position: 'absolute', left: lock.x - 150 + 60 * key, top: lock.y + 34, opacity: key}}>
            <KeyIcon size={120} color={toneOf('green')} />
          </div>
        )}
        {no &&
          (() => {
            const s = String(no.text ?? 'no key');
            return (
              <Text
                x={lock.x + L / 2}
                y={tall ? lock.y - 74 : lock.y + L + 12}
                align="center"
                size={fit(s, tall ? 400 : side + 20, 62)}
                color={color}
                text={s}
                style={{scale: String(backOut(prog(t, no.at, 0.2)))}}
              />
            );
          })()}
      </div>
    </Sheet>
  );
};
export const cipher: ScreenDef<CipherData> = {
  app: 'cipher',
  does: 'a message that gets locked (encryption): letters turn to nonsense, the address stays readable, the key turns them back',
  fields: {
    'text!': 'the message, up to about 40 letters',
    code: 'its nonsense, repeated to the length ("x7#q?"); usual: made up',
    address: 'who it goes to; stays readable',
    title: 'over it',
    dark: 'true: for a monitor in a dark hall',
    locked: 'true: locked from the start (a shot that only has "unlock" begins locked too)',
  },
  acts: {
    lock: {
      does: 'the padlock closes, letter after letter turns to nonsense; "until" the last',
      sound: 'lock_clunk@-18 + data_whirr@-24',
      args: {},
      frames: 22,
    },
    unlock: {
      does: 'the key comes, the letters turn back',
      sound: 'key_jingle@-20 + chime_ok@-22',
      args: {},
      frames: 22,
    },
    refuse: {
      does: 'somebody without the key: it shakes and stays locked',
      sound: 'lock_rattle@-18',
      args: {text: 'a word under the padlock ("no key")'},
      frames: 12,
    },
    read: {does: 'the address is underlined: routers can read it', sound: 'scan_short@-24', args: {}},
  },
  check: (d) => (d.text.length > 48 ? [`"${d.text}" is too long to be read locked (48 letters)`] : []),
  line: () => 'card',
  parts: ({w, h, data}) => {
    const {k, card, head, W, tall} = lay(data, w, h);
    const y0 = data.title ? (tall ? 112 : 30) : card.y;
    return {
      card: up(k, card),
      text: up(k, {x: card.x, y: card.y + head, w: card.w, h: card.h - head}),
      ...(head ? {address: up(k, {x: card.x, y: card.y, w: card.w, h: head})} : {}),
      all: up(k, {x: 14, y: y0, w: W - 28, h: card.y + card.h - y0}),
    };
  },
  draw,
};
