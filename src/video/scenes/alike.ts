/**
 * The texts of a picture that a design may set alike: the entries of a log, the labels of the keys of a hash ring
 * and the rows each box of a diagram stores, which are shown side by side and so should look equal where they are
 * equal (the sketch design writes them all in one face, and the entries and keys at one size). A picture that is
 * carried on from one scene into the next (carry.ts) is one picture, so they are the texts of the whole run of
 * scenes that draws it: set from one scene's texts alone, an entry, a key or a row that the next scene adds could
 * change the face or the size of every other one at the cut, where the dissolve shows both.
 *
 * Pure: no React. Which scenes carry a picture on is decided in carry.ts (`sceneRuns` puts the two together), and
 * how the texts are set by the design.
 */
import type {AnyResolvedVisual} from '../../core/resolve';

/** What a scene sets alike with every other scene that draws its picture. */
export type Alike = {
  /** The entries of a log, or the labels of the keys of a ring (`alikeTexts`). */
  texts: readonly string[];
  /** The rows each box of a diagram stores, by the id of the box (`alikeRows`). */
  rows: Readonly<Record<string, readonly string[]>>;
};

/** The texts a scene shows side by side: the entries appended to its log, or the labels of its ring's keys. */
export function alikeTexts(visual: AnyResolvedVisual): string[] {
  switch (visual.type) {
    case 'log':
      return [...new Set(visual.steps.flatMap((step) => (step.do === 'append' ? [step.text] : [])))];
    case 'ring':
      return [...new Set((visual.keys ?? []).map((key) => key.label))];
    case 'diagram':
    case 'sequence':
    case 'agenda':
    case 'recap':
    case 'code':
      return [];
  }
}

/** The rows each box of a diagram stores in a scene, shown yet or not, by the id of the box, each once, in the order they are first stored. */
export function alikeRows(visual: AnyResolvedVisual): Record<string, string[]> {
  const rows: Record<string, string[]> = {};
  if (visual.type !== 'diagram') return rows;
  for (const step of visual.steps) {
    if (step.do !== 'store') continue;
    const stored = (rows[step.id] ??= []);
    if (!stored.includes(step.text)) stored.push(step.text);
  }
  return rows;
}

/**
 * For each scene, what it sets alike with its own: the texts and the rows of every scene in the run of scenes that
 * draws its picture, in the order they first come. `carried[i]` says whether scene `i` carries on the picture of
 * scene `i - 1` (see `sceneRuns`).
 */
export function alikeOverRuns(visuals: readonly AnyResolvedVisual[], carried: readonly boolean[]): Alike[] {
  const alike: Alike[] = [];
  for (let start = 0; start < visuals.length; ) {
    let end = start + 1;
    while (end < visuals.length && carried[end]) end++;
    const run = visuals.slice(start, end);
    const rows: Record<string, string[]> = {};
    for (const [id, stored] of run.flatMap((visual) => Object.entries(alikeRows(visual)))) rows[id] = [...new Set([...(rows[id] ?? []), ...stored])];
    const shared: Alike = {texts: [...new Set(run.flatMap(alikeTexts))], rows};
    for (let index = start; index < end; index++) alike.push(shared);
    start = end;
  }
  return alike;
}
