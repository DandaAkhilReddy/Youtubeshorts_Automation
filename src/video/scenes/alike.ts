/**
 * The texts of a picture that a design may set alike: the entries of a log and the labels of the keys of a hash
 * ring, which are shown side by side and so should look equal where they are equal (the sketch design writes
 * them all in one face, at one size). A picture that is carried on from one scene into the next (carry.ts) is
 * one picture, so they are the texts of the whole run of scenes that draws it: set from one scene's texts alone,
 * an entry or a key that the next scene adds could change the face or the size of every other one at the cut,
 * where the dissolve shows both.
 *
 * Pure: no React. Which scenes carry a picture on is decided in carry.ts, and how the texts are set by the design.
 */
import type {ResolvedVisual} from '../../core/resolve';

/** The texts a scene shows side by side: the entries appended to its log, or the labels of its ring's keys. */
export function alikeTexts(visual: ResolvedVisual): string[] {
  switch (visual.type) {
    case 'log':
      return [...new Set(visual.steps.flatMap((step) => (step.do === 'append' ? [step.text] : [])))];
    case 'ring':
      return [...new Set((visual.keys ?? []).map((key) => key.label))];
    case 'diagram':
    case 'sequence':
      return [];
  }
}

/**
 * For each scene, the texts set alike with its own: those of every scene in the run of scenes that draws its
 * picture, in the order they first come. `carried[i]` says whether scene `i` carries on the picture of scene
 * `i - 1`, as `Short` works it out.
 */
export function alikeTextsOverRuns(visuals: readonly ResolvedVisual[], carried: readonly boolean[]): string[][] {
  const texts: string[][] = [];
  for (let start = 0; start < visuals.length; ) {
    let end = start + 1;
    while (end < visuals.length && carried[end]) end++;
    const run = [...new Set(visuals.slice(start, end).flatMap(alikeTexts))];
    for (let index = start; index < end; index++) texts.push(run);
    start = end;
  }
  return texts;
}
