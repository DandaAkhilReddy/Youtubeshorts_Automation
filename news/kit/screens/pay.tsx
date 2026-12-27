/** One request on a phone with one large button: pay, refund, order. It is pressed, it waits, and it is done, or the answer never comes. */
import type {Acts, ScreenDef} from '../core/types';
import {MONO} from '../ui/fonts';
import {CheckIcon, CrossIcon} from '../ui/icons';
import {withGold} from '../ui/parts';
import {backOut, bump, clamp, frameOf, prog, type Rect} from '../ui/time';
import {C} from '../ui/tokens';
import {block, board, DARK, fit, LIGHT, Sheet, Status, Text, toneOf, up} from './board';
import {marked} from './mark';

export type PayData = {
  app: 'pay';
  title: string;
  amount?: string;
  note?: string;
  button: string;
  id?: string;
  busy?: string;
  dark?: boolean;
  count?: number;
};
const lay = (w: number, h: number) => {
  const b = board(w, h);
  const button: Rect = b.tall
    ? {x: 40, y: b.H * 0.665 - 66, w: b.W - 80, h: 140}
    : {x: b.W / 2 + 30, y: b.H * 0.56, w: b.W / 2 - 90, h: 150};
  return {...b, button};
};
/** The last thing that happened to the request. */
const state = (acts: Acts, t: number) => {
  const a = acts.list.filter((x) => ['press', 'wait', 'done', 'fail', 'again'].includes(x.act) && t >= x.at).pop();
  return a ? {act: a.act, at: a.at, text: a.text === undefined ? undefined : String(a.text)} : null;
};
const draw: ScreenDef<PayData>['draw'] = ({t, w, h, data, acts}) => {
  const {W, H, tall, button: b} = lay(w, h);
  const look = data.dark ? DARK : LIGHT;
  const s = state(acts, t);
  const pressed = acts.list.filter((a) => a.act === 'press' && t >= a.at).length;
  const press = acts.list.filter((a) => a.act === 'press').reduce((n, a) => n + bump(t, a.at - 0.03, 0.22), 0);
  const waits =
    s && (s.act === 'wait' || (s.act === 'press' && acts.list.some((a) => a.at > s.at || a.act === 'wait')));
  const [ok, bad] = [s?.act === 'done', s?.act === 'fail'];
  const e = s ? prog(t, s.at, 0.18) : 0;
  const title = block(data.title, tall ? W - 90 : W / 2 - 100, tall ? 180 : 230, tall ? 84 : 104, 2);
  const left = tall ? W / 2 : 70;
  const align = tall ? ('center' as const) : ('left' as const);
  const color = ok ? toneOf('green') : bad ? toneOf('red') : C.violet;
  const tilt = bad ? 10 * Math.exp(-8 * (t - s!.at)) * Math.sin((t - s!.at) * 60) : 0;
  const word = ok
    ? (s!.text ?? 'Done')
    : bad
      ? (s!.text ?? 'timeout')
      : waits
        ? (s!.text ?? data.busy ?? 'Waiting ...')
        : data.button;
  const icon = ok || bad || waits;
  return (
    <Sheet w={w} h={h} look={look}>
      <Status tall={tall} color={look.sub} />
      <Text x={left} y={tall ? 190 : H / 2 - 210} align={align} size={title.size} text={title.lines} />
      {data.amount && (
        <Text
          x={left}
          y={tall ? 390 : H / 2 + 10}
          align={align}
          size={fit(data.amount, tall ? W - 80 : W / 2 - 100, 128)}
          text={data.amount}
          color={ok ? toneOf('green') : look.ink}
        />
      )}
      {data.note && (
        <Text
          x={left}
          y={tall ? 556 : H / 2 + 160}
          align={align}
          size={fit(data.note, tall ? W - 80 : W / 2 - 100, 48, 700)}
          weight={700}
          color={look.sub}
          text={data.note}
        />
      )}
      {data.id &&
        (() => {
          const p = prog(t, acts.when('id'), 0.18);
          return (
            p > 0 && (
              <div
                style={{
                  position: 'absolute',
                  left: tall ? W / 2 : b.x + b.w / 2,
                  top: b.y - 116,
                  transform: `translateX(-50%) scale(${backOut(p) * (1 + 0.12 * bump(t, acts.at('id'), 0.35))})`,
                  background: '#FFF4D6',
                  border: `4px dashed ${toneOf('amber')}`,
                  borderRadius: 18,
                  padding: '2px 26px',
                  color: '#5A3B05',
                  fontFamily: MONO,
                  fontSize: 60,
                  fontWeight: 700,
                }}
              >
                {data.id}
              </div>
            )
          );
        })()}
      <div
        style={{
          position: 'absolute',
          left: b.x,
          top: b.y,
          width: b.w,
          height: b.h,
          borderRadius: b.h / 2,
          background: waits ? '#3A4560' : color,
          color: C.paper,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          gap: 18,
          fontSize: fit(word, b.w - (icon ? 170 : 90), 72),
          fontWeight: 800,
          transform: `translateX(${tilt}px) scale(${(1 - 0.06 * press) * (1 + 0.05 * (ok || bad ? bump(t, s!.at, 0.3) : 0))})`,
          boxShadow: press > 0.3 ? 'inset 0 8px 18px rgba(0,0,0,.35)' : `0 14px 30px ${color}55`,
        }}
      >
        {waits && (
          <svg
            width="62"
            height="62"
            viewBox="0 0 62 62"
            style={{transform: `rotate(${(frameOf(t) * 12) % 360}deg)`, flex: 'none'}}
          >
            <circle cx="31" cy="31" r="24" fill="none" stroke="rgba(255,255,255,.25)" strokeWidth="8" />
            <path d="M31 7a24 24 0 0 1 24 24" fill="none" stroke={C.paper} strokeWidth="8" strokeLinecap="round" />
          </svg>
        )}
        {ok && <CheckIcon size={64} style={{transform: `scale(${backOut(e)})`}} />}
        {bad && <CrossIcon size={60} style={{transform: `scale(${backOut(e)})`}} />}
        {withGold(word)}
      </div>
      {pressed > 1 && (
        <Text
          x={b.x + b.w / 2}
          y={b.y + b.h + 24}
          align="center"
          size={62}
          color={toneOf('red')}
          text={`sent ${pressed} times`}
          style={{opacity: clamp(prog(t, acts.at('press', pressed - 1) + 0.1, 0.15))}}
        />
      )}
    </Sheet>
  );
};
export const pay: ScreenDef<PayData> = marked({
  app: 'pay',
  does: 'one request with one large button: pay, refund, order; it waits, is done, or runs into a timeout',
  fields: {
    'title!': 'what it is about ("Refund the scarf?")',
    amount: 'large ("$24")',
    note: 'a small line',
    'button!': 'the word on the button ("Yes, refund")',
    id: 'a tag over the button ("ID r7")',
    busy: 'on the button while it waits ("Waiting ...")',
    dark: 'true: a dark app',
  },
  acts: {
    press: {does: 'the button is pressed; a second press says "sent 2 times"', sound: 'tap@-16', args: {}, frames: 8},
    wait: {does: 'it waits: a wheel turns', args: {text: 'on the button instead of "Waiting ..."'}},
    done: {does: 'green with a check mark', sound: 'chime_ok@-18', args: {text: '("Refunded")'}, frames: 10},
    fail: {does: 'red with a cross', sound: 'wrong_buzz@-19', args: {text: '("timeout", "no reply")'}, frames: 10},
    id: {does: 'the tag appears', sound: 'tag_tick@-20', args: {}, frames: 8},
  },
  line: () => 'card',
  parts: ({w, h, data}) => {
    const {button: b, W, H, k, tall} = lay(w, h);
    return {
      button: up(k, {x: b.x, y: b.y - (data.id ? 120 : 0), w: b.w, h: b.h + (data.id ? 120 : 0)}),
      key: up(k, b),
      card: up(
        k,
        tall ? {x: 22, y: 180, w: W - 44, h: b.y + b.h + 20 - 180} : {x: 50, y: H / 2 - 230, w: W - 90, h: 460},
      ),
    };
  },
  draw,
});
