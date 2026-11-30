import {Background} from '../../chrome/Background';
import {Captions} from '../../chrome/Captions';
import {EndCard} from '../../chrome/EndCard';
import {Header} from '../../chrome/Header';
import {Hook} from '../../chrome/Hook';
import {entrance} from '../../kit/entrance';
import type {Design} from '../types';
import {ClassicGroupFrame} from './GroupFrame';
import {ClassicCommitMarker, ClassicLaneName, ClassicLogCell, ClassicLogMiss, ClassicLogTape, ClassicReadPointer} from './Log';
import {ClassicPacket} from './Packet';
import {ClassicKeyLabel, ClassicTally} from './Ring';
import {ClassicFailMark, ClassicSequenceArrow} from './SequenceArrow';
import {ClassicIcon, ClassicShell, classicInk} from './Shell';
import {ClassicWire} from './Wire';
import {ClassicArrowLabel, ClassicBadge, ClassicDataRows, ClassicMark, ClassicMessageLabel, ClassicNote, ClassicSequenceLabel} from './Writing';

/**
 * The first design, and what every other design starts from: a design only
 * needs to supply the pieces it draws differently.
 */
export const classic: Design = {
  Defs: null,
  Backdrop: Background,
  Header,
  Hook,
  EndCard,
  CardShell: ClassicShell,
  CardIcon: ClassicIcon,
  cardInk: classicInk,
  Wire: ClassicWire,
  Packet: ClassicPacket,
  SequenceArrow: ClassicSequenceArrow,
  GroupFrame: ClassicGroupFrame,
  Captions,
  lineLayer: () => ({}),
  entrance,
  Note: ClassicNote,
  ArrowLabel: ClassicArrowLabel,
  MessageLabel: ClassicMessageLabel,
  SequenceLabel: ClassicSequenceLabel,
  Badge: ClassicBadge,
  DataRows: ClassicDataRows,
  Mark: ClassicMark,
  FailMark: ClassicFailMark,
  KeyLabel: ClassicKeyLabel,
  Tally: ClassicTally,
  LogTape: ClassicLogTape,
  LogCell: ClassicLogCell,
  LogMiss: ClassicLogMiss,
  CommitMarker: ClassicCommitMarker,
  ReadPointer: ClassicReadPointer,
  LaneName: ClassicLaneName,
};
