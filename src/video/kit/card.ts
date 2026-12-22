/**
 * How a card (the box drawn for every node, actor and lane) spends its space.
 *
 * Pure numbers and functions: NodeCard draws from them, layouts that size cards
 * themselves read them, and the storyboard lint uses them to tell an author that
 * a label is too long for its box.
 */
import {TYPE} from '../theme';
import type {Box} from './geometry';
import {fitFontSize, fitsWidth, textWidth, type Fitted} from './text';

export const CARD = {
  /**
   * Horizontal room a card's text leaves free, half of it along each side: the lane a look draws its outline in. It
   * is the same in every look, because it is part of the layout: what a label is fitted to here is what NodeCard sets
   * it in, what `validate` and the layout checks measure, and what the layouts that size cards themselves plan for.
   * The whiteboard draws two passes of a marker along the edge and scribbles the ring of a hit inside them, 3 px of
   * clean board short of the text (tests/scenes/sketch.test.ts holds its ring to this lane), so a long label or second
   * line is set smaller rather than run out to the outline.
   */
  inset: 44,
  /** Vertical room the border, padding and gaps take out of a card. */
  chrome: 34,
  /** Icon of a full-size card. */
  icon: 86,
  /** An icon is not drawn smaller than this; a card too short for it shows its label alone. */
  iconMin: 36,
  labelMax: TYPE.label,
  /** Text on a diagram has to be readable on a phone held at arm's length. */
  labelMin: TYPE.small,
  subMax: 30,
  subMin: TYPE.small,
  lineHeight: 1.08,
  subLineHeight: 1.2,
} as const;

export type CardText = {
  label: Fitted;
  /** Size of the second line; 0 when there is none. */
  subSize: number;
  /** Height of the label and the second line together. */
  height: number;
  /** False when the label or the second line is wider than the card even at its smallest size. */
  fits: boolean;
};

export type CardTextOptions = {
  /**
   * Size of the label. Cards that are drawn together are given the same value
   * (see `sharedLabelSize`), so no label is larger than its neighbours and
   * similar labels break the same way. Without it the card picks its own.
   */
  labelMax?: number;
  /** Height of the card, when it is already decided: a label only wraps if an icon still fits above it. */
  height?: number;
};

/** Labels are set on two lines when that lets all of them be at least this much larger than on one. */
const WRAP_GAIN = 1.1;

/** A line of a broken label is at least this long: "Server 1" stays whole rather than leave a lone "1" on a line. */
const SHORTEST_LINE = 3;

/** The two halves of a label, broken at the space nearest its middle; null when it has no space worth breaking at. */
function halves(label: string): [string, string] | null {
  const middle = label.length / 2;
  let split = -1;
  for (let i = SHORTEST_LINE; i < label.length - SHORTEST_LINE; i++) {
    if (label[i] === ' ' && (split < 0 || Math.abs(i - middle) < Math.abs(split - middle))) split = i;
  }
  return split < 0 ? null : [label.slice(0, split), label.slice(split + 1)];
}

/** Whether a card can set this label on two lines: it has a space worth breaking it at. */
export const canBreak = (label: string): boolean => halves(label) !== null;

type LabelRoom = {
  /** Largest size at which the label fits on one line, and no smaller than the smallest readable size. */
  oneLine: number;
  /** Largest size at which the label fits on one line, however small that is. */
  whole: number;
  /** The same for two lines, with room left for an icon; 0 when the label cannot be broken. */
  twoLines: number;
  parts: [string, string] | null;
};

function labelRoom(label: string, width: number, subHeight: number, height: number | undefined): LabelRoom {
  const inner = width - CARD.inset;
  const parts = halves(label);
  // Height left for the label once the icon, the second line and the padding have theirs.
  const room = height === undefined ? Infinity : height - CARD.chrome - CARD.iconMin - subHeight;
  const whole = Math.min(room / CARD.lineHeight, fitFontSize(label, inner, CARD.labelMax));
  return {
    // A label gives up size before the card gives up its icon, down to the smallest readable size.
    oneLine: Math.max(CARD.labelMin, whole),
    whole,
    twoLines: parts ? Math.max(0, Math.min(room / (2 * CARD.lineHeight), ...parts.map((part) => fitFontSize(part, inner, CARD.labelMax)))) : 0,
    parts,
  };
}

/**
 * One size for a set of labels: the largest at which every one of them fits on a
 * single line, unless letting the long ones break makes them all clearly larger.
 */
function chooseSize(rooms: readonly LabelRoom[]): number {
  const single = Math.min(CARD.labelMax, ...rooms.map((room) => room.oneLine));
  const wrapped = Math.min(CARD.labelMax, ...rooms.map((room) => Math.max(room.oneLine, room.twoLines)));
  return Math.max(CARD.labelMin, wrapped >= single * WRAP_GAIN ? wrapped : single);
}

const subSizeOf = (sub: string | undefined, width: number): number =>
  sub ? Math.max(CARD.subMin, fitFontSize(sub, width - CARD.inset, CARD.subMax, 'mono')) : 0;

/**
 * How a card of this width sets its label and optional second line: the label
 * on one line when it fits at its size, on two when only that fits.
 */
export function fitCardText(label: string, width: number, sub?: string, options: CardTextOptions = {}): CardText {
  const inner = width - CARD.inset;
  const subSize = subSizeOf(sub, width);
  const subHeight = subSize * CARD.subLineHeight;
  const room = labelRoom(label, width, subHeight, options.height);
  const fontSize = Math.max(CARD.labelMin, Math.min(CARD.labelMax, options.labelMax ?? chooseSize([room])));
  // On two lines when one is too wide at this size, also at the smallest size, where the cards drawn with it may have
  // set it. A label too long for either at this size takes whichever overflows less; `fits` reports it.
  const wrap = room.parts !== null && !fitsWidth({lines: [label], fontSize}, inner) && room.twoLines > room.whole;
  const fitted: Fitted = {lines: wrap ? room.parts! : [label], fontSize};

  return {
    label: fitted,
    subSize,
    height: fitted.lines.length * fontSize * CARD.lineHeight + subHeight,
    fits: fitsWidth(fitted, inner) && (!sub || textWidth(sub, subSize, 'mono') <= inner + 0.01),
  };
}

/**
 * One label size for cards that are drawn together. Pass it to every one of
 * them as `labelMax`.
 */
export const sharedLabelSize = (cards: ReadonlyArray<{label: string; sub?: string; width: number; height?: number}>): number =>
  chooseSize(cards.map((card) => labelRoom(card.label, card.width, subSizeOf(card.sub, card.width) * CARD.subLineHeight, card.height)));

/**
 * The smallest height at which a card of this width shows its text and an icon
 * of the given scale. Layouts that place cards themselves use it so a wrapped
 * label never squeezes the icon out.
 */
export function cardMinHeight(label: string, width: number, scale: number, sub?: string): number {
  return Math.ceil(fitCardText(label, width, sub).height + Math.max(CARD.iconMin, CARD.icon * scale) + CARD.chrome);
}

/**
 * Icon size in a card of this height. The icon gives way when the text needs the
 * room, and is left out (0) when the card cannot hold even a small one, rather
 * than push the label over the border.
 */
export function cardIconSize(height: number, textHeight: number, scale: number): number {
  const room = height - textHeight - CARD.chrome;
  return room < CARD.iconMin ? 0 : Math.round(Math.min(room, Math.max(CARD.iconMin, CARD.icon * scale)));
}

/** What makes a card stand out, each from 0 to 1: a highlight that stays, a ping, the flash of a value that has just changed. */
export type CardStir = {glow?: number; pulse?: number; changed?: number};

/**
 * How much larger than its box a card is drawn. It swells for a moment when it is
 * pinged and when its value changes, and comes straight back.
 *
 * A highlight never changes the size. It stays for as long as the story needs it,
 * often to the end of a scene that the next one continues, and a card that is a
 * few percent larger in one of the two shows as doubled text and outlines while
 * they dissolve. A highlight is light and colour only.
 */
export const cardSwell = ({pulse = 0, changed = 0}: CardStir): number => 1 + 0.05 * pulse + 0.06 * changed;

/** Size of the rows of data under a card. */
export const ROW_SIZE = TYPE.small;

/** The chip on a card's top right corner. */
export const BADGE = {
  fontSize: TYPE.small,
  lineHeight: 1.2,
  padX: 14,
  padY: 4,
  /** How far it reaches beyond the card's right edge, and above its top edge. */
  overhangX: 12,
  overhangY: 22,
} as const;

/** The space a badge takes once it is fully shown, given the box of its card. */
export function badgeBox(text: string, card: Box): Box {
  const w = textWidth(text, BADGE.fontSize, 'mono') + 2 * BADGE.padX;
  const h = BADGE.fontSize * BADGE.lineHeight + 2 * BADGE.padY;
  return {cx: card.cx + card.w / 2 + BADGE.overhangX - w / 2, cy: card.cy - card.h / 2 - BADGE.overhangY + h / 2, w, h};
}

/**
 * The tick or cross a message leaves on the card it ends at. It sits on the
 * bottom left corner, a little outside it, where a card holds no text and no
 * badge. A layout may move it (see the diagram's `marks`).
 */
export const MARK = {
  size: 60,
  /** How far outside the corner the centre of the mark is, sideways and below. */
  out: 8,
} as const;

/** How much of a mark of this strength is drawn, 0 to 1: it comes and goes faster than its strength does. */
export const markShown = (strength: number): number => Math.min(1, Math.max(0, strength * 1.6));

/** Width and height of a mark of this strength: it swells a little as it lands. */
export const markSize = (strength: number): number => MARK.size * (0.6 + 0.5 * markShown(strength));

/** A socket under a box, with a word on it (`port`, style 2): it stands below the box, `into` px of it over its foot. */
export const PORT = {w: 136, h: 52, fontSize: 26, pad: 22, into: 8} as const;

/** Where a box's port is, in the box's own coordinates: across the middle of its foot, hanging under it. */
export const portBox = (text: string, card: {w: number; h: number}): Box => ({cx: card.w / 2, cy: card.h + PORT.h / 2 - PORT.into, w: Math.max(PORT.w, textWidth(text, PORT.fontSize, 'mono') + 2 * PORT.pad), h: PORT.h});

/** A padlock of style 2 is drawn this many times larger, its middle this much further out from the corner, in px. */
export const BIG_MARK = {scale: 2, out: 22} as const;

/** The room a mark takes on the picture, by a box whose layout puts it `at` (in the box's own coordinates). */
export function markBoxBy(mark: {strength: number; big?: true}, at: {x: number; y: number}, card: Box): Box {
  const place = markAround(mark, at);
  return {cx: card.cx - card.w / 2 + place.x, cy: card.cy - card.h / 2 + place.y, w: place.size, h: place.size};
}

/** Where a mark is drawn, from where the layout puts one: its centre, and its width and height. */
export function markAround(mark: {strength: number; big?: true}, at: {x: number; y: number}): {x: number; y: number; size: number} {
  if (!mark.big) return {x: at.x, y: at.y, size: markSize(mark.strength)};
  return {x: at.x - BIG_MARK.out, y: at.y + BIG_MARK.out, size: markSize(mark.strength) * BIG_MARK.scale};
}

