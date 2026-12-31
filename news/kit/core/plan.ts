/** film.json + words.json of one language -> plan.json: every cut, action and moment with its frame. No browser. */
import {actsOf, letters, PAST, typedEnd} from './acts';
import {layoutChecks, newsChecks, planBig, roomFor} from './big';
import {captionCards} from './captions';
import {lineName} from './lines';
import {setLook} from './look';
import {planMusic} from './music';
import {checkFilm, versionOf, type Registry, type ShotExtras} from './schema';
import {realShare, SHARE} from './share';
import {reelMoments, reelPictures, splitMoments, splitPictures} from './split';
import {HEARD, hushOf, roomsOf, SOUND_NAMES, soundParts} from './sounds';
import type {
  ActSpec,
  FilmData,
  FilmMoment,
  FilmShot,
  Lang,
  Photos,
  Plan,
  PlannedAct,
  PlannedMoment,
  PlannedShot,
  ScreenData,
  Sound,
  WordsFile,
} from './types';
import {cueFrames} from './words';
import {partsOf} from '../video/ScreenShot';
import {framing} from '../video/framing';
import {setPhotos} from '../video/plates';
import {FPS, placeOf, setStage} from './zones';

/** The rules, in frames. */
export const RULES = {
  lead: 2,
  shortest: 16,
  longest: 90,
  still: 75,
  earlier: 6,
  momentPiece: 87,
  snap: 8,
  late: 8,
  closer: 1.15,
};
const COMMON = new Set([
  'id',
  'at',
  'after',
  'use',
  'plate',
  'crop',
  'move',
  'enter',
  'screen',
  'screens',
  'print',
  'do',
  'about',
  'closer',
  'optional',
  'keep',
]);
const TICK = {key: ['key_click', -15, 1], phone: ['phone_key', -26, 1], token: ['token_tick', -26, 3]} as const;

type Item = {
  id: string;
  n: number;
  shot: FilmShot;
  scene: string;
  want: number;
  cue: string;
  from: number;
  base: Item | null;
};
const s = (frames: number) => `${frames} frames (${(frames / FPS).toFixed(1)} s)`;

/** What this language has of the film: a cue may be {"en": "sub", "te": "dont"}; a shot or an action whose cue names one language exists only there. */
export function inLang(film: FilmData, lang: Lang): FilmData {
  if (!Array.isArray(film?.scenes)) return film;
  const own = <T>(v: T): T => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, T>)[lang]! : v);
  const here = (v: unknown) =>
    !(
      v &&
      typeof v === 'object' &&
      !Array.isArray(v) &&
      Object.keys(v).length > 0 &&
      Object.keys(v).every((k) => k === 'en' || k === 'te') &&
      !(lang in v)
    );
  // a text of a screen, a paper, an action or a shot's own field may be one for each language: {"en": "Ravi", "te": "రవి"}
  const words = <T>(v: T): T => {
    if (!v || typeof v !== 'object') return v;
    if (Array.isArray(v)) return v.map(words) as T;
    const keys = Object.keys(v);
    if (keys.length && keys.every((k) => k === 'en' || k === 'te'))
      return (v as Record<string, T>)[lang in v ? lang : keys[0]!]!;
    return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, words(x)])) as T;
  };
  const texts = (x: FilmShot): FilmShot => ({
    ...(Object.fromEntries(Object.entries(x).map(([k, v]) => [k, COMMON.has(k) ? v : words(v)])) as FilmShot),
    ...(x.screen ? {screen: words(x.screen)} : {}),
    ...(x.screens ? {screens: words(x.screens)} : {}),
    ...(x.print ? {print: words(x.print)} : {}),
  });
  // a map: its places, routes and areas stand once in the film, its pictures are the film's own "photograph" (maps/fetch.py)
  const map = words((film as {map?: unknown}).map);
  const mapped = (x: FilmShot): FilmShot => (x.use === 'map' ? {...x, plate: x.plate ?? `map-${film.film}`, map} : x);
  return {
    ...film,
    scenes: film.scenes.map((s) => ({
      ...s,
      shots: Array.isArray(s.shots)
        ? s.shots
            .map(mapped)
            .map((x, n) => ({...x, id: x.id ?? `${s.id}.${n + 1}`}))
            .filter((x) => here(x.at))
            .map(texts)
            .map((x) => ({
              ...x,
              at: own(x.at),
              ...(Array.isArray(x.do)
                ? {
                    do: x.do
                      .filter((d) => here(d.at))
                      .map((d) => ({
                        ...words(d),
                        at: own(d.at),
                        ...(d.until !== undefined ? {until: own(d.until)} : {}),
                      })),
                  }
                : {}),
            }))
        : s.shots,
    })),
  };
}

export function planFilm(given: FilmData, lang: Lang, file: WordsFile, reg: Registry, photos: Photos): Plan {
  const film = inLang(given, lang);
  setStage(film.format, film.form, film.upper); // captions and places are measured on its own stage
  setLook({gold: film.gold ?? '', ...(film.clock ? {clock: film.clock} : {})});
  const problems = checkFilm(film, [lang], reg, photos);
  const notes: string[] = [];
  const dropped: string[] = [];
  const plan: Plan = {
    film: film.film,
    lang,
    ...(film.form ? {form: film.form} : {}),
    ...(film.upper ? {upper: film.upper} : {}),
    ...(film.share ? {share: film.share} : {}),
    estimated: !!file.estimated,
    fps: FPS,
    frames: file.frames,
    gold: film.gold ?? '',
    clock: film.clock ?? '',
    voice: file.voice,
    moved: file.moved ?? [],
    lines: file.lines ?? [],
    shots: [],
    moments: [],
    cards: [],
    sounds: [],
    rooms: [],
    hushes: [],
    dropped,
    notes,
    problems,
  };
  if (problems.length) return plan;

  // 1. cues to frames
  const cues = new Map<string, Record<string, number>>();
  const bounds = new Map<string, [number, number]>();
  film.scenes.forEach((scene) => {
    const r = cueFrames(scene, lang, file);
    problems.push(...r.problems);
    cues.set(scene.id, r.cues);
    if (r.words.length)
      bounds.set(scene.id, [
        r.words[0]!.frame - RULES.lead + (typeof scene.shots[0]?.after === 'number' ? scene.shots[0].after : 0),
        0,
      ]); // `after` on a scene's first shot: the scene itself cuts in later
  });
  if (problems.length) return plan;
  bounds.get(film.scenes[0]!.id)![0] = 0;
  film.scenes.forEach(
    (scene, k) =>
      (bounds.get(scene.id)![1] = film.scenes[k + 1] ? bounds.get(film.scenes[k + 1]!.id)![0] : file.frames),
  );
  const cueAt = (scene: string, id: string): number =>
    id === '@start'
      ? bounds.get(scene)![0] + RULES.lead
      : id === '@end'
        ? bounds.get(scene)![1]
        : cues.get(scene)![id]!;

  // 2. the shots of a scene in the order their cues are spoken in THIS language
  const items: Item[] = [];
  for (const scene of film.scenes) {
    let base: Item | null = null;
    const list = scene.shots.map((shot, n): Item => {
      const item: Item = {
        id: shot.id ?? `${scene.id}.${n + 1}`,
        n,
        shot,
        scene: scene.id,
        cue: shot.at,
        want: n === 0 ? bounds.get(scene.id)![0] : cueAt(scene.id, shot.at) + (shot.after ?? -RULES.lead),
        from: 0,
        base: shot.closer ? base : null,
      };
      if (!shot.closer) base = item;
      return item;
    });
    const sorted = [list[0]!, ...list.slice(1).sort((a, b) => a.want - b.want || a.n - b.n)];
    if (sorted.some((x, i) => x !== list[i]))
      notes.push(`scene ${scene.id}: in ${lang} the shots come as ${sorted.map((x) => x.id).join(', ')}`);
    items.push(...sorted.map((x) => ({...x, from: Math.max(x.want, bounds.get(scene.id)![0])})));
  }
  // 3. too short: up to 6 frames earlier, then dropped if optional
  const end = (i: number) => items[i + 1]?.from ?? file.frames;
  for (let i = 0; i < items.length; i++) {
    const x = items[i]!;
    const lack = RULES.shortest - (end(i) - x.from);
    if (lack <= 0) continue;
    const prev = items[i - 1];
    const room = !prev || prev.scene !== x.scene ? 0 : Math.max(0, x.from - prev.from - RULES.shortest);
    if (lack <= Math.min(RULES.earlier, room)) {
      x.from -= lack;
      continue;
    }
    const next = items[i + 1];
    const out =
      x.shot.optional && x.shot.at !== '@start' ? i : next?.shot.optional && next.scene === x.scene ? i + 1 : -1;
    if (out >= 0) {
      dropped.push(`${items[out]!.id} (${s(end(out) - items[out]!.from)}, optional)`);
      items.splice(out, 1);
      i = Math.max(-1, i - 2);
      continue;
    }
    problems.push(
      `${lang}, shot ${x.id}: only ${s(end(i) - x.from)}, from {${x.cue}} to ${next?.scene === x.scene ? `{${next.cue}}` : 'the end of the scene'}; ${RULES.shortest} at least. Move its cue to an earlier word, move the next shot's cue to a later one, or mark one of the two "optional"`,
    );
  }

  /** Words of an action that are spoken from this frame on: when each begins and ends (seconds of the film). Null: something else is said there. */
  const bare = (v: string) =>
    v
      .normalize('NFC')
      .toLowerCase()
      .replace(/[^\p{L}\p{M}\p{N}]/gu, '');
  const spokenAt = (says: string | undefined, d: Record<string, unknown>, frame: number): [number, number][] | null => {
    const want = says && typeof d[says] === 'string' ? (d[says] as string).split(/\s+/).map(bare).filter(Boolean) : [];
    const k = file.words.findIndex((w) => w.frame >= frame);
    return want.length && k >= 0 && want.every((w, i) => bare(file.words[k + i]?.text ?? '') === w)
      ? want.map((_, i) => [file.words[k + i]!.start, file.words[k + i]!.end])
      : null;
  };

  // 4. what each shot shows, with its actions on its own clock
  setPhotos(photos); // a shot type may look at its photograph while it checks a shot
  let last: Item | null = null;
  const version = versionOf(film);
  const refusedAlready = new Set<string>();
  for (const [i, x] of items.entries()) {
    const to = end(i);
    // what runs (a clock) may run on through the closer shots on the same photograph
    let through = to;
    for (let j = i + 1; items[j]?.shot.closer && items[j]!.scene === x.scene; j++) through = end(j);
    const goesOn = x.base !== null && last !== null && (last.id === x.base.id || last.base?.id === x.base.id);
    if (x.base && !goesOn)
      notes.push(
        `${lang}, shot ${x.id}: another shot comes between it and ${x.base.id}, so it is an ordinary cut here`,
      );
    const before = goesOn ? plan.shots[plan.shots.length - 1]! : null;
    const zero = before ? before.zero : x.from;
    const src = x.base?.shot;
    const all = (shot?: FilmShot): Record<string, ScreenData> =>
      shot?.screens ?? (shot?.screen ? {main: shot.screen} : {});
    const screens: Record<string, ScreenData> = {...all(src)};
    for (const [k, v] of Object.entries(all(x.shot))) screens[k] = {...screens[k], ...v};
    // a screen that is out of focus in its photograph: an app that draws itself another way there is told so
    for (const [k, v] of Object.entries(screens))
      if (reg.screens[v.app]?.fields.soft && photos.plates[(x.shot.plate ?? src?.plate)!]?.screens[k]?.soft)
        screens[k] = {...v, soft: true};
    const use = x.shot.use ?? src?.use;
    const def = reg.shots[use]!;
    const plate = (x.shot.plate ?? src?.plate)!;
    const extra = Object.fromEntries(Object.entries({...src, ...x.shot}).filter(([k]) => !COMMON.has(k)));
    Object.assign(
      extra,
      (def as ShotExtras).own?.(extra, photos.plates[plate]!, lang, version, (x.base ?? x).shot.crop),
    );
    if (def.fill) Object.assign(screens, def.fill(extra, photos.plates[plate]!));
    const act = (d: NonNullable<FilmShot['do']>[number], own: boolean): PlannedAct => {
      const {at, after = 0, until, ...rest} = d;
      const frame = (at === '@start' ? x.from : cueAt(x.scene, at)) + after;
      if (own && frame >= to)
        problems.push(
          `${lang}, shot ${x.id}: "${d.act}" at {${at}} comes ${s(frame - to)} after the shot is over (f${to}). Use an earlier cue or move the next cut`,
        );
      if (own && frame < x.from - RULES.late && at !== '@start')
        notes.push(
          `${lang}, shot ${x.id}: "${d.act}" at {${at}} is spoken ${s(x.from - frame)} before the cut, so it has happened already when the shot begins`,
        );
      const past = frame < x.from - RULES.late && own;
      const f = own ? Math.max(frame, x.from) : frame;
      let u = until === undefined ? undefined : until === '@end' ? to - 3 : cueAt(x.scene, until);
      // "until" the cue of the next cut means: until the cut (it falls 2 frames before the word)
      if (
        own &&
        u !== undefined &&
        until !== '@end' &&
        !HEARD.has(d.act) &&
        u > through - 3 &&
        u <= through + RULES.lead + RULES.earlier
      )
        u = through - 3;
      if (u !== undefined && (u <= f || (u > through && !HEARD.has(d.act))))
        problems.push(
          `${lang}, shot ${x.id}: "${d.act}" has to be finished at {${until}} (f${u}), which is ${u <= f ? 'not after it begins' : 'after the shot'}`,
        );
      const beats = own && !past && u === undefined ? spokenAt(def.acts[d.act]?.says, d, frame - after) : null;
      if (beats)
        return {
          ...rest,
          beats: beats.map((b) => b.map((v) => Math.round((v - zero / FPS) * 1000) / 1000)),
          at: (f - zero) / FPS,
          frame: f,
          until: Math.max(f + 4 - zero, Math.round(beats[beats.length - 1]![1] * FPS) - zero) / FPS,
        };
      return {
        ...rest,
        at: past ? PAST : (f - zero) / FPS,
        frame: f,
        ...(u !== undefined ? {until: (u - zero) / FPS} : {}),
      };
    };
    // version 2: a closer shot leaves the lean of the shot before it behind and goes on from there to its own crop
    const leaves = version === 2 && x.base !== null && use !== 'map';
    const leant = leaves && before ? before.acts.filter((a) => a.act === 'lean' && a.frame < x.from).pop() : undefined;
    const inherited = (
      before
        ? before.acts
        : (src?.do ?? [])
            .map((d) => act(d, false))
            .filter((a) => a.frame < x.from)
            .map((a) => ({...a, at: PAST}))
    ).filter((a) => !leaves || a.act !== 'lean');
    const acts = [...inherited, ...(x.shot.do ?? []).map((d) => act(d, true))].sort((a, b) => a.at - b.at);
    const shot: PlannedShot = {
      id: x.id,
      scene: x.scene,
      from: x.from,
      to,
      zero,
      use,
      plate,
      crop: x.shot.crop ?? (x.shot.closer ? 'line' : (def.crop ?? 'screen')),
      ...(before ? {before: leant ? (leant.to as PlannedShot['crop']) : before.crop} : {}),
      move: x.shot.move ?? (before ? 'hold' : 'in'),
      enter: before ? 'closer' : (x.shot.enter ?? 'cut'),
      screens,
      print: Object.fromEntries(
        Object.entries({...src?.print, ...x.shot.print}).map(([k, v]) => [k, Array.isArray(v) ? v : [v]]),
      ),
      acts,
      ...(x.shot.keep !== undefined ? {keep: x.shot.keep} : {}),
      about: x.shot.about ?? src?.about ?? '',
      words: file.words
        .filter((w) => w.frame >= x.from && w.frame < to)
        .map((w) => w.text)
        .join(' '),
      moment: null,
      extra,
    };
    plan.shots.push(shot);
    last = x;
    const long = to - x.from;
    const own = (def as ShotExtras).longest;
    const longest =
      (typeof own === 'function' ? own(shot) : own) ??
      (film.share && use === 'presenter' ? SHARE.alone /* a whole short block */ : RULES.longest);
    if (!film.form /* splitPictures looks at it */ && long > longest)
      problems.push(
        `${lang}, shot ${x.id}: ${s(long)}, ${longest} at most. ${shot.use === 'presenter' ? 'An "alone" moment is one shot: fewer words, a shorter [pause], or let it end at a cue ("to": "cue") with another picture from there on:' : 'Cut it: a closer shot or another photograph at a cue inside'} "${shot.words}"`,
      );
    const faults = def.check?.(shot, photos.plates[plate]!) ?? [];
    problems.push(...faults.map((m) => `${lang}, shot ${x.id}: ${m}`));
    if (faults.length) refusedAlready.add(x.id);
    const real = photos.plates[plate]!.real as {is?: string; of?: {real: {is?: string}}[]} | undefined;
    if (version === 2 && real && !(real.of ? real.of.every((i) => i.real.is) : real.is))
      problems.push(
        `${lang}, shot ${x.id}: nobody has said what ${plate} is. Give it its true "kind" in material.json (clip, photo, still, chart, drawing, page ...) and run real/import.py --again`,
      );
  }

  for (const [i, x] of plan.shots.entries())
    if (x.enter === 'whip' && plan.shots[i - 1]?.use === 'map')
      problems.push(`${lang}, shot ${x.id}: no whip away from a map; "cut" or "flash"`);
  // 4b. a shot knows what its later closer shots will bring (their clock is the same), so it is not there too early
  const own = new Map(plan.shots.map((x) => [x.id, x.acts]));
  for (const x of plan.shots) {
    const later = plan.shots
      .filter((y) => y.zero === x.zero && y.from > x.from)
      .flatMap((y) => own.get(y.id)!.filter((a) => a.at > PAST && a.frame >= y.from));
    if (later.length) x.acts = [...x.acts, ...later].sort((a, b) => a.at - b.at);
    // in this language another shot came between: what its later closer shots bring is not there yet either
    const mine = items.find((i) => i.id === x.id)!;
    const far = items.filter(
      (i) =>
        i.base !== null &&
        i.base.id === (mine.base ?? mine).id &&
        i.from > x.from &&
        plan.shots.find((y) => y.id === i.id)!.zero !== x.zero,
    );
    const never = far
      .flatMap((i) => own.get(i.id)!.filter((a) => a.at > PAST && a.frame >= i.from))
      .map(({until: _, ...a}) => ({...a, at: 1e6}));
    if (never.length) x.acts = [...x.acts, ...never];
  }

  // 4c. the parts an author names are there: found here in no time, not in the browser
  for (const x of plan.shots) {
    const plate = photos.plates[x.plate]!;
    const ids = Object.keys(x.screens).filter((id) => plate.screens[id]);
    const known = new Set(
      reg.shots[x.use]!.parts?.(x) ??
        ids.flatMap((id) => {
          const [w, h] = plate.screens[id]!.canvas;
          const names = Object.keys(
            reg.screens[x.screens[id]!.app]!.parts?.({
              data: x.screens[id]!,
              acts: actsOf(x.acts.filter((a) => a.on === undefined || a.on === id)),
              w,
              h,
              big: 1,
              cut: 0,
            } as never) ?? {},
          );
          return ids.length > 1 ? names.map((n) => `${id}.${n}`) : names;
        }),
    );
    const lean = x.acts
      .filter((a) => a.act === 'lean' && a.frame >= x.from && a.frame < x.to)
      .map((a) => a.to as PlannedShot['crop']);
    for (const a of x.acts) {
      const part = a.act === 'point' ? a.to : a.act === 'light' ? a.part : undefined;
      if (typeof part !== 'string' || a.frame < x.from || a.frame >= x.to) continue;
      const names = ids.length > 1 ? [`${String(a.on ?? '')}.${part}`, ...ids.map((id) => `${id}.${part}`)] : [part];
      if (ids.length && !names.some((n) => known.has(n)))
        problems.push(
          `${lang}, shot ${x.id}, action "${a.act}": the screen has no part "${part}" (it has: ${[...known].join(', ') || 'none'})`,
        );
    }
    const named = [
      ...[x.crop, ...lean].map((c) => (typeof c === 'object' ? c.part : undefined)),
      ...(typeof x.keep === 'string' && !['screen', 'none'].includes(x.keep) ? [x.keep] : []),
      ...x.acts.filter((a) => a.act === 'only').map((a) => String(a.part)),
    ];
    for (const n of new Set(named))
      if (n !== undefined && !known.has(n))
        problems.push(
          `${lang}, shot ${x.id}: the screen has no part "${n}" (it has: ${[...known].join(', ') || 'none'})`,
        );
  }

  // 4d. what a screen refuses only now, with its actions and its size known
  const refused = new Map<string, string>();
  for (const x of plan.shots)
    for (const [id, d] of Object.entries(x.screens)) {
      const {refuse} = reg.screens[d.app]!;
      const p = photos.plates[x.plate]!;
      if (!refuse || !p.screens[id]) continue;
      const [w, h] = p.screens[id]!.canvas;
      const mine = x.acts.filter((a) => a.on === undefined || a.on === id);
      const faults = refuse(
        d,
        actsOf(mine),
        {w, h, big: Number(x.extra.big ?? p.big ?? 1), cut: ((p.cut ?? 0) * w) / 1200},
        actsOf(mine.filter((a) => a.frame < x.to)),
      );
      // a closer shot goes on with the screen of the shot before it: said once
      for (const m of faults)
        if (refused.get(m) !== x.plate) {
          refused.set(m, x.plate);
          problems.push(`${lang}, shot ${x.id}, screen ${d.app}: ${m}`);
        }
    }

  // 4e. what a screen promises has to happen (a quiz with an answer), and what stands there although nobody brought it
  for (const x of plan.shots)
    if (x.enter !== 'closer')
      for (const [id, d] of Object.entries(x.screens)) {
        const def = reg.screens[d.app]!;
        const acts = actsOf(x.acts.filter((a) => a.on === undefined || a.on === id));
        notes.push(...(def.hints?.(d, acts) ?? []).map((m) => `${lang}, shot ${x.id}: ${m}`));
      }

  // 5. the presenter's moments begin and end on cuts
  const heard = new Map<string, number>();
  const lateOf = (scene: string): number => {
    const a = film.scenes.find((x) => x.id === scene)?.shots[0]?.after;
    return typeof a === 'number' ? a : 0;
  };
  for (const scene of film.scenes) for (const m of scene.moments ?? []) plan.moments.push(...moment(m, scene.id));
  function moment(m: FilmMoment, own: string): PlannedMoment[] {
    const scene = own;
    const cuts = [...plan.shots.map((x) => x.from), file.frames];
    const near = (name: string): number => {
      // "sea.road": a cue of another scene, for a clip that runs on into the next sentence
      const dot = name.indexOf('.');
      const [scene, cue] = dot > 0 ? [name.slice(0, dot), name.slice(dot + 1)] : [own, name];
      const want =
        cue === '@start'
          ? bounds.get(scene)![0]
          : cue === '@end'
            ? bounds.get(scene)![1]
            : cueAt(scene, cue) - RULES.lead;
      const named = cue.startsWith('@') ? undefined : items.find((i) => i.scene === scene && i.shot.at === cue)?.from; // a shot at this very cue, wherever it cuts
      const cut = named ?? cuts.reduce((a, b) => (Math.abs(b - want) < Math.abs(a - want) ? b : a));
      if (named === undefined && Math.abs(cut - want) > RULES.snap)
        problems.push(
          `${lang}, moment ${m.id}: there is no cut at ${cue.startsWith('@') ? cue : `{${cue}}`} (the nearest is ${s(Math.abs(cut - want))} away). Start a shot at that cue`,
        );
      return cut;
    };
    const [first, last] = [m.from, m.to].map((e) => (typeof e === 'string' ? e : e[lang]!)) as [string, string];
    if (!first && !last) return []; // a moment of the other language
    const [from, to] = [near(first), near(last)];
    if (to <= from) {
      problems.push(
        `${lang}, moment ${m.id}: it ends before it begins; in this language {${last}} is spoken before {${first}}`,
      );
      return [];
    }
    const over = plan.moments.find((x) => x.from < to && x.to > from);
    if (over) problems.push(`${lang}, moment ${m.id} overlaps ${over.id}`);
    const frames = to - from;
    if (!film.form && !film.share && frames > RULES.momentPiece && !file.lines?.some((l) => l.moment === m.id))
      notes.push(`${lang}, moment ${m.id}: ${s(frames)}, over ${RULES.momentPiece}: it costs two GPU pieces`);
    if (frames < 40)
      notes.push(
        `${lang}, moment ${m.id}: only ${s(frames)}; ${m.style ? 'hardly time to see the presenter' : 'the presenter comes and goes in 14 of them'}`,
      );
    const shots = plan.shots.filter((x) => x.from >= from && x.from < to);
    for (const x of shots) {
      x.moment = m.id;
      if (m.style) x.style = m.style;
    }
    const spoken = file.words.filter((w) => w.frame >= from && w.frame < to);
    const words = spoken.map((w) => ({
      text: w.text,
      start: Math.round((w.start - from / FPS) * 1000) / 1000,
      end: Math.round((w.end - from / FPS) * 1000) / 1000,
    }));
    const line = lineName(m.line, lang);
    if (line && !file.estimated && !file.lines?.some((l) => l.moment === m.id))
      notes.push(
        `${lang}, moment ${m.id}: the finished sentence ${line} is not in the voice yet; run kit.mjs words again when it is there, and mind its name`,
      );
    // a scene that cuts in late has its first word on the line all the same
    const early =
      m.style === 'alone' && first === '@start'
        ? file.words.filter((w) => w.frame >= from - lateOf(scene) && w.frame < from)
        : [];
    if (early.length) heard.set(m.id, early[0]!.frame);
    const big =
      m.style === 'alone' ? planBig(m, lang, [...early, ...spoken], to, problems, notes, !!film.share) : undefined;
    return [
      {
        id: m.id,
        from,
        to,
        frames,
        seconds: Math.round((frames / FPS) * 1000) / 1000,
        shots: shots.map((x) => x.id),
        says: words.map((w) => w.text).join(' '),
        ...(line ? {line} : {}),
        words,
        ...(m.style ? {style: m.style, room: roomFor(m, shots, photos)} : {}),
        ...(m.near !== undefined ? {near: m.near} : {}),
        ...(m.stay ? {stay: true} : {}),
        ...(big ? {big} : {}),
      },
    ];
  }
  plan.moments.sort((a, b) => a.from - b.from);
  layoutChecks(plan);
  const turns = film.form === 'reel' ? reelMoments(plan, file.words) : [];
  if (film.form === 'split') splitMoments(plan);
  if (film.form === 'reel')
    reelPictures(
      plan,
      photos.plates,
      turns,
      (x) => (reg.shots[x.use] as ShotExtras).settle?.(x, placeOf(x)),
      film.strips,
    );
  if (film.form) splitPictures(plan, photos.plates);
  // they come up from below where the picture had the whole screen, and go down again where it gets it back
  if (film.upper)
    for (const m of plan.moments) {
      if (m.from > 0 && !plan.moments.some((o) => o.to === m.from)) m.rise = true;
      if (m.to < plan.frames && !plan.moments.some((o) => o.from === m.to)) m.sink = true;
    }
  // where a picture stands is known only now: above the seam or over the presenter's head it is smaller than alone
  for (const x of plan.shots) {
    const big = refusedAlready.has(x.id) ? undefined : (reg.shots[x.use] as ShotExtras).enlarged?.(x, placeOf(x));
    if (big?.most && Math.round(big.times * 10) / 10 > big.most)
      problems.push(
        `${lang}, shot ${x.id}: here it is enlarged ${big.times.toFixed(1)} times in 4K, ${big.most} at most: it would look soft. ${big.wider}`,
      );
  }
  if (film.format === 'news' && !film.part) newsChecks(plan);

  // 5b. a closer shot has to be seen: clearly closer, clearly further, or somewhere else
  if (!problems.length)
    for (const [i, x] of plan.shots.entries()) {
      const prev = plan.shots[i - 1];
      if (
        x.enter !== 'closer' ||
        x.use === 'map' /* there it means: the flight goes on */ ||
        !prev ||
        prev.moment !== x.moment ||
        x.style === 'alone'
      )
        continue;
      const zone = placeOf(x);
      const frame = (s: PlannedShot, crop: PlannedShot['crop']) => {
        const acts = actsOf(s.acts);
        const id = Object.keys(s.screens)[0];
        const own = reg.shots[s.use]!.framing;
        return own
          ? own(s, crop, zone)
          : framing(
              s,
              crop,
              zone,
              partsOf(s, acts),
              id
                ? reg.screens[s.screens[id]!.app]!.line?.(s.screens[id]!, actsOf(s.acts.filter((a) => a.frame < s.to)))
                : undefined,
            );
      };
      const leant = prev.acts.filter((a) => a.act === 'lean' && a.frame < prev.to).pop();
      const [a, b] = [frame(prev, leant ? (leant.to as PlannedShot['crop']) : prev.crop), frame(x, x.crop)];
      const k = b.s / a.s;
      // where its middle stood in the shot before
      const [dx, dy] = [0, 1].map(
        (n) => a.at[n as 0 | 1] + (b.focus[n as 0 | 1] - a.focus[n as 0 | 1]) * a.s - b.at[n as 0 | 1],
      );
      if (k >= RULES.closer || k <= 1 / RULES.closer || Math.hypot(dx!, dy!) > 170) continue;
      const parts = Object.keys(partsOf(x, actsOf(x.acts)));
      const near = parts.filter((p) => frame(x, {part: p}).s / a.s >= 1.25).slice(0, 8);
      notes.push(
        `${lang}, shot ${x.id}: this closer shot is hardly seen: ${k.toFixed(2)} times as large as ${prev.id}, ${RULES.closer} at least. ${near.length ? `Closer: {"part": ${near.map((n) => `"${n}"`).join(' | ')}}` : 'Closer: {"focus": [x, y], "zoom": ...}'}`,
      );
    }

  // 6. actions have time to finish; sounds; nothing stands still too long
  const marks = new Set<number>([0, file.frames]);
  for (const m of plan.moments)
    if (m.big)
      for (const w of [...m.big.rows.flat(), ...(m.big.then ? [m.big.then] : [])])
        marks.add(Math.min(w.frame, file.frames));
  for (const x of plan.shots) {
    marks.add(x.from);
    const runEnd = plan.shots.filter((y) => y.zero === x.zero).reduce((a, y) => Math.max(a, y.to), x.to);
    const screenSpecs = Object.values(x.screens).map((d): [Record<string, ActSpec>, ScreenData | null] => [
      reg.screens[d.app]!.acts,
      d,
    ]);
    const all = actsOf(x.acts);
    if (x.enter === 'whip')
      plan.sounds.push({frame: Math.max(0, x.from - 2), sound: 'whoosh', db: -18, shot: x.id, why: 'whip in'});
    for (const a of x.acts) {
      if (a.at <= PAST || a.frame < x.from || a.frame >= x.to) continue;
      if (!HEARD.has(a.act)) marks.add(a.frame);
      const until = a.until === undefined ? undefined : x.zero + Math.round(a.until * FPS);
      if (a.act === 'hush' || a.act === 'stop')
        plan.hushes.push(hushOf(a, until ?? (a.act === 'hush' ? x.to : 0), file.frames));
      const found = [...screenSpecs, [reg.shots[x.use]!.acts, null] as const, [reg.room, null] as const].find(
        ([acts]) => acts[a.act],
      );
      const spec = found?.[0][a.act];
      if (!spec) continue;
      for (const part of soundParts(a.act === 'sound' ? String(a.name) : (spec.sound ?? ''))) {
        if (!SOUND_NAMES[part.sound])
          (a.act === 'sound' ? problems : notes).push(
            `${lang}, shot ${x.id}: there is no sound "${part.sound}" (action "${a.act}"); kit.mjs sounds lists them`,
          );
        else
          plan.sounds.push({
            frame: a.frame,
            ...part,
            shot: x.id,
            why: a.act,
            ...(until !== undefined && !spec.types ? {until} : {}),
          });
      }
      const text = spec.types?.(found![1], a, all);
      if (text) {
        const [tick, db, every] = TICK[text.kind];
        letters(text.text, text.kind, a).forEach(
          (t, k) =>
            k >= Number(a.from ?? 0) &&
            k % every === 0 &&
            plan.sounds.push({
              frame: x.zero + Math.ceil(t * FPS - 1e-4),
              sound: tick,
              db,
              shot: x.id,
              why: `letter ${k + 1} of "${text.text}"`,
              char: Array.from(text.text)[k],
            } satisfies Sound),
        );
        const done = x.zero + Math.round(typedEnd(text.text, text.kind, a) * FPS);
        for (let f = a.frame; f < done; f += 30) marks.add(f);
        marks.add(Math.min(done, file.frames));
        if (done > runEnd - 2)
          problems.push(
            `${lang}, shot ${x.id}: "${text.text}" is written until f${done}, but the picture ends at f${runEnd}. Shorten it, begin earlier, or give the action an "until" cue`,
          );
      } else if (until !== undefined && (spec as {moves?: true}).moves) {
        for (let f = a.frame; f < until; f += 30) marks.add(f); // the camera itself is on its way: something changes all the time
        marks.add(Math.min(until, file.frames));
      } else if (a.frame + (spec.frames ?? 6) > runEnd)
        notes.push(
          `${lang}, shot ${x.id}: "${a.act}" begins ${s(runEnd - a.frame)} before the picture ends and needs ${spec.frames ?? 6}; nobody will see it finished`,
        );
    }
  }
  // a short deep hit under a big line, at its cut, unless the author has put one there
  for (const m of plan.moments)
    if (
      m.big &&
      SOUND_NAMES.bigline &&
      !plan.sounds.some((x) => x.sound === 'bigline' && x.frame >= m.from && x.frame < m.to)
    )
      plan.sounds.push({frame: m.from, sound: 'bigline', db: -13, shot: m.shots[0]!, why: 'big line'});
  const at = [...marks].sort((a, b) => a - b);
  at.slice(1).forEach((b, k) => {
    const a = at[k]!;
    const x = plan.shots.find((y) => a >= y.from && a < y.to);
    const still =
      x && typeof reg.shots[x.use]!.longest === 'number'
        ? (reg.shots[x.use]!.longest as number)
        : film.form
          ? Infinity /* splitPictures looks at it */
          : RULES.still;
    if (b - a > still && x)
      problems.push(
        `${lang}, shot ${x.id}: nothing changes for ${s(b - a)} (f${a} to f${b}); ${still} at most. Add an action or a closer shot at a cue inside "${file.words
          .filter((w) => w.frame >= a && w.frame < b)
          .map((w) => w.text)
          .join(' ')}"`,
      );
  });

  // 7. captions
  const c = captionCards(file.words, film.captions?.[lang], file.frames, lang, undefined, turns);
  // an "alone" moment has its words in the big line: no caption there, and none that hangs over into it
  const alone = plan.moments.filter((m) => m.style === 'alone');
  // ... but the next sentence, spoken while the presenter is still there, has its captions again: from the first card after the big line that begins a sentence
  const goesOn = (m: PlannedMoment) => {
    if (!m.big || m.big.then) return Infinity;
    const said = Math.max(...m.big.rows.flat().map((w) => w.frame));
    return (
      c.cards.find(
        (x, n) =>
          n > 0 && x.tokens[0]!.frame > said && /[.?!\u2026\u0964]["'\u201d\u2019]?$/u.test(c.cards[n - 1]!.text),
      )?.tokens[0]!.frame ?? Infinity
    );
  };
  plan.cards = alone.length
    ? c.cards
        .filter(
          (x) =>
            !alone.some(
              (m) =>
                x.tokens[0]!.frame >= (heard.get(m.id) ?? m.from) && x.tokens[0]!.frame < Math.min(m.to, goesOn(m)),
            ),
        )
        .map((x) => ({...x, to: Math.min(x.to, ...alone.filter((m) => m.from > x.from).map((m) => m.from))}))
    : c.cards;
  problems.push(...c.problems.map((m) => `${lang}: ${m}`));
  notes.push(...c.notes.map((m) => `${lang}: ${m}`));
  plan.sounds.sort((a, b) => a.frame - b.frame);
  plan.rooms = roomsOf(plan.shots, photos);

  // 8. the music's beats lie on the cuts
  if (film.music) {
    const m = planMusic(film.music, film, lang, file, bounds, RULES.lead);
    plan.music = m.music;
    problems.push(...m.problems);
    notes.push(...m.notes);
  }
  if (film.share) realShare(plan, photos.plates);
  return plan;
}
