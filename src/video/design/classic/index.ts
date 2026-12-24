import {Background} from '../../chrome/Background';
import {PlainCaseNote} from '../../chrome/PlainCaseNote';
import {Captions} from '../../chrome/Captions';
import {ChapterCard} from '../../chrome/ChapterCard';
import {EndCard} from '../../chrome/EndCard';
import {Footer} from '../../chrome/Footer';
import {Header} from '../../chrome/Header';
import {Hook} from '../../chrome/Hook';
import {PlainSubscribe} from '../../chrome/Subscribe';
import {entrance} from '../../kit/entrance';
import type {Design} from '../types';
import {ClassicGroupFrame} from './GroupFrame';
import {ClassicCommitMarker, ClassicLaneName, ClassicLogCell, ClassicLogMiss, ClassicLogTape, ClassicReadPointer} from './Log';
import {ClassicPlugHead, ClassicSpark} from './Moves';
import {ClassicPacket} from './Packet';
import {ClassicCodeBand, ClassicCodeLine, ClassicCodePanel, ClassicPartCard} from './Parts';
import {ClassicKeyLabel, ClassicTally} from './Ring';
import {ClassicFailMark, ClassicSequenceArrow} from './SequenceArrow';
import {ClassicIcon, ClassicShell, classicInk} from './Shell';
import {ClassicWire} from './Wire';
import {ClassicArrowLabel, ClassicBadge, ClassicBigWord, ClassicBubble, ClassicDataRows, ClassicMark, ClassicMessageLabel, ClassicNote, ClassicPort, ClassicSequenceLabel} from './Writing';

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
  PlugHead: ClassicPlugHead,
  Spark: ClassicSpark,
  Packet: ClassicPacket,
  SequenceArrow: ClassicSequenceArrow,
  GroupFrame: ClassicGroupFrame,
  Captions,
  Footer,
  Subscribe: PlainSubscribe,
  CaseNote: PlainCaseNote,
  lineLayer: () => ({}),
  entrance,
  Note: ClassicNote,
  Bubble: ClassicBubble,
  BigWord: ClassicBigWord,
  ArrowLabel: ClassicArrowLabel,
  MessageLabel: ClassicMessageLabel,
  SequenceLabel: ClassicSequenceLabel,
  Badge: ClassicBadge,
  DataRows: ClassicDataRows,
  Mark: ClassicMark,
  Port: ClassicPort,
  FailMark: ClassicFailMark,
  KeyLabel: ClassicKeyLabel,
  Tally: ClassicTally,
  LogTape: ClassicLogTape,
  LogCell: ClassicLogCell,
  LogMiss: ClassicLogMiss,
  CommitMarker: ClassicCommitMarker,
  ReadPointer: ClassicReadPointer,
  LaneName: ClassicLaneName,
  PartCard: ClassicPartCard,
  CodePanel: ClassicCodePanel,
  CodeBand: ClassicCodeBand,
  CodeLine: ClassicCodeLine,
  ChapterCard,
};
