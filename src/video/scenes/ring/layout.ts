/**
 * Where everything on a hash ring goes. Pure functions, no React.
 *
 * Node cards sit centred on the ring line (their label is inside the card, so
 * the ring can be as wide as the stage allows). Key labels are pills inside the
 * ring, tied to their exact position on the ring by a short leader line; when
 * keys or nodes crowd each other, pills move to the nearest free spot, outside
 * the ring if the inside is full.
 */
import type {ResolvedRing} from '../../../core/resolve';
import {boxExit, onCircle, type Box, type Point} from '../../kit/geometry';
import {textWidth} from '../../kit/text';
import {TYPE, type Rect} from '../../theme';

export type KeyPlacement = {
  /**
   * Degrees at which the key's marker is drawn. Its true position, unless that is
   * underneath a node card: then the marker moves to the edge of the card, on the
   * side the key is really on.
   */
  angle: number;
  /** The marker on the ring line. */
  dot: Point;
  /** Its label. */
  pill: Box;
  /** Unit vector from the dot towards the side its pill is on; the key drops onto the ring from there. */
  dropFrom: Point;
};

export type RingLayout = {
  centre: Point;
  radius: number;
  /** NodeCard icon scale for the node cards. */
  cardScale: number;
  nodes: Record<string, Box>;
  keys: Record<string, KeyPlacement>;
  keyFontSize: number;
};

const STAGE_MARGIN = 12;
/** Room above the topmost card for the "new" badge that overhangs its corner. */
const BADGE_OVERHANG = 22;
/** Height of the card NodeCard's icon scale is relative to. */
const REFERENCE_CARD_H = 196;
/** Gap between the ring line and the nearest corner of a key pill. */
const PILL_CLEARANCE = 20;
/** The middle of the ring belongs to the "n / m keys moved" readout; key pills stay out of it. */
const HUB = {w: 176, h: 112};
/** Key pills are tried on a grid this fine, out to this far from their key. */
const SEARCH_STEP = 8;
const SEARCH_REACH = 320;
/** Extra leader length a spot inside the ring may cost before a spot outside it is preferred. */
const OUTSIDE_PENALTY = 70;
const REFINE_PASSES = 2;
/** A leader longer than this is worth moving a neighbouring pill for. */
const FAR_LEADER = 120;
/** Added to the cost of a spot that overlaps something, so any clean spot beats it. */
const UNCLEAN = 1e5;
/** Distance kept between a node card and the centre of a key marker. */
const MARKER_CLEARANCE = 16;
/** Distance kept between two markers pushed out from under the same card. */
const MARKER_SPACING = 26;

/**
 * Card size by node count. Even the narrowest is wide enough for NodeCard to
 * set an 8-character label at its minimum readable size.
 */
const cardSize = (count: number): {w: number; h: number} =>
  count <= 4 ? {w: 190, h: 150} : count <= 6 ? {w: 172, h: 134} : {w: 156, h: 122};

const overlaps = (a: Box, b: Box, gap: number): boolean =>
  Math.abs(a.cx - b.cx) < (a.w + b.w) / 2 + gap && Math.abs(a.cy - b.cy) < (a.h + b.h) / 2 + gap;

const overlapArea = (a: Box, b: Box): number =>
  Math.max(0, (a.w + b.w) / 2 - Math.abs(a.cx - b.cx)) * Math.max(0, (a.h + b.h) / 2 - Math.abs(a.cy - b.cy));

const corners = (box: Box): Point[] => [
  {x: box.cx - box.w / 2, y: box.cy - box.h / 2},
  {x: box.cx + box.w / 2, y: box.cy - box.h / 2},
  {x: box.cx - box.w / 2, y: box.cy + box.h / 2},
  {x: box.cx + box.w / 2, y: box.cy + box.h / 2},
];

/** Distance from a point to the nearest point of a box (0 inside it). */
const distanceToBox = (p: Point, box: Box): number =>
  Math.hypot(Math.max(0, Math.abs(p.x - box.cx) - box.w / 2), Math.max(0, Math.abs(p.y - box.cy) - box.h / 2));

/** Whether the segment from `a` to `b` passes through `box` grown by `pad` (Liang-Barsky clipping). */
const segmentHitsBox = (a: Point, b: Point, box: Box, pad: number): boolean => {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  let enter = 0;
  let leave = 1;
  const edges: Array<[number, number]> = [
    [-dx, a.x - (box.cx - box.w / 2 - pad)],
    [dx, box.cx + box.w / 2 + pad - a.x],
    [-dy, a.y - (box.cy - box.h / 2 - pad)],
    [dy, box.cy + box.h / 2 + pad - a.y],
  ];
  for (const [p, q] of edges) {
    if (p === 0) {
      if (q < 0) return false;
      continue;
    }
    const t = q / p;
    if (p < 0) enter = Math.max(enter, t);
    else leave = Math.min(leave, t);
    if (enter > leave) return false;
  }
  return true;
};

type LayoutInput = Pick<ResolvedRing, 'nodes' | 'keys'>;

export function layoutRing(visual: LayoutInput, stage: Rect): RingLayout {
  const card = cardSize(visual.nodes.length);
  const radius = Math.min(stage.width / 2 - card.w / 2 - STAGE_MARGIN, stage.height / 2 - card.h / 2 - STAGE_MARGIN - BADGE_OVERHANG / 2);
  // Centred, but never so high that a badge on the topmost card leaves the stage.
  const highest = stage.y + STAGE_MARGIN + BADGE_OVERHANG + card.h / 2 + radius;
  const centre = {x: stage.x + stage.width / 2, y: Math.max(highest, stage.y + stage.height / 2)};

  const nodes: Record<string, Box> = {};
  for (const node of visual.nodes) {
    const p = onCircle(centre, radius, node.pos);
    nodes[node.id] = {cx: p.x, cy: p.y, w: card.w, h: card.h};
  }
  // Hidden nodes count too: a key label must not sit where a node will later join.
  const cards = Object.values(nodes);
  // A node that joins wears a "new" badge on its top right corner for a while.
  const badgeOf = (box: Box): Box => ({cx: box.cx + box.w / 2 - 34, cy: box.cy - box.h / 2 - 4, w: 96, h: 44});
  const badges = visual.nodes.filter((node) => node.hidden).map((node) => badgeOf(nodes[node.id]!));
  const obstacles = [...cards, ...badges, {cx: centre.x, cy: centre.y, ...HUB}];

  const keyDefs = visual.keys ?? [];
  const keyFontSize = keyDefs.length <= 6 ? TYPE.technical : TYPE.small;
  const pillHeight = keyFontSize + 18;

  const insideRing = (box: Box): boolean =>
    corners(box).every((c) => Math.hypot(c.x - centre.x, c.y - centre.y) <= radius - PILL_CLEARANCE);
  const outsideRing = (box: Box): boolean =>
    distanceToBox(centre, box) >= radius + PILL_CLEARANCE &&
    box.cx - box.w / 2 >= stage.x + STAGE_MARGIN &&
    box.cx + box.w / 2 <= stage.x + stage.width - STAGE_MARGIN &&
    box.cy - box.h / 2 >= stage.y + STAGE_MARGIN &&
    box.cy + box.h / 2 <= stage.y + stage.height - STAGE_MARGIN;

  type Slot = {pill: Box; leader: {from: Point; to: Point}; cost: number};
  const slots = new Map<string, Slot>();

  /** The best place for one key's pill, given where every other pill already is. */
  const solve = (dot: Point, w: number, others: Slot[]): Slot => {
    const inward = {x: (centre.x - dot.x) / radius, y: (centre.y - dot.y) / radius};
    const clean = (box: Box): boolean => {
      if (obstacles.some((other) => overlaps(box, other, 6)) || others.some((other) => overlaps(box, other.pill, 7))) return false;
      if (others.some((other) => segmentHitsBox(other.leader.from, other.leader.to, box, 4))) return false;
      const anchor = boxExit(box, dot);
      // A leader may clip the bounding box of a card by a few pixels: the card's corners are rounded.
      return !others.some((other) => segmentHitsBox(dot, anchor, other.pill, 4)) && !cards.some((other) => segmentHitsBox(dot, anchor, other, -6));
    };
    let best: {box: Box; cost: number} | null = null;
    // Used only when the ring is too crowded for a clean spot: the place that covers the least.
    let leastCrowded: {box: Box; cost: number} | null = null;
    for (let dx = -SEARCH_REACH; dx <= SEARCH_REACH; dx += SEARCH_STEP) {
      for (let dy = -SEARCH_REACH; dy <= SEARCH_REACH; dy += SEARCH_STEP) {
        const box = {cx: dot.x + dx, cy: dot.y + dy, w, h: pillHeight};
        const inside = insideRing(box);
        if (!inside && !outsideRing(box)) continue;
        // Shortest leader wins; a pill straight in from its key beats one off to the side,
        // and inside the ring beats outside, where keys only go when the inside is full.
        const across = Math.abs(dx * inward.y - dy * inward.x);
        const cost = distanceToBox(dot, box) + across * 0.3 + (inside ? 0 : OUTSIDE_PENALTY);
        if (best && cost >= best.cost) continue;
        if (clean(box)) {
          best = {box, cost};
        } else if (!best) {
          const crowd = UNCLEAN + cost + [...obstacles, ...others.map((other) => other.pill)].reduce((sum, other) => sum + overlapArea(box, other), 0);
          if (!leastCrowded || crowd < leastCrowded.cost) leastCrowded = {box, cost: crowd};
        }
      }
    }
    const found = best ?? leastCrowded ?? {box: {cx: dot.x + inward.x * 80, cy: dot.y + inward.y * 80, w, h: pillHeight}, cost: 2 * UNCLEAN};
    return {pill: found.box, leader: {from: dot, to: boxExit(found.box, dot)}, cost: found.cost};
  };

  // A key within a few degrees of a node would have its marker hidden by the card.
  const degreesPerPixel = 180 / (Math.PI * radius);
  const angles = new Map(keyDefs.map((key) => [key.id, key.pos]));
  for (const node of visual.nodes) {
    const box = nodes[node.id]!;
    const badge = node.hidden ? badgeOf(box) : null;
    const covered = (degrees: number): boolean => {
      const p = onCircle(centre, radius, degrees);
      return distanceToBox(p, box) < MARKER_CLEARANCE || (badge !== null && distanceToBox(p, badge) < MARKER_CLEARANCE - 4);
    };
    for (const direction of [1, -1]) {
      // Offsets are measured away from the node, so the key nearest the node stays nearest.
      const offset = (id: string): number => (((direction * (angles.get(id)! - node.pos)) % 360) + 360) % 360;
      const side = keyDefs.filter((key) => offset(key.id) < 90).sort((a, b) => offset(a.id) - offset(b.id));
      let frontier = 0;
      for (const key of side) {
        const own = offset(key.id);
        // Past the card, a key only moves if a marker pushed out before it now sits on top of it.
        if (own >= frontier && !covered(node.pos + direction * own)) break;
        let shown = Math.max(own, frontier);
        while (covered(node.pos + direction * shown) && shown < 90) shown += 0.5;
        angles.set(key.id, node.pos + direction * shown);
        frontier = shown + MARKER_SPACING * degreesPerPixel;
      }
    }
  }

  const shapes = new Map(
    keyDefs.map((key) => [key.id, {dot: onCircle(centre, radius, angles.get(key.id)!), w: Math.round(textWidth(key.label, keyFontSize, 'mono') + 26)}]),
  );
  const place = (id: string, without: string[] = []): Slot => {
    const shape = shapes.get(id)!;
    const others = [...slots].filter(([other]) => other !== id && !without.includes(other)).map(([, slot]) => slot);
    return solve(shape.dot, shape.w, others);
  };

  // Keys are placed one at a time in ring order, so an early key can take the only
  // good spot of a later one. Each pass therefore gives every key a second look,
  // and lets a key that ended up far from its marker trade places with a neighbour.
  const ids = [...keyDefs].sort((a, b) => a.pos - b.pos).map((key) => key.id);
  for (const id of ids) slots.set(id, place(id));
  for (let pass = 0; pass < REFINE_PASSES; pass++) {
    for (const id of ids) {
      slots.set(id, place(id));
      const mine = slots.get(id)!;
      if (mine.cost < FAR_LEADER) continue;
      for (const other of ids) {
        if (other === id) continue;
        const theirs = slots.get(other)!;
        const current = slots.get(id)!;
        const moved = place(id, [other]);
        if (moved.cost >= current.cost) continue;
        slots.set(id, moved);
        const displaced = place(other);
        if (moved.cost + displaced.cost < current.cost + theirs.cost) {
          slots.set(other, displaced);
        } else {
          slots.set(id, current);
        }
      }
    }
  }

  const keys: Record<string, KeyPlacement> = {};
  for (const key of keyDefs) {
    const slot = slots.get(key.id)!;
    const dot = slot.leader.from;
    const side = Math.hypot(slot.pill.cx - centre.x, slot.pill.cy - centre.y) < radius ? 1 : -1;
    keys[key.id] = {angle: angles.get(key.id)!, dot, pill: slot.pill, dropFrom: {x: (side * (centre.x - dot.x)) / radius, y: (side * (centre.y - dot.y)) / radius}};
  }

  return {centre, radius, cardScale: card.h / REFERENCE_CARD_H, nodes, keys, keyFontSize};
}

/** SVG path of the arc that starts at `from` degrees and runs `span` degrees clockwise. */
export function arcPath(centre: Point, radius: number, from: number, span: number): string {
  const clamped = Math.min(360, Math.max(0, span));
  if (clamped <= 0) return '';
  const point = (degrees: number): string => {
    const p = onCircle(centre, radius, degrees);
    return `${p.x.toFixed(2)} ${p.y.toFixed(2)}`;
  };
  const r = radius.toFixed(2);
  if (clamped >= 359.99) {
    // A single SVG arc cannot describe a full circle: its two ends would coincide.
    return `M ${point(from)} A ${r} ${r} 0 1 1 ${point(from + 180)} A ${r} ${r} 0 1 1 ${point(from + 360)}`;
  }
  return `M ${point(from)} A ${r} ${r} 0 ${clamped > 180 ? 1 : 0} 1 ${point(from + clamped)}`;
}
