import {countFigure, type ResolvedDiagram} from '../../../core/resolve';
import type {ColorName} from '../../../core/storyboard';
import {CARD, MARK, fitCardText, sharedLabelSize} from '../../kit/card';
import {ROUTE_PAD, leavesVertically, makeCurve, onCircle, pointOn, route, type Box, type Curve, type Point, type RouteStyle} from '../../kit/geometry';
import {cssEase} from '../../kit/anim';
import {BIG_CARGO_RADIUS} from './moves';
import {calloutFontSize, calloutMaxWidth, calloutWidth, textWidth} from '../../kit/text';
import {HEADER, TYPE, calloutCentre, type Rect} from '../../theme';

export type DiagramLayout = {
  boxes: Record<string, Box>;
  groups: Array<{id: string; label: string; color: ColorName | undefined; box: Box}>;
  /** Size of icons relative to a full-size 250x196 card. */
  scale: number;
  /** One label size for every box of the scene, so no label is larger than its neighbours. */
  labelSize: number;
  /** How many rows of stored data fit under each box before they would reach the row below or leave the stage. */
  dataRows: Record<string, number>;
  /** Where the tick or cross a message leaves on each card is drawn: its centre, measured from the card's top left corner. */
  marks: Record<string, Point>;
  routeStyle: RouteStyle;
  /** Style 2: the line of each declared arrow, with the heads that come into one side of a box side by side. */
  curves?: Record<string, Curve>;
};

/** Style 2: the least room between two boxes of a row that an arrow joins, so that the arrow reads as one. */
const JOINED_GAP = 96;
/** Style 2: how far apart the heads that come into one side of a box are, at most. */
const SPREAD = 60;

/** A box shows at most its newest three rows of stored data. */
export const MAX_DATA_ROWS = 3;
/** Height one row of stored data takes under a box, and the gap above the first. */
export const DATA_ROW_PITCH = 45;
export const DATA_ROW_OFFSET = 8;

/** Reference card: icon and text sizes are expressed relative to it. */
const CARD_W = 250;
const CARD_H = 196;
const MIN_GAP_X = 44;
const MAX_GAP_X = 130;
/**
 * Vertical room kept between two rows for arrows, labels and travelling
 * messages. Rows that are close together give some of it to the boxes, which
 * need the height for an icon and a label, but never less than an arrow needs.
 */
const ROW_CLEARANCE = 96;
const MIN_ROW_CLEARANCE = 64;
const clearanceFor = (pitch: number): number => Math.min(ROW_CLEARANCE, Math.max(MIN_ROW_CLEARANCE, pitch * 0.32));

/** Sparse diagrams get bigger boxes so they fill the stage instead of floating in it. */
const sizing = (rowCount: number): {maxWidth: number; maxPitch: number} =>
  rowCount <= 2 ? {maxWidth: 310, maxPitch: 440} : rowCount === 3 ? {maxWidth: 270, maxPitch: 350} : {maxWidth: CARD_W, maxPitch: 300};

type LayoutInput = Pick<ResolvedDiagram, 'layout' | 'rows' | 'groups'> & Partial<Pick<ResolvedDiagram, 'nodes' | 'steps' | 'edges' | 'style'>>;

/**
 * Every label and second line a node shows during the scene: what it starts with, what `set` steps turn it into, and
 * the readings a count writes as its second line, from where it starts to where it ends (padded to that width, as
 * they are drawn).
 */
export function nodeTexts(visual: Partial<Pick<ResolvedDiagram, 'nodes' | 'steps'>>): Array<{id: string; label: string; sub?: string}> {
  const texts: Array<{id: string; label: string; sub?: string}> = [];
  for (const node of visual.nodes ?? []) {
    let label = node.label;
    let sub = node.sub;
    texts.push({id: node.id, label, sub});
    for (const step of visual.steps ?? []) {
      if (step.do === 'count' && step.id === node.id) {
        const final = countFigure(step.count.to, step.count);
        texts.push({id: node.id, label, sub: countFigure(step.count.from, step.count).padStart(final.length, ' ')});
        sub = final;
        texts.push({id: node.id, label, sub});
        continue;
      }
      if (step.do !== 'set' || step.id !== node.id || (step.label === undefined && step.sub === undefined)) continue;
      label = step.label ?? label;
      // An empty second line removes it.
      sub = step.sub === undefined ? sub : step.sub || undefined;
      texts.push({id: node.id, label, sub});
    }
  }
  return texts;
}

/** Padding of a group's dashed frame around its members, and the room its title takes above them. */
const GROUP_PAD = 24;
const GROUP_TITLE = 44;

type Placement = {boxes: Record<string, Box>; scale: number};

/** Boxes on a ring. Every box is the same size, which shrinks as the ring fills up. */
function placeCircle(visual: LayoutInput, area: Rect): Placement {
  const ids = visual.rows.flat();
  const count = ids.length;
  const w = count <= 4 ? 240 : count <= 6 ? 206 : 176;
  const h = Math.round(w * 0.8);
  const centre = {x: area.x + area.width / 2, y: area.y + area.height / 2};
  const radius = Math.min(area.width, area.height) / 2 - w / 2 - 8;
  const boxes: Record<string, Box> = {};
  ids.forEach((id, index) => {
    const p = count === 1 ? centre : onCircle(centre, radius, (index * 360) / count);
    boxes[id] = {cx: p.x, cy: p.y, w, h};
  });
  return {boxes, scale: Math.min(w / CARD_W, h / CARD_H)};
}

/** How many rows of stored data each node will be asked to show: one per `store` step, at most the newest few. */
export function storedRows(visual: Pick<LayoutInput, 'steps'>): Map<string, number> {
  const counts = new Map<string, number>();
  for (const step of visual.steps ?? []) {
    if (step.do === 'store') counts.set(step.id, Math.min(MAX_DATA_ROWS, (counts.get(step.id) ?? 0) + 1));
  }
  return counts;
}

/** A number of stored rows, and the box that stores that many. */
export type StoredRoom = {count: number; id: string | null};

/**
 * The room a diagram drawn in rows keeps for stored data: for the most rows any
 * box of its last row stores, under that row, and for the most any other box
 * stores, between the rows (for two at most: more would push the rows too far apart).
 */
export function storedRoom(visual: Pick<LayoutInput, 'rows' | 'steps'>): {under: StoredRoom; between: StoredRoom} {
  const stored = storedRows(visual);
  const most = (ids: readonly string[], limit: number): StoredRoom =>
    ids.reduce<StoredRoom>((best, id) => (Math.min(limit, stored.get(id) ?? 0) > best.count ? {count: Math.min(limit, stored.get(id)!), id} : best), {count: 0, id: null});
  return {under: most(visual.rows[visual.rows.length - 1] ?? [], MAX_DATA_ROWS), between: most(visual.rows.slice(0, -1).flat(), 2)};
}

/** Tiers stacked top to bottom, each row centred. */
function placeRows(visual: LayoutInput, area: Rect): Placement {
  const rowCount = visual.rows.length;
  const {maxWidth, maxPitch} = sizing(rowCount);
  const joins = (a: string, b: string): boolean => (visual.edges ?? []).some((edge) => (edge.from === a && edge.to === b) || (edge.from === b && edge.to === a));
  const minGap = (row: readonly string[]): number => (visual.style === 2 && row.some((id, c) => c > 0 && joins(row[c - 1]!, id)) ? JOINED_GAP : MIN_GAP_X);
  const fitWidth = (row: readonly string[]): number => Math.min(maxWidth, (area.width - (row.length - 1) * minGap(row)) / row.length);
  const narrowest = Math.min(...visual.rows.map(fitWidth));
  // A row with fewer boxes may use wider ones (a hub above a fan-out), but not so wide that sizes look unrelated.
  const widthOf = (row: readonly string[]): number => Math.min(fitWidth(row), narrowest * 1.35);

  // Stored data hangs under its box. Under the last row it needs room kept free at the bottom of
  // the stage; between two rows it needs the rows a little further apart.
  const room = storedRoom(visual);
  const dataHeight = (count: number): number => (count > 0 ? DATA_ROW_OFFSET + count * DATA_ROW_PITCH : 0);
  const reserve = dataHeight(room.under.count);
  const between = dataHeight(room.between.count);

  const pitch = Math.min(maxPitch, (area.height - reserve) / rowCount);
  const top = area.y + (area.height - reserve - pitch * rowCount) / 2;
  const clearance = Math.max(clearanceFor(pitch), between > 0 ? between + 6 : 0);
  const scale = Math.min(narrowest / CARD_W, (pitch - clearance) / CARD_H, 1.24);

  // A box is as tall as its width suggests, or as tall as its text and icon need, whichever is more,
  // up to what the rows leave. Narrow boxes with a second line need the extra height.
  const texts = nodeTexts(visual);
  const widths = new Map(visual.rows.flatMap((row) => row.map((id) => [id, widthOf(row)] as const)));
  const labelMax = sharedLabelSize(texts.flatMap(({id, label, sub}) => (widths.has(id) ? [{label, sub, width: widths.get(id)!}] : [])));
  const needOf = (id: string): number =>
    Math.max(0, ...texts.filter((text) => text.id === id).map((text) => fitCardText(text.label, widths.get(id)!, text.sub, {labelMax}).height)) +
    CARD.chrome +
    Math.max(CARD.iconMin, CARD.icon * scale);

  const boxes: Record<string, Box> = {};
  visual.rows.forEach((row, r) => {
    const n = row.length;
    const w = widthOf(row);
    const h = Math.min(pitch - clearance, Math.max(w * (CARD_H / CARD_W), ...row.map(needOf)));
    const gap = n > 1 ? Math.min(Math.max(MAX_GAP_X, minGap(row)), (area.width - n * w) / (n - 1)) : 0;
    const rowWidth = n * w + (n - 1) * gap;
    const startX = area.x + (area.width - rowWidth) / 2 + w / 2;
    row.forEach((id, c) => {
      boxes[id] = {cx: startX + c * (w + gap), cy: top + pitch * (r + 0.5), w, h};
    });
  });
  return {boxes, scale};
}

function groupBoxes(visual: LayoutInput, boxes: Record<string, Box>): DiagramLayout['groups'] {
  return (visual.groups ?? []).flatMap((group) => {
    const members = group.members.map((id) => boxes[id]).filter((box): box is Box => box !== undefined);
    if (members.length === 0) return [];
    const left = Math.min(...members.map((b) => b.cx - b.w / 2)) - GROUP_PAD;
    const right = Math.max(...members.map((b) => b.cx + b.w / 2)) + GROUP_PAD;
    const top = Math.min(...members.map((b) => b.cy - b.h / 2)) - GROUP_PAD - GROUP_TITLE;
    const bottom = Math.max(...members.map((b) => b.cy + b.h / 2)) + GROUP_PAD;
    return [{id: group.id, label: group.label, color: group.color, box: {cx: (left + right) / 2, cy: (top + bottom) / 2, w: right - left, h: bottom - top}}];
  });
}

/** Half the width of a mark at its largest: it swells a little as it lands. */
const MARK_REACH = (MARK.size / 2) * 1.1;
/** A mark this close to the end of an arrow is drawn on it. */
const MARK_CLEAR = MARK_REACH + 10;
/** A mark pulled in from its corner is lowered by up to this much, so it still clears the text of its card. */
const MARK_DROP = 6;

/**
 * A mark sits just outside the bottom left corner of its card, where a card
 * drawn in rows has no text, no badge and no arrow, and where it cannot meet the
 * mark of a neighbour. A card at the edge of the stage has its mark pulled in
 * just far enough to stay inside. On a circle, where an arrow can end anywhere,
 * the mark takes the bottom right corner when an arrow ends on the left one and
 * the right one is clearer.
 */
function markPlaces(boxes: Record<string, Box>, visual: LayoutInput, routeStyle: RouteStyle, stage: Rect): Record<string, Point> {
  const ends = new Map<string, Point[]>();
  for (const edge of visual.edges ?? []) {
    const from = boxes[edge.from];
    const to = boxes[edge.to];
    if (!from || !to) continue;
    const curve = route(from, to, routeStyle);
    ends.set(edge.from, [...(ends.get(edge.from) ?? []), curve.p0]);
    ends.set(edge.to, [...(ends.get(edge.to) ?? []), curve.p1]);
  }
  const minX = stage.x + MARK_REACH;
  const maxX = stage.x + stage.width - MARK_REACH;
  const places: Record<string, Point> = {};
  for (const [id, box] of Object.entries(boxes)) {
    const left = box.cx - box.w / 2;
    const top = box.cy - box.h / 2;
    const y = box.cy + box.h / 2 + MARK.out;
    /** A mark at the corner at `corner`, kept inside the stage. Pulled in under the card it would reach the bottom of its text; lower, it does not. */
    const at = (corner: number): Point => {
      const x = Math.min(Math.max(corner, minX), maxX);
      return {x, y: y + Math.min(MARK_DROP, Math.max(0, Math.abs(x - corner) - 4))};
    };
    const clearance = (place: Point): number => Math.min(Infinity, ...(ends.get(id) ?? []).map((end) => Math.hypot(end.x - place.x, end.y - place.y)));
    const usual = at(left - MARK.out);
    const other = at(left + box.w + MARK.out);
    const place = routeStyle === 'straight' && clearance(usual) < MARK_CLEAR && clearance(other) > clearance(usual) ? other : usual;
    places[id] = {x: place.x - left, y: place.y - top};
  }
  return places;
}

export function layoutDiagram(visual: LayoutInput, stage: Rect): DiagramLayout {
  const circle = visual.layout === 'circle';
  const place = (area: Rect): Placement => (circle ? placeCircle(visual, area) : placeRows(visual, area));

  let {boxes, scale} = place(stage);
  let groups = groupBoxes(visual, boxes);
  // A group's frame and title reach beyond its members. When that would leave the stage, the
  // whole diagram is laid out again in a stage made smaller by exactly that much.
  const over = {
    left: Math.max(0, stage.x - Math.min(Infinity, ...groups.map((g) => g.box.cx - g.box.w / 2))),
    right: Math.max(0, Math.max(-Infinity, ...groups.map((g) => g.box.cx + g.box.w / 2)) - (stage.x + stage.width)),
    top: Math.max(0, stage.y - Math.min(Infinity, ...groups.map((g) => g.box.cy - g.box.h / 2))),
    bottom: Math.max(0, Math.max(-Infinity, ...groups.map((g) => g.box.cy + g.box.h / 2)) - (stage.y + stage.height)),
  };
  if (over.left + over.right + over.top + over.bottom > 0) {
    // Rows are centred, so room made on one side is shared with the other: ask for it on both.
    const side = Math.max(over.left, over.right);
    ({boxes, scale} = place({x: stage.x + side, y: stage.y + over.top, width: stage.width - 2 * side, height: stage.height - over.top - over.bottom}));
    groups = groupBoxes(visual, boxes);
  }
  const routeStyle: RouteStyle = circle ? 'straight' : 'flow';

  // Stored data hangs under its box: as many rows as fit above whatever is below it.
  const dataRows: Record<string, number> = {};
  for (const [id, box] of Object.entries(boxes)) {
    const bottom = box.cy + box.h / 2;
    const below = Object.values(boxes).filter((other) => other.cy - other.h / 2 >= bottom && Math.abs(other.cx - box.cx) < (other.w + box.w) / 2 + DATA_ROW_OFFSET);
    const floor = below.length > 0 ? Math.min(...below.map((other) => other.cy - other.h / 2)) : stage.y + stage.height;
    dataRows[id] = Math.max(1, Math.min(MAX_DATA_ROWS, Math.floor((floor - bottom - DATA_ROW_OFFSET + 4) / DATA_ROW_PITCH)));
  }

  const labelSize = sharedLabelSize(
    nodeTexts(visual).flatMap(({id, label, sub}) => {
      const box = boxes[id];
      return box ? [{label, sub, width: box.w, height: box.h}] : [];
    }),
  );

  const curves = visual.style === 2 && !circle ? spreadCurves(visual, boxes) : undefined;
  return {boxes, groups, scale, labelSize, dataRows, marks: markPlaces(boxes, visual, routeStyle, stage), routeStyle, ...(curves ? {curves} : {})};
}

/** The arrows of a diagram, those whose heads come into one side of a box moved apart there, in the order they come from. */
function spreadCurves(visual: LayoutInput, boxes: Record<string, Box>): Record<string, Curve> {
  const curves: Record<string, Curve> = {};
  type End = {key: string; end: 'from' | 'to'; from: number; span: number; across: boolean};
  const sides = new Map<string, End[]>();
  for (const edge of visual.edges ?? []) {
    const a = boxes[edge.from];
    const b = boxes[edge.to];
    if (!a || !b) continue;
    const key = `${edge.from}>${edge.to}`;
    const curve = route(a, b, 'flow');
    curves[key] = curve;
    const heads: Array<{end: 'from' | 'to'; node: string; at: Point; box: Box; other: Box}> = [{end: 'to', node: edge.to, at: curve.p1, box: b, other: a}];
    if (edge.both) heads.push({end: 'from', node: edge.from, at: curve.p0, box: a, other: b});
    for (const head of heads) {
      const flat = Math.abs(head.at.x - head.box.cx) > head.box.w / 2;
      const side = flat ? (head.at.x < head.box.cx ? 'left' : 'right') : head.at.y < head.box.cy ? 'top' : 'bottom';
      const list = sides.get(`${head.node} ${side}`) ?? [];
      list.push({key, end: head.end, from: flat ? head.other.cy : head.other.cx, span: flat ? head.box.h : head.box.w, across: !flat});
      sides.set(`${head.node} ${side}`, list);
    }
  }
  for (const list of sides.values()) {
    if (list.length < 2) continue;
    list.sort((x, y) => x.from - y.from || x.key.localeCompare(y.key));
    const apart = Math.min(SPREAD, (0.6 * list[0]!.span) / (list.length - 1));
    list.forEach((item, index) => {
      const by = (index - (list.length - 1) / 2) * apart;
      const curve = curves[item.key]!;
      const moved = (p: Point): Point => (item.across ? {x: p.x + by, y: p.y} : {x: p.x, y: p.y + by});
      curves[item.key] = item.end === 'to' ? makeCurve(curve.p0, curve.c1, moved(curve.c2), moved(curve.p1)) : makeCurve(moved(curve.p0), moved(curve.c1), curve.c2, curve.p1);
    });
  }
  return curves;
}

/** The line of the arrow declared from one box to another, as a diagram draws it; null where a box is not there. */
export function curveBetween(layout: Pick<DiagramLayout, 'boxes' | 'routeStyle' | 'curves'>, from: string, to: string): Curve | null {
  const spread = layout.curves?.[`${from}>${to}`];
  if (spread) return spread;
  const a = layout.boxes[from];
  const b = layout.boxes[to];
  return a && b ? route(a, b, layout.routeStyle) : null;
}

/** Half the height of the label that travels with a message. */
export const MESSAGE_LABEL_HALF = 24;
/** Room kept between that label and the rows it travels between. */
const MESSAGE_LABEL_GAP = 4;

/**
 * Height at which a message label is drawn while its dot is at height `y` on
 * `curve`. Between two rows the label stays in the corridor between them, so it
 * never rides onto the boxes beside the path; the dot goes on into the box alone.
 */
export function messageLabelY(curve: Curve, y: number): number {
  if (!leavesVertically(curve)) return y;
  const inset = MESSAGE_LABEL_HALF + MESSAGE_LABEL_GAP - ROUTE_PAD;
  const low = Math.min(curve.p0.y, curve.p1.y) + inset;
  const high = Math.max(curve.p0.y, curve.p1.y) - inset;
  return low > high ? (low + high) / 2 : Math.min(Math.max(y, low), high);
}

// ---------------------------------------------------------------------------
// Where the small things of a diagram are drawn. The scene draws them from
// these boxes and the lint tests them against each other, so what the lint
// reports is what is on screen.
// ---------------------------------------------------------------------------

/** Radius of the dot a message travels as. */
export const MESSAGE_DOT_RADIUS = 13;
/** Radius of the head of a message that travels as a thing (`cargo`, style 2): about 64 px across. */
export const CARGO_RADIUS = 32;
/** How far the head of a message reaches from its middle: a thing is larger than a dot, and its label rides further off. */
export const headRadius = (message: {cargo?: unknown; big?: true}): number => (message.cargo === undefined ? MESSAGE_DOT_RADIUS : message.big ? BIG_CARGO_RADIUS : CARGO_RADIUS);
/** The room a message that travels as a thing takes with its head at `head`, a little inside its corners. */
export const cargoBox = (head: Point, radius: number = CARGO_RADIUS): Box => ({cx: head.x, cy: head.y, w: 2 * radius - 6, h: 2 * radius - 12});
/** How much wider than its text the label of a travelling message is, and how far from the centre of its dot it rides. */
const MESSAGE_LABEL_PAD = 28;
export const MESSAGE_LABEL_OFFSET = 28;

/**
 * The side of its dot a message label rides on along `curve`: 1 for the right, -1 for the left.
 * One side for the whole way, so that a label never jumps across its own dot.
 *
 * It is the side on which the label has room beside the dot from one end of the
 * arrow to the other. When both sides have that, the one with more room where the
 * message arrives: that is where it is read. When neither has, as on an arrow from
 * one edge of the stage to the other, the side with room where it arrives, because
 * a label held back by the edge of the stage there would sit on the arrowhead.
 */
function messageLabelSide(curve: Curve, width: number, stage: Rect, offset: number): 1 | -1 {
  const reach = offset + width;
  const xs = [0, 0.5, 1].map((t) => pointOn(curve, t).x);
  const hasRoom = (side: 1 | -1): boolean => xs.every((x) => (side > 0 ? x + reach <= stage.x + stage.width : x - reach >= stage.x));
  const roomier: 1 | -1 = curve.p1.x > stage.x + stage.width / 2 ? -1 : 1;
  return hasRoom(roomier) || !hasRoom(-roomier as 1 | -1) ? roomier : (-roomier as 1 | -1);
}

/** How far from the middle of a head `radius` in size its label rides. */
const labelOffset = (radius: number): number => MESSAGE_LABEL_OFFSET + Math.max(0, radius - MESSAGE_DOT_RADIUS);

/** The label of a message that is at `t` along `curve`: beside its head, `radius` in size, and inside the stage. */
export function messageLabelBox(curve: Curve, t: number, label: string, stage: Rect, radius: number = MESSAGE_DOT_RADIUS): Box {
  const head = pointOn(curve, t);
  const offset = labelOffset(radius);
  const w = textWidth(label, TYPE.technical, 'mono') + MESSAGE_LABEL_PAD;
  const side = messageLabelSide(curve, w, stage, offset);
  const cx = Math.min(Math.max(head.x + side * (w / 2 + offset), stage.x + w / 2), stage.x + stage.width - w / 2);
  return {cx, cy: messageLabelY(curve, head.y), w, h: 2 * MESSAGE_LABEL_HALF};
}

/**
 * How much of that label is drawn, 0 to 1. An arrow from one edge of the stage
 * to the other leaves the label no room beside its dot where the message sets
 * off: held back by the edge of the stage, it would sit on its own dot. So it is
 * left out there, and comes in as the dot makes room for it.
 */
export function messageLabelShown(curve: Curve, t: number, label: string, stage: Rect, radius: number = MESSAGE_DOT_RADIUS): number {
  const box = messageLabelBox(curve, t, label, stage, radius);
  // From the centre of the head to the near edge of the label: the full offset, unless the stage held the label back.
  const clear = Math.abs(box.cx - pointOn(curve, t).x) - box.w / 2;
  return Math.min(1, Math.max(0, (clear - radius) / (labelOffset(radius) - radius)));
}

/** The label an arrow carries at its middle. */
export function edgeLabelBox(curve: Curve, label: string): Box {
  const middle = pointOn(curve, 0.5);
  return {cx: middle.x, cy: middle.y, w: textWidth(label, TYPE.small, 'mono') + 24, h: 42};
}

/** Length of the head of an arrow, from its tip to its back, in a look whose heads are of the usual size. */
export const ARROW_HEAD = 16;

/** How much of an arrow's head is drawn, 0 to 1, when `draw` of its line is: the head comes last. */
export const arrowHeadShown = (draw: number): number => Math.min(1, Math.max(0, (draw - 0.9) * 10));

/**
 * How long the arrow between two boxes of a laid-out diagram is, whichever way round it is asked for: what a
 * message that keeps one speed is timed by (`DiagramStateOptions.hopLength`). Undefined for boxes with no arrow
 * between them.
 */
export function hopLengths(visual: Pick<ResolvedDiagram, 'edges'>, layout: Pick<DiagramLayout, 'boxes' | 'routeStyle' | 'curves'>): (from: string, to: string) => number | undefined {
  const lengths = new Map<string, number>();
  for (const edge of visual.edges ?? []) {
    const curve = curveBetween(layout, edge.from, edge.to);
    if (!curve) continue;
    const {length} = curve;
    lengths.set(`${edge.from}>${edge.to}`, length);
    lengths.set(`${edge.to}>${edge.from}`, length);
  }
  return (from, to) => lengths.get(`${from}>${to}`);
}

/** How much of the label at an arrow's middle is drawn, 0 to 1, when `draw` of its line is. */
export const edgeLabelShown = (draw: number): number => Math.min(1, Math.max(0, (draw - 0.6) * 2.5));

/**
 * The same on a board, where a line is drawn over `frames` frames along the curve browsers call "ease" and its
 * label fades in over `label` frames from frame `labelFrom`: how strong the label is when `draw` of the line is.
 */
export function edgeLabelFade(draw: number, frames: number, at: {labelFrom: number; label: number}): number {
  const from = cssEase(at.labelFrom / frames);
  const to = cssEase((at.labelFrom + at.label) / frames);
  return Math.min(1, Math.max(0, (draw - from) / (to - from)));
}

/** Space between the letters of a group's title. */
export const GROUP_TITLE_SPACING = 1.5;
/** How far inside the corner of its frame a group's title starts. */
const GROUP_TITLE_INSET = {x: 25, y: 13};

/** Width of a group title of this many characters: capitals of a font in which every character is as wide as the next. */
export const groupTitleWidth = (characters: number): number => characters * (textWidth('X', TYPE.small, 'mono') + GROUP_TITLE_SPACING);

/** The line a group's title is written on, in capitals, inside the top left corner of its frame. */
export function groupTitleBox(frame: Box, label: string): Box {
  const w = textWidth(label.toUpperCase(), TYPE.small, 'mono') + Array.from(label).length * GROUP_TITLE_SPACING;
  const h = TYPE.small * 1.3;
  return {cx: frame.cx - frame.w / 2 + GROUP_TITLE_INSET.x + w / 2, cy: frame.cy - frame.h / 2 + GROUP_TITLE_INSET.y + h / 2, w, h};
}

/**
 * The part of that line the letters fill. Capitals of the technical font are
 * 0.73 of its size tall and stand on a baseline 1.01 of its size below the top
 * of the line; the rest of the line is room for descenders, which capitals do
 * not have. A thin line may cross that room without touching the title.
 */
export function groupTitleInk(frame: Box, label: string): Box {
  const line = groupTitleBox(frame, label);
  const top = line.cy - line.h / 2 + TYPE.small * 0.28;
  const bottom = line.cy - line.h / 2 + TYPE.small * 1.01;
  // The space after the last letter is empty too.
  return {cx: line.cx - GROUP_TITLE_SPACING / 2, cy: (top + bottom) / 2, w: line.w - GROUP_TITLE_SPACING, h: bottom - top};
}

/** The `index`-th row of stored data shown under a card. */
export function dataRowBox(card: Box, text: string, index: number): Box {
  const h = DATA_ROW_PITCH - 4;
  return {cx: card.cx, cy: card.cy + card.h / 2 + DATA_ROW_OFFSET + index * DATA_ROW_PITCH + h / 2, w: textWidth(text, TYPE.small, 'mono') + 28, h};
}

/** How far above its box a note about that box is centred. */
const NOTE_LIFT = 52;

/**
 * A note. One about a box sits above that box, pulled in from the sides of the
 * stage; any other goes in the strip under the diagram.
 */
export function noteBox(text: string, anchor: Box | undefined, stage: Rect): Box {
  const maxWidth = calloutMaxWidth(stage);
  const w = calloutWidth(text, maxWidth);
  const h = calloutFontSize(text, maxWidth) * 1.15 + 25;
  if (!anchor) {
    const strip = calloutCentre(stage);
    return {cx: strip.x, cy: strip.y, w, h};
  }
  return {cx: Math.min(Math.max(anchor.cx, stage.x + w / 2), stage.x + stage.width - w / 2), cy: anchor.cy - anchor.h / 2 - NOTE_LIFT, w, h};
}

/**
 * How far from its box a speech bubble is centred, further than a note so that its tail has room, and how much lower it
 * is than a note: together they let it stand between two rows of a picture.
 */
const BUBBLE_LIFT = 54;
const BUBBLE_TIGHT = 10;
/**
 * The tail of a speech bubble: half the width of its foot, how far above its box its tip stops, how short it may be,
 * how far to the side of the middle of the box it points (as a share of the box's width, clear of an arrow into the
 * middle of its top edge), and how far further to that side its foot is.
 */
const BUBBLE_TAIL = {half: 13, gap: 4, least: 8, aside: 0.28, lean: 12} as const;

/**
 * A speech bubble about its box (`bubble`, style 2): as wide as a note and a little lower, and further above its box to
 * leave room for its tail. Over a box near the header it stays under the header, with a shorter tail, and under a box
 * too high even for that.
 */
export function bubbleBox(text: string, anchor: Box, stage: Rect): Box {
  const note = noteBox(text, anchor, stage);
  const h = note.h - BUBBLE_TIGHT;
  const top = anchor.cy - anchor.h / 2;
  const above = Math.max(top - BUBBLE_LIFT, HEADER.y + HEADER.height - 3 + h / 2);
  return {...note, h, cy: above + h / 2 + BUBBLE_TAIL.gap + BUBBLE_TAIL.least <= top ? above : anchor.cy + anchor.h / 2 + BUBBLE_LIFT};
}

/** The note about a box as it is drawn: a speech bubble, or a plain note. */
export const nearNoteBox = (note: {text: string; bubble?: unknown}, anchor: Box | undefined, stage: Rect): Box =>
  note.bubble !== undefined && anchor ? bubbleBox(note.text, anchor, stage) : noteBox(note.text, anchor, stage);

/**
 * The tail of a speech bubble to its box: the two ends of its foot on the edge of the bubble that faces the box (its
 * foot, or its top under a box), and its tip between them, just clear of the box. It points to one side of the box, the
 * side the bubble is pulled towards, or the left.
 */
export function bubbleTail(bubble: Box, anchor: Box): readonly [Point, Point, Point] {
  const side = anchor.cx < bubble.cx - 0.5 ? 1 : -1;
  const reach = Math.max(0, bubble.w / 2 - 36);
  const within = (x: number): number => Math.min(bubble.cx + reach, Math.max(bubble.cx - reach, x));
  const tip = anchor.cx + side * BUBBLE_TAIL.aside * anchor.w;
  const foot = within(tip + side * BUBBLE_TAIL.lean);
  // Down from a bubble above its box, up from one under it.
  const way = bubble.cy < anchor.cy ? 1 : -1;
  const edge = bubble.cy + (way * bubble.h) / 2;
  return [{x: foot - BUBBLE_TAIL.half, y: edge}, {x: tip, y: anchor.cy - way * (anchor.h / 2 + BUBBLE_TAIL.gap)}, {x: foot + BUBBLE_TAIL.half, y: edge}];
}

/** A big word ("style 2"): the sizes it is written between, and the room kept clear of the stage's sides. */
export const BIG_WORD = {most: 160, least: 96, side: 24} as const;
/** Room past each end of a big word for what is drawn behind it, and how tall its box is, both in em. */
const BIG_WORD_PAD = 0.3;
const BIG_WORD_HEIGHT = 1.3;

/**
 * Where a big word stands, in the middle of the stage, and the size it is written at: as large as `BIG_WORD.most`,
 * smaller where it has to be to leave the sides of the stage clear. Measured as the wider of the label font and the
 * board's handwriting, so that a design writing in either fits.
 */
export function bigWordPlace(text: string, stage: Rect): {box: Box; size: number} {
  const em = Math.max(textWidth(text, 1, 'heavy'), textWidth(text, 1, 'shantell'));
  const size = Math.min(BIG_WORD.most, Math.floor((stage.width - 2 * BIG_WORD.side) / (em + BIG_WORD_PAD)));
  return {box: {cx: stage.x + stage.width / 2, cy: stage.y + stage.height / 2, w: (em + BIG_WORD_PAD) * size, h: BIG_WORD_HEIGHT * size}, size};
}
