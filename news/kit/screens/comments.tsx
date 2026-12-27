/** The comments under a video: the film's question on top, answers coming in, and one being typed. Made-up names only. */
import {typed} from '../core/acts';
import type {Acts, ScreenDef} from '../core/types';
import {ArrowUp} from '../ui/icons';
import {Caret, withGold} from '../ui/parts';
import {backOut, bump, clamp, easeOut, hash, lerp, prog, type Rect} from '../ui/time';
import {C} from '../ui/tokens';
import {KB, Keyboard} from './messages';
import {AppPage, appBoard, block, comes, down, LIGHT, Sheet, Status, Text, up, goldWidth} from './board';
import {marked} from './mark';

type One = {name: string; text: string; likes?: number; tone?: 'danger'};
export type CommentsData = {
  app: 'comments';
  ask: string;
  list?: One[];
  mine?: string;
  keyboard?: boolean;
  name?: string;
};
const FACES = ['#7A5AA8', '#2F9C8C', '#B8395F', '#3D6FB5', '#A8703A'];
const lay = (d: CommentsData, w: number, h: number) => {
  const b = appBoard(d, w, h);
  const x = b.tall ? 22 : 60;
  const ask = block(d.ask, b.W - 2 * x - 60, b.tall ? 190 : 150, b.tall ? 66 : 84, 3);
  const top = b.tall ? 92 : 30;
  const head: Rect = {x, y: top, w: b.W - 2 * x, h: ask.lines.length * ask.size * 1.14 + 46};
  const box: Rect = {
    x,
    y: b.tall ? (d.keyboard ? b.H - KB - 116 : Math.min(b.H - 130, 1010)) : b.H - 130,
    w: b.W - 2 * x,
    h: 100,
  };
  // on a laptop the comments share the room between the question and the box, in type as large as that allows
  const wide = Math.max(
    44,
    Math.min(84, ((box.y - head.y - head.h - 36) / Math.max(1, d.list?.length ?? 1) - 62) / 1.14),
  );
  const rows = (d.list ?? []).map((c) => {
    const t = b.tall
      ? block(c.text, b.W - 2 * x - 130, 130, 50, 2, 700)
      : block(c.text, b.W - 2 * x - 260, 130, wide, 1, 700);
    return {t, h: t.lines.length * t.size * 1.14 + (b.tall ? 70 : 50)};
  });
  let y = head.y + head.h + 24;
  return {
    ...b,
    x,
    ask,
    head,
    box,
    rows: rows.map(({t, h: rh}): {t: typeof t; r: Rect} => {
      const r = {x, y, w: b.W - 2 * x, h: rh};
      y += rh + 12;
      return {t, r};
    }),
    end: y,
  };
};
const draw: ScreenDef<CommentsData>['draw'] = ({t, w, h, data, acts}) => {
  const {H, tall, x, ask, head, box, rows, y0} = lay(data, w, h);
  const list = data.list ?? [];
  const type = acts.get('type');
  const sent = acts.at('send');
  const text = type && t < sent ? typed(t, data.mine ?? '', 'phone', type) : '';
  const lit = bump(t, acts.at('light'), 0.5);
  const room = box.w - 170;
  const wide = goldWidth(text, 46, 700) > room;
  return (
    <Sheet w={w} h={h} look={LIGHT}>
      <Status tall={tall} color={C.ink} />
      <AppPage d={{name: data.name ?? 'Comments'}} y0={y0}>
        <div
          style={{
            position: 'absolute',
            left: head.x,
            top: head.y,
            width: head.w,
            height: head.h,
            boxSizing: 'border-box',
            borderRadius: 30,
            background: '#EAE4FB',
            border: `4px solid ${lit > 0 ? C.model : '#CDBEF5'}`,
            boxShadow: lit > 0 ? `0 0 ${50 * lit}px ${C.model}` : undefined,
            transform: `scale(${1 + 0.03 * lit})`,
          }}
        >
          <Text x={26} y={17} size={ask.size} text={ask.lines} />
        </div>
        {list.map((c, i) => {
          const {r, t: b} = rows[i]!;
          const at = comes(acts, 'comment', i, list.length);
          const e = prog(t, at, 0.2);
          if (e <= 0) return null;
          const beat = prog(t, at + 0.35 + 0.2 * hash(i, 4), 0.6);
          return (
            <div
              key={i}
              style={{
                position: 'absolute',
                left: r.x,
                top: r.y,
                width: r.w,
                height: r.h,
                opacity: clamp(e * 2),
                transform: `translateY(${(1 - backOut(e)) * 70}px)`,
              }}
            >
              <div
                style={{
                  position: 'absolute',
                  left: 0,
                  top: 10,
                  width: 84,
                  height: 84,
                  borderRadius: 42,
                  background: FACES[i % FACES.length],
                  color: C.paper,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  fontSize: 46,
                  fontWeight: 700,
                }}
              >
                {c.name[0]}
              </div>
              <Text x={104} y={2} size={36} weight={700} color={C.sub} text={c.name} />
              <Text
                x={104}
                y={tall ? 42 : 38}
                size={b.size}
                weight={c.tone ? 800 : 700}
                color={c.tone === 'danger' ? C.danger : undefined}
                text={b.lines}
              />
              {c.likes !== undefined && (
                <Text
                  x={r.w}
                  y={4}
                  align="right"
                  size={36}
                  weight={700}
                  color={C.violet}
                  text={`+${Math.round(lerp(1, c.likes, easeOut(beat)))}`}
                />
              )}
            </div>
          );
        })}
        <div
          style={{
            position: 'absolute',
            left: box.x,
            top: box.y,
            width: box.w,
            height: box.h,
            boxSizing: 'border-box',
            borderRadius: 50,
            background: C.field,
            border: `4px solid ${text ? C.model : C.line}`,
            display: 'flex',
            alignItems: 'center',
            justifyContent: wide ? 'flex-end' : 'flex-start',
            padding: '0 110px 0 32px',
            fontSize: 46,
            fontWeight: text ? 700 : 500,
            color: text ? C.ink : C.faint,
            overflow: 'hidden',
          }}
        >
          <span>{text ? withGold(text) : 'Add a comment'}</span>
          {text && <Caret t={t} height={54} />}
        </div>
        <div
          style={{
            position: 'absolute',
            left: x + box.w - 94,
            top: box.y + 10,
            width: 80,
            height: 80,
            borderRadius: 40,
            background: C.violet,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            transform: `scale(${1 - 0.14 * bump(t, sent - 0.03, 0.2)})`,
          }}
        >
          <ArrowUp size={46} color={C.paper} />
        </div>
        {data.keyboard && tall && <Keyboard H={H} />}
      </AppPage>
    </Sheet>
  );
};
export const comments: ScreenDef<CommentsData> = marked({
  app: 'comments',
  does: 'the comments: the film\'s question on top, answers come in, one is typed. For "tell me in the comments"',
  fields: {
    'ask!': 'the question on top',
    list: 'comments in order, 1 to 4: {name: made up, text, likes: a number, tone: "danger" for a red one}',
    name: 'on a laptop: the word in the bar, default "Comments"',
    mine: 'the comment that "type" writes',
    keyboard: 'true: the keyboard is open (photographs with thumbs)',
  },
  acts: {
    comment: {does: 'the next comment comes', sound: 'pop@-21', args: {}, frames: 10},
    type: {
      does: '"mine" is typed into the box',
      args: {from: 'letters that are there already when it begins'},
      types: (d) => (d.mine ? {text: d.mine, kind: 'phone'} : null),
    },
    send: {
      does: 'the box empties; the last comment is meant to be "mine" (use "comment" at the same cue)',
      sound: 'bubble@-22',
      args: {},
    },
    light: {does: 'the question on top lights up', sound: 'glint@-24', args: {}},
  },
  check: (d) => {
    if ((d.list?.length ?? 0) > 4) return ['"list" is 4 comments at most'];
    const l = lay(d, 590, 1250);
    return l.end > l.box.y + 6 ? ['too many or too long comments for one phone screen'] : [];
  },
  line: () => 'top',
  parts: ({w, h, data}) => {
    const own = lay(data, w, h);
    const l = {
      ...own,
      head: down(own.y0, own.head),
      box: down(own.y0, own.box),
      rows: own.rows.map((r) => ({...r, r: down(own.y0, r.r)})),
      end: own.end + own.y0,
    };
    const end = l.rows.length ? l.end - 12 : l.head.y + l.head.h;
    return {
      ask: up(l.k, l.head),
      box: up(l.k, l.box),
      top: up(l.k, {x: 8, y: l.head.y - 8, w: l.W - 16, h: end - l.head.y + 16}),
      all: up(l.k, {x: 8, y: l.head.y - 8, w: l.W - 16, h: l.box.y + l.box.h - l.head.y + 16}),
      ...Object.fromEntries(l.rows.map(({r}, i) => [`c${i + 1}`, up(l.k, r)])),
    };
  },
  draw,
});
export type {Acts};
