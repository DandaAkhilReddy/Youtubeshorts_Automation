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
import type {CaptionPage} from '../../core/resolve';
import type {NodeKind} from '../../core/storyboard';
import type {EndCardProps} from '../chrome/EndCard';
import type {HeaderProps} from '../chrome/Header';
import type {HookProps} from '../chrome/Hook';
import type {Entrance} from '../kit/entrance';
import type {Box, Curve, Point} from '../kit/geometry';
import type {MessageGeometry} from '../scenes/sequence/layout';
import type {MessageState} from '../scenes/sequence/state';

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
  changed: number;
  energy: number;
  failed: number;
  dim: number;
  /** How far in the box is: 0 absent, 1 in place, a little over 1 while it bounces. */
  appear: number;
  /** A number that is always the same for this box, for a design that draws each box a little differently. */
  seed: number;
};

export type CardShellProps = CardState & {
  /** A clip for the body while the box is being drawn in, from the design's own `entrance`. */
  clip: string | undefined;
  /** Where the icon, the label and the second line are, from the top of the box: a mark under the text goes below `bottom`. */
  text: {top: number; bottom: number};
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
};

export type PacketProps = {
  /** Where the message is (`back` 0) and where it was a little earlier (`back` up to about 0.3 of its way), for a tail. */
  at: (back: number) => Point;
  /** Radius of its head in px. */
  r: number;
  color: string;
  /** Strength of the soft light around it, 0 to 1. */
  halo?: number;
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

/** The badge on a card's top right corner (`badgeBox`), in the card's own coordinates. */
export type BadgeProps = {box: Box; text: string; color: string; appear: number; dim: number; seed: number};

/** The rows of data a card stores, each in its own box under the card (`dataRowBox`), in the card's own coordinates. */
export type DataRowsProps = {
  rows: Array<{text: string; appear: number; box: Box}>;
  /** Every row the card stores in the scene, shown or not yet: a design sets them all alike. */
  texts: readonly string[];
  /** The card's own colour, and its size. */
  color: string;
  card: {w: number; h: number};
  dim: number;
  seed: number;
};

/** The tick or cross a message leaves on a card: its centre and its size now (`markSize`), in the card's own coordinates. */
export type MarkProps = {type: 'ok' | 'fail'; strength: number; box: Box; seed: number};

/**
 * The narration written out word by word, when the channel burns captions in (`brand.burnCaptions`). Each page is
 * shown from its first word until the next page starts, in the strip under the shortened stage (`CAPTIONS` in
 * theme.ts), and the word being spoken is marked. When pages start and words are spoken is decided by the voice
 * timing; a design only decides how a page looks.
 */
export type CaptionsProps = {pages: CaptionPage[]; language: Language; accent: string};

export type Design = {
  /** SVG definitions (filters, patterns, gradients) its pieces refer to by id. Drawn once, behind everything. */
  Defs: React.FC | null;
  Backdrop: React.FC<{accent: string}>;
  Header: React.FC<HeaderProps>;
  Hook: React.FC<HookProps>;
  EndCard: React.FC<EndCardProps>;

  /** The body of a box. It fills the box it is put in and draws `children` inside it. */
  CardShell: React.FC<CardShellProps>;
  CardIcon: React.FC<CardIconProps>;
  cardInk: (state: {color: string; failed: number; energy: number}) => CardInk;

  /** An arrow of a diagram. SVG: it is drawn inside a <g>. */
  Wire: React.FC<WireProps>;
  /** A travelling message, in every kind of scene. SVG. */
  Packet: React.FC<PacketProps>;
  /**
   * The line and head of a message in a sequence scene, drawn as far as the message has got. The scene draws its
   * label, the travelling dot and the cross of a failed message. SVG.
   */
  SequenceArrow: React.FC<SequenceArrowProps>;
  /** The frame around the boxes of a group, with its title. */
  GroupFrame: React.FC<GroupFrameProps>;
  /** Burned-in captions. Only drawn when the channel asks for them. */
  Captions: React.FC<CaptionsProps>;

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
};
