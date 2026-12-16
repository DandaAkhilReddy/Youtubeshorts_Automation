/**
 * The order the messages of a scene go in, for the numbered badge a design may draw on each (`PacketProps.step`):
 * worked out from the storyboard alone, the same on every frame. The messages are numbered 1, 2, 3 in the order
 * their steps set off (a step's cue; two on one cue in the order the storyboard lists them). All the messages of one
 * step share its number: the copies of a burst, the arms of a broadcast, every hop of one path. A message coming back
 * along an arrow an earlier message of the scene went out by is a reply.
 *
 * A scene with a single message numbers nothing: a lone "1" says no more than the message itself.
 */

/** A message's place in the order of its scene, and whether it comes back the way an earlier one went. */
export type StepOrder = {n: number; reply: boolean};

/** The part of a step the order is worked out from: when it goes, and the hops it makes (none for a step that sends nothing). */
export type OrderedStep = {frame: number; hops: ReadonlyArray<readonly [string, string]>};

/** The fewest messages a scene numbers. */
export const LEAST_NUMBERED = 2;

/** The number of each step that sends a message, by its index among the steps. */
export function stepOrder(steps: readonly OrderedStep[]): Map<number, StepOrder> {
  const sending = steps.map((step, index) => ({...step, index})).filter((step) => step.hops.length > 0);
  const order = new Map<number, StepOrder>();
  if (sending.length < LEAST_NUMBERED) return order;
  const sorted = [...sending].sort((a, b) => a.frame - b.frame || a.index - b.index);
  const went = new Set<string>();
  sorted.forEach((step, k) => {
    const [from, to] = step.hops[0]!;
    order.set(step.index, {n: k + 1, reply: went.has(`${to}>${from}`)});
    for (const [a, b] of step.hops) went.add(`${a}>${b}`);
  });
  return order;
}

/** The hops of a path: each node to the next. */
export const pathHops = (path: readonly string[]): Array<readonly [string, string]> => path.slice(1).map((to, k) => [path[k]!, to] as const);
