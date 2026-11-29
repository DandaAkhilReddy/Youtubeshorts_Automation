import type {DesignId} from '../templates';
import {theme} from '../theme';
import {blocks} from './blocks';
import {classic} from './classic';
import {glass} from './glass';
import {pop} from './pop';
import {sketch} from './sketch';
import type {Design} from './types';
import {vivid} from './vivid';

export type {CardIconProps, CardInk, CardShellProps, CardState, Design, GroupFrameProps, PacketProps, WireProps} from './types';

export const DESIGNS: Record<DesignId, Design> = {classic, pop, glass, blocks, sketch, vivid};

/** The drawing code of the look in use. Call it while drawing, like everything else that follows the template. */
export const design = (): Design => DESIGNS[theme.design];
