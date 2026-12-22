/**
 * The case note of a 3-minute Short, as every design shares it: where the sticky note goes and how large its words
 * are written (`caseNoteLayout`), when each part of it is written (`casePlan`, `caseNoteAt`), and how far the picture
 * steps back to make room for it (`caseZoomAt`). A design only draws what it is handed (`CaseNote` in
 * src/video/design/types.ts); it never moves, resizes or retimes it, so what the layout checks test is what is drawn.
 *
 * What goes on the note, and when each word is said, comes from the resolver (`CaseNote` in src/core/resolve.ts):
 * the hook's question, the same question asked back by the why scene and grown into the recap's prescription, and the
 * next case. The note sits at the top of the stage, inside it: in a lesson, which draws a Short's stage and the strip
 * under it and nothing above, it is drawn the same. It never covers the picture: while it is on the board, the whole
 * picture (everything the scenes draw, the strip under the stage included) steps back just far enough for the top of
 * what the scenes draw to clear its foot, and no further: moved down into the strip under the stage when nothing is
 * written there, and scaled down about the middle of the strip's foot only as far as it must, stop by stop as a
 * prescription grows (`casePlan`). The picture steps back before a note comes or grows and forward after it has
 * gone, so nothing is drawn over anything at any frame, and nothing below the foot of the strip.
 *
 * Every text is measured as the wider of the label font and the board's handwriting (`measured`), so that a design
 * writing in either fits the room. Pure: no React, no clock.
 */
import {isBigWord} from '../../core/build';
import type {AnyResolvedScene, CaseNote, SubscribeWindow} from '../../core/resolve';
import type {ColorName} from '../../core/storyboard';
import {RX_LINES_MOST} from '../../core/written';
import {easeInOut, easeOut, ramp} from '../kit/anim';
import type {Box} from '../kit/geometry';
import {textWidth} from '../kit/text';
import {DATA_ROW_OFFSET, DATA_ROW_PITCH, MAX_DATA_ROWS, layoutDiagram, nearNoteBox, storedRows} from '../scenes/diagram/layout';
import {STAGE_WITH_CAST, STRIP_REACH, TYPE, calloutCentre, type Rect} from '../theme';
import {subscribeBox} from './Subscribe';

/** The stamp over the next case's question, and the mark that heads a prescription. On-screen text: plain Latin. */
export const NEXT_CASE = 'NEXT CASE';
export const RX = 'Rx';

/** The largest and smallest a question is written, in px: as the hook asks it ("headline"), and as it is asked back. */
export const QUESTION_SIZE = {headline: {most: 76, oneLine: 58}, asked: {most: 50, oneLine: 40}, least: 34} as const;
/** The largest and smallest a line of the prescription is written. */
export const RX_LINE_SIZE = {most: 36, least: TYPE.small} as const;
export {RX_LINES_MOST};

/** How far apart the lines of a question are, and those of a prescription, in em. */
const LEADING = 1.14;
const RX_PITCH = 1.42;
/** Room inside the paper round what is written on it, and between the paper and the edges of the stage. */
const PAD = {x: 30, y: 16};
const SIDE = 14;
/** From the top of the stage to the top of the paper. */
const TOP = 16;
/**
 * Room kept round the paper for how it lands and leaves and for its tilt (`caseNoteReach`): what the layout checks
 * test against is the paper and this room.
 */
export const NOTE_ROOM = {side: 12, top: 14, bottom: 10} as const;
/** Clean board between the note's room and the top of the picture stepped back under it. */
export const CLEAR = 14;
/** How far above its boxes a picture can draw: the ring of a pulse, a badge on a corner. */
const ABOVE_BOXES = 44;
/** How far under its boxes a picture can draw: the ring of a pulse, a mark on a corner. */
const BELOW_BOXES = 44;
/** How far above the stage anything else of a scene can reach: a note about a box at the top (up to the header). */
const ABOVE_STAGE = 44;

/** A tick, as wide and as tall as this share of the line it closes. */
const TICK = 0.95;
/** The stamp: its size, and the room round its letters. */
const STAMP = {size: TYPE.small, padX: 14, padY: 8, gap: 10} as const;
/** The mark that heads a prescription, as a share of its lines' size, and the room after it. */
const RX_MARK = 1.75;
const RX_MARK_GAP = 16;
/** The signature, as a share of the lines' size, and the most of the paper's width it may take. */
const SIGNATURE = 1.15;
const SIGNATURE_SHARE = 0.62;
/** The rule under the question, and the room above and below it. */
const RULE_GAP = 12;

/** The width of a text written at `size`: the wider of the label font and the board's handwriting. */
export const measured = (text: string, size: number): number => Math.max(textWidth(text, size, 'heavy'), textWidth(text, size, 'shantell'));

/** A word of a question as the layout places it: its place in the question, and where it starts on its line. `key`: one of the words held in the accent colour. */
export type PlacedWord = {text: string; index: number; x: number; width: number; key?: true};
/** A line of words, its left end, the middle of its line and its width, all in px of the frame. */
export type PlacedLine = {words: PlacedWord[]; x: number; cy: number; width: number};

export type CaseNoteLayout = {
  /** The paper with the question alone, and grown with its prescription (when it has one). */
  paper: Rect;
  grown: Rect | null;
  /** The stamp of a next case, above the question. */
  stamp: {text: string; box: Box; size: number} | null;
  /** The question: its size, its lines, and where its tick goes (a question asked back is ticked at the recap). */
  question: {size: number; lines: PlacedLine[]; tick: Box | null};
  /** The prescription: the rule under the question, its mark, its lines each with its tick, and the signature. */
  rx: {
    rule: {x0: number; x1: number; y: number};
    mark: {box: Box; size: number};
    size: number;
    /** Each line: what it says, the colour of the note it is (the ink of the paper when none), where it starts, the middle of its line, its width, and its tick. */
    lines: Array<{text: string; color?: ColorName; x: number; cy: number; width: number; tick: Box}>;
    signature: {text: string; box: Box; size: number} | null;
    /**
     * How tall the paper is as it grows, a stop at a time: with the question alone, then with the rule, the mark and
     * the first line, with each line after it, and with the signature. The last is the height of `grown`.
     */
    stops: number[];
  } | null;
};

/** The two ways a question can be broken: whole on one line, or in two lines whose longer one is as short as it can be. */
function breakQuestion(words: readonly string[]): string[][] {
  if (words.length < 2) return [words.slice()];
  let best: string[][] = [words.slice()];
  let longest = Infinity;
  for (let at = 1; at < words.length; at++) {
    const lines = [words.slice(0, at), words.slice(at)];
    const widest = Math.max(...lines.map((line) => measured(line.join(' '), 1)));
    if (widest < longest) {
      longest = widest;
      best = lines;
    }
  }
  return best;
}

/** Where each word of a line written at `size` starts, the line's left end at `x`. */
const placeWords = (words: ReadonlyArray<{text: string; index: number}>, x: number, size: number): PlacedWord[] =>
  words.map((word, k) => ({...word, x: x + (k === 0 ? 0 : measured(`${words.slice(0, k).map((w) => w.text).join(' ')} `, size)), width: measured(word.text, size)}));

/**
 * Where a case note goes on `stage`, and how large everything on it is written: the paper centred at the top of the
 * stage, as wide as its widest line and never wider than the stage leaves it; a question on one line when it fits
 * at its size's `oneLine` or more, otherwise on two; and for a question asked back that grows into a prescription,
 * the paper as wide from the first as it will be grown, so that nothing on it moves when it grows. `signature` is the
 * doctor's name the prescription is signed with, if it is signed.
 */
export function caseNoteLayout(note: Pick<CaseNote, 'kind' | 'size' | 'words' | 'rx'>, stage: Rect, signature: string | null = null): CaseNoteLayout {
  const most = stage.width - 2 * SIDE - 2 * PAD.x;
  const size = QUESTION_SIZE[note.size];
  const ticked = note.kind === 'question' && note.rx !== undefined;
  const words = note.words.map((word) => word.text);
  // A question that is ticked keeps room for its tick at the end of its last line.
  const room = (lineSize: number): number => most - (ticked ? TICK * lineSize + 10 : 0);
  const whole = words.join(' ');
  const oneLine = words.length === 0 ? size.most : Math.min(size.most, Math.floor(room(size.oneLine) / Math.max(1e-6, measured(whole, 1))));
  const lines = words.length === 0 ? [] : oneLine >= size.oneLine ? [words.slice()] : breakQuestion(words);
  let questionSize = lines.length <= 1 ? Math.min(size.most, oneLine) : size.most;
  if (lines.length > 1) {
    const widest = Math.max(...lines.map((line) => measured(line.join(' '), 1)));
    questionSize = Math.min(size.most, Math.floor(room(size.most) / widest));
  }
  questionSize = Math.max(1, questionSize);
  const lineWidths = lines.map((line) => measured(line.join(' '), questionSize));
  const tickWidth = ticked ? TICK * questionSize + 10 : 0;
  const questionWidth = Math.max(0, ...lineWidths.map((width, i) => width + (i === lineWidths.length - 1 ? tickWidth : 0)));

  // The prescription: its lines at one size, the largest at which the longest fits beside the mark and its tick.
  const rxLines = note.kind === 'question' && note.rx ? note.rx.lines.slice(0, RX_LINES_MOST) : [];
  let rxSize: number = RX_LINE_SIZE.most;
  let rxWidth = 0;
  if (rxLines.length > 0) {
    const column = (s: number): number => measured(RX, RX_MARK * s) + RX_MARK_GAP + TICK * s + 10;
    const widest = Math.max(...rxLines.map((line) => measured(line.text, 1)));
    // As large as fits: the mark, a tick and the line, side by side.
    rxSize = RX_LINE_SIZE.most;
    while (rxSize > 1 && column(rxSize) + widest * rxSize > most) rxSize -= 1;
    rxWidth = column(rxSize) + widest * rxSize;
    if (signature) rxWidth = Math.max(rxWidth, Math.min(most, measured(signature, SIGNATURE * rxSize) / SIGNATURE_SHARE));
  }
  const stampWidth = note.kind === 'next' ? measured(NEXT_CASE, STAMP.size) + 2 * STAMP.padX : 0;
  const inner = Math.min(most, Math.max(questionWidth, rxWidth, stampWidth));
  const width = inner + 2 * PAD.x;
  const x = stage.x + (stage.width - width) / 2;
  const top = stage.y + TOP;
  const left = x + PAD.x;

  let y = top + PAD.y;
  let stamp: CaseNoteLayout['stamp'] = null;
  if (note.kind === 'next') {
    const h = STAMP.size * 1.25 + 2 * STAMP.padY;
    stamp = {text: NEXT_CASE, box: {cx: left + stampWidth / 2, cy: y + h / 2, w: stampWidth, h}, size: STAMP.size};
    y += h + STAMP.gap;
  }
  const pitch = questionSize * LEADING;
  const placed: PlacedLine[] = lines.map((line, i) => {
    const width = lineWidths[i]!;
    // Each line centred on the paper; the last one with its tick after it.
    const lineLeft = left + (inner - width - (i === lines.length - 1 ? tickWidth : 0)) / 2;
    const first = lines.slice(0, i).reduce((count, l) => count + l.length, 0);
    const onLine = placeWords(line.map((text, k) => ({text, index: first + k})), lineLeft, questionSize);
    return {words: onLine.map((word) => (note.words[word.index]?.key ? {...word, key: true as const} : word)), x: lineLeft, cy: y + pitch * (i + 0.5), width};
  });
  y += pitch * lines.length;
  const lastLine = placed.at(-1);
  const tick = ticked && lastLine ? {cx: lastLine.x + lastLine.width + 10 + (TICK * questionSize) / 2, cy: lastLine.cy, w: TICK * questionSize, h: TICK * questionSize} : null;
  const paper: Rect = {x, y: top, width, height: y + PAD.y - top};

  let rx: CaseNoteLayout['rx'] = null;
  let grown: Rect | null = null;
  if (rxLines.length > 0) {
    const ruleY = y + RULE_GAP / 2;
    let ry = ruleY + RULE_GAP;
    const markSize = RX_MARK * rxSize;
    const markWidth = measured(RX, markSize);
    const linePitch = rxSize * RX_PITCH;
    const textLeft = left + markWidth + RX_MARK_GAP + TICK * rxSize + 10;
    const mark = {box: {cx: left + markWidth / 2, cy: ry + Math.max(markSize, linePitch) / 2, w: markWidth, h: markSize * 1.05}, size: markSize};
    const lines = rxLines.map((line, i) => {
      const cy = ry + linePitch * (i + 0.5);
      return {text: line.text, ...(line.color ? {color: line.color} : {}), x: textLeft, cy, width: measured(line.text, rxSize), tick: {cx: textLeft - 10 - (TICK * rxSize) / 2, cy, w: TICK * rxSize, h: TICK * rxSize}};
    });
    // The paper grows as far as what is written on it reaches: the mark is taller than a line.
    const reach = (rows: number): number => Math.max(ry + linePitch * rows, mark.box.cy + mark.box.h / 2) + PAD.y - top;
    const stops = [paper.height, ...rxLines.map((_, i) => reach(i + 1))];
    ry += linePitch * Math.max(rxLines.length, Math.ceil(markSize / linePitch));
    let signed: NonNullable<CaseNoteLayout['rx']>['signature'] = null;
    if (signature) {
      // Signed at the foot of the paper, at its right, no wider than its share of the paper.
      const signatureSize = Math.min(SIGNATURE * rxSize, Math.floor((SIGNATURE_SHARE * inner) / Math.max(1e-6, measured(signature, 1))));
      const w = measured(signature, signatureSize);
      const h = signatureSize * 1.3;
      signed = {text: signature, box: {cx: left + inner - w / 2, cy: ry + h / 2 + 2, w, h}, size: signatureSize};
      ry += h + 6;
    }
    grown = {x, y: top, width, height: Math.max(ry + PAD.y - top, stops.at(-1)!)};
    if (signed) stops.push(grown.height);
    rx = {rule: {x0: left, x1: left + inner, y: ruleY}, mark, size: rxSize, lines, signature: signed, stops};
  }
  return {paper, grown, stamp, question: {size: questionSize, lines: placed, tick}, rx};
}

/** The room the paper of a case note takes when it is `height` px tall, with the room round it for its landing, leaving and tilt. */
export const paperReach = (layout: Pick<CaseNoteLayout, 'paper'>, height: number): Rect => ({
  x: layout.paper.x - NOTE_ROOM.side,
  y: layout.paper.y - NOTE_ROOM.top,
  width: layout.paper.width + 2 * NOTE_ROOM.side,
  height: height + NOTE_ROOM.top + NOTE_ROOM.bottom,
});

/** The room a case note takes at its largest (grown when it grows), with the room round it for its landing, leaving and tilt. */
export const caseNoteReach = (layout: CaseNoteLayout): Rect => paperReach(layout, (layout.grown ?? layout.paper).height);

// ---------------------------------------------------------------------------
// When: frames of the video.
// ---------------------------------------------------------------------------

/** Frames a note takes to land, to leave, and the picture to step back or forward; and the paper to grow. */
export const CASE_FRAMES = {enter: 8, leave: 10, zoom: 12, grow: 9, lead: 4} as const;
/** How long the parts of a note take to be written, in frames. */
const WRITE = {perChar: 1, least: 4, most: 9} as const;
const LINE = {perChar: 0.7, least: 8, most: 16} as const;
const TICK_FRAMES = 6;
const RULE_FRAMES = 8;
const SIGN_FRAMES = 16;
/** How early, at most, the first word of a note on from the first frame is started on that frame. */
const FIRST_WORD_EARLY = 15;
/** How long a prescription stands still once it is written, signed and ticked: about two seconds, the moment to keep. */
export const RX_HOLD = 60;
/** Style 2: the least a complete prescription stands, when it would otherwise go before the next picture comes in. */
export const RX_LEAST_HELD = 24;
/** How long, at most, a prescription stays on into the next scene to stand still that long. */
export const RX_HOLD_MOST = 45;
/**
 * The longest stretch between two notes, with no note or a smaller one, in which the picture does not step forward:
 * it goes straight from one step back to the other instead of forward and back again, which would look like a jolt.
 */
const DIP_MOST = 2 * CASE_FRAMES.zoom + 18;

const writeFrames = (text: string, pace: {perChar: number; least: number; most: number}): number => Math.max(pace.least, Math.min(pace.most, Math.round(Array.from(text).length * pace.perChar)));

/** A note on the board, with every part of it timed: when it lands and leaves, and when each part is written. */
export type PlannedNote = {
  note: CaseNote;
  layout: CaseNoteLayout;
  /** It starts to land at `enter` (whole on frame 0 when it is on from the first frame) and to leave at `leave`. */
  enter: number;
  leave: number;
  words: Array<{start: number; frames: number}>;
  /** For a note written whole: when the highlighter is pulled under each word, as the voice says it. */
  marks?: Array<{start: number; frames: number}>;
  /**
   * The prescription: when the paper starts to grow, the rule and its mark, each line and its tick, the signature, and
   * the question's tick; when the paper grows to each of its stops after the first (`CaseNoteLayout.rx.stops`); and
   * `still`, the frame from which all of it is written and it stands still until it leaves.
   */
  rx: {grow: number; rule: number; lines: Array<{start: number; frames: number; tick: number}>; signature: number | null; tick: number; grows: number[]; still: number} | null;
};

/** How the picture is stepped back at a frame: scaled by `scale` about the plan's `origin`, then moved down `drop` px. */
export type CaseZoom = {scale: number; drop: number};
/** The picture as it is drawn when no note needs room. */
export const NO_ZOOM: CaseZoom = {scale: 1, drop: 0};

/** The plan of a video's case notes: each note timed, and how far the picture is stepped back at each frame. */
export type CasePlan = {
  notes: PlannedNote[];
  /**
   * How the picture is stepped back over stretches of frames: from `from` until the next one, scaled and moved down
   * (`CaseZoom`) to keep the top of what the scenes draw at `room` or lower, the foot of the room a note takes with
   * the board kept clean under it (-Infinity where no note needs any). Eased between (`caseZoomAt`).
   */
  levels: Array<{from: number; room: number} & CaseZoom>;
  /** The point the picture is scaled about: the middle of the foot of the strip under the stage, the lowest it may reach. */
  origin: {x: number; y: number};
  /**
   * The stretches of frames over which the picture is dimmed under a prescription instead of stepped back for it
   * (`dimsPrescription`): from the frame the paper starts to grow to the frame it is gone. Empty on a stage tall enough
   * to step back. Eased in before and out after (`caseDimAt`).
   */
  dims: Array<{from: number; to: number}>;
  /** Style 2: the line the closing card keeps under, so that the next case's note stays on above it. */
  cardBelow?: number;
};

/**
 * How far the picture is dimmed while a prescription is on, on a stage too short to step back for it: drawn at this
 * opacity, so the grown paper is read over it and what is under it is plainly not the point.
 */
export const RX_DIM = 0.18;
/** Style 2 dims it less: what acts the recap under the paper (messages, a drop, a plug) has to be seen on a phone. */
export const RX_DIM_STYLE2 = 0.5;

/**
 * Whether the picture is dimmed under a prescription instead of stepped back for it: on the short stage of a video that
 * draws the cast (656 px), stepping back far enough for a grown prescription leaves the picture too small to read, and
 * it is the prescription that is being read. On a taller stage it steps back as usual.
 */
export const dimsPrescription = (stage: Rect): boolean => stage.height <= STAGE_WITH_CAST.height;

/** The point the picture steps back towards: the middle of the foot of the strip under the stage. */
export const zoomOrigin = (stage: Rect): {x: number; y: number} => ({x: stage.x + stage.width / 2, y: calloutCentre(stage).y + STRIP_REACH});

/** Where a height `y` of the picture, in px of the frame, is drawn when it is stepped back as `zoom` says. */
export const zoomedY = (plan: Pick<CasePlan, 'origin'>, zoom: CaseZoom, y: number): number => plan.origin.y + (y - plan.origin.y) * zoom.scale + zoom.drop;

/**
 * How high a scene draws, in px of the frame: the top of its highest box, less what can be drawn above a box (a
 * pulse's ring, a badge), or of a note about a box, or of a group's frame; for a picture of another kind, the top of
 * the stage less what can reach above it.
 */
export function sceneTop(scene: Pick<AnyResolvedScene, 'visual'>, stage: Rect): number {
  const {visual} = scene;
  if (visual.type !== 'diagram') return stage.y - ABOVE_STAGE;
  const layout = layoutDiagram(visual, stage);
  const tops = [
    ...Object.values(layout.boxes).map((box) => box.cy - box.h / 2 - ABOVE_BOXES),
    ...layout.groups.map((group) => group.box.cy - group.box.h / 2),
    ...visual.steps.flatMap((step) => {
      if (step.do !== 'note' || step.near === undefined) return [];
      const anchor = layout.boxes[step.near];
      if (!anchor) return [];
      const box = nearNoteBox(step, anchor, stage);
      return [box.cy - box.h / 2];
    }),
  ];
  return Math.min(stage.y + stage.height, ...tops);
}

/**
 * How low a scene draws on its stage, in px of the frame, its notes in the strip under the stage left out: the foot
 * of the stage, or lower where a box reaches near it, with what can be drawn under a box (a pulse's ring, a mark),
 * the rows of data stored under it, and a group's frame. A picture of another kind may fill its strip too: the foot of
 * the strip. Never lower than that foot.
 */
export function sceneBottom(scene: Pick<AnyResolvedScene, 'visual'>, stage: Rect): number {
  const {visual} = scene;
  const floor = zoomOrigin(stage).y;
  if (visual.type !== 'diagram') return floor;
  const layout = layoutDiagram(visual, stage);
  const stored = storedRows(visual);
  const bottoms = [
    stage.y + stage.height,
    ...Object.entries(layout.boxes).map(([id, box]) => box.cy + box.h / 2 + Math.max(BELOW_BOXES, DATA_ROW_OFFSET + Math.min(stored.get(id) ?? 0, MAX_DATA_ROWS) * DATA_ROW_PITCH)),
    ...layout.groups.map((group) => group.box.cy + group.box.h / 2),
  ];
  return Math.min(floor, Math.max(...bottoms));
}

/** The first frame of the video at which a scene writes a note in the strip under the stage: Infinity when it writes none there. */
export function stripNotesFrom(scene: Pick<AnyResolvedScene, 'visual' | 'from'>): number {
  const {visual} = scene;
  if (!('steps' in visual)) return Infinity;
  const frames = (visual.steps as ReadonlyArray<{do: string; near?: string; big?: boolean; frame: number}>).flatMap((step) => (step.do === 'note' && step.near === undefined && !isBigWord(step) ? [scene.from + step.frame] : []));
  return Math.min(Infinity, ...frames);
}

/**
 * The scenes whose notes in the strip a case note writes instead, so that they write nothing in the strip: the
 * recap, whose notes are the lines of its prescription, and the next scene, whose note is the next case. As indexes
 * into `scenes`.
 */
export function stripsWritten(notes: ReadonlyArray<Pick<PlannedNote, 'note'>>, scenes: readonly AnyResolvedScene[]): Set<number> {
  const at = (frame: number): number => scenes.findIndex((scene) => scene.from <= frame && frame < scene.from + scene.durationInFrames);
  return new Set(notes.flatMap(({note}) => (note.kind === 'next' ? [at(note.from)] : note.rx ? [at(note.rx.from)] : [])).filter((index) => index >= 0));
}

/**
 * How the picture of scenes drawing from `top` down to `bottom` is stepped back to keep its top at `room` or lower,
 * its foot never lower than the foot of the strip under the stage: moved down as far as it needs while it fits as it
 * is, and else scaled down just enough to fit between the two, its top at `room` and its foot on the foot of the strip.
 * A picture that fills its strip is so only scaled, about the foot of the strip.
 */
export function stepBack(room: number, top: number, bottom: number, stage: Rect): CaseZoom {
  const floor = zoomOrigin(stage).y;
  const foot = Math.min(floor, Math.max(top, bottom));
  const space = floor - room;
  if (foot - top <= space) return {scale: 1, drop: Math.max(0, room - top)};
  const scale = Math.max(0.05, space / Math.max(1, foot - top));
  return {scale, drop: (floor - foot) * scale};
}

/** The scenes on screen at some frame from `from` to `to`, a dissolve's worth either side. */
const scenesOn = (scenes: readonly AnyResolvedScene[], from: number, to: number): AnyResolvedScene[] => scenes.filter((scene) => scene.from < to + 12 && scene.from + scene.durationInFrames + 12 > from);

/**
 * When each of a video's case notes lands, is written and leaves, and how far the picture steps back for it. A note
 * lands a little before its first word is said (on the first frame, whole, when that is where it is put on), never
 * before the note before it has gone and the picture has had time to move; it leaves when its time is up. A
 * prescription stays on through the recap and stands still for about two seconds once it is complete (`RX_HOLD`),
 * into the next scene when it is completed late, by `RX_HOLD_MOST` frames at most, and never once the next case needs
 * the room. The next case stays to the end of the video, unless the outro's subscribe card would cover it on this
 * stage, when it goes as the card comes.
 *
 * The picture makes room for each note as it is, stop by stop as a prescription grows: before the paper lands or
 * grows to a stop, the picture has stepped back as far as that stop asks; once the paper is gone, it steps forward.
 * It is first moved down into the strip under the stage when nothing is written there, and only scaled down, about
 * the middle of the strip's foot, as far as it still has to be to fit under the note.
 */
export function casePlan(
  props: {scenes: readonly AnyResolvedScene[]; caseNotes?: readonly CaseNote[] | undefined; subscribe?: readonly SubscribeWindow[] | undefined; brand: {signature?: string | undefined}; durationInFrames?: number | undefined; style?: 2 | undefined},
  stage: Rect,
): CasePlan {
  const notes = props.caseNotes ?? [];
  const signature = props.brand.signature ?? null;
  const {enter: ENTER, leave: LEAVE, zoom: ZOOM, grow: GROW, lead: LEAD} = CASE_FRAMES;
  const end = props.durationInFrames ?? Infinity;
  const layouts = notes.map((note) => caseNoteLayout(note, stage, note.rx ? signature : null));
  // Where each would land on its own: a little before its first word.
  const wanted = notes.map((note) => (note.from === 0 ? 0 : Math.max(note.from, (note.words[0]?.frame ?? note.from) - ENTER - LEAD)));
  const card = (props.subscribe ?? []).find((window) => window.size === 'full');
  const style2 = props.style === 2;
  let cardBelow: number | undefined;
  const planned: PlannedNote[] = [];
  notes.forEach((note, i) => {
    const before = planned[i - 1];
    const enter = before ? Math.max(wanted[i]!, before.leave + LEAVE + ZOOM) : wanted[i]!;
    const ready = enter === 0 ? 0 : enter + ENTER - 2;
    // A note on from the first frame has its first word half written on that frame, when it is said in the first half
    // second: the first frame of the video is never a blank note, and the marker is already moving. A note written
    // whole has every word on it as it lands, and the highlighter marks each as the voice says it.
    const words = note.words.map((word, k) => {
      const frames = writeFrames(word.text, WRITE);
      if (note.whole) return {start: enter - frames, frames};
      return {start: k === 0 && enter === 0 && word.frame <= FIRST_WORD_EARLY ? -Math.floor(frames / 2) : Math.max(ready, word.frame), frames};
    });
    const marks = note.whole ? note.words.map((word) => ({start: Math.max(ready, word.frame), frames: writeFrames(word.text, WRITE)})) : undefined;
    let leave = Math.max(enter + ENTER, note.to);
    let rx: PlannedNote['rx'] = null;
    if (note.rx && layouts[i]!.rx) {
      const grow = Math.max(note.rx.from, ready + 2);
      const rule = grow + GROW;
      const kept = note.rx.lines.slice(0, RX_LINES_MOST);
      let last = rule + 2;
      const lines = kept.map((line) => {
        // In the order they are cued, never before the one before it has started.
        const start = Math.max(line.frame, last);
        last = start;
        const frames = writeFrames(line.text, LINE);
        return {start, frames, tick: start + frames};
      });
      // Signed as the last line is written, and the question ticked as the signature is.
      const written = Math.max(rule + RULE_FRAMES, ...lines.map((line) => line.start + line.frames));
      const signed = signature ? written : null;
      const tick = (signed ?? written) + 8;
      // The paper grows to the first line as the prescription starts, and to each other line, and the signature, just before it is written.
      const grows = [grow, ...lines.slice(1).map((line) => Math.max(grow, line.start - GROW)), ...(signed !== null ? [Math.max(grow, signed - GROW)] : [])];
      const still = Math.max(tick + TICK_FRAMES + 1, signed === null ? 0 : signed + SIGN_FRAMES, ...lines.map((line) => line.tick + TICK_FRAMES));
      rx = {grow, rule, lines, signature: signed, tick, grows, still};
      // It stands still about two seconds once it is complete, into the next scene if it has to, and has gone before the next note lands.
      const next = wanted[i + 1] ?? end;
      leave = Math.max(leave, Math.min(still + RX_HOLD, note.to + RX_HOLD_MOST, next - ZOOM - LEAVE));
      // In style 2 it has gone before the next picture comes in under it, unless it is only just complete by then.
      if (style2) leave = Math.max(enter + ENTER, still + RX_LEAST_HELD, Math.min(leave, note.to - LEAVE));
    }
    if (note.kind === 'next' && card) {
      const reach = caseNoteReach(layouts[i]!);
      const overlaps = (cover: Box): boolean => cover.cy - cover.h / 2 < reach.y + reach.height && cover.cy + cover.h / 2 > reach.y && cover.cx - cover.w / 2 < reach.x + reach.width && cover.cx + cover.w / 2 > reach.x;
      // In style 2 the card moves down under the note instead, when the stage has the room for both.
      const lowered = style2 ? subscribeBox('full', stage, reach.y + reach.height + 8) : null;
      if (lowered && !overlaps(lowered)) cardBelow = reach.y + reach.height + 8;
      const covered = overlaps(subscribeBox('full', stage, cardBelow));
      leave = covered ? Math.max(enter + ENTER, card.from - LEAVE) : Math.max(leave, props.durationInFrames ?? leave);
    }
    planned.push({note, layout: layouts[i]!, enter, leave, words, ...(marks ? {marks} : {}), rx});
  });

  // The room each note needs at the top of the stage while it is on: the foot of its paper's room and clean board
  // under it, as it lands, and stop by stop as it grows into a prescription, from the frame it starts to grow there.
  const needs: Array<{from: number; to: number; room: number}> = [];
  for (const each of planned) {
    const till = each.leave + LEAVE;
    const room = (height: number): number => each.layout.paper.y + height + NOTE_ROOM.bottom + CLEAR;
    const stops = each.layout.rx?.stops;
    // On a short stage the picture makes room for the question alone, and is dimmed under the prescription instead.
    if (!each.rx || !stops || dimsPrescription(stage)) {
      needs.push({from: each.enter, to: till, room: room(each.layout.paper.height)});
      continue;
    }
    const starts = [each.enter, ...each.rx.grows];
    starts.forEach((from, k) => needs.push({from, to: Math.max(from, k + 1 < starts.length ? starts[k + 1]! : till), room: room(stops[Math.min(k, stops.length - 1)]!)}));
  }
  // A step function: the most room any need asks for, over each stretch between two of their ends.
  const ends = [...new Set([0, ...needs.flatMap((need) => [need.from, need.to])])].sort((a, b) => a - b);
  let steps = ends.map((from) => ({from, room: Math.max(-Infinity, ...needs.filter((need) => need.from <= from && need.to > from).map((need) => need.room))}));
  const merged = (): Array<{from: number; room: number}> => steps.filter((step, i) => i === 0 || step.room !== steps[i - 1]!.room);
  steps = merged();
  // The picture never has two moves under way at once. Between two notes, or two stops, too close for it to step
  // forward and back again, it only moves from one to the other; and a room asked for less than a move after the room
  // before it, more then more again, or less then less again, is made in one move.
  for (let i = 1; i + 1 < steps.length; i++) {
    const [before, step, after] = [steps[i - 1]!, steps[i]!, steps[i + 1]!];
    if (step.room < before.room && step.room < after.room && after.from - step.from < DIP_MOST) step.room = Math.min(before.room, after.room);
  }
  steps = merged();
  for (let i = steps.length - 2; i >= 1; i--) {
    const [before, step, after] = [steps[i - 1]!, steps[i]!, steps[i + 1]!];
    if (before.room < step.room && step.room < after.room && after.from - step.from < ZOOM) step.room = after.room;
  }
  steps = merged();
  for (let i = 1; i + 1 < steps.length; i++) {
    const [before, step, after] = [steps[i - 1]!, steps[i]!, steps[i + 1]!];
    if (before.room > step.room && step.room > after.room && after.from - step.from < ZOOM) step.room = before.room;
  }
  steps = merged();

  // How far back each stretch steps the picture: as far as the scenes drawn in it, and in the moves into it and out of
  // it, ask for, from how high and how low they draw. The strip is not free while a scene writes in it, or a small
  // subscribe animation is drawn there: the picture then fills it.
  const written = stripsWritten(planned, props.scenes);
  const origin = zoomOrigin(stage);
  const levels: CasePlan['levels'] = steps.map((step, i) => {
    if (step.room === -Infinity) return {from: step.from, room: step.room, ...NO_ZOOM};
    const from = step.from - ZOOM;
    const to = (steps[i + 1]?.from ?? end) + ZOOM;
    const on = scenesOn(props.scenes, from, to);
    const asked = (props.subscribe ?? []).some((window) => window.size === 'small' && window.from < to + 12 && window.from + window.durationInFrames + 12 > from);
    const top = Math.min(stage.y + stage.height, ...on.map((scene) => sceneTop(scene, stage)));
    const bottom = Math.max(stage.y, ...on.map((scene) => (asked || (!written.has(props.scenes.indexOf(scene)) && stripNotesFrom(scene) < to + 12) ? origin.y : sceneBottom(scene, stage))));
    return {from: step.from, room: step.room, ...stepBack(step.room, top, bottom, stage)};
  });
  const dims = dimsPrescription(stage) ? planned.flatMap((each) => (each.rx ? [{from: each.rx.grow, to: each.leave + LEAVE}] : [])) : [];
  return {notes: planned, levels, origin, dims, ...(cardBelow === undefined ? {} : {cardBelow})};
}

/**
 * How far the picture is dimmed at `frame`, 0 (as drawn) to 1 (at `RX_DIM`): it dims over the `CASE_FRAMES.zoom`
 * frames before a prescription starts to grow, so the paper grows over a picture already dimmed, and comes back over
 * as many frames once the paper has gone.
 */
export function caseDimAt(plan: Pick<CasePlan, 'dims'>, frame: number): number {
  const ZOOM = CASE_FRAMES.zoom;
  return Math.max(0, ...plan.dims.map((dim) => Math.min(easeInOut(ramp(frame, dim.from - ZOOM, ZOOM)), 1 - easeInOut(ramp(frame, dim.to, ZOOM)))));
}

/** Part of the way from one step back to another. */
const between = (a: CaseZoom, b: CaseZoom, t: number): CaseZoom => ({scale: a.scale + (b.scale - a.scale) * t, drop: a.drop + (b.drop - a.drop) * t});

/**
 * How far the picture is stepped back at `frame` (`NO_ZOOM` when it is not). It moves to a stretch that asks for more
 * room over the `CASE_FRAMES.zoom` frames before that stretch starts, so that the room is there when the note lands or
 * grows, and to one that asks for less over the frames after it starts, once the note has shrunk or gone.
 */
export function caseZoomAt(plan: Pick<CasePlan, 'levels'>, frame: number): CaseZoom {
  const {levels} = plan;
  if (levels.length === 0) return NO_ZOOM;
  const ZOOM = CASE_FRAMES.zoom;
  let k = 0;
  while (k + 1 < levels.length && levels[k + 1]!.from <= frame) k++;
  const here = levels[k]!;
  let zoom: CaseZoom = {scale: here.scale, drop: here.drop};
  // Coming from a stretch that asked for more room: it moves once this one has started.
  const before = levels[k - 1];
  if (before && before.room > here.room) zoom = between(before, zoom, easeInOut(ramp(frame, here.from, ZOOM)));
  // Going to a stretch that asks for more: it moves before that one starts.
  const after = levels[k + 1];
  if (after && after.room > here.room) zoom = between(zoom, after, easeInOut(ramp(frame, after.from - ZOOM, ZOOM)));
  return zoom;
}

/** What a case note is at one frame: how far each part of it is, 0 to 1. Pure: a function of the plan and the frame. */
export type CaseNoteState = {
  /** How far it has landed, and how far it has left. */
  landed: number;
  gone: number;
  /** How far the paper has started to grow into a prescription, 0 to 1; and how tall it is now, in px. */
  grown: number;
  height: number;
  stamp: number;
  words: number[];
  /** On a note written whole: how far the highlighter has been pulled under each word. */
  marks?: number[];
  rule: number;
  mark: number;
  lines: Array<{text: number; tick: number}>;
  signature: number;
  tick: number;
};

/** How tall the paper of a planned note is at `frame`: it grows to each stop of its prescription over `CASE_FRAMES.grow` frames, easing out. */
function paperHeight(planned: PlannedNote, frame: number): number {
  const stops = planned.layout.rx?.stops;
  if (!stops || !planned.rx) return planned.layout.paper.height;
  return planned.rx.grows.reduce((height, at, k) => height + (stops[k + 1]! - stops[k]!) * easeOut(ramp(frame, at, CASE_FRAMES.grow)), stops[0]!);
}

/** The state of a planned note at `frame`, or null when it is not on the board. */
export function caseNoteAt(planned: PlannedNote, frame: number): CaseNoteState | null {
  const {enter: ENTER, leave: LEAVE, grow: GROW} = CASE_FRAMES;
  if (frame < planned.enter || frame >= planned.leave + LEAVE) return null;
  const landed = planned.enter === 0 ? 1 : easeOut(ramp(frame, planned.enter, ENTER));
  const gone = ramp(frame, planned.leave, LEAVE);
  const rx = planned.rx;
  return {
    landed,
    gone,
    grown: rx ? easeOut(ramp(frame, rx.grow, GROW)) : 0,
    height: paperHeight(planned, frame),
    stamp: planned.note.kind === 'next' ? landed : 0,
    words: planned.words.map((word) => ramp(frame, word.start, word.frames)),
    ...(planned.marks ? {marks: planned.marks.map((mark) => ramp(frame, mark.start, mark.frames))} : {}),
    rule: rx ? easeOut(ramp(frame, rx.rule, RULE_FRAMES)) : 0,
    mark: rx ? easeOut(ramp(frame, rx.rule + 2, RULE_FRAMES)) : 0,
    lines: rx ? rx.lines.map((line) => ({text: ramp(frame, line.start, line.frames), tick: easeOut(ramp(frame, line.tick, TICK_FRAMES))})) : [],
    signature: rx && rx.signature !== null ? ramp(frame, rx.signature, SIGN_FRAMES) : 0,
    tick: rx ? easeOut(ramp(frame, rx.tick, TICK_FRAMES + 1)) : 0,
  };
}
