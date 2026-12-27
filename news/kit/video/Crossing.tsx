/**
 * A message leaves one machine and arrives at another (core/crossing.ts finds the places): a second photograph comes in from
 * the right, the first makes room for it, and the message flies over the dark edge between them. Each picture is a stage of
 * its own while it is drawn, so shots, screens and cameras draw in it as they are.
 */
import {actsOf} from '../core/acts';
import {CROSSING} from '../core/crossing';
import type {Cross, PlannedShot, ShotProps, WideView} from '../core/types';
import {FPS, FULL_W, H, paneStage, paneZone, SUBJECT} from '../core/zones';
import {SHOTS} from '../shots';
import {clamp, easeInOut, lerp, prog, type Pt} from '../ui/time';
import {DataChip, Packet, pointAlong} from '../ui/Travel';
import {screenPoint} from './plates';
import {camOf, partsOf} from './ScreenShot';
import {FULL, OnPane} from './Stage';

const propsOf = (x: PlannedShot, t: number, zone: ShotProps['zone']): ShotProps => ({
  t: Math.max(t - x.zero / FPS, -0.5),
  f: Math.round(t * FPS),
  shot: x,
  acts: actsOf(x.acts),
  cut: (x.from - x.zero) / FPS,
  end: (x.to - x.zero) / FPS,
  zone,
});
const draw = (x: PlannedShot, t: number, zone: ShotProps['zone']) => SHOTS[x.use]!.draw(propsOf(x, t, zone));
/** On the way from one view to another: the photograph itself moves in a straight line, not the points the views were made round. */
const between = (a: WideView, b: WideView, p: number): WideView => {
  const m = (u: number, v: number) => u + (v - u) * p;
  const corner = (v: WideView): Pt => [v.at[0] - v.focus[0] * v.s, v.at[1] - v.focus[1] * v.s];
  const [c, d, s] = [corner(a), corner(b), m(a.s, b.s)];
  return {
    s,
    focus: b.focus,
    at: [m(c[0], d[0]) + b.focus[0] * s, m(c[1], d[1]) + b.focus[1] * s],
    crop: b.crop,
    pane: true,
  };
};
/** A part of a machine's screen in px of the whole frame: the message leaves a bubble in its middle, a printed line at the edge of the screen, clear of its words, and meets the other end at its beginning. */
const placeOf = (x: PlannedShot, t: number, left: number, w: number, part: string | undefined, leaves: boolean): Pt => {
  paneStage(w);
  const p = propsOf(x, t, paneZone(w));
  const r = part ? partsOf(x, p.acts)[part] : undefined;
  const at: Pt = r
    ? screenPoint(
        x.plate,
        camOf(p, p.t, {sway: 0}),
        r.rect.x + (leaves ? (part!.startsWith('line') ? 0.965 : 0.5) * r.rect.w : -14),
        r.rect.y + r.rect.h / 2,
        r.screen,
      )
    : [w / 2, 470];
  paneStage(null);
  return [left + clamp(at[0], 16, w - 16), at[1]];
};

const COLOR = {cyan: '#5FE3F2', violet: '#A98BFF', amber: '#FFC56B', green: '#6FE3B0'};
/** The light and its words are one thing; a thin thread stays, so the eye still sees what came from where. */
const Message = ({m, from, to, t}: {m: Cross['message']; from: Pt; to: Pt; t: number}) => {
  const p = prog(t, m.at / FPS, (m.frames - 3) / FPS);
  if (p <= 0) return null;
  const path: Pt[] = m.back ? [to, from] : [from, to];
  const arc = -150;
  const u = 0.45 * p + 0.55 * easeInOut(p); // on its way from the first frame, softly there at the last
  const land = (m.at + m.frames) / FPS;
  const gone = prog(t, land - 1 / FPS, 0.12);
  // the words are gone on the very frame on which the second machine writes them: never two of the same
  const words = clamp(((land - 1 / FPS - t) * FPS) / 3) * clamp((p - 0.2) / 0.1); // and a light leaves first, so that they lie on nothing they come from
  const calm = 1 - 0.55 * prog(t, land + 0.15, 0.4);
  const line = Array.from({length: 41}, (_, i) => pointAlong(path, (u * i) / 40, arc))
    .map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`)
    .join('');
  const c = COLOR[m.tone];
  const [ex, ey] = pointAlong(path, u, arc);
  // 54 px letters, smaller for a longer text, 36 at least; the words never leave the frame
  const size = m.chip ? clamp(560 / (m.chip.length * 0.6), 36, 54) : 0;
  const half = ((m.chip?.length ?? 0) * 0.6 * size) / 2 + size;
  // they come to lie on the words that wait for them, not in front of them
  const lies = m.to && !m.back ? (half - size * 0.3) * easeInOut(clamp((p - 0.45) / 0.55)) : 0;
  const dx = clamp(ex + lies, half + 24, FULL_W - half - 24) - ex;
  return (
    <>
      <svg width={FULL_W} height={H} style={{position: 'absolute', left: 0, top: 0}}>
        <g opacity={calm}>
          <path d={line} fill="none" stroke="#06202A" strokeOpacity=".4" strokeWidth="11" strokeLinecap="round" />
          <path d={line} fill="none" stroke={c} strokeWidth="5" strokeLinecap="round" />
          <circle cx={path[0]![0]} cy={path[0]![1]} r="10" fill={c} />
        </g>
        {gone > 0 && (
          <circle
            cx={ex}
            cy={ey}
            r={10 + 13 * gone * (1 - prog(t, land + 0.1, 0.25))}
            fill={c}
            fillOpacity={gone < 1 ? 0.6 : calm}
          />
        )}
      </svg>
      {p < 1 && (
        <Packet
          id="cross"
          path={path}
          progress={u}
          arc={arc}
          tone={m.tone}
          scale={1.4}
          opacity={prog(t, m.at / FPS - 0.01, 0.07)}
          width={FULL_W}
          height={H}
        />
      )}
      {m.chip && words > 0 && (
        <div style={{position: 'absolute', left: ex + dx, top: ey, transform: 'translate(-50%, -50%)', opacity: words}}>
          <DataChip text={m.chip} tone={m.tone} size={size} />
        </div>
      )}
    </>
  );
};

/** `t`: seconds of the film. */
export const Crossing = ({shot, t}: {shot: PlannedShot; t: number}) => {
  const {other, view, edge, opens, message} = shot.cross!;
  const f = t * FPS;
  const p = easeInOut(clamp((f - opens + 1) / CROSSING.open));
  if (p <= 0) return <>{draw(shot, t, SUBJECT)}</>;
  const half = CROSSING.gap / 2;
  const at = Math.round(lerp(FULL_W + half, edge, p));
  const [left, right] = [edge - half, FULL_W - edge - half];
  const first = {
    ...shot,
    viewFrom: undefined,
    ...(view && shot.view ? {view: between(shot.view, view, p), crop: view.crop ?? shot.crop} : {}),
  };
  const settled = view ? {...first, view} : first;
  return (
    <div style={{...FULL, background: '#05070B'}}>
      <OnPane x={0} w={at - half}>
        {draw(first, t, paneZone(at - half))}
      </OnPane>
      <OnPane x={edge + half} w={right} dx={at - edge}>
        {draw(other, t, paneZone(right))}
      </OnPane>
      <Message
        m={message}
        t={t}
        from={placeOf(settled, t, 0, left, message.from, true)}
        to={placeOf(other, t, edge + half, right, message.to, false)}
      />
    </div>
  );
};
