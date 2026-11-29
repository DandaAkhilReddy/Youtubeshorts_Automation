import {classic} from '../classic';
import type {Design} from '../types';
import {SketchBackdrop} from './Backdrop';
import {SketchCaptions} from './Captions';
import {SketchEndCard} from './EndCard';
import {sketchEntrance} from './entrance';
import {SketchGroupFrame} from './GroupFrame';
import {SketchHeader} from './Header';
import {SketchHook} from './Hook';
import {SketchIcon} from './Icon';
import {sketchInk} from './ink';
import {SketchPacket} from './Packet';
import {SketchSequenceArrow} from './SequenceArrow';
import {SketchShell} from './Shell';
import {SketchWire} from './Wire';
import {SketchArrowLabel, SketchBadge, SketchDataRows, SketchMark, SketchMessageLabel, SketchNote, SketchSequenceLabel} from './Writing';

/**
 * The "sketch" design: the system-design whiteboard. Everything on the board is drawn by hand with markers and
 * draws itself in; the lines boil a little, so the board looks alive even while nothing happens. Boxes are double
 * marker loops with a highlighter wash, arrows are black marker lines that are traced over in colour while a
 * message runs along them, and the hook and the end card are sticky notes. Notes, labels, badges, stored rows and
 * ticks are written by hand too (Writing.tsx). Burned-in captions are written in ink under the diagram, with a
 * highlighter pulled across the word being said. The hand itself is in hand.ts.
 */
export const sketch: Design = {
  ...classic,
  Defs: null,
  Backdrop: SketchBackdrop,
  Header: SketchHeader,
  Hook: SketchHook,
  EndCard: SketchEndCard,
  CardShell: SketchShell,
  CardIcon: SketchIcon,
  cardInk: sketchInk,
  Wire: SketchWire,
  Packet: SketchPacket,
  SequenceArrow: SketchSequenceArrow,
  GroupFrame: SketchGroupFrame,
  Captions: SketchCaptions,
  lineLayer: () => ({}),
  entrance: sketchEntrance,
  Note: SketchNote,
  ArrowLabel: SketchArrowLabel,
  MessageLabel: SketchMessageLabel,
  SequenceLabel: SketchSequenceLabel,
  Badge: SketchBadge,
  DataRows: SketchDataRows,
  Mark: SketchMark,
};
