/** A hit in a piece of our own effects: it throws the whole picture for a moment, the presenter too; caption and name stand still. */
import {H, W} from './zones';

/** `picture`: its number in the piece. `k`: how hard. */
export type Hit = {picture: number; k?: number};
/** One hit of strength 1: how far the picture lies beside its place, px, on the picture of the hit and after it. */
const THROW = [
  [24, -30],
  [-20, 22],
  [15, -15],
  [-11, 11],
  [8, -8],
  [-5, 5],
  [3, -3],
  [-2, 2],
  [1, -1],
] as const;

/** Where the picture lies while picture n of the piece is shown; undefined when it stands still. */
export const shaken = (hits: Hit[] | undefined, n: number): {x: number; y: number; scale: number} | undefined => {
  let [x, y, scale] = [0, 0, 1];
  for (const {picture, k = 1} of hits ?? []) {
    const d = THROW[n - picture];
    if (!d) continue;
    x += d[0] * k;
    y += d[1] * k;
    scale = Math.max(scale, 1 + 0.036 * k * (1 - (n - picture) / THROW.length));
  }
  // at least so much larger that no edge of the picture is seen
  scale = Math.max(scale, 1 + (2 * Math.abs(x)) / W, 1 + (2 * Math.abs(y)) / H);
  return scale > 1 ? {x, y, scale} : undefined;
};
