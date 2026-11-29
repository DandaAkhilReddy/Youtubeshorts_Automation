import {classic} from '../classic';
import type {Design} from '../types';

/**
 * The "vivid" design. It starts from the first design and replaces the pieces
 * it draws its own way; each of those lives in a file of this folder.
 */
export const vivid: Design = {
  ...classic,
};
