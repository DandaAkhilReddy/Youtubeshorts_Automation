/**
 * What a design draws. A design is the drawing code behind a look: how a box is
 * built, what a line and a travelling message look like, how the header is set.
 *
 * It never decides where anything is or when anything happens. Every piece is
 * handed a place and a state that the shared layout and the scene's state
 * function worked out, and draws that. So one storyboard gives the same picture,
 * in step with the same voice, in every design, and what `validate` measured
 * holds in all of them.
 */
import type React from 'react';
import type {Language} from '../../core/languages';
import type {PhotoPlacement} from '../../core/photo';
import type {PhotoAmbient} from '../../core/storyboard';
import type {CaptionPage, SubscribeSize} from '../../core/resolve';
import type {Medium, NodeKind} from '../../core/storyboard';
import type {CaseNoteLayout, CaseNoteState} from '../chrome/caseNote';
import type {EndCardProps} from '../chrome/EndCard';
import type {HeaderProps} from '../chrome/Header';
import type {HookProps} from '../chrome/Hook';
import type {RailChapter, RailState} from '../chrome/rail';
import type {Entrance} from '../kit/entrance';
import type {Box, Curve, Point} from '../kit/geometry';
import type {Dial, MarkType} from '../scenes/diagram/state';
import type {CellState} from '../scenes/log/state';
import type {MessageGeometry} from '../scenes/sequence/layout';
import type {MessageState} from '../scenes/sequence/state';
import type {StepOrder} from '../scenes/order';
import type {Rect} from '../theme';

/** A box at one moment: its size and everything a storyboard can do to it, each strength from 0 to 1. */
export type CardState = {
  w: number;
  h: number;
  /** Size of the box's icon relative to a full-size card; small in a crowded scene. */
  scale: number;
  /** The box's own colour, and the colour it lights up in. */
  color: string;
  glowColor: string;
  /** Highlighted, hit by a message, value just changed; `energy` is the three together. */
  glow: number;
  pulse: number;
  /** On a board, the ring of a `pulse` step: its size against its size at rest, and how strong it is (`NodeState.ping`). */
  ping?: {scale: number; strength: number};
  changed: number;
  energy: number;
  failed: number;
  dim: number;
  /** How far in the box is: 0 absent, 1 in place, a little over 1 while it bounces. */
  appear: number;
  /** A number that is always the same for this box, for a design that draws each box a little differently. */
  seed: number;
};

/**
 * What a box is doing at one moment, each from 0 to 1, worked out by the scene's state function from its messages
 * (`activityOf` in scenes/diagram/state.ts): a design may draw a character or a machine acting on it. None of it
 * moves or resizes the box.
 */
export type Activity = {
  /** A message is leaving it: rises just before the message sets off, holds while it crosses its first arrow. */
  sending: number;
  /** It sent a message and the answer has not reached it yet (from an earlier scene too). */
  waiting: number;
  /** A message has just reached it. */
  receiving: number;
  /** A message brought it a tick (an `ok` outcome), as the answer it was waiting for may. */
  happy: number;
  /** It is down, or a message it sent was lost or turned away. */
  worried: number;
  /** It has a message it has not passed on yet: a server or a model at work. */
  busy: number;
  /** The way to the other end of the message it is busy with, as a unit vector in the frame; null when there is none. */
  toward: Point | null;
};

/** A box doing nothing. */
export const IDLE: Activity = {sending: 0, waiting: 0, receiving: 0, happy: 0, worried: 0, busy: 0, toward: null};

export type CardShellProps = CardState & {
  /**
   * What the box is. A design that draws a symbol for a kind (`Design.symbol`) draws it here, emblem and all; null
   * or left out for a block that is no kind of thing (the block of a lane without an icon).
   */
  kind?: NodeKind | null;
  /** The square NodeCard keeps for the icon above the label, in the box's own coordinates; null when there is none. */
  emblem?: Box | null;
  /** What the box is doing (`IDLE` when left out). */
  activity?: Activity;
  /**
   * The frame of the whole video the box is drawn at, where the scene knows it (left out: the scene's own frame). A
   * design that moves a box on its own, as a person breathes and blinks, moves it by this clock and keeps its boil on
   * the scene's frame: two scenes that draw the box at one moment, as the two scenes of a picture carried from one
   * into the next do while they dissolve, then draw it in one pose.
   */
  clock?: number;
  /**
   * The dial of a box whose second line is a reading (`NodeState.dial`): where the hand of a stopwatch points, the
   * slice a running count adds, and its crown. Only a design that draws a stopwatch draws it; left out for any other box.
   */
  dial?: Dial;
  /** A clip for the body while the box is being drawn in, from the design's own `entrance`. */
  clip: string | undefined;
  /**
   * Where the icon, the label and the second line are, from the top of the box: a mark under the text goes below
   * `bottom`. `ink` holds the boxes their ink reaches, in the box's own coordinates (see `cardText` in NodeCard).
   */
  text: {top: number; bottom: number; ink: readonly Box[]};
  /** The icon, the label and the second line, already sized and centred in the box. Draw them once. */
  children: React.ReactNode;
};

/** The colours of what is written and drawn inside a box. */
export type CardInk = {label: string; sub: string; icon: string};

export type CardIconProps = {
  kind: NodeKind;
  /** The square the icon may fill, in px. */
  size: number;
  /** The ink colour from `cardInk`. */
  color: string;
  /** The box's own colour. */
  boxColor: string;
  seed: number;
};

export type WireProps = {
  curve: Curve;
  /** How much of the line is drawn, from its start: 0 to 1. */
  draw: number;
  /** 0 to 1: a message is on it, or it is highlighted. */
  lit: number;
  /** Its colour while lit. */
  color: string;
  /** Declared dashed in the storyboard: a looser kind of link. */
  dashed: boolean;
  /** An arrowhead where it ends, or at both ends. */
  heads: 'end' | 'both';
  seed: number;
  /**
   * What the arrow is, when it is a medium (`edges[].medium`): radio waves cross the air, light runs in a glass fiber.
   * A medium carries both ways and has no heads. Left out for a plain arrow.
   */
  medium?: Medium;
};

export type PacketProps = {
  /** Where the message is (`back` 0) and where it was a little earlier (`back` up to about 0.3 of its way), for a tail. */
  at: (back: number) => Point;
  /** Radius of its head in px. */
  r: number;
  color: string;
  /** Strength of the soft light around it, 0 to 1. */
  halo?: number;
  /**
   * The medium of the arrow it is crossing, whose look it takes (radio waves, or streaks of light), and where it set off
   * along that arrow and how many frames ago. Left out on a plain arrow: a dot.
   */
  medium?: Medium;
  hop?: {from: Point; elapsed: number};
  /** It travels locked: its head is a padlock, whatever it crosses. Everything of it stays within 2 radii of its head. */
  lock?: boolean;
  /**
   * Its place in the order the messages of its scene go (scenes/order.ts): a design may write the number on its head,
   * within 2 radii of it, as a reply in a colour of its own. Left out where the scene numbers none.
   */
  step?: StepOrder;
};

/** A message of a sequence scene at one moment: what it is, how far it has got, and where its line runs. */
export type SequenceArrowProps = {
  message: MessageState;
  geometry: MessageGeometry;
  /** How heavy the lines of this scene are: smaller in a crowded one. */
  weight: number;
  seed: number;
};

export type GroupFrameProps = {
  box: Box;
  label: string;
  color: string;
  glow: number;
  dim: number;
  appear: number;
  seed: number;
};

// The small things written over the picture. Each is handed the box the layout gave it, which is the box the
// layout checks test, and draws inside it: no shadow, outline or letter may reach past it.

/** A short note: in the strip under the stage, or above the box it is about. */
export type NoteProps = {
  text: string;
  /** Where it goes (`noteBox`). A text too long for one line even at the smallest size wraps, as wide as `maxWidth`. */
  box: Box;
  maxWidth: number;
  color: string;
  /** 0 = absent, 1 = fully in. */
  appear: number;
  seed: number;
};

/** The label an arrow carries at its middle (`edgeLabelBox`). SVG, in a group that sets how much of it is shown. */
export type ArrowLabelProps = {box: Box; text: string; seed: number};

/** The label that rides beside a message travelling a diagram (`messageLabelBox`). SVG. */
export type MessageLabelProps = {box: Box; text: string; color: string; opacity: number; seed: number};

/** The label of a message in a sequence scene, measured at `fontSize` in the technical font. SVG. */
export type SequenceLabelProps = {
  box: Box;
  text: string;
  color: string;
  fontSize: number;
  /** How far in it is: 0 absent, 1 in place. */
  appear: number;
  /** 1 while it is the newest message; it calms down to 0 once a later one is sent. */
  fresh: number;
  seed: number;
};

/**
 * The badge on a card's top right corner (`badgeBox`), in the card's own coordinates. While a number counts up on
 * it, `says` is what it reads at this frame: as long as `text`, which is what it ends on and what its box was
 * measured for. A design writes a badge that counts in the technical font, in which every figure is as wide as
 * every other, so that the figures stand still while they change.
 */
export type BadgeProps = {
  box: Box;
  text: string;
  says?: string;
  color: string;
  appear: number;
  /** On a board, its size and strength on this frame, which stand in for what a design makes of `appear`. */
  pop?: {scale: number; opacity: number};
  dim: number;
  seed: number;
};

/** The rows of data a card stores, each in its own box under the card (`dataRowBox`), in the card's own coordinates. */
export type DataRowsProps = {
  rows: Array<{text: string; appear: number; box: Box}>;
  /** Every row the card stores, shown or not yet, in this scene and in every scene that draws it with this one: a design sets them all alike. */
  texts: readonly string[];
  /** The card's own colour, and its size. */
  color: string;
  card: {w: number; h: number};
  dim: number;
  seed: number;
};

/**
 * The tick or cross a message leaves on a card, or a stamp that stays by it (a tick, a cross, a closed or an open
 * padlock): its centre and its size now (`markSize`), in the card's own coordinates. An open padlock says how far its
 * shackle has swung open (`open`, 0 closed to 1 open).
 */
export type MarkProps = {type: MarkType; strength: number; box: Box; seed: number; open?: number};

/**
 * The narration written out word by word, when the channel burns captions in (`brand.burnCaptions`). Each page is
 * shown from its first word until the next page starts, in `box` (`captionsFor` in theme.ts: the strip under the
 * shortened stage, `CAPTIONS`, or with the cast the band at the bottom of its lane, `CAST_CAPTIONS`), and the word
 * being spoken is marked. `backing`, when it is given, is the band the cast stands behind (`CAST_CAPTION_BAND`): the
 * first design lays it on every frame, with or without a page over it, in the look's `captionDesk`; the sketch design
 * lays nothing on it and writes the words straight on the board, ringed in the look's `captionInk` (the cast fades out
 * down the band, so they never sit on the doctor's coat). When pages start and words are spoken is
 * decided by the voice timing; a design only decides how a page looks.
 */
export type CaptionsProps = {pages: CaptionPage[]; language: Language; accent: string; box: Rect; backing: Rect | null};

// What the other kinds of scene draw over their lines: the cross where a failed message of a sequence stopped, the
// keys and the count of a hash ring, the tape, cells, commit marker and read pointers of a log. Each is handed its
// place in px of the frame, worked out by the scene from its layout and its state, and draws inside it.

/**
 * The cross where a failed message of a sequence stopped: at the end of its line, in the square `box`
 * (`MARK_RADIUS` by the scene's weight each way from the end). SVG.
 */
export type FailMarkProps = {
  box: Box;
  color: string;
  /** How far in it is: 0 absent, 1 in place, a little over while it pops in a bouncy look. */
  head: number;
  /** 0 to 1 for the moment it lands. */
  impact: number;
  /** -1 to 1: the shudder of the moment it lands. */
  shake: number;
  /** 1 while its message is the newest; it calms down to 0 once a later one is sent. */
  fresh: number;
  /** How heavy the lines of this scene are (as for `SequenceArrow`). */
  weight: number;
  seed: number;
};

/** The label of a key on a hash ring, where it is now: its place in the layout, or above it while the key drops in. HTML. */
export type KeyLabelProps = {
  box: Box;
  text: string;
  /** Every key label of the picture, in this scene and in every scene that draws it with this one: a design sets them alike. */
  texts: readonly string[];
  /** Its colour now: no owner's, then its owner's. */
  color: string;
  /** The colour it lights up in: its highlight's, or its own while it flashes. */
  ringColor: string;
  /** 0 to 1: highlighted or flashing; `flash` is the flash alone, for the moment it sets off or is claimed. */
  energy: number;
  flash: number;
  appear: number;
  /** How much of it shows: it fades as it comes and goes, and while other keys move. */
  opacity: number;
  /** The size the layout measured it at, in the technical font. */
  fontSize: number;
  seed: number;
};

/** How many keys moved when a node joined or left, in the room the layout keeps free in the middle of the ring (`tallyBox`). HTML. */
export type TallyProps = {box: Box; moved: number; total: number; color: string; appear: number; seed: number};

/** The tape a lane's cells sit on, filling `rect`; the cells start `pad` px in from its edges. HTML. */
export type LogTapeProps = {rect: Rect; pad: number; radius: number; color: string; glowColor: string; lit: number; seed: number};

/** One cell of a log lane in `box`, with whatever it holds, and its position number under it. HTML. */
export type LogCellProps = {
  box: Box;
  radius: number;
  cell: CellState;
  /** The size every entry of the scene is set at, and its letter spacing. */
  type: {size: number; tracking: number};
  /** Every entry the picture writes, in this scene and in every scene that draws it with this one: a design sets them alike. */
  texts: readonly string[];
  /** 0 to 1: an append found the lane full and was turned away here. */
  warn: number;
  /** The number under the cell: its size, how far below the cell it starts, and whether a reader's pointer is on it, which gives it `color`. */
  number: {size: number; offset: number; pointed: boolean; color: string};
  seed: number;
};

/** The cross on a cell that a copy was headed for when it found its lane down, at `strength` 0 to 1. HTML. */
export type LogMissProps = {box: Box; radius: number; strength: number; opacity: number; seed: number};

/** The commit marker: its line through every lane, filling `line`, and its label in `chip` just above it. HTML. */
export type CommitMarkerProps = {line: Rect; chip: Rect; text: string; fontSize: number; pulse: number; appear: number; seed: number};

/**
 * A reader's pointer under a cell: a caret `caret` px tall and twice as wide whose tip touches `tip`, and its label
 * under the caret, `chip.w` x `chip.h` and centred at `chip.cx`. HTML.
 */
export type ReadPointerProps = {
  tip: Point;
  caret: number;
  chip: {cx: number; w: number; h: number};
  text: string;
  fontSize: number;
  color: string;
  appear: number;
  pulse: number;
  opacity: number;
  seed: number;
};

/**
 * The name on the block of a lane that has no icon, `children`, in a block w x h. A lane that is down is crossed
 * out (`failed` 0 to 1): a design that already crosses the body of a box out (`CardShell`) need not do it again.
 */
export type LaneNameProps = {w: number; h: number; failed: number; seed: number; children: React.ReactNode};

// The pictures only a 3-minute Short draws: the cards of its agenda and its recap, and a panel of code. Each is
// handed its place in px of the frame, worked out by the scene from its layout (scenes/cards, scenes/code), and how
// far in it is from the scene's state. HTML.

/**
 * A line of text on a card: what it says, where it starts, the middle of its line, and the width it was measured at
 * `size` in the label font. A design may write it in a face of its own, never wider than that.
 */
export type CardLineProps = {text: string; x: number; cy: number; width: number; size: number};

/**
 * One card of an agenda or a recap, for one part of the video, filling `box`: the part's number in the square
 * `ring`, its title, a second line under the title when it has one (the tag of an agenda card, what to remember on
 * a recap card), and on a recap card a tick in the square `tick`.
 */
export type PartCardProps = {
  box: Box;
  ring: Box;
  tick: Box | null;
  number: string;
  title: CardLineProps;
  second: CardLineProps | null;
  /** Every title and every second line of the stack: a design sets each kind alike on all its cards. */
  alike: {titles: readonly string[]; seconds: readonly string[]};
  /** 0 to 1: how much of the card's outline is drawn. */
  draw: number;
  /** 0 to 1: how far its number and title are written in, and its second line. */
  write: number;
  secondShown: number;
  /** 0 to 1: how far a highlighter has been pulled across its title. */
  sweep: number;
  /** 0 to 1: how much of its tick is drawn. */
  ticked: number;
  /** How strong the card is, up to 1: a recap card waits quietly until it is ticked. */
  strength: number;
  /**
   * On a board the card arrives whole instead of being drawn and written in (`CardState.whole`): how strong it is
   * as it comes, how far below its place it still is as a share of its own height, how strong its second line is,
   * and the size and strength of its tick.
   */
  whole?: {opacity: number; rise: number; second: number; tick: {scale: number; opacity: number}};
  /** The colour that leads in the video: its number is written in it. */
  accent: string;
  seed: number;
};

/**
 * The panel a listing of code is written on, filling `box`, with the tab that names it standing on its top edge in
 * `tab`: the title was measured at `titleSize` in the technical font.
 */
export type CodePanelProps = {
  box: Box;
  tab: Box;
  title: string;
  titleSize: number;
  /** 0 to 1: how much of the panel is drawn. */
  draw: number;
  /** On a board the panel is not drawn in: it is whole, and this strong (0 to 1) while it appears. */
  fade?: number;
  /** The colour that leads in the video: the tab is in it. */
  accent: string;
  seed: number;
};

/** The highlighter band over the lines being talked about, filling `box`: pulled across from the left (`pull`), and `shown` of its strength. */
export type CodeBandProps = {box: Box; pull: number; shown: number; seed: number};

/**
 * One line of the listing, starting at `x` in the row `box`: set in the technical font at `size`, in which every
 * character is as wide as every other, so that the lines stay aligned as they were written. `shown` is how far it
 * is written in, from its first character.
 */
export type CodeLineProps = {
  box: Box;
  x: number;
  text: string;
  size: number;
  shown: number;
  /** On a board a line is not written from the left: it is whole and `shown` strong, times this (the lines the band is not on are fainter). */
  whole?: {strength: number};
  seed: number;
};

/** The channel's second mark (`brand.footer`), written in the line at the bottom of the frame (`FOOTER` in theme.ts). HTML. */
export type FooterProps = {text: string};

/**
 * A case note of a 3-minute Short (src/video/chrome/caseNote.ts): a note at the top of the stage on which a question
 * is written word by word as the voice says it, under a "NEXT CASE" stamp for the next case, and which grows into a
 * prescription at the recap: a rule under the question, the "Rx" mark, a line for each note of the recap with a tick
 * before it, the doctor's signature, and a tick after the question. Everything is handed in place (`layout`, in px of
 * the frame) and how far it is at this frame (`state`): the paper with the question alone is `layout.paper`, and
 * grown it is `layout.grown`, `state.grown` of the way. A design draws inside `caseNoteReach(layout)`, its landing,
 * leaving and tilt included, and nothing outside it. HTML.
 */
export type CaseNoteProps = {
  layout: CaseNoteLayout;
  state: CaseNoteState;
  /** The colour that leads in the video. */
  accent: string;
  seed: number;
};

export type {SubscribeSize} from '../../core/resolve';

/**
 * The subscribe animation: a Subscribe button that a finger taps, which fills and reads Subscribed while a small
 * bell rings. It is handed the box it may draw in (`subscribeBox` in chrome/Subscribe.tsx) and how far into its
 * window it is; it draws nothing outside the window and nothing outside the box. HTML.
 */
export type SubscribeProps = {
  box: Box;
  size: SubscribeSize;
  /** Frames since the window opened, and how long it is. */
  frame: number;
  durationInFrames: number;
  /** The colour that leads in the video: what the button fills with. */
  accent: string;
  seed: number;
  /** It stays whole to the last frame of its window instead of going before it: the one a video ends on. */
  hold?: boolean;
  /**
   * False: it draws no hand of its own, and its bell and button fill the box between them. The channel's cast presses
   * the button in its lane (src/video/cast), so the drawn hand would be a second one.
   */
  hand?: boolean;
  /**
   * The end of the button the bell stands at (`BellSide` in chrome/Subscribe.tsx): its left unless told. Its right
   * only for a button drawn without its hand, which the cast presses from the left, so that he never stands over it.
   */
  bell?: 'left' | 'right';
};

/**
 * The ground behind everything, filling the frame: a Short's (1080x1920) unless `frame` says otherwise, as a lesson's
 * (1920x1080) does. A design that marks its ground places those marks for the frame it fills.
 */
export type BackdropProps = {accent: string; frame?: {width: number; height: number}};

/**
 * One photo of `PhotoProps`: its path under public/, its focus (0 to 1), where it is placed now, how strong it is and how
 * far it is dimmed. A clip says so with `clipFrame`, the frame of it to show now (frame-locked to its shot, its last
 * held or looped: `clipFrameAt` in src/core/photo.ts). `fg` is the cut-out of its subject and where it is placed now
 * (further along the same motion); `ambient` is what floats between them (src/core/ambient.ts) and its own frame.
 */
export type PhotoLayerProps = {
  id: number;
  src: string;
  focus: {x: number; y: number};
  placement: PhotoPlacement;
  opacity: number;
  dim: number;
  clipFrame?: number;
  fg?: {src: string; placement: PhotoPlacement};
  ambient: {kind: PhotoAmbient; frame: number};
};

/**
 * The photos behind the scenes of a 3-minute Short (src/core/photo.ts), over the ground and under everything else:
 * each of `layers`, bottom first, cropped to cover the frame about its focus and placed as handed (its motion and its
 * crossfade are worked out by the shared code, src/video/chrome/ScenePhotos.tsx), darkened by its `dim` in the look's
 * `photo.veil`; then, over all of them and `scrim` strong (0 to 1, how much of the frame the photos cover), the look's
 * `photo.scrim` behind the header at the top of the frame and behind the footer at the bottom, so that what is written
 * there reads on any photo. It never moves or retimes anything; the frame is a Short's unless `frame` says otherwise.
 */
export type PhotoProps = {layers: readonly PhotoLayerProps[]; scrim: number; frame?: {width: number; height: number}};

// What only a lesson draws (src/video/Lesson.tsx): the rail at the right of its frame, and the card between two
// chapters on its board. Each is handed its place and its state, worked out by the shared code (chrome/rail.ts,
// `cardFrames` in src/video/Lesson.tsx), and draws them. HTML or SVG.

/**
 * The rail of a lesson, filling `box` (`RAIL` in theme.ts): the channel's mark small at its top, the lesson's title
 * written large with a line under it that grows with the lesson (as a Short's title is underlined), the chapters as a
 * list (each with its number and title, the one being taught marked, those that are over ticked), under the title of
 * the chapter on the board its part line as its Short's header writes it under its own title (the title of the part
 * being taught, "One plug for every app", and its topic otherwise), and the channel's second mark low at its
 * bottom. A design lays these out inside the box itself, as it lays out its header, and keeps every line at one size
 * whichever chapter or part is on: nothing on the rail moves or changes size as the lesson goes on, and nothing on it
 * is louder than the board beside it.
 */
export type RailProps = {
  box: Rect;
  title: string;
  /** The channel's mark (`brand.watermark`) and its second mark (`brand.footer`); null draws none. */
  watermark: string | null;
  footer: string | null;
  /** Every chapter as the list has it, with the part lines and topic of each, whichever is on the board now. */
  chapters: readonly RailChapter[];
  /** What is marked, ticked and written at this frame. */
  state: RailState;
  /** The colour that leads in the video. */
  accent: string;
  seed: number;
};

/**
 * The card between two chapters of a lesson, on its board: the number of the chapter that follows, and its title,
 * drawn in over the first frames of the card and taken off over its last, so the board is clean when the chapter
 * starts. `box` is the stage of the board, in px of a Short's frame (the board is drawn as a Short's, scaled), and
 * `frame` how far into the card it is, of `durationInFrames`.
 */
export type ChapterCardProps = {
  box: Rect;
  number: string;
  title: string;
  frame: number;
  durationInFrames: number;
  accent: string;
  seed: number;
};

export type Design = {
  /** SVG definitions (filters, patterns, gradients) its pieces refer to by id. Drawn once, behind everything. */
  Defs: React.FC | null;
  Backdrop: React.FC<BackdropProps>;
  /** The photos behind the scenes that have one. Left out: the design draws none, and every scene is on its board. */
  Photo?: React.FC<PhotoProps>;
  Header: React.FC<HeaderProps>;
  Hook: React.FC<HookProps>;
  EndCard: React.FC<EndCardProps>;

  /** The body of a box. It fills the box it is put in and draws `children` inside it. */
  CardShell: React.FC<CardShellProps>;
  /**
   * Whether the design draws a box of this kind as a symbol of its own (the "sketch" design: a person, a database,
   * a laptop): its shell then draws the whole thing in the box the layout gave it, emblem and failed state
   * included, `CardIcon` draws nothing in the icon's square and NodeCard adds no cross of its own. Left out: none.
   */
  symbol?: (kind: NodeKind) => boolean;
  CardIcon: React.FC<CardIconProps>;
  /**
   * The box all the ink `CardIcon` draws reaches, on every frame, for an icon of `kind` in a square `size` px wide
   * drawn with `seed`, in the square's own coordinates: what a shell keeps clear of. Without it, the whole square.
   */
  iconInk?: (kind: NodeKind, size: number, seed: number) => Box;
  cardInk: (state: {color: string; failed: number; energy: number}) => CardInk;

  /** An arrow of a diagram. SVG: it is drawn inside a <g>. */
  Wire: React.FC<WireProps>;
  /** A travelling message, in every kind of scene. SVG. */
  Packet: React.FC<PacketProps>;
  /**
   * The line and head of a message in a sequence scene, drawn as far as the message has got. Its label, the
   * travelling dot and the cross of a failed message are pieces of their own. SVG.
   */
  SequenceArrow: React.FC<SequenceArrowProps>;
  /** The frame around the boxes of a group, with its title. */
  GroupFrame: React.FC<GroupFrameProps>;
  /** Burned-in captions. Only drawn when the channel asks for them. */
  Captions: React.FC<CaptionsProps>;
  /** The channel's second mark at the bottom of the frame. Only drawn when the channel has one. */
  Footer: React.FC<FooterProps>;
  /** The subscribe animation. Only drawn in the windows a video asks for it (`RenderProps.subscribe`). */
  Subscribe: React.FC<SubscribeProps>;
  /** A case note of a 3-minute Short. Only drawn while one is on the board (`RenderProps.caseNotes`). */
  CaseNote: React.FC<CaseNoteProps>;

  /** Attributes for the SVG group that holds the lines of a scene, such as a filter from `Defs`. */
  lineLayer: () => React.SVGAttributes<SVGGElement>;
  /** How a box that is `appear` of the way in is placed and shown. */
  entrance: (appear: number) => Entrance;

  Note: React.FC<NoteProps>;
  ArrowLabel: React.FC<ArrowLabelProps>;
  MessageLabel: React.FC<MessageLabelProps>;
  SequenceLabel: React.FC<SequenceLabelProps>;
  /** The badge, the rows and the mark hang off a card and are drawn in its coordinates, so they move with it. */
  Badge: React.FC<BadgeProps>;
  DataRows: React.FC<DataRowsProps>;
  Mark: React.FC<MarkProps>;

  FailMark: React.FC<FailMarkProps>;
  KeyLabel: React.FC<KeyLabelProps>;
  Tally: React.FC<TallyProps>;
  LogTape: React.FC<LogTapeProps>;
  LogCell: React.FC<LogCellProps>;
  LogMiss: React.FC<LogMissProps>;
  CommitMarker: React.FC<CommitMarkerProps>;
  ReadPointer: React.FC<ReadPointerProps>;
  LaneName: React.FC<LaneNameProps>;

  /** A card of the agenda or the recap of a 3-minute Short. */
  PartCard: React.FC<PartCardProps>;
  /** The panel of a code scene, the highlighter band over its lines, and one of its lines. */
  CodePanel: React.FC<CodePanelProps>;
  CodeBand: React.FC<CodeBandProps>;
  CodeLine: React.FC<CodeLineProps>;

  /** The rail at the right of a lesson, and the card between two of its chapters. */
  Rail: React.FC<RailProps>;
  ChapterCard: React.FC<ChapterCardProps>;
};
