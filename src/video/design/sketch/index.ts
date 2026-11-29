import {classic} from '../classic';
import type {Design} from '../types';
import {SketchBackdrop} from './Backdrop';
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

/**
 * The "sketch" design: the system-design whiteboard. Everything on the board is drawn by hand with markers and
 * draws itself in; the lines boil a little, so the board looks alive even while nothing happens. Boxes are double
 * marker loops with a highlighter wash, arrows are black marker lines that are traced over in colour while a
 * message runs along them, and the hook and the end card are sticky notes. The hand itself is in hand.ts.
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
  lineLayer: () => ({}),
  entrance: sketchEntrance,
};
