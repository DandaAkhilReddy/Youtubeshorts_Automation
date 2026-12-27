/**
 * Our own photo-real picture of something nobody could film, from edge to edge, with the small word "Illustration" (never a
 * source: it is no proof). A set of two that lie exactly on each other changes from the first into the second: at once softly,
 * from top to bottom (something runs down), outward from a point (something grows), or in flickers (pulses).
 */
import {Img, staticFile} from 'remotion';
import {PAST} from '../core/acts';
import type {Crop, PlannedShot, ShotDef, ShotProps} from '../core/types';
import {H, W} from '../core/zones';
import {BOTH} from '../ui/fonts';
import {exactText} from '../ui/text';
import {easeInOut, easeOut, lerp, prog} from '../ui/time';
import {FULL} from '../video/Stage';
import {
  aboutOf,
  camera,
  enlargedIn,
  extraOf,
  itemsOf,
  KeepOn,
  Marks,
  MOST,
  ownOf,
  PARTS,
  POINT_ACTS,
  problemsOf,
  Scene,
  shapeOf,
  widthOf,
  type Extra,
  type Item,
  type Look,
} from './real';
import type {ShotExtras} from '../core/schema';
import {calledOf, labelFor} from './labels';

const F = 1 / 30;
const LOOK: Look = {wide: 1024, most: MOST.photo};
type Span = {text: string; share: number; tone?: string};
type Data = Extra & {note?: string; spans?: Span[]; word?: string};
const SHADE = '0 2px 6px rgba(4,6,12,.85), 0 0 22px rgba(4,6,12,.65)';
const wordOf = (shot: PlannedShot) => extraOf<Data>(shot).word ?? 'Illustration';
const fit = (text: string, room: number, size: number, weight: 500 | 700 | 800 = 800) =>
  Math.min(size, (size * room) / Math.max(1, widthOf(text, size, weight)));
const plain = (shot: PlannedShot): PlannedShot => ({...shot, extra: {...shot.extra, title: undefined}});

const Art = (p: ShotProps) => {
  const {t, shot, acts, zone} = p;
  const items = itemsOf(shot.plate);
  const item = items[0]!;
  const two = items[1];
  const x = extraOf<Data>(shot);
  const about = aboutOf(shot, () => item);
  // a closer shot goes from where the camera leant to before it, and stays in its own framing
  const old =
    shot.before !== undefined ? acts.list.filter((a) => a.act === 'lean' && a.at < p.cut - 1e-6).pop() : undefined;
  const own = {
    ...acts,
    list: acts.list.filter((a) => a.act !== 'lean' || shot.before === undefined || a.at >= p.cut - 1e-6),
  };
  const {frame} = camera(
    {...p, acts: own, shot: {...plain(shot), ...(old ? {before: old.to as Crop} : {})}},
    item.size,
    LOOK,
    '',
    about,
  );
  const {box: b, s, x: ox, y: oy} = frame.card;
  const pass = (act: string, usual: number) => {
    const a = acts.get(act);
    return a ? (a.at <= PAST ? 1 : prog(t, a.at - F, a.until !== undefined ? a.until - a.at : usual)) : 0;
  };
  const pulse = acts.get('flicker');
  const u = pulse ? t - pulse.at : -1;
  const flick = u < 0 ? 0 : 0.35 + 0.65 * Math.abs(Math.cos(Math.PI * 2.6 * u)) ** 0.7;
  const [turn, down, grow] = [easeInOut(pass('turn', 5 * F)), pass('down', 1.2), easeInOut(pass('grow', 1))];
  const [w, h] = item.size;
  const from = (acts.get('grow')?.from as number[] | undefined) ?? [w / 2, h / 2];
  const y0 = Number(acts.get('down')?.top ?? 0);
  const edge = lerp(y0, h * 1.12, down);
  const r = grow * h * 0.75;
  const mask =
    acts.has('down') && down < 1
      ? `linear-gradient(180deg, #000 ${(edge - h * 0.12).toFixed(1)}px, transparent ${edge.toFixed(1)}px)`
      : acts.has('grow') && grow < 1
        ? `radial-gradient(circle at ${from[0]}px ${from[1]}px, #000 ${(r * 0.25).toFixed(1)}px, transparent ${(r + 1).toFixed(1)}px)`
        : undefined;
  const second = Math.max(turn, flick, down > 0 ? 1 : 0, grow > 0 ? 1 : 0);
  const img = (it: Item, style: React.CSSProperties = {}) => (
    <Img
      src={staticFile(it.photo)}
      style={{
        position: 'absolute',
        left: 0,
        top: 0,
        width: w,
        height: h,
        transformOrigin: '0 0',
        transform: `scale(${s})`,
        ...style,
      }}
    />
  );
  const title = x.title ? fit(x.title, 960, 84) : 0;
  const note = x.note ? fit(x.note, 940, 40, 700) : 0;
  const word = wordOf(shot);
  return (
    <Scene p={p} item={item}>
      <div
        style={{
          position: 'absolute',
          left: b.x,
          top: b.y,
          width: b.w,
          height: b.h,
          overflow: 'hidden',
          background: '#05070B',
        }}
      >
        <div style={{position: 'absolute', left: 0, top: 0, transform: `translate(${ox}px, ${oy}px)`}}>
          {img(item)}
          {two && second > 0 && img(two, {opacity: second, ...(mask ? {maskImage: mask, WebkitMaskImage: mask} : {})})}
          <Marks t={t} item={item} acts={acts} s={s} ct={0} />
          <KeepOn p={p} b={about} s={s} />
        </div>
      </div>
      <div
        style={{
          ...FULL,
          height: 560,
          background: 'linear-gradient(180deg, rgba(4,6,12,.72) 0%, rgba(4,6,12,.5) 50%, rgba(4,6,12,0) 100%)',
        }}
      />
      <div
        data-tag={word}
        style={{
          position: 'absolute',
          left: 60,
          top: 178,
          height: 44,
          lineHeight: '47px',
          padding: '0 15px',
          borderRadius: 8,
          background: 'rgba(12,16,26,.72)',
          boxShadow: '0 0 0 1.5px rgba(255,255,255,.35)',
          color: '#F4F6FA',
          fontFamily: BOTH,
          fontWeight: 700,
          fontSize: 28,
          whiteSpace: 'pre',
          ...exactText,
        }}
      >
        {word}
      </div>
      {x.title && (
        <div
          data-tag={x.title}
          style={{
            position: 'absolute',
            left: 60,
            top: 234,
            height: title * 1.24,
            lineHeight: `${title * 1.3}px`,
            fontFamily: BOTH,
            fontWeight: 800,
            fontSize: title,
            color: '#FFDD26',
            whiteSpace: 'pre',
            textShadow: SHADE,
            ...exactText,
          }}
        >
          {x.title}
        </div>
      )}
      {x.note && (
        <div
          data-tag={x.note}
          style={{
            position: 'absolute',
            left: 60,
            top: 234 + (x.title ? title * 1.24 + 8 : 0),
            height: 52,
            lineHeight: '54px',
            fontFamily: BOTH,
            fontWeight: 700,
            fontSize: note,
            color: '#FAFBFF',
            whiteSpace: 'pre',
            textShadow: SHADE,
            ...exactText,
          }}
        >
          {x.note}
        </div>
      )}
      {x.spans && (
        <>
          <div
            style={{
              position: 'absolute',
              left: 0,
              top: 960,
              width: W,
              height: H - 960,
              background:
                'linear-gradient(180deg, rgba(4,6,12,0) 0%, rgba(4,6,12,.78) 18%, rgba(4,6,12,.72) 60%, rgba(4,6,12,.5) 100%)',
            }}
          />
          {x.spans.map((q, i) => {
            const a = acts.list.find((k) => k.act === 'span' && Number(k.n ?? 1) === i + 1);
            const on = a
              ? a.at <= PAST
                ? 1
                : easeOut(prog(t, a.at - 2 * F, a.until !== undefined ? a.until - a.at : 0.5))
              : 1;
            if (on <= 0) return null;
            const y = 1050 + i * 136;
            return (
              <div key={i}>
                <div
                  data-tag={q.text}
                  style={{
                    position: 'absolute',
                    left: 60,
                    top: y,
                    height: 60,
                    lineHeight: '64px',
                    fontFamily: BOTH,
                    fontWeight: 800,
                    fontSize: fit(q.text, 860, 56),
                    color: '#fff',
                    whiteSpace: 'pre',
                    textShadow: SHADE,
                    opacity: Math.min(1, on * 4),
                    ...exactText,
                  }}
                >
                  {q.text}
                </div>
                <div
                  style={{
                    position: 'absolute',
                    left: 60,
                    top: y + 66,
                    width: Math.max(16, 940 * q.share * on),
                    height: 30,
                    borderRadius: 15,
                    background: q.tone ?? '#FFDD26',
                    boxShadow: '0 4px 18px rgba(4,6,12,.5)',
                  }}
                />
              </div>
            );
          })}
        </>
      )}
    </Scene>
  );
};

export const art: ShotDef & ShotExtras = {
  own: (extra, plate, lang, version) => {
    const {label: _l, source: _s, ...rest} = ownOf(extra, plate, lang, version);
    const items = (plate as unknown as Item).real?.of ?? [plate as unknown as Item];
    const word = items.every((i) => i.real?.is === 'drawing' || i.real?.label)
      ? labelFor(
          items.map((i) => i.real),
          lang,
        )
      : undefined;
    return {...rest, ...(extra.word === undefined && word ? {word} : {})};
  },
  enlarged: (shot, zone) => {
    const item = itemsOf(shot.plate)[0]!;
    return enlargedIn(
      shot,
      'photo',
      item,
      LOOK,
      '',
      aboutOf(shot, () => item),
      zone,
    );
  },
  use: 'art',
  does: 'our own photo-real picture from edge to edge, with the small word "Illustration" and no source; a set of two that lie on each other changes into the second. `plate` is "film.id", made by real/import.py',
  fields: {
    title: 'a few large words',
    note: 'a smaller line under them',
    word: 'the small word, usual "Illustration"',
    spans:
      'long times or amounts as lines at the bottom: [{text: "mice: 28 days", share: 0.06}, {text: "people: years", share: 1}]',
  },
  acts: {
    ...Object.fromEntries(Object.entries(POINT_ACTS).filter(([k]) => k !== 'count' && k !== 'mark')),
    turn: {does: 'the second picture comes softly (5 frames, or until a cue)', sound: 'glint@-28', args: {}, frames: 6},
    down: {
      does: 'the second picture comes from top to bottom: something runs down',
      sound: 'data_whirr@-26',
      args: {top: 'it begins at this height, px of the picture'},
      frames: 20,
    },
    grow: {
      does: 'the second picture grows outward from a point',
      sound: 'glint@-26',
      args: {from: '[x, y] in its px'},
      frames: 20,
    },
    flicker: {
      does: 'the second picture comes in small pulses, to the end of the shot',
      sound: 'data_whirr@-24',
      args: {},
      frames: 20,
    },
    span: {does: 'a line of "spans" grows', sound: 'marker@-26', args: {n: 'which (1)'}, frames: 12},
  },
  parts: () => PARTS,
  framing: (shot, crop, zone) => {
    const item = itemsOf(shot.plate)[0]!;
    return shapeOf(
      item.size,
      plain(shot).extra as Extra,
      crop,
      zone,
      LOOK,
      '',
      aboutOf(shot, () => item),
    );
  },
  check: (shot, plate) => {
    const item = itemsOf(shot.plate)[0] ?? (plate as unknown as Item);
    const out = problemsOf(shot, 'photo', () => item, LOOK, '');
    if (out.length) return out;
    const real = itemsOf(shot.plate).find((i) => i.real.is && !['illustration', 'drawing'].includes(i.real.is));
    if (real)
      out.push(
        `"art" is for our own pictures, but ${shot.plate} is ${calledOf(real.real.is!)} ("kind": "${real.real.is}"): show it with "picture", which names its source`,
      );
    const n = itemsOf(shot.plate).length;
    if (n < 2 && shot.acts.some((a) => ['turn', 'down', 'grow', 'flicker'].includes(a.act)))
      out.push('a change into a second picture needs a set of two: {"kind": "set", "of": [...]} in material.json');
    for (const [k, v, most] of [
      ['title', extraOf<Data>(shot).title, 30],
      ['note', extraOf<Data>(shot).note, 52],
    ] as const)
      if (v && Array.from(v).length > most) out.push(`"${k}" has ${Array.from(v).length} letters, ${most} at most`);
    return out;
  },
  draw: (p) => <Art {...p} />,
};
