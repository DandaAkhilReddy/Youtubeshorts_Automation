// What a stretch of a plan is drawn from, counted from its first frame, so that a scene that only moved keeps its fingerprint.
// Only the plan's own frame numbers move with it. What an author wrote (screens, print, arguments of actions) stays as it is:
// a clock's "from" or the "words" of a screen are content, not times of the film.
const less = (p, keys, o) => ({
  ...o,
  ...Object.fromEntries(keys.filter((k) => typeof o[k] === 'number').map((k) => [k, o[k] - p])),
});
/** A piece of our own effects (its plate says so) is a finished picture: its "sound" actions are only heard, so another sound asks for no new drawing. */
const seen = (shot) =>
  String(shot.plate ?? '').includes('.vfx-') ? shot.acts.filter((a) => a.act !== 'sound') : shot.acts;
/** A planned shot from frame `p` on; the spoken words and the idea (`about`) are not drawn. */
export const shotFrom = (p, {words: _w, about: _a, source: _s, ...shot}) => ({
  ...less(p, ['from', 'to', 'zero'], shot),
  acts: seen(shot).map((a) => less(p, ['frame'], a)),
  ...(shot.cross ? {cross: crossFrom(p, shot.cross)} : {}),
});
/** A crossing of the wide film: its times count from the film's beginning, its second machine is a shot like any other. */
const crossFrom = (p, cross) => ({
  ...less(p, ['opens'], cross),
  message: cross.message && less(p, ['at'], cross.message),
  other: cross.other && shotFrom(p, cross.other),
});
export const cardFrom = (p, card) => ({
  ...less(p, ['from', 'to'], card),
  tokens: card.tokens.map((x) => less(p, ['frame'], x)),
});
/** The big line of an "alone" moment. */
const bigFrom = (p, big) =>
  big && {
    ...less(p, ['hit'], big),
    rows: big.rows.map((r) => r.map((w) => less(p, ['frame'], w))),
    ...(big.then ? {then: less(p, ['frame'], big.then)} : {}),
  };
/** Everything of `plan` that is seen from frame `from` to `to`. */
export const drawnFrom = (plan, from, to) => {
  const shots = plan.shots.filter((s) => s.from < to && s.to > from);
  const m = plan.moments.find((x) => x.from < to && x.to > from);
  return [
    shots.map((s) => shotFrom(from, s)),
    plan.cards.filter((c) => c.to > from && c.from < to).map((c) => cardFrom(from, c)),
    plan.gold,
    plan.clock,
    m
      ? {
          from: m.from - from,
          to: m.to - from,
          first: m.from === 0,
          ...(m.style ? {style: m.style, room: m.room, near: m.near, big: bigFrom(from, m.big)} : {}),
          ...(m.rise ? {rise: true} : {}),
          ...(m.sink ? {sink: true} : {}),
          ...(plan.format === 'wide' ? {side: m.side, end: m.end, stay: m.stay} : {}),
        }
      : null,
    ...(plan.format === 'wide' ? ['wide'] : []),
    ...(plan.form ? [plan.form] : []),
    ...(plan.upper ? [plan.upper] : []),
  ];
};
