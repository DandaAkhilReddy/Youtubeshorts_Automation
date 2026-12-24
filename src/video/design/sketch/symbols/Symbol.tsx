import React from 'react';
import {useCurrentFrame} from 'remotion';
import {clamp01} from '../../../kit/anim';
import type {Box, Point} from '../../../kit/geometry';
import {unit} from '../../../kit/seed';
import {theme, dimTo} from '../../../theme';
import {IDLE, type CardShellProps} from '../../types';
import {ROOM_SLACK, boilOf, drawn, handLoop, handPatchRim, handRim, hatch, smooth, type Room, type Stroke} from '../hand';
import {FILL_INSET, firstWeight, shellInk} from '../fill';
import {CLEAR, FIRST_PASS, Flicks, HIT_RING, PAD, SECOND_LIT, SECOND_PASS, UNDERLINE, Underline, WASH, enterInk, keepOut, passInsets, tone} from '../marker';
import {headRing, personPlace, type Ink, type Mark, type SymbolContext, type SymbolDef} from './kinds';
import {PersonArms, PersonFigure, bodyRegion} from './Person';

/** The boxes the ink of the text of a box reaches: what NodeCard hands as `text.ink`, without the square of an icon it does not draw. */
export const textInkOf = (text: CardShellProps['text']): Box[] => text.ink.filter((box) => box.w > 0 && box.h > 0);

/**
 * Everything a symbol is drawn from, for a box as its shell is handed it, at `frame` of its scene. Its marker boils on
 * the scene's beat, as every line on the board does; whatever it does of itself (a person breathing, blinking and
 * turning its hourglass over, a globe turning, a light flickering) runs on the video's clock (`clock`; the scene's
 * frame when it is not handed one), so that two scenes drawing it at one moment draw it alike. A box that is down is
 * worried, whatever the scene says it is doing.
 */
export function symbolContext(p: Pick<CardShellProps, 'w' | 'h' | 'scale' | 'seed' | 'text' | 'emblem' | 'activity' | 'clock'> & Partial<Pick<CardShellProps, 'failed' | 'glow' | 'dial'>>, frame: number): SymbolContext {
  const size = Math.max(0.7, Math.min(1, p.scale));
  const border = theme.card.border * size;
  const inset = passInsets(border);
  const text = textInkOf(p.text);
  const edge = (pick: (box: Box) => number, most: (...values: number[]) => number, none: number): number => (text.length ? most(...text.map(pick)) : none);
  const clock = p.clock ?? frame;
  const acting = p.activity ?? IDLE;
  const down = clamp01(p.failed ?? 0);
  return {
    w: p.w,
    h: p.h,
    inset: inset.first,
    gap: inset.second - inset.first,
    border,
    radius: theme.card.radius * Math.max(0.75, p.scale),
    emblem: p.emblem ?? null,
    text,
    top: edge((b) => b.cy - b.h / 2, Math.min, p.h / 2),
    bottom: edge((b) => b.cy + b.h / 2, Math.max, p.h / 2),
    left: edge((b) => b.cx - b.w / 2, Math.min, p.w / 2),
    right: edge((b) => b.cx + b.w / 2, Math.max, p.w / 2),
    below: p.text.bottom,
    seed: p.seed,
    boil: boilOf(frame),
    frame: clock,
    t: Math.floor(clock / 2) * 2,
    activity: down > acting.worried ? {...acting, worried: down} : acting,
    glow: clamp01(p.glow ?? 0),
    down,
    board: theme.tempo.board !== undefined,
    dial: p.dial ?? null,
    filled: theme.fills !== null,
  };
}

/** How far outside the top left corner of a symbol's outline the flicks of a changed value are aimed from. */
export const FLICK_AIM = 3;

/**
 * Where the flicks of a changed value come from: just outside the top left corner of the symbol's own outline (its
 * first pass), which need not be the box's: the body of a padlock or of a plug stands well below the top of its box.
 * A symbol whose outline has a bare corner there names the corner of the part it is flicked into (`SymbolDef.corner`).
 */
export function flickCorner(first: Stroke, corner?: Point): Point {
  if (corner) return {x: Math.max(0, corner.x - FLICK_AIM), y: Math.max(0, corner.y - FLICK_AIM)};
  const line = first.line ?? [];
  if (line.length === 0) return {x: 0, y: 0};
  return {x: Math.max(0, Math.min(...line.map((p) => p.x)) - FLICK_AIM), y: Math.max(0, Math.min(...line.map((p) => p.y)) - FLICK_AIM)};
}

const f = (n: number): string => n.toFixed(1);
const signed = (seed: number, index: number): number => unit(seed, index) * 2 - 1;
const distanceToBox = (p: Point, b: Box): number => Math.hypot(Math.max(b.cx - b.w / 2 - p.x, 0, p.x - b.cx - b.w / 2), Math.max(b.cy - b.h / 2 - p.y, 0, p.y - b.cy - b.h / 2));

/** Points no more than `spacing` px apart along straight pieces through `points`. */
function densify(points: readonly Point[], closed: boolean, spacing = 1.2): Point[] {
  const all = closed ? [...points, points[0]!] : [...points];
  const out: Point[] = [all[0]!];
  for (let k = 1; k < all.length; k++) {
    const [a, b] = [all[k - 1]!, all[k]!];
    const count = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / spacing));
    for (let j = 1; j <= count; j++) out.push({x: a.x + ((b.x - a.x) * j) / count, y: a.y + ((b.y - a.y) * j) / count});
  }
  return out;
}

/**
 * Where a mark may be drawn: inside the box, and `CLEAR` px of clean board from the ink of the text (and the room an
 * underline keeps), its own half width and the slack of the board's checks included.
 */
const clearOf = (p: Point, half: number, w: number, h: number, keep: readonly Box[]): boolean =>
  p.x >= half && p.y >= half && p.x <= w - half && p.y <= h - half && keep.every((box) => distanceToBox(p, box) >= half + CLEAR + ROOM_SLACK);

/** The colours of the inks a symbol is drawn with, for a box of this colour in this state. */
export type Palette = Record<Ink, string> & {/** The box's own colour, as it is before a failure turns its marker red. */ own: string};

/**
 * One mark of a symbol, drawn by hand: its points waver on every boil, and where it would come near the text it is
 * cut short (a `whole` one, or one that is filled, is left out instead). Lines are drawn smoothly through their
 * points unless they are `sharp`.
 */
export function MarkPath({mark, c, keep, palette, index}: {mark: Mark; c: SymbolContext; keep: readonly Box[]; palette: Palette; index: number}): React.ReactElement | null {
  const wobble = c.seed + 131 * (c.boil + 1) + 17 * index;
  if (mark.kind === 'dot') {
    const centre = {x: mark.c.x + signed(wobble, 1) * 0.3, y: mark.c.y + signed(wobble, 2) * 0.3};
    if (!mark.free && !clearOf(centre, mark.r + c.border * 0.3, c.w, c.h, keep)) return null;
    const colour = palette[mark.ink ?? 'box'];
    return <circle cx={f(centre.x)} cy={f(centre.y)} r={mark.r.toFixed(2)} fill={mark.hollow ? theme.panel : colour} stroke={colour} strokeWidth={(c.border * 0.5).toFixed(2)} opacity={mark.opacity ?? 1} />;
  }
  const jitter = mark.jitter ?? 0.5;
  const points = mark.points.map((p, k) => ({x: p.x + signed(wobble, 2 * k) * jitter, y: p.y + signed(wobble, 2 * k + 1) * jitter}));
  const width = c.border * mark.width;
  const stroke = width > 0 ? palette[mark.ink ?? 'box'] : 'none';
  // On a filled picture the marker is dark, but what is filled in the box's marker keeps the box's own colour.
  const fillInk = mark.fill ? (mark.fill.ink === 'box' && c.filled ? palette.own : palette[mark.fill.ink]) : null;
  const fill = mark.fill ? (mark.fill.ink === 'panel' ? theme.panel : tone(theme.panel, fillInk!, mark.fill.share)) : 'none';
  const path = (pts: readonly Point[], closed: boolean): string => (mark.sharp ? `${pts.map((p, k) => `${k === 0 ? 'M' : 'L'} ${f(p.x)} ${f(p.y)}`).join(' ')}${closed ? ' Z' : ''}` : smooth(pts, closed));
  const attrs = {fill, stroke, strokeWidth: width > 0 ? width.toFixed(2) : undefined, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const, opacity: mark.opacity ?? 1};
  if (mark.free) return <path d={path(points, mark.closed ?? false)} {...attrs} />;
  const dense = densify(mark.closed ? smoothSample(points, true) : mark.sharp ? points : smoothSample(points, false), mark.closed ?? false);
  const ok = dense.map((p) => clearOf(p, Math.max(width / 2, 0.5), c.w, c.h, keep));
  if (ok.every(Boolean)) return <path d={path(points, mark.closed ?? false)} {...attrs} />;
  if (mark.whole || mark.closed || mark.fill) return null;
  // Cut short where it would come near the text: the pieces of it that keep clear, each long enough to be a stroke.
  const runs: Point[][] = [];
  let run: Point[] = [];
  dense.forEach((p, k) => {
    if (ok[k]) run.push(p);
    else if (run.length) (runs.push(run), (run = []));
  });
  if (run.length) runs.push(run);
  const kept = runs.filter((r) => r.length > 4);
  if (kept.length === 0) return null;
  return <path d={kept.map((r) => r.map((p, k) => `${k === 0 ? 'M' : 'L'} ${f(p.x)} ${f(p.y)}`).join(' ')).join(' ')} {...attrs} fill="none" />;
}

/** Points along the smooth curve `smooth` draws through `points`, a few to each piece. */
function smoothSample(points: readonly Point[], closed: boolean): Point[] {
  const n = points.length;
  if (n < 3) return [...points];
  const at = (i: number): Point => (closed ? points[((i % n) + n) % n]! : points[Math.min(n - 1, Math.max(0, i))]!);
  const out: Point[] = [];
  const pieces = closed ? n : n - 1;
  for (let i = 0; i < pieces; i++) {
    const [p0, p1, p2, p3] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
    const c1 = {x: p1.x + (p2.x - p0.x) / 6, y: p1.y + (p2.y - p0.y) / 6};
    const c2 = {x: p2.x - (p3.x - p1.x) / 6, y: p2.y - (p3.y - p1.y) / 6};
    for (let k = 0; k < 6; k++) {
      const t = k / 6;
      const u = 1 - t;
      out.push({x: u * u * u * p1.x + 3 * u * u * t * c1.x + 3 * u * t * t * c2.x + t * t * t * p2.x, y: u * u * u * p1.y + 3 * u * u * t * c1.y + 3 * u * t * t * c2.y + t * t * t * p2.y});
    }
  }
  if (!closed) out.push(points[n - 1]!);
  return out;
}

/**
 * The two passes of the marker round a symbol, as its shell draws them on this boil: round the symbol's own outline
 * (`SymbolDef.outline`), the second further in, both making way for the text (`keep`, the boxes `keepOut` makes of
 * it) as the whiteboard's box does.
 */
export function symbolPasses(c: SymbolContext, def: SymbolDef, keep: readonly Box[]): {first: Stroke; second: Stroke} {
  const {w, h, seed, boil, border} = c;
  const room = (half: number): Room => ({w, h, keep, clear: CLEAR, half});
  const start = unit(seed, 1) * 0.3 - 0.08;
  const first = handRim(def.outline(c, c.inset), {overshoot: FIRST_PASS.overshoot, drift: FIRST_PASS.drift, lead: FIRST_PASS.lead, bow: FIRST_PASS.bow, bowOut: FIRST_PASS.bowOut, jitter: FIRST_PASS.jitter, seed, boil, start, room: room((border * FIRST_PASS.width) / 2)});
  const second = handRim(def.outline(c, c.inset + c.gap), {
    overshoot: SECOND_PASS.overshoot,
    drift: SECOND_PASS.drift,
    lead: SECOND_PASS.lead,
    bow: SECOND_PASS.bow,
    jitter: SECOND_PASS.jitter,
    seed: seed + 7,
    boil,
    start: start + 0.42 + 0.16 * unit(seed, 2),
    room: room((border * (SECOND_PASS.width + SECOND_LIT)) / 2),
  });
  return {first, second};
}

/**
 * A box drawn as the symbol of its kind (kinds.ts). Everything the whiteboard's box does, it does to its symbol: the
 * two passes of the marker run round the symbol's outline and make way for the text, the highlighter wash fills it,
 * a highlight goes over the second pass in its colour and underlines the text where there is room, a hit scribbles a
 * ring (round the head of a person), a changed value is flicked into the top left corner of the symbol, a box that is
 * down is scribbled out in red (a person looks worried instead), a dimmed one is fainter, and it is drawn in as a box
 * is. The symbol never leaves the box the layout gave it, so arrows, badges, marks and notes land where they always did.
 */
export const SymbolShell: React.FC<CardShellProps & {def: SymbolDef}> = (props) => {
  const {w, h, color, glowColor, glow, pulse, ping, changed, failed, dim, appear, seed, clip, text, children, def} = props;
  const frame = useCurrentFrame();
  const c = symbolContext(props, frame);
  // The clip's id is drawn from the box itself, never from where it sits in the page: a frame is drawn the same in a
  // Short, a lesson and a contact sheet. Two boxes that share it are the same box drawn on the same boil, clipped alike.
  const clipId = `symbol-${props.art ? `art-${props.art}` : (props.kind ?? 'none')}-${seed}-${Math.round(w)}x${Math.round(h)}-${c.boil}`;
  const {boil, border} = c;
  const shown = clamp01(appear);
  const down = clamp01(failed);
  // The body and the outline: filled by what the box is and outlined in dark ink in a look that fills its pictures,
  // washed in the box's own colour and outlined in it otherwise (fill.ts).
  const look = shellInk(props);
  const ink = look.line;
  const fade = dimTo(clamp01(dim), 0.68);
  const washFade = dimTo(clamp01(dim), 0.45);
  const lit = clamp01(glow);
  const palette: Palette = {
    box: ink,
    text: theme.text,
    glow: glowColor,
    panel: theme.panel,
    neutral: theme.neutral,
    fail: theme.fail,
    dial: props.dial?.color ?? color,
    lid: theme.fills?.lid ?? tone(theme.panel, color, 0.2),
    own: color,
  };

  // As the whiteboard's box keeps its strokes clear of its text, so does a symbol, and its marks.
  const textOnly = {...text, ink: c.text};
  const keep = keepOut(w, h, textOnly, border);
  const room = (half: number): Room => ({w, h, keep, clear: CLEAR, half});
  const {first, second} = symbolPasses(c, def, keep);

  // Drawn in as a box is: the outline first, the second pass after it, the wash with them, what is inside a moment later.
  const enter = theme.tempo.board?.enter;
  const firstDrawn = enter ? shown : clamp01(shown / 0.62);
  const secondDrawn = enter ? clamp01((shown - 0.12) / 0.88) : clamp01((shown - 0.22) / 0.6);
  const washIn = enter ? shown : clamp01((shown - 0.55) / 0.4);
  const inkIn = enter ? enterInk(shown, enter) : 1;

  const wash = look.body;
  const shift = {x: (unit(seed, 3) < 0.5 ? -1 : 1) * WASH.shift.x * (0.5 + 0.5 * unit(seed, 13)) * 0.6, y: (unit(seed, 4) < 0.5 ? -1 : 1) * WASH.shift.y * (0.4 + 0.6 * unit(seed, 14)) * 0.6};
  const silhouette = def.outline(c, WASH.inset);
  // A filled body lies under the first pass of the marker, all the way to it; a wash is laid on a little off it.
  const patch = look.filled ? smooth(def.outline(c, c.inset + FILL_INSET), true) : handPatchRim(silhouette, {seed, boil, shift, jitter: WASH.jitter});
  const secondInk = lit > 0.01 ? tone(ink, glowColor, lit) : ink;
  // A person: its arms go behind its body, its head in front of it (Person.tsx).
  const person = def.character === 'person' ? personPlace(c) : null;

  const strokeOf = (stroke: Stroke, part: number, width: number, colour: string, opacity: number, key: string): React.ReactNode =>
    part > 0.002 ? <path key={key} d={stroke.d} fill="none" stroke={colour} strokeWidth={width} strokeLinecap="round" strokeLinejoin="round" opacity={opacity} {...drawn(stroke, part)} /> : null;
  const marksOf = (list: readonly Mark[] | undefined, offset: number): React.ReactNode =>
    (list ?? []).map((mark, k) => <MarkPath key={`${offset}-${k}`} mark={mark} c={c} keep={keep} palette={palette} index={offset + k} />);

  // The ring of a hit: round a person's head, or in the part of the symbol its label is written on.
  const ringing = pulse > 0.01 || ping !== undefined;
  let ring: {stroke: Stroke; centre: Point; dx: number; dy: number} | null = null;
  if (ringing && person) {
    ring = {stroke: handRim(headRing(person), {...HIT_RING, outward: false, bow: 0.8, overshoot: 40, seed: seed + 29, boil, start: 0.35 + 0.3 * unit(seed, 9), room: room(border / 2)}), centre: {x: person.hx, y: person.hy}, dx: 0, dy: 0};
  } else if (ringing) {
    // Scribbled in the part of the symbol its label is written on, which always holds the text with room for the ring
    // to swing clear of it, inside the box.
    const part = def.ring?.(c) ?? {x: 0, y: 0, w, h};
    const room = CLEAR + border + ROOM_SLACK + 2;
    const x0 = Math.max(0, Math.min(part.x, c.left - room));
    const y0 = Math.max(0, Math.min(part.y, c.top - room));
    const x1 = Math.min(w, Math.max(part.x + part.w, c.right + room));
    const y1 = Math.min(h, Math.max(part.y + part.h, c.bottom + room));
    const region = {x: x0, y: y0, w: x1 - x0, h: y1 - y0};
    const local = keep.map((box) => ({...box, cx: box.cx - region.x, cy: box.cy - region.y}));
    const inset = Math.min(HIT_RING.inset, 0.2 * Math.min(region.w, region.h));
    const stroke = handLoop(region.w, region.h, {...HIT_RING, inset, radius: Math.max(6, c.radius - 2), seed: seed + 29, boil, start: 0.35 + 0.3 * unit(seed, 9), room: {w: region.w, h: region.h, keep: local, clear: CLEAR, half: border / 2}});
    ring = {stroke, centre: {x: region.x + region.w / 2, y: region.y + region.h / 2}, dx: region.x, dy: region.y};
  }

  // The symbol itself: what stands behind it, the wash, the passes of the marker and its marks, in that order. A
  // person is faded as one drawing (its arms, its body, its head), and its body is clipped clear of its head, so the
  // line of its neck never shows through its face however faint the person is drawn, dimmed, coming in or going.
  const headClipId = `${clipId}-head`;
  const body = (fadeOf: number, washOf: number): React.ReactNode => (
    <>
      <g clipPath={person ? `url(#${headClipId})` : undefined}>{bodyOf(fadeOf, washOf)}</g>
      {person ? <PersonFigure c={c} place={person} palette={palette} opacity={inkIn} /> : null}
    </>
  );
  const bodyOf = (fadeOf: number, washOf: number): React.ReactNode => (
    <>
      <g opacity={inkIn * fadeOf}>{marksOf(def.behind?.(c), 0)}</g>
      {person ? <PersonArms c={c} place={person} palette={palette} sleeve={tone(wash, ink, 0.12)} opacity={inkIn * fadeOf} /> : null}
      {washIn > 0.002 ? <path d={patch} fill={wash} opacity={washIn * washOf} /> : null}
      <g opacity={inkIn * fadeOf}>{marksOf(def.under?.(c), 100)}</g>
      {down > 0.01 && !person ? <g clipPath={`url(#${clipId})`}>{strokeOf(hatch(w, h, {seed, boil, spacing: 16, margin: 9}), clamp01(down * 1.25), 3.4, theme.fail, 0.6 * fadeOf, 'hatch')}</g> : null}
      {strokeOf(first, firstDrawn, border * FIRST_PASS.width * firstWeight(), ink, fadeOf, 'first')}
      {strokeOf(second, secondDrawn, border * (SECOND_PASS.width + SECOND_LIT * lit), secondInk, (0.8 + 0.2 * lit) * fadeOf, 'second')}
      <g opacity={inkIn * fadeOf}>{marksOf(def.marks?.(c), 200)}</g>
    </>
  );

  return (
    <div style={{position: 'absolute', inset: 0}}>
      <svg width={w + 2 * PAD} height={h + 2 * PAD} viewBox={`${-PAD} ${-PAD} ${w + 2 * PAD} ${h + 2 * PAD}`} style={{position: 'absolute', left: -PAD, top: -PAD, overflow: 'visible'}}>
        <defs>
          <clipPath id={clipId}>
            <path d={smooth(silhouette.map((p) => ({x: p.x - p.nx * 2, y: p.y - p.ny * 2})), true)} />
          </clipPath>
          {person ? (
            <clipPath id={headClipId}>
              <path d={bodyRegion(c, person, {x: -PAD, y: -PAD, w: w + 2 * PAD, h: h + 2 * PAD})} clipRule="evenodd" />
            </clipPath>
          ) : null}
        </defs>
        {/* On a board a dimmed wash is as faint as a dimmed line, so the person's group takes the dimming whole. */}
        {person ? <g opacity={fade}>{body(1, Math.min(1, washFade / fade))}</g> : body(fade, washFade)}
        {glow > 0.01 ? <Underline w={w} h={h} below={text.bottom} seed={seed} boil={boil} share={glow} color={glowColor} width={border * UNDERLINE} opacity={fade} /> : null}
        {ring && pulse > 0.01 ? <g transform={`translate(${f(ring.dx)} ${f(ring.dy)})`}>{strokeOf(ring.stroke, clamp01(pulse * 1.8), border, glowColor, clamp01(pulse * 2.4), 'ring')}</g> : null}
        {ring && ping ? (
          <g transform={`translate(${f(ring.centre.x)} ${f(ring.centre.y)}) scale(${ping.scale.toFixed(4)}) translate(${f(-ring.centre.x + ring.dx)} ${f(-ring.centre.y + ring.dy)})`}>
            <path d={ring.stroke.d} fill="none" stroke={glowColor} strokeWidth={border / ping.scale} strokeLinecap="round" strokeLinejoin="round" opacity={Number(clamp01(ping.strength).toFixed(4))} />
          </g>
        ) : null}
        {changed > 0.01 && !person ? <Flicks w={w} h={h} seed={seed} boil={boil} share={changed} color={color} width={border} passes={[first, second]} text={textOnly} from={flickCorner(first, def.corner?.(c))} /> : null}
      </svg>
      <div style={{position: 'absolute', inset: 0, clipPath: clip, opacity: dimTo(clamp01(dim), 0.5) * inkIn}}>{children}</div>
    </div>
  );
};
