/** What somebody who listens in sees: signals caught out of the air, line after line of nonsense, and a try to read them that fails. */
import type {ScreenDef} from '../core/types';
import {MONO} from '../ui/fonts';
import {backOut, bump, clamp, frameOf, hash, prog, type Rect} from '../ui/time';
import {board, DARK, fit, Sheet, Status, Text, toneOf, up} from './board';
import {codeOf} from './cipher';

export type ListenData = {app: 'listen'; title?: string; from?: string[]; code?: string};
const lay = (w: number, h: number) => {
  const b = board(w, h);
  const top = b.tall ? 200 : 140;
  const scope: Rect = {x: 40, y: top, w: b.W - 80, h: b.tall ? 170 : 130};
  const rh = b.tall ? 96 : 88;
  const y = scope.y + scope.h + 24;
  const n = Math.min(b.tall ? 6 : 5, Math.floor(((b.tall ? Math.min(b.H - 60, 1020) : b.H - 24) - y) / rh));
  return {
    ...b,
    scope,
    rows: Array.from({length: n}, (_, i): Rect => ({x: 40, y: y + i * rh, w: b.W - 80, h: rh - 12})),
  };
};
const draw: ScreenDef<ListenData>['draw'] = ({t, w, h, data, acts}) => {
  const {W, tall, scope, rows} = lay(w, h);
  const [red, green, amber] = [toneOf('red'), toneOf('green'), toneOf('amber')];
  const at = acts.has('catch') ? acts.at('catch') : -4;
  const every = 0.33;
  const count = t < at ? 0 : Math.floor((t - at) / every) + 1;
  const names = data.from ?? ['phone'];
  const busted = acts.at('busted');
  const over = t >= busted ? acts.get('busted')! : acts.list.filter((a) => a.act === 'fail' && t >= a.at).pop();
  const e = over ? prog(t, over.at, 0.14) : 0;
  const tryAt = acts.at('try');
  const bar = clamp((t - tryAt) / 0.9) * 0.86;
  const loud = 0.3 + 0.7 * (count > 0 ? Math.exp(-5 * ((t - at) % every)) : 0);
  const f = frameOf(t);
  const wave = Array.from({length: Math.floor(scope.w / 8)}, (_, i) => {
    const u = i / (scope.w / 8);
    const env = 0.25 + 0.75 * Math.abs(Math.sin(u * 9 - t * 3.1)) * loud;
    return `${i ? 'L' : 'M'}${scope.x + i * 8} ${scope.y + scope.h / 2 + (hash(i, f) - 0.5) * scope.h * 0.85 * env}`;
  }).join('');
  return (
    <Sheet w={w} h={h} look={DARK} ground="linear-gradient(180deg, #0C1412 0%, #0A0F12 100%)">
      <Status tall={tall} color={DARK.sub} />
      <span
        style={{
          position: 'absolute',
          left: 44,
          top: tall ? 128 : 58,
          width: 30,
          height: 30,
          borderRadius: 15,
          background: red,
          opacity: Math.floor(f / 14) % 2 ? 0.35 : 1,
          boxShadow: `0 0 18px ${red}`,
        }}
      />
      <Text
        x={96}
        y={tall ? 100 : 28}
        size={fit(data.title ?? 'LISTENING', W - 150, 78)}
        text={data.title ?? 'LISTENING'}
        color="#DCEBE4"
      />
      <div
        style={{
          position: 'absolute',
          left: scope.x,
          top: scope.y,
          width: scope.w,
          height: scope.h,
          borderRadius: 18,
          background: '#101C1A',
          boxShadow: 'inset 0 0 0 3px #24403A',
        }}
      />
      <svg width={W} height={scope.y + scope.h} style={{position: 'absolute', left: 0, top: 0}}>
        <path d={wave} fill="none" stroke={green} strokeWidth="5" strokeLinejoin="round" />
      </svg>
      {rows.map((r, i) => {
        // the newest line is the last; older ones move up
        const n =
          count - Math.max(0, rows.length - Math.min(count, rows.length)) >= 0
            ? count <= rows.length
              ? i
              : count - rows.length + i
            : -1;
        if (n < 0 || n >= count) return null;
        const born = at + n * every;
        const p = prog(t, born, 0.1);
        const who = names[n % names.length]!;
        const len = tall ? 11 : 21;
        const code = data.code
          ? data.code
              .repeat(9)
              .slice(n % data.code.length)
              .slice(0, len)
          : codeOf({
              text: String.fromCharCode(
                ...Array.from({length: len}, (_, j) => 97 + Math.floor(hash(n * 41 + j, 8) * 26)),
              ),
            });
        return (
          <div
            key={i}
            style={{
              position: 'absolute',
              left: r.x,
              top: r.y,
              width: r.w,
              height: r.h,
              borderRadius: 14,
              background: n === count - 1 ? '#1B332D' : '#121D1C',
              display: 'flex',
              alignItems: 'center',
              gap: 24,
              padding: '0 22px',
              boxSizing: 'border-box',
              opacity: p,
            }}
          >
            <span
              style={{
                width: tall ? 130 : 200,
                fontSize: fit(who, tall ? 126 : 196, 46, 700),
                fontWeight: 700,
                color: '#8FB5A8',
              }}
            >
              {who}
            </span>
            <span style={{fontFamily: MONO, fontSize: tall ? 48 : 56, fontWeight: 700, color: '#BFE9D8'}}>{code}</span>
          </div>
        );
      })}
      {t >= tryAt &&
        !over &&
        (() => {
          const r = rows[rows.length - 1]!;
          return (
            <div
              style={{
                position: 'absolute',
                left: r.x,
                top: r.y - 10,
                width: r.w,
                height: r.h + 20,
                borderRadius: 18,
                background: '#26210F',
                border: `4px solid ${amber}`,
                boxSizing: 'border-box',
                overflow: 'hidden',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                fontSize: 50,
                fontWeight: 800,
                color: '#FFE3B0',
              }}
            >
              <div
                style={{
                  position: 'absolute',
                  left: 0,
                  top: 0,
                  bottom: 0,
                  width: `${bar * 100}%`,
                  background: `${amber}55`,
                }}
              />
              <span style={{position: 'relative'}}>{String(acts.get('try')!.text ?? 'trying to read ...')}</span>
            </div>
          );
        })()}
      {over &&
        (() => {
          const word = String(over.text ?? (over.act === 'busted' ? 'BUSTED' : 'CANNOT READ'));
          const bh = tall ? 210 : 230;
          const y = rows[0]!.y + (rows[rows.length - 1]!.y + rows[rows.length - 1]!.h - rows[0]!.y - bh) / 2;
          return (
            <>
              <div
                style={{
                  position: 'absolute',
                  left: 0,
                  top: rows[0]!.y - 12,
                  width: W,
                  height: 900,
                  background: 'rgba(8,12,14,.72)',
                  opacity: e,
                }}
              />
              <div
                style={{
                  position: 'absolute',
                  left: 40,
                  top: y,
                  width: W - 80,
                  height: bh,
                  borderRadius: 26,
                  background: red,
                  color: '#FFF4F4',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  fontSize: fit(word, W - 160, tall ? 104 : 168),
                  fontWeight: 800,
                  letterSpacing: 2,
                  opacity: clamp(e * 2),
                  transform: `scale(${1.3 - 0.3 * backOut(e) + 0.05 * bump(t, over.at + 0.12, 0.25)})`,
                  boxShadow: `0 0 ${70 * (0.6 + 0.4 * Math.sin(t * 9))}px ${red}`,
                }}
              >
                {word}
              </div>
            </>
          );
        })()}
    </Sheet>
  );
};
export const listen: ScreenDef<ListenData> = {
  app: 'listen',
  does: 'the screen of somebody who listens in: a noisy signal, lines of nonsense caught from the air; the try to read them fails',
  fields: {
    title: '"LISTENING"',
    from: 'where the lines come from, in turn (["phone", "tablet"])',
    code: 'the nonsense, repeated ("x7#q?"); usual: made up',
  },
  acts: {
    catch: {does: 'the lines start to come, three a second', sound: 'router_blips@-24', args: {}},
    try: {does: 'a bar: trying to read', sound: 'data_whirr@-24', args: {text: '"trying to read ..."'}, frames: 20},
    fail: {does: 'red: it cannot be read', sound: 'wrong_buzz@-18', args: {text: '"CANNOT READ"'}, frames: 12},
    busted: {does: 'red: caught', sound: 'alarm_pulses@-18', args: {text: '"BUSTED"'}, frames: 12},
  },
  line: () => 'rows',
  parts: ({w, h}) => {
    const {k, rows, scope, W, tall} = lay(w, h);
    const last = rows[rows.length - 1]!;
    return {
      rows: up(k, {x: 30, y: rows[0]!.y - 6, w: W - 60, h: last.y + last.h - rows[0]!.y + 12}),
      signal: up(k, scope),
      all: up(k, {x: 24, y: tall ? 96 : 24, w: W - 48, h: last.y + last.h + 10 - (tall ? 96 : 24)}),
    };
  },
  draw,
};
