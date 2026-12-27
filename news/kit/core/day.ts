/**
 * The full video of a day: one wide plan made from the finished plans of its Shorts. Pure data in, data out.
 *
 *   joinDay   the day file (<data>/<name>/day.json) + plans and words of the Shorts in one language -> plan and words
 *   newDay    writes the day file of any day by the rules of "For every day", from the three Shorts alone
 *   chapterList, subtitles, tableOf   what YouTube and people read
 *
 * Everything is cut by scene and shot ids, so each language finds its own frames. A frame of a Short that is used is moved,
 * never retimed: `runs` says which stretch of which voice lies where (audio/join.py cuts the voice from it).
 */
import {captionCards} from './captions';
import type {MusicPart, PlannedMusic} from './music';
import {LINE_MAX, setStage} from './zones';
import {type Hush, roomsOf} from './sounds';
import type {CaptionRules, Card, Lang, Photos, Plan, PlannedMoment, PlannedShot, Sound, Word} from './types';

/** A text, or one per language. */
export type Text = string | Partial<Record<Lang, string>>;
type Ids = string[] | Partial<Record<Lang, string[]>>;
export type DayItem = {
  /** Only in these languages: where one is too short without it, or too long with it. */
  only?: Lang[];
  /** Its beginning is a line in the list of chapters under the video. */
  mark?: Text;
} & (
  | {
      chapter: number;
      title: Text;
      plate: string;
      /** 75 (2.5 s). */ frames?: number;
      crop?: string;
      /** A small line under the title: where the story goes back to. */ line?: Text;
    }
  | {
      film: string;
      /** A scene or a shot id; the first of it. */ from: string;
      /** The last of it; without it: to the end of the scene of `from`. */ to?: string;
      /** Scenes and shots that are left out, voice and picture. */ drop?: Ids;
      /** Shots whose picture is left out: the one before stays, the voice goes on. */ still?: Ids;
    }
);
export type Day = {
  film: string;
  format: 'wide';
  gold: string;
  clock?: string;
  /** Tomorrow's topic, on the last subscribe card. */
  next?: string;
  items: DayItem[];
  /** Frames the last picture stays, for YouTube's end screen. */
  end?: {hold: number};
  /** Crossings of a message between two machines, at most; 0: none. */
  crossings?: number;
  /** Time to think: frames of silence after a shot that asks something, by its id here ("2.quiz.3"). The picture stays, a countdown runs longer. Not while the presenter is there. */
  think?: Record<string, number | Partial<Record<Lang, number>>>;
  /** Who receives the order (two lines) on every parcel with the day's value, whichever Short it comes from: one story, one name. */
  to?: string;
  /** A text on the screens that has another name in this film, whole texts only: {"Customer": "Priya"}. */
  names?: Record<string, string>;
  /** Seconds it may last, least and most. YouTube places advertisements in the middle from 8:00 on. */
  length?: [number, number];
  /** false: no music. */
  music?: boolean;
  fix?: Record<string, unknown>;
};
/** What is known of a Short in one language. */
export type Short = {
  plan: Plan;
  words: Word[];
  rules?: CaptionRules;
  /** Shot ids the author marked `optional`. */ optional?: string[];
};
/** Frames `from` to `to` of a Short lie at `at` of the full video; no `film`: silence. */
export type Run = {film?: string; from: number; to: number; at: number};
export type FullPlan = Plan & {format: 'wide'; runs: Run[]; marks: {frame: number; title: string}[]};

const CHAPTER = 75;
/** Before a chapter everything but the voice is silent for so long (the pause of the Short has at least so much). */
const HUSH = 9;
const BEAT = 18;
/** The presenter stays so long after their last word before they go down. */
const AFTER_WORD = 12;
export const LENGTH: [number, number] = [482, 510];

const say = (t: Text | undefined, lang: Lang): string => (typeof t === 'string' ? t : (t?.[lang] ?? t?.en ?? ''));
const ids = (v: Ids | undefined, lang: Lang): string[] => (Array.isArray(v) ? v : (v?.[lang] ?? []));
/** Sounds that would cover the end of a word. */
const HEAVY = /^(power_|stamp_)/;
const ends = (w: Word) => /[.?!…]["”']?$/u.test(w.text);
const secs = (f: number) => f / 30;

const frames = (v: number | Partial<Record<Lang, number>> | undefined, lang: Lang): number =>
  typeof v === 'number' ? v : (v?.[lang] ?? 0);
const lastOf = (s: Short) => s.plan.shots[s.plan.shots.length - 1]!.to;
/** Whole texts with another name in this film. */
const named = (v: unknown, names: Record<string, string>): unknown =>
  typeof v === 'string'
    ? (names[v] ?? v)
    : Array.isArray(v)
      ? v.map((x) => named(x, names))
      : v && typeof v === 'object'
        ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, k === 'app' ? x : named(x, names)]))
        : v;
/** A topic in at most two rows, as even as they go. */
const twoRows = (s: string): string => {
  const all = s.split(' ');
  const ways = all.slice(1).map((_, i) => [all.slice(0, i + 1).join(' '), all.slice(i + 1).join(' ')]);
  return s.length <= 9 || !ways.length
    ? s
    : ways.sort((a, b) => Math.max(...a.map((x) => x.length)) - Math.max(...b.map((x) => x.length)))[0]!.join('\n');
};

/** The shots of an item, in the Short's order, and what is wrong with it. */
function shotsOf(
  item: Extract<DayItem, {film: string}>,
  short: Short,
  lang: Lang,
  known: (id: string) => boolean,
  problems: string[],
): {shots: PlannedShot[]; still: Set<string>} {
  const {shots} = short.plan;
  const where = `${item.film} "${item.from}"`;
  const at = (id: string, last: boolean) => {
    const hit = shots.map((s, i) => (s.id === id || s.scene === id ? i : -1)).filter((i) => i >= 0);
    return hit.length ? hit[last ? hit.length - 1 : 0]! : -1;
  };
  for (const id of [...ids(item.drop, lang), ...ids(item.still, lang)])
    if (!known(id)) problems.push(`${where}: there is no scene or shot "${id}"`);
  const a = at(item.from, false);
  // a shot that one language left out: the last one before it
  const to = item.to ?? shots[a]?.scene ?? item.from;
  let b = at(to, true);
  if (b < 0 && known(to) && /\.\d+$/.test(to)) {
    const [scene, n] = [to.slice(0, to.lastIndexOf('.')), Number(to.slice(to.lastIndexOf('.') + 1))];
    b = shots.reduce((r, s, i) => (s.scene === scene && Number(s.id.slice(scene.length + 1)) < n ? i : r), -1);
  }
  if (a < 0 || b < a) {
    problems.push(
      `${where} to "${to}": ${a < 0 ? `there is no scene or shot "${item.from}"` : b < 0 ? `there is no scene or shot "${to}"` : 'it ends before it begins'} (scenes: ${[...new Set(shots.map((s) => s.scene))].join(' ')})`,
    );
    return {shots: [], still: new Set()};
  }
  const out = new Set(ids(item.drop, lang));
  return {
    shots: shots.slice(a, b + 1).filter((s) => !out.has(s.id) && !out.has(s.scene)),
    still: new Set(ids(item.still, lang)),
  };
}

/**
 * The plan of the full video, before the wide framing (`settleWide`) and the crossings. `films`: by name, in this
 * language; `known`: whether a Short has this scene or shot in any language, so that a mistyped id is told from one that this language left out.
 */
export function joinDay(
  day: Day,
  lang: Lang,
  films: Record<string, Short>,
  photos: Photos,
  known: (film: string, id: string) => boolean,
): {plan: FullPlan; words: Word[]} {
  setStage('wide');
  const problems: string[] = [];
  const notes: string[] = [];
  const [shots, moments, cards, sounds, hushes, runs, marks, words]: [
    PlannedShot[],
    PlannedMoment[],
    Card[],
    Sound[],
    Hush[],
    Run[],
    FullPlan['marks'],
    Word[],
  ] = [[], [], [], [], [], [], [], []];
  const order = [...new Set(day.items.flatMap((x) => ('film' in x ? [x.film] : [])))];
  let at = 0;
  /** Where each Short's shots went: for the music. */
  const chapters: {frame: number; to: number}[] = [];

  /** One unbroken stretch of a Short: everything in it moves by the same number of frames. */
  const take = (film: string, list: PlannedShot[], still: Set<string>) => {
    const short = films[film]!;
    const n = order.indexOf(film) + 1;
    const [from, to] = [list[0]!.from, list[list.length - 1]!.to];
    const by = at - from;
    const name = (id: string) => `${n}.${id}`;
    const gone = new Map<string, string>(); // shots without a picture of their own -> the one that stays
    const optional = new Set(short.optional ?? []);
    let last: PlannedShot | null = null;
    for (const s of list) {
      const long = s.to - s.from;
      // a closer view of the same picture that hardly stands: the camera does not start for it
      const brief =
        last &&
        s.enter === 'closer' &&
        optional.has(s.id) &&
        last.plate === s.plate &&
        last.moment === (s.moment && `${n}${s.moment}`) &&
        long < 24;
      if (last && (still.has(s.id) || brief)) {
        last.to = s.to + by;
        if (brief) last.acts = s.acts.map((a) => ({...a, frame: a.frame + by}));
        else last.moment ??= s.moment && `${n}${s.moment}`;
        gone.set(s.id, last.id);
        continue;
      }
      last = {
        ...s,
        id: name(s.id),
        scene: name(s.scene),
        from: s.from + by,
        to: s.to + by,
        zero: s.zero + by,
        acts: s.acts.map((a) => ({...a, frame: a.frame + by})),
        moment: s.moment && `${n}${s.moment}`,
        source: [film, s.from],
      } as PlannedShot;
      shots.push(last);
    }
    // the words of the frames that stay, and their captions, cut into lines within this stretch
    const own = short.words
      .filter((w) => w.frame >= from && w.frame < to)
      .map((w) => ({
        ...w,
        scene: name(w.scene),
        start: w.start + secs(by),
        end: w.end + secs(by),
        frame: w.frame + by,
      }));
    for (const w of short.words)
      for (const cut of [from, to]) {
        if (cut === 0 || cut >= short.plan.frames) continue;
        if (w.start * 30 < cut - 0.5 && w.end * 30 > cut + 1.5)
          problems.push(`${film} f${cut}: the cut goes through the word "${w.text}"`);
      }
    if (!own.length) notes.push(`${film} f${from}-${to}: nobody speaks there`);
    // a stretch ends with a sentence: half a sentence is a cut in the wrong place
    const spoke = own[own.length - 1];
    if (spoke && !ends(spoke) && (short.words.find((w) => w.frame >= to) || lastOf(short) !== to))
      problems.push(
        `${film} f${to}: what is kept ends in the middle of a sentence ("... ${own
          .slice(-4)
          .map((w) => w.text)
          .join(' ')}"): drop its beginning too, or keep its end`,
      );
    own.forEach((w) => words.push({...w, i: words.length}));
    const local = own.map((w) => ({...w, start: w.start - secs(at), end: w.end - secs(at), frame: w.frame - at}));
    const spans = short.plan.moments
      .filter((m) => m.to > from && m.from < to)
      .map((m) => ({from: m.from - from, to: m.to - from}));
    const cut = captionCards(local, short.rules, to - from, lang, {spans, max: LINE_MAX});
    problems.push(...cut.problems);
    cards.push(
      ...cut.cards.map((c) => ({
        ...c,
        from: (at ? Math.max(0, c.from, c.tokens[0]!.frame - 6) : Math.max(0, c.from)) + at,
        /* the first words of a stretch wait for their voice: they may be an answer */ to:
          Math.min(c.to, to - from) + at,
        tokens: c.tokens.map((t) => ({...t, frame: t.frame + at})),
      })),
    );
    // what is heard: with its shot; nothing runs on into a stretch that is left out
    const kept = new Set(list.map((s) => s.id));
    for (const s of short.plan.sounds)
      if (kept.has(s.shot) && !still.has(s.shot) && s.frame < to)
        sounds.push({
          ...s,
          frame: Math.max(from, s.frame) + by,
          shot: gone.get(s.shot) ?? name(s.shot),
          ...(s.until !== undefined ? {until: Math.min(s.until, to) + by} : {}),
        });
    for (const h of short.plan.hushes)
      if (h.from >= from && h.from < to) hushes.push({...h, from: h.from + by, to: Math.min(h.to, to) + by});
    // the presenter: what is there of each moment
    for (const m of short.plan.moments) {
      const [a, b] = [Math.max(m.from, from), Math.min(m.to, to)];
      if (b <= a) continue;
      const id = `${n}${m.id}`;
      if (moments.some((x) => x.id === id)) {
        problems.push(`${id}: something is cut out of its middle; the presenter's lips would not fit. Cut at its edge`);
        continue;
      }
      const theirs = short.words.filter((w) => w.frame >= a && w.frame < b);
      moments.push({
        ...m,
        id,
        from: a + by,
        to: b + by,
        frames: b - a,
        seconds: Math.round(((b - a) / 30) * 1000) / 1000,
        shots: shots.filter((s) => s.moment === id).map((s) => s.id),
        says: theirs.map((w) => w.text).join(' '),
        words: theirs.map((w) => ({
          text: w.text,
          start: Math.round((w.start + secs(by)) * 1000) / 1000,
          end: Math.round((w.end + secs(by)) * 1000) / 1000,
        })),
      });
      if (b - a < 24) problems.push(`${id}: only ${b - a} frames of it are left: too short to come and go`);
    }
    const before = runs[runs.length - 1];
    if (before && before.film === film && before.to === from) before.to = to;
    else runs.push({film, from, to, at});
    at += to - from;
  };

  /** Silence after a question: the last picture stays, its countdown and its caption with it. */
  const pauses: {id: string; n: number; from: number}[] = [];
  const think = (id: string) => {
    const [n, s] = [frames(day.think?.[id], lang), shots[shots.length - 1]!];
    if (!n) return;
    if (s.moment)
      return void problems.push(
        `think: the presenter is in ${id}; their lips would stand still. Take the shot after them`,
      );
    if (s.id !== id) return void problems.push(`think: ${id} has no picture of its own here; name ${s.id}`);
    pauses.push({id, n, from: at});
    s.to += n;
    const c = cards[cards.length - 1];
    if (c && at - c.to <= 60) c.to = at + n;
    runs.push({from: 0, to: n, at});
    let ring = false;
    for (const a of sounds)
      if (a.until !== undefined && a.until >= at - 12 && a.frame >= s.zero && a.until <= at) {
        a.until += n;
        ring ||= a.sound === 'quiz_tick';
      }
    if (!ring)
      for (let f = at + 4; f < at + n - 6; f += 15)
        sounds.push({frame: f, sound: 'tick', db: -25, shot: id, why: 'think'});
    at += n;
  };

  for (const item of day.items) {
    if (item.only && !item.only.includes(lang)) continue;
    if (item.mark) marks.push({frame: at, title: say(item.mark, lang)});
    if ('chapter' in item) {
      const [long, title, id] = [item.frames ?? CHAPTER, say(item.title, lang), `${item.chapter}.chapter`];
      if (!photos.plates[item.plate]) problems.push(`chapter ${item.chapter}: there is no photograph "${item.plate}"`);
      if (!title) problems.push(`chapter ${item.chapter}: no title in "${lang}"`);
      if (typeof item.title === 'object' && !item.title[lang])
        problems.push(`chapter ${item.chapter}: its title is not written in "${lang}" yet`);
      marks.push({frame: at, title});
      const spoken = words[words.length - 1];
      const quiet = Math.max(at - HUSH, spoken ? Math.ceil(spoken.end * 30) : 0);
      if (at) hushes.push({from: quiet, to: at, db: null, stop: true});
      if (spoken && quiet - spoken.end * 30 >= 14)
        sounds.push({
          frame: Math.ceil(spoken.end * 30) + 2,
          sound: 'riser_soft',
          db: -21,
          shot: id,
          why: 'chapter',
          until: quiet,
        });
      sounds.push({frame: at, sound: 'bigline', db: -13, shot: id, why: 'chapter'});
      shots.push({
        id,
        scene: id,
        from: at,
        to: at + long,
        zero: at,
        use: 'chapter',
        plate: item.plate,
        crop: item.crop ?? 'mid',
        move: 'in',
        enter: 'cut',
        screens: {},
        print: {},
        acts: [],
        keep: 'none',
        about: title,
        words: '',
        moment: null,
        extra: {n: item.chapter, title, ...(item.line ? {line: say(item.line, lang)} : {})},
      });
      runs.push({from: 0, to: long, at});
      chapters.push({frame: at, to: at + long});
      at += long;
      continue;
    }
    const short = films[item.film];
    if (!short) {
      problems.push(`there is no Short "${item.film}"`);
      continue;
    }
    const got = shotsOf(item, short, lang, (id) => known(item.film, id), problems);
    let part: PlannedShot[] = [];
    for (const s of got.shots) {
      if (part.length && part[part.length - 1]!.to !== s.from) {
        take(item.film, part, got.still);
        part = [];
      }
      part.push(s);
      const id = `${order.indexOf(item.film) + 1}.${s.id}`;
      if (frames(day.think?.[id], lang)) {
        take(item.film, part, got.still);
        part = [];
        think(id);
      }
    }
    if (part.length) take(item.film, part, got.still);
  }

  // a countdown goes on through the pause; what follows it in the same picture (a closer shot) keeps the same clock
  for (const {id, n, from} of pauses) {
    const k = shots.findIndex((s) => s.id === id);
    const zero = shots[k]!.zero;
    for (let i = k; shots[i] && (i === k || (shots[i]!.enter === 'closer' && shots[i]!.zero === zero + n)); i++) {
      const s = shots[i]!;
      const later = i > k;
      if (later) s.zero = zero;
      s.acts = s.acts.map((a) => {
        const f = later ? (a.frame - n < from ? a.frame - n : a.frame) : a.frame >= from ? a.frame + n : a.frame;
        const end = typeof a.until === 'number' ? zero + a.until * 30 : null;
        return {
          ...a,
          frame: f,
          ...(Math.abs(a.at) < 100 ? {at: (f - zero) / 30} : {}),
          ...(end !== null && f < from && end > from - 12 ? {until: a.until! + n / 30} : {}),
        };
      });
    }
  }
  for (const id of Object.keys(day.think ?? {}))
    if (
      frames(day.think![id], lang) &&
      !pauses.some((p) => p.id === id) &&
      !problems.some((p) => p.startsWith('think') && p.includes(id))
    )
      problems.push(`think: there is no shot "${id}" in this film`);
  // one story, one name
  for (const s of shots) {
    if (day.to && s.use === 'parcel' && String(s.extra.title ?? '').includes(day.gold))
      s.extra = {...s.extra, to: day.to};
    if (day.names) s.screens = named(s.screens, day.names) as PlannedShot['screens'];
  }
  // a machine or a stamp under a word that is still being said: softer, on its frame (the picture shows it)
  for (const s of sounds)
    if (HEAVY.test(s.sound) && words.some((w) => w.frame <= s.frame && w.end * 30 > s.frame + 4)) s.db -= 4;

  const last = shots[shots.length - 1];
  const spokenTo = Math.ceil((words[words.length - 1]?.end ?? 0) * 30);
  if (day.end && last) {
    // room for YouTube's end screen: the presenter finishes and goes, the last picture stays
    const m = moments[moments.length - 1];
    last.to += day.end.hold;
    runs.push({from: 0, to: day.end.hold, at});
    at = last.to;
    if (m && last.moment === m.id) {
      m.end = true;
      m.to = Math.min(at, Math.max(m.to, spokenTo + AFTER_WORD));
      m.frames = m.to - m.from;
      m.seconds = Math.round((m.frames / 30) * 1000) / 1000;
    } else notes.push('the presenter is not in the last picture: say "still" for what follows their last sentence');
  }
  // tomorrow's topic only on the last card, and nowhere the next Short's
  const goodbye = last?.scene;
  for (const s of shots)
    for (const [k, screen] of Object.entries(s.screens))
      if (screen.app === 'channel') {
        const {next: _next, ...rest} = screen;
        s.screens = {...s.screens, [k]: s.scene === goodbye && day.next ? {...rest, next: day.next} : rest};
        if (s.scene !== goodbye) s.acts = s.acts.filter((a) => a.act !== 'next');
      }
  // tomorrow's parcel: "NEXT" and the topic in large letters
  if (day.next)
    for (const s of shots)
      if (s.use === 'next' && s.scene === goodbye)
        s.extra = {...s.extra, over: 'NEXT', title: twoRows(day.next.toUpperCase()), bars: false};
  const music = day.music === false ? null : musicOf(at, words, chapters, lastTake(day, order, shots), notes);
  // the opening is shorter than YouTube's ten seconds: its line goes on to the end of the first card
  const first = chapters[0];
  if (first && marks[0]?.frame === 0 && marks[1]?.frame === first.frame && first.frame < 300) {
    if (first.to >= 300) marks[1].frame = first.to;
    else (marks.shift(), (marks[0]!.frame = 0));
  }
  const plan: FullPlan = {
    film: day.film,
    format: 'wide',
    lang,
    estimated: order.some((f) => films[f]?.plan.estimated),
    fps: 30,
    frames: at,
    gold: day.gold,
    clock: day.clock ?? '',
    voice: 'voice.wav',
    moved: [],
    lines: [],
    shots,
    moments,
    cards,
    sounds: sounds.sort((a, b) => a.frame - b.frame),
    rooms: roomsOf(shots, photos),
    hushes: hushes.sort((a, b) => a.from - b.from),
    ...(music ? {music} : {}),
    dropped: [],
    notes,
    problems,
    runs,
    marks,
  };
  const [least, most] = day.length ?? LENGTH;
  if (secs(at) < least || secs(at) > most)
    problems.push(`it lasts ${clockOf(at)}; it has to be ${clockOf(least * 30)} to ${clockOf(most * 30)}`);
  return {plan, words};
}

// ---------------------------------------------------------------- music

/** The first frame of the moved "why" and of the last `next` and `outro`. */
const lastTake = (day: Day, order: string[], shots: PlannedShot[]) => {
  const first = (scene: string) => shots.find((s) => s.scene === scene)?.from;
  return {
    why: first('1.why') ?? first('1.recap'),
    next: first(`${order.length}.next`),
    outro: first(`${order.length}.outro`),
  };
};
/**
 * "thin" under the opening until "Here's how", then a stop. "soft" from each chapter's cut, 6 s into the chapter, then it
 * rings out. "soft" again from the moved question to the last pause; a real stop before the question that stays open;
 * "news" from the goodbye to the end. No music under the explanations.
 */
function musicOf(
  frames: number,
  words: Word[],
  chapters: {frame: number; to: number}[],
  end: {why?: number; next?: number; outro?: number},
  notes: string[],
): PlannedMusic {
  const parts: PlannedMusic['parts'] = [];
  const part = (
    from: number,
    to: number,
    mood: MusicPart['mood'],
    enter: 'cut' | 'soft',
    leave: 'stop' | 'ring',
    byEnd = false,
    gain = 0,
  ) => {
    const beats = Math.floor((to - from) / BEAT);
    if (beats < 4) return void notes.push(`music: f${from}-${to} is too short for "${mood}"`);
    const a = byEnd ? to - beats * BEAT : from; // the stop has to be on its frame: the first beat gives way
    const prev = parts[parts.length - 1];
    if (prev && prev.to > a) {
      // one gives way to the next, on a beat
      prev.beats = Math.floor((a - prev.from) / BEAT);
      prev.to = prev.from + prev.beats * BEAT;
      if (prev.beats < 4) parts.pop();
    }
    parts.push({from: a, to: a + beats * BEAT, beats, mood, enter, leave, ...(gain ? {gain} : {})});
  };
  /** The last sentence that begins before `frame`: the pause in front of it. */
  const pause = (a: number, b: number): number | null => {
    const inside = words.filter((w) => w.frame >= a && w.frame < b);
    const k = inside
      .map((w, i) => (i > 0 && ends(inside[i - 1]!) ? i : -1))
      .filter((i) => i >= 0)
      .pop();
    return k === undefined ? null : Math.round(inside[k - 1]!.end * 30) + 1;
  };
  const opening = chapters[0] && pause(0, chapters[0].frame);
  if (opening) part(0, opening, 'thin', 'soft', 'stop', true);
  for (const c of chapters) part(c.frame, c.to + 180, 'soft', 'cut', 'ring', false, 3);
  if (end.why !== undefined && end.outro !== undefined && end.next !== undefined) {
    const stop = pause(end.next, end.outro);
    if (stop) part(end.why, stop, 'soft', 'soft', 'stop', true);
  }
  if (end.outro !== undefined) part(end.outro, frames, 'news', 'cut', 'ring');
  return {bpm: 100, level: -18, parts};
}

// ---------------------------------------------------------------- what people and YouTube read

export const clockOf = (frame: number): string => {
  const s = Math.floor(frame / 30);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};
/** The list for YouTube's description. YouTube takes it only when it begins at 0:00, has three lines and none is shorter than ten seconds. */
export function chapterList(plan: FullPlan): {text: string; problems: string[]} {
  const {marks} = plan;
  const problems: string[] = [];
  if (plan.frames < 9000) return {text: marks.map((m) => `${clockOf(m.frame)} ${m.title}`).join('\n') + '\n', problems}; // an example, not a day
  if (marks[0]?.frame !== 0) problems.push('the list of chapters has to begin at 0:00: give the first item a "mark"');
  if (marks.length < 3) problems.push('YouTube needs three chapters');
  marks.forEach((m, i) => {
    const long = Math.floor((marks[i + 1]?.frame ?? plan.frames) / 30) - Math.floor(m.frame / 30);
    if (long < 10) problems.push(`chapter "${m.title}" is ${long} s long; YouTube needs 10`);
  });
  return {text: marks.map((m) => `${clockOf(m.frame)} ${m.title}`).join('\n') + '\n', problems};
}

const stamp = (s: number) => {
  const ms = Math.max(0, Math.round(s * 1000));
  const p = (v: number, n = 2) => String(Math.floor(v)).padStart(n, '0');
  return `${p(ms / 3600000)}:${p((ms % 3600000) / 60000)}:${p((ms % 60000) / 1000)},${p(ms % 1000, 3)}`;
};
const LINE = 42;
/** Letters as they are seen: a sign over or under a Telugu letter takes no room. */
const seen = (s: string) => [...s.replace(/\p{Mn}/gu, '')].length;
/** Subtitles (.srt) for YouTube: the captions of the film, put together into at most two lines and one sentence. */
export function subtitles(plan: Plan): string {
  type Cue = {from: number; to: number; parts: string[]};
  const cues: Cue[] = [];
  /** How bad a break is: uneven rows; good after a comma; a Telugu ending ("order | ని") never begins a row. */
  const worse = ([a, b]: readonly [string, string]) =>
    Math.abs(seen(a) - seen(b)) - (/[,:]$/.test(a) ? 14 : 0) + (/^[\u0C00-\u0C7F]{1,3}([\s,.?!]|$)/u.test(b) ? 60 : 0);
  const rows = (parts: string[]): string[] | null => {
    const text = parts.join(' ');
    if (seen(text) <= LINE) return [text];
    const all = text.split(' ');
    const cuts = all
      .map((_, i) => [all.slice(0, i).join(' '), all.slice(i).join(' ')] as const)
      .filter(([a, b]) => a && seen(a) <= LINE && seen(b) <= LINE);
    const best = cuts.sort((x, y) => worse(x) - worse(y))[0];
    return best ? [...best] : null;
  };
  for (const c of plan.cards) {
    const m = cues[cues.length - 1];
    const from = c.tokens[0]!.frame;
    if (
      m &&
      !/[.?!…]$/u.test(m.parts[m.parts.length - 1]!) &&
      from - m.to <= 6 &&
      c.to - m.from <= 165 &&
      rows([...m.parts, c.text])
    ) {
      m.parts.push(c.text);
      m.to = c.to;
    } else cues.push({from, to: c.to, parts: [c.text]});
  }
  cues.forEach((c, i) => {
    const next = cues[i + 1]?.from ?? plan.frames;
    c.to = Math.min(next, Math.max(c.to, c.from + 24));
    if (next - c.to < 8) c.to = next;
  });
  return cues
    .map(
      (c, i) =>
        `${i + 1}\n${stamp(secs(c.from))} --> ${stamp(secs(c.to))}\n${(rows(c.parts) ?? [c.parts.join(' ')]).join('\n')}\n`,
    )
    .join('\n');
}
/** The film in lines: what is seen and heard from when to when, one line a scene. */
export function tableOf(plan: FullPlan, words: Word[]): {at: string; seconds: number; id: string; says: string}[] {
  const out: {from: number; to: number; id: string}[] = [];
  for (const s of plan.shots) {
    const l = out[out.length - 1];
    if (l?.id === s.scene) l.to = s.to;
    else out.push({from: s.from, to: s.to, id: s.scene});
  }
  return out.map((x) => ({
    at: clockOf(x.from),
    seconds: Math.round((x.to - x.from) / 3) / 10,
    id: x.id,
    says:
      plan.shots.find((s) => s.scene === x.id)!.use === 'chapter'
        ? `chapter: ${plan.shots.find((s) => s.scene === x.id)!.about}`
        : words
            .filter((w) => w.frame >= x.from && w.frame < x.to)
            .map((w) => w.text)
            .join(' '),
  }));
}

// ---------------------------------------------------------------- the day file of any day

export type NewDay = {
  film: string;
  films: [string, string, string];
  next: string;
  /** Per chapter. */ titles: Text[];
  plates: string[];
  /** Scenes that explain a thing twice, "film.scene" or "film.shot". */ drop?: string[];
  /** The first to go when it gets too long. */ spare?: string[];
  opening?: Text;
  closing?: Text;
  length?: [number, number];
  hold?: number;
  gold: string;
  clock?: string;
};
/** Frames of silence after a question with cards. */
const THINK = 40;
const DAY_ONE = /^day$/i;
const COMMENT = /comments?\b/i;

/**
 * The rules of the plan ("For every day"), for any three Shorts in the channel's form (hook, ..., ask, ..., why, recap, next, outro):
 * the opening of 1 whole; of 2 and 3 only the question; one "tap subscribe" in 2; comments asked for once, in 3; why and
 * recap of 1 before the end of 3; the outro of 3. The recaps of 2 and 3 come back, where the video is shorter than `length`.
 */
export function newDay(
  o: NewDay,
  shorts: Record<string, Partial<Record<Lang, Short>>>,
  photos: Photos,
  known: (film: string, id: string) => boolean,
): {day: Day; problems: string[]} {
  const problems: string[] = [];
  const langs = (['en', 'te'] as Lang[]).filter((l) => o.films.every((f) => shorts[f]?.[l]));
  const [one, two, three] = o.films;
  const per = (film: string, pick: (s: Short) => string[]): Ids => {
    const got = Object.fromEntries(langs.map((l) => [l, pick(shorts[film]![l]!)])) as Partial<Record<Lang, string[]>>;
    const all = Object.values(got).map((x) => JSON.stringify(x));
    return all.every((x) => x === all[0]) ? got[langs[0]!]! : got;
  };
  const scenes = (film: string) => [...new Set(shorts[film]![langs[0]!]!.plan.shots.map((s) => s.scene))];
  for (const f of o.films)
    for (const s of ['hook', 'why', 'recap', 'next', 'outro'])
      if (!scenes(f).includes(s)) problems.push(`${f} has no scene "${s}"`);
  if (problems.length) return {day: {film: o.film, format: 'wide', gold: o.gold, items: []}, problems};
  /** The shots over the words `said` finds, up to the end of their scene or sentence. */
  const over = (s: Short, scene: string, a: number, b: number) => {
    const hit = s.plan.shots.filter((x) => x.scene === scene && x.to > a && x.from < b);
    // a picture that began before these words, with other words in it, cannot go without them
    const first = hit[0];
    if (first && s.words.some((w) => w.frame >= first.from && w.frame < a)) {
      const other = s.words.filter((w) => w.frame >= first.from && w.frame < first.to);
      const alone =
        hit.length === 1 &&
        other.filter(ends).length === 2 &&
        ends(s.words[other[0]!.i - 1] ?? other[0]!) &&
        /\?["”']?$/u.test(other.filter(ends)[0]!.text);
      if (!alone)
        (problems.push(
          `${s.plan.film} ${s.plan.lang} ${first.id}: "${other.map((w) => w.text).join(' ')}" is one picture, half of it would have to go: give the second sentence a shot of its own`,
        ),
          hit.shift());
    }
    return hit.map((x) => x.id);
  };
  const dayOne = (s: Short) => {
    const w = s.words.filter((x) => x.scene === 'hook');
    const at = w.findIndex((x, i) => DAY_ONE.test(x.text) && (i === 0 || ends(w[i - 1]!)));
    if (at < 0) {
      problems.push('a hook without "Day one": the whole hook stays');
      return [];
    }
    return over(s, 'hook', w[at]!.frame, 1e9);
  };
  const comment = (s: Short) => {
    const at = s.words.findIndex((w) => COMMENT.test(w.text));
    if (at < 0) return [];
    let [a, b] = [at, at];
    while (a > 0 && !ends(s.words[a - 1]!)) a--;
    while (b < s.words.length - 1 && !ends(s.words[b]!)) b++;
    return over(s, s.words[at]!.scene, s.words[a]!.frame, s.words[b]!.end * 30);
  };
  const dropOf = (film: string, more: Ids): Ids => {
    const own = [...(o.drop ?? []), ...(over8 ? (o.spare ?? []) : [])]
      .filter((x) => x.startsWith(`${film}.`))
      .map((x) => x.slice(film.length + 1));
    return Array.isArray(more)
      ? [...more, ...own]
      : Object.fromEntries(Object.entries(more).map(([l, x]) => [l, [...x!, ...own]]));
  };
  // one story, one receiver: the parcel's label with an address in one of the Shorts goes on all of them
  const to = o.films
    .flatMap((f) => shorts[f]![langs[0]!]!.plan.shots)
    .filter(
      (x) =>
        x.use === 'parcel' && String(x.extra.title ?? '').includes(o.gold) && String(x.extra.to ?? '').includes('\n'),
    )
    .map((x) => String(x.extra.to))[0];
  // time to think after a question with cards, before a second recap is put in to fill
  const asks: Record<string, number> = Object.fromEntries(
    o.films.flatMap((f, i) =>
      langs.flatMap((l) =>
        shorts[f]![l]!.plan.shots.filter(
          (x) =>
            x.scene !== 'hook' &&
            x.scene !== 'outro' &&
            !x.moment &&
            Object.values(x.screens).some((y) => y.app === 'guess') &&
            shorts[f]![l]!.words.filter((w) => w.frame >= x.from && w.frame < x.to)
              .pop()
              ?.text.endsWith('?'),
        ).map((x) => [`${i + 1}.${x.id}`, THINK] as [string, number]),
      ),
    ),
  );
  let over8 = false;
  const before = (film: string) => {
    const s = scenes(film);
    return s[s.indexOf('why') - 1]!;
  };
  const some = (k: 'drop' | 'still', v: Ids) =>
    (Array.isArray(v) ? v : Object.values(v).flat()).length ? {[k]: v} : {};
  const body = (film: string, more: Ids): DayItem => ({
    film,
    from: scenes(film)[1]!,
    to: before(film),
    ...some('drop', dropOf(film, more)),
  });
  const with_ = (a: string[], v: Ids): Ids =>
    Array.isArray(v) ? [...a, ...v] : Object.fromEntries(Object.entries(v).map(([l, x]) => [l, [...a, ...x!]]));
  const chapter = (n: number): DayItem => ({
    chapter: n,
    title: o.titles[n - 1]!,
    plate: o.plates[n - 1]!,
    ...(n === 1 ? {frames: 60} : {}),
  });
  // after the last subscribe card nothing new is shown: the picture stays, the sentence is finished
  const rest = (s: Short) => {
    const out = s.plan.shots.filter((x) => x.scene === 'outro');
    const k = out.map((x) => Object.values(x.screens).some((y) => y.app === 'channel')).lastIndexOf(true);
    return k < 0 ? [] : out.slice(k + 1).map((x) => x.id);
  };
  const build = (picks: Partial<Record<Lang, string[]>>): Day => {
    const recaps = Object.fromEntries(langs.map((l) => [l, picks[l]!.filter((x) => x !== 'think')])) as Record<
      Lang,
      string[]
    >;
    const slow = langs.filter((l) => picks[l]!.includes('think'));
    const has = (id: string, l: Lang) =>
      shorts[o.films[Number(id[0]) - 1]!]![l]!.plan.shots.some((x) => x.id === id.slice(2));
    const think = Object.fromEntries(
      Object.entries(asks)
        .map(([id, n]) => [id, Object.fromEntries(slow.filter((l) => has(id, l)).map((l) => [l, n]))])
        .filter(([, v]) => Object.keys(v as object).length),
    );
    const back = (film: string): DayItem[] => {
      const only = langs.filter((l) => recaps[l]!.includes(film));
      return only.length ? [{film, from: 'why', to: 'recap', ...(only.length < langs.length ? {only} : {})}] : [];
    };
    return {
      film: o.film,
      format: 'wide',
      gold: o.gold,
      ...(o.clock ? {clock: o.clock} : {}),
      next: o.next,
      ...(o.length ? {length: o.length} : {}),
      items: [
        {film: one, from: 'hook', ...(o.opening ? {mark: o.opening} : {})},
        chapter(1),
        body(one, with_(['ask'], per(one, comment))),
        {film: one, from: 'next'},
        chapter(2),
        {film: two, from: 'hook', ...some('drop', per(two, dayOne))},
        body(two, per(two, comment)),
        ...back(two),
        {film: two, from: 'next'},
        chapter(3),
        {film: three, from: 'hook', ...some('drop', per(three, dayOne))},
        body(three, ['ask']),
        ...back(three),
        {film: one, from: 'why', to: 'recap', ...(o.closing ? {mark: o.closing} : {})},
        {film: three, from: 'next', to: 'outro', ...some('still', per(three, rest))},
      ],
      ...(Object.keys(think).length ? {think} : {}),
      ...(to ? {to} : {}),
      crossings: 8,
      end: {hold: o.hold ?? 270},
      fix: {},
    };
  };
  const [least, most] = o.length ?? LENGTH;
  const lasts = (day: Day, l: Lang) =>
    joinDay(day, l, Object.fromEntries(o.films.map((f) => [f, shorts[f]![l]!])), photos, known).plan.frames / 30;
  // the recap of 2 first (it answers the question of its chapter), then time to think, then both recaps, then the one of 3 alone, then none
  const tries = [[two], [two, 'think'], ['think'], [two, three], [two, three, 'think'], [three], []];
  for (over8 of [false, true]) {
    const found = Object.fromEntries(
      langs.map((l) => [
        l,
        tries.find((t) => {
          const s = lasts(build(Object.fromEntries(langs.map((x) => [x, t]))), l);
          return s >= least && s <= most;
        }),
      ]),
    );
    if (langs.every((l) => found[l])) return {day: build(found), problems};
    // what no choice of recaps makes right: too long even without any (then `spare` goes), or too short with both
    const all = (t: string[]) => build(Object.fromEntries(langs.map((x) => [x, t])));
    const long = langs.filter((l) => !found[l] && lasts(all([]), l) > most);
    if (!over8 && long.length && o.spare?.length) continue;
    const day = build(Object.fromEntries(langs.map((l) => [l, found[l] ?? (long.includes(l) ? [] : [two, three])])));
    for (const l of langs)
      if (!found[l])
        problems.push(
          `${l}: it lasts ${clockOf(lasts(day, l) * 30)}, not ${clockOf(least * 30)} to ${clockOf(most * 30)}; ${lasts(day, l) > most ? 'drop a scene that explains a thing twice (--drop, --spare)' : 'put a scene back (one of --drop)'}`,
        );
    return {day, problems};
  }
  throw new Error('never');
}
