/**
 * The presenter as a LAYER in front of the film: the film fills the screen and never darkens; they slide up from the bottom
 * edge, talk, and slide down again. Their pictures: public/film/<film>-<lang>/host/<moment>/f-0000.webp ...
 */
import {Img, staticFile} from 'remotion';
import type {PlannedMoment} from '../core/types';
import {H, PRESENTER, PRESENTER_LEFT, type Side} from '../core/zones';
import {backOut, clamp} from '../ui/time';
import {FULL} from './Stage';

/** Which moments have their pictures (made by render/host.mjs); the others get a grey figure. */
export type Hosts = Record<
  string,
  {
    dir: string;
    /** Folder of the pictures, when it is not the moment's id (a full video made of Shorts). */ id?: string;
    version: string;
    canvas: [number, number];
    /** Picture shown on the moment's first frame, and how many there are. */ offset: number;
    frames: number;
    /** In a room: pictures with its light, and where the hair begins (shares of the canvas). */ fit?: boolean;
    /** The light is made while the film is drawn (Lit.tsx); how much of the canvas' height the pictures have. */ live?: number;
    head?: {top: number; mid: number};
  }
>;
/** How far below their place they are (0 = in place). They are there from the film's very first frame, and with `stay` to the moment's last. */
export const slide = (f: number, m: {from: number; to: number; stay?: boolean}): number => {
  const {slideIn, slideOut, top} = PRESENTER;
  const AWAY = H - top + 60;
  const up = m.from === 0 ? 1 : backOut(clamp((f - m.from + 1) / slideIn), 0.5);
  const down = m.stay ? 0 : clamp((f - (m.to - slideOut) + 1) / slideOut) ** 2;
  return (1 - up + down) * AWAY;
};
export const Host = ({f, moment, hosts, side}: {f: number; moment: PlannedMoment; hosts: Hosts; side?: Side}) => {
  const {k, top} = PRESENTER;
  const left = side ? PRESENTER_LEFT[side] : PRESENTER.left;
  // the soft shadow was made for the upright stage: the same picture, moved with them
  const r = k / 0.75;
  const shade = side
    ? {position: 'absolute' as const, left: left - 130 * r, top: top - 1015 * r, width: 1080 * r, height: 1920 * r}
    : FULL;
  const h = hosts[moment.id];
  const n = String(h ? clamp(f - moment.from + h.offset, 0, h.frames - 1) : 0).padStart(4, '0');
  return (
    <div style={{...FULL, transform: `translateY(${slide(f, moment)}px)`}}>
      <Img
        src={staticFile(h ? `${h.dir}/shadow/${h.id ?? moment.id}/s-${n}.webp` : 'presenter/figure-shadow.webp')}
        style={shade}
      />
      {h ? (
        <Img
          src={staticFile(`${h.dir}/host/${h.id ?? moment.id}/f-${n}.webp`)}
          style={{position: 'absolute', left, top, width: h.canvas[0] * k, height: h.canvas[1] * k}}
        />
      ) : (
        <Img src={staticFile('presenter/figure.webp')} style={shade} />
      )}
    </div>
  );
};
