/**
 * A number from a name, always the same for the same name: what a design uses to
 * draw each box or line a little differently without anything random, so every
 * frame can be drawn again and come out the same.
 */
export function seedOf(name: string): number {
  let hash = 2166136261;
  for (let i = 0; i < name.length; i++) {
    hash ^= name.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0) % 100000;
}

/** A value in [0, 1) from a seed and an index, for several different numbers from one seed. */
export function unit(seed: number, index = 0): number {
  const x = Math.sin((seed + 1) * 12.9898 + index * 78.233) * 43758.5453;
  return x - Math.floor(x);
}
