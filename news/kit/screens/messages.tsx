/**
 * A phone's messages, 590 px wide: the lock screen with a new message, then the chat. "them" is who the phone's presenter
 * writes with, "me" the presenter of the phone. The keyboard is there only under typing thumbs.
 */
import type {CSSProperties} from 'react';
import {PAST, typed} from '../core/acts';
import {clockParts, splitGold} from '../core/look';
import type {Acts, ScreenDef} from '../core/types';
import {SANS} from '../ui/fonts';
import {ArrowUp, BackChevron, StatusGlyphs} from '../ui/icons';
import {Caret, Dots, Gold, withGold} from '../ui/parts';
import {anekWidth, exactText} from '../ui/text';
import {backOut, bump, clamp, easeOut, lerp, prog, type Rect} from '../ui/time';
import {C} from '../ui/tokens';
import {marked} from './mark';

type Talk = {me: string} | {them: string};
export type MessagesData = {app: 'messages'; who: string; color?: string; talk: Talk[]; keyboard?: boolean};
const W = 590;
const TOP = 214;
export const KB = 392;
const textOf = (m: Talk) => ('me' in m ? m.me : m.them);
const mine = (m: Talk) => 'me' in m;
const width = (s: string, size: number) =>
  splitGold(s).reduce((w, p, i) => w + anekWidth(p, size, 700) + (i % 2 ? 0.3 * size : 0), 0);
/** A bubble's lines and type: large when it is short, two or three lines when it is not. */
const bubbleOf = (text: string) => {
  const room = W - 48 - 56 - 26;
  const one = Math.min(60, (room / width(text, 100)) * 100);
  if (one >= 44) return {size: one, lines: [text]};
  const size = 46;
  const lines = text.split(' ').reduce<string[]>((l, w) => {
    const last = l[l.length - 1];
    if (last !== undefined && width(`${last} ${w}`, size) <= room) l[l.length - 1] = `${last} ${w}`;
    else l.push(w);
    return l;
  }, []);
  return {size, lines};
};
const layout = (d: MessagesData) => {
  let y = TOP + ((d as {mark?: string}).mark ? 58 : 34); // room under the small grey word
  return d.talk.map((m, i) => {
    const b = bubbleOf(textOf(m));
    const h = b.lines.length * b.size * 1.22 + b.size * 0.68;
    const w = Math.max(...b.lines.map((l) => width(l, b.size))) + 56;
    const r: Rect = {x: mine(m) ? W - 24 - w : 24, y, w, h};
    y += h + (d.talk[i + 1] && mine(d.talk[i + 1]!) === mine(m) ? 14 : 26);
    return {m, i, b, r};
  });
};
/** When message i is there: `send` brings the last of mine, `reply` the last of theirs, in order. */
const when = (d: MessagesData, acts: Acts, i: number): number => {
  const m = d.talk[i]!;
  const same = d.talk
    .map((x, k) => ({x, k}))
    .filter(({x}) => mine(x) === mine(m))
    .map(({k}) => k);
  // typed and not sent in this shot: it is only in the box
  if (mine(m) && acts.has('type') && !acts.has('send')) return i === same[same.length - 1] ? Infinity : PAST;
  const acted = acts.list.filter((a) => a.act === (mine(m) ? 'send' : 'reply'));
  return acted[same.indexOf(i) - (same.length - acted.length)]?.at ?? PAST;
};
const draft = (d: MessagesData) => {
  const m = d.talk.filter(mine).pop();
  return m ? textOf(m) : '';
};

const Status = ({color}: {color: string}) => (
  <>
    <div style={{position: 'absolute', left: 44, top: 22, fontSize: 34, fontWeight: 700, color}}>{clockParts()[1]}</div>
    <div style={{position: 'absolute', right: 40, top: 28}}>
      <StatusGlyphs color={color} />
    </div>
  </>
);
/** A plain keyboard, so thumbs rest on keys. */
export const Keyboard = ({H}: {H: number}) => (
  <div style={{position: 'absolute', left: 0, top: H - KB, width: W, height: KB, background: '#CDD4E0'}}>
    {['qwertyuiop', 'asdfghjkl', 'zxcvbnm'].map((row, r) => (
      <div
        key={row}
        style={{
          position: 'absolute',
          left: 0,
          top: 16 + r * 88,
          width: W,
          display: 'flex',
          justifyContent: 'center',
          gap: 9,
        }}
      >
        {Array.from(row, (k) => (
          <span
            key={k}
            style={{
              width: 47,
              height: 74,
              borderRadius: 9,
              background: C.field,
              boxShadow: '0 2px 0 #9AA5B8',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              fontSize: 36,
              fontWeight: 500,
            }}
          >
            {k}
          </span>
        ))}
      </div>
    ))}
    <span
      style={{
        position: 'absolute',
        left: 130,
        top: 16 + 3 * 88,
        width: 330,
        height: 74,
        borderRadius: 9,
        background: C.field,
        boxShadow: '0 2px 0 #9AA5B8',
      }}
    />
  </div>
);

const draw: ScreenDef<MessagesData>['draw'] = ({t, w, h, data, acts}) => {
  const out = w / W;
  const H = h / out;
  const [date, time] = clockParts();
  const all = layout(data);
  const last = data.talk[data.talk.length - 1]!;
  const locked = acts.has('open') && t < acts.at('open');
  const box = (body: React.ReactNode, ground: string, opacity = 1) => (
    <div style={{position: 'relative', width: w, height: h, overflow: 'hidden', background: C.off}}>
      <div
        style={{
          position: 'absolute',
          left: 0,
          top: 0,
          width: W,
          height: H,
          transform: `scale(${out})`,
          transformOrigin: '0 0',
          background: ground,
          fontFamily: SANS,
          color: C.ink,
          whiteSpace: 'pre',
          opacity,
        }}
      >
        {body}
      </div>
    </div>
  );
  if (acts.has('wake') && t < acts.at('wake')) return box(null, C.off);
  if (locked) {
    const p = easeOut(prog(t, acts.has('wake') ? acts.at('wake') : 0, 0.14));
    const text = textOf(last);
    const size = Math.min(52, ((W - 36 - 52) / width(text, 100)) * 100);
    return box(
      <>
        <Status color={C.monitorText} />
        <div
          style={{
            position: 'absolute',
            left: 0,
            top: 350,
            width: W,
            textAlign: 'center',
            color: C.paper,
            fontSize: 176,
            fontWeight: 700,
            lineHeight: 1,
          }}
        >
          {time}
        </div>
        <div
          style={{
            position: 'absolute',
            left: 0,
            top: 540,
            width: W,
            textAlign: 'center',
            color: C.monitorText,
            fontSize: 48,
            fontWeight: 500,
          }}
        >
          {date}
        </div>
        <div
          style={{
            position: 'absolute',
            left: 18,
            top: lerp(-190, 84, p),
            width: W - 36,
            height: 176,
            boxSizing: 'border-box',
            borderRadius: 38,
            background: C.card,
            padding: '18px 26px',
            boxShadow: '0 16px 36px rgba(0,0,0,.45)',
          }}
        >
          <div style={{fontSize: 38, fontWeight: 700, lineHeight: '56px'}}>{data.who} · new message</div>
          <div style={{fontSize: size, fontWeight: 500, lineHeight: '78px'}}>{withGold(text)}</div>
        </div>
      </>,
      'linear-gradient(170deg, #1B2742 0%, #101728 55%, #0C1120 100%)',
    );
  }
  const type = acts.get('type');
  const sent = acts.at('send');
  const text = type && t < sent ? typed(t, draft(data), 'phone', type) : '';
  const composer = data.keyboard ? H - KB - 116 : H - 130;
  const read = acts.get('read');
  return box(
    <>
      <Status color={C.ink} />
      <div
        style={{
          position: 'absolute',
          left: 0,
          top: 78,
          width: W,
          height: 116,
          background: C.card,
          borderBottom: `2px solid ${C.line}`,
          boxSizing: 'border-box',
        }}
      >
        <div style={{position: 'absolute', left: 16, top: 33}}>
          <BackChevron size={48} color={C.violet} />
        </div>
        <div
          style={{
            position: 'absolute',
            left: 80,
            top: 17,
            width: 82,
            height: 82,
            borderRadius: 41,
            background: data.color ?? '#5B6B8F',
            color: C.paper,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            fontSize: 44,
            fontWeight: 700,
          }}
        >
          {data.who[0]}
        </div>
        <div
          style={{
            position: 'absolute',
            left: 180,
            top: 0,
            height: 114,
            display: 'flex',
            alignItems: 'center',
            fontSize: Math.min(50, ((W - 200) / width(data.who, 100)) * 100),
            fontWeight: 700,
          }}
        >
          {data.who}
        </div>
      </div>
      {all.map(({m, i, b, r}) => {
        const p = prog(t, when(data, acts, i), 0.16);
        if (p <= 0) return null;
        const me = mine(m);
        const reading = read && !me && i === data.talk.length - 1;
        const words = b.lines.join(' ').split(' ').length;
        const pace = read ? (read.until !== undefined ? (read.until - read.at) / Math.max(1, words - 1) : 0.17) : 0;
        let n = 0;
        return (
          <div
            key={i}
            style={{
              position: 'absolute',
              left: r.x,
              top: r.y,
              width: r.w,
              height: r.h,
              boxSizing: 'border-box',
              padding: '0 28px',
              display: 'flex',
              flexDirection: 'column',
              justifyContent: 'center',
              fontSize: b.size,
              fontWeight: 700,
              lineHeight: 1.22,
              borderRadius: me ? '36px 36px 10px 36px' : '10px 36px 36px 36px',
              background: me ? C.violet : C.card,
              color: me ? C.paper : C.ink,
              boxShadow: '0 8px 20px rgba(24,32,46,.12)',
              opacity: clamp(p * 2),
              transform: `translateY(${(1 - backOut(p)) * 60}px) scale(${lerp(0.8, 1, backOut(p))})`,
              transformOrigin: me ? '100% 100%' : '0 100%',
              ...exactText,
            }}
          >
            {b.lines.map((l, k) => (
              <div key={k}>
                {reading
                  ? l.split(' ').map((word, j) => {
                      const at = read.at + n++ * pace;
                      const said = t >= at;
                      const color = said ? C.ink : C.unspoken;
                      const parts = splitGold(word);
                      return (
                        <span
                          key={j}
                          style={{
                            display: 'inline-block',
                            color,
                            marginRight: j < l.split(' ').length - 1 ? b.size * 0.2 : 0,
                            transform: `scale(${1 + 0.08 * bump(t, at, 0.26)})`,
                            transformOrigin: '50% 70%',
                          }}
                        >
                          {parts.map((q, x) =>
                            x % 2 ? (
                              <Gold key={x} style={said ? undefined : {background: 'transparent', color}}>
                                {q}
                              </Gold>
                            ) : (
                              q
                            ),
                          )}
                        </span>
                      );
                    })
                  : withGold(l)}
              </div>
            ))}
          </div>
        );
      })}
      {acts.has('think') &&
        t >= acts.at('think') &&
        t < acts.at('reply') &&
        (() => {
          const waits = all.find(({m, i}) => !mine(m) && when(data, acts, i) > t);
          return waits ? (
            <div
              style={{
                position: 'absolute',
                left: 24,
                top: waits.r.y,
                width: 160,
                height: 92,
                borderRadius: '10px 36px 36px 36px',
                background: C.card,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                boxShadow: '0 8px 20px rgba(24,32,46,.12)',
              }}
            >
              <Dots t={t} size={20} />
            </div>
          ) : null;
        })()}
      {(() => {
        const l = all[all.length - 1]!;
        return when(data, acts, l.i) <= t && !data.keyboard ? (
          <div
            style={{
              position: 'absolute',
              top: l.r.y + l.r.h + 12,
              ...(mine(l.m) ? {right: 40} : {left: 42}),
              fontSize: 32,
              fontWeight: 500,
              color: C.sub,
            }}
          >
            {time}
          </div>
        ) : null;
      })()}
      <div
        style={{
          position: 'absolute',
          left: 0,
          top: composer,
          width: W,
          height: 116,
          background: C.card,
          borderTop: `2px solid ${C.line}`,
          boxSizing: 'border-box',
        }}
      >
        <div
          style={
            {
              position: 'absolute',
              left: 20,
              top: 15,
              width: 456,
              height: 84,
              borderRadius: 42,
              background: C.field,
              border: `3px solid ${text ? C.model : C.line}`,
              boxSizing: 'border-box',
              display: 'flex',
              alignItems: 'center',
              justifyContent: text && width(text, 46) > 380 ? 'flex-end' : 'flex-start',
              padding: '0 26px',
              overflow: 'hidden',
              fontSize: 46,
              fontWeight: 500,
              color: text ? C.ink : C.faint,
            } as CSSProperties
          }
        >
          <span style={exactText}>{text ? withGold(text) : 'Message'}</span>
          {text && <Caret t={t} height={52} />}
        </div>
        <div
          style={{
            position: 'absolute',
            left: 488,
            top: 15,
            width: 84,
            height: 84,
            borderRadius: 42,
            background: C.violet,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            transform: `scale(${1 - 0.14 * bump(t, sent - 0.03, 0.2)})`,
          }}
        >
          <ArrowUp size={48} color={C.paper} />
        </div>
      </div>
      {data.keyboard && <Keyboard H={H} />}
    </>,
    C.ground,
  );
};

export const messages: ScreenDef<MessagesData> = marked(
  {
    app: 'messages',
    does: 'a chat on a phone, with its lock screen',
    fields: {
      'who!': "the name at the top: who the phone's presenter writes with",
      'talk!': 'messages in order, each {"me": text} (from this phone) or {"them": text}',
      color: 'colour of the round initial',
      keyboard: 'true: the keyboard is open (photographs with thumbs)',
    },
    acts: {
      wake: {does: 'the dark phone lights up', args: {}},
      open: {does: 'until now the lock screen with the last message; now the chat', args: {}},
      type: {
        does: 'my last message is typed into the box; "send" sends it',
        args: {from: 'letters that are there already when it begins'},
        types: (d) => ({text: draft(d), kind: 'phone'}),
      },
      send: {does: 'my message goes up', sound: 'bubble@-22', args: {}},
      think: {does: 'three dots: they are writing', args: {}},
      reply: {does: 'their message comes', sound: 'message_ding@-18', args: {}},
      read: {
        does: 'the words of their last message darken one after the other, as they are said; "until" the last',
        args: {},
        frames: 18,
      },
    },
    check: (d) => {
      if (!Array.isArray(d.talk) || !d.talk.length || d.talk.some((m) => typeof textOf(m) !== 'string'))
        return ['"talk" is a list of {"me": text} or {"them": text}'];
      const out = d.talk
        .filter((m) => bubbleOf(textOf(m)).lines.length > 3)
        .map((m) => `the message "${textOf(m)}" needs more than 3 lines (about 55 letters)`);
      const l = layout(d);
      const end = l[l.length - 1]!.r;
      if (end.y + end.h > (d.keyboard ? 700 : 1040))
        out.push(
          `too much talk for one phone screen${d.keyboard ? ' with a keyboard' : ''}: take fewer or shorter messages`,
        );
      return out;
    },
    line: (d) => `m${d.talk.length}`,
    parts: ({w, h, data, acts}) => {
      const k = w / W;
      const up = (r: Rect): Rect => ({x: r.x * k, y: r.y * k, w: r.w * k, h: r.h * k});
      const H = h / k;
      const all = layout(data);
      const l = all[all.length - 1]!.r;
      return {
        ...Object.fromEntries(all.map(({r, i}) => [`m${i + 1}`, up(r)])),
        last: up(l),
        banner: up({x: 18, y: 84, w: W - 36, h: 176}),
        talk: up({x: 14, y: TOP, w: W - 28, h: l.y + l.h - TOP + 10}),
        top: up({x: 0, y: 0, w: W, h: acts.has('open') ? 620 : l.y + l.h + 60}),
        send: up({x: 488, y: (data.keyboard ? H - KB - 116 : H - 130) + 15, w: 84, h: 84}),
        box: up({x: 20, y: (data.keyboard ? H - KB - 116 : H - 130) + 15, w: 552, h: 84}),
      };
    },
    draw,
  },
  (p, H) => (p.acts.has('open') && p.t < p.acts.at('open') ? {y: H - 60, middle: true} : {y: 222, middle: true}),
);
