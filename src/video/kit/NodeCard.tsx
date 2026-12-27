import React from 'react';
import type {NodeArt, NodeKind} from '../../core/storyboard';
import {design} from '../design';
import type {Activity, Design} from '../design/types';
import {dataRowBox} from '../scenes/diagram/layout';
import type {Dial, MarkState, Redraw} from '../scenes/diagram/state';
import {COLOR_HEX, theme, dimTo} from '../theme';
import {clamp01, easeOut} from './anim';
import type {Box} from './geometry';
import {StatusMark} from './icons';
import {CARD, MARK, badgeBox, cardIconSize, cardSwell, fitCardText, markAround, portBox} from './card';
import {seedOf} from './seed';
import {canDraw, textWidth, type Fitted, type FontName} from './text';

export {ROW_SIZE} from './card';

/** Space between the icon, the label and the second line of a card. */
const GAP = 4;

/**
 * How the letters of a face sit in a line of text, in ems of the size it is drawn at. The browser centres a face's
 * `ascent` and `descent` in the height of a line; from the baseline, its letters reach `top` up and `bottom` down,
 * which only the few listed in `low` come near: every other letter reaches no further down than `flat`, a round
 * letter's curve just under the line. The first and last letters of a line reach past its ends by their overhang,
 * which only the few listed have. Read from the bundled font files, over every character text may use;
 * tests/scenes/sketch.test.ts reads the files again and checks every number.
 */
export type FaceInk = {
  ascent: number;
  descent: number;
  top: number;
  bottom: number;
  flat: number;
  low: Readonly<Record<string, number>>;
  left: Readonly<Record<string, number>>;
  right: Readonly<Record<string, number>>;
};

export const FACE_INK: Readonly<Record<FontName, FaceInk>> = {
  shantell: {ascent: 1.02, descent: 0.32, top: 1.016, bottom: 0.269, flat: 0.034, low: {'[': 0.269, ']': 0.269, '¶': 0.265, '{': 0.264, '(': 0.263, '}': 0.263, p: 0.261, y: 0.261, '¿': 0.261, ý: 0.261, ÿ: 0.261, g: 0.26, j: 0.26, q: 0.26, '¡': 0.26, '§': 0.26, þ: 0.26, ')': 0.259, '\\': 0.252, '/': 0.24, '¸': 0.234, Ç: 0.234, ç: 0.234, '„': 0.227, '‚': 0.225, _: 0.21, '#': 0.181, '¢': 0.18, µ: 0.179, ',': 0.178, ';': 0.178, '|': 0.163, '¦': 0.163, '@': 0.16, '&': 0.156, $: 0.141, G: 0.114, ø: 0.113, Q: 0.109, Ø: 0.088, '©': 0.057}, left: {j: 0.035, ì: 0.019, î: 0.043, ï: 0.064, '‚': 0.004, '⁄': 0.121}, right: {'/': 0.04, '\\': 0.014, q: 0.077, '¿': 0.057, í: 0.017, î: 0.058, ï: 0.069, '⁄': 0.246}},
  latin: {ascent: 0.9, descent: 0.2, top: 0.855, bottom: 0.21, flat: 0.036, low: {'|': 0.21, '¦': 0.21, Ç: 0.2, '¸': 0.198, ç: 0.198, g: 0.192, j: 0.181, '@': 0.172, p: 0.172, q: 0.172, y: 0.172, µ: 0.172, ý: 0.172, þ: 0.172, ÿ: 0.172, '¿': 0.161, '¡': 0.148, _: 0.138, '{': 0.129, '}': 0.129, '(': 0.125, ')': 0.125, '[': 0.125, ']': 0.125, '/': 0.125, '\\': 0.125, '∕': 0.125, ',': 0.121, ';': 0.121, '‚': 0.121, '„': 0.121, $: 0.102, '¢': 0.102, '§': 0.068}, left: {'/': 0.005, '\\': 0.005, j: 0.045, Ì: 0.063, Î: 0.043, Ï: 0.02, ì: 0.011, î: 0.021, ï: 0.015, '⁄': 0.175, '∕': 0.005}, right: {'&': 0.015, '/': 0.006, '\\': 0.006, Í: 0.063, Î: 0.044, Ï: 0.021, í: 0.011, î: 0.021, ï: 0.015, '⁄': 0.184, '∕': 0.006}},
  heavy: {ascent: 0.9, descent: 0.2, top: 0.858, bottom: 0.207, flat: 0.037, low: {'|': 0.207, '¦': 0.207, Ç: 0.203, '¸': 0.2, ç: 0.2, g: 0.193, j: 0.181, '@': 0.172, p: 0.172, q: 0.172, y: 0.172, µ: 0.172, ý: 0.172, þ: 0.172, ÿ: 0.172, '¿': 0.161, _: 0.15, '¡': 0.147, '{': 0.13, '}': 0.13, '(': 0.126, ')': 0.126, '/': 0.126, '[': 0.126, '\\': 0.126, ']': 0.126, '∕': 0.126, ',': 0.118, ';': 0.118, '‚': 0.118, '„': 0.118, $: 0.1, '¢': 0.1, '§': 0.068}, left: {'/': 0.012, '\\': 0.012, j: 0.041, Ì: 0.062, Î: 0.045, Ï: 0.026, ì: 0.015, î: 0.025, ï: 0.02, '⁄': 0.188, '∕': 0.012}, right: {'&': 0.017, '/': 0.012, K: 0.003, '\\': 0.012, k: 0.004, Í: 0.063, Î: 0.047, Ï: 0.027, í: 0.014, î: 0.024, ï: 0.02, '⁄': 0.198, '∕': 0.012}},
  mono: {ascent: 1.02, descent: 0.3, top: 1.002, bottom: 0.216, flat: 0.04, low: {'¸': 0.216, Ç: 0.216, ç: 0.216, '@': 0.18, Q: 0.18, g: 0.18, j: 0.18, p: 0.18, q: 0.18, y: 0.18, '¡': 0.18, µ: 0.18, '¶': 0.18, ý: 0.18, ÿ: 0.18, '¿': 0.17, þ: 0.17, ',': 0.16, ';': 0.16, '‚': 0.16, '„': 0.16, '§': 0.155, $: 0.14, '¢': 0.14, _: 0.138, '(': 0.12, ')': 0.12, '{': 0.111, '}': 0.111, '/': 0.11, '[': 0.11, '\\': 0.11, ']': 0.11, '|': 0.11, '¦': 0.11}, left: {'%': 0.003}, right: {'%': 0.003}},
};

/** What the browser's rounding of a line's baseline and position to the pixel, and the soft edge of its letters, add all round. */
export const INK_ROUNDING = 1;

/**
 * The box the ink of one line of text reaches: `text` set at `size` in `face`, centred across a box `width` wide,
 * in a line `height` tall whose top is at `top`. Across, it is as wide as the line's characters and the overhang of
 * its first and last letters; up and down, from the line's baseline as high as any letter of the face reaches and as
 * low as the lowest letter it has does (a line with no descender ends just under its baseline); and `INK_ROUNDING`
 * all round.
 */
export function lineInk(text: string, face: FontName, size: number, width: number, top: number, height: number): Box {
  const ink = FACE_INK[face];
  const chars = Array.from(text);
  const across = textWidth(text, size, face);
  const baseline = top + height / 2 + ((ink.ascent - ink.descent) / 2) * size;
  const below = Math.max(ink.flat, ...chars.map((char) => ink.low[char] ?? ink.flat));
  const x0 = (width - across) / 2 - (ink.left[chars[0] ?? ''] ?? 0) * size - INK_ROUNDING;
  const x1 = (width + across) / 2 + (ink.right[chars[chars.length - 1] ?? ''] ?? 0) * size + INK_ROUNDING;
  const y0 = baseline - ink.top * size - INK_ROUNDING;
  const y1 = baseline + below * size + INK_ROUNDING;
  return {cx: (x0 + x1) / 2, cy: (y0 + y1) / 2, w: x1 - x0, h: y1 - y0};
}

/** Where a card's icon, label and second line stand, and the boxes their ink reaches: what a design's shell is handed as `text`. */
export type TextPlace = {top: number; bottom: number; ink: Box[]};

/**
 * Where NodeCard puts the icon, the label and the second line of a card `w` x `h`: in a column centred in the card,
 * `GAP` apart. Its `ink` is the box the icon's ink reaches (`iconInk`, in the square the icon is drawn in; the whole
 * square when not given) and the ink box of each line (`lineInk`), in the card's own coordinates.
 */
export function cardText(o: {w: number; h: number; icon: number; iconInk?: Box; lines: readonly string[]; fitted: number; drawn: number; face: FontName; sub?: string; subSize: number}): TextPlace {
  const line = o.fitted * CARD.lineHeight;
  const subLine = o.sub ? o.subSize * CARD.subLineHeight : 0;
  const column = o.lines.length * line + subLine + (o.icon > 0 ? o.icon + GAP : 0) + (o.sub ? GAP : 0);
  const top = (o.h - column) / 2;
  const ink: Box[] = [];
  let y = top;
  if (o.icon > 0) {
    const drawn = o.iconInk ?? {cx: o.icon / 2, cy: o.icon / 2, w: o.icon, h: o.icon};
    ink.push({...drawn, cx: (o.w - o.icon) / 2 + drawn.cx, cy: y + drawn.cy});
    y += o.icon + GAP;
  }
  for (const text of o.lines) {
    ink.push(lineInk(text, o.face, o.drawn, o.w, y, line));
    y += line;
  }
  if (o.sub) ink.push(lineInk(o.sub, 'mono', o.subSize, o.w, y + GAP, subLine));
  return {top, bottom: top + column, ink};
}

/** The metrics of the face `labelSetting` sets a label in. */
export const labelFace = (fontFamily: string): FontName => (theme.labelFace && fontFamily === theme.labelFace.family ? theme.labelFace.metrics : 'latin');

/**
 * How NodeCard sets the text of a card in a box `w` x `h` (sizes, icon, face), and where it puts it (`cardText`): the
 * ink of its icon where the design says an icon of that `kind`, drawn with that `seed`, reaches (`iconInk`), or the
 * whole square it is drawn in.
 */
export function nodeCardText(o: {w: number; h: number; scale: number; label: string; sub?: string; labelMax?: number; kind?: NodeKind; art?: NodeArt; seed?: number}): {
  fitted: Fitted;
  subSize: number;
  icon: number;
  setting: ReturnType<typeof labelSetting>;
  place: TextPlace;
} {
  const {label: fitted, subSize, height} = fitCardText(o.label, o.w, o.sub, {labelMax: o.labelMax, height: o.h});
  const icon = cardIconSize(o.h, height, o.scale);
  const setting = labelSetting(fitted.lines, fitted.fontSize);
  const iconInk = icon > 0 && o.kind !== undefined ? design().iconInk?.(o.kind, icon, o.seed ?? seedOf(o.label), o.art) : undefined;
  const place = cardText({w: o.w, h: o.h, icon, iconInk, lines: fitted.lines, fitted: fitted.fontSize, drawn: setting.fontSize, face: labelFace(setting.fontFamily), sub: o.sub, subSize});
  return {fitted, subSize, icon, setting, place};
}

export type NodeCardProps = {
  box: Box;
  /**
   * A name that stays with this box: its node, actor or lane id. A design that draws every box a little
   * differently draws it from this, so a box whose label changes keeps its outline. Without it, the label is used.
   */
  id?: string;
  /** Size of the icon relative to a full-size card. Text sizes are fitted to the box instead. */
  scale: number;
  kind: NodeKind;
  /** The box is drawn as this instead of its kind (`art`, style 2). */
  art?: NodeArt;
  label: string;
  sub?: string;
  /** Largest size for the label; a layout passes the same value to every card it draws together. */
  labelMax?: number;
  color: string;
  /** 0 = absent, 1 = fully in (may overshoot a little while popping). */
  appear: number;
  failed?: number;
  shake?: number;
  glow?: number;
  glowColor?: string;
  dim?: number;
  pulse?: number;
  /** On a board, the ring of a `pulse` step (`NodeState.ping`). */
  ping?: {scale: number; strength: number};
  changed?: number;
  badge?: {text: string; color: string; appear: number; says?: string; pop?: {scale: number; opacity: number}} | null;
  rows?: Array<{text: string; appear: number}>;
  /**
   * Every row the box stores, shown yet or not, in this scene and in every scene that draws its picture with this one:
   * a design sets them all alike. Defaults to the rows shown.
   */
  storedTexts?: readonly string[];
  mark?: MarkState | null;
  /** Centre of the mark, measured from the card's top left corner. Defaults to just outside the bottom left corner. */
  markAt?: {x: number; y: number};
  /** What the box is doing, for a design that draws it acting (a person who talks, waits, cheers). */
  activity?: Activity;
  /** The frame of the whole video the box is drawn at (`CardShellProps.clock`): the scene's own frame when left out. */
  clock?: number;
  /** Its second line is a reading a count writes, padded to the width of what it ends on: it is set as it is, spaces and all. */
  reading?: boolean;
  /** The dial of a box whose second line is a reading (`NodeState.dial`), for a design that draws a stopwatch. */
  dial?: Dial;
  /**
   * While the box is drawn again after its kind changed (`NodeState.was`): what it was. The old body shrinks a little
   * and fades over `REDRAW_FADE` frames while the new one is drawn in, as an entering box is.
   */
  was?: Redraw;
  /** While it is dropped into place (`NodeState.drop`): how far above its place it is, how squashed it lands and how much of it shows. */
  drop?: {lift: number; squash: number; opacity: number};
  /** While a plug seats into it: how far it is pushed from its place, px. */
  push?: {x: number; y: number};
  /** How much of the whole box shows, strokes, badge and mark with it: 1 unless it fades as one (style 2). */
  opacity?: number;
  /** The socket across its foot, with a word on it (style 2). */
  port?: {text: string; appear: number};
};

/** The mark by a card, where the layout puts it: a padlock of style 2 is drawn larger. */
const CardMark: React.FC<{drawing: Design; mark: MarkState; at: {x: number; y: number}; seed: number}> = ({drawing, mark, at, seed}) => {
  const place = markAround(mark, at);
  return (
    <drawing.Mark
      type={mark.type}
      strength={mark.strength}
      box={{cx: place.x, cy: place.y, w: place.size, h: place.size}}
      seed={seed}
      {...(mark.open !== undefined ? {open: mark.open} : {})}
      {...(mark.big ? {big: true} : {})}
    />
  );
};

/** How a dropped box squashes as it lands: this share wider and that share shorter at the most, its foot where it was. */
export const LANDING = {wider: 0.08, shorter: 0.14} as const;

/** How long the body a box had before a `set` changed its kind takes to fade, in frames, and how much it shrinks meanwhile. */
export const REDRAW_FADE = 8;
export const REDRAW_SHRINK = 0.06;

/** The icon, the label and the second line of a card, sized and centred: what its shell draws inside it. */
const CardText: React.FC<{kind: NodeKind; art?: NodeArt; iconSize: number; inkIcon: string; color: string; seed: number; failed: number; setting: ReturnType<typeof labelSetting>; fitted: Fitted; inkLabel: string; sub?: string; subSize: number; inkSub: string; reading?: boolean}> = ({
  kind,
  art,
  iconSize,
  inkIcon,
  color,
  seed,
  failed,
  setting,
  fitted,
  inkLabel,
  sub,
  subSize,
  inkSub,
  reading,
}) => {
  const drawing = design();
  return (
    <div style={{position: 'absolute', inset: 0, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: GAP}}>
      {iconSize > 0 ? (
        <div style={{opacity: 1 - 0.65 * failed, filter: failed > 0.5 ? 'grayscale(1)' : undefined}}>
          <drawing.CardIcon kind={kind} {...(art ? {art} : {})} size={iconSize} color={inkIcon} boxColor={color} seed={seed} />
        </div>
      ) : null}
      <div
        style={{
          ...setting,
          // The line keeps the height it was fitted with, whatever face and size the label is drawn in.
          lineHeight: setting.fontSize === fitted.fontSize ? CARD.lineHeight : `${(fitted.fontSize * CARD.lineHeight).toFixed(2)}px`,
          color: inkLabel,
          textAlign: 'center',
          whiteSpace: 'nowrap',
        }}
      >
        {fitted.lines.map((line, index) => (
          <div key={index}>{line}</div>
        ))}
      </div>
      {sub ? (
        // A reading keeps the spaces it is padded with, so that its figures stand still while they change.
        <div style={{fontFamily: theme.fontMono, fontWeight: 500, fontSize: subSize, lineHeight: CARD.subLineHeight, color: inkSub, whiteSpace: reading ? 'pre' : 'nowrap'}}>{sub}</div>
      ) : null}
    </div>
  );
};

/**
 * How a label that was fitted in the label font is set in the look's own label
 * face: at the largest size at which no line is wider than it was fitted to be,
 * so it still fits its box. A label the face cannot draw whole stays in the
 * label font.
 */
export function labelSetting(lines: readonly string[], fontSize: number): {fontFamily: string; fontWeight: number; fontSize: number} {
  const face = theme.labelFace;
  if (!face || !lines.every((line) => canDraw(line, face.metrics))) return {fontFamily: theme.fontLatin, fontWeight: 700, fontSize};
  const room = Math.min(face.max, ...lines.map((line) => textWidth(line, 1, 'latin') / Math.max(0.001, textWidth(line, 1, face.metrics))));
  return {fontFamily: face.family, fontWeight: face.weight, fontSize: fontSize * room};
}

/**
 * One box in a diagram: icon, label, optional second line, with every state a
 * storyboard can put it in (highlighted, dimmed, failed, badged, holding data).
 * Used by every scene type so boxes look the same everywhere.
 *
 * What is in the box and how large it is set is decided here, the same in every
 * design. The design of the look in use draws the box itself.
 */
export const NodeCard: React.FC<NodeCardProps> = ({
  box,
  id,
  scale,
  kind,
  label,
  sub,
  labelMax,
  color,
  appear,
  failed = 0,
  shake = 0,
  glow = 0,
  glowColor,
  dim = 0,
  pulse = 0,
  ping,
  changed = 0,
  badge = null,
  rows = [],
  storedTexts,
  mark = null,
  markAt,
  activity,
  clock,
  reading,
  dial,
  was,
  drop,
  push,
  art,
  opacity = 1,
  port,
}) => {
  if (appear <= 0.001 || opacity <= 0.001) return null;

  const drawing = design();
  const energy = clamp01(glow + pulse + changed);
  const seed = seedOf(id ?? label);
  const ink = drawing.cardInk({color, failed, energy});
  // The icon, the label and the second line stand in a column, centred in the box, `GAP` apart (see `cardText`).
  const {fitted, subSize, icon: iconSize, setting, place: text} = nodeCardText({w: box.w, h: box.h, scale, label, sub, labelMax, kind, art, seed});
  // Drawn again as another kind: the old body with its own text goes, the new one is drawn in as a box coming in is.
  const enter = theme.tempo.board?.enter.outline ?? 12;
  const redraw = was
    ? {
        kind: was.kind,
        sub: was.sub,
        color: was.color,
        // What it was is written in the ink of the colour it was drawn in.
        ink: drawing.cardInk({color: was.color, failed, energy: clamp01(glow)}),
        set: nodeCardText({w: box.w, h: box.h, scale, label: was.label, sub: was.sub, labelMax, kind: was.kind, art, seed}),
        fade: 1 - easeOut(clamp01(was.elapsed / REDRAW_FADE)),
        scale: 1 - REDRAW_SHRINK * easeOut(clamp01(was.elapsed / REDRAW_FADE)),
        drawn: Math.max(0.002, easeOut(clamp01(was.elapsed / enter))),
      }
    : null;
  const coming = drawing.entrance(appear);
  // On a board a box a message reaches, or that is pulsed, keeps its size: only its ring moves.
  const transformScale = coming.scale * cardSwell({glow, pulse: theme.tempo.board ? 0 : pulse, changed});
  const faded = dimTo(dim, 0.72);
  // What hangs off the card is drawn in the card's own coordinates, where the layout measured it.
  const left = box.cx - box.w / 2;
  const top = box.cy - box.h / 2;
  const local = (b: Box): Box => ({...b, cx: b.cx - left, cy: b.cy - top});
  // Dropped in, or pushed by a plug, it is away from its place, and squashed as it lands.
  const squash = drop?.squash ?? 0;
  const across = shake * 9 + (push?.x ?? 0);
  const down = coming.rise + (push?.y ?? 0) - (drop?.lift ?? 0) + (squash * LANDING.shorter * box.h) / 2;
  const squashed = squash > 0 ? ` scale(${(1 + LANDING.wider * squash).toFixed(4)}, ${(1 - LANDING.shorter * squash).toFixed(4)})` : '';

  return (
    <div
      style={{
        position: 'absolute',
        left: box.cx - box.w / 2,
        top: box.cy - box.h / 2,
        width: box.w,
        height: box.h,
        opacity: coming.opacity * (drop?.opacity ?? 1) * opacity,
        transform: `translate(${across.toFixed(2)}px, ${down.toFixed(2)}px)${coming.rotate ? ` rotate(${coming.rotate.toFixed(2)}deg)` : ''} scale(${transformScale.toFixed(4)})${squashed}`,
      }}
    >
      {/* While it is drawn again as another kind, what it was goes: a little smaller, fainter, then gone, all inside its box. */}
      {redraw ? (
        <div style={{position: 'absolute', inset: 0, opacity: Number(redraw.fade.toFixed(4)), transform: `scale(${redraw.scale.toFixed(4)})`}}>
          <drawing.CardShell
            w={box.w}
            h={box.h}
            scale={scale}
            color={redraw.color}
            glowColor={glowColor ?? redraw.color}
            glow={glow}
            pulse={0}
            changed={0}
            energy={clamp01(glow)}
            failed={failed}
            dim={dim}
            appear={1}
            clip={undefined}
            seed={seed}
            text={redraw.set.place}
            kind={redraw.kind}
            {...(art ? {art} : {})}
            emblem={redraw.set.icon > 0 ? {cx: box.w / 2, cy: redraw.set.place.top + redraw.set.icon / 2, w: redraw.set.icon, h: redraw.set.icon} : null}
            {...(activity ? {activity} : {})}
            {...(clock !== undefined ? {clock} : {})}
          >
            <CardText kind={redraw.kind} art={art} iconSize={redraw.set.icon} inkIcon={redraw.ink.icon} color={redraw.color} seed={seed} failed={failed} setting={redraw.set.setting} fitted={redraw.set.fitted} inkLabel={redraw.ink.label} sub={redraw.sub} subSize={redraw.set.subSize} inkSub={redraw.ink.sub} />
          </drawing.CardShell>
        </div>
      ) : null}
      <drawing.CardShell
        w={box.w}
        h={box.h}
        scale={scale}
        color={color}
        glowColor={glowColor ?? color}
        glow={glow}
        pulse={pulse}
        {...(ping ? {ping} : {})}
        changed={changed}
        energy={energy}
        failed={failed}
        dim={dim}
        appear={redraw ? redraw.drawn : appear}
        clip={coming.clip}
        seed={seed}
        text={text}
        kind={kind}
        {...(art ? {art} : {})}
        emblem={iconSize > 0 ? {cx: box.w / 2, cy: text.top + iconSize / 2, w: iconSize, h: iconSize} : null}
        {...(activity ? {activity} : {})}
        {...(clock !== undefined ? {clock} : {})}
        {...(dial ? {dial} : {})}
      >
        <CardText kind={kind} art={art} iconSize={iconSize} inkIcon={ink.icon} color={color} seed={seed} failed={failed} setting={setting} fitted={fitted} inkLabel={ink.label} sub={sub} subSize={subSize} inkSub={ink.sub} reading={reading} />
      </drawing.CardShell>

      {/* A design that draws the kind as a symbol shows it failed itself. */}
      {failed > 0.02 && iconSize > 0 && !drawing.symbol?.(kind, art) ? (
        <div
          style={{
            position: 'absolute',
            left: '50%',
            top: 12 + iconSize / 2,
            transform: `translate(-50%, -50%) scale(${(0.5 + 0.5 * failed).toFixed(3)})`,
            opacity: failed * faded,
          }}
        >
          <StatusMark type="fail" size={Math.round(iconSize * 1.15)} color={theme.fail} />
        </div>
      ) : null}

      {badge && badge.appear > 0.01 ? (
        <drawing.Badge box={local(badgeBox(badge.text, box))} text={badge.text} says={badge.says} color={badge.color} appear={badge.appear} {...(badge.pop ? {pop: badge.pop} : {})} dim={dim} seed={seedOf(`${id ?? label} ${badge.text}`)} />
      ) : null}

      {port && port.appear > 0.01 ? <drawing.Port box={portBox(port.text, box)} text={port.text} color={COLOR_HEX.cyan} appear={port.appear} dim={dim} seed={seedOf(`${id ?? label} port`)} /> : null}

      {rows.length > 0 ? (
        <drawing.DataRows
          rows={rows.map((row, index) => ({...row, box: local(dataRowBox(box, row.text, index))}))}
          texts={storedTexts ?? rows.map((row) => row.text)}
          color={color}
          card={{w: box.w, h: box.h}}
          dim={dim}
          seed={seed}
        />
      ) : null}

      {/* Drawn last: for the second it is up, a mark may cover the end of a row of data, never the other way round. */}
      {mark && mark.strength > 0.02 ? <CardMark drawing={drawing} mark={mark} at={{x: markAt?.x ?? -MARK.out, y: markAt?.y ?? box.h + MARK.out}} seed={seedOf(`${id ?? label} ${mark.type}`)} /> : null}
    </div>
  );
};
