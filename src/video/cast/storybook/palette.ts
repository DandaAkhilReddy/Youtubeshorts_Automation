/**
 * The storybook design's colours: the look's own (`cast` in src/video/templates), read while drawing and never kept,
 * as every piece reads the look's colours. The light and the shade laid over the fur and skin come from there too.
 */
import type {CastLook} from '../../templates';
import {theme} from '../../theme';

/** The cast's colours in the look in use. Call it while drawing. */
export const tones = (): CastLook => theme.cast;
