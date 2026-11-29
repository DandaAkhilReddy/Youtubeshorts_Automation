/**
 * What the label of a travelling message is drawn over, found by replaying the
 * scene. Every frame during which a labelled message is in flight is laid out
 * as the renderer lays it out, and the label is tested against everything else
 * that is on screen at that moment.
 *
 * Time matters, which is why this is a replay and not a look at the layout: a
 * badge that appears once the message has landed is not in its way, and one
 * that is already there is.
 *
 * Pure: no React.
 */
import type {ResolvedDiagram} from '../../../core/resolve';
import {badgeBox} from '../../kit/card';
import {reverseCurve, route, type Box, type Curve} from '../../kit/geometry';
import type {Rect} from '../../theme';
import {MAX_DATA_ROWS, dataRowBox, edgeLabelBox, groupTitleBox, messageLabelBox, type DiagramLayout} from './layout';
import {BURST_STAGGER, HOP_FRAMES, computeDiagramState, edgeKey} from './state';

export type Covered =
  | {kind: 'box'; id: string}
  | {kind: 'badge'; id: string; text: string}
  | {kind: 'row'; id: string; text: string}
  | {kind: 'arrow label'; from: string; to: string; text: string}
  | {kind: 'group title'; id: string; text: string}
  | {kind: 'message label'; step: number; text: string};

export type LabelOverlap = {
  /** Index in `visual.steps` of the step that sends the message. */
  step: number;
  label: string;
  /** The arrow the message was on when its label covered something. */
  from: string;
  to: string;
  covered: Covered;
};

/** Two things that overlap by less than this many pixels only touch. */
const TOUCH = 3;
/** A label or a badge that is still fading in is not in anybody's way yet. */
const THERE = 0.6;

const overlap = (a: Box, b: Box): boolean => Math.abs(a.cx - b.cx) < (a.w + b.w) / 2 - TOUCH && Math.abs(a.cy - b.cy) < (a.h + b.h) / 2 - TOUCH;

const nameOf = (covered: Covered): string => {
  switch (covered.kind) {
    case 'box':
      return `box ${covered.id}`;
    case 'badge':
    case 'row':
    case 'group title':
      return `${covered.kind} ${covered.id} ${covered.text}`;
    case 'arrow label':
      return `arrow label ${covered.from}>${covered.to}`;
    case 'message label':
      return `message label ${covered.step}`;
  }
};

/**
 * Every thing a message label of this scene is drawn over, once each. `sceneFrames`
 * is the length of the scene when another one follows it, as the renderer is told.
 */
export function labelOverlaps(visual: ResolvedDiagram, layout: DiagramLayout, stage: Rect, sceneFrames?: number): LabelOverlap[] {
  const curves = new Map<string, Curve>();
  for (const edge of visual.edges ?? []) {
    const a = layout.boxes[edge.from];
    const b = layout.boxes[edge.to];
    if (a && b) curves.set(edgeKey(edge.from, edge.to), route(a, b, layout.routeStyle));
  }
  const travel = (from: string, to: string): Curve | null => {
    const forward = curves.get(edgeKey(from, to));
    if (forward) return forward;
    const backward = curves.get(edgeKey(to, from));
    return backward ? reverseCurve(backward) : null;
  };

  // The frames worth looking at: while a message that carries a label is on its way.
  const frames = new Set<number>();
  for (const step of visual.steps) {
    if ((step.do !== 'send' && step.do !== 'broadcast') || !step.label) continue;
    const hops = step.do === 'send' ? step.path.length - 1 : 1;
    const burst = step.do === 'send' ? (step.count ?? 1) : 1;
    const last = step.frame + hops * HOP_FRAMES + (burst - 1) * BURST_STAGGER;
    for (let frame = step.frame; frame <= last; frame++) frames.add(frame);
  }

  const found = new Map<string, LabelOverlap>();
  for (const frame of [...frames].sort((a, b) => a - b)) {
    const state = computeDiagramState(visual, frame, {sceneFrames});
    const labels = state.packets.flatMap((packet) => {
      if (!packet.label || packet.opacity < THERE) return [];
      const curve = travel(packet.from, packet.to);
      // A packet's key starts with the index of its step.
      return curve ? [{step: Number(packet.key.split('-')[0]), text: packet.label, from: packet.from, to: packet.to, box: messageLabelBox(curve, packet.t, packet.label, stage)}] : [];
    });
    if (labels.length === 0) continue;

    const things: Array<{covered: Covered; box: Box}> = [];
    for (const node of state.nodes) {
      const card = layout.boxes[node.id];
      if (!card || node.appear < THERE) continue;
      things.push({covered: {kind: 'box', id: node.id}, box: card});
      if (node.badge && node.badge.appear >= THERE) things.push({covered: {kind: 'badge', id: node.id, text: node.badge.text}, box: badgeBox(node.badge.text, card)});
      node.rows.slice(-(layout.dataRows[node.id] ?? MAX_DATA_ROWS)).forEach((row, index) => {
        if (row.appear >= THERE) things.push({covered: {kind: 'row', id: node.id, text: row.text}, box: dataRowBox(card, row.text, index)});
      });
    }
    for (const edge of state.edges) {
      const curve = curves.get(edge.key);
      if (curve && edge.label && edge.draw >= THERE && edge.opacity >= THERE) {
        things.push({covered: {kind: 'arrow label', from: edge.from, to: edge.to, text: edge.label}, box: edgeLabelBox(curve, edge.label)});
      }
    }
    for (const group of layout.groups) {
      const shown = state.groups.find((entry) => entry.id === group.id);
      if (shown && shown.appear >= THERE) things.push({covered: {kind: 'group title', id: group.id, text: group.label}, box: groupTitleBox(group.box, group.label)});
    }

    for (const label of labels) {
      const report = (covered: Covered): void => {
        const key = `${label.step} ${nameOf(covered)}`;
        if (!found.has(key)) found.set(key, {step: label.step, label: label.text, from: label.from, to: label.to, covered});
      };
      for (const thing of things) if (overlap(label.box, thing.box)) report(thing.covered);
      // Two labels on top of each other are reported once, by the message that was listed first.
      for (const other of labels) {
        if (other.step > label.step && overlap(label.box, other.box)) report({kind: 'message label', step: other.step, text: other.text});
      }
    }
  }
  return [...found.values()];
}
