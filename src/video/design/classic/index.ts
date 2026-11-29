import {Background} from '../../chrome/Background';
import {Captions} from '../../chrome/Captions';
import {EndCard} from '../../chrome/EndCard';
import {Header} from '../../chrome/Header';
import {Hook} from '../../chrome/Hook';
import {entrance} from '../../kit/entrance';
import type {Design} from '../types';
import {ClassicGroupFrame} from './GroupFrame';
import {ClassicPacket} from './Packet';
import {ClassicSequenceArrow} from './SequenceArrow';
import {ClassicIcon, ClassicShell, classicInk} from './Shell';
import {ClassicWire} from './Wire';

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
};
