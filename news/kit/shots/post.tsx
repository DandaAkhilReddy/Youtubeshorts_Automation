/** A real post, headline or page: a clean picture of it as a card that lands softly; the marker runs under the spoken words. Several of a set land on each other. */
import {Img, staticFile} from 'remotion';
import {actsOf, PAST} from '../core/acts';
import type {Acts, PlannedAct, PlannedShot, ShotDef, ShotProps} from '../core/types';
import {hash, clamp, easeOut, lerp, prog} from '../ui/time';
import type {ShotExtras} from '../core/schema';
import {
  aboutOf,
  camera,
  Counter,
  enlargedIn,
  extraOf,
  isReal,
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
  type Item,
  type Look,
} from './real';

type Extra = {
  pile?: boolean;
  /** A "reel" film, in both layouts: the real picture shown last lies soft behind the page (the plan names it). */ under?: string;
};
const LOOK: Look = {wide: 984, page: true, most: MOST.post};
/** How far the card before looks out over the next one. */
const EDGE = 54;
const lookOf = (shot: PlannedShot): Look => {
  const n = itemsOf(shot.plate).length;
  return n > 1 && extraOf<Extra>(shot).pile !== false ? {...LOOK, wide: 930, head: EDGE * (n - 1)} : LOOK;
};
const labelOf = (shot: PlannedShot) =>
  extraOf(shot).label ?? (itemsOf(shot.plate).length > 1 ? 'Real pages' : 'Real page');
const F = 1 / 30;
/** When the i-th card lands: those no `next` brings are there from the start. */
const landsAt = (i: number, n: number, acts: Acts): number => {
  const next = acts.list.filter((a) => a.act === 'next');
  const k = i - (n - next.length);
  return k < 0 ? PAST : next[k]!.at;
};
/** The card on top at time t. */
const topAt = (t: number, n: number, acts: Acts): number => {
  let top = 0;
  for (let i = 0; i < n; i++) if (landsAt(i, n, acts) <= t + 1e-6) top = i;
  return top;
};
/** The card an action is about: the one that lies on top when it happens. */
const itemFor = (shot: PlannedShot) => {
  const items = itemsOf(shot.plate);
  const acts = actsOf(shot.acts);
  return (a: PlannedAct): Item => items[topAt(a.at + 2 * F, items.length, acts)] ?? items[0]!;
};
const lastItem = (shot: PlannedShot): Item => {
  const items = itemsOf(shot.plate);
  return (
    items[topAt((shot.to - shot.zero) * F, items.length, actsOf(shot.acts.filter((a) => a.frame < shot.to)))] ??
    items[0]!
  );
};
const aboutLast = (shot: PlannedShot) => {
  const find = itemFor(shot);
  const mine = lastItem(shot);
  return aboutOf({...shot, acts: shot.acts.filter((a) => find(a) === mine)}, () => mine);
};

/** That picture: a photograph, or the middle one of a video. */
const softOf = (name: string | undefined): string | undefined => {
  if (!name) return undefined;
  const {
    photo,
    real: {files},
  } = itemsOf(name)[0]!;
  return files?.[Math.floor(files.length / 2)] ?? photo;
};
const plateItem = (shot: PlannedShot): Item => itemsOf(shot.plate)[0]!;

const Post = (p: ShotProps) => {
  const {t, shot, acts, zone} = p;
  const items = itemsOf(shot.plate);
  const x = extraOf<Extra>(shot);
  const label = labelOf(shot);
  const n = items.length;
  const top = topAt(t, n, acts);
  const find = itemFor(shot);
  const about = aboutLast(shot);
  const main = lastItem(shot);
  const come = shot.before ? 1 : prog(t, 0.12, 0.2);
  const now = camera(p, items[top]!.size, lookOf(shot), label, items[top] === main ? about : null);
  const near = clamp((now.frame.card.s / now.whole - 1.12) / 0.2); // 1: closer than the whole page
  return (
    <Scene p={p} item={items[0]!} soft={softOf(x.under)}>
      {items.map((item, i) => {
        const at = landsAt(i, n, acts);
        const first = at <= PAST;
        const land = first ? (shot.before ? 1 : easeOut(prog(t, -2 * F, 0.6))) : easeOut(prog(t, at - 2 * F, 0.5));
        if (land <= 0) return null;
        // how many lie on it already, coming softly
        const under = items.slice(i + 1).reduce((v, _, k) => {
          const a = landsAt(i + 1 + k, n, acts);
          return v + (a <= PAST ? 1 : easeOut(prog(t, a - F, 0.45)));
        }, 0);
        const gone = x.pile === false ? Math.min(1, under) : 0;
        if (gone >= 1 || (near >= 1 && under >= 1)) return null;
        const {frame} = camera(p, item.size, lookOf(shot), label, item === main ? about : null);
        const {box: b, s} = frame.card;
        const still = Math.min(1, now.whole / s) ** 2;
        const rot = (n > 1 ? (hash(i, 3) - 0.5) * 3.4 : -0.7) * still;
        const lift = onWhole(zone) ? 0 : (1 - land) * 44; // there the caption is close under it
        const round = b.w > 1060 ? 0 : 14;
        const [above, below] = [frame.card.y < -2, frame.card.y + item.size[1] * s > b.h + 2]; // the page goes on there
        const pile = x.pile === false ? 0 : under;
        return (
          <div
            key={i}
            style={{
              position: 'absolute',
              left: b.x,
              top: b.y,
              width: b.w,
              height: b.h,
              opacity: (first ? 1 : Math.min(1, land * 4)) * (1 - gone),
              transform: `perspective(2800px) translate(${-gone * 1100 + pile * 14 * (i % 2 ? 1 : -1)}px, ${lift + (pile > 0 ? Math.min(1, pile) * (now.frame.card.box.y - b.y) - pile * EDGE : 0)}px) rotateX(${lerp(11, 1.6, land) * still}deg) rotateY(${(lerp(-9, -2.6, land) + 0.5 * Math.min(t, 5)) * still}deg) rotate(${rot + pile * 0.9 * (i % 2 ? 1 : -1)}deg) scale(${lerp(1.045, 1, land) * (1 - 0.03 * pile)})`,
              transformOrigin: '50% 0',
            }}
          >
            <div
              style={{
                position: 'absolute',
                left: 0,
                top: 0,
                width: b.w,
                height: b.h,
                borderRadius: round,
                boxShadow: `0 ${lerp(120, 34, land)}px ${lerp(150, 80, land)}px ${lerp(0, 6, land)}px rgba(0,0,0,.5), 0 6px 18px rgba(0,0,0,.35)`,
              }}
            />
            <div
              data-canvas=""
              style={{
                position: 'absolute',
                left: 0,
                top: 0,
                width: b.w,
                height: b.h,
                borderRadius: round,
                overflow: 'hidden',
                background: item.real.dark ? '#10151F' : '#fff',
              }}
            >
              {/* the picture and the marker in one layer: the ink stays dark under the pen */}
              <div
                data-leaves=""
                style={{
                  position: 'absolute',
                  left: 0,
                  top: 0,
                  transform: `translate(${frame.card.x}px, ${frame.card.y}px)`,
                }}
              >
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
                <Marks t={t} item={item} acts={acts} s={s} ct={0} mine={(a) => find(a) === item} />
                {i === top && <KeepOn p={p} b={item === main ? about : null} s={s} />}
              </div>
              {(above || below) && (
                <div
                  style={{
                    position: 'absolute',
                    left: 0,
                    top: 0,
                    width: b.w,
                    height: b.h,
                    background: `linear-gradient(180deg, rgba(14,20,34,${above ? 0.3 : 0}) 0, rgba(14,20,34,0) 70px, rgba(14,20,34,0) ${b.h - 70}px, rgba(14,20,34,${below ? 0.3 : 0}) ${b.h}px)`,
                  }}
                />
              )}
              {/* what lies on it takes its light */}
              {pile > 0 && (
                <div
                  style={{
                    position: 'absolute',
                    left: 0,
                    top: 0,
                    width: b.w,
                    height: b.h,
                    background: `rgba(10,14,24,${0.34 * Math.min(1.5, pile)})`,
                  }}
                />
              )}
            </div>
          </div>
        );
      })}
      <Round
        shot={shot}
        frame={now.frame}
        zone={zone}
        label={label}
        come={come}
        source={sourceOf(shot, items[top]!)}
        item={items[top]!}
      />
      {extraOf(shot).count && near < 1 && <Counter t={t} acts={acts} c={extraOf(shot).count!} zone={zone} />}
    </Scene>
  );
};

export const post: ShotDef & ShotExtras = {
  own: ownOf,
  enlarged: (shot, zone) =>
    enlargedIn(shot, 'post', plateItem(shot), lookOf(shot), labelOf(shot), aboutOf(shot, itemFor(shot)), zone),
  settle: (shot, zone) => settleOf(shot, zone, lookOf(shot), labelOf(shot)),
  use: 'post',
  does: 'a real post, headline, document or page as a clean card with its source; the marker goes over the spoken words. A set: several one after the other, as a pile. `plate` is "film.id", made by real/import.py',
  fields: {
    ...FIELDS,
    pile: 'a set: true (usual), each lands on the one before; false: that one slides away',
    under:
      'only in a "reel" film: the piece whose soft picture lies behind the page; usual: the real picture shown last (the plan names it)',
  },
  acts: {
    land: {does: 'only heard: the card comes down (at "@start")', sound: 'card@-18', args: {}, frames: 6},
    next: {
      does: 'the next one of the set lands; the last ones wait, in order',
      sound: 'card@-18',
      args: {},
      frames: 12,
    },
    ...POINT_ACTS,
  },
  parts: () => PARTS,
  framing: (shot, crop, zone) =>
    shapeOf(lastItem(shot).size, extraOf(shot), crop, zone, lookOf(shot), labelOf(shot), aboutLast(shot)),
  check: (shot, plate) => {
    const real = (plate as unknown as Item).real;
    const out = problemsOf(shot, 'post', real ? itemFor(shot) : () => plate as never, lookOf(shot), labelOf(shot));
    if (!real) return out;
    const next = shot.acts.filter((a) => a.act === 'next').length;
    if (next >= itemsOf(shot.plate).length)
      out.push(
        `"next" comes ${next} times, but ${shot.plate} has ${itemsOf(shot.plate).length} ${itemsOf(shot.plate).length > 1 ? 'pages, and the first is there from the start' : 'page: a set has several'}`,
      );
    const under = extraOf<Extra>(shot).under;
    if (under !== undefined && !(typeof under === 'string' && isReal(under)))
      out.push(`"under" is a real piece, "film.id", not ${JSON.stringify(under)}`);
    if (extraOf<Extra>(shot).pile !== undefined && typeof extraOf<Extra>(shot).pile !== 'boolean')
      out.push('"pile" is true or false');
    return out;
  },
  draw: (p) => <Post {...p} />,
};
