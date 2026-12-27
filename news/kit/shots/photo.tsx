/** Any photograph: the same as "world" (what lives in the photograph moves by itself; "still": true stops it), kept under its first name. */
import type {ShotDef} from '../core/types';
import {world} from './world';

export const photo: ShotDef = {
  ...world,
  use: 'photo',
  does: 'any photograph, with or without a screen: the same as "world", with all its actions',
};
