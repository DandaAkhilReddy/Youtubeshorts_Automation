/**
 * The order the messages of a scene go in, for the numbered badge a design may draw on each (`PacketProps.step`):
 * worked out from the storyboard alone, the same on every frame. The messages are numbered 1, 2, 3 in the order
 * their steps set off (a step's cue). Steps that set off on one cue go together and share their number: a number
 * says "this happens next", and two messages sent at the same moment are one moment. All the messages of one step
 * share its number too: the copies of a burst, the arms of a broadcast, every hop of one path.
 *
 * Whether a message is a reply is said by what it is, where the caller knows (`reply`: a diagram's message going
 * against the way its arrow was drawn, a sequence's message written as a reply). Where the caller does not, a
 * message coming back along an arrow an earlier message of the scene went out by is a reply.
 *
 * A scene with a single message numbers nothing: a lone "1" says no more than the message itself.
 */

/** A message's place in the order of its scene, and whether it comes back the way an earlier one went. */
export type StepOrder = {n: number; reply: boolean};

/**
 * The part of a step the order is worked out from: when it goes, the hops it makes (none for a step that sends
 * nothing), and, where the caller can tell from what the message is, whether it is a reply.
 */
export type OrderedStep = {
  frame: number;
  hops: ReadonlyArray<readonly [string, string]>;
  reply?: boolean | undefined;
  /** It takes no number (a message that travels as a thing): the hops it makes still say what a reply comes back along. */
  unnumbered?: boolean;
};

/** The fewest messages a scene numbers. */
export const LEAST_NUMBERED = 2;

/** The number of each step that sends a message, by its index among the steps. */
export function stepOrder(steps: readonly OrderedStep[]): Map<number, StepOrder> {
  const sending = steps.map((step, index) => ({...step, index})).filter((step) => step.hops.length > 0);
  const order = new Map<number, StepOrder>();
  if (sending.filter((step) => !step.unnumbered).length < LEAST_NUMBERED) return order;
  const sorted = [...sending].sort((a, b) => a.frame - b.frame || a.index - b.index);
  // Only messages that went at an earlier moment make one coming back a reply; those of the same moment go together.
  const went = new Set<string>();
  let n = 0;
  let at = Number.NaN;
  // Whether the moment being walked has been given its number.
  let numbered = false;
  let moment: string[] = [];
  for (const step of sorted) {
    if (step.frame !== at) {
      for (const hop of moment) went.add(hop);
      moment = [];
      numbered = false;
      at = step.frame;
    }
    if (!step.unnumbered) {
      if (!numbered) n += 1;
      numbered = true;
      const [from, to] = step.hops[0]!;
      order.set(step.index, {n, reply: step.reply ?? went.has(`${to}>${from}`)});
    }
    for (const [a, b] of step.hops) moment.push(`${a}>${b}`);
  }
  return order;
}

/** The hops of a path: each node to the next. */
export const pathHops = (path: readonly string[]): Array<readonly [string, string]> => path.slice(1).map((to, k) => [path[k]!, to] as const);

/**
 * Whether a message making this hop is a reply by what it is: it goes against the way the arrow between the two was
 * drawn (an arrow from `to` to `from`), whether that arrow has a head at both ends or not. Undefined where no arrow
 * joins the two, or where arrows were drawn both ways: then the scene decides (`stepOrder`).
 */
export function againstArrow(hop: readonly [string, string], edges: ReadonlyArray<{from: string; to: string}>): boolean | undefined {
  const [from, to] = hop;
  const forward = edges.some((edge) => edge.from === from && edge.to === to);
  const backward = edges.some((edge) => edge.from === to && edge.to === from);
  return forward === backward ? undefined : backward;
}
