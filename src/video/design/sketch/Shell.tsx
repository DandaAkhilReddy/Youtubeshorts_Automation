import React from 'react';
import {useCurrentFrame} from 'remotion';
import {clamp01} from '../../kit/anim';
import {unit} from '../../kit/seed';
import {useOnPhoto} from '../../kit/surface';
import {hexToRgba, theme, dimTo} from '../../theme';
import type {CardShellProps} from '../types';
import {boilOf, drawn, handLoop, handPatch, hatch, type Room, type Stroke} from './hand';
import {CLEAR, FIRST_PASS, Flicks, HIT_RING, PAD, SECOND_LIT, SECOND_PASS, UNDERLINE, Underline, WASH, WASH_REST, enterInk, keepOut, passInsets, tone} from './marker';
import {FILL_INSET, firstWeight, shellInk} from './fill';
import {ART_SYMBOLS, symbolOf} from './symbols/kinds';
import {SymbolShell, symbolContext} from './symbols/Symbol';

// What a shell is drawn with besides its outline lives in marker.tsx, which the symbols share without importing this.
export * from './marker';

/** Corner radius of the look for a box of this scale: as round as the look's on a full-size box, a little tighter on a small one. */
const radiusFor = (scale: number): number => theme.card.radius * Math.max(0.75, scale);

/** The wash of a box: laid on a little off the outline, the way a highlighter never quite follows a marker line; never off the box. */
export function washPatch(o: {w: number; h: number; scale: number; seed: number; boil: number}): string {
  const shift = {x: (unit(o.seed, 3) < 0.5 ? -1 : 1) * WASH.shift.x * (0.5 + 0.5 * unit(o.seed, 13)), y: (unit(o.seed, 4) < 0.5 ? -1 : 1) * WASH.shift.y * (0.4 + 0.6 * unit(o.seed, 14))};
  return handPatch(o.w, o.h, {inset: WASH.inset, radius: radiusFor(o.scale) * 0.9, seed: o.seed, boil: o.boil, shift, jitter: WASH.jitter});
}

/** Everything a shell draws round a box, for a box `w` x `h` at `scale` with this seed, on this boil: the strokes, as the shell draws them. */
export function shellStrokes(o: {w: number; h: number; scale: number; seed: number; boil: number; text: CardShellProps['text']; ring?: boolean}): {first: Stroke; second: Stroke; ring: Stroke | null; border: number} {
  const {w, h, seed, boil} = o;
  const size = Math.max(0.7, Math.min(1, o.scale));
  const border = theme.card.border * size;
  const radius = radiusFor(o.scale);
  const keep = keepOut(w, h, o.text, border);
  const room = (half: number): Room => ({w, h, keep, clear: CLEAR, half});
  const inset = passInsets(border);
  // Each box is started somewhere near its top left corner, the second pass somewhere across from the first.
  const start = unit(seed, 1) * 0.3 - 0.08;
  const first = handLoop(w, h, {...FIRST_PASS, inset: inset.first, radius: radius * FIRST_PASS.round, seed, boil, start, room: room((border * FIRST_PASS.width) / 2)});
  const second = handLoop(w, h, {
    ...SECOND_PASS,
    inset: inset.second,
    radius: radius * SECOND_PASS.round,
    seed: seed + 7,
    boil,
    start: start + 0.42 + 0.16 * unit(seed, 2),
    // Kept as clear as it is when it is drawn widest, while highlighted: a highlight does not move it.
    room: room((border * (SECOND_PASS.width + SECOND_LIT)) / 2),
  });
  const ring = o.ring === false ? null : handLoop(w, h, {...HIT_RING, radius: Math.max(6, radius - 2), seed: seed + 29, boil, start: 0.35 + 0.3 * unit(seed, 9), room: room(border / 2)});
  return {first, second, ring, border};
}

/**
 * The box of the whiteboard. Its outline is two passes of a marker in the box's colour, each a loop with bowed
 * sides and corners of its own that runs on past where it started; inside is a highlighter wash of the same
 * colour, laid on a little off the outline. The strokes boil (see hand.ts), so the board looks alive while
 * nothing happens. A box draws itself: the first pass strokes in, the second follows, then the wash.
 *
 * Every state is a mark a presenter would make with a marker: highlighted is a stronger wash, the second pass gone
 * over in the highlight's colour and, where the box has room under its text, a bold underline; hit by a message is
 * a ring scribbled inside the outline; a changed value is three short strokes flicked into its top left corner;
 * failed is a red scribble across it; dimmed is fainter ink. All of it is drawn inside the box.
 */
export const SketchShell: React.FC<CardShellProps> = (props) => {
  const symbol = props.art ? ART_SYMBOLS[props.art] : symbolOf(props.kind);
  const frame = useCurrentFrame();
  const onPhoto = useOnPhoto();
  const shell = symbol && (symbol.fits?.(symbolContext(props, frame)) ?? true) ? <SymbolShell {...props} def={symbol} /> : <BoxShell {...props} />;
  return onPhoto ? (
    <>
      <OverlayCard w={props.w} h={props.h} scale={props.scale} appear={props.appear} dim={props.dim} />
      {shell}
    </>
  ) : (
    shell
  );
};

/**
 * The card a box is drawn on over a photo: the look's overlay card filling the box, its corners round, lifted off the
 * photo by a soft shadow. It comes in with the box's outline and fades a little with the box when it is dimmed. It
 * fills exactly the box the layout measured: the marker is drawn on it where it is drawn on the board.
 */
export const OverlayCard: React.FC<{w: number; h: number; scale: number; appear: number; dim: number}> = ({w, h, scale, appear, dim}) => {
  const card = theme.overlay;
  const shown = clamp01(appear * 1.4);
  if (shown <= 0.002) return null;
  const radius = Math.min(card.radius * Math.max(0.6, Math.min(1, scale)), Math.min(w, h) / 2);
  const lift = Math.max(0.6, Math.min(1, scale));
  return (
    <div
      data-overlay-card="true"
      style={{
        position: 'absolute',
        inset: 0,
        borderRadius: radius,
        backgroundColor: hexToRgba(card.card, card.alpha),
        boxShadow: `0 ${(10 * lift).toFixed(1)}px ${(26 * lift).toFixed(1)}px rgba(${card.shadowRgb}, ${card.shadow}), 0 ${(2 * lift).toFixed(1)}px ${(5 * lift).toFixed(1)}px rgba(${card.shadowRgb}, ${Number((card.shadow * 0.6).toFixed(3))})`,
        opacity: Number((shown * dimTo(clamp01(dim), 0.12)).toFixed(4)),
      }}
    />
  );
};

/** The plain box of the whiteboard: a kind it draws no symbol for (`box`), and the block of a lane without one. */
const BoxShell: React.FC<CardShellProps> = (props) => {
  const {w, h, scale, color, glowColor, glow, pulse, ping, changed, failed, dim, appear, seed, clip, text, children} = props;
  const frame = useCurrentFrame();
  const boil = boilOf(frame);
  const shown = clamp01(appear);
  const down = clamp01(failed);
  // Filled by what the box is and outlined in dark ink in a look that fills its pictures; else washed and outlined in its colour.
  const look = shellInk(props);
  const ink = look.line;
  const fade = dimTo(clamp01(dim), 0.68);
  const {first, second, ring, border} = shellStrokes({w, h, scale, seed, boil, text, ring: pulse > 0.01 || ping !== undefined});
  // On a board `appear` is the outline being drawn, from its first frame to its last: the second pass follows the
  // first closely, the wash comes with them, and what is inside fades in whole over a few frames (`enterInk`).
  const enter = theme.tempo.board?.enter;
  const firstDrawn = enter ? shown : clamp01(shown / 0.62);
  const secondDrawn = enter ? clamp01((shown - 0.12) / 0.88) : clamp01((shown - 0.22) / 0.6);
  const washIn = enter ? shown : clamp01((shown - 0.55) / 0.4);
  const inkIn = enter ? enterInk(shown, enter) : 1;

  const wash = look.body;
  // A filled body lies under the first pass all the way to it; a wash is laid on a little off the outline.
  const fillAt = passInsets(theme.card.border * Math.max(0.7, Math.min(1, scale))).first + FILL_INSET;
  const patch = look.filled ? handPatch(w, h, {inset: fillAt, radius: radiusFor(scale) * FIRST_PASS.round, seed, boil, shift: {x: 0, y: 0}, jitter: 0}) : washPatch({w, h, scale, seed, boil});
  // A highlight goes over the second pass in its own colour, so its colour shows on every box, with room under the text or not.
  const lit = clamp01(glow);
  const secondInk = lit > 0.01 ? tone(ink, glowColor, lit) : ink;

  const strokeOf = (stroke: Stroke, share: number, width: number, colour: string, opacity: number, key: string): React.ReactNode =>
    share > 0.002 ? (
      <path key={key} d={stroke.d} fill="none" stroke={colour} strokeWidth={width} strokeLinecap="round" strokeLinejoin="round" opacity={opacity} {...drawn(stroke, share)} />
    ) : null;

  return (
    <div style={{position: 'absolute', inset: 0}}>
      <svg width={w + 2 * PAD} height={h + 2 * PAD} viewBox={`${-PAD} ${-PAD} ${w + 2 * PAD} ${h + 2 * PAD}`} style={{position: 'absolute', left: -PAD, top: -PAD, overflow: 'visible'}}>
        {washIn > 0.002 ? <path d={patch} fill={wash} opacity={washIn * dimTo(clamp01(dim), 0.45)} /> : null}
        {down > 0.01 ? strokeOf(hatch(w, h, {seed, boil, spacing: 16, margin: 9}), clamp01(down * 1.25), 3.4, theme.fail, 0.6 * fade, 'hatch') : null}
        {strokeOf(first, firstDrawn, border * FIRST_PASS.width * firstWeight(), ink, fade, 'first')}
        {strokeOf(second, secondDrawn, border * (SECOND_PASS.width + SECOND_LIT * lit), secondInk, (0.8 + 0.2 * lit) * fade, 'second')}
        {glow > 0.01 ? <Underline w={w} h={h} below={text.bottom} seed={seed} boil={boil} share={glow} color={glowColor} width={border * UNDERLINE} opacity={fade} /> : null}
        {ring && pulse > 0.01 ? strokeOf(ring, clamp01(pulse * 1.8), border, glowColor, clamp01(pulse * 2.4), 'ring') : null}
        {/* The ring of a pulse on a board: whole, closing on the box from outside and opening again about its middle. */}
        {ring && ping ? (
          <g transform={`translate(${(w / 2).toFixed(2)} ${(h / 2).toFixed(2)}) scale(${ping.scale.toFixed(4)}) translate(${(-w / 2).toFixed(2)} ${(-h / 2).toFixed(2)})`}>
            <path d={ring.d} fill="none" stroke={glowColor} strokeWidth={border / ping.scale} strokeLinecap="round" strokeLinejoin="round" opacity={Number(clamp01(ping.strength).toFixed(4))} />
          </g>
        ) : null}
        {changed > 0.01 ? <Flicks w={w} h={h} seed={seed} boil={boil} share={changed} color={color} width={border} passes={[first, second]} text={text} /> : null}
      </svg>
      <div style={{position: 'absolute', inset: 0, clipPath: clip, opacity: dimTo(clamp01(dim), 0.5) * inkIn}}>{children}</div>
    </div>
  );
};
