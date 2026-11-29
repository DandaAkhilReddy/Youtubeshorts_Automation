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
import {pointOn, route, type Box, type Curve, type Point} from './kit/geometry';
import {textWidth} from './kit/text';
import {samePicture} from './scenes/carry';
import {groupTitleBox, layoutDiagram, nodeTexts, noteBox, type DiagramLayout} from './scenes/diagram/layout';
import {labelOverlaps, type Covered} from './scenes/diagram/overlaps';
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

/** Length of an arrowhead and half its width at the back, as the diagram draws them. */
const HEAD_LENGTH = 16;
const HEAD_HALF = 9;
/** A card swells by a few percent when it glows or pulses, and what hangs off it moves with it. */
const SWELL = 4;

/** The tip of an arrow at one of its ends, and the middle of the back of the head drawn there. */
function headOf(curve: Curve, end: 'start' | 'finish'): {tip: Point; back: Point} {
  const t = Math.min(1, HEAD_LENGTH / Math.max(1, curve.length));
  return end === 'finish' ? {tip: curve.p1, back: pointOn(curve, 1 - t)} : {tip: curve.p0, back: pointOn(curve, t)};
}

/** Whether a point is within `margin` of a chip with round ends, such as a badge. */
function nearPill(p: Point, pill: Box, margin: number): boolean {
  const r = pill.h / 2;
  const left = pill.cx - pill.w / 2 + r;
  const right = pill.cx + pill.w / 2 - r;
  const dx = p.x < left ? left - p.x : p.x > right ? p.x - right : 0;
  return Math.hypot(dx, p.y - pill.cy) < r + margin;
}

/** Whether the end of an arrow, with its head, is under a badge. The head is a point at its tip and widest at its back. */
function headIsUnderBadge(badge: Box, curve: Curve, end: 'start' | 'finish'): boolean {
  const {tip, back} = headOf(curve, end);
  return nearPill(tip, badge, SWELL) || nearPill(back, badge, HEAD_HALF + SWELL);
}

/** Whether the end of an arrow, with its head, is under a box drawn over the diagram, such as a note. */
function headIsUnderBox(cover: Box, curve: Curve, end: 'start' | 'finish'): boolean {
  const {tip, back} = headOf(curve, end);
  return [tip, back].some((p) => Math.abs(p.x - cover.cx) < cover.w / 2 + HEAD_HALF && Math.abs(p.y - cover.cy) < cover.h / 2);
}

/** For each step as the scene plays it, in order of time, where the author listed it. */
function listedAt(raw: DiagramVisual, visual: ResolvedDiagram): number[] {
  const body = (step: object): string => JSON.stringify(Object.fromEntries(Object.entries(step).filter(([key]) => key !== 'at' && key !== 'frame')));
  const listed = (raw.steps ?? []).map((step, index) => ({index, body: body(step), taken: false}));
  return visual.steps.map((step) => {
    const match = listed.find((entry) => !entry.taken && entry.body === body(step));
    if (match) match.taken = true;
    return match?.index ?? 0;
  });
}

const coveredName = (covered: Covered): string => {
  switch (covered.kind) {
    case 'box':
      return `the box ${quote(covered.id)}`;
    case 'badge':
      return `the badge ${quote(covered.text)} on ${quote(covered.id)}`;
    case 'row':
      return `the stored row ${quote(covered.text)} under ${quote(covered.id)}`;
    case 'arrow label':
      return `the arrow label ${quote(covered.text)} between ${quote(covered.from)} and ${quote(covered.to)}`;
    case 'group title':
      return `the title of the group ${quote(covered.text)}`;
    case 'message label':
      return `the message label ${quote(covered.text)}`;
  }
};

const coveredAdvice = (covered: Covered): string => {
  switch (covered.kind) {
    case 'box':
      return 'A label rides beside its dot, so it only has room on an arrow between two rows. Send this message without a label, or say it with a note.';
    case 'badge':
      return 'Set the badge from a later cue, once the message has arrived, or send the message without a label.';
    case 'row':
      return 'Send the message without a label, or from a cue before the row is stored.';
    case 'arrow label':
      return 'Label the message or the arrow, not both.';
    case 'group title':
      return 'Send the message without a label, or shorten the title.';
    case 'message label':
      return 'Label only one of the two messages, or send them from different cues.';
  }
};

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

/**
 * `raw` is the scene as the author wrote it, whose step order the paths in the issues follow; `visual` is the same
 * scene as it is drawn. `sceneFrames` is its length when another scene follows it.
 */
function lintDiagram(raw: DiagramVisual, visual: ResolvedDiagram, path: string, add: Add, sceneFrames?: number): void {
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

  // An arrow drawn behind a box, or through the title of a group, reads as going somewhere else.
  const curves = (visual.edges ?? []).map((edge, index) => {
    const from = layout.boxes[edge.from];
    const to = layout.boxes[edge.to];
    return from && to ? {edge, index, curve: route(from, to, layout.routeStyle)} : null;
  });
  const along = (curve: Curve): Point[] => Array.from({length: 23}, (_, i) => pointOn(curve, (i + 1) / 24));
  const within = (p: Point, box: Box, grow: number): boolean => Math.abs(p.x - box.cx) < box.w / 2 + grow && Math.abs(p.y - box.cy) < box.h / 2 + grow;
  for (const entry of curves) {
    if (!entry) continue;
    const {edge, index, curve} = entry;
    const points = along(curve);
    const behind = placed.find(({id, box}) => id !== edge.from && id !== edge.to && points.some((p) => within(p, box, -6)));
    if (behind) {
      add(
        'warning',
        `${path}.edges[${index}]`,
        `the arrow between ${quote(edge.from)} and ${quote(edge.to)} runs behind the box ${quote(behind.id)}. Join boxes that are in neighbouring rows, or next to each other in one row.`,
      );
    }
    for (const [groupIndex, group] of layout.groups.entries()) {
      if (points.some((p) => within(p, groupTitleBox(group.box, group.label), 2))) {
        add(
          'warning',
          `${path}.groups[${groupIndex}]`,
          `the arrow between ${quote(edge.from)} and ${quote(edge.to)} is drawn through the title ${quote(group.label)} of its group. Shorten the title, or list another member of the group first.`,
        );
      }
    }
  }

  // What the label of a travelling message is drawn over, found by playing the scene.
  const listed = listedAt(raw, visual);
  for (const found of labelOverlaps(visual, layout, stage, sceneFrames)) {
    add(
      'warning',
      `${path}.steps[${listed[found.step] ?? 0}]`,
      `the message label ${quote(found.label)} is drawn over ${coveredName(found.covered)} on its way from ${quote(found.from)} to ${quote(found.to)}. ${coveredAdvice(found.covered)}`,
    );
  }

  // Arrows that are never on screen cannot be covered by anything.
  const revealed = new Set<string>();
  for (const step of visual.steps) {
    const pairs = step.do === 'send' ? step.path.slice(1).map((to, i) => [step.path[i]!, to]) : step.do === 'broadcast' ? step.to.map((to) => [step.from, to]) : [];
    for (const [a, b] of pairs) revealed.add(`${a}>${b}`).add(`${b}>${a}`);
    if (step.do === 'show') {
      for (const ref of step.ids) {
        const [a, b] = ref.split('>');
        if (a && b) revealed.add(`${a}>${b}`).add(`${b}>${a}`);
      }
    }
  }
  const drawn = curves.filter((entry): entry is NonNullable<typeof entry> => entry !== null && (!entry.edge.hidden || revealed.has(`${entry.edge.from}>${entry.edge.to}`)));

  // Badges hang off the top right corner of a box; stored rows are centred under it; a note about a box sits above it.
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
      for (const {edge, curve} of drawn) {
        if (edge.from !== step.id && edge.to !== step.id) continue;
        // The start of an arrow has a head only when the arrow has one at both ends.
        if (edge.from === step.id && edge.to !== step.id && !edge.both) continue;
        const end = edge.to === step.id ? 'finish' : 'start';
        if (!headIsUnderBadge(badge, curve, end)) continue;
        const other = edge.to === step.id ? edge.from : edge.to;
        // The longest badge that clears the head, found the way this one was found to cover it.
        let room = Array.from(step.text).length - 1;
        while (room > 0 && headIsUnderBadge(badgeBox('x'.repeat(room), box), curve, end)) room--;
        add(
          'warning',
          stepPath,
          `the badge ${quote(step.text)} on ${quote(step.id)} covers the head of the arrow between it and ${quote(other)}. ${room >= 2 ? `Keep it to ${room} characters` : 'Leave it out'}, or say it with the box's second line.`,
        );
      }
    }
    if (step.do === 'note' && step.near !== undefined) {
      const anchor = layout.boxes[step.near];
      if (!anchor) continue;
      const note = noteBox(step.text, anchor, stage);
      const hit = drawn.find(({edge, curve}) => (edge.to === step.near && headIsUnderBox(note, curve, 'finish')) || (edge.from === step.near && headIsUnderBox(note, curve, 'start')));
      if (hit) {
        const other = hit.edge.to === step.near ? hit.edge.from : hit.edge.to;
        add(
          'warning',
          stepPath,
          `the note near ${quote(step.near)} is drawn over the end of the arrow between it and ${quote(other)}. Leave out "near", so that the note goes in the strip under the diagram, or put it near a box that no arrow enters from above.`,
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
        // The last scene never leaves, so its messages are not hurried: the renderer is told no length for it.
        if (raw.type === 'diagram') lintDiagram(raw, scene.visual, path, add, index === props.scenes.length - 1 ? undefined : scene.durationInFrames);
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
  // A scene that declares the boxes of the scene before it is meant to continue its picture. When
  // it does not, the stage empties and fills again for no reason the author can see.
  props.scenes.forEach((scene, index) => {
    const before = props.scenes[index - 1]?.visual;
    const visual = scene.visual;
    if (!before || before.type !== 'diagram' || visual.type !== 'diagram') return;
    const members = (v: ResolvedDiagram): string => JSON.stringify([v.layout ?? 'rows', v.rows, (v.groups ?? []).map((group) => [group.id, group.members])]);
    if (members(before) !== members(visual) || samePicture(before, visual, STAGE)) return;
    const reason = whyRebuilt(layoutDiagram(before, STAGE), layoutDiagram(visual, STAGE), before, visual);
    if (reason) {
      add('warning', `scenes[${index}].visual`, `this scene shows the same boxes as the scene before it, but the picture fades out and is built again instead of carrying on: ${reason.why}. ${reason.fix}.`);
    }
  });
  return issues;
}

/**
 * What keeps two diagrams with the same boxes from being one picture, and what
 * the author can do about it. Null when nothing can be done: a scene that starts
 * to store rows needs room for them that the scene before did not keep.
 */
function whyRebuilt(first: DiagramLayout, second: DiagramLayout, before: ResolvedDiagram, visual: ResolvedDiagram): {why: string; fix: string} | null {
  const stores = (v: ResolvedDiagram): boolean => v.steps.some((step) => step.do === 'store');
  const moved = Object.keys(first.boxes).some((id) => {
    const a = first.boxes[id]!;
    const b = second.boxes[id];
    return !b || Math.abs(a.cx - b.cx) >= 0.5 || Math.abs(a.cy - b.cy) >= 0.5 || Math.abs(a.w - b.w) >= 0.5 || Math.abs(a.h - b.h) >= 0.5;
  });
  if (moved && stores(before) !== stores(visual)) {
    if (!stores(before)) return null;
    return {why: 'the scene before keeps room under its boxes for stored rows and this one stores none, which moves every box', fix: 'Store the rows that are still there again in this scene, at "@start"'};
  }
  if (moved) {
    return {why: 'the boxes are other sizes, because one of the two scenes shows a second line or a longer label that needs more height', fix: 'Give the boxes the same second lines in both scenes'};
  }
  return {
    why: `its labels are drawn at ${Math.round(second.labelSize)} px and those before at ${Math.round(first.labelSize)} px, because the label with the least room differs`,
    fix: 'Keep that label the same in both scenes',
  };
}
