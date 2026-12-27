/**
 * A photographed plate under the camera, with our software on its screens in true perspective: a dark backing, the
 * canvas warped onto the screen under the photo, the screen's shade multiplied over it, the photo with its screens cut
 * out, the glare, a little bloom. Everything inside a Plate is in the photograph's own px.
 */
import type {CSSProperties, ReactNode} from 'react';
import {Img, staticFile} from 'remotion';
import type {Layer, Quad4} from '../core/types';
import {Glass, onQuad, type Quad} from '../ui/screen';
import type {Pt} from '../ui/time';
import {H, W} from '../core/zones';
import {camCss, drift, type Cam} from './camera';
import {Keep} from './Keep';
import {grown, inflate, plateOf, quadOf, screenOf, tallOf, under} from './plates';

export const Warp = ({
  quad,
  w,
  h,
  style,
  children,
}: {
  quad: Quad;
  w: number;
  h: number;
  style?: CSSProperties;
  children?: ReactNode;
}) => (
  <div
    style={{
      position: 'absolute',
      left: 0,
      top: 0,
      width: w,
      height: h,
      transformOrigin: '0 0',
      transform: onQuad(w, h, quad).css,
      overflow: 'hidden',
      ...style,
    }}
  >
    {children}
  </div>
);

const at = ([left, top, width, height]: Layer['box']): CSSProperties => ({
  position: 'absolute',
  left,
  top,
  width,
  height,
});

export type ScreenLook = {
  /** How much the room takes off the panel's white (0..1). */
  dim?: number;
  /** How strongly the lamp and the window lie on the glass (0..1). */
  lamp?: number;
  /** The glow of the lit panel on its bezel and the air round it: a colour, and 0..1. */
  bloom?: string;
  bloomAlpha?: number;
};
/** A laptop in a room: the panel a little under paper white, the lamp and the window on its glass, a soft bloom. */
export const LAPTOP: ScreenLook = {dim: 0.12, lamp: 1, bloom: '#C9D6FF', bloomAlpha: 0.3};
/** A monitor in a dark hall: nearly its own light only. */
export const MONITOR: ScreenLook = {dim: 0.03, lamp: 0.25, bloomAlpha: 0.55};
export const TERMINAL: ScreenLook = {...MONITOR, bloom: '#3FD0E0', bloomAlpha: 0.4};
export const PHONE: ScreenLook = {dim: 0.08, lamp: 0.7, bloom: '#C9D6FF', bloomAlpha: 0.16};

/** Text out of focus: its letters are not drawn, only their shadows. Cheap, a CSS blur is not. Lines and pictures stay sharp: a picture is prepared soft. */
const softText = (blur: number) =>
  `.kit-soft-${blur}, .kit-soft-${blur} * {-webkit-text-fill-color: transparent !important; text-shadow: 0 0 ${blur / 10}px currentColor !important}`;

/** One screen's glass: what lies under the photo. */
type OneScreen = ReturnType<typeof screenOf>;
const Under = ({s, screen, t, look}: {s: OneScreen; screen: ReactNode; t: number; look: ScreenLook}) => {
  const [w, h] = s.canvas;
  const soft = s.soft
    ? Math.round((20 * s.soft * w) / Math.hypot(s.quad[1][0] - s.quad[0][0], s.quad[1][1] - s.quad[0][1]))
    : 0; // a shadow's blur is two sigma; tenths of a canvas px
  return (
    <>
      {soft > 0 && <style>{softText(soft)}</style>}
      <Warp quad={inflate(s.quad, 5 + under(s))} w={16} h={16} style={{background: '#090A0D'}} />
      {screen && (
        <Warp quad={inflate(s.quad, under(s))} w={w} h={h}>
          <div
            data-canvas=""
            className={soft ? `kit-soft-${soft}` : undefined}
            style={{position: 'absolute', left: 0, top: 0, width: w, height: h}}
          >
            {screen}
          </div>
          <Glass width={w} height={h} shift={(t * 60) % (w * 2)} dim={look.dim ?? 0.1} lamp={look.lamp ?? 1} />
        </Warp>
      )}
      {s.shade && <Img src={staticFile(s.shade.file)} style={{...at(s.shade.box), mixBlendMode: 'multiply'}} />}
    </>
  );
};

/** The glow of a lit panel on its bezel and the air round it. Drawn over whatever lies on the photo, as light is. */
const Bloom = ({s, look}: {s: OneScreen; look: ScreenLook}) => {
  const {canvas, quad} = s;
  const [w, h] = canvas;
  const alpha = (look.bloomAlpha ?? 0.5) * (s.bloom ?? 1);
  if (!look.bloom || alpha <= 0) return null;
  return (
    <Warp
      quad={quad}
      w={w}
      h={h}
      style={{
        overflow: 'visible',
        mixBlendMode: 'screen',
        opacity: alpha,
        boxShadow: `0 0 ${w * 0.05}px ${w * 0.008}px ${look.bloom}, 0 0 ${w * 0.16}px ${w * 0.02}px ${look.bloom}`,
      }}
    />
  );
};

/** A soft light the screen throws onto what is under it. */
const Spill = ({quad, color, alpha}: {quad: Quad; color: string; alpha: number}) => {
  const w = quad[1][0] - quad[0][0];
  const h = quad[3][1] - quad[0][1];
  const cx = (quad[0][0] + quad[2][0]) / 2;
  const bottom = (quad[2][1] + quad[3][1]) / 2;
  return (
    <div
      style={{
        position: 'absolute',
        left: cx - w * 0.68,
        top: bottom - h * 0.18,
        width: w * 1.36,
        height: h * 0.72,
        borderRadius: '50%',
        background: `radial-gradient(ellipse at 50% 30%, ${color} 0%, transparent 68%)`,
        opacity: alpha,
        mixBlendMode: 'screen',
        maskImage: 'linear-gradient(180deg, transparent 0%, #000 30%)',
        WebkitMaskImage: 'linear-gradient(180deg, transparent 0%, #000 30%)',
      }}
    />
  ); // its round top never shows on a dark screen
};

export type PlateProps = {
  name: string;
  cam: Cam;
  /** The UI on the plate's one screen, at the manifest's canvas size. Without any UI the photo's dark screen shows. */
  screen?: ReactNode;
  /** For a plate with several screens: {silver: <…/>, black: <…/>}. */
  screens?: Record<string, ReactNode>;
  /** The shot's clock: drifts the glass reflection. */
  t?: number;
  spill?: string;
  spillAlpha?: number;
  /** 0..1 darkens the photo (not the screens); below 0 brightens it. */
  dim?: number;
  look?: ScreenLook;
  /** What the words are about: 'screen', or quads in plate px. The clearance check holds it inside the subject area. */
  keep?: 'screen' | Quad[];
  /** Drawn over the photo and under bloom and spill, in plate px: hands, a pose, anything lying on the desk. */
  over?: ReactNode;
  /** Drawn over everything, in plate px: print, lights, labels. */
  children?: ReactNode;
  style?: CSSProperties;
};

/**
 * A thing that stands free, whole, in a room out of focus of the stage's own size (render/wide.py): the room, the shade it
 * throws there and on the table, its glass inside its round body. It turns towards us and slides a little, its room less.
 */
const Standing = ({name, cam, screen, t = 0, dim = 0, look = {}, children}: Omit<PlateProps, 'screens'>) => {
  const e = plateOf(name);
  const {
    room,
    body,
    stand: [x, y, bw, bh],
    ground,
  } = e.wide!;
  const s = screenOf(name);
  const filter = Math.abs(dim) > 0.001 ? `brightness(${1 - dim})` : undefined;
  const [px, py] = [x + bw / 2, y + bh / 2];
  const turn = -8 + 5 * (1 - Math.exp(-Math.max(0, t) / 3));
  const all: CSSProperties = {position: 'absolute', left: 0, top: 0, width: e.size[0], height: e.size[1]};
  const shade = (box: Layer['box'], stops: string) => (
    <div style={{...at(box), background: `radial-gradient(ellipse at 50% 50%, ${stops}, transparent 70%)`}} />
  );
  return (
    <>
      <Img
        src={staticFile(room)}
        style={{
          position: 'absolute',
          left: -48,
          top: -27,
          width: W + 96,
          height: H + 54,
          filter,
          transform: `translateX(${drift(t) * 0.35}px)`,
        }}
      />
      <div
        style={{
          ...all,
          transformOrigin: '0 0',
          transform: `${camCss(cam)} translate(${px}px, ${py}px) perspective(2600px) rotateY(${turn}deg) translate(${-px}px, ${-py}px)`,
        }}
      >
        {shade([x - bw * 0.45, y - bh * 0.06, bw * 2.05, bh * 1.2], 'rgba(6,5,8,.62) 0%, rgba(6,5,8,.42) 40%')}
        {ground && shade([x - bw * 0.12, y + bh - 34, bw * 1.36, 84], 'rgba(4,3,5,.92) 0%, rgba(4,3,5,.6) 38%')}
        <div
          style={{
            ...all,
            clipPath: `inset(${y + 5}px ${e.size[0] - x - bw + 5}px ${e.size[1] - y - bh + 5}px ${x + 5}px round 66px)`,
          }}
        >
          <Under s={s} screen={screen} t={t} look={look} />
        </div>
        <Img src={staticFile(e.photo)} data-photo={name} style={{...at(body), filter}} />
        {screen && <Bloom s={s} look={{...look, bloomAlpha: (look.bloomAlpha ?? 0.5) * 0.25}} />}
        {children}
      </div>
    </>
  );
};

export const Plate = ({
  name,
  cam,
  screen,
  screens,
  t = 0,
  spill,
  spillAlpha = 0.14,
  dim = 0,
  look = {},
  keep,
  over,
  children,
  style,
}: PlateProps) => {
  const e = plateOf(name);
  const [w, h] = e.size;
  const ui: Record<string, ReactNode> = screens ?? (screen ? {main: screen} : {});
  const lit = Object.keys(ui).length > 0;
  const filter = Math.abs(dim) > 0.001 ? `brightness(${1 - dim})` : undefined;
  // the taller photograph; where only the photo has grown, the old one with its screens cut out lies on it
  const whole: Layer['box'] = [0, 0, w, h];
  if (e.wide) return <Standing {...{name, cam, t, dim, look, children}} screen={ui.main} />;
  const cut = lit && e.fg ? e.fg : null;
  const front = cut ? grown(cut, whole) : grown(e.photo, whole);
  const under = cut && !tallOf(cut, whole) ? tallOf(e.photo, whole) : null;
  const kept = keep === 'screen' ? Object.keys(ui).map((id) => quadOf(name, id)) : (keep ?? []);
  return (
    <div
      style={{
        position: 'absolute',
        left: 0,
        top: 0,
        width: w,
        height: h,
        transformOrigin: '0 0',
        transform: camCss(cam),
        isolation: 'isolate',
        ...style,
      }}
    >
      {under && <Img src={staticFile(under.file)} data-photo={name} style={{...at(under.box), filter}} />}
      {lit &&
        Object.keys(e.screens).map((id) => <Under key={id} s={screenOf(name, id)} screen={ui[id]} t={t} look={look} />)}
      {<Img src={staticFile(front.file)} data-photo={under ? undefined : name} style={{...at(front.box), filter}} />}
      {lit &&
        Object.entries(e.screens).map(
          ([id, s]) =>
            s.glare && (
              <Img key={id} src={staticFile(s.glare.file)} style={{...at(s.glare.box), mixBlendMode: 'screen'}} />
            ),
        )}
      {over}
      {lit &&
        Object.keys(ui).map((id) => (
          <div key={id}>
            <Bloom s={screenOf(name, id)} look={look} />
            {spill && screenOf(name, id).bloom !== 0 && (
              <Spill quad={quadOf(name, id)} color={spill} alpha={spillAlpha * (screenOf(name, id).bloom ?? 1)} />
            )}
          </div>
        ))}
      {children}
      {kept.map((q, i) => (
        <Keep key={i} id={`${name}${i || ''}`} quad={q} />
      ))}
    </div>
  );
};

/** A photographed object that is a layer of its own (a phone that buzzes): photos.json `float`. */
export type FloatData = {
  place: [number, number, number];
  size: [number, number];
  centre: Pt;
  layer: Layer;
  screen: {quad: Quad4; canvas: Pt; shade: Layer | null; glare: Layer | null};
};
export const Floating = ({
  float,
  screen,
  t,
  rot,
  dx,
  dy,
  look = PHONE,
}: {
  float: FloatData;
  screen: ReactNode;
  t: number;
  rot: number;
  dx: number;
  dy: number;
  look?: ScreenLook;
}) => {
  const [x, y, k] = float.place;
  const [w, h] = float.size;
  const full = {position: 'absolute', left: 0, top: 0, width: w, height: h} as const;
  return (
    <div style={{...full, transformOrigin: '0 0', transform: `translate(${x}px, ${y}px) scale(${k})`}}>
      <div
        style={{
          ...full,
          transformOrigin: `${float.centre[0]}px ${float.centre[1]}px`,
          transform: `translate(${dx}px, ${dy}px) rotate(${rot}deg)`,
          isolation: 'isolate',
        }}
      >
        <Under s={float.screen} screen={screen} t={t} look={look} />
        <Img src={staticFile(float.layer.file)} style={at(float.layer.box)} />
        {float.screen.glare && (
          <Img
            src={staticFile(float.screen.glare.file)}
            style={{...at(float.screen.glare.box), mixBlendMode: 'screen'}}
          />
        )}
        <Bloom s={float.screen} look={look} />
      </div>
    </div>
  );
};

/** A radial glow in plate px (screen blended), for lights, sweeps and arrivals. */
export const Glow = ({
  x,
  y,
  rx,
  ry = rx,
  color,
  alpha,
}: {
  x: number;
  y: number;
  rx: number;
  ry?: number;
  color: string;
  alpha: number;
}) =>
  alpha <= 0.001 ? null : (
    <div
      style={{
        position: 'absolute',
        left: x - rx,
        top: y - ry,
        width: 2 * rx,
        height: 2 * ry,
        borderRadius: '50%',
        background: `radial-gradient(ellipse at 50% 50%, ${color} 0%, transparent 70%)`,
        opacity: alpha,
        mixBlendMode: 'screen',
      }}
    />
  );
