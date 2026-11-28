/**
 * Where everything in a sequence diagram sits: actor cards in a row at the top,
 * one lifeline under each, and one row per message below.
 *
 * Pure geometry. Nothing here depends on the frame, so the component computes it
 * once per scene.
 */
import type {ResolvedSequence} from '../../../core/resolve';
import {pointOn, type Box, type Curve, type Point} from '../../kit/geometry';
import {fitLabel, textWidth} from '../../kit/text';
import {TYPE, type Rect} from '../../theme';

export type SequenceMessage = ResolvedSequence['messages'][number];

/**
 * Messages in the order they are drawn, top to bottom: by frame, ties broken by
 * storyboard order. The resolver already delivers them like this; sorting again
 * keeps "each message lower than the last" true for hand-built props as well.
 */
export const orderMessages = (messages: readonly SequenceMessage[]): SequenceMessage[] =>
  messages
    .map((message, index) => ({message, index}))
    .sort((a, b) => a.message.frame - b.message.frame || a.index - b.index)
    .map((entry) => entry.message);

export type MessageGeometry = {
  /** The actor talks to itself: a loop on one lifeline. */
  self: boolean;
  /** What the arrow follows. A failed message stops short of the receiver. */
  path: Curve;
  /** For a failed message, the stretch it never travelled. */
  ghost: Curve | null;
  /** Label pill, by centre and size. */
  pill: Box;
};

export type Lifeline = {id: string; x: number; top: number; bottom: number};

export type SequenceLayout = {
  boxes: Record<string, Box>;
  /** Size of the card icons relative to a full-size card. */
  cardScale: number;
  lifelines: Lifeline[];
  /** One entry per message of `orderMessages`; null when it names an unknown actor. */
  messages: Array<MessageGeometry | null>;
  /** Vertical distance between two messages. */
  pitch: number;
  /** Label size in px. */
  fontSize: number;
  /** Line weight, arrowhead and dot size relative to a row of comfortable height. */
  weight: number;
};

/** Reference card, the same one the diagram scene sizes its boxes from. */
const CARD_W = 250;
const CARD_H = 196;
const MIN_GAP_X = 14;
/** Layout keeps this far from the top and bottom of the stage, so a card that swells as it pulses stays inside. */
const EDGE = 6;
/** Label pills keep this far from the sides of the stage: they overshoot a little as they pop in. */
const PILL_EDGE = 6;
/**
 * How NodeCard spends a card's space: side padding around the label, vertical
 * padding around icon plus label, the icon at scale 1, and the label's size
 * range and line height. Mirrored here so a card is made tall enough for a
 * label that wraps onto two lines; if NodeCard changes, the card still draws,
 * only with a smaller icon or more air.
 */
const CARD_TEXT_INSET = 26;
const CARD_CHROME = 34;
const CARD_ICON = 86;
const CARD_LABEL_MIN = 30;
const CARD_LINE_HEIGHT = 1.08;
/** A short conversation gets cards this much larger, as sparse diagrams do, so it fills the stage instead of floating in it. */
const MAX_CARD_SCALE = 1.2;
/**
 * Smallest icon a crowded scene falls back to. Shrinking it further would buy
 * each of nine rows only a pixel or two and leave the cards looking empty.
 */
const MIN_ICON_SCALE = 0.7;
/** Icon of a scene so crowded that rows would otherwise touch (nine messages above burned-in captions). */
const TIGHT_ICON_SCALE = 0.5;
/** Room between the cards and the first message, and under the last one. */
const TOP_GAP = 26;
const TAIL = 30;
/** The same two gaps when nine messages have to share a short stage. */
const TIGHT_TOP_GAP = 14;
const TIGHT_TAIL = 16;
const MAX_PITCH = 250;
/** Cards give up height before messages get tighter than this. */
const COMFORT_PITCH = 92;
/** Cards grow past full size only while messages keep at least this much room each. */
const ROOMY_PITCH = 150;
/** Rows tighter than this also give up the gaps above and below them. */
const TIGHT_PITCH = 80;
/** Largest message label, used when a few messages share the whole stage. */
export const MAX_FONT = 34;
/** Labels grow from the regular technical size to `MAX_FONT` as the row pitch goes from the first of these to the second. */
const ROOMY_PITCHES = [110, 200] as const;
/** How far a self-message loop bulges out of its lifeline, and the gap to its label. */
const LOOP_W = 54;
const LOOP_LABEL_GAP = 18;
/** Radius of the cross that ends a failed message, at weight 1. */
export const MARK_RADIUS = 14;
/** Length of a filled arrowhead at weight 1; an open one is drawn slightly larger so the two differ at a glance. */
export const HEAD_SIZE = 19;
/** Half the height of an arrowhead, at weight 1. */
const HEAD_HALF = HEAD_SIZE * 0.55;

const clamp = (value: number, min: number, max: number): number => Math.min(max, Math.max(min, value));

/** Width of a message label's pill. */
export const pillWidth = (label: string, fontSize: number): number => textWidth(label, fontSize, 'mono') + fontSize * 1.1;

const cubicCurve = (p0: Point, c1: Point, c2: Point, p1: Point): Curve => {
  const f = (n: number): string => n.toFixed(1);
  const curve: Curve = {
    p0,
    c1,
    c2,
    p1,
    d: `M ${f(p0.x)} ${f(p0.y)} C ${f(c1.x)} ${f(c1.y)}, ${f(c2.x)} ${f(c2.y)}, ${f(p1.x)} ${f(p1.y)}`,
    length: 0,
  };
  let previous = p0;
  for (let i = 1; i <= 24; i++) {
    const point = pointOn(curve, i / 24);
    curve.length += Math.hypot(point.x - previous.x, point.y - previous.y);
    previous = point;
  }
  return curve;
};

const line = (a: Point, b: Point): Curve =>
  cubicCurve(a, {x: a.x + (b.x - a.x) / 3, y: a.y + (b.y - a.y) / 3}, {x: a.x + ((b.x - a.x) * 2) / 3, y: a.y + ((b.y - a.y) * 2) / 3}, b);

const mix = (a: Point, b: Point, t: number): Point => ({x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t});

/** Cut a curve at parameter t (de Casteljau), keeping both halves as curves of their own. */
const splitCurve = (curve: Curve, t: number): [Curve, Curve] => {
  const a = mix(curve.p0, curve.c1, t);
  const b = mix(curve.c1, curve.c2, t);
  const c = mix(curve.c2, curve.p1, t);
  const ab = mix(a, b, t);
  const bc = mix(b, c, t);
  const cut = mix(ab, bc, t);
  return [cubicCurve(curve.p0, a, ab, cut), cubicCurve(cut, bc, c, curve.p1)];
};

type LayoutInput = Pick<ResolvedSequence, 'actors' | 'messages'>;

export function layoutSequence(visual: LayoutInput, stage: Rect): SequenceLayout {
  const actorCount = Math.max(1, visual.actors.length);
  const messages = orderMessages(visual.messages);
  const rowCount = Math.max(1, messages.length);
  const height = stage.height - 2 * EDGE;

  const column = stage.width / actorCount;
  const widest = column - MIN_GAP_X;
  const labelHeight = (cardW: number): number =>
    Math.max(
      0,
      ...visual.actors.map((actor) => {
        const fitted = fitLabel(actor.label, cardW - CARD_TEXT_INSET, TYPE.label, CARD_LABEL_MIN);
        return fitted.lines.length * fitted.fontSize * CARD_LINE_HEIGHT;
      }),
    );

  // Cards shrink when a long conversation needs the height and grow when a
  // short one would leave the stage half empty.
  const fixed = TOP_GAP + TAIL + CARD_CHROME + labelHeight(Math.min(CARD_W, widest));
  let cardScale = clamp((height - fixed - rowCount * COMFORT_PITCH) / CARD_ICON, MIN_ICON_SCALE, 1);
  if (cardScale === 1) {
    const growth = CARD_ICON * (MAX_CARD_SCALE - 1);
    cardScale += (MAX_CARD_SCALE - 1) * clamp((height - fixed - CARD_ICON - rowCount * ROOMY_PITCH) / growth, 0, 1);
  }
  const cardW = Math.min(CARD_W * Math.max(1, cardScale), widest);
  const labelH = labelHeight(cardW);
  // An icon sized for a full card would crowd the label of a narrow one.
  const iconScale = Math.min(cardScale, Math.max(MIN_ICON_SCALE, cardW / CARD_W));
  const cardHeight = (scale: number): number => Math.round(Math.max(CARD_H * scale, CARD_CHROME + labelH + CARD_ICON * scale));

  // Rows: spread out when there are few, and the whole block is centred so a
  // short conversation does not hang from the top of an empty stage.
  const pitchWith = (cardH: number, gaps: number): number => Math.min(MAX_PITCH, (height - cardH - gaps) / rowCount);
  const tight = pitchWith(cardHeight(iconScale), TOP_GAP + TAIL) < TIGHT_PITCH;
  const iconFit = tight ? TIGHT_ICON_SCALE : iconScale;
  const cardH = cardHeight(iconFit);
  const topGap = tight ? TIGHT_TOP_GAP : TOP_GAP;
  const tail = tight ? TIGHT_TAIL : TAIL;
  const pitch = pitchWith(cardH, topGap + tail);
  const blockHeight = cardH + topGap + rowCount * pitch + tail;
  const top = stage.y + EDGE + (height - blockHeight) / 2;
  const rowsTop = top + cardH + topGap;

  const weight = clamp(pitch / 96, 0.82, 1.4);
  const loopW = LOOP_W * clamp(weight, 0.9, 1.2);
  const stageLeft = stage.x + PILL_EDGE;
  const stageRight = stage.x + stage.width - PILL_EDGE;
  const xOfIndex = (index: number): number => stage.x + column * (index + 0.5);
  /** A loop opens towards whichever side of the stage has more room for its label. */
  const loopSide = (x: number): 1 | -1 => (x - stageLeft <= stageRight - x + 0.5 ? 1 : -1);

  // One label size for the whole scene: as large as the rows allow, and small
  // enough that the longest label beside a loop still ends inside the stage.
  const [roomyFrom, roomyTo] = ROOMY_PITCHES;
  let fontSize =
    pitch <= roomyFrom
      ? clamp(pitch * 0.32, TYPE.small, TYPE.technical)
      : TYPE.technical + (MAX_FONT - TYPE.technical) * clamp((pitch - roomyFrom) / (roomyTo - roomyFrom), 0, 1);
  for (const message of messages) {
    if (message.from !== message.to) continue;
    const index = visual.actors.findIndex((actor) => actor.id === message.from);
    if (index < 0) continue;
    const x = xOfIndex(index);
    const room = (loopSide(x) > 0 ? stageRight - x : x - stageLeft) - loopW - LOOP_LABEL_GAP;
    fontSize = Math.min(fontSize, room / pillWidth(message.label, 1));
  }
  fontSize = Math.max(TYPE.small, Math.floor(fontSize));
  const pillH = fontSize + clamp(pitch * 0.17, 11, 18);
  /**
   * Clear space between a label and its arrow: room for the travelling dot and
   * for the cross of a failed message, yet less than the space to the row
   * above, so a label reads as belonging to the arrow under it.
   */
  const pillGap = clamp(pitch * 0.17, 10, 22);

  const boxes: Record<string, Box> = {};
  const lifelines: Lifeline[] = [];
  const xOf = new Map<string, number>();
  visual.actors.forEach((actor, index) => {
    const x = xOfIndex(index);
    // A duplicated id keeps its first column, so messages have one unambiguous target.
    if (xOf.has(actor.id)) return;
    xOf.set(actor.id, x);
    boxes[actor.id] = {cx: x, cy: top + cardH / 2, w: cardW, h: cardH};
    lifelines.push({id: actor.id, x, top: top + cardH + 8, bottom: top + blockHeight - 6});
  });

  const geometry = messages.map((message, row): MessageGeometry | null => {
    const fromX = xOf.get(message.from);
    const toX = xOf.get(message.to);
    if (fromX === undefined || toX === undefined) return null;
    const failed = message.kind === 'fail';
    const w = pillWidth(message.label, fontSize);
    const rowCentre = rowsTop + pitch * (row + 0.5);

    if (message.from === message.to) {
      const loopH = clamp(pitch * 0.44, 34, 64);
      const side = loopSide(fromX);
      const start = {x: fromX, y: rowCentre - loopH / 2};
      const end = {x: fromX, y: rowCentre + loopH / 2};
      // Control points at 4/3 of the width make the curve bulge out to exactly `loopW`.
      const reach = fromX + side * loopW * (4 / 3);
      const loop = cubicCurve(start, {x: reach, y: start.y}, {x: reach, y: end.y}, end);
      const [travelled, rest] = failed ? splitCurve(loop, 0.7) : [loop, null];
      const inner = fromX + side * (loopW + LOOP_LABEL_GAP);
      const cx = side > 0 ? Math.min(inner + w / 2, stageRight - w / 2) : Math.max(inner - w / 2, stageLeft + w / 2);
      return {self: true, path: travelled, ghost: rest, pill: {cx, cy: rowCentre, w, h: pillH}};
    }

    // Label, gap and arrow are centred in the row as one block; the arrowhead adds a little below the line.
    const y = rowCentre + (pillH + pillGap - HEAD_HALF * weight) / 2;
    const start = {x: fromX, y};
    const end = {x: toX, y};
    const span = Math.abs(toX - fromX);
    const full = line(start, end);
    const [travelled, rest] = failed ? splitCurve(full, 1 - clamp(span * 0.26, 56, 104) / span) : [full, null];
    const cx = clamp((fromX + toX) / 2, stageLeft + w / 2, stageRight - w / 2);
    return {self: false, path: travelled, ghost: rest, pill: {cx, cy: y - pillGap - pillH / 2, w, h: pillH}};
  });

  return {boxes, cardScale: iconFit, lifelines, messages: geometry, pitch, fontSize, weight};
}
