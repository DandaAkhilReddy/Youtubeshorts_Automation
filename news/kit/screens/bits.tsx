/** What a message is made of: letters become numbers become bits. Or words become lists of numbers that are multiplied. */
import type {Acts, ScreenDef} from '../core/types';
import {MONO} from '../ui/fonts';
import {backOut, bump, clamp, easeInOut, easeOut, frameOf, hash, lerp, prog, type Rect} from '../ui/time';
import {board, comes, DARK, fit, LIGHT, Sheet, Status, Text, toneOf, up} from './board';
import {marked} from './mark';

export type BitsData = {app: 'bits'; text?: string; words?: string[]; title?: string; dark?: boolean};
type Col = {top: string; mid: string; low: string};
const colsOf = (d: BitsData): Col[] =>
  Array.from(d.text ?? '').map((c) => ({
    top: c === ' ' ? 'space' : c,
    mid: String(c.charCodeAt(0)),
    low: c.charCodeAt(0).toString(2).padStart(8, '0'),
  }));
/** Numbers of a word: made up, always the same for the same word. */
const value = (word: string, row: number, turn = 0) => {
  const s = Array.from(word).reduce((a, c) => a * 31 + c.charCodeAt(0), 7) % 99991;
  const v = hash(s + row * 17, turn) * 1.98 - 0.99;
  return `${v < 0 ? '-' : ' '}${Math.abs(v).toFixed(2)}`;
};
const flick = (s: string, t: number, at: number, seed: number) =>
  t < at + 0.24
    ? Array.from(s, (_, i) => String(Math.floor(hash(seed * 31 + i, frameOf(t)) * (s.length > 4 ? 2 : 10)))).join('')
    : s;
const grid = (d: BitsData, w: number, h: number) => {
  const b = board(w, h);
  const top = d.title ? (b.tall ? 230 : 150) : b.tall ? 120 : 44;
  const foot = b.tall ? Math.min(b.H - 40, 1030) : b.H - 40;
  return {...b, top, foot, x: b.tall ? 26 : 50};
};
const draw: ScreenDef<BitsData>['draw'] = ({t, w, h, data, acts}) => {
  const {W, tall, top, foot, x} = grid(data, w, h);
  const look = data.dark ? DARK : LIGHT;
  const title = data.title && (
    <Text
      x={tall ? W / 2 : 50}
      y={tall ? 118 : 36}
      align={tall ? 'center' : 'left'}
      size={fit(data.title, W - 90, 80)}
      text={data.title}
    />
  );
  const [violet, cyan, amber] = [toneOf('violet'), toneOf('cyan'), toneOf('amber')];
  if (data.words) {
    const n = data.words.length;
    const cw = (W - 2 * x) / n;
    const rows = 4;
    const head = tall ? 100 : 110;
    const mult = acts.get('multiply');
    const going = mult && t >= mult.at;
    const foot2 = mult ? foot - (tall ? 110 : 120) : foot;
    const rh = (foot2 - top - head) / rows;
    return (
      <Sheet w={w} h={h} look={look}>
        <Status tall={tall} color={look.sub} />
        {title}
        {data.words.map((word, i) => {
          const p = backOut(prog(t, comes(acts, 'word', i, n), 0.18));
          const at = acts.has('numbers') ? acts.at('numbers') + i * 0.1 : -1000;
          return p <= 0 ? null : (
            <div key={i} style={{position: 'absolute', left: x + i * cw + 8, top, width: cw - 16}}>
              <div
                style={{
                  height: head - 16,
                  borderRadius: 20,
                  background: violet,
                  color: '#FAFBFF',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  fontSize: fit(word, cw - 44, 66),
                  fontWeight: 800,
                  transform: `scale(${p})`,
                }}
              >
                {word}
              </div>
              {Array.from({length: rows}, (_, r) => {
                const e = prog(t, at + r * 0.05, 0.14);
                if (e <= 0) return null;
                const busy = going || t < at + r * 0.05 + 0.22;
                const turn = busy ? Math.floor(frameOf(t) / 2) + 1 : 0;
                const hot = going ? hash(i * 7 + r, Math.floor(frameOf(t) / 3)) > 0.6 : false;
                return (
                  <div
                    key={r}
                    style={{
                      position: 'absolute',
                      left: 0,
                      top: head + r * rh,
                      width: cw - 16,
                      height: rh - 12,
                      borderRadius: 16,
                      background: hot ? cyan : look.card,
                      border: `3px solid ${hot ? cyan : look.line}`,
                      boxSizing: 'border-box',
                      color: hot ? '#0B1220' : look.ink,
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      fontFamily: MONO,
                      fontWeight: 700,
                      fontSize: Math.min((cw - 40) / 3.1, rh * 0.6),
                      opacity: e,
                    }}
                  >
                    {value(word, r, turn)}
                  </div>
                );
              })}
            </div>
          );
        })}
        {going && mult.text !== undefined && (
          <Text
            x={W / 2}
            y={foot2 + 14}
            align="center"
            size={fit(String(mult.text), W - 80, 84)}
            text={String(mult.text)}
            color={toneOf('cyan')}
            style={{scale: String(lerp(0.7, 1, backOut(prog(t, mult.at, 0.2))))}}
          />
        )}
      </Sheet>
    );
  }
  const cols = colsOf(data);
  const n = cols.length;
  const atNum = (i: number) => (acts.has('numbers') ? acts.at('numbers') + i * 0.07 : -1000);
  const atBit = (i: number) => (acts.has('bits') ? acts.at('bits') + i * 0.07 : -1000);
  const gone = acts.has('send') ? easeInOut(prog(t, acts.at('send'), 0.45)) : 0;
  const cell = (
    key: string,
    r: Rect,
    text: string,
    size: number,
    e: number,
    fill: string,
    ink: string,
    at: number,
    mono = false,
  ) =>
    e <= 0 ? null : (
      <div
        key={key}
        style={{
          position: 'absolute',
          left: r.x,
          top: r.y,
          width: r.w,
          height: r.h,
          borderRadius: Math.min(26, r.h * 0.24),
          background: fill,
          color: ink,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          fontSize: size,
          fontWeight: mono ? 700 : 800,
          fontFamily: mono ? MONO : undefined,
          letterSpacing: mono ? 0 : undefined,
          opacity: clamp(e * 2),
          transform: `scale(${lerp(0.7, 1, backOut(e)) * (1 + 0.08 * bump(t, at, 0.3))})`,
          boxShadow: '0 8px 20px rgba(14,21,34,.14)',
        }}
      >
        {text}
      </div>
    );
  const one = n === 1;
  const flight = (i: number, y: number) => ({
    transform: `translate(${gone * (W + 200) * (1 + 0.1 * (n - i))}px, ${-gone * 0.25 * y}px)`,
    opacity: 1 - prog(gone, 0.85, 0.15),
  });
  return (
    <Sheet w={w} h={h} look={look}>
      <Status tall={tall} color={look.sub} />
      {title}
      {cols.map((c, i) => {
        const letter = backOut(prog(t, comes(acts, 'word', i, n), 0.18));
        const num = prog(t, atNum(i), 0.16);
        const bit = prog(t, atBit(i), 0.16);
        const numText = flick(c.mid, t, atNum(i), i + 3);
        const bitText = flick(c.low, t, atBit(i), i + 11);
        if (one) {
          // one letter, large: the tile, its number beside it, its eight bits in a row below
          const size = tall ? 230 : Math.min(300, (foot - top) * 0.5);
          const bw = (W - 2 * x) / 8;
          const y = top + (tall ? 10 : Math.max(10, (foot - top - size - 44 - Math.min(bw - 10, foot - top)) / 2));
          return (
            <div key={i}>
              {cell(
                'l',
                {x: tall ? x + 10 : W / 2 - size - 90, y, w: size, h: size},
                c.top,
                size * 0.72,
                letter,
                violet,
                '#FAFBFF',
                -1,
              )}
              {num > 0 && (
                <div
                  style={{
                    position: 'absolute',
                    left: (tall ? x + 10 : W / 2 - size - 90) + size + (tall ? 10 : 44),
                    top: y + size / 2 - 40,
                    fontSize: 70,
                    fontWeight: 800,
                    color: look.sub,
                    lineHeight: '80px',
                    opacity: num,
                  }}
                >
                  =
                </div>
              )}
              {cell(
                'n',
                {x: tall ? W - x - 10 - size * 0.96 : W / 2 + 90, y, w: size * 0.96, h: size},
                numText,
                size * 0.52,
                num,
                look.card,
                look.ink,
                atNum(0),
              )}
              {Array.from(bitText, (d, k) => {
                const e = prog(t, atBit(0) + k * 0.035, 0.14);
                const by = y + size + (tall ? 60 : 44);
                return (
                  e > 0 && (
                    <div key={k} data-leaves={gone > 0 ? '' : undefined} style={flight(k, by)}>
                      {cell(
                        'b',
                        {x: x + k * bw + 5, y: by, w: bw - 10, h: tall ? bw * 1.5 : Math.min(bw - 10, foot - by)},
                        d,
                        bw * 0.66,
                        e,
                        d === '1' ? cyan : look.soft,
                        d === '1' ? '#0B1220' : look.sub,
                        atBit(0) + k * 0.035,
                        true,
                      )}
                    </div>
                  )
                );
              })}
            </div>
          );
        }
        if (tall) {
          const rh = Math.min(150, (foot - top) / n);
          const y = top + i * rh;
          return (
            <div key={i}>
              {cell(
                'l',
                {x, y, w: 106, h: rh - 14},
                c.top,
                Math.min(84, c.top.length > 1 ? 34 : 84),
                letter,
                violet,
                '#FAFBFF',
                -1,
              )}
              {cell('n', {x: x + 118, y, w: 126, h: rh - 14}, numText, 62, num, look.card, look.ink, atNum(i))}
              <div data-leaves={gone > 0 ? '' : undefined} style={flight(i, y)}>
                {cell(
                  'b',
                  {x: x + 256, y, w: W - 2 * x - 256, h: rh - 14},
                  bitText,
                  54,
                  bit,
                  cyan,
                  '#0B1220',
                  atBit(i),
                  true,
                )}
              </div>
            </div>
          );
        }
        const cw = (W - 2 * x) / n;
        const H1 = (foot - top) * 0.44;
        const H2 = (foot - top) * 0.28;
        const y2 = top + H1 + H2;
        return (
          <div key={i}>
            {cell(
              'l',
              {x: x + i * cw + 7, y: top, w: cw - 14, h: H1 - 14},
              c.top,
              c.top.length > 1 ? 60 : Math.min(cw * 0.72, H1 * 0.74),
              letter,
              violet,
              '#FAFBFF',
              -1,
            )}
            {cell(
              'n',
              {x: x + i * cw + 7, y: top + H1, w: cw - 14, h: H2 - 14},
              numText,
              Math.min(H2 * 0.62, cw * 0.42),
              num,
              look.card,
              look.ink,
              atNum(i),
            )}
            <div data-leaves={gone > 0 ? '' : undefined} style={flight(i, y2)}>
              {cell(
                'b',
                {x: x + i * cw + 7, y: y2, w: cw - 14, h: H2 - 14},
                bitText,
                Math.min(H2 * 0.5, (cw - 34) / 4.9),
                bit,
                cyan,
                '#0B1220',
                atBit(i),
                true,
              )}
            </div>
          </div>
        );
      })}
      {gone > 0 && gone < 1 && (
        <div
          style={{
            position: 'absolute',
            left: lerp(-300, W + 200, easeOut(gone)),
            top,
            width: 260,
            height: foot - top,
            background: `linear-gradient(90deg, transparent, ${amber}55, transparent)`,
          }}
        />
      )}
    </Sheet>
  );
};
export const bits: ScreenDef<BitsData> = marked({
  app: 'bits',
  does: 'letters become numbers become bits ("text"), or words become lists of numbers that are multiplied ("words")',
  fields: {
    text: '1 to 5 letters; one letter is drawn large',
    words: 'instead of text: 2 to 5 words over columns of made-up numbers',
    title: 'over it',
    dark: 'true: for a monitor in a dark hall',
  },
  acts: {
    word: {does: 'the next letter or word comes', sound: 'pop@-22', args: {}},
    numbers: {does: 'the numbers appear', sound: 'token_tick@-22', args: {}, frames: 18},
    bits: {does: 'the numbers become ones and zeros', sound: 'data_whirr@-22', args: {}, frames: 20},
    send: {does: 'the bits fly off to the right', sound: 'whoosh@-20', args: {}, frames: 14},
    multiply: {
      does: 'the numbers are multiplied, again and again',
      sound: 'data_whirr@-18',
      args: {text: 'words that come under them ("x billions")'},
      frames: 14,
    },
  } satisfies Record<string, import('../core/types').ActSpec<BitsData>>,
  check: (d) => {
    if ((d.text === undefined) === (d.words === undefined))
      return ['give it "text" (1 to 5 letters) or "words" (2 to 5)'];
    if (d.text !== undefined && (d.text.length < 1 || d.text.length > 5))
      return [`"${d.text}" has ${d.text.length} letters; 1 to 5 can be read`];
    return d.words && (d.words.length < 2 || d.words.length > 5) ? ['"words" are 2 to 5'] : [];
  },
  line: (d) => (d.words ? 'all' : 'all'),
  parts: ({w, h, data}) => {
    const {k, W, tall, top, foot, x} = grid(data, w, h);
    const n = colsOf(data).length;
    const end =
      n === 1 ? (tall ? top + 400 : foot) : tall && !data.words ? top + n * Math.min(150, (foot - top) / n) : foot;
    const y0 = data.title ? (tall ? 110 : 30) : top - 6;
    return {
      all: up(k, {x: x - 8, y: y0, w: W - 2 * x + 16, h: end - y0}),
      board: up(k, {x: x - 8, y: top - 6, w: W - 2 * x + 16, h: end - top + 6}),
    };
  },
  draw,
});
export type {Acts};
