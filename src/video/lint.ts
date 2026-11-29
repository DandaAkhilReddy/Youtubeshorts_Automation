/**
 * Checks on a storyboard that need the real layout: whether what it asks to be
 * drawn fits where it will be drawn. The validator in src/core knows the rules
 * of the format; this knows the size of a box.
 *
 * Every check lays the scene out exactly as the renderer will and measures the
 * text with the same font metrics, so an issue reported here is something a
 * viewer would see: a label running over the border of its box, two boxes on
 * top of each other, a frame drawn through a box that is not in the group.
 *
 * Pure: no Node APIs, no React. Run it wherever a storyboard is validated for
 * its author, and treat what it returns like validator issues.
 */
import {DEFAULT_BRAND} from '../core/brand';
import {resolveStoryboard, type ResolvedDiagram, type ResolvedLog, type ResolvedRing, type ResolvedSequence} from '../core/resolve';
import type {DiagramVisual, SequenceVisual, Storyboard} from '../core/storyboard';
import {estimateTiming} from '../core/timing';
import type {Issue} from '../core/validate';
import {BADGE, CARD, badgeBox, cardIconSize, fitCardText} from './kit/card';
import {leavesSideways, pointOn, route, type Box, type Curve} from './kit/geometry';
import {textWidth} from './kit/text';
import {layoutDiagram, nodeTexts} from './scenes/diagram/layout';
import {layoutLog} from './scenes/log/layout';
import {layoutRing} from './scenes/ring/layout';
import {layoutSequence, orderMessages, pillWidth} from './scenes/sequence/layout';
import {STAGE, TYPE, type Rect} from './theme';

type Add = (level: Issue['level'], path: string, message: string) => void;

/** Labels smaller than this are still readable, but a scene full of them looks cramped: worth telling the author. */
const COMFORTABLE_LABEL = 30;
/** How far outside the stage something small (a badge, a row of data) may reach before it is reported. */
const SLACK = 12;

const right = (rect: Rect): number => rect.x + rect.width;
const overlap = (a: Box, b: Box, margin = 0): boolean =>
  Math.abs(a.cx - b.cx) < (a.w + b.w) / 2 - margin && Math.abs(a.cy - b.cy) < (a.h + b.h) / 2 - margin;
const quote = (text: string): string => `"${text}"`;

/** Length of an arrowhead and half its width, as the diagram draws them. */
const HEAD_LENGTH = 16;
const HEAD_HALF = 9;

/** Whether the end of an arrow, with its head, lies under something drawn over the diagram. */
function endIsUnder(cover: Box, curve: Curve, end: 'start' | 'finish'): boolean {
  const back = Math.min(1, HEAD_LENGTH / Math.max(1, curve.length));
  const points = end === 'finish' ? [curve.p1, pointOn(curve, 1 - back)] : [curve.p0, pointOn(curve, back)];
  return points.some((p) => Math.abs(p.x - cover.cx) < cover.w / 2 + HEAD_HALF && Math.abs(p.y - cover.cy) < cover.h / 2);
}

/** About how many characters of `text` fit a width at a font size, for the advice in a message. */
function roomFor(text: string, width: number, fontSize: number, font: 'latin' | 'mono'): number {
  const each = textWidth(text, fontSize, font) / Math.max(1, Array.from(text).length);
  return Math.max(1, Math.floor(width / each));
}

/**
 * A card's label and second line against the box the layout gave it. Shared by
 * every scene type, since all of them draw their boxes with the same card.
 */
function checkCard(what: string, label: string, sub: string | undefined, box: Box, labelMax: number, add: Add, path: string): void {
  const inner = box.w - CARD.inset;
  const text = fitCardText(label, box.w, sub, {labelMax, height: box.h});
  const widest = Math.max(...text.label.lines.map((line) => textWidth(line, text.label.fontSize)));
  if (widest > inner + 0.01) {
    const longest = text.label.lines.reduce((a, b) => (textWidth(a, 1) >= textWidth(b, 1) ? a : b));
    add(
      'error',
      path,
      `${what} ${quote(label)} is too wide for its box even at the smallest size: ${quote(longest)} can have about ${roomFor(longest, inner, CARD.labelMin, 'latin')} characters here. Shorten it, split it into two words, or give its row fewer boxes.`,
    );
  }
  if (sub && textWidth(sub, text.subSize, 'mono') > inner + 0.01) {
    add('error', path, `the second line ${quote(sub)} of ${quote(label)} is too long for its box: at most ${Math.floor(inner / textWidth('x', CARD.subMin, 'mono'))} characters fit here.`);
  }
  if (text.height + CARD.chrome > box.h + 0.5) {
    add('error', path, `${what} ${quote(label)} does not fit the height of its box. Use fewer rows, a shorter label, or drop the second line.`);
  }
}

/** `raw` is the scene as the author wrote it, whose step order the paths in the issues follow; `visual` is the same scene as it is drawn. */
function lintDiagram(raw: DiagramVisual, visual: ResolvedDiagram, path: string, add: Add): void {
  const stage = STAGE;
  const layout = layoutDiagram(visual, stage);
  const indexOf = new Map(visual.nodes.map((node, index) => [node.id, index]));
  const where = (id: string): string => `${path}.nodes[${indexOf.get(id) ?? 0}]`;

  // Boxes on top of each other: only a crowded circle can do this, rows never overlap.
  const placed = visual.nodes.flatMap((node) => (layout.boxes[node.id] ? [{id: node.id, box: layout.boxes[node.id]!}] : []));
  let crowded = false;
  for (let i = 0; i < placed.length && !crowded; i++) {
    for (let j = i + 1; j < placed.length && !crowded; j++) {
      crowded = overlap(placed[i]!.box, placed[j]!.box, 2);
    }
  }
  if (crowded) {
    add('error', `${path}.rows`, `${placed.length} boxes do not fit on a circle without overlapping. Use at most 10, or lay them out in rows.`);
  }

  // Labels and second lines, including the ones `set` steps turn them into.
  const seen = new Set<string>();
  for (const {id, label, sub} of nodeTexts(visual)) {
    const box = layout.boxes[id];
    const key = `${id}\n${label}\n${sub ?? ''}`;
    if (!box || seen.has(key)) continue;
    seen.add(key);
    checkCard('label', label, sub, box, layout.labelSize, add, where(id));
  }
  if (layout.labelSize < COMFORTABLE_LABEL) {
    const tightest = nodeTexts(visual)
      .filter(({id}) => layout.boxes[id])
      .map(({id, label, sub}) => ({id, label, size: fitCardText(label, layout.boxes[id]!.w, sub, {height: layout.boxes[id]!.h}).label.fontSize}))
      .reduce((a, b) => (a.size <= b.size ? a : b));
    add(
      'warning',
      where(tightest.id),
      `every label in this scene is drawn at ${Math.round(layout.labelSize)} px because ${quote(tightest.label)} has so little room. A shorter label, or fewer boxes in its row, lets all of them be larger.`,
    );
  }
  const iconless = placed.filter(({id, box}) => {
    const node = visual.nodes[indexOf.get(id)!]!;
    return cardIconSize(box.h, fitCardText(node.label, box.w, node.sub, {labelMax: layout.labelSize, height: box.h}).height, layout.scale) === 0;
  });
  if (iconless.length > 0) {
    add('warning', `${path}.rows`, `the boxes are too short to show their icons (${iconless.map((entry) => entry.id).join(', ')}). Use fewer rows or drop a second line.`);
  }

  // A group's frame must not run through a box that is not in the group, and its title must fit above its members.
  for (const [index, group] of (visual.groups ?? []).entries()) {
    const frame = layout.groups.find((entry) => entry.id === group.id)?.box;
    if (!frame) continue;
    const strangers = placed.filter(({id, box}) => !group.members.includes(id) && overlap(frame, box, 4)).map((entry) => entry.id);
    if (strangers.length > 0) {
      add(
        'error',
        `${path}.groups[${index}]`,
        `the frame of group ${quote(group.label)} is drawn through ${strangers.map(quote).join(', ')}, which ${strangers.length === 1 ? 'is' : 'are'} not in it. Put the members next to each other in one row, or add the box to the group.`,
      );
    }
    // Drawn in capitals with a little letter spacing, 22 px in from each side of the frame.
    const title = textWidth(group.label.toUpperCase(), TYPE.small, 'mono') + Array.from(group.label).length * 1.5;
    if (title > frame.w - 44) {
      add('warning', `${path}.groups[${index}]`, `the title ${quote(group.label)} is wider than the group it names. Shorten it to about ${roomFor(group.label, frame.w - 44, TYPE.small, 'mono') - 1} characters.`);
    }
  }

  // Labels on arrows sit at the middle of the arrow. Two of them on neighbouring arrows can collide.
  const pills: Array<{index: number; label: string; box: Box}> = [];
  for (const [index, edge] of (visual.edges ?? []).entries()) {
    const from = layout.boxes[edge.from];
    const to = layout.boxes[edge.to];
    if (!edge.label || !from || !to) continue;
    const middle = pointOn(route(from, to, layout.routeStyle), 0.5);
    pills.push({index, label: edge.label, box: {cx: middle.x, cy: middle.y, w: textWidth(edge.label, TYPE.small, 'mono') + 24, h: 42}});
  }
  for (let i = 0; i < pills.length; i++) {
    for (let j = i + 1; j < pills.length; j++) {
      if (overlap(pills[i]!.box, pills[j]!.box)) {
        add('warning', `${path}.edges[${pills[j]!.index}]`, `the arrow labels ${quote(pills[i]!.label)} and ${quote(pills[j]!.label)} are drawn on top of each other. Shorten them or label only one of the two arrows.`);
      }
    }
    const hit = placed.find(({box}) => overlap(pills[i]!.box, box, 6));
    if (hit) add('warning', `${path}.edges[${pills[i]!.index}]`, `the arrow label ${quote(pills[i]!.label)} is drawn over the box ${quote(hit.id)}. Shorten it.`);
  }

  // Message labels ride beside their dot. Between two boxes that sit side by side that is on top of
  // a box, and on an arrow with a label of its own the two labels cross.
  for (const [index, step] of (raw.steps ?? []).entries()) {
    if ((step.do !== 'send' && step.do !== 'broadcast') || !step.label) continue;
    const stepPath = `${path}.steps[${index}]`;
    const hops = step.do === 'send' ? step.path.slice(1).map((to, i) => [step.path[i]!, to] as const) : step.to.map((to) => [step.from, to] as const);
    for (const [a, b] of hops) {
      const from = layout.boxes[a];
      const to = layout.boxes[b];
      if (!from || !to) continue;
      const arrow = (visual.edges ?? []).find((edge) => (edge.from === a && edge.to === b) || (edge.from === b && edge.to === a));
      if (arrow?.label) {
        add('warning', stepPath, `the message label ${quote(step.label)} travels over the arrow label ${quote(arrow.label)} between ${quote(a)} and ${quote(b)}. Label the message or the arrow, not both.`);
      }
      if (layout.routeStyle === 'flow' && leavesSideways(route(from, to, layout.routeStyle))) {
        add('warning', stepPath, `the message label ${quote(step.label)} is drawn over a box: ${quote(a)} and ${quote(b)} sit side by side, and a label rides beside its dot. Send this message without a label, or say it with a note.`);
      }
    }
  }

  // Badges hang off the top right corner of a box; stored rows are centred under it.
  for (const [index, step] of (raw.steps ?? []).entries()) {
    const stepPath = `${path}.steps[${index}]`;
    if (step.do === 'badge' && step.text !== '') {
      const box = layout.boxes[step.id];
      if (!box) continue;
      const badge = badgeBox(step.text, box);
      if (badge.cx - badge.w / 2 < stage.x - SLACK || badge.cx + badge.w / 2 > right(stage) + SLACK + BADGE.overhangX) {
        add('warning', stepPath, `the badge ${quote(step.text)} on ${quote(step.id)} reaches outside the stage. Shorten it to about ${roomFor(step.text, box.w, BADGE.fontSize, 'mono')} characters.`);
      }
      // An arrow that ends under the badge loses its head: the badge is drawn over the diagram.
      for (const edge of visual.edges ?? []) {
        if (edge.from !== step.id && edge.to !== step.id) continue;
        const from = layout.boxes[edge.from];
        const to = layout.boxes[edge.to];
        if (!from || !to) continue;
        const curve = route(from, to, layout.routeStyle);
        const end = edge.to === step.id ? 'finish' : 'start';
        if (!endIsUnder(badge, curve, end)) continue;
        const tip = end === 'finish' ? curve.p1 : curve.p0;
        const other = edge.to === step.id ? edge.from : edge.to;
        const room = Math.floor((badge.cx + badge.w / 2 - (tip.x + HEAD_HALF) - 2 * BADGE.padX) / textWidth('x', BADGE.fontSize, 'mono'));
        add(
          'warning',
          stepPath,
          `the badge ${quote(step.text)} on ${quote(step.id)} covers the end of the arrow between it and ${quote(other)}. ${room >= 2 ? `Keep it to ${room} characters` : 'Leave it out'}, or say it with the box's second line.`,
        );
      }
    }
    if (step.do === 'store') {
      const box = layout.boxes[step.id];
      if (!box) continue;
      const width = textWidth(step.text, TYPE.small, 'mono') + 28;
      const neighbour = placed.some((other) => other.id !== step.id && Math.abs(other.box.cy - box.cy) < 1 && Math.abs(other.box.cx - box.cx) < (width + other.box.w) / 2);
      if (box.cx - width / 2 < stage.x - SLACK || box.cx + width / 2 > right(stage) + SLACK || neighbour) {
        add('warning', stepPath, `the stored row ${quote(step.text)} is wider than the room under ${quote(step.id)}. Keep it to about ${roomFor(step.text, box.w + 16, TYPE.small, 'mono')} characters.`);
      }
    }
  }
}

function lintSequence(raw: SequenceVisual, visual: ResolvedSequence, path: string, add: Add): void {
  const stage = STAGE;
  const layout = layoutSequence(visual, stage);
  for (const [index, actor] of visual.actors.entries()) {
    const box = layout.boxes[actor.id];
    if (box) checkCard('actor label', actor.label, undefined, box, layout.labelSize, add, `${path}.actors[${index}]`);
    // A lock is red by default, and in a sequence red arrows read as failed messages.
    if (actor.kind === 'lock' && actor.color === undefined) {
      add('warning', `${path}.actors[${index}]`, `${quote(actor.label)} is a lock, which is drawn in red, so its messages look like failures. Give it a "color".`);
    }
  }
  if (layout.labelSize < COMFORTABLE_LABEL) {
    add('warning', `${path}.actors`, `actor labels are drawn at ${Math.round(layout.labelSize)} px to fit ${visual.actors.length} of them side by side. Shorter labels can be larger.`);
  }
  for (const [index, message] of raw.messages.entries()) {
    const width = pillWidth(message.label, layout.fontSize);
    if (width > stage.width - 2 * SLACK) {
      add('error', `${path}.messages[${index}]`, `the message label ${quote(message.label)} is wider than the stage. Shorten it to about ${roomFor(message.label, stage.width - 60, layout.fontSize, 'mono')} characters.`);
    }
  }
  // The layout lists messages in the order they are drawn; name the label, since that order is not the author's.
  orderMessages(visual.messages).forEach((message, row) => {
    const pill = layout.messages[row]?.pill;
    if (pill && (pill.cx - pill.w / 2 < stage.x - 1 || pill.cx + pill.w / 2 > right(stage) + 1)) {
      add('warning', `${path}.messages`, `the message label ${quote(message.label)} does not fit beside its arrow inside the stage. Shorten it.`);
    }
  });
}

function lintRing(visual: ResolvedRing, path: string, add: Add): void {
  const layout = layoutRing(visual, STAGE);
  for (const [index, node] of visual.nodes.entries()) {
    const box = layout.nodes[node.id];
    if (box) checkCard('node label', node.label, undefined, box, layout.labelSize, add, `${path}.nodes[${index}]`);
  }
  // Nodes that hash close together are drawn eased apart, which stretches the ring around them.
  const positions = visual.nodes.map((node, index) => ({index, pos: node.pos})).sort((a, b) => a.pos - b.pos);
  for (let i = 0; i < positions.length && positions.length > 1; i++) {
    const next = positions[(i + 1) % positions.length]!;
    const gap = (next.pos - positions[i]!.pos + 360) % 360;
    if (gap > 0 && gap < 24) {
      add('warning', `${path}.nodes[${next.index}]`, `two ring nodes are only ${Math.round(gap)} degrees apart, so the ring is drawn stretched to keep their boxes from overlapping. Space nodes at least 24 degrees apart.`);
    }
  }
}

function lintLog(visual: ResolvedLog, path: string, add: Add): void {
  const layout = layoutLog(visual, STAGE);
  for (const [index, lane] of visual.lanes.entries()) {
    const box = layout.cards[index];
    if (box) checkCard('lane label', lane.label, undefined, box, layout.labelSize, add, `${path}.lanes[${index}]`);
  }
  if (layout.entryFont < TYPE.small) {
    add(
      'warning',
      `${path}.capacity`,
      `entries are drawn at ${Math.round(layout.entryFont)} px to fit ${layout.capacity} cells per lane. Use a capacity of 6 or fewer, or keep every entry to 3 or 4 characters.`,
    );
  }
}

/** Everything about a storyboard that only shows once it is laid out. Call it on a storyboard that passed `validateStoryboard`. */
export function lintStoryboard(storyboard: Storyboard): Issue[] {
  const issues: Issue[] = [];
  const add: Add = (level, path, message) => {
    // The same problem can show at several moments of one scene; say it once.
    if (!issues.some((issue) => issue.path === path && issue.message === message)) issues.push({level, path, message});
  };
  // Estimated timing is enough: what is checked here does not depend on when things happen.
  const props = resolveStoryboard(storyboard, estimateTiming(storyboard, 'en'), {brand: DEFAULT_BRAND});
  props.scenes.forEach((scene, index) => {
    const path = `scenes[${index}].visual`;
    const raw = storyboard.scenes[index]!.visual;
    switch (scene.visual.type) {
      case 'diagram':
        if (raw.type === 'diagram') lintDiagram(raw, scene.visual, path, add);
        break;
      case 'sequence':
        if (raw.type === 'sequence') lintSequence(raw, scene.visual, path, add);
        break;
      case 'ring':
        lintRing(scene.visual, path, add);
        break;
      case 'log':
        lintLog(scene.visual, path, add);
        break;
    }
  });
  return issues;
}
