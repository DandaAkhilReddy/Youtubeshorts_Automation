/**
 * The designs the channel's cast can be drawn in, by id (`CAST_DESIGN_IDS` in src/core/brand.ts). A design is the
 * drawing code of the figures and their measures (`CastDesign` in types.ts); the engine (engine.ts) works out what
 * they do. A new design is added here and to `CAST_DESIGN_IDS`, beside the others.
 */
import type {CastDesignId} from '../../core/brand';
import {photo} from './photo';
import {placeholder} from './placeholder';
import {storybook} from './storybook';
import type {CastDesign} from './types';

export const CASTS: Record<CastDesignId, CastDesign> = {placeholder, storybook, photo};

/** The design of an id. */
export const castDesign = (id: CastDesignId): CastDesign => CASTS[id];

export type {CastDesign, CastRig, CastState} from './types';
export {castAt} from './engine';
