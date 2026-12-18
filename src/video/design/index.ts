import type {DesignId} from '../templates';
import {theme} from '../theme';
import {classic} from './classic';
import {sketch} from './sketch';
import type {Design} from './types';

export type {
  ArrowLabelProps,
  BackdropProps,
  BadgeProps,
  CaptionsProps,
  CardIconProps,
  CardInk,
  CardLineProps,
  CardShellProps,
  CaseNoteProps,
  CardState,
  ChapterCardProps,
  CodeBandProps,
  CodeLineProps,
  CodePanelProps,
  CommitMarkerProps,
  DataRowsProps,
  Design,
  FailMarkProps,
  GroupFrameProps,
  KeyLabelProps,
  LaneNameProps,
  LogCellProps,
  LogMissProps,
  LogTapeProps,
  MarkProps,
  MessageLabelProps,
  NoteProps,
  PacketProps,
  PartCardProps,
  PhotoLayerProps,
  PhotoProps,
  RailProps,
  ReadPointerProps,
  SequenceArrowProps,
  SequenceLabelProps,
  TallyProps,
  WireProps,
} from './types';

export const DESIGNS: Record<DesignId, Design> = {classic, sketch};

/** The drawing code of the look in use. Call it while drawing, like everything else that follows the template. */
export const design = (): Design => DESIGNS[theme.design];
