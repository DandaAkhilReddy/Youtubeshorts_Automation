/**
 * A diagram that is built as it is explained, and a panel of code that is written as it is explained.
 *
 * In a 3-minute Short the picture of a `teach` scene starts empty and grows: a box, an arrow or a frame comes onto
 * the stage when a step first names it, and a scene that goes on with the picture of the scene before starts from
 * what that scene left standing. What a step names, and what a scene leaves standing, is worked out here, once, so
 * that the resolver (which hands a scene what was left to it) and the drawing code (which brings things in) agree.
 *
 * Pure, and no Node APIs: it is bundled into the browser.
 */

/** A step of a diagram, as far as what it names goes: one as its author wrote it and a resolved one both fit. */
export type NamingStep =
  | {do: 'show' | 'hide' | 'highlight' | 'pulse' | 'dim' | 'fail' | 'recover' | 'drop' | 'snap' | 'plug'; ids: string[]}
  | {do: 'badge' | 'set' | 'store' | 'count' | 'stamp'; id: string}
  | {do: 'note'; near?: string}
  | {do: 'send'; path: string[]}
  | {do: 'broadcast'; from: string; to: string[]}
  | {do: 'zoom'; ids: string[]}
  | {do: 'clear'};

/**
 * Whether a step is a big word ("style 2"): a note written large in the middle of the stage, not in the strip under it
 * and not on the case note, so whatever reads a scene's notes passes it over.
 */
export const isBigWord = (step: {do: string; big?: boolean}): boolean => step.do === 'note' && step.big === true;

/** An arrow between two boxes, written as a step names it. */
export const arrowRef = (from: string, to: string): string => `${from}>${to}`;

/**
 * The boxes, groups and arrows ("from>to") a step brings onto the stage of a diagram that is being built: what it
 * shows, drops, plugs in or snaps, sends a message over, lights up, stamps, marks or writes on. A `hide`, a `dim`, a
 * `clear` and a `zoom` (which only moves the camera) bring nothing in.
 */
export function namedBy(step: NamingStep): string[] {
  switch (step.do) {
    case 'show':
    case 'highlight':
    case 'pulse':
    case 'fail':
    case 'recover':
    case 'drop':
    case 'snap':
    case 'plug':
      return step.ids;
    case 'badge':
    case 'set':
    case 'store':
    case 'count':
    case 'stamp':
      return [step.id];
    case 'note':
      return step.near !== undefined ? [step.near] : [];
    case 'send':
      return [...step.path, ...step.path.slice(1).map((to, index) => arrowRef(step.path[index]!, to))];
    case 'broadcast':
      return [step.from, ...step.to, ...step.to.map((to) => arrowRef(step.from, to))];
    case 'hide':
    case 'dim':
    case 'clear':
    case 'zoom':
      return [];
  }
}

/** What of a diagram decides what stands on its stage: its boxes, arrows and groups, its steps in the order they happen, and how it starts. */
export type Standing = {
  nodes: ReadonlyArray<{id: string; hidden?: boolean}>;
  edges?: ReadonlyArray<{from: string; to: string; hidden?: boolean}>;
  groups?: ReadonlyArray<{id: string; hidden?: boolean}>;
  steps: readonly NamingStep[];
  build?: boolean;
  kept?: readonly string[];
};

/** The arrow between two boxes as the diagram declares it, whichever way round a step names it; null when there is none. */
export function declaredArrow(edges: Standing['edges'], a: string, b: string): string | null {
  for (const edge of edges ?? []) {
    if ((edge.from === a && edge.to === b) || (edge.from === b && edge.to === a)) return arrowRef(edge.from, edge.to);
  }
  return null;
}

/** A reference of a step as the key its thing is known by: an id, or an arrow the way round it is declared. */
export function keyOf(edges: Standing['edges'], ref: string): string {
  if (!ref.includes('>')) return ref;
  const [a, b] = ref.split('>') as [string, string];
  return declaredArrow(edges, a, b) ?? ref;
}

/** A reference and, for an arrow, the two boxes it joins: an arrow is only drawn between boxes that are there. */
export const withEnds = (ref: string): string[] => (ref.includes('>') ? [ref, ...ref.split('>')] : [ref]);

/**
 * What a diagram leaves standing when its scene ends: the keys of the boxes, groups and arrows that are on its
 * stage once every step has happened. A scene that goes on with the same picture, built, starts from these.
 */
export function standingAtEnd(visual: Standing): string[] {
  const kept = new Set(visual.kept ?? []);
  const on = new Set<string>();
  const starts = (key: string, hidden: boolean | undefined): void => {
    if (visual.build ? kept.has(key) : !hidden) on.add(key);
  };
  for (const node of visual.nodes) starts(node.id, node.hidden);
  for (const group of visual.groups ?? []) starts(group.id, group.hidden);
  for (const edge of visual.edges ?? []) starts(arrowRef(edge.from, edge.to), edge.hidden);
  for (const step of visual.steps) {
    if (step.do === 'hide') {
      for (const ref of step.ids) on.delete(keyOf(visual.edges, ref));
      continue;
    }
    // A diagram that is not being built only gains what is shown, dropped or plugged in, and what a message travels over.
    if (!visual.build && step.do !== 'show' && step.do !== 'drop' && step.do !== 'plug' && step.do !== 'send' && step.do !== 'broadcast') continue;
    for (const ref of namedBy(step)) {
      // Only an arrow the diagram has is brought in; a message between boxes with none between them brings the boxes.
      const refs = visual.build || step.do !== 'show' ? withEnds(ref) : [ref];
      for (const each of refs) {
        const key = keyOf(visual.edges, each);
        if (!key.includes('>') || declaredArrow(visual.edges, ...(key.split('>') as [string, string])) !== null) on.add(key);
      }
    }
  }
  return [...on].sort();
}

/** Whether two diagrams declare the same boxes in the same places and the same groups: the second can go on with the picture of the first. */
export const sameBoxes = (
  a: {layout?: string; rows: string[][]; groups?: ReadonlyArray<{id: string; members: string[]}>},
  b: {layout?: string; rows: string[][]; groups?: ReadonlyArray<{id: string; members: string[]}>},
): boolean => {
  const boxes = (v: typeof a): string => JSON.stringify([v.layout ?? 'rows', v.rows, (v.groups ?? []).map((group) => [group.id, group.members])]);
  return boxes(a) === boxes(b);
};

/** A step of a panel of code, as far as what it writes and marks goes. */
export type WritingStep = {do: 'show'; lines: number[]} | {do: 'mark'; lines: number[]} | {do: 'note'};

/**
 * What a panel of code has on it when its scene ends: the lines written in, and the lines the highlighter band is
 * over. A scene that goes on with the same listing starts from these.
 */
export function writtenAtEnd(visual: {steps: readonly WritingStep[]; kept?: {lines: readonly number[]; mark: readonly number[]}}): {lines: number[]; mark: number[]} {
  const lines = new Set(visual.kept?.lines ?? []);
  let mark = [...(visual.kept?.mark ?? [])];
  for (const step of visual.steps) {
    if (step.do === 'show') for (const line of step.lines) lines.add(line);
    if (step.do === 'mark') mark = [...step.lines];
  }
  return {lines: [...lines].sort((a, b) => a - b), mark: mark.sort((a, b) => a - b)};
}
