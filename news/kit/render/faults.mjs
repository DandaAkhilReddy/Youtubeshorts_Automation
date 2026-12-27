// Faults of a planned film that need no picture (kit.mjs check): words that leave too early, the other language's channel, the film's first picture.
const FEW = 15; // half a second
const EARLY = 2; // a word of the big line is there two frames before the voice (video/Layouts.tsx)
const ends = (w) => /[.?!…।]["'”’)]*$/u.test(w);

/** The big line of an "alone" moment: all its words, to the last one, and long enough to be read. `words`: words.json. */
export function bigFaults(plan, words) {
  const out = [];
  for (const m of plan.moments) {
    if (!m.big) continue;
    const last = m.big.rows.flat().at(-1);
    const k = words.findIndex((w) => w.frame === last.frame);
    const said = words[k];
    const over = said ? Math.round(said.end * 30) : last.frame;
    const M = `${plan.lang}, moment ${m.id}: the big line "${m.big.rows
      .flat()
      .map((w) => w.text)
      .join(' ')}"`;
    const more = 'Let the moment end at a later cue ("to")';
    if (m.to < over)
      out.push(
        `${M} leaves the picture at f${m.to}, before the voice has said its last word "${last.text}" (f${last.frame} to f${over}). ${more}`,
      );
    else if (m.to - last.frame + EARLY < FEW)
      out.push(
        `${M}: its last word "${last.text}" stands only ${m.to - last.frame + EARLY} frames, ${FEW} at least. ${more}`,
      );
    const next = words[k + 1];
    if (said && !ends(said.text) && next && next.scene === said.scene)
      out.push(
        `${M} stops in the middle of its sentence: the voice goes on with "${next.text}". Write the sentence to its end, or end the big line at the sentence before`,
      );
    if (m.big.then && m.to - m.big.then.frame < FEW)
      out.push(
        `${plan.lang}, moment ${m.id}: "${m.big.then.text}" stands only ${m.to - m.big.then.frame} frames, ${FEW} at least`,
      );
  }
  return out;
}

/** Until which frame a shot's picture stands, its closer shots with it. */
const runEnd = (plan, i) => {
  let end = plan.shots[i].to;
  for (const y of plan.shots.slice(i + 1)) {
    if (y.zero !== plan.shots[i].zero || y.from !== end) break;
    end = y.to;
  }
  return end;
};
/** A word or a number that an action brings and that is gone again in less than half a second. */
export function shortWords(plan) {
  const out = [];
  plan.shots.forEach((x, i) => {
    const end = runEnd(plan, i);
    for (const a of x.acts) {
      if (a.act === 'sound' || a.at < -900 || a.frame < x.from || a.frame >= x.to) continue;
      const number = a.act === 'count' && x.extra.count ? x.extra.count : null;
      const text = number
        ? `${number.before ?? ''}${number.to}${number.after ?? ''}`
        : typeof a.text === 'string'
          ? a.text
          : null;
      if (!text) continue;
      const off = x.acts.find((o) => o.act === 'off' && o.at > a.at);
      const until = a.until !== undefined ? x.zero + Math.round(a.until * 30) : null;
      // a number has to stand when it has arrived; a word from when it comes (its "until" takes it away)
      const from = number ? (until ?? a.frame + 33) : a.frame;
      const to = Math.min(
        end,
        off ? x.zero + Math.round(off.at * 30) : end,
        !number && a.act === 'tag' && until !== null ? until : end,
      );
      if (to - from < FEW)
        out.push(
          `${plan.lang}, shot ${x.id}: "${text}" (${a.act}) stands only ${Math.max(0, to - from)} frames, ${FEW} at least (half a second): nobody reads it. An earlier cue, or let the picture stand longer`,
        );
    }
  });
  return out;
}

const textsIn = (v) =>
  typeof v === 'string' ? [v] : v && typeof v === 'object' ? Object.values(v).flatMap(textsIn) : [];
const bare = (s) =>
  s
    .normalize('NFC')
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}@]/gu, '');
/** Words on the screen that name the channel of the other language. `channel`: the config's; `plates`: photos.json. */
export function otherChannel(plan, channel, plates) {
  const own = channel?.[plan.lang];
  if (!own) return []; // one channel for both languages
  const mine = new Set([own.title, own.handle].filter(Boolean).map(bare));
  const theirs = Object.entries(channel)
    .filter(([l]) => l !== plan.lang)
    .flatMap(([, c]) => [c.title, c.handle])
    .filter((n) => n && !mine.has(bare(n)));
  const hit = (list) => theirs.find((n) => list.some((s) => bare(s).includes(bare(n))));
  const out = [];
  const said = new Set();
  for (const x of plan.shots) {
    const name = hit(textsIn([x.screens, x.print, x.labels, x.extra, x.acts]));
    if (name)
      out.push(
        `${plan.lang}, shot ${x.id}: its words name "${name}", the channel of the other language; here it is "${own.title}"`,
      );
    for (const id of [x.plate, x.extra.other]) {
      const e = plates[id]?.real;
      if (!e || said.has(id)) continue;
      said.add(id);
      for (const r of [e, ...(e.of ?? []).map((y) => y.real)]) {
        const where =
          x.use !== 'art' /* it writes no source line */ && x.extra.source === undefined && hit([r.source ?? ''])
            ? ['source line', r.source]
            : hit([(r.words ?? []).map((w) => w.t).join(' ')])
              ? ['picture', 'words read on it']
              : null;
        if (where) {
          out.push(
            `${plan.lang}, shot ${x.id}: the ${where[0]} of ${id} names "${hit([where[1]]) ?? hit([(r.words ?? []).map((w) => w.t).join(' ')])}", the channel of the other language; here it is "${own.title}". A piece of its own for each language, or a "source" on the shot`,
          );
          break;
        }
      }
    }
  }
  for (const m of plan.moments)
    if (
      m.big &&
      hit([
        m.big.rows
          .flat()
          .map((w) => w.text)
          .join(' '),
        m.big.then?.text ?? '',
      ])
    )
      out.push(`${plan.lang}, moment ${m.id}: the big line names the channel of the other language`);
  return out;
}

/** The first picture of the film: `seen` as hostsOf(plan, {look: true}) gives it. Returns [problems, notes]. */
export function firstPicture(plan, seen, missing) {
  const x = plan.shots[0];
  const [out, notes] = [[], []];
  const P = `${plan.lang}, the first picture of the film (${x.id})`;
  const empty = (v, at) =>
    typeof v === 'string'
      ? v.trim() || /(^|\.)label$/.test(at)
        ? []
        : [at]
      : v && typeof v === 'object'
        ? Object.entries(v).flatMap(([k, y]) => empty(y, at ? `${at}.${k}` : k))
        : [];
  for (const at of empty(
    {
      ...x.extra,
      ...(Object.keys(x.screens).length ? {screen: x.screens} : {}),
      ...(Object.keys(x.print).length ? {print: x.print} : {}),
    },
    '',
  ))
    out.push(`${P}: "${at}" is empty`);
  const m = plan.moments.find((y) => y.from === 0);
  if (!m) return [out, plan.moments.length ? [`${P}: the presenter is not on it`] : notes];
  const s = seen[m.id];
  if (missing.some((t) => t.startsWith(`${m.id} `)))
    (Object.values(seen).some((y) => y.there && !y.line) ? out : notes).push(
      `${P}: the presenter's pictures of ${m.id} are missing, a grey figure would stand there`,
    );
  else if (s && s.offset < 0)
    out.push(`${P}: the presenter stands still for ${-s.offset} frames before the clip of ${m.id} begins`);
  return [out, notes];
}
