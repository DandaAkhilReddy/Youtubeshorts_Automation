import {classic} from '../classic';
import type {Design} from '../types';
import {SketchBackdrop} from './Backdrop';
import {SketchCaptions} from './Captions';
import {SketchCaseNote} from './CaseNote';
import {SketchChapterCard} from './ChapterCard';
import {SketchCodeBand, SketchCodeLine, SketchCodePanel} from './Code';
import {SketchEndCard} from './EndCard';
import {SketchFooter} from './Footer';
import {sketchEntrance} from './entrance';
import {SketchGroupFrame} from './GroupFrame';
import {SketchHeader} from './Header';
import {SketchHook} from './Hook';
import {SketchIcon, sketchIconInk} from './Icon';
import {sketchInk} from './ink';
import {SketchCommitMarker, SketchLaneName, SketchLogCell, SketchLogMiss, SketchLogTape, SketchReadPointer} from './Log';
import {SketchPlugHead, SketchSpark} from './Moves';
import {SketchPacket} from './Packet';
import {SketchPartCard} from './PartCard';
import {SketchPhoto} from './Photo';
import {SketchKeyLabel, SketchTally} from './Ring';
import {SketchFailMark, SketchSequenceArrow} from './SequenceArrow';
import {SketchShell} from './Shell';
import {symbolOf} from './symbols/kinds';
import {SketchSubscribe} from './Subscribe';
import {SketchWire} from './Wire';
import {SketchArrowLabel, SketchBadge, SketchBigWord, SketchBubble, SketchDataRows, SketchMark, SketchMessageLabel, SketchNote, SketchPort, SketchSequenceLabel} from './Writing';

/**
 * The "sketch" design: the system-design whiteboard. Everything on the board is drawn by hand with markers and
 * draws itself in; the lines boil a little, so the board looks alive even while nothing happens. Boxes are double
 * marker loops with a highlighter wash, arrows are black marker lines that are traced over in colour while a
 * message runs along them, and the hook and the end card are sticky notes. Notes, labels, badges, stored rows and
 * ticks are written by hand too (Writing.tsx), and so are the keys and the count of a hash ring (Ring.tsx), the
 * cells, commit marker and pointers of a log (Log.tsx) and the cross of a failed message in a sequence
 * (SequenceArrow.tsx). Burned-in captions are written in ink under the diagram, with a highlighter pulled across
 * the word being said (Captions.tsx). The channel's second mark is signed at the bottom of the board (Footer.tsx), and
 * a hand-drawn finger taps a Subscribe button where a video asks for it (Subscribe.tsx). A 3-minute Short adds the
 * cards of its agenda and recap (PartCard.tsx), a panel of code with a highlighter band (Code.tsx), and its case,
 * written on a sticky note at the top of the board: its question in marker word by word as it is said, the
 * prescription of its recap, and the next case (CaseNote.tsx). A lesson adds
 * the card between two chapters, a number circled and a title written on the board (ChapterCard.tsx). A scene with a photo is drawn over it, the
 * photo drifting slowly behind the board's pieces and the board's white kept behind the header and footer (Photo.tsx).
 * The hand itself is in hand.ts.
 */
export const sketch: Design = {
  ...classic,
  Defs: null,
  Backdrop: SketchBackdrop,
  Photo: SketchPhoto,
  Header: SketchHeader,
  Hook: SketchHook,
  EndCard: SketchEndCard,
  CardShell: SketchShell,
  symbol: (kind, art) => art !== undefined || symbolOf(kind) !== null,
  CardIcon: SketchIcon,
  iconInk: sketchIconInk,
  cardInk: sketchInk,
  Wire: SketchWire,
  PlugHead: SketchPlugHead,
  Spark: SketchSpark,
  Packet: SketchPacket,
  SequenceArrow: SketchSequenceArrow,
  GroupFrame: SketchGroupFrame,
  Captions: SketchCaptions,
  Footer: SketchFooter,
  Subscribe: SketchSubscribe,
  CaseNote: SketchCaseNote,
  lineLayer: () => ({}),
  entrance: sketchEntrance,
  Note: SketchNote,
  Bubble: SketchBubble,
  BigWord: SketchBigWord,
  ArrowLabel: SketchArrowLabel,
  MessageLabel: SketchMessageLabel,
  SequenceLabel: SketchSequenceLabel,
  Badge: SketchBadge,
  DataRows: SketchDataRows,
  Mark: SketchMark,
  Port: SketchPort,
  FailMark: SketchFailMark,
  KeyLabel: SketchKeyLabel,
  Tally: SketchTally,
  LogTape: SketchLogTape,
  LogCell: SketchLogCell,
  LogMiss: SketchLogMiss,
  CommitMarker: SketchCommitMarker,
  ReadPointer: SketchReadPointer,
  LaneName: SketchLaneName,
  PartCard: SketchPartCard,
  CodePanel: SketchCodePanel,
  CodeBand: SketchCodeBand,
  CodeLine: SketchCodeLine,
  ChapterCard: SketchChapterCard,
};
