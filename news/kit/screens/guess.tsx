/** A question to the viewer with cards to choose from, a ring that runs out, a card that is locked in, and the answer. */
import type {ScreenDef} from '../core/types';
import {CheckIcon} from '../ui/icons';
import {mix} from '../ui/look';
import {withGold} from '../ui/parts';
import {backOut, bump, clamp, prog, type Rect} from '../ui/time';
import {C} from '../ui/tokens';
import {block, board, comes, LIGHT, Padlock, Sheet, Status, Text, toneOf, up, fit} from './board';

export type GuessData = {app: 'guess'; ask: string; options: string[]; answer?: number};
const lay = (d: GuessData, w: number, h: number) => {
  const b = board(w, h);
  const n = d.options.length;
  if (b.tall) {
    const top = 300;
    const rh = Math.min(168, (Math.min(b.H - 70, 1040) - top) / n);
    return {
      ...b,
      ring: {x: b.W - 150, y: 128, r: 58},
      title: {x: 34, y: 104, w: b.W - 236, h: 180},
      cards: d.options.map((_, i): Rect => ({x: 28, y: top + i * rh, w: b.W - 56, h: rh - 20})),
    };
  }
  const top = 210;
  const cols = n === 4 || n === 2 ? 2 : n;
  const rows = Math.ceil(n / cols);
  const cw = (b.W - 100 + 24) / cols;
  const ch = Math.min(300, (b.H - 36 - top + 24) / rows);
  return {
    ...b,
    ring: {x: b.W - 190, y: 44, r: 62},
    title: {x: 50, y: 30, w: b.W - 300, h: 160},
    cards: d.options.map(
      (_, i): Rect => ({x: 50 + (i % cols) * cw, y: top + Math.floor(i / cols) * ch, w: cw - 24, h: ch - 24}),
    ),
  };
};
const draw: ScreenDef<GuessData>['draw'] = ({t, w, h, data, acts}) => {
  const {tall, ring, title, cards} = lay(data, w, h);
  const run = acts.get('run');
  const reveal = acts.at('answer');
  const end = run ? Math.min(run.until ?? run.at + 2, reveal > run.at ? reveal : Infinity) : 0; // the ring is empty when the answer comes
  const left = run ? 1 - prog(t, run.at, end - run.at) : 1;
  const ticking = run && t > run.at && t < end;
  const tick = ticking ? Math.exp(-14 * (((t - run.at) * 2.5) % 1)) : 0;
  const done = prog(t, reveal, 0.12);
  const pick = acts.list.filter((a) => a.act === 'pick' && t >= a.at).pop();
  const q = block(data.ask, title.w, title.h, tall ? 72 : 96, 3);
  const around = 2 * Math.PI * ring.r;
  return (
    <Sheet w={w} h={h} look={LIGHT}>
      <Status tall={tall} color={LIGHT.sub} />
      <Text x={title.x} y={title.y + (title.h - q.lines.length * q.size * 1.14) / 2} size={q.size} text={q.lines} />
      {run && t >= run.at - 0.2 && done <= 0 && (
        <svg
          width={ring.r * 2 + 30}
          height={ring.r * 2 + 30}
          style={{position: 'absolute', left: ring.x - 15, top: ring.y - 15, transform: `scale(${1 + 0.1 * tick})`}}
        >
          <circle cx={ring.r + 15} cy={ring.r + 15} r={ring.r} fill="none" stroke="#C9D2E2" strokeWidth="18" />
          {left > 0 && (
            <circle
              cx={ring.r + 15}
              cy={ring.r + 15}
              r={ring.r}
              fill="none"
              stroke={left < 0.3 ? C.danger : C.violet}
              strokeWidth="18"
              strokeLinecap="round"
              strokeDasharray={`${around * left} ${around * 2}`}
              transform={`rotate(-90 ${ring.r + 15} ${ring.r + 15})`}
            />
          )}
          <text
            x={ring.r + 15}
            y={ring.r + 17}
            textAnchor="middle"
            dominantBaseline="central"
            fontSize={ring.r}
            fontWeight="800"
            fill={C.ink}
          >
            {Math.max(0, Math.ceil(left * 3 - 1e-6))}
          </text>
        </svg>
      )}
      {data.options.map((name, i) => {
        const r = cards[i]!;
        const p = prog(t, comes(acts, 'option', i, data.options.length), 0.16);
        if (p <= 0) return null;
        const right = data.answer !== undefined && i === data.answer - 1;
        const g = right ? done : 0;
        const mine = pick && Number(pick.n) - 1 === i ? prog(t, pick.at, 0.12) : 0;
        const wrong = mine * done * (right ? 0 : 1);
        const away = right ? 0 : 0.6 * done * (1 - 0.5 * mine);
        const green = toneOf('green');
        const face = Math.min(tall ? 78 : 92, r.h * 0.6);
        const wide = tall || r.w / r.h > 2.1;
        const size = wide ? fit(name, r.w - face - 90 - 70 * mine, tall ? 68 : 84) : 0;
        const b = wide ? null : block(name, r.w - 40, r.h - face - 60, 76, 2);
        const edge = g > 0 ? green : wrong > 0.5 ? toneOf('red') : mine > 0 ? C.violet : '#B9A6F2';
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
              borderRadius: 34,
              background: mix(mix(C.card, '#DCD0FB', mine), green, g),
              border: `${mine > 0 ? 8 : 5}px solid ${edge}`,
              color: g > 0.5 ? C.paper : C.ink,
              display: 'flex',
              flexDirection: wide ? 'row' : 'column',
              alignItems: 'center',
              justifyContent: wide ? 'flex-start' : 'center',
              gap: wide ? 26 : 14,
              paddingLeft: wide ? 24 : 0,
              boxShadow: `0 10px 24px rgba(24,32,46,.14)${g > 0 ? `, 0 0 ${50 * g}px ${green}` : ''}`,
              opacity: clamp(p * 2) * (1 - away),
              transform: `translateY(${(1 - backOut(p)) * 40}px) scale(${1 + 0.06 * (right ? bump(t, reveal, 0.35) : 0) - 0.05 * (pick && mine > 0 ? bump(t, pick.at, 0.2) : 0)})`,
            }}
          >
            <span
              style={{
                width: face,
                height: face,
                borderRadius: face / 2,
                background: g > 0.5 ? C.paper : '#EAE4FB',
                color: g > 0.5 ? green : C.violet,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                fontSize: face * 0.62,
                fontWeight: 800,
                flex: 'none',
              }}
            >
              {g > 0.5 ? <CheckIcon size={face * 0.7} /> : 'ABCD'[i]}
            </span>
            {b ? (
              <span style={{fontSize: b.size, fontWeight: 800, lineHeight: 1.12, textAlign: 'center'}}>
                {b.lines.map((l, k) => (
                  <div key={k}>{withGold(l)}</div>
                ))}
              </span>
            ) : (
              <span style={{fontSize: size, fontWeight: 800, lineHeight: 1.1}}>{withGold(name)}</span>
            )}
            {mine > 0 && (
              <span
                style={{
                  position: 'absolute',
                  right: 20,
                  top: wide ? (r.h - 66) / 2 - 8 : 14,
                  transform: `scale(${backOut(mine)})`,
                }}
              >
                <Padlock size={56} color={g > 0.5 ? C.paper : wrong > 0.5 ? toneOf('red') : C.violet} />
              </span>
            )}
          </div>
        );
      })}
    </Sheet>
  );
};
export const guess: ScreenDef<GuessData> = {
  app: 'guess',
  does: 'a question to the viewer with 2 to 4 cards, a countdown and the answer',
  fields: {'ask!': 'the question, short', 'options!': '2 to 4 answers', answer: 'the number of the right one, from 1'},
  acts: {
    option: {does: 'the next card comes', sound: 'pop@-20', args: {}, frames: 10},
    run: {does: 'the ring runs out, 3, 2, 1; "until" the cue it is over', sound: 'quiz_tick@-20', args: {}, frames: 20},
    pick: {
      does: 'a card is locked in (a finger taps it where the photograph has one)',
      sound: 'lock_clunk@-20',
      args: {'n!': 'its number, from 1'},
      frames: 8,
    },
    answer: {does: 'the right card turns green', sound: 'chime_ok@-18', args: {}, frames: 10},
  },
  check: (d) => {
    const out: string[] = [];
    if (!Array.isArray(d.options) || d.options.length < 2 || d.options.length > 4)
      out.push('"options" are 2 to 4 short answers');
    else for (const o of d.options) if (o.length > 20) out.push(`"${o}" is too long for a card (20 letters)`);
    if (d.answer !== undefined && !(d.answer >= 1 && d.answer <= (d.options?.length ?? 0)))
      out.push('"answer" is the number of an option, from 1');
    if (d.ask.length > 44) out.push(`the question "${d.ask}" is too long (44 letters)`);
    return out;
  },
  hints: (d, acts) =>
    d.answer !== undefined && !acts.has('answer')
      ? [
          `the quiz never shows its answer ("answer": ${d.answer}): add {"at": cue, "act": "answer"} at least 10 frames before the picture ends; if the next picture gives it, leave "answer" away`,
        ]
      : [],
  line: () => 'cards',
  parts: ({w, h, data}) => {
    const {k, cards, title, W} = lay(data, w, h);
    const last = cards[cards.length - 1]!;
    return {
      cards: up(k, {
        x: cards[0]!.x,
        y: cards[0]!.y,
        w: last.x + last.w - cards[0]!.x,
        h: last.y + last.h - cards[0]!.y,
      }),
      ...Object.fromEntries(cards.map((r, i) => [`option${i + 1}`, up(k, r)])),
      ask: up(k, title),
      all: up(k, {x: 14, y: title.y - 8, w: W - 28, h: last.y + last.h - title.y + 20}),
    };
  },
  draw,
};
