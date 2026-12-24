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
 * What is drawn over what also depends on when things happen, so diagrams are
 * played through as the renderer plays them (scenes/play.ts), once for every
 * language the storyboard is narrated in: cues fall at other moments in each.
 *
 * Pure: no Node APIs, no React. Run it wherever a storyboard is validated for
 * its author, and treat what it returns like validator issues.
 */
import {DEFAULT_BRAND} from '../core/brand';
import {arrowRef, isBigWord, keyOf, namedBy} from '../core/build';
import {FPS} from '../core/constants';
import {LANGUAGES, LANGUAGE_INFO, type Language} from '../core/languages';
import {
  resolveStoryboard,
  type AnyResolvedScene,
  type AnyResolvedVisual,
  type RenderProps,
  type ResolvedAgenda,
  type ResolvedCode,
  type ResolvedDiagram,
  type ResolvedLog,
  type ResolvedRecap,
  type ResolvedRing,
  type ResolvedSequence,
  type ResolvedVisual,
} from '../core/resolve';
import type {AnyStoryboard, Cargo, SequenceVisual} from '../core/storyboard';
import {estimateTiming, type PacingOf, type VoiceTiming} from '../core/timing';
import type {Issue} from '../core/validate';
import {CASE_FRAMES, CLEAR, QUESTION_SIZE, SUMMARY_LINE_SIZE, caseDimAt, caseNoteAt, casePlan, caseZoomAt, paperReach, sceneBottom, sceneTop, stripNotesFrom, stripsWritten, zoomedY} from './chrome/caseNote';
import {subscribeBox} from './chrome/Subscribe';
import {BADGE, CARD, badgeBox, canBreak, cardIconSize, fitCardText, markShown, sharedLabelSize} from './kit/card';
import {pointOn, route, type Box, type Curve, type Point} from './kit/geometry';
import {textWidth} from './kit/text';
import {CARDS, CARDS_LEAST, layoutCards} from './scenes/cards/layout';
import {NEAR_ENOUGH, sameBox, sameIcons, samePicture, sameTextSize} from './scenes/carry';
import {CODE, layoutCode} from './scenes/code/layout';
import {CAMERA, SAID_HELD, SHOWN, cameraAt, cameraBounds, cameraPlan, fitScale, focusOf, notesBy, seenBox, seenPoint, shownShare, type Shot} from './scenes/diagram/camera';
import {BIG_WORD, CARGO_RADIUS, bigWordPlace, dataRowBox, edgeLabelBox, groupTitleBox, groupTitleWidth, hopLengths, layoutDiagram, nearNoteBox, nodeTexts, noteBox, storedRoom, type DiagramLayout, curveBetween} from './scenes/diagram/layout';
import {DROP, PLUG, SNAP, moveFrames} from './scenes/diagram/moves';
import {
  SWELL_CAUSES,
  arrowThroughTitle,
  badgeOverArrow,
  labelHidesHead,
  layoutClashes,
  sceneOverlaps,
  swollen,
  tagOverBox,
  type Covered,
  type Overlap,
  type SwellCause,
} from './scenes/diagram/overlaps';
import {layoutLog} from './scenes/log/layout';
import {BIG_WORD_FRAMES, computeDiagramState, messageHops, type DiagramStateOptions, type MarkType} from './scenes/diagram/state';
import {playScene, type ScenePlay} from './scenes/play';
import {layoutRing} from './scenes/ring/layout';
import {sceneRuns} from './scenes/runs';
import {shortSchedule} from './scenes/schedule';
import {DISSOLVE_FRAMES, sceneFade} from './scenes/transition';
import {layoutSequence, orderMessages, pillWidth} from './scenes/sequence/layout';
import type {Tempo} from './templates';
import {HEADER, STAGE, STAGE_LOW_CAPTIONS, TYPE, type Rect} from './theme';

type Add = (level: Issue['level'], path: string, message: string) => void;

/** Labels smaller than this are still readable, but a scene full of them looks cramped: worth telling the author. */
const COMFORTABLE_LABEL = 30;
/** How far outside the stage something small (a badge, a row of data) may reach before it is reported. */
const SLACK = 12;
/**
 * The bottom of the header, a little above the stage: a note about a box whose top is higher reaches into the
 * header. It is the middle of the first design's progress line, which runs along the header's lower edge, 6 px
 * tall. The whiteboard ends its header with the line under the title (the topic, the language tag and the
 * channel's mark), and its tag comes down to within about 4 px of this under the largest titles of the curriculum,
 * in every language; under a smaller title it ends higher and leaves the rest of the header empty
 * (tests/scenes/lint.test.ts measures it). The header is kept for the header either way.
 */
export const HEADER_BOTTOM = HEADER.y + HEADER.height - 3;
/**
 * How far past its box the frame of a group is drawn. The whiteboard draws it as a loose loop
 * (src/video/design/sketch/GroupFrame.tsx): its sides bow out by up to 4.5 px and wobble by 1.3, and where the
 * stroke runs on past its start it drifts out up to 5 px more. Two frames closer than twice this meet.
 */
const FRAME_REACH = 6;

const right = (rect: Rect): number => rect.x + rect.width;
const overlap = (a: Box, b: Box, margin = 0): boolean =>
  Math.abs(a.cx - b.cx) < (a.w + b.w) / 2 - margin && Math.abs(a.cy - b.cy) < (a.h + b.h) / 2 - margin;
const quote = (text: string): string => `"${text}"`;
/** A size in pixels, to a tenth: two sizes that differ enough to matter never print alike. */
const px = (size: number): string => size.toFixed(1);
const plural = (count: number, one: string): string => `${count} ${one}${count === 1 ? '' : 's'}`;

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

/** A card the way it is drawn: its texts, its box, whether it is fitted to the height of its box as NodeCard fits it, and where it is reported. */
type DrawnCard = {id: string; label: string; sub?: string; box: Box; tall: boolean; path: string};

/**
 * Labels drawn next to each other that break differently: one set on two lines while another, which a card could
 * break the same way, stays on one. Cards drawn together share one size so that similar labels break alike
 * (`sharedLabelSize`), but a label a little too long for the line the others fit on is broken alone, and its box
 * then stands apart from theirs: its label a line taller, its icon smaller. Said once for each such label, with the
 * length that keeps it on one line at that size.
 */
function checkBreaks(cards: readonly DrawnCard[], labelMax: number, add: Add): void {
  const set = cards.map((card) => ({card, text: fitCardText(card.label, card.box.w, card.sub, {labelMax, height: card.tall ? card.box.h : undefined}).label}));
  const said = new Set<string>();
  for (const {card, text} of set) {
    if (text.lines.length < 2 || said.has(card.label)) continue;
    const whole = [...new Set(set.filter((other) => other.card.id !== card.id && other.text.lines.length === 1 && canBreak(other.card.label)).map((other) => other.card.label))];
    if (whole.length === 0) continue;
    said.add(card.label);
    add(
      'warning',
      card.path,
      `${quote(card.label)} takes two lines while ${listOf(whole.map(quote))} next to it ${whole.length === 1 ? 'takes' : 'take'} one. Shorten it to about ${plural(roomFor(card.label, card.box.w - CARD.inset, text.fontSize, 'latin'), 'character')} so it fits on one line too.`,
    );
  }
}

/** The label of a scene that has the least room, which is the one that sets the size of all of them. */
function tightestLabel(visual: ResolvedDiagram, layout: DiagramLayout): {id: string; label: string} {
  return nodeTexts(visual)
    .filter(({id}) => layout.boxes[id])
    .map(({id, label, sub}) => ({id, label, size: fitCardText(label, layout.boxes[id]!.w, sub, {height: layout.boxes[id]!.h}).label.fontSize}))
    .reduce((a, b) => (a.size <= b.size ? a : b));
}

/** Whether two of these boxes are drawn over each other. */
const crowdedBoxes = (boxes: readonly Box[]): boolean => boxes.some((box, i) => boxes.slice(i + 1).some((other) => overlap(box, other, 2)));

/**
 * The most boxes of this circle that fit on `stage` without two of them overlapping, with every smaller number
 * fitting too: its first boxes clockwise, laid out as the scene would lay them out, with its groups. The boxes
 * shrink in steps as a circle fills up, so a number can overlap where a larger one fits, and how many fit depends
 * on the stage: 10 on the full one; 8 on the one left by burned-in captions, where 9 overlap and 10 do not.
 */
function circleRoom(visual: ResolvedDiagram, stage: Rect): number {
  const ids = visual.rows.flat();
  let room = 1;
  for (let count = 2; count < ids.length; count++) {
    if (crowdedBoxes(Object.values(layoutDiagram({layout: 'circle', rows: [ids.slice(0, count)], groups: visual.groups}, stage).boxes))) break;
    room = count;
  }
  return room;
}

/** The most rows a picture has room for at a size that reads on the stage low captions leave (`STAGE_LOW_CAPTIONS`). */
export const LOW_CAPTION_ROWS = 3;

/** What does not fit where the layout puts it, whenever it is shown. */
function lintDiagram(visual: ResolvedDiagram, layout: DiagramLayout, stage: Rect, path: string, add: Add): void {
  const indexOf = new Map(visual.nodes.map((node, index) => [node.id, index]));
  const where = (id: string): string => `${path}.nodes[${indexOf.get(id) ?? 0}]`;

  // Boxes on top of each other: only a crowded circle can do this, rows never overlap.
  const placed = visual.nodes.flatMap((node) => (layout.boxes[node.id] ? [{id: node.id, box: layout.boxes[node.id]!}] : []));
  if (crowdedBoxes(placed.map(({box}) => box))) {
    add('error', `${path}.rows`, `${placed.length} boxes do not fit on a circle without overlapping. Use at most ${circleRoom(visual, stage)}, or lay them out in rows.`);
  }

  // The stage low captions leave holds three rows at a size that reads, and not four: say why its labels shrink.
  const rowCount = visual.rows.length;
  if (visual.layout !== 'circle' && rowCount > LOW_CAPTION_ROWS && stage.height === STAGE_LOW_CAPTIONS.height && stage.y === STAGE_LOW_CAPTIONS.y) {
    add('warning', `${path}.rows`, `the stage above low captions has room for ${LOW_CAPTION_ROWS} rows at a size that reads, and this picture has ${rowCount}. Lay it out in ${LOW_CAPTION_ROWS} rows.`);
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
  // Labels side by side that break differently: row by row, and on a circle all of them.
  for (const row of visual.layout === 'circle' ? [visual.rows.flat()] : visual.rows) {
    const cards = nodeTexts(visual).filter(({id}) => row.includes(id) && layout.boxes[id]);
    checkBreaks(cards.map(({id, label, sub}) => ({id, label, sub, box: layout.boxes[id]!, tall: true, path: where(id)})), layout.labelSize, add);
  }
  if (layout.labelSize < COMFORTABLE_LABEL) {
    const tightest = tightestLabel(visual, layout);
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
    // The title keeps as far from the right side of the frame as it starts from the left one.
    const room = frame.w - 44;
    if (groupTitleBox(frame, group.label).w > room) {
      add('warning', `${path}.groups[${index}]`, `the title ${quote(group.label)} is wider than the group it names. Shorten it to ${plural(Math.max(1, Math.floor(room / groupTitleWidth(1))), 'character')}.`);
    }
  }

  // Two frames must keep apart too, by more than a frame drawn by hand reaches past its box. Said for the group listed later.
  const frames = (visual.groups ?? []).flatMap((group, index) => {
    const frame = layout.groups.find((entry) => entry.id === group.id)?.box;
    return frame ? [{index, group, frame}] : [];
  });
  for (const [i, a] of frames.entries()) {
    for (const b of frames.slice(i + 1)) {
      if (!overlap(a.frame, b.frame, -2 * FRAME_REACH)) continue;
      const shared = b.group.members.find((id) => a.group.members.includes(id));
      // Frames side by side share most of their height; frames one above the other most of their width.
      const across = (a.frame.w + b.frame.w) / 2 - Math.abs(a.frame.cx - b.frame.cx);
      const down = (a.frame.h + b.frame.h) / 2 - Math.abs(a.frame.cy - b.frame.cy);
      const advice =
        shared !== undefined
          ? `A box is drawn inside one frame only: take ${quote(shared)} out of one of them.`
          : across <= down
            ? 'Put a box that is in neither group between them in their row, or give the row fewer boxes.'
            : 'Put a row of boxes that are in neither group between them, or use fewer rows.';
      add('warning', `${path}.groups[${b.index}]`, `the frames of the groups ${quote(a.group.label)} and ${quote(b.group.label)} run into each other. ${advice}`);
    }
  }

  // Badges hang off the top right corner of a box; stored rows are centred under it; a note about a box sits above it.
  for (const step of [...visual.steps].sort((a, b) => listedAt(visual, a) - listedAt(visual, b))) {
    const stepPath = `${path}.steps[${listedAt(visual, step)}]`;
    if (step.do === 'badge' && step.text !== '') {
      const box = layout.boxes[step.id];
      if (!box) continue;
      const badge = badgeBox(step.text, box);
      if (badge.cx - badge.w / 2 < stage.x - SLACK || badge.cx + badge.w / 2 > right(stage) + SLACK + BADGE.overhangX) {
        add('warning', stepPath, `the badge ${quote(step.text)} on ${quote(step.id)} reaches outside the stage. Shorten it to about ${roomFor(step.text, box.w, BADGE.fontSize, 'mono')} characters.`);
      }
    }
    if (step.do === 'note' && step.near !== undefined) {
      const anchor = layout.boxes[step.near];
      const note = anchor ? nearNoteBox(step, anchor, stage) : null;
      if (note && note.cy - note.h / 2 < HEADER_BOTTOM) {
        add('warning', stepPath, `${noteName(step.near, step.bubble !== undefined)} reaches into the header: there is no room for ${step.bubble ? 'a speech bubble' : 'a note'} above ${quote(step.near)}. ${noteAdvice(step.bubble !== undefined)}`);
      }
    }
    if (step.do === 'store') {
      const box = layout.boxes[step.id];
      if (!box) continue;
      const width = dataRowBox(box, step.text, 0).w;
      const neighbour = placed.some((other) => other.id !== step.id && Math.abs(other.box.cy - box.cy) < 1 && Math.abs(other.box.cx - box.cx) < (width + other.box.w) / 2);
      if (box.cx - width / 2 < stage.x - SLACK || box.cx + width / 2 > right(stage) + SLACK || neighbour) {
        add('warning', stepPath, `the stored row ${quote(step.text)} is wider than the room under ${quote(step.id)}. Keep it to about ${roomFor(step.text, box.w + 16, TYPE.small, 'mono')} characters.`);
      }
    }
  }
}

/** Where the author listed a step of a scene as it is played. */
const listedAt = (visual: ResolvedDiagram, step: ResolvedDiagram['steps'][number]): number => step.listed ?? visual.steps.indexOf(step);

const NOTE_ADVICE = 'Leave out "near", so that the note goes in the strip under the diagram. If it has to stay by a box, pick one with nothing in the space above it: no arrowhead, label, title, badge or stored row.';
const BUBBLE_ADVICE =
  'Say it from a box with nothing above it, such as one at the top of the picture: no arrow, label, title, badge or stored row there. Or leave out "bubble" and "near", so that it is a note in the strip under the diagram.';
/** What a note about a box is called, and what to do when it is in the way. */
const noteName = (near: string, bubble: boolean): string => (bubble ? `the speech bubble by ${quote(near)}` : `the note near ${quote(near)}`);
const noteAdvice = (bubble: boolean): string => (bubble ? BUBBLE_ADVICE : NOTE_ADVICE);

/** What a message that travels as a thing is called (`cargo`). */
const CARGO_NAMES: Readonly<Record<Cargo, string>> = {envelope: 'envelope', slip: 'slip', question: 'question mark'};

/**
 * Something found by playing a scene: where, what, and what to do about it. The lint adds in which languages.
 * `fact` says what is drawn over what, and nothing that depends on when things happen, so that the same problem is
 * the same fact in every language and with any voice take; `explanation`, when there is one, says how and when it
 * happens, which can change with the timing (what draws a box larger while a badge is on it, and how far).
 */
type Finding = {path: string; fact: string; explanation?: string; advice: string};

const capitalise = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);

/**
 * In a diagram drawn in rows, a member of a group that the group's title could
 * stand over instead of the one it stands over now, with no arrow of the scene
 * through it: the title is written in the top left corner of the frame, so the
 * member listed first in the group's top row decides where it is.
 */
function titleSwap(visual: ResolvedDiagram, layout: DiagramLayout, stage: Rect, groupId: string): {move: string; before: string} | null {
  const group = (visual.groups ?? []).find((entry) => entry.id === groupId);
  const top = visual.rows.find((ids) => ids.some((id) => group?.members.includes(id)));
  if (!group || !top || layout.routeStyle !== 'flow') return null;
  const members = top.filter((id) => group.members.includes(id));
  const before = members[0]!;
  for (const move of members.slice(1)) {
    const rows = visual.rows.map((ids) => (ids === top ? ids.map((id) => (id === before ? move : id === move ? before : id)) : ids));
    const moved = layoutDiagram({...visual, rows}, stage);
    const frame = moved.groups.find((entry) => entry.id === groupId)?.box;
    const crossed = (visual.edges ?? []).some((edge) => {
      const from = moved.boxes[edge.from];
      const to = moved.boxes[edge.to];
      return frame !== undefined && from !== undefined && to !== undefined && arrowThroughTitle(route(from, to, moved.routeStyle), frame, group.label);
    });
    if (frame && !crossed) return {move, before};
  }
  return null;
}

/** What a stamp is called in a sentence. */
const STAMP_NAMES: Record<MarkType, string> = {ok: 'tick', fail: 'cross', locked: 'closed padlock', unlocked: 'open padlock'};

const coveredName = (covered: Covered): string => {
  switch (covered.kind) {
    case 'box':
      return `the box ${quote(covered.id)}`;
    case 'badge':
      return `the badge ${quote(covered.text)} on ${quote(covered.id)}`;
    case 'row':
      return `the stored row ${quote(covered.text)} under ${quote(covered.id)}`;
    case 'mark':
      // A message's tick or cross is on its box for a moment; a stamp stays by it.
      return covered.held ? `the ${STAMP_NAMES[covered.type]} stamped by ${quote(covered.id)}` : `the ${covered.type === 'ok' ? 'tick' : 'cross'} on ${quote(covered.id)}`;
    case 'arrow label':
      return `the arrow label ${quote(covered.text)} between ${quote(covered.from)} and ${quote(covered.to)}`;
    case 'group title':
      return `the title of the group ${quote(covered.text)}`;
    case 'note':
      return covered.bubble ? `the speech bubble ${quote(covered.text)} by ${quote(covered.near)}` : `the note ${quote(covered.text)} near ${quote(covered.near)}`;
    case 'message label':
      return `the message label ${quote(covered.text)}`;
  }
};

/** What to do about a message label that is drawn over something, given where the message travels. */
const coveredAdvice = (covered: Covered, from: string, to: string, circle: boolean): string => {
  switch (covered.kind) {
    case 'box':
      return circle
        ? 'On a circle the boxes leave no room for a label beside an arrow. Send this message without a label, or say it with a note.'
        : 'A label rides beside its dot, so it only has room between two neighbouring rows, on an arrow from a box to one roughly below or above it. Send this message without a label, or say it with a note.';
    case 'badge':
      if (covered.id === to) return 'Set the badge from a later cue, once the message has arrived, or send the message without a label.';
      if (covered.id === from) return 'Take the badge off before the message leaves (a badge step with an empty text), or send the message without a label.';
      return 'Send the message without a label, or set the badge once the message has passed.';
    case 'row':
      return 'Send the message without a label, or from a cue before the row is stored.';
    case 'mark':
      if (covered.held) return 'Send the message without a label, or stamp after it has passed.';
      return 'Send this message from a later cue, about a second after the one before it has arrived, or without a label.';
    case 'arrow label':
      return 'Label the message or the arrow, not both.';
    case 'group title':
      return 'Send the message without a label, or shorten the title.';
    case 'note':
      return covered.bubble
        ? 'Leave out "bubble" and "near", so that it is a note in the strip under the diagram, or send the message without a label.'
        : 'Leave out "near", so that the note goes in the strip under the diagram, or send the message without a label.';
    case 'message label':
      return 'Label only one of the two messages, or send them from different cues.';
  }
};

/** What a card is drawn larger by, named by the step the author wrote: "as it is for a moment when ...". */
const SWELLS: Record<SwellCause, string> = {
  message: 'a message reaches it',
  ping: 'a pulse step pings it',
  recover: 'a recover step brings it back up',
  set: 'a set step changes it',
};

/** The step an author can cue at another moment so that a card is not drawn larger just then. */
const SWELL_STEPS: Record<SwellCause, string> = {
  message: 'the message that reaches it',
  ping: 'the pulse step that pings it',
  recover: 'the recover step that brings it back up',
  set: 'the set step that changes it',
};

/** "a, b and c", or with `or`. */
const listOf = (items: readonly string[], last = 'and'): string => (items.length > 1 ? `${items.slice(0, -1).join(', ')} ${last} ${items[items.length - 1]}` : (items[0] ?? ''));

/** "when a, when b and when c". */
const whenAll = (causes: readonly string[]): string => listOf(causes.map((cause) => `when ${cause}`));

/** How a card that swells is drawn larger, in words: "as it is for a moment when a pulse step pings it". */
const swellsWhen = (causes: readonly SwellCause[]): string => `as it is for a moment ${whenAll(causes.map((cause) => SWELLS[cause]))}`;

/** A scene played in one language, and what its replay found. */
type Replay = {play: ScenePlay<ResolvedDiagram>; overlaps: readonly Overlap[]};

/** A leg of a message's way: from one box to the next, and how far along its path that leg comes. */
type Hop = {from: string; to: string; order: number};

/** Which leg of its step's path a message label was on, `from` and `to`: a broadcast's label rides one leg only. */
const hopOf = (play: ScenePlay<ResolvedDiagram>, step: number, from: string, to: string): Hop => {
  const sent = play.visual.steps[step];
  const order = sent?.do === 'send' ? sent.path.findIndex((id, index) => id === from && sent.path[index + 1] === to) : 0;
  return {from, to, order: Math.max(0, order)};
};

/**
 * What the replays of a scene found that depends on when things happen, taken over all of them, so that every
 * language says the same of it: for a badge that reaches an arrow only while its box is drawn larger, the largest
 * the box was drawn, what drew it larger and whether that took the badge onto the head; for a label that meets
 * something on a box only then, what drew the box larger and the first leg of the message's way it happened on;
 * for the stored rows of a box that hide the head of an arrow only then, what drew the box larger, the first of
 * them as the author listed their store steps, and the fewest rows above any of them when it did. Returns each
 * overlap with those put in.
 */
function mergeSwells(replays: readonly Replay[]): (play: ScenePlay<ResolvedDiagram>, overlap: Overlap) => Overlap {
  // Each language plays the steps in its own order: a step is known by where the author listed it.
  const keyOf = (play: ScenePlay<ResolvedDiagram>, overlap: Overlap): string | null => {
    const listed = (step: number): number => play.visual.steps[step]?.listed ?? step;
    if (overlap.kind === 'badge over arrow') return `badge ${listed(overlap.step)} ${overlap.edge}`;
    if (overlap.kind === 'label crowds') return `label ${listed(overlap.step)} ${JSON.stringify(overlap.covered)}`;
    if (overlap.kind === 'row over head' && !overlap.atRest) return `row ${overlap.id} ${overlap.edge}`;
    return null;
  };
  const most = new Map<string, {swell: number; causes: Set<SwellCause>; head: boolean; hop: Hop | null; index: number; row: {listed: number; text: string} | null}>();
  for (const {play, overlaps} of replays) {
    for (const overlap of overlaps) {
      const key = keyOf(play, overlap);
      if (key === null || (overlap.kind !== 'badge over arrow' && overlap.kind !== 'label crowds' && overlap.kind !== 'row over head')) continue;
      const known = most.get(key) ?? {swell: 1, causes: new Set<SwellCause>(), head: false, hop: null, index: overlap.kind === 'row over head' ? overlap.index : 0, row: null};
      most.set(key, known);
      if (overlap.kind === 'badge over arrow') {
        known.swell = Math.max(known.swell, overlap.swell);
        // Whether a badge covers an arrow at rest does not depend on when: only one that crowds it has causes.
        if (overlap.atRest) continue;
        known.head ||= overlap.part === 'head';
      }
      if (overlap.kind === 'label crowds') {
        // A label can come by the same box on its way in and on its way out: whichever comes first in the path is named.
        const hop = hopOf(play, overlap.step, overlap.from, overlap.to);
        if (known.hop === null || hop.order < known.hop.order) known.hop = hop;
      }
      // How many rows above it a row hid the head with says how many rows leave it: the fewest any language saw. The
      // row named is the first to do it, as the author listed the steps that store them: the same in every language.
      if (overlap.kind === 'row over head') {
        known.index = Math.min(known.index, overlap.index);
        const listed = overlap.step < 0 ? -1 : (play.visual.steps[overlap.step]?.listed ?? overlap.step);
        if (known.row === null || (listed >= 0 && (known.row.listed < 0 || listed < known.row.listed))) known.row = {listed, text: overlap.text};
      }
      for (const cause of overlap.causes) known.causes.add(cause);
    }
  }
  return (play, overlap) => {
    const key = keyOf(play, overlap);
    const known = key === null ? undefined : most.get(key);
    if (!known) return overlap;
    const causes = SWELL_CAUSES.filter((cause) => known.causes.has(cause));
    if (overlap.kind === 'label crowds') return {...overlap, causes, from: known.hop?.from ?? overlap.from, to: known.hop?.to ?? overlap.to};
    if (overlap.kind === 'row over head') {
      // The first row's store step, where this language lists it.
      const row = known.row;
      const step = row === null || row.listed < 0 ? -1 : play.visual.steps.findIndex((candidate, index) => (candidate.listed ?? index) === row.listed);
      return {...overlap, causes, index: known.index, ...(step >= 0 ? {step, text: row!.text} : {})};
    }
    if (overlap.kind !== 'badge over arrow') return overlap;
    if (overlap.atRest) return {...overlap, swell: known.swell};
    return {...overlap, swell: known.swell, causes, part: overlap.part === 'end' && known.head ? 'head' : overlap.part};
  };
}

/** Every overlap the replay of a scene found, in words. `visual` is the scene as it was played. */
function describeOverlaps(overlaps: readonly Overlap[], visual: ResolvedDiagram, layout: DiagramLayout, stage: Rect, path: string): Finding[] {
  const edges = visual.edges ?? [];
  const circle = layout.routeStyle === 'straight';
  const stepPath = (index: number): string => `${path}.steps[${visual.steps[index]?.listed ?? index}]`;
  const ends = (index: number): string => `${quote(edges[index]!.from)} and ${quote(edges[index]!.to)}`;
  const curveOf = (index: number): Curve => curveBetween(layout, edges[index]!.from, edges[index]!.to)!;
  const findings: Finding[] = [];
  const labelledOverBox = new Set<number>();
  /**
   * The longest label an arrow can carry, in characters, short of the one it has: one that lies on no box and leaves
   * the arrow's head to show. Its label is written in a font in which every character is as wide as the next.
   */
  const labelRoom = (index: number): number => {
    const curve = curveOf(index);
    const clear = (length: number): boolean => {
      const tag = edgeLabelBox(curve, 'x'.repeat(length));
      return !labelHidesHead(tag, curve, edges[index]!.both === true) && !Object.values(layout.boxes).some((card) => tagOverBox(tag, card));
    };
    let room = Array.from(edges[index]!.label ?? '').length - 1;
    while (room > 0 && !clear(room)) room--;
    return room;
  };
  const labelAdvice = (index: number): string => {
    const room = labelRoom(index);
    return room > 0 ? `Keep it to ${plural(room, 'character')}.` : 'No label fits on this arrow: leave it off, or say it with a note.';
  };

  for (const found of overlaps) {
    switch (found.kind) {
      case 'label':
        findings.push({
          path: stepPath(found.step),
          fact: `the message label ${quote(found.label)} is drawn ${found.covered.kind === 'note' ? 'under' : 'over'} ${coveredName(found.covered)} on its way from ${quote(found.from)} to ${quote(found.to)}`,
          advice: coveredAdvice(found.covered, found.from, found.to, circle),
        });
        break;
      case 'label crowds': {
        // Clear of it at rest: only the moment the card is drawn larger brings them together, so that is what to move.
        // With no cause, the message itself drew it larger, landing there on its way on: only the label can go.
        // Which leg of its way that happens on depends on when, so it explains the crowding and is not part of it.
        const card = found.covered.kind === 'box' ? 'the box' : quote(found.owner);
        const own = found.causes.length === 0;
        findings.push({
          path: stepPath(found.step),
          fact: `the message label ${quote(found.label)} crowds ${coveredName(found.covered)}`,
          explanation: `on its way from ${quote(found.from)} to ${quote(found.to)} it is drawn over the edge of it while ${card} is drawn a little larger, ${own ? 'as it is for a moment after this message lands there' : swellsWhen(found.causes)}`,
          advice: own
            ? 'Send this message without a label, or say it with a note.'
            : `Cue ${listOf(found.causes.map((cause) => SWELL_STEPS[cause]), 'or')} about a second before or after this message, or send this message without a label.`,
        });
        break;
      }
      case 'row over head': {
        // A row further down than the first goes with fewer rows; the first, only with a box that nothing ends under.
        // One that hides the head only while its box swells does so again each time the box swells: the same holds.
        const elsewhere = circle ? 'under a box that no arrow ends under' : 'under a box in the bottom row, which no arrow enters from below';
        const row = `the stored row ${quote(found.text)} under ${quote(found.id)}`;
        const arrow = `the head of the arrow between ${ends(found.edge)}`;
        findings.push({
          path: found.step >= 0 ? stepPath(found.step) : `${path}.edges[${found.edge}]`,
          // Hidden only while the box is drawn larger: what draws it larger, and when, explains it.
          ...(found.atRest
            ? {fact: `${row} hides ${arrow}`}
            : {fact: `${row} crowds ${arrow}`, explanation: `it hides the head while ${quote(found.id)} is drawn a little larger, ${swellsWhen(found.causes)}`}),
          advice: found.index > 0 ? `Keep to ${plural(found.index, 'stored row')} under ${quote(found.id)}, or store them ${elsewhere}.` : `Store the rows ${elsewhere}.`,
        });
        break;
      }
      case 'arrow behind box':
        findings.push({
          path: `${path}.edges[${found.edge}]`,
          fact: `the arrow between ${ends(found.edge)} runs behind the box ${quote(found.box)}`,
          advice: circle
            ? 'Join boxes that are next to each other on the circle, or use fewer boxes.'
            : 'Join boxes that are next to each other in one row, or roughly one above the other in neighbouring rows.',
        });
        break;
      case 'arrow through title': {
        const index = (visual.groups ?? []).findIndex((group) => group.id === found.group);
        const group = layout.groups.find((entry) => entry.id === found.group);
        if (index < 0 || !group) break;
        // The longest title the arrow clears, found the way this one was found to be in its way.
        let room = Array.from(group.label).length - 1;
        while (room > 0 && arrowThroughTitle(curveOf(found.edge), group.box, 'X'.repeat(room))) room--;
        const swap = titleSwap(visual, layout, stage, found.group);
        const ways = [...(room > 0 ? [`keep the title to ${plural(room, 'character')}`] : []), ...(swap ? [`list ${quote(swap.move)} before ${quote(swap.before)} in its row`] : [])];
        findings.push({
          path: `${path}.groups[${index}]`,
          fact: `the arrow between ${ends(found.edge)} is drawn through the title ${quote(group.label)} of its group`,
          advice: ways.length > 0 ? `${capitalise(ways.join(', or '))}.` : 'No title clears this arrow: leave the group out of this scene.',
        });
        break;
      }
      case 'arrow labels':
        findings.push({
          path: `${path}.edges[${found.edge}]`,
          fact: `the arrow labels ${quote(edges[found.other]!.label ?? '')} and ${quote(edges[found.edge]!.label ?? '')} are drawn on top of each other`,
          advice: 'Shorten them or label only one of the two arrows.',
        });
        break;
      case 'arrow label over box':
        // Said once for each label, however many boxes it lies on.
        if (labelledOverBox.has(found.edge)) break;
        labelledOverBox.add(found.edge);
        findings.push({path: `${path}.edges[${found.edge}]`, fact: `the arrow label ${quote(edges[found.edge]!.label ?? '')} is drawn over the box ${quote(found.box)}`, advice: labelAdvice(found.edge)});
        break;
      case 'arrow label over head':
        findings.push({
          path: `${path}.edges[${found.edge}]`,
          fact: `the arrow label ${quote(edges[found.edge]!.label ?? '')} between ${ends(found.edge)} hides the head of its arrow`,
          advice: labelAdvice(found.edge),
        });
        break;
      case 'badge over arrow': {
        const step = visual.steps[found.step];
        const edge = edges[found.edge]!;
        if (!step || step.do !== 'badge') break;
        const card = layout.boxes[step.id]!;
        const curve = curveOf(found.edge);
        const end = edge.to === step.id ? 'finish' : 'start';
        const other = quote(end === 'finish' ? edge.from : edge.to);
        // The longest badge that clears the arrow, at rest and with its card as large as it was drawn.
        const clears = (length: number): boolean => {
          const pill = badgeBox('x'.repeat(length), card);
          return [1, (1 + found.swell) / 2, found.swell].every((swell) => badgeOverArrow(swollen(pill, card, swell), curve, end, found.part !== 'start') === null);
        };
        let room = Array.from(step.text).length - 1;
        while (room > 0 && !clears(room)) room--;
        const badge = `the badge ${quote(step.text)} on ${quote(step.id)}`;
        const advice = `${room >= 2 ? `Keep it to ${room} characters` : 'Leave it out'}, or say it with the box's second line.`;
        if (!found.atRest) {
          // How far a larger box takes the badge, and what draws it larger, depend on when things happen: they explain the crowding.
          const part = found.part === 'head' ? 'part of its head' : found.part === 'end' ? 'its line just behind the head' : 'its start';
          findings.push({
            path: stepPath(found.step),
            fact: `${badge} crowds the arrow between it and ${other}`,
            explanation: `it covers ${part} while the box is drawn a little larger, ${swellsWhen(found.causes)}`,
            advice,
          });
          break;
        }
        const arrow = found.part === 'head' ? `the head of the arrow between it and ${other}` : `the arrow between it and ${other} just behind its head`;
        findings.push({path: stepPath(found.step), fact: found.part === 'start' ? `the arrow between ${quote(step.id)} and ${other} starts under ${badge}` : `${badge} covers ${arrow}`, advice});
        break;
      }
      case 'note over arrow': {
        const step = visual.steps[found.step];
        if (!step || step.do !== 'note' || step.near === undefined) break;
        const edge = edges[found.edge]!;
        const arrow = edge.from === step.near ? `it and ${quote(edge.to)}` : edge.to === step.near ? `it and ${quote(edge.from)}` : ends(found.edge);
        findings.push({path: stepPath(found.step), fact: `${noteName(step.near, step.bubble !== undefined)} is drawn over the ${found.part} of the arrow between ${arrow}`, advice: noteAdvice(step.bubble !== undefined)});
        break;
      }
      case 'note over': {
        const step = visual.steps[found.step];
        if (!step || step.do !== 'note' || step.near === undefined) break;
        findings.push({path: stepPath(found.step), fact: `${noteName(step.near, step.bubble !== undefined)} is drawn over ${coveredName(found.covered)}`, advice: noteAdvice(step.bubble !== undefined)});
        break;
      }
      case 'cargo': {
        const thing = CARGO_NAMES[found.cargo];
        findings.push({
          path: stepPath(found.step),
          fact: `the ${thing} travelling from ${quote(found.from)} to ${quote(found.to)} meets ${coveredName(found.covered)}`,
          advice:
            found.covered.kind === 'arrow label'
              ? 'Label the arrow or send the thing along it, not both.'
              : `A thing is ${2 * CARGO_RADIUS} px across and needs a clear way: send this message as a dot (leave out "cargo"), or along an arrow with nothing beside it.`,
        });
        break;
      }
    }
  }
  return findings;
}

function lintSequence(raw: SequenceVisual, visual: ResolvedSequence, stage: Rect, path: string, add: Add): void {
  const layout = layoutSequence(visual, stage);
  for (const [index, actor] of visual.actors.entries()) {
    const box = layout.boxes[actor.id];
    if (box) checkCard('actor label', actor.label, undefined, box, layout.labelSize, add, `${path}.actors[${index}]`);
    // A lock is red by default, and in a sequence red arrows read as failed messages.
    if (actor.kind === 'lock' && actor.color === undefined) {
      add('warning', `${path}.actors[${index}]`, `${quote(actor.label)} is a lock, which is drawn in red, so its messages look like failures. Give it a "color".`);
    }
  }
  checkBreaks(
    visual.actors.flatMap((actor, index) => (layout.boxes[actor.id] ? [{id: actor.id, label: actor.label, box: layout.boxes[actor.id]!, tall: true, path: `${path}.actors[${index}]`}] : [])),
    layout.labelSize,
    add,
  );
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

function lintRing(visual: ResolvedRing, stage: Rect, path: string, add: Add): void {
  const layout = layoutRing(visual, stage);
  for (const [index, node] of visual.nodes.entries()) {
    const box = layout.nodes[node.id];
    if (box) checkCard('node label', node.label, undefined, box, layout.labelSize, add, `${path}.nodes[${index}]`);
  }
  checkBreaks(
    visual.nodes.flatMap((node, index) => (layout.nodes[node.id] ? [{id: node.id, label: node.label, box: layout.nodes[node.id]!, tall: true, path: `${path}.nodes[${index}]`}] : [])),
    layout.labelSize,
    add,
  );
  // The boxes shrink as the ring fills up, and every name is drawn at the size of the one with the least room.
  if (layout.labelSize < COMFORTABLE_LABEL) {
    add('warning', `${path}.nodes`, `node labels are drawn at ${Math.round(layout.labelSize)} px to fit ${visual.nodes.length} boxes around the ring. Shorter labels can be larger.`);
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

function lintLog(visual: ResolvedLog, stage: Rect, path: string, add: Add): void {
  const layout = layoutLog(visual, stage);
  for (const [index, lane] of visual.lanes.entries()) {
    const box = layout.cards[index];
    if (box) checkCard('lane label', lane.label, undefined, box, layout.labelSize, add, `${path}.lanes[${index}]`);
  }
  // A lane with a kind is drawn by NodeCard, fitted to its block's height; one without by LaneLabel, which is not.
  checkBreaks(
    visual.lanes.flatMap((lane, index) => (layout.cards[index] ? [{id: lane.id, label: lane.label, box: layout.cards[index]!, tall: lane.kind !== undefined, path: `${path}.lanes[${index}]`}] : [])),
    layout.labelSize,
    add,
  );
  // A block grows with its name up to a width that leaves the cells their room; past it the name is drawn smaller.
  if (layout.labelSize < COMFORTABLE_LABEL) {
    add('warning', `${path}.lanes`, `lane labels are drawn at ${Math.round(layout.labelSize)} px to fit their blocks, which leave the cells their room. Shorter labels can be larger.`);
  }
  if (layout.entryFont < TYPE.small) {
    add(
      'warning',
      `${path}.capacity`,
      `entries are drawn at ${Math.round(layout.entryFont)} px to fit ${layout.capacity} cells per lane. Use a capacity of 6 or fewer, or keep every entry to 3 or 4 characters.`,
    );
  }
}

/** How a list of things reads in a sentence about how many of them there are at most. */
const atMost = (count: number, limit: number, one: string): string => `${plural(count, one)} at once, and a picture reads best with at most ${limit}`;

/**
 * The most a picture of a 3-minute Short holds at once and is still taken in at a glance, from the hand-drawn
 * explainers the format was studied from: five boxes, one frame round a group of them, and four of the small things
 * written over them (badges, stored rows, the labels of arrows and of messages, notes, and the stamps that stay by a
 * box).
 */
export const DENSITY = {boxes: 5, frames: 1, chips: 4} as const;
/** How far in something counts as on the stage: as in the overlap checks, more than half way. */
const ON_STAGE = 0.6;

type DensityReplay = {play: ScenePlay<ResolvedDiagram>; durationInFrames: number};

/**
 * How much is on the stage of a diagram at once, at its fullest moment in any language: boxes, group frames, and
 * the small things written over them. Said once for each kind that passes `DENSITY`, as a warning: a crowded
 * picture is still correct, it is only harder to follow.
 */
function lintDensity(replays: readonly DensityReplay[], tempo: Tempo | undefined, path: string, add: Add): void {
  const most = {boxes: 0, frames: 0, chips: 0};
  // A stamp that stays by its box is one of the small things too: named among them where the scene has one.
  const stamped = replays.some(({play}) => play.visual.steps.some((step) => step.do === 'stamp'));
  for (const {play, durationInFrames} of replays) {
    const {visual} = play;
    const labelled = new Set((visual.edges ?? []).filter((edge) => edge.label !== undefined).map((edge) => `${edge.from}>${edge.to}`));
    const options = {entranceLead: play.entranceLead, sceneFrames: play.sceneFrames, tempo};
    // Every third frame: nothing comes and goes faster than that.
    for (let frame = play.early; frame < play.early + durationInFrames; frame += 3) {
      const state = computeDiagramState(visual, frame, options);
      const there = state.nodes.filter((node) => node.appear >= ON_STAGE);
      const chips =
        there.reduce((sum, node) => sum + (node.badge && node.badge.appear >= ON_STAGE ? 1 : 0) + node.rows.filter((row) => row.appear >= ON_STAGE).length + (node.mark?.held && markShown(node.mark.strength) >= ON_STAGE ? 1 : 0), 0) +
        state.edges.filter((edge) => labelled.has(edge.key) && edge.opacity * edge.draw >= ON_STAGE).length +
        state.notes.filter((note) => note.appear >= ON_STAGE).length +
        state.packets.filter((packet) => packet.label !== undefined && packet.opacity >= ON_STAGE).length;
      most.boxes = Math.max(most.boxes, there.length);
      most.frames = Math.max(most.frames, state.groups.filter((group) => group.appear >= ON_STAGE).length);
      most.chips = Math.max(most.chips, chips);
    }
  }
  if (most.boxes > DENSITY.boxes) {
    add('warning', `${path}.rows`, `this scene shows ${atMost(most.boxes, DENSITY.boxes, 'box')}. Hide the boxes this scene does not talk about (a "hide" step at "@start"), or split the picture over two scenes.`);
  }
  if (most.frames > DENSITY.frames) {
    add('warning', `${path}.groups`, `this scene shows ${atMost(most.frames, DENSITY.frames, 'group frame')}. Keep the frame the scene is about and drop the other, or show them in turn.`);
  }
  if (most.chips > DENSITY.chips) {
    add(
      'warning',
      `${path}.steps`,
      `this scene shows ${atMost(most.chips, DENSITY.chips, stamped ? 'badge, stamp, stored row, label or note' : 'badge, stored row, label or note')}. Take some off before more are added (a badge with empty text removes it), or leave the labels off arrows the narration already names.`,
    );
  }
}

/**
 * The cards of an agenda or a recap. Every title is set at one size and every second line at another, each the
 * size at which the longest of them fits its card, so one long title makes all of them small.
 */
function lintCards(visual: ResolvedAgenda | ResolvedRecap, stage: Rect, path: string, add: Add): void {
  const layout = layoutCards(visual, stage);
  const longest = (texts: readonly string[]): string => texts.reduce((a, b) => (textWidth(a, 1) >= textWidth(b, 1) ? a : b), '');
  if (layout.titleSize < CARDS_LEAST.title) {
    const title = longest(visual.cards.map((card) => card.title));
    add(
      'warning',
      `${path}.cards`,
      `the titles of the parts are written at ${Math.round(layout.titleSize)} px on these cards, because ${quote(title)} has so little room. Shorten that part's title to about ${plural(roomFor(title, layout.room, CARDS_LEAST.title, 'latin'), 'character')}.`,
    );
  }
  const seconds = visual.cards.flatMap((card) => ('takeaway' in card ? [card.takeaway] : card.tag !== undefined ? [card.tag] : []));
  if (seconds.length > 0 && layout.secondSize < CARDS_LEAST.second) {
    const text = longest(seconds);
    const index = visual.cards.findIndex((card) => ('takeaway' in card ? card.takeaway : card.tag) === text);
    add(
      'warning',
      `${path}.cards[${Math.max(0, index)}]`,
      `${visual.type === 'recap' ? 'what to remember' : 'the tags'} on these cards ${visual.type === 'recap' ? 'is' : 'are'} written at ${Math.round(layout.secondSize)} px, because ${quote(text)} has so little room. Shorten it to about ${plural(roomFor(text, layout.room, CARDS_LEAST.second, 'latin'), 'character')}.`,
    );
  }
  const stack = layout.cards[layout.cards.length - 1]!.box.cy + layout.cards[0]!.box.h / 2 - (layout.cards[0]!.box.cy - layout.cards[0]!.box.h / 2);
  if (stack > stage.height + 0.5 || layout.cards[0]!.box.h < CARDS.height * 0.7) {
    add('error', `${path}.cards`, `${plural(visual.cards.length, 'card')} do not fit the stage at a size that can be read. Use fewer parts.`);
  }
}

/** A panel of code: every line has to fit the panel at the size the listing is set, and the panel the stage. */
function lintCode(visual: ResolvedCode, stage: Rect, path: string, add: Add): void {
  const layout = layoutCode(visual, stage);
  const inner = layout.panel.w - 2 * CODE.padX;
  const fits = Math.floor(inner / textWidth('x', layout.fontSize, 'mono'));
  visual.lines.forEach((line, index) => {
    if (textWidth(line, layout.fontSize, 'mono') > inner + 0.01) {
      add('error', `${path}.lines[${index}]`, `this line of code is too long for the panel: ${plural(fits, 'character')} fit on a line. Break it into two lines, or shorten its names.`);
    }
  });
  const top = Math.min(layout.tab.cy - layout.tab.h / 2, layout.panel.cy - layout.panel.h / 2);
  if (top < stage.y - 0.5 || layout.panel.cy + layout.panel.h / 2 > stage.y + stage.height + 0.5) {
    add('error', `${path}.lines`, `${plural(visual.lines.length, 'line')} of code do not fit the stage. Show fewer lines at once.`);
  }
  for (const step of visual.steps) {
    if (step.do !== 'note') continue;
    const note = noteBox(step.text, undefined, stage);
    if (note.cx - note.w / 2 < stage.x - SLACK || note.cx + note.w / 2 > right(stage) + SLACK) {
      add('warning', `${path}.steps[${step.listed ?? visual.steps.indexOf(step)}]`, `the note ${quote(step.text)} is wider than the strip under the panel. Shorten it.`);
    }
  }
}

export type LintOptions = {
  /**
   * Check when things happen against this timing, for its language alone. Without
   * it every language the storyboard is narrated in is checked, each with a timing
   * estimated from its text. Pass the timing of a recorded take to learn what is
   * only drawn over something else with the real voice.
   */
  timing?: VoiceTiming;
  /**
   * The stage the diagrams are drawn on: the full one unless the channel burns captions in, which shortens it
   * (`stageFor` in theme.ts). Everything is laid out on it, as the renderer lays it out.
   */
  stage?: Rect;
  /**
   * Without `timing`: the pace of the voice that reads each language (src/core/timing.ts), which its estimated
   * timing goes by, and in a 3-minute Short's ending the pace it is heard at there when the ending is played at a tempo
   * of its own (`Pacing`). Without it every voice speaks at its language's rate.
   */
  pace?: PacingOf;
  /**
   * The tempo the video is drawn at (`tempoOf` in theme.ts, for the channel's look and the storyboard's format):
   * the scenes are played through at it, as the renderer plays them. Without it, the steady tempo of a 59-second
   * Short, which is the tempo of every one of them.
   */
  tempo?: Tempo;
};

/** Where in its scene a path such as `scenes[2].visual.steps[4]` points, as a number to sort by. */
const placeOf = (path: string): number => {
  const [, list, index] = /\.(edges|groups|steps)\[(\d+)\]$/.exec(path) ?? [];
  return ['edges', 'groups', 'steps'].indexOf(list ?? '') * 1000 + Number(index ?? 0);
};

const namesOf = (languages: readonly Language[]): string => listOf(languages.map((language) => LANGUAGE_INFO[language].name));

/** Everything about a storyboard that only shows once it is laid out. Call it on a storyboard that passed `validateStoryboard`. */
export function lintStoryboard(storyboard: AnyStoryboard, options: LintOptions = {}): Issue[] {
  return lintIssues(storyboard, options).map(({level, path, message}) => ({level, path, message}));
}

/**
 * An issue of the layout with its message taken apart. What is found by playing a scene is said as a fact (what is
 * drawn over what), an explanation when it needs one (how and when that happens), the languages it holds in when
 * not all, and advice. Only the fact identifies the problem: the explanation and the advice can depend on when
 * things happen (what draws a box larger while a badge is on it, and so how long the badge may be), so one problem
 * found with two timings can come with two explanations and two pieces of advice. Any other issue is a fact with
 * no explanation or advice of its own.
 */
export type LintIssue = Issue & {fact: string; explanation: string; advice: string};

/** `lintStoryboard`, with the fact, the explanation and the advice of each issue kept apart: see `LintIssue`. */
export function lintIssues(storyboard: AnyStoryboard, options: LintOptions = {}): LintIssue[] {
  const stage = options.stage ?? STAGE;
  const issues: LintIssue[] = [];
  const add = (level: Issue['level'], path: string, message: string, said: {fact: string; explanation: string; advice: string} = {fact: message, explanation: '', advice: ''}): void => {
    // The same problem can show at several moments of one scene; say it once.
    if (!issues.some((issue) => issue.path === path && issue.message === message)) issues.push({level, path, message, ...said});
  };
  // When a step happens depends on the words before its cue, so each language plays the scenes at its own moments.
  const narrated = LANGUAGES.filter((language) => storyboard.scenes.every((scene) => scene.narration[language] !== undefined));
  const timings = options.timing ? [options.timing] : narrated.map((language) => estimateTiming(storyboard, language, options.pace?.(storyboard, language) ?? 1));
  // Resolved as drawn, with a signature on the summary of a 3-minute Short: the shortest name signs it largest.
  const videos = timings.map((timing) => resolveStoryboard(storyboard, timing, {brand: {...DEFAULT_BRAND, signature: SIGNED_IN_CHECKS}}));
  const played = videos.map((video) => video.scenes);
  // Where things are and how large does not depend on when they happen: any language shows it.
  const scenes = played[0]!;
  const runs = sceneRuns(scenes.map((scene) => scene.visual), stage);
  const carried = runs.map((run) => run.carried);

  scenes.forEach((scene, index) => {
    const path = `scenes[${index}].visual`;
    const raw = storyboard.scenes[index]!.visual;
    switch (scene.visual.type) {
      case 'diagram': {
        const layout = layoutDiagram(scene.visual, stage);
        lintDiagram(scene.visual, layout, stage, path, add);

        // What is drawn over what, by playing the scene in every language. Said once, with the languages it holds in when not in all.
        const clashes = layoutClashes(scene.visual, layout);
        const role = {isFirst: index === 0, isLast: index === scenes.length - 1, carried: carried[index]!, dissolveIn: runs[index]!.dissolveIn === true};
        const replays = played.flatMap((inLanguage, which) => {
          const {visual, durationInFrames} = inLanguage[index]!;
          if (visual.type !== 'diagram') return [];
          const play = playScene(visual, durationInFrames, role);
          return [{language: timings[which]!.language, play, durationInFrames, overlaps: sceneOverlaps({play, durationInFrames, layout, stage, clashes, tempo: options.tempo})}];
        });
        // A 3-minute Short is watched for three minutes: its pictures are held to the few things a viewer can take in at once.
        if (storyboard.schemaVersion === 2) lintDensity(replays, options.tempo, path, add);
        // What a box that swells does to a badge on it, or to a label passing it, depends on when things happen: how
        // large the box is drawn while they are there, and what draws it larger. Take the most of all languages, so
        // that the same problem is said once, in the same words, and the advice works in every language.
        const merged = mergeSwells(replays);
        const found = new Map<string, {finding: Finding; languages: Language[]}>();
        for (const {language, play, overlaps} of replays) {
          for (const finding of describeOverlaps(overlaps.map((overlap) => merged(play, overlap)), play.visual, layout, stage, path)) {
            const key = `${finding.path}\n${finding.fact}\n${finding.explanation ?? ''}\n${finding.advice}`;
            const known = found.get(key) ?? {finding, languages: []};
            found.set(key, known);
            known.languages.push(language);
          }
        }
        // In the order of the storyboard, whichever happened first on screen: arrows, then groups, then steps.
        for (const {finding, languages} of [...found.values()].sort((a, b) => placeOf(a.finding.path) - placeOf(b.finding.path))) {
          const {fact, explanation = '', advice} = finding;
          const where = languages.length < timings.length ? ` (in ${namesOf(languages)})` : '';
          add('warning', finding.path, `${fact}${explanation ? `: ${explanation}` : ''}${where}. ${advice}`, {fact, explanation, advice});
        }
        break;
      }
      case 'sequence':
        if (raw.type === 'sequence') lintSequence(raw, scene.visual, stage, path, add);
        break;
      case 'ring':
        lintRing(scene.visual, stage, path, add);
        break;
      case 'log':
        lintLog(scene.visual, stage, path, add);
        break;
      case 'agenda':
      case 'recap':
        lintCards(scene.visual, stage, path, add);
        break;
      case 'code':
        lintCode(scene.visual, stage, path, add);
        break;
    }
  });

  // A 3-minute Short writes its case on a note at the top of the stage, and the picture steps back under it. Its big
  // words are written over the middle of the stage, each on its own.
  if (storyboard.schemaVersion === 2) {
    videos.forEach((video) => lintCaseNotes(video, stage, add));
    videos.forEach((video) => lintBigWords(video, stage, add));
    videos.forEach((video) => lintCameras(video, stage, options.tempo, add));
    videos.forEach((video) => lintMoves(video, stage, options.tempo, add));
    videos.forEach((video) => lintEmptyBoard(video, stage, options.tempo, add));
  }

  // A scene that declares what the scene before it shows is meant to continue its picture. When
  // it does not, the stage empties and fills again for no reason the author can see. In style 2 it
  // cross-dissolves instead.
  scenes.forEach((scene, index) => {
    const before = scenes[index - 1]?.visual;
    if (!before || !sameParts(before, scene.visual) || carried[index] || runs[index]!.dissolveIn) return;
    const reason = whyRebuilt(before, scene.visual, stage);
    if (reason) {
      add(
        'warning',
        `scenes[${index}].visual`,
        `this scene shows the same ${PARTS[scene.visual.type]} as the scene before it, but the picture fades out and is built again instead of carrying on: ${reason.why}.${reason.fix ? ` ${reason.fix}.` : ''}`,
      );
    }
  });
  return issues;
}


/** The name the summary of a 3-minute Short is signed with in the checks: a short one, which is written largest. */
const SIGNED_IN_CHECKS = 'A. X';

/**
 * The least the smallest words of a picture (`TYPE.small`) may be drawn at while it is stepped back under a case note,
 * in px: a warning under it. The picture is stepped back for a while, under a note the eye reads first, so this is
 * less than `TYPE.small`, but not by much.
 */
export const CASE_TEXT_LEAST = 18;

/**
 * The case notes of a 3-minute Short (src/video/chrome/caseNote.ts), on `stage`: every word written on one large
 * enough to read; the picture stepped back under it no further than its smallest words can still be read; and, at
 * every frame a note is on, the picture stepped back as the renderer steps it back: nothing a scene draws under the
 * note as it is at that frame, grown or not (except while the picture is dimmed under a summary on the short stage
 * of a video with low captions, `dimsUnderSummary`), and nothing below the foot of the strip under the stage. What goes on a
 * note comes from the storyboard (the hook line, the notes of the recap, the note of the next scene), so that is
 * where each issue is said.
 */
function lintCaseNotes(video: RenderProps, stage: Rect, add: Add): void {
  if (!video.caseNotes || video.caseNotes.length === 0) return;
  const plan = casePlan(video, stage);
  const floor = plan.origin.y;
  const written = stripsWritten(plan.notes, video.scenes);
  const extents = new Map<number, {top: number; bottom: number; strip: number}>();
  /** How high and how low a scene draws (`sceneTop`, `sceneBottom`), and from when it writes in the strip, which reaches its foot: worked out once for each scene. */
  const extentOf = (index: number): {top: number; bottom: number; strip: number} => {
    const scene = video.scenes[index]!;
    const known = extents.get(index) ?? {top: sceneTop(scene, stage), bottom: sceneBottom(scene, stage), strip: written.has(index) ? Infinity : stripNotesFrom(scene)};
    extents.set(index, known);
    return known;
  };
  const sceneOf = (frame: number): number => video.scenes.findIndex((scene) => scene.from <= frame && frame < scene.from + scene.durationInFrames);
  const notePath = (frame: number, text: string): string => {
    const index = sceneOf(frame);
    const visual = video.scenes[index]?.visual;
    const step = visual?.type === 'diagram' ? visual.steps.find((each) => each.do === 'note' && each.near === undefined && !isBigWord(each) && each.text === text) : undefined;
    return step ? `scenes[${index}].visual.steps[${step.listed ?? 0}]` : `scenes[${index}].visual`;
  };
  for (const planned of plan.notes) {
    const {note, layout} = planned;
    const where = note.kind === 'next' ? notePath(note.from, note.words.map((word) => word.text).join(' ')) : 'hook';
    if (layout.question.lines.length > 0 && layout.question.size < QUESTION_SIZE.least) {
      add('warning', where, `${note.kind === 'next' ? 'the next case' : 'the written question'} "${note.words.map((word) => word.text).join(' ')}" is written at ${px(layout.question.size)} px on its note to fit the stage, under the ${QUESTION_SIZE.least} px a phone reads it at: shorten it.`);
    }
    if (layout.summary && layout.summary.size < SUMMARY_LINE_SIZE.least) {
      const longest = layout.summary.lines.reduce((a, b) => (textWidth(a.text, 1) >= textWidth(b.text, 1) ? a : b));
      add('warning', notePath(note.summary!.from, longest.text), `the summary's lines are written at ${px(layout.summary.size)} px to fit the note, under the ${SUMMARY_LINE_SIZE.least} px a phone reads them at: shorten "${longest.text}", the longest.`);
    }
    let least = 1;
    let grown = false;
    /** How far each scene drawn while the note is on reaches under it, and below the foot of the strip, at the worst frame. */
    const under = new Map<number, number>();
    const below = new Map<number, number>();
    for (let frame = planned.enter; frame < planned.leave + CASE_FRAMES.leave; frame++) {
      const state = caseNoteAt(planned, frame);
      if (!state) continue;
      const reach = paperReach(layout, state.height);
      const room = reach.y + reach.height + CLEAR;
      const zoom = caseZoomAt(plan, frame);
      if (zoom.scale < least) [least, grown] = [zoom.scale, state.grown > 0];
      // Dimmed under a summary on a stage too short to step back for it, the picture is meant to be under the
      // paper: only how far it is moved down still counts.
      const dimmed = caseDimAt(plan, frame) > 0;
      for (const index of scenesAround(video.scenes, frame)) {
        const {top, bottom, strip} = extentOf(index);
        const reached = room - zoomedY(plan, zoom, top);
        if (reached > 0.5 && !dimmed) under.set(index, Math.max(under.get(index) ?? 0, reached));
        const sunk = zoomedY(plan, zoom, frame + 12 >= strip ? floor : bottom) - floor;
        if (sunk > 0.5) below.set(index, Math.max(below.get(index) ?? 0, sunk));
      }
    }
    for (const [index, reached] of under) {
      add('error', `scenes[${index}].visual`, `the picture of scene "${video.scenes[index]!.id}" reaches ${px(reached)} px under the case note at the top of the stage: the note covers what the scene draws.`);
    }
    for (const [index, sunk] of below) {
      add('error', `scenes[${index}].visual`, `the picture of scene "${video.scenes[index]!.id}" is moved ${px(sunk)} px below the foot of the strip under the stage to make room for the case note: it comes over the foot of the frame.`);
    }
    const smallest = TYPE.small * least;
    if (smallest < CASE_TEXT_LEAST) {
      // Grown, the note is the summary: its lines are the recap's notes.
      const said = grown && note.summary ? notePath(note.summary.from, note.summary.lines[0]!.text).replace(/\.steps\[\d+\]$/u, '.steps') : where;
      add(
        'warning',
        said,
        `the picture steps back to ${Math.round(least * 100)}% of its size to make room for the case note on a stage ${Math.round(stage.height)} px tall, and its smallest words (${TYPE.small} px) are drawn at ${px(smallest)} px, under the ${CASE_TEXT_LEAST} px a phone reads them at: shorten what is written on the note${grown ? ', or write fewer lines on the summary' : ''}.`,
      );
    }
  }
}

/** How close two big words may come: nearer than this each is lost in the other. */
const BIG_WORDS_APART = 5 * FPS;

/**
 * The big words of a 3-minute Short ("style 2"): each has to fit the middle of the stage at the size of a big word, two
 * of them keep 5 s apart, and none stands under the case note at the top of the stage, or with the subscribe animation.
 */
function lintBigWords(video: RenderProps, stage: Rect, add: Add): void {
  const words = video.scenes
    .flatMap((scene, index) => {
      const {visual} = scene;
      if (visual.type !== 'diagram') return [];
      return visual.steps.flatMap((step) => (step.do === 'note' && isBigWord(step) ? [{text: step.text, from: scene.from + step.frame, path: `scenes[${index}].visual.steps[${listedAt(visual, step)}]`}] : []));
    })
    .sort((a, b) => a.from - b.from);
  if (words.length === 0) return;
  const plan = video.caseNotes && video.caseNotes.length > 0 ? casePlan(video, stage) : null;
  const {subscribe} = shortSchedule(video, stage);
  words.forEach((word, k) => {
    const place = bigWordPlace(word.text, stage);
    if (place.size < BIG_WORD.least) {
      add('error', word.path, `the big word "${word.text}" does not fit the middle of the stage at ${BIG_WORD.least} px: shorten it, or write it as a note.`);
      return;
    }
    const before = words[k - 1];
    if (before && word.from - before.from < BIG_WORDS_APART) {
      add('warning', word.path, `the big word "${word.text}" comes less than ${BIG_WORDS_APART / FPS} s after "${before.text}": keep big words apart, so that each one lands.`);
    }
    const until = word.from + BIG_WORD_FRAMES.hold + BIG_WORD_FRAMES.leave;
    // The picture steps back under a note, and the big word with it, but a note grown into a summary may still reach it.
    const underNote = plan?.notes.some((planned) => {
      for (let frame = Math.max(word.from, planned.enter); frame < Math.min(until, planned.leave + CASE_FRAMES.leave); frame++) {
        const state = caseNoteAt(planned, frame);
        if (!state) continue;
        const reach = paperReach(planned.layout, state.height);
        if (zoomedY(plan, caseZoomAt(plan, frame), place.box.cy - place.box.h / 2) < reach.y + reach.height) return true;
      }
      return false;
    });
    if (underNote) add('warning', word.path, `the big word "${word.text}" is drawn under the case note at the top of the stage: cue it on a word after the note is gone, or leave it out.`);
    if (subscribe.some((window) => window.from < until && window.from + window.durationInFrames > word.from && overlap(place.box, subscribeBox(window.size, stage, window.below)))) {
      add('warning', word.path, `the big word "${word.text}" comes while the subscribe animation is over it: cue it away from the subscribe line.`);
    }
  });
}

/** The closest two zooms of a scene should come, and the most a scene should have. */
const ZOOMS_APART = 1.5 * FPS;
const MOST_ZOOMS = 3;
/** The least of a box a zoomed view has to show for a step that names it to be seen. */
const SEEN_ENOUGH = 0.75;
/** The least a framing is held before the camera goes back at the end of a scene, for a zoom to be seen at all. */
const HELD_LEAST = FPS / 2;

/**
 * The camera of a 3-minute Short ("style 2"), by playing each diagram with its zooms in the view they are drawn in: a
 * zoom at the start of a carried picture would double it, what is named has to fit at the scale asked and be on the
 * board, zooms keep apart and few, what a later step names is in view and no bubble or note by a box is cut off.
 */
function lintCameras(video: RenderProps, stage: Rect, tempo: Tempo | undefined, add: Add): void {
  const zoomed = (visual: AnyResolvedVisual): visual is ResolvedDiagram => visual.type === 'diagram' && visual.steps.some((step) => step.do === 'zoom');
  if (!video.scenes.some((scene) => zoomed(scene.visual))) return;
  const {runs, ceilings} = shortSchedule(video, stage);
  video.scenes.forEach((scene, index) => {
    if (!zoomed(scene.visual)) return;
    const {visual, early, entranceLead, sceneFrames} = playScene(scene.visual, scene.durationInFrames, {isFirst: index === 0, isLast: index === video.scenes.length - 1, carried: runs[index]!.carried, dissolveIn: runs[index]!.dissolveIn === true});
    const layout = layoutDiagram(visual, stage);
    const bounds = cameraBounds(scene.durationInFrames, early, ceilings?.[index], runs[index]!.dissolveOut);
    const options: DiagramStateOptions = {entranceLead, sceneFrames, hopLength: hopLengths(visual, layout), ...(tempo ? {tempo} : {})};
    const plan = cameraPlan(visual, layout, stage, bounds, options)!;
    const {window} = plan;
    const at = (step: ResolvedDiagram['steps'][number]): string => `scenes[${index}].visual.steps[${listedAt(visual, step)}]`;
    plan.zooms.forEach(({step: zoom, focus}, k) => {
      if (runs[index]!.carried && zoom.frame <= 0 && zoom.ids.length > 0) {
        add('error', at(zoom), 'a zoom cued as the scene starts would double every box while the picture carries on from the scene before: cue it on a word.');
      }
      const before = plan.zooms[k - 1]?.step;
      if (before && zoom.frame - before.frame < ZOOMS_APART) {
        add('warning', at(zoom), `this zoom comes less than ${ZOOMS_APART / FPS} s after the one before it: give each framing time to be seen.`);
      }
      if (!focus) return;
      const fit = fitScale(focus, window);
      // A zoom that takes in what is said by a box it names has less room for the rest.
      const alone = focusOf(zoom.ids, layout)!;
      const what = focus.width > alone.width + 1 || focus.height > alone.height + 1 ? 'what this zoom names, with what is said by it,' : 'what this zoom names';
      if (zoom.scale !== undefined && zoom.scale > fit + 0.005) {
        add('warning', at(zoom), `${what} does not fit at ${zoom.scale}x: it is shown at ${Math.max(1, fit).toFixed(2)}x. Name fewer things, or leave out "scale".`);
      } else if (fit <= 1.001) {
        add('warning', at(zoom), `${what} fills the board, so the camera does not move: name fewer things.`);
      }
      // A push in on what is not there yet shows blank board: one thing it names is there within a second of its hold.
      const from = zoom.frame <= 0 && bounds.from <= 0 ? 0 : Math.max(bounds.from, zoom.frame - CAMERA.lead) + CAMERA.frames;
      const ids = zoom.ids.flatMap((ref) => ref.split('>'));
      const thereAt = (frame: number): boolean => {
        const {nodes, groups} = computeDiagramState(visual, frame, options);
        return ids.some((id) => ((nodes.find((node) => node.id === id) ?? groups.find((group) => group.id === id))?.appear ?? 0) >= 0.5);
      };
      if (!Array.from({length: FPS}, (_, i) => from + i).some(thereAt)) {
        add('warning', at(zoom), 'what this zoom names is not on the board yet, so it pushes in on blank board: zoom to it once it is shown or dropped.');
      }
      // The camera is back at the whole picture by the end of the scene, or holds into the dissolve: a zoom too close to
      // it is hardly seen.
      if (zoom.frame > 0 && Math.max(bounds.from, zoom.frame - CAMERA.lead) + CAMERA.frames + HELD_LEAST > bounds.end - (bounds.hold ? 0 : CAMERA.frames)) {
        add('warning', at(zoom), 'this zoom comes as the scene ends and is hardly seen: cue it on an earlier word.');
      }
    });
    // A big word is written over the picture as it stands, so a picture pushed in shows through it as something else.
    for (const step of visual.steps) {
      if (step.do === 'note' && isBigWord(step) && step.frame >= early && cameraAt(plan, step.frame + BIG_WORD_FRAMES.pop, true).scale > 1.001) {
        add('warning', at(step), 'the big word is written over a zoomed picture: zoom out (a "zoom" with no ids) before it.');
      }
    }
    const named = plan.zooms.filter(({step}) => step.ids.length > 0);
    if (named.length > MOST_ZOOMS) add('warning', at(named[MOST_ZOOMS]!.step), `more than ${MOST_ZOOMS} zooms in one scene: keep the camera for what matters.`);
    // What stands by a box is cut where a zoom held while it is up leaves it out of the window.
    const cut = new Set<ResolvedDiagram['steps'][number]>();
    const moving = (frame: number): boolean => plan.moves.some((move) => frame >= move.at && frame < move.at + CAMERA.frames);
    // A note is up no longer than its picture: to the scene's last frame, and as long after it as the picture is held
    // under a summary (`SceneRun.holds`). One that stays (`stay`) has no end of its own (`nearNoteSpans`), so
    // without this its frames would never run out.
    const gone = bounds.end + 1 + (runs[index]!.holds ?? 0);
    for (const note of notesBy(visual, layout, stage)) {
      // What of it is below the header: a note that reaches into the header is said so elsewhere.
      const top = Math.max(note.box.cy - note.box.h / 2, HEADER_BOTTOM);
      const foot = note.box.cy + note.box.h / 2;
      const below: Box = {cx: note.box.cx, cy: (top + foot) / 2, w: note.box.w, h: foot - top};
      let hidden = 0;
      for (let frame = Math.max(note.start, bounds.from); frame < Math.min(note.end, gone) && hidden < SAID_HELD; frame++) {
        if (moving(frame)) continue;
        const shot = cameraAt(plan, frame, true);
        if (shot.scale > 1.001 && !whollyIn(seenBox(shot, below), window)) hidden++;
      }
      if (hidden < SAID_HELD) continue;
      cut.add(note.step);
      add('warning', at(note.step), `the ${note.step.do === 'note' && note.step.bubble !== undefined ? 'speech bubble' : 'note'} by "${note.near}" is cut off by the zoom: name "${note.near}" in the zoom, or zoom out before it comes.`);
    }
    // What a step names while the camera is pushed in elsewhere is out of the frame.
    for (const step of visual.steps) {
      if (step.do === 'zoom' || step.do === 'hide' || step.do === 'dim' || step.do === 'clear' || step.frame < early || cut.has(step)) continue;
      const shot = cameraAt(plan, step.frame + CAMERA.lead, true);
      if (shot.scale <= 1.001) continue;
      const refs = [...new Set(namedBy(step))];
      const boxes = refs.filter((id) => {
        if (id.includes('>')) return false;
        const box = layout.boxes[id] ?? layout.groups.find((group) => group.id === id)?.box;
        return box !== undefined && shownShare(plan, shot, box) < SHOWN;
      });
      // An arrow can run out of the frame with its ends in it, and a plug's end is its socket; one whose box is said
      // already is not said again.
      const arrows = refs.filter((ref) => ref.includes('>') && !ref.split('>').some((id) => boxes.includes(id)) && !arrowSeen(visual, layout, step, ref, shot, window));
      const out = [...boxes, ...arrows];
      if (out.length > 0) {
        const which = out.map((id) => `"${id}"`).join(' and ');
        add('warning', at(step), `${which} ${out.length > 1 ? 'are' : 'is'} named here but out of the camera's frame: zoom out first, or zoom to what this names.`);
      }
    }
  });
}

/** Whether a box of a shot is wholly inside the camera's window, to a px. */
const whollyIn = (box: Box, window: Rect): boolean =>
  box.cx - box.w / 2 >= window.x - 1 && box.cx + box.w / 2 <= window.x + window.width + 1 && box.cy - box.h / 2 >= window.y - 1 && box.cy + box.h / 2 <= window.y + window.height + 1;

/** Whether the arrow a step names is in view: its middle and, for a plug, the end it goes into. */
function arrowSeen(visual: ResolvedDiagram, layout: DiagramLayout, step: ResolvedDiagram['steps'][number], ref: string, shot: Shot, window: Rect): boolean {
  const [from, to] = keyOf(visual.edges, ref).split('>') as [string, string];
  const curve = curveBetween(layout, from, to);
  if (!curve) return true;
  const socket = ref.split('>')[1] === to ? curve.p1 : curve.p0;
  const points: Point[] = [pointOn(curve, 0.5), ...(step.do === 'plug' ? [socket] : [])];
  return points.every((point) => {
    const seen = seenPoint(shot, point);
    return seen.x >= window.x && seen.x <= window.x + window.width && seen.y >= window.y && seen.y <= window.y + window.height;
  });
}

/**
 * The moves of style 2 on a diagram (a drop, a plug, a snap), by playing each scene that has them: a drop has a box to
 * bring in, a snap an arrow that is drawn to break, and no message crosses an arrow while it is snapped.
 */
function lintMoves(video: RenderProps, stage: Rect, tempo: Tempo | undefined, add: Add): void {
  const moving = (visual: AnyResolvedVisual): visual is ResolvedDiagram => visual.type === 'diagram' && visual.steps.some((step) => step.do === 'drop' || step.do === 'plug' || step.do === 'snap');
  if (!video.scenes.some((scene) => moving(scene.visual))) return;
  const {runs, opens} = shortSchedule(video, stage);
  video.scenes.forEach((scene, index) => {
    if (!moving(scene.visual)) return;
    const role = {isFirst: index === 0, isLast: index === video.scenes.length - 1, carried: runs[index]!.carried, continues: runs[index]!.continues, newPart: opens[index]!, dissolveIn: runs[index]!.dissolveIn === true, dissolveOut: runs[index]!.dissolveOut === true};
    const {visual, early, entranceLead, sceneFrames} = playScene(scene.visual, scene.durationInFrames, role);
    const options: DiagramStateOptions = {entranceLead, sceneFrames, hopLength: hopLengths(visual, layoutDiagram(visual, stage)), ...(tempo ? {tempo} : {})};
    const at = (step: ResolvedDiagram['steps'][number]): string => `scenes[${index}].visual.steps[${listedAt(visual, step)}]`;
    // A move cued as a new picture comes in can be over before the picture is seen. In a scene that carries the picture
    // on, one cued as it starts is what the scene before showed.
    for (const step of role.carried ? [] : visual.steps) {
      if (step.do !== 'drop' && step.do !== 'plug') continue;
      const {land} = moveFrames(step, step.do === 'drop' ? DROP.least : PLUG.least);
      // A late cue is held clear of the fade out, so what hides it here is the fade in.
      if (sceneFade(land - early, scene.durationInFrames, role, tempo?.change, tempo?.board).opacity >= 0.5) continue;
      const which = step.ids.map((id) => `"${id}"`).join(' and ');
      add(
        'warning',
        at(step),
        step.do === 'drop'
          ? `${which} drops as the scene starts, while its new picture is still fading in, so the drop is not seen: cue it on a word.`
          : `the plug into ${which} is over while the new picture is still fading in, so it is not seen: cue it on a word.`,
      );
    }
    for (const step of visual.steps) {
      if (step.do === 'drop') {
        const {nodes} = computeDiagramState(visual, moveFrames(step, DROP.least).land, options);
        for (const id of step.ids) {
          if (nodes.find((node) => node.id === id)?.drop) continue;
          add('warning', at(step), `"${id}" is on the board already, so there is nothing to drop: a drop brings its box in. Declare it "hidden": true (a teach scene that builds its picture starts without it), and drop it before anything else shows it.`);
        }
      }
      // A snap cued as the scene starts restates one the scene before showed.
      const snap = step.do === 'snap' ? moveFrames(step, SNAP.least) : null;
      if (step.do === 'snap' && snap && snap.start > 0) {
        const {edges} = computeDiagramState({...visual, steps: visual.steps.filter((each) => each !== step)}, snap.land, options);
        for (const ref of step.ids) {
          const edge = edges.find((each) => each.key === keyOf(visual.edges, ref));
          if (edge && edge.draw * edge.opacity < 0.9) add('warning', at(step), `"${ref}" is not drawn yet when it snaps: show it before, so that the break is seen.`);
        }
      }
    }
    const fails = visual.steps.filter((step) => step.do === 'fail' || step.do === 'recover');
    for (const step of visual.steps) {
      if (step.do !== 'send' && step.do !== 'broadcast') continue;
      // Its own hops, lost where a box is down.
      const hops = messageHops({...visual, steps: [...fails, step].sort((a, b) => a.frame - b.frame)}, options);
      const crossed = hops.find((hop) => {
        const key = keyOf(visual.edges, arrowRef(hop.from, hop.to));
        return [hop.start, Math.floor((hop.start + hop.arrival) / 2), hop.arrival - 1].some((frame) => computeDiagramState(visual, frame, options).edges.some((edge) => edge.key === key && (edge.broken?.gap ?? 0) > 0));
      });
      if (crossed) add('warning', at(step), `the message crosses "${crossed.from}>${crossed.to}" while it is snapped: mend it first with a "clear" or a "plug", or send it another way.`);
    }
  });
}

/** The longest a diagram of style 2 may show an empty board, in frames. */
export const EMPTY_LONGEST = FPS;

/**
 * Style 2: a diagram always has something on its board, a box or a note. One that goes `EMPTY_LONGEST` frames or more
 * with neither reads as a jump cut to nothing: the picture before it dissolves away (half of the dissolve aside), and
 * the viewer is left with the header alone.
 */
function lintEmptyBoard(video: RenderProps, stage: Rect, tempo: Tempo | undefined, add: Add): void {
  if (video.style !== 2) return;
  const {runs, covers, cases} = shortSchedule(video, stage);
  /** A case note, or the card over the stage, is what the board shows then. */
  const covered = (frame: number): boolean =>
    covers.some((window) => frame >= window.from && frame < window.from + window.durationInFrames) || (cases?.notes.some((note) => frame >= note.enter && frame < note.leave + CASE_FRAMES.leave) ?? false);
  video.scenes.forEach((scene, index) => {
    if (scene.visual.type !== 'diagram') return;
    const run = runs[index]!;
    const {visual, early, entranceLead, sceneFrames} = playScene(scene.visual, scene.durationInFrames, {isFirst: index === 0, isLast: index === video.scenes.length - 1, carried: run.carried, dissolveIn: run.dissolveIn === true});
    const options: DiagramStateOptions = {entranceLead, sceneFrames, hopLength: hopLengths(visual, layoutDiagram(visual, stage)), ...(tempo ? {tempo} : {})};
    let empty = 0;
    let longest = 0;
    let from = 0;
    for (let frame = run.dissolveIn ? DISSOLVE_FRAMES / 2 : 0; frame < scene.durationInFrames; frame++) {
      const state = computeDiagramState(visual, early + frame, options);
      const there = covered(scene.from + frame) || state.nodes.some((node) => node.appear > 0.5) || state.notes.some((note) => note.appear > 0.5);
      empty = there ? 0 : empty + 1;
      if (empty > longest) {
        longest = empty;
        from = frame - empty + 1;
      }
    }
    if (longest > EMPTY_LONGEST) {
      add('error', `scenes[${index}].visual`, `the board is empty for ${(longest / FPS).toFixed(1)} s, from ${(from / FPS).toFixed(1)} s into the scene: show a box or write a note from its start.`);
    }
  });
}

/** The scenes drawn at `frame`, a dissolve's worth either side. */
const scenesAround = (scenes: readonly AnyResolvedScene[], frame: number): number[] =>
  scenes.flatMap((scene, index) => (scene.from - 12 <= frame && frame < scene.from + scene.durationInFrames + 12 ? [index] : []));

/** What each kind of scene is made of, as its author thinks of it. */
const PARTS: Record<AnyResolvedVisual['type'], string> = {diagram: 'boxes', sequence: 'actors', ring: 'ring nodes', log: 'lanes', agenda: 'cards', recap: 'cards', code: 'listing'};

/** Whether two scenes declare the same things in the same places, which is how an author asks for a picture to carry on. */
function sameParts(before: AnyResolvedVisual, visual: AnyResolvedVisual): boolean {
  const parts = (v: AnyResolvedVisual): string | null => {
    switch (v.type) {
      case 'code':
        return JSON.stringify([v.title, v.lines]);
      case 'agenda':
      case 'recap':
        // A list of cards is drawn from its start every time: it is never meant to carry on.
        return null;
      case 'diagram':
        return JSON.stringify([v.layout ?? 'rows', v.rows, (v.groups ?? []).map((group) => [group.id, group.members])]);
      case 'sequence':
        return JSON.stringify(v.actors.map((actor) => actor.id));
      case 'ring':
        return JSON.stringify(v.nodes.map((node) => [node.id, node.pos]));
      case 'log':
        return JSON.stringify(v.lanes.map((lane) => lane.id));
    }
  };
  const first = parts(before);
  return before.type === visual.type && first !== null && first === parts(visual);
}

type Reason = {why: string; fix: string | null};

/** The most messages a sequence may have (see the schema). */
const MAX_MESSAGES = 9;

/** Some whole numbers in words: "4", "3 or 4", "6 to 8". */
const spanOf = (numbers: readonly number[]): string => {
  const [low, high] = [numbers[0]!, numbers[numbers.length - 1]!];
  if (numbers.length === 1) return String(low);
  return high - low === numbers.length - 1 && numbers.length > 2 ? `${low} to ${high}` : `${numbers.slice(0, -1).join(', ')} or ${high}`;
};

// The explanation uses the tolerances that decide whether two scenes are one picture (carry.ts), so it names a
// difference only where samePicture saw one.
const differ = (a: number, b: number): boolean => Math.abs(a - b) > NEAR_ENOUGH.box;
const sizesDiffer = (a: number, b: number): boolean => !sameTextSize(a, b);
const boxesDiffer = (a: Box | undefined, b: Box | undefined): boolean => !a || !b || !sameBox(a, b);

/** How a card differs from the same card in the scene before, in pixels: "is 12.0 px shorter and stands 6.0 px higher". */
function difference(now: Box, was: Box, [be, stand]: ['is', 'stands'] | ['are', 'stand']): string {
  const sizes = [
    ...(differ(now.h, was.h) ? [`${px(Math.abs(now.h - was.h))} px ${now.h > was.h ? 'taller' : 'shorter'}`] : []),
    ...(differ(now.w, was.w) ? [`${px(Math.abs(now.w - was.w))} px ${now.w > was.w ? 'wider' : 'narrower'}`] : []),
  ];
  // A card stands where its top edge is: one that only grew downwards has not moved.
  const down = now.cy - now.h / 2 - (was.cy - was.h / 2);
  const across = now.cx - was.cx;
  const places = [
    ...(differ(down, 0) ? [`${px(Math.abs(down))} px ${down < 0 ? 'higher' : 'lower'}`] : []),
    ...(differ(across, 0) ? [`${px(Math.abs(across))} px further ${across < 0 ? 'left' : 'right'}`] : []),
  ];
  return [...(sizes.length > 0 ? [`${be} ${sizes.join(' and ')}`] : []), ...(places.length > 0 ? [`${stand} ${places.join(' and ')}`] : [])].join(' and ');
}

/**
 * How the cards of a scene differ from the same cards in the scene before: all of
 * them, when they all differ alike, or else the first that differs. Null when none does.
 */
function cardsMoved(cards: ReadonlyArray<{name: string; now: Box; was: Box}>, all: string): string | null {
  const moved = cards.filter((card) => boxesDiffer(card.now, card.was));
  const alike = moved.map((card) => difference(card.now, card.was, ['are', 'stand']));
  if (moved.length === 0) return null;
  if (moved.length === cards.length && alike.every((text) => text === alike[0])) return `${all} ${alike[0]} than before`;
  return `${moved[0]!.name} ${difference(moved[0]!.now, moved[0]!.was, ['is', 'stands'])} than before`;
}

/**
 * What keeps two scenes with the same boxes from being one picture, in numbers,
 * and what the author can do about it when that is known. Null when nothing can
 * be done: a scene that stores more rows than the scene before needs room for
 * them that the scene before did not keep.
 */
function whyRebuilt(before: AnyResolvedVisual, visual: AnyResolvedVisual, stage: Rect): Reason | null {
  switch (visual.type) {
    case 'agenda':
    case 'recap':
    case 'code':
      // The same listing always carries on (carry.ts), and cards never do.
      return null;
    case 'diagram':
      return before.type === 'diagram' ? whyDiagramRebuilt(before, visual, stage) : null;
    case 'sequence': {
      if (before.type !== 'sequence') return null;
      const first = layoutSequence(before, stage);
      const second = layoutSequence(visual, stage);
      const renamed = visual.actors.find((actor, index) => actor.label !== before.actors[index]!.label);
      const counts = visual.messages.length === before.messages.length ? null : `it has ${plural(visual.messages.length, 'message')} and the scene before ${before.messages.length}`;
      const cause = renamed ? `the actor ${quote(renamed.id)} is called ${quote(renamed.label)} here and ${quote(before.actors[visual.actors.indexOf(renamed)]!.label)} before` : counts;
      // Actor cards give up size as messages are added: with how many would this scene still be the picture before it?
      const carrying = Array.from({length: MAX_MESSAGES}, (_, index) => index + 1).filter((count) =>
        samePicture(before, {...visual, messages: Array.from({length: count}, (_, index) => visual.messages[index % visual.messages.length]!)}, stage),
      );
      const fix = renamed ? 'Give the actors the same labels in both scenes' : carrying.length > 0 ? `The actors stay as they are when this scene has ${spanOf(carrying)} messages` : null;
      const because = cause ? `, because ${cause}` : '';
      if (sizesDiffer(first.labelSize, second.labelSize)) return {why: `its actor labels are drawn at ${px(second.labelSize)} px and those before at ${px(first.labelSize)} px${because}`, fix};
      const moved = cardsMoved(
        visual.actors.map((actor) => ({name: `the card of the actor ${quote(actor.id)}`, now: second.boxes[actor.id]!, was: first.boxes[actor.id]!})),
        'its actor cards',
      );
      if (moved) return {why: `${moved}${because}`, fix};
      return {why: `the icons of its actors are drawn at ${px(second.cardScale * 100)}% of their full size and those before at ${px(first.cardScale * 100)}%${because}`, fix};
    }
    case 'ring': {
      if (before.type !== 'ring') return null;
      const first = layoutRing(before, stage);
      const second = layoutRing(visual, stage);
      if (sizesDiffer(first.labelSize, second.labelSize)) {
        return {why: `its node labels are drawn at ${px(second.labelSize)} px and those before at ${px(first.labelSize)} px`, fix: 'Give the ring nodes the same labels in both scenes'};
      }
      if (differ(first.radius, second.radius) || differ(first.centre.x, second.centre.x) || differ(first.centre.y, second.centre.y)) {
        return {why: `its ring is drawn ${px(Math.abs(second.radius - first.radius))} px ${second.radius < first.radius ? 'smaller' : 'larger'} or in another place than before`, fix: null};
      }
      // A key's label goes where there is room, clear of the cards, of the other labels and of the badge of a node
      // that joins. So the keys both scenes have can be drawn somewhere else although they are declared the same.
      const shared = Object.keys(first.keys).filter((id) => second.keys[id] !== undefined);
      const shift = (id: string): number => Math.hypot(second.keys[id]!.pill.cx - first.keys[id]!.pill.cx, second.keys[id]!.pill.cy - first.keys[id]!.pill.cy);
      const keyMoved = (id: string): boolean =>
        !sameBox(first.keys[id]!.pill, second.keys[id]!.pill) || differ(first.keys[id]!.dot.x, second.keys[id]!.dot.x) || differ(first.keys[id]!.dot.y, second.keys[id]!.dot.y);
      const moved = shared.filter(keyMoved);
      const resized = shared.length > 0 && sizesDiffer(first.keyFontSize, second.keyFontSize);
      if (moved.length > 0 || resized) {
        const furthest = moved.reduce<string | null>((best, id) => (best === null || shift(id) > shift(best) ? id : best), null);
        const sizes = `key labels are drawn at ${px(second.keyFontSize)} px instead of ${px(first.keyFontSize)}`;
        const detail = furthest === null ? sizes : `the label of the key ${quote(furthest)} is drawn ${px(shift(furthest))} px from where it was${resized ? `, and ${sizes}` : ''}`;
        return {
          why: `key labels make room for one another and for the cards around them, and in this scene they are placed differently: ${detail}`,
          fix: 'Declare the same keys, with the same labels and positions, in both scenes: a key stays out of sight until a place step puts it on the ring',
        };
      }
      const node = visual.nodes.find((entry) => boxesDiffer(first.nodes[entry.id], second.nodes[entry.id]));
      return node ? {why: `the node ${quote(node.id)} ${difference(second.nodes[node.id]!, first.nodes[node.id]!, ['is', 'stands'])} than before`, fix: null} : null;
    }
    case 'log': {
      if (before.type !== 'log') return null;
      const first = layoutLog(before, stage);
      const second = layoutLog(visual, stage);
      if (first.capacity !== second.capacity) {
        return {why: `it has ${second.capacity} cells in each lane and the scene before ${first.capacity}`, fix: 'Give both scenes the same capacity'};
      }
      if (sizesDiffer(first.labelSize, second.labelSize)) {
        return {why: `its lane labels are drawn at ${px(second.labelSize)} px and those before at ${px(first.labelSize)} px`, fix: 'Give the lanes the same labels in both scenes'};
      }
      // A reader's pointer under the cells and a commit marker above them take room from every lane.
      const has = (v: ResolvedLog, what: 'read' | 'commit'): boolean => v.steps.some((step) => step.do === what);
      const markers = ['read', 'commit'] as const;
      // The first of either needs room that the scene before did not keep: nothing to be done.
      if (markers.some((what) => has(visual, what) && !has(before, what))) return null;
      const dropped = markers.find((what) => has(before, what) && !has(visual, what));
      const cause = dropped ? `, because the scene before keeps room for the marker of its ${dropped} step and this one has no such step` : '';
      const fix = dropped ? `Repeat the ${dropped} step in this scene, at "@start": its marker then stays where it was` : null;
      if (differ(first.cell.width, second.cell.width) || differ(first.cell.height, second.cell.height) || differ(first.cell.left, second.cell.left)) {
        return {
          why: `its cells are ${px(second.cell.width)} px wide and ${px(second.cell.height)} px tall from x ${px(second.cell.left)}, and those before ${px(first.cell.width)} px wide and ${px(first.cell.height)} px tall from x ${px(first.cell.left)}${cause}`,
          fix,
        };
      }
      const moved = cardsMoved(
        visual.lanes.map((lane, index) => ({name: `the block of its lane ${quote(lane.id)}`, now: second.cards[index]!, was: first.cards[index]!})),
        'its lane blocks',
      );
      if (moved) return {why: `${moved}${cause}`, fix};
      if (sizesDiffer(first.entryFont, second.entryFont)) {
        const longest = (v: ResolvedLog): number => v.steps.reduce((most, step) => (step.do === 'append' ? Math.max(most, Array.from(step.text).length) : most), 1);
        return {
          why: `its entries are drawn at ${px(second.entryFont)} px and those before at ${px(first.entryFont)} px, because its longest entry has ${plural(longest(visual), 'character')} and the longest before ${longest(before)}`,
          fix: 'Keep the longest entry the same length in both scenes',
        };
      }
      return null;
    }
  }
}

function whyDiagramRebuilt(before: ResolvedDiagram, visual: ResolvedDiagram, stage: Rect): Reason | null {
  const first = layoutDiagram(before, stage);
  const second = layoutDiagram(visual, stage);

  // Room for stored rows moves every box. A circle keeps none.
  if (visual.layout !== 'circle') {
    const kept = storedRoom(before);
    const needed = storedRoom(visual);
    if (needed.under.count > kept.under.count || needed.between.count > kept.between.count) return null;
    for (const where of ['under', 'between'] as const) {
      const was = kept[where];
      const now = needed[where];
      if (now.count === was.count || was.id === null) continue;
      const place = where === 'under' ? 'under its last row' : 'between its rows';
      return {
        why: `the scene before keeps room for ${plural(was.count, 'stored row')} ${place}, for ${quote(was.id)}, and this one for ${now.count === 0 ? 'none' : now.count}, which moves every box`,
        fix: `Store ${was.count === 1 ? 'that row' : `those ${was.count} rows`} under ${quote(was.id)} again in this scene, at "@start"`,
      };
    }
  }

  // With the same room for stored rows, a box only changes size when its text needs another height.
  const resized = visual.nodes.find((node) => boxesDiffer(first.boxes[node.id], second.boxes[node.id]));
  if (resized) {
    const was = first.boxes[resized.id]!;
    const now = second.boxes[resized.id]!;
    const [taller, layout, scene] = now.h > was.h ? [visual, second, 'this scene'] : [before, first, 'the scene before'];
    // The text that needs the most height in the row that grew, measured as the layout measures it.
    const row = visual.rows.find((ids) => ids.includes(resized.id)) ?? [resized.id];
    const texts = nodeTexts(taller).filter(({id}) => layout.boxes[id]);
    const labelMax = sharedLabelSize(texts.map(({id, label, sub}) => ({label, sub, width: layout.boxes[id]!.w})));
    const tallest = texts
      .filter(({id}) => row.includes(id))
      .map((text) => ({...text, fitted: fitCardText(text.label, layout.boxes[text.id]!.w, text.sub, {labelMax})}))
      .reduce((a, b) => (a.fitted.height >= b.fitted.height ? a : b));
    const sizes = `${quote(resized.id)} is ${px(now.h)} px tall and was ${px(was.h)}`;
    if (tallest.sub) {
      return {
        why: `its boxes are not the size of those before (${sizes}), because ${quote(tallest.id)} has the second line ${quote(tallest.sub)} in ${scene}`,
        fix: `Give ${quote(tallest.id)} that second line in both scenes, or in neither`,
      };
    }
    if (tallest.fitted.label.lines.length > 1) {
      return {
        why: `its boxes are not the size of those before (${sizes}), because the label ${quote(tallest.label)} takes two lines in ${scene}`,
        fix: 'Use that label in both scenes, or shorten it until it fits on one line',
      };
    }
    return {why: `its boxes are not the size of those before (${sizes})`, fix: null};
  }

  if (sizesDiffer(first.labelSize, second.labelSize)) {
    const [smaller, layout, scene] = second.labelSize < first.labelSize ? [visual, second, 'this scene'] : [before, first, 'the scene before'];
    return {
      why: `its labels are drawn at ${px(second.labelSize)} px and those before at ${px(first.labelSize)} px, because the label ${quote(tightestLabel(smaller, layout).label)} in ${scene} has the least room of all`,
      fix: 'Use that label in both scenes, or shorten it until the size is the same',
    };
  }
  if (!sameIcons(first.scale, second.scale)) {
    return {why: `its icons are drawn at ${px(second.scale * 100)}% of their full size and those before at ${px(first.scale * 100)}%`, fix: null};
  }
  return null;
}
