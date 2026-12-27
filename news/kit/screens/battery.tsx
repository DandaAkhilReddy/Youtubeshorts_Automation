/** A phone's battery: nearly empty, then plugged in. The oldest way to say "it works now". */
import type {ScreenDef} from '../core/types';
import {bump, easeOut, frameOf, lerp, prog} from '../ui/time';
import {board, DARK, fit, Sheet, up} from './board';

export type BatteryData = {app: 'battery'; low?: string; word?: string};
const place = (w: number, h: number) => {
  const b = board(w, h);
  return {...b, y: b.H / 2 - 40};
};
export const battery: ScreenDef<BatteryData> = {
  app: 'battery',
  does: "a phone's battery on a black screen: nearly empty and red, then green and charging",
  fields: {low: 'the red number while it is empty ("2%")', word: 'under it once it charges ("charging")'},
  acts: {
    wake: {does: 'the dark phone lights up', sound: 'pop@-22', args: {}},
    charge: {does: 'it is plugged in: green, it fills', sound: 'chime_ok@-21', args: {}, frames: 8},
    pulse: {does: 'the green light swells once', sound: 'glint@-24', args: {}},
  },
  parts: ({w, h}) => {
    const {W, H, k, y} = place(w, h);
    return {battery: up(k, {x: W / 2 - 200, y: y - 150, w: 400, h: 330}), all: up(k, {x: 0, y: 0, w: W, h: H})};
  },
  line: () => 'battery',
  draw: ({t, w, h, data, acts}) => {
    const {W, H, y} = place(w, h);
    const lit = prog(t, acts.when('wake'), 0.1);
    const at = acts.when('charge');
    const on = t >= at;
    const p = easeOut(prog(t, at, 0.12));
    const pulse = bump(t, acts.at('pulse'), 0.6);
    const color = on ? '#3CC495' : '#F0525C';
    const word = on ? (data.word ?? 'charging') : (data.low ?? '2%');
    const level = on ? 0.1 + (0.22 * ((((frameOf(t) - frameOf(Math.max(at, 0))) % 30) + 30) % 30)) / 30 : 0.08;
    const size = fit(word, W - 90, on ? 116 : 200);
    return (
      <Sheet w={w} h={h} look={DARK} ground="#0C1017">
        <div
          style={{
            position: 'absolute',
            left: 0,
            top: 0,
            width: W,
            height: H,
            opacity: lit,
            background: on
              ? `radial-gradient(circle at 50% 50%, rgba(60,196,149,${0.3 * p + 0.35 * pulse}) 0%, transparent 65%)`
              : undefined,
          }}
        >
          <svg
            width={400}
            height={190}
            style={{
              position: 'absolute',
              left: W / 2 - 200,
              top: y - 160,
              overflow: 'visible',
              transform: `scale(${1 + 0.06 * pulse + 0.1 * bump(t, at, 0.3)})`,
              transformOrigin: '50% 50%',
            }}
          >
            <rect x={9} y={9} width={346} height={172} rx={40} fill="none" stroke="#E8EEF8" strokeWidth={16} />
            <rect x={368} y={62} width={20} height={66} rx={10} fill="#E8EEF8" />
            <rect x={34} y={34} width={lerp(20, 296, level)} height={122} rx={20} fill={color} />
          </svg>
          <div
            style={{
              position: 'absolute',
              left: 0,
              top: y + 50,
              width: W,
              textAlign: 'center',
              fontSize: size,
              fontWeight: 800,
              lineHeight: 1.1,
              color,
            }}
          >
            {word}
          </div>
        </div>
      </Sheet>
    );
  },
};
