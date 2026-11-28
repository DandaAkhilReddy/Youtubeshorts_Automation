/**
 * Where everything on a hash ring goes. Pure functions, no React.
 *
 * Node cards sit centred on the ring line (their label is inside the card, so
 * the ring can be as wide as the stage allows). Key labels are pills inside the
 * ring, tied to their position on the ring by a short leader line; when keys or
 * nodes crowd each other, pills move to the nearest free spot, outside the ring
 * if the inside is full.
 *
 * Real hash positions are uneven, so two nodes can be closer than a card is
 * wide. Their cards are then eased apart, and the whole ring is stretched with
 * them: every true position has a "display angle" (`angleOf`), which is the
 * same thing unless nodes crowd. Stretching never changes the order of anything
 * around the ring, so a key always shows on the side of a node it is really on.
 */
import type {ResolvedRing} from '../../../core/resolve';
import {boxExit, onCircle, type Box, type Point} from '../../kit/geometry';
import {textWidth} from '../../kit/text';
import {TYPE, type Rect} from '../../theme';

export type KeyPlacement = {
  /**
   * Display angle at which the key's marker is drawn. Its own position, unless
   * that is underneath a node card or on top of another key: then the marker
   * moves just far enough to be seen, staying between the same two nodes.
   */
  angle: number;
  /** The marker on the ring line. */
  dot: Point;
  /** Its label. */
  pill: Box;
  /** Unit vector from the dot towards the side its pill is on; the key drops onto the ring from there. */
  dropFrom: Point;
};

/** A stretch of the ring as drawn: display degrees, clockwise. */
export type Arc = {from: number; span: number};

export type RingLayout = {
  centre: Point;
  radius: number;
  /** NodeCard icon scale for the node cards. */
  cardScale: number;
  nodes: Record<string, Box>;
  /** Display angle at which the ring line, going clockwise, disappears under each node's card. */
  entries: Record<string, number>;
  keys: Record<string, KeyPlacement>;
  keyFontSize: number;
  /** Display angle, in [0, 360), of a true ring position. */
  angleOf: (degrees: number) => number;
  /** Where to draw the true arc that starts at `from` and runs `span` degrees clockwise. */
  arcOf: (from: number, span: number) => Arc;
  /**
   * The path of a dot walking from a key's marker to the edge of a node's card,
   * given the true distance between them. Empty when the marker already touches the card.
   */
  walkOf: (keyId: string, nodeId: string, trueSpan: number) => Arc;
};

const STAGE_MARGIN = 12;
/** Room above the topmost card for the "new" badge that overhangs its corner. */
const BADGE_OVERHANG = 22;
/** Height of the card NodeCard's icon scale is relative to. */
const REFERENCE_CARD_H = 196;
/** Gap between the ring line and the nearest corner of a key pill. */
const PILL_CLEARANCE = 20;
/** The middle of the ring belongs to the "n / m keys moved" readout; key pills stay out of it. */
const HUB = {w: 236, h: 124};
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
/** Distance kept between the centres of two key markers. */
const MARKER_SPACING = 26;
/** A walking dot stops this far under the edge of its node's card, so it is seen all the way and then gone. */
const WALK_INSET = 22;
/** Room kept between two node cards that had to be eased apart. */
const CARD_GAP = 14;
const SEPARATION_PASSES = 300;
/** Two close cards are eased further apart to seat up to this many keys that hash between them. */
const MARKER_SEATS = 3;

const norm = (degrees: number): number => ((degrees % 360) + 360) % 360;
/** Degrees travelled going clockwise from `from` to `to`, in [0, 360). */
const clockwise = (from: number, to: number): number => norm(to - from);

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

type LayoutInput = Pick<ResolvedRing, 'nodes' | 'keys'> & Partial<Pick<ResolvedRing, 'steps'>>;

export function layoutRing(visual: LayoutInput, stage: Rect): RingLayout {
  const card = cardSize(visual.nodes.length);
  const radius = Math.min(stage.width / 2 - card.w / 2 - STAGE_MARGIN, stage.height / 2 - card.h / 2 - STAGE_MARGIN - BADGE_OVERHANG / 2);
  // Centred, but never so high that a badge on the topmost card leaves the stage.
  const highest = stage.y + STAGE_MARGIN + BADGE_OVERHANG + card.h / 2 + radius;
  const centre = {x: stage.x + stage.width / 2, y: Math.max(highest, stage.y + stage.height / 2)};

  const boxAt = (degrees: number): Box => {
    const p = onCircle(centre, radius, degrees);
    return {cx: p.x, cy: p.y, w: card.w, h: card.h};
  };

  const sorted = visual.nodes.map((node, index) => ({node, index})).sort((x, y) => x.node.pos - y.node.pos || x.index - y.index);
  const count = sorted.length;
  const keyDefs = visual.keys ?? [];
  const degreesPerPixel = 180 / (Math.PI * radius);

  // The ring is cut at every node. The last piece wraps past the top and takes
  // whatever is left of the circle, which also covers nodes that all share one position.
  const trueSpans = sorted.map((entry, i) =>
    i === count - 1 ? 360 - (entry.node.pos - sorted[0]!.node.pos) : sorted[i + 1]!.node.pos - entry.node.pos,
  );
  /** The piece a true position falls in, and how far into it (0..1). A node's own position ends the piece before it. */
  const locate = (degrees: number): {piece: number; into: number} => {
    for (let i = 0; i < count; i++) {
      if (trueSpans[i]! <= 0) continue;
      const offset = clockwise(sorted[i]!.node.pos, degrees) || 360;
      if (offset <= trueSpans[i]! + 1e-9) return {piece: i, into: Math.min(1, offset / trueSpans[i]!)};
    }
    // Unreachable: the pieces with a span cover the whole circle.
    return {piece: 0, into: 0};
  };
  const keysIn = sorted.map((): Array<{id: string; into: number}> => []);
  for (const key of keyDefs) {
    const at = locate(key.pos);
    keysIn[at.piece]!.push({id: key.id, into: at.into});
  }
  for (const inside of keysIn) inside.sort((x, y) => x.into - y.into);

  // Ease apart the cards of nodes that hash close together. Display angles are
  // kept unwrapped (they may leave [0, 360)) so that ring order is plain numeric order.
  const shown = sorted.map((entry) => entry.node.pos);
  /**
   * Smallest angle between two neighbouring cards centred on `mid` at which they
   * no longer touch, with room on the ring line between them for `markers` keys.
   */
  const separation = (mid: number, markers: number): number => {
    let apart = 0;
    while (apart < 120 && overlaps(boxAt(mid - apart / 2), boxAt(mid + apart / 2), CARD_GAP / 2)) apart += 0.25;
    // More keys than this share whatever room there is; cards are not pushed far from their positions for them.
    const seats = Math.min(markers, MARKER_SEATS);
    const room = seats === 0 ? 0 : 2 * MARKER_CLEARANCE + (seats - 1) * MARKER_SPACING - CARD_GAP;
    return apart + room * degreesPerPixel;
  };
  for (let pass = 0; pass < SEPARATION_PASSES && count > 1; pass++) {
    let moved = false;
    for (let i = 0; i < count; i++) {
      const j = (i + 1) % count;
      const next = shown[j]! + (j === 0 ? 360 : 0);
      const short = separation((shown[i]! + next) / 2, keysIn[i]!.length) - (next - shown[i]!);
      if (short <= 0.01) continue;
      shown[i] = shown[i]! - short / 2;
      shown[j] = shown[j]! + short / 2;
      moved = true;
    }
    if (!moved) break;
  }
  const shownSpans = sorted.map((_, i) => (i === count - 1 ? shown[0]! + 360 - shown[i]! : shown[i + 1]! - shown[i]!));

  const nodes: Record<string, Box> = {};
  sorted.forEach((entry, i) => {
    nodes[entry.node.id] = boxAt(shown[i]!);
  });

  /**
   * Display degrees clockwise from the first node's card to a true position, in (0, 360].
   * Between two neighbouring nodes the ring is stretched evenly, so everything on it keeps its order.
   */
  const along = (degrees: number): number => {
    const {piece, into} = locate(degrees);
    return shown[piece]! - shown[0]! + into * shownSpans[piece]!;
  };
  const angleOf = (degrees: number): number => norm(shown[0]! + along(degrees));
  const arcOf = (from: number, span: number): Arc => {
    const start = along(from);
    if (span >= 359.99) return {from: norm(shown[0]! + start), span: 360};
    if (span < 0.01) return {from: norm(shown[0]! + start), span: 0};
    const length = along(from + span) - start;
    return {from: norm(shown[0]! + start), span: length < 0 ? length + 360 : length};
  };

  // Hidden nodes count too: a key label must not sit where a node will later join.
  const cards = Object.values(nodes);
  // A node that joins wears a badge on its top right corner for a while.
  const badgeOf = (box: Box): Box => ({cx: box.cx + box.w / 2 - 34, cy: box.cy - box.h / 2 - 4, w: 96, h: 44});
  const joins = new Set((visual.steps ?? []).flatMap((step) => (step.do === 'add' ? [step.node] : [])));
  const badged = (node: {id: string; hidden?: boolean | undefined}): boolean => node.hidden === true || joins.has(node.id);
  const badges = visual.nodes.filter(badged).map((node) => badgeOf(nodes[node.id]!));
  const obstacles = [...cards, ...badges, {cx: centre.x, cy: centre.y, ...HUB}];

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

  // How far the ring is hidden either side of each card, and where a walking dot goes under it.
  const cover = sorted.map((entry, i) => {
    const box = nodes[entry.node.id]!;
    const badge = badged(entry.node) ? badgeOf(box) : null;
    const covered = (degrees: number): boolean => {
      const p = onCircle(centre, radius, degrees);
      return distanceToBox(p, box) < MARKER_CLEARANCE || (badge !== null && distanceToBox(p, badge) < MARKER_CLEARANCE - 4);
    };
    const reach = (direction: 1 | -1, hit: (degrees: number) => boolean): number => {
      let offset = 0;
      while (offset < 90 && hit(shown[i]! + direction * offset)) offset += 0.5;
      return offset;
    };
    return {
      before: reach(-1, covered),
      after: reach(1, covered),
      edge: reach(-1, (degrees) => distanceToBox(onCircle(centre, radius, degrees), box) <= 0),
    };
  });
  const entries: Record<string, number> = {};
  sorted.forEach((entry, i) => {
    entries[entry.node.id] = norm(shown[i]! - cover[i]!.edge);
  });

  // Key markers: each stays between the two nodes it is really between, clear of
  // their cards, and far enough from its neighbours to be told apart.
  const spacing = MARKER_SPACING * degreesPerPixel;
  const angles = new Map<string, number>();
  keysIn.forEach((inside, i) => {
    if (inside.length === 0) return;
    const low = shown[i]! + cover[i]!.after;
    const high = shown[i]! + shownSpans[i]! - cover[(i + 1) % count]!.before;
    const placed = inside.map((key) => Math.min(Math.max(shown[i]! + key.into * shownSpans[i]!, low), high));
    if (high <= low) {
      // The two cards leave no free ring between them: the markers share the middle of what there is.
      placed.fill((low + high) / 2);
    } else if ((placed.length - 1) * spacing >= high - low) {
      // Too many for the room: spread them evenly over all of it.
      placed.forEach((_, n) => {
        placed[n] = low + ((high - low) * n) / (placed.length - 1);
      });
    } else {
      for (let n = 1; n < placed.length; n++) placed[n] = Math.max(placed[n]!, placed[n - 1]! + spacing);
      placed[placed.length - 1] = Math.min(placed[placed.length - 1]!, high);
      for (let n = placed.length - 2; n >= 0; n--) placed[n] = Math.min(placed[n]!, placed[n + 1]! - spacing);
    }
    inside.forEach((key, n) => angles.set(key.id, norm(placed[n]!)));
  });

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

  const walkOf = (keyId: string, nodeId: string, trueSpan: number): Arc => {
    const from = angles.get(keyId);
    const entry = entries[nodeId];
    if (from === undefined || entry === undefined) return {from: 0, span: 0};
    const span = clockwise(from, entry + WALK_INSET * degreesPerPixel);
    // A marker squeezed up against its node's card may sit a hair past the edge; that is no walk, not a lap of the ring.
    return {from, span: Math.abs(span - trueSpan) > 200 ? 0 : span};
  };

  return {centre, radius, cardScale: card.h / REFERENCE_CARD_H, nodes, entries, keys, keyFontSize, angleOf, arcOf, walkOf};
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

/** Horizontal padding and border of a callout box. */
const CALLOUT_CHROME = 50;
/** A callout is shrunk no further than this; a longer one wraps onto a second line instead. */
const CALLOUT_MIN = 34;

/**
 * Advance of one character of the label font, in em. Capitals are much wider
 * than the average glyph, so a note in capitals needs a smaller size than a
 * lower-case one with the same number of characters.
 */
const labelAdvance = (char: string): number => {
  if (char === ' ') return 0.22;
  if ('MWmw%@&'.includes(char)) return 0.86;
  if ("iIjl.,:;!'|".includes(char)) return 0.3;
  if (char === '-') return 0.4;
  if (char >= 'A' && char <= 'Z') return 0.6;
  if (char >= '0' && char <= '9') return 0.6;
  return 0.55;
};

/** Font size at which a callout of this text fits `maxWidth` on one line, between `CALLOUT_MIN` and the usual callout size. */
export function calloutFontSize(text: string, maxWidth: number): number {
  const em = Array.from(text).reduce((sum, char) => sum + labelAdvance(char), 0);
  return Math.max(CALLOUT_MIN, Math.min(TYPE.callout, (maxWidth - CALLOUT_CHROME) / Math.max(em, 1)));
}
