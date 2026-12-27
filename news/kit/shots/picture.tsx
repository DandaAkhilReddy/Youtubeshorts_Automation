/** Real photographs: one, moving slowly in depth; two as before and after, a line runs over them; or two together. */
import {Img, staticFile} from 'remotion';
import {PAST} from '../core/acts';
import type {Acts, PlannedShot, ShotDef, ShotProps} from '../core/types';
import {H, W, WIDE} from '../core/zones';
import {BOTH} from '../ui/fonts';
import type {Box} from '../ui/Marker';
import {easeInOut, easeOut, lerp, prog} from '../ui/time';
import type {ShotExtras} from '../core/schema';
import {
  aboutOf,
  camera,
  Counter,
  enlargedIn,
  extraOf,
  ownOf,
  FIELDS,
  itemsOf,
  KeepOn,
  Marks,
  PARTS,
  POINT_ACTS,
  MOST,
  problemsOf,
  onWhole,
  Round,
  Scene,
  settleOf,
  shapeOf,
  sourceOf,
  widthOf,
  type Item,
  type Look,
} from './real';

type Extra = {show?: 'wipe' | 'both'; names?: string[]};
const LOOK: Look = {wide: 1024, most: MOST.photo};
const labelOf = (shot: PlannedShot) =>
  extraOf(shot).label ?? (itemsOf(shot.plate).length > 1 ? 'Real photos' : 'Real photo');
const F = 1 / 30;
/** How much of the second photograph is seen, 0 to 1. Without a `wipe` the line stands in the middle. */
const wiped = (t: number, acts: Acts): number => {
  const list = acts.list.filter((a) => a.act === 'wipe');
  if (!list.length) return 0.5;
  return list.reduce(
    (v, a) =>
      lerp(
        v,
        Number(a.to ?? 1),
        a.at <= PAST ? 1 : easeInOut(prog(t, a.at - F, a.until !== undefined ? a.until - a.at : 0.9)),
      ),
    0,
  );
};
/** "1989" on a dark plate in a corner. */
const Year = ({text, x, y, right, on}: {text: string; x: number; y: number; right?: boolean; on: number}) => {
  const w = widthOf(text, 46, 800) + 40;
  return (
    <div
      data-tag={on > 0.95 ? text : undefined}
      style={{
        position: 'absolute',
        left: right ? x - w : x,
        top: y,
        width: w,
        height: 66,
        lineHeight: '70px',
        textAlign: 'center',
        borderRadius: 10,
        background: 'rgba(10,14,22,.82)',
        color: '#fff',
        fontFamily: BOTH,
        fontSize: 46,
        fontWeight: 800,
        whiteSpace: 'pre',
        opacity: on,
      }}
    >
      {text}
    </div>
  );
};
const Photo = ({item, s}: {item: Item; s: number}) => (
  <Img
    src={staticFile(item.photo)}
    style={{
      position: 'absolute',
      left: 0,
      top: 0,
      width: item.size[0],
      height: item.size[1],
      transformOrigin: '0 0',
      transform: `scale(${s})`,
    }}
  />
);

const Picture = (p: ShotProps) => {
  const {t, shot, acts, zone, cut} = p;
  const items = itemsOf(shot.plate);
  const item = items[0]!;
  const x = extraOf<Extra>(shot);
  const label = labelOf(shot);
  const about = aboutOf(shot, () => item);
  const {frame, whole} = camera(p, item.size, LOOK, label, about);
  const {box: b, s, x: ox, y: oy} = frame.card;
  const come = shot.before ? 1 : easeOut(prog(t, -2 * F, 0.45));
  const soft = onWhole(zone) && !frame.fills ? item.photo : undefined;
  const edge: React.CSSProperties = {
    borderRadius: frame.fills || (soft && b.w > 1070) ? 0 : 12,
    boxShadow: frame.fills
      ? undefined
      : `0 0 0 1.5px rgba(255,255,255,.14), 0 ${lerp(70, 40, come)}px 110px 14px rgba(0,0,0,.6)`,
  };
  // it hangs in space: it turns by a few degrees, less and less the closer one is
  const flat = frame.fills || soft /* as wide as the screen: it lies still */ ? 0 : Math.min(1, whole / s) ** 3;
  const turn = `perspective(2600px) rotateY(${(-3.6 + 1.5 * Math.min(t, 5)) * flat}deg) rotateX(${lerp(7, 1.2, come) * flat}deg) translateY(${(1 - come) * 46 * flat}px)`;
  if (items.length > 1 && x.show === 'both') {
    // both together: one above the other, or side by side where the film is wide
    const [zx, zy, zx1, zy1] = frame.fills
      ? [28, 260, W - 28, H]
      : [WIDE ? frame.room[0] : 28, frame.room[1], WIDE ? frame.room[2] : W - 28, frame.room[3]];
    const [cw, ch] = WIDE ? [(zx1 - zx - 28) / 2, zy1 - zy] : [zx1 - zx, (zy1 - zy - 28) / 2];
    const cells = items.slice(0, 2).map((it, i): Box => {
      const k = Math.min(cw / it.size[0], ch / it.size[1]) || 1;
      const [w, h] = [Math.min(cw, it.size[0] * k * 1.7), Math.min(ch, it.size[1] * k * 1.7)];
      return {
        x: (WIDE ? zx + i * (cw + 28) : zx) + (cw - w) / 2,
        y: (WIDE ? zy : zy + i * (ch + 28)) + (ch - h) / 2,
        w,
        h,
      };
    });
    // what a {"box"} or {"focus"} names stays in the middle of both
    const at =
      typeof shot.crop === 'object'
        ? shot.crop.box
          ? [shot.crop.box[0] + shot.crop.box[2] / 2, shot.crop.box[1] + shot.crop.box[3] / 2]
          : shot.crop.focus
        : undefined;
    const eye = at ? ([at[0]! / item.size[0], at[1]! / item.size[1]] as const) : ([0.5, 0.5] as const);
    const hold = (room: number, len: number, share: number) =>
      Math.min(0, Math.max(room - len, room / 2 - len * share));
    const whenOf = (i: number) => (i && acts.has('next') ? acts.at('next') : -1);
    const low = Math.max(...cells.map((c) => c.y + c.h));
    return (
      <Scene p={p} item={item} soft={soft}>
        {cells.map((c, i) => {
          const on = easeOut(prog(t, whenOf(i) - 2 * F, 0.4));
          const it = items[i]!;
          const k =
            Math.max(c.w / it.size[0], c.h / it.size[1]) *
            (1.01 + 0.012 * Math.min(6, Math.max(0, t - Math.max(0, whenOf(i)))));
          return (
            on > 0 && (
              <div
                key={i}
                style={{
                  position: 'absolute',
                  left: c.x,
                  top: c.y + (1 - on) * 50,
                  width: c.w,
                  height: c.h,
                  overflow: 'hidden',
                  opacity: Math.min(1, on * 2),
                  ...edge,
                }}
              >
                <div
                  style={{
                    position: 'absolute',
                    left: hold(c.w, it.size[0] * k, eye[0]),
                    top: hold(c.h, it.size[1] * k, eye[1]),
                  }}
                >
                  <Photo item={it} s={k} />
                </div>
                {x.names?.[i] && <Year text={x.names[i]!} x={20} y={c.h - 86} on={on} />}
              </div>
            )
          );
        })}
        <Round
          shot={shot}
          frame={{
            ...frame,
            fills: false,
            card: {
              ...frame.card,
              box: {x: zx, y: Math.min(...cells.map((c) => c.y)), w: cw, h: low - Math.min(...cells.map((c) => c.y))},
            },
          }}
          zone={zone}
          label={label}
          source={sourceOf(shot, item)}
        />
        {extraOf(shot).count && <Counter t={t} acts={acts} c={extraOf(shot).count!} zone={zone} />}
      </Scene>
    );
  }
  const share = items.length > 1 ? wiped(t, acts) : 0;
  const line = b.w * (1 - share);
  const side = b.w > 1050 ? 44 : 22;
  const live = share > 0.004 && share < 0.996;
  return (
    <Scene p={p} item={item} soft={soft}>
      <div
        style={{
          position: 'absolute',
          left: b.x,
          top: b.y,
          width: b.w,
          height: b.h,
          transform: flat > 0.001 ? turn : undefined,
        }}
      >
        <div
          style={{
            position: 'absolute',
            left: 0,
            top: 0,
            width: b.w,
            height: b.h,
            overflow: 'hidden',
            background: '#05070B',
            ...edge,
          }}
        >
          <div style={{position: 'absolute', left: 0, top: 0, transform: `translate(${ox}px, ${oy}px)`}}>
            <Photo item={item} s={s} />
            {items.length < 2 && <Marks t={t} item={item} acts={acts} s={s} ct={0} />}
          </div>
          {share > 0 && (
            <div style={{position: 'absolute', left: line, top: 0, width: b.w - line, height: b.h, overflow: 'hidden'}}>
              <div style={{position: 'absolute', left: 0, top: 0, transform: `translate(${ox - line}px, ${oy}px)`}}>
                <Photo item={items[1]!} s={(s * item.size[0]) / items[1]!.size[0]} />
              </div>
            </div>
          )}
          <div style={{position: 'absolute', left: 0, top: 0, transform: `translate(${ox}px, ${oy}px)`}}>
            {items.length > 1 && <Marks t={t} item={item} acts={acts} s={s} ct={0} />}
            <KeepOn p={p} b={about} s={s} />
          </div>
          {live && (
            <div
              style={{
                position: 'absolute',
                left: line - 4,
                top: 0,
                width: 8,
                height: b.h,
                background: '#fff',
                boxShadow: '0 0 26px 4px rgba(4,6,12,.55)',
              }}
            >
              <div
                style={{
                  position: 'absolute',
                  left: -32,
                  top: b.h / 2 - 36,
                  width: 72,
                  height: 72,
                  borderRadius: 36,
                  background: '#fff',
                  boxShadow: '0 6px 22px rgba(4,6,12,.45)',
                }}
              >
                <svg width={72} height={72} viewBox="0 0 72 72">
                  <path
                    d="M29 24L17 36L29 48M43 24L55 36L43 48"
                    fill="none"
                    stroke="#1A2130"
                    strokeWidth={6}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
              </div>
            </div>
          )}
          {items.length > 1 && x.names?.[0] && (
            <Year text={x.names[0]} x={side} y={nameY(b, frame.fills, zone)} on={come * prog(1 - share, 0.12, 0.16)} />
          )}
          {items.length > 1 && x.names?.[1] && (
            <Year
              text={x.names[1]}
              x={b.w - (frame.fills && !WIDE ? 150 : side)}
              right
              y={nameY(b, frame.fills, zone)}
              on={prog(share, 0.12, 0.16)}
            />
          )}
          {/* a soft gleam runs over the print as it settles */}
          {!shot.before && !frame.fills && t > 0 && t < 1.1 && cut === 0 && (
            <div
              style={{
                position: 'absolute',
                left: lerp(-500, b.w + 200, easeInOut(prog(t, 0.05, 1))),
                top: -100,
                width: 260,
                height: b.h + 200,
                transform: 'rotate(14deg)',
                background: 'linear-gradient(90deg, rgba(255,255,255,0), rgba(255,255,255,.2), rgba(255,255,255,0))',
              }}
            />
          )}
        </div>
      </div>
      <Round
        shot={shot}
        frame={frame}
        zone={zone}
        label={label}
        come={shot.before || frame.fills ? 1 : prog(t, 0.06, 0.2)}
        source={sourceOf(shot, item)}
        item={item}
      />
      {extraOf(shot).count && <Counter t={t} acts={acts} c={extraOf(shot).count!} zone={zone} />}
    </Scene>
  );
};
const nameY = (b: Box, fills: boolean, zone: readonly number[]): number =>
  fills ? (WIDE ? 780 : zone[3]! - 100) : b.h - 88;

export const picture: ShotDef & ShotExtras = {
  own: ownOf,
  enlarged: (shot, zone) => {
    const item = itemsOf(shot.plate)[0]!;
    return enlargedIn(
      shot,
      'photo',
      item,
      LOOK,
      labelOf(shot),
      aboutOf(shot, () => item),
      zone,
    );
  },
  settle: (shot, zone) => settleOf(shot, zone, LOOK, labelOf(shot)),
  use: 'picture',
  does: 'a real photograph with its source, moving slowly in depth; a set of two: before and after with a line that runs over them, or both together. `plate` is "film.id", made by real/import.py ("photo" is for our own library)',
  fields: {
    ...FIELDS,
    show: 'a set of two: "wipe" (usual, before and after in one frame) or "both"',
    names: 'a set of two: ["1989", "2018"], left and right',
  },
  acts: {
    ...POINT_ACTS,
    wipe: {
      does: 'the line runs: the second photograph comes from the right',
      sound: 'slide_scrape@-30',
      args: {to: 'how much of the second is seen, 0 to 1 (usual 1)'},
      frames: 27,
    },
    next: {does: 'with "both": the second photograph lands', sound: 'card@-20', args: {}, frames: 10},
  },
  parts: () => PARTS,
  framing: (shot, crop, zone) => {
    const item = itemsOf(shot.plate)[0]!;
    return shapeOf(
      item.size,
      extraOf(shot),
      crop,
      zone,
      LOOK,
      labelOf(shot),
      aboutOf(shot, () => item),
    );
  },
  check: (shot, plate) => {
    const out = problemsOf(shot, 'photo', () => itemsOf(shot.plate)[0] ?? (plate as never), LOOK, labelOf(shot));
    if (out.length) return out;
    const x = extraOf<Extra>(shot);
    const items = itemsOf(shot.plate);
    if (x.show !== undefined && !['wipe', 'both'].includes(x.show)) out.push('"show" is "wipe" or "both"');
    if (items.length < 2 && (x.show || x.names || shot.acts.some((a) => a.act === 'wipe' || a.act === 'next')))
      out.push('before and after need a set of two photographs: {"kind": "set", "of": [...]} in material.json');
    if (
      x.names !== undefined &&
      !(
        Array.isArray(x.names) &&
        x.names.length === 2 &&
        x.names.every((n) => typeof n === 'string' && Array.from(n).length <= 14)
      )
    )
      out.push('"names" are two short texts, 14 letters at most');
    if (items.length > 1 && x.show !== 'both') {
      const [a, b] = items.map((i) => i.size[0] / i.size[1]) as [number, number];
      if (Math.abs(a / b - 1) > 0.01)
        out.push(
          `before and after have to show the same piece in the same shape (${items.map((i) => i.size.join(' x ')).join(' and ')}): give both the same "crop" in material.json, or "show": "both"`,
        );
    }
    if (
      x.show === 'both' &&
      shot.acts.some((a) => ['ring', 'arrow', 'light', 'mark', 'name', 'wipe', 'lean'].includes(a.act))
    )
      out.push('with "both" nothing is pointed at: show one of the two for that');
    for (const a of shot.acts)
      if (a.act === 'wipe' && a.to !== undefined && !(typeof a.to === 'number' && a.to >= 0 && a.to <= 1))
        out.push('"wipe": "to" is 0 to 1');
    return out;
  },
  draw: (p) => <Picture {...p} />,
};
