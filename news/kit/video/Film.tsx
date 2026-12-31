/** Plays a plan.json: the shot on this frame, one finish over it (vignette, grain), the presenter in front at their moments, the caption, the name. */
import {Img, staticFile, useCurrentFrame} from 'remotion';
import {actsOf} from '../core/acts';
import {setLook} from '../core/look';
import {shaken, type Hit} from '../core/shake';
import type {Photos, Plan, PlannedShot} from '../core/types';
import {END_SCREEN, FPS, PRESENTER, setStage, W, WIDE, placeOf} from '../core/zones';
import {Crossing} from './Crossing';
import {isEnd, sideOf, wideZone} from './wide';
import {SHOTS} from '../shots';
import {pictureOf} from '../shots/clip';
import {itemsOf} from '../shots/real';
import {easeOut, prog} from '../ui/time';
import {CaptionBoard} from './CaptionBoard';
import {Captions} from './Captions';
import {Smear} from './fx';
import {Host, slide, type Hosts} from './Host';
import {Alone, Behind, BigLine, type Rooms, Split} from './Layouts';
import {Measure} from './Measure';
import {Watermark, Zones} from './Overlays';
import {setPhotos} from './plates';
import {FULL} from './Stage';

export type FilmProps = {
  plan: Plan;
  photos: Photos;
  channel: {name: string; portrait: string; motto?: string};
  hosts: Hosts;
  /** The room behind the presenter, for moments with a layout of their own. */
  rooms?: Rooms;
  captions: boolean;
  host: boolean;
  /** Prints where things are, for kit.mjs check. */
  check: boolean;
  zones: boolean;
  /** kit.mjs captions: the captions alone; `presenter` on their chest. */
  captionsOnly?: boolean;
  presenter?: boolean;
};
const WHIP = 6;
/** The effects of a piece that go over the edge of its own picture: see-through pictures in front of the presenter or behind them, and hits that shake everything but the caption and the name. */
type Over = {front?: string; behind?: string; shake?: Hit[]};
const Layer = ({shot, f, which}: {shot: PlannedShot; f: number; which: 'front' | 'behind'}) => {
  const id = (shot.extra as Over)[which];
  const file = id ? itemsOf(id)[0]?.real.files?.[pictureOf(shot, f)] : undefined;
  // a picture with nothing in it is the file "none.webp": it is not laid down at all
  return file && !file.endsWith('/none.webp') ? <Img src={staticFile(file)} style={FULL} /> : null;
};

export const Film = ({
  plan,
  photos,
  channel,
  hosts,
  rooms,
  captions,
  host,
  check,
  zones,
  captionsOnly,
  presenter,
}: FilmProps) => {
  setStage(plan.format, plan.form, plan.upper);
  setPhotos(photos);
  setLook({gold: plan.gold, ...(plan.clock ? {clock: plan.clock} : {}), motto: '', ...channel});
  const f = useCurrentFrame();
  if (captionsOnly) return <CaptionBoard f={f} cards={plan.cards} presenter={!!presenter} />;
  const shot = plan.shots.find((x) => f >= x.from && f < x.to) ?? plan.shots[plan.shots.length - 1]!;
  const next = plan.shots[plan.shots.indexOf(shot) + 1];
  const moment = plan.moments.find((m) => f >= m.from && f < m.to);
  const draw = (x: PlannedShot, t: number) => {
    if (x.cross && !moment) return <Crossing shot={x} t={t} />;
    const def = SHOTS[x.use];
    if (!def) throw new Error(`no shot type "${x.use}" (does its file compile?)`);
    return def.draw({
      t: t - x.zero / FPS,
      f,
      shot: x,
      acts: actsOf(x.acts),
      cut: (x.from - x.zero) / FPS,
      end: (x.to - x.zero) / FPS,
      zone: WIDE ? wideZone(plan, x.moment) : placeOf(x),
    });
  };
  const t = f / FPS;
  const style = moment?.style;
  // caption and name lie on the presenter's chest: they come and go with it, else they would cross the face
  const goes =
    moment && !style && !WIDE && (f >= moment.to - PRESENTER.slideOut || f < moment.from + PRESENTER.slideIn)
      ? slide(f, moment)
      : 0;
  const chest = {...FULL, ...(goes ? {transform: `translateY(${goes}px)`} : {})};
  // a caption that begins while they leave stands at the usual place, as soon as the head is below it
  const fresh =
    goes > 0 &&
    f >= moment!.to - PRESENTER.slideOut &&
    (plan.cards.find((c) => f >= c.from && f < c.to)?.from ?? 0) >= moment!.to - PRESENTER.slideOut;
  const inRoom =
    moment && style
      ? {f, moment, host: host ? hosts[moment.id] : undefined, room: rooms?.[moment.id], figure: host}
      : null;
  // a whip: the last two frames of the old picture fly out to the left, the first frames of the new one land from the right
  const leaving = next?.enter === 'whip' && f >= shot.to - 2;
  const landing = shot.enter === 'whip' && f < shot.from + WHIP;
  const side = (ts: number) =>
    leaving
      ? -W * 0.5 * prog(ts, (shot.to - 2) / FPS, 2 / FPS)
      : W * 0.5 * (1 - easeOut(prog(ts, (shot.from - 1) / FPS, WHIP / FPS)));
  const whip = (ts: number) => (
    <div style={{...FULL, transform: `translateX(${side(ts)}px) scale(1.02)`}}>
      {/* the picture beside it: itself again, too fast to be read */}
      {[-1, 0, 1].map((k) => (
        <div key={k} style={{...FULL, transform: `translateX(${k * W}px) scaleX(${k ? -1 : 1})`}}>
          {draw(shot, ts)}
        </div>
      ))}
    </div>
  );
  const world = (
    <>
      <div key={shot.id} style={FULL}>
        {leaving || landing ? (
          <Smear t={t} samples={10} shutter={0.9} soften={[14, 0]}>
            {whip}
          </Smear>
        ) : (
          draw(shot, t)
        )}
      </div>
      {inRoom && <Behind {...inRoom} />}
      <Layer shot={shot} f={f} which="behind" />
      {inRoom && (style === 'split' ? <Split {...inRoom} /> : <Alone {...inRoom} />)}
      <Layer shot={shot} f={f} which="front" />
    </>
  );
  const hits = (shot.extra as Over).shake;
  const hit = hits && shaken(hits, pictureOf(shot, f));
  return (
    <div style={{...FULL, overflow: 'hidden', background: '#05070B'}}>
      {hit ? (
        <div style={{...FULL, transform: `translate(${hit.x}px, ${hit.y}px) scale(${hit.scale})`}}>{world}</div>
      ) : (
        world
      )}
      <div
        style={{
          ...FULL,
          background: 'radial-gradient(ellipse 82% 78% at 50% 46%, transparent 62%, rgba(4,6,12,.3) 100%)',
        }}
      />
      {/* the grain was made upright: laid side by side, never stretched */}
      {(WIDE ? [0, 1080] : [0]).map((x) => (
        <Img
          key={x}
          src={staticFile(`gen/grain${(f - shot.from) % 8}.png`)}
          style={{
            ...FULL,
            ...(WIDE ? {left: x, width: 1080, height: 1920} : {}),
            mixBlendMode: 'overlay',
            opacity: 0.22,
          }}
        />
      ))}
      {host && moment && !style && (
        <Host f={f} moment={moment} hosts={hosts} side={WIDE ? sideOf(plan, moment.id) : undefined} />
      )}
      <div style={chest}>
        {captions && !fresh && <Captions f={f} cards={plan.cards} presenter={!!moment} style={style} />}
        <Watermark
          presenter={!!moment}
          style={style}
          side={
            !WIDE
              ? undefined
              : moment
                ? sideOf(plan, moment.id)
                : shot.moment && isEnd(plan, shot.moment)
                  ? 'left'
                  : undefined /* it stays where it is when the presenter leaves the last picture */
          }
        />
      </div>
      {captions && fresh && goes > 420 && <Captions f={f} cards={plan.cards} presenter={false} />}
      {captions && moment?.big && <BigLine f={f} big={moment.big} />}
      {zones &&
        WIDE &&
        moment &&
        isEnd(plan, moment.id) &&
        END_SCREEN.map(([x0, y0, x1, y1], i) => (
          <div
            key={i}
            style={{
              position: 'absolute',
              left: x0,
              top: y0,
              width: x1 - x0,
              height: y1 - y0,
              boxSizing: 'border-box',
              border: '4px dashed rgba(255,255,255,.8)',
              background: 'rgba(255,255,255,.08)',
            }}
          />
        ))}
      {zones && <Zones presenter={!!moment} style={style} />}
      {check && <Measure f={f} />}
    </div>
  );
};
