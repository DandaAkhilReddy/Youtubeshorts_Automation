/** film.json, checked with messages an author can act on. Nothing here knows a language's times: that is plan.ts. */
import {parseNarration} from '../../../src/core/narration';
import {musicProblems} from './music';
import {printProblems} from './papers';
import {layoutProblems} from './big';
import {isVfx} from './checks';
import type {
  Acts,
  ActSpec,
  Crop,
  FilmData,
  FilmShot,
  Lang,
  Photos,
  PlannedShot,
  PlateData,
  ScreenDef,
  ScreenData,
  ShotDef,
} from './types';
import type {Zone} from './zones';

/** What a screen may say beside its ScreenDef (here, because this file is no part of what a picture is drawn from). */
export type Extras<D = any> = {
  /** Its words may be Telugu: in one film for both languages {"en": ..., "te": ...}, or everywhere. */
  telugu?: true;
  /** Problems that show only with the shot's actions and the size of its screen, in plain words: the plan refuses them. `now`: the actions up to the shot's end; `acts` has those of its later closer shots too. */
  refuse?: (data: D, acts: Acts, size: {w: number; h: number; big: number; cut: number}, now: Acts) => string[];
};
/** What a shot type may say beside its ShotDef, for the same reason. `longest`: frames a shot of this type may last (else 90); a plain number says that it moves by itself (a video) and nothing else has to happen in it.
    An action with `moves: true` and an "until" keeps the picture moving all the while. `actions`: in one shot (else 4). */
export type ShotExtras = {
  longest?: number | ((shot: PlannedShot) => number);
  actions?: number;
  /** Fields the plan adds by itself: the true label of a real piece in this language, the rules of a film of "version" 2. */
  own?: (
    extra: Record<string, unknown>,
    plate: PlateData,
    lang: Lang,
    version: number,
    /** The framing it begins with. */ crop?: Crop,
  ) => Record<string, unknown>;
  /** How many times its picture is enlarged in 4K at the place where it stands in the end. Over `most` the plan refuses it; without `most`, check says it. */
  enlarged?: (shot: PlannedShot, zone: Zone) => {times: number; most?: number; wider: string};
  /** A "reel" film: called when the layout of the shot is known. Fields it adds (does the piece fill its place?), what is wrong there, and what the author should know. */
  settle?: (
    shot: PlannedShot,
    zone: Zone,
  ) => {
    extra?: Record<string, unknown>;
    problems?: string[];
    band?: string;
    low?: number;
    /** Cut out of its middle, because the author named no box. */ middle?: boolean;
    /** It stands as a strip with empty space above and below: one piece of a film may. */ strip?: boolean;
    /** A video whose source changes to another scene while this shot plays: frames after the shot begins, second of the piece. */ cuts?: {
      after: number;
      second: number;
    }[];
  };
};
/** "version" of film.json. 2: a closer shot after a lean goes to its own crop; a crop {"box"} on a picture that fills the film is what one sees; a real piece without its kind is refused. */
export const versionOf = (film: FilmData): number => Number((film as {version?: unknown}).version ?? 1);
export type Registry = {
  shots: Record<string, ShotDef & ShotExtras>;
  screens: Record<string, ScreenDef & Extras>;
  room: Record<string, ActSpec>;
};
const COMMON = [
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
];
const list = (o: object) =>
  Object.keys(o)
    .map((k) => k.replace('!', ''))
    .join(', ');
/** Dashes and quotes the fonts have; everything else on a screen is plain Latin. */
const LATIN = /^[\x20-\x7e\n·’‘“”…–—]*$/;
const TELUGU = /^[\x20-\x7e\n·’‘“”…–—\u0c00-\u0c7f\u200c]*$/;

const textsOf = (v: unknown): string[] =>
  typeof v === 'string'
    ? [v]
    : Array.isArray(v)
      ? v.flatMap(textsOf)
      : v && typeof v === 'object'
        ? Object.values(v).flatMap(textsOf)
        : [];

function fields(where: string, given: object, known: Record<string, string>, extra: string[] = []): string[] {
  const names = Object.keys(known);
  const out: string[] = [];
  for (const k of Object.keys(given))
    if (!names.includes(k) && !names.includes(`${k}!`) && !extra.includes(k))
      out.push(
        `${where}: unknown field "${k}" (known: ${[...extra, ...names].map((x) => x.replace('!', '')).join(', ')})`,
      );
  for (const k of names)
    if (k.endsWith('!') && (given as Record<string, unknown>)[k.slice(0, -1)] === undefined)
      out.push(`${where}: "${k.slice(0, -1)}" is missing (${known[k]})`);
  return out;
}

const MOVES = ['in', 'out', 'reveal', 'truck', 'hold'];
const ENTERS = ['cut', 'whip', 'flash'];
const CROPS = ['wide', 'mid', 'screen', 'line'];
const isNumbers = (v: unknown, n: number) =>
  Array.isArray(v) && v.length === n && v.every((x) => typeof x === 'number' && Number.isFinite(x));
/** A framing: a known name, or an object whose keys and values mean something. */
function cropProblems(where: string, crop: unknown, plate: PlateData): string[] {
  const names = [...new Set([...CROPS, ...Object.keys(plate.crops ?? {}).map((k) => k.replace(/@presenter$/, ''))])];
  const named = (v: unknown) => typeof v === 'string' && names.includes(v);
  if (typeof crop === 'string')
    return named(crop)
      ? []
      : [
          `${where}: no framing "${crop}" of this photograph (there are: ${names.join(', ')}; or {"part"}, {"box"}, {"focus", "zoom"}, {"above"})`,
        ];
  if (!crop || typeof crop !== 'object' || Array.isArray(crop))
    return [
      `${where}: a framing is a name or {"part"}, {"box"}, {"focus", "zoom"} or {"above"}, not ${JSON.stringify(crop)}`,
    ];
  const c = crop as Record<string, unknown>;
  const out = Object.keys(c)
    .filter((k) => !['focus', 'zoom', 'box', 'part', 'above'].includes(k))
    .map((k) => `${where}: unknown "${k}" in a framing (known: part, box, focus, zoom, above)`);
  if (out.length) return out;
  if (!Object.keys(c).length) out.push(`${where}: the framing is empty`);
  if (
    ['part', 'box', 'above'].filter((k) => c[k] !== undefined).length +
      (c.focus !== undefined || c.zoom !== undefined ? 1 : 0) >
    1
  )
    out.push(`${where}: a framing is only one of "part", "box", "above", "focus" with "zoom"`);
  if (c.part !== undefined && typeof c.part !== 'string')
    out.push(`${where}: "part" is the name of a part of the screen`);
  if (c.above !== undefined && !named(c.above))
    out.push(
      `${where}: "above" names a framing of this photograph (${names.join(', ')}), not ${JSON.stringify(c.above)}`,
    );
  if (
    c.focus !== undefined &&
    !(isNumbers(c.focus, 2) && (c.focus as number[]).every((v, i) => v >= -1200 && v <= plate.size[i]! + 1200))
  )
    out.push(`${where}: "focus" is [x, y] in the photograph's px (it is ${plate.size.join(' x ')})`);
  if (c.box !== undefined && !(isNumbers(c.box, 4) && (c.box as number[])[2]! > 0 && (c.box as number[])[3]! > 0))
    out.push(`${where}: "box" is [x, y, width, height] in the photograph's px`);
  if (c.zoom !== undefined && !(typeof c.zoom === 'number' && c.zoom >= 0.3 && c.zoom <= 6))
    out.push(`${where}: "zoom" is 0.3 to 6 (1 = the photograph's width fills the screen)`);
  return out;
}
/** Numbers in actions count things of the screen, of the shot or of the photograph: argument -> how many there are. */
type Bag = Record<string, unknown>;
const long = (v: unknown): number | undefined => (Array.isArray(v) ? v.length : undefined);
const COUNT: Record<string, (d: Bag, act: Bag) => number | undefined> = {
  line: (d, a) =>
    Array.isArray(d.files)
      ? long((d.files as Bag[])[Number(a.file ?? 1) - 1]?.lines)
      : Math.max(long(d.lines) ?? -1, long(d.next) ?? -1),
  file: (d) => (Array.isArray(d.files) ? d.files.length : undefined),
  row: (d) => (d.tool ? 3 : (long(d.rows) ?? long((d.servers as Bag | undefined)?.rows))),
  card: (d) => long(d.cards),
  copy: (d) => long(d.copies),
  part: (d) => long(d.parts),
  n: (d) => long(d.options),
};
const boxesOn = (p: PlateData): number =>
  p.points.ledY ? Object.keys(p.points.ledY as object).length : p.points.blueLeds ? 1 : 0;

export function checkFilm(film: FilmData, langs: Lang[], reg: Registry, photos: Photos): string[] {
  const out: string[] = [];
  if (!film || !Array.isArray(film.scenes) || !film.scenes.length)
    return ['film.json needs "film" (its name) and "scenes"'];
  if (!/^[a-z0-9-]+$/.test(film.film ?? ''))
    out.push('"film" is the film\'s folder name: small letters, digits and dashes');
  out.push(
    ...fields('film.json', film, {}, [
      'film',
      'title',
      'gold',
      'clock',
      'captions',
      'music',
      'scenes',
      'format',
      'form',
      'upper',
      'share',
      'strips',
      'map',
      'version',
      'part',
    ]),
  );
  if (![1, 2].includes(versionOf(film)))
    out.push(
      `film.json: "version" is 2 (the rules of today) or left away (a film from before them), not ${JSON.stringify((film as {version?: unknown}).version)}`,
    );
  if (film.format !== undefined && film.format !== 'news')
    out.push(`film.json: "format" is "news" or left away, not ${JSON.stringify(film.format)}`);
  if (film.form !== undefined && !['split', 'reel'].includes(film.form))
    out.push(
      `film.json: "form" is "split" (the presenter below from the first frame to the last), "reel" (the presenter below and the picture on the whole screen, in turns) or left away, not ${JSON.stringify(film.form)}`,
    );
  if (film.upper !== undefined && (film.upper !== 60 || film.form !== 'reel'))
    out.push(
      `film.json: "upper" is 60 (the story has the upper 60 percent of the screen while the presenter is there) in a film with "form": "reel", or left away, not ${JSON.stringify(film.upper)}`,
    );
  if (film.form && versionOf(film) !== 2) out.push('film.json: a film with "form" has "version": 2');
  if (film.share !== undefined) {
    if (typeof film.share !== 'number' || !(film.share >= 20 && film.share <= 60))
      out.push(
        `film.json: "share" is the percent of the time in which the presenter is on the screen, 20 to 60 (usual 40), not ${JSON.stringify(film.share)}`,
      );
    if (film.form === 'split')
      out.push(
        'film.json: a film with "share" has no "form" (look A) or "form": "reel" (look B, the whole screen in turns), not "split"',
      );
    if (film.format !== 'news' || versionOf(film) !== 2)
      out.push('film.json: a film with "share" has "version": 2 and "format": "news"');
  }
  if (film.form === 'reel' && film.share === undefined)
    out.push(
      'film.json: a film with "form": "reel" has "share" too (usual 40): core/share.ts counts the presenter and the real pictures in both looks',
    );
  if (film.strips !== undefined && !(film.strips === true && film.form === 'reel'))
    out.push('film.json: "strips" is true or left away, and only for an older film with "form": "reel"');
  if (film.form === 'reel')
    for (const m of film.scenes.flatMap((x) => x.moments ?? []))
      if (m.style !== 'split')
        out.push(
          `moment ${m.id}: a "reel" film (look B) has only moments with "style": "split", the presenter below: ${m.style === 'alone' ? '"alone" with its big line' : 'the presenter as a layer'} belongs to look A`,
        );
  if (film.form === 'reel')
    for (const m of film.scenes.flatMap((x) => x.moments ?? []))
      for (const k of ['from', 'to'] as const)
        if (m[k] && typeof m[k] === 'object')
          out.push(
            `moment ${m.id}: "${k}" is one for both languages in a "reel" film: they share the shots, so the presenter comes and goes at the same cues`,
          );
  if (film.music !== undefined) out.push(...musicProblems(film.music));
  for (const [lang, rules] of Object.entries(film.captions ?? {})) {
    if (!['en', 'te'].includes(lang)) out.push(`captions: no language "${lang}" (en or te)`);
    out.push(...fields(`captions.${lang}`, rules ?? {}, {}, ['write', 'tone', 'breakBefore', 'keep']));
    for (const [word, tone] of Object.entries(rules?.tone ?? {}))
      if (!['danger', 'success'].includes(tone))
        out.push(`captions.${lang}: the tone of "${word}" is "danger" or "success", not "${tone}"`);
    if (rules?.breakBefore !== undefined && !Array.isArray(rules.breakBefore))
      out.push(`captions.${lang}: "breakBefore" is a list of words`);
    if (rules?.keep !== undefined && !(Array.isArray(rules.keep) && rules.keep.every((k) => typeof k === 'string')))
      out.push(`captions.${lang}: "keep" is a list of words that stand together, ["Your Name"]`);
  }
  // stills and render take a shot, a scene, a moment or a frame by the same word: every name exists once
  const taken = new Map<string, string>();
  const claim = (id: unknown, what: string) => {
    if (typeof id !== 'string' || !/^[A-Za-z][\w.-]*$/.test(id))
      return void out.push(
        `${what}: its id ${JSON.stringify(id)} has to begin with a letter (letters, digits, dots, dashes)`,
      );
    if (['all', 'moments'].includes(id)) return void out.push(`${what}: "${id}" cannot be an id`);
    const before = taken.get(id);
    if (before) out.push(`${what}: the id "${id}" is taken by ${before}`);
    else taken.set(id, what);
  };
  film.scenes.forEach((x) => claim(x.id, `scene ${x.id}`));
  film.scenes.forEach((x) => (x.moments ?? []).forEach((m) => claim(m.id, `moment ${m.id ?? '(without an id)'}`)));
  film.scenes.forEach((x) =>
    (x.shots ?? []).forEach((y, n) => claim(y.id ?? `${x.id}.${n + 1}`, `shot ${n + 1} of scene ${x.id}`)),
  );
  for (const scene of film.scenes) {
    const S = `scene ${scene.id}`;
    out.push(...fields(S, scene, {}, ['id', 'narration', 'shots', 'moments']));
    const cues: Partial<Record<Lang, Set<string>>> = {};
    for (const lang of langs) {
      const raw = scene.narration?.[lang];
      if (!raw) {
        out.push(`${S}: no ${lang} narration`);
        continue;
      }
      const p = parseNarration(raw);
      cues[lang] = new Set(p.order);
      if (p.duplicates.length)
        out.push(`${S} (${lang}): cue ${p.duplicates.map((c) => `{${c}}`).join(', ')} is there twice`);
      for (const m of p.malformed) out.push(`${S} (${lang}): "${m}" is no cue; a cue is {small_letters}`);
      for (const t of p.tagProblems) out.push(`${S} (${lang}): a [tone] tag is wrong: ${JSON.stringify(t)}`);
    }
    const cue = (where: string, id: string | undefined, special: string[]) => {
      if (typeof id !== 'string') return void out.push(`${where}: needs a cue`);
      if (special.includes(id)) return;
      if (/^\d+$/.test(id))
        return void out.push(`${where}: "${id}" is a number. Use a cue: put {name} before the word in every language`);
      for (const lang of langs)
        if (cues[lang] && !cues[lang]!.has(id))
          out.push(
            `${where}: {${id}} is not in the ${lang} narration (there: ${[...cues[lang]!].join(', ')}). Add the marker before the word that means it; the voice stays valid`,
          );
    };
    if (!scene.shots?.length) out.push(`${S}: no shots`);
    let base: FilmShot | undefined;
    (scene.shots ?? []).forEach((shot, n) => {
      const id = shot.id ?? `${scene.id}.${n + 1}`;
      const at = `shot ${id}`;
      cue(at, shot.at, ['@start']);
      // a piece of our effects flies from one real thing into the next: its label changes where the picture does, not on the word
      const flight =
        isVfx(shot.plate) &&
        shot !== scene.shots[0] &&
        Number.isInteger(shot.after) &&
        shot.after! >= -40 &&
        shot.after! <= 60;
      if (
        shot.after !== undefined &&
        !flight &&
        !(
          Number.isInteger(shot.after) &&
          shot.after >= (shot.at === '@start' ? -8 : 1) &&
          shot.after <= 30 &&
          (shot.at !== '@start' || shot === scene.shots[0])
        )
      )
        out.push(
          `${at}: "after" is 1 to 30 frames after its cue (for a cut in a pause; a scene's first shot also -8 to -1: into the pause before it); without it the cut is 2 frames before the word`,
        );
      if (n === 0 && shot.at !== '@start') out.push(`${at}: the first shot of a scene begins at "@start"`);
      if (shot.closer && !base)
        out.push(`${at}: a closer shot goes closer on the photograph of the shot before it, and there is none`);
      const from = shot.closer ? base : undefined;
      const use = shot.use ?? from?.use;
      const def = reg.shots[use ?? ''];
      if (!def) out.push(`${at}: no shot type "${use}" (there are: ${list(reg.shots)})`);
      const plate = shot.plate ?? from?.plate;
      const p = photos.plates[plate ?? ''];
      if (!p && use === 'map')
        out.push(
          `${at}: the pictures of the map are not there yet: python -I news/kit/maps/fetch.py <data> ${film.film}`,
        );
      else if (!p) out.push(`${at}: no photograph "${plate}". Search one with: kit.mjs photos <words>`);
      if (
        def?.fields.other &&
        (shot.other ?? from?.other) !== undefined &&
        Object.keys(photos.plates[String(shot.other ?? from?.other)]?.screens ?? {}).length !== 1
      )
        out.push(`${at}: "other" is a photograph with one screen, not ${JSON.stringify(shot.other ?? from?.other)}`);
      if (def) out.push(...fields(at, {...from, ...shot}, def.fields, COMMON)); // a closer shot has the fields of the shot it goes on from
      if (shot.move !== undefined && !MOVES.includes(shot.move))
        out.push(`${at}: "move" is ${MOVES.join(', ')}, not ${JSON.stringify(shot.move)}`);
      if (shot.enter !== undefined && !ENTERS.includes(shot.enter))
        out.push(`${at}: "enter" is ${ENTERS.join(', ')}, not ${JSON.stringify(shot.enter)}`);
      for (const k of ['closer', 'optional'] as const)
        if (shot[k] !== undefined && typeof shot[k] !== 'boolean')
          out.push(`${at}: "${k}" is true or false, without quotes`);
      if (p && shot.crop !== undefined) out.push(...cropProblems(`${at}, crop`, shot.crop, p));
      if (shot.keep !== undefined && typeof shot.keep !== 'string' && !isNumbers(shot.keep, 4))
        out.push(`${at}: "keep" is a part of the screen, "screen", "none" or [x, y, width, height]`);
      if (!shot.about && !shot.closer) out.push(`${at}: "about" is missing: the idea on screen in a few plain words`);
      const screens: Record<string, ScreenData> =
        shot.screens ??
        (shot.screen ? {main: shot.screen} : from ? (from.screens ?? (from.screen ? {main: from.screen} : {})) : {});
      const acts: Record<string, ActSpec> = {...reg.room, ...def?.acts};
      for (const [where, s] of Object.entries(screens)) {
        const sd = reg.screens[s?.app];
        if (!sd) {
          out.push(`${at}: no screen "${s?.app}" (there are: ${list(reg.screens)})`);
          continue;
        }
        if (p && !p.screens[where])
          out.push(`${at}: the photograph ${plate} has no screen "${where}" (it has: ${list(p.screens) || 'none'})`);
        const full = {
          ...(from ? (from.screens?.[where] ?? (where === 'main' ? from.screen : undefined)) : undefined),
          ...s,
        };
        out.push(...fields(`${at}, screen ${s.app}`, full, sd.fields, ['app']));
        if (
          !Object.keys(sd.fields).some(
            (k) => k.endsWith('!') && (full as Record<string, unknown>)[k.slice(0, -1)] === undefined,
          )
        )
          out.push(...(sd.check?.(full) ?? []).map((m) => `${at}, screen ${s.app}: ${m}`));
        Object.assign(acts, sd.acts);
      }
      const native = (s?: ScreenData) => !!s && !!reg.screens[s.app ?? (from?.screen?.app as string)]?.telugu;
      const drawn = [shot.screen, ...Object.values(shot.screens ?? {})];
      for (const text of drawn.filter(native).flatMap(textsOf))
        if (!TELUGU.test(text))
          out.push(`${at}: "${text}" on a screen has a character that is neither plain Latin nor Telugu`);
      for (const text of [
        ...drawn
          .filter((s) => !native(s))
          .map((s) => s && {...s, mark: undefined} /* its own check: English or Telugu (screens/mark.tsx) */)
          .flatMap(textsOf),
        ...textsOf(shot.print),
      ])
        if (!LATIN.test(text))
          out.push(
            `${at}: "${text}" on a screen has a character that is not plain Latin; screens are English in both languages`,
          );
      for (const k of Object.keys(shot.print ?? {}))
        if (p && !p.paper[k])
          out.push(`${at}: the photograph ${plate} has no paper "${k}" (it has: ${list(p.paper) || 'none'})`);
        else if (p) out.push(...printProblems(p, k, [shot.print![k]!].flat()).map((m) => `${at}: ${m}`));
      const vfx = isVfx(plate);
      const most = vfx ? 24 /* a sound on every move */ : ((def as ShotExtras | undefined)?.actions ?? 4);
      if ((shot.do?.length ?? 0) > most)
        out.push(`${at}: ${shot.do!.length} actions; ${most} at most, cut the shot in two`);
      for (const d of shot.do ?? []) {
        cue(`${at}, action "${d.act}"`, d.at, ['@start']);
        if (d.until !== undefined) cue(`${at}, action "${d.act}" until`, d.until, ['@end']);
        const late = vfx && d.act === 'sound' ? 600 : 20;
        if (d.after !== undefined && !(Number.isInteger(d.after) && d.after >= -12 && d.after <= late))
          out.push(`${at}, action "${d.act}": "after" is -12 to 20 frames; anything later needs its own cue`);
        const spec = acts[d.act];
        if (!spec) out.push(`${at}: no action "${d.act}" here (there are: ${list(acts)})`);
        else out.push(...fields(`${at}, action "${d.act}"`, d, spec.args ?? {}, ['at', 'act', 'after', 'until', 'on']));
        const A = `${at}, action "${d.act}"`;
        const own = Object.keys(screens);
        if (d.on !== undefined && !own.includes(String(d.on)))
          out.push(
            `${A}: "on" names a screen of this shot (${own.join(', ') || 'it has none'}), not ${JSON.stringify(d.on)}`,
          );
        if (d.act === 'lean' && p) out.push(...cropProblems(`${A}, "to"`, d.to, p));
        // numbers of rows, lines, boxes ... within what is there
        const bags = [
          ...own
            .filter((k) => d.on === undefined || k === d.on)
            .map((k) => ({...(from?.screens?.[k] ?? (k === 'main' ? from?.screen : undefined)), ...screens[k]}) as Bag),
          {...from, ...shot} as Bag,
        ];
        for (const [arg, count] of Object.entries(COUNT)) {
          if (
            !spec ||
            typeof d[arg] !== 'number' ||
            !Object.keys(spec.args ?? {}).some((k) => k.replace('!', '') === arg)
          )
            continue;
          const most = Math.max(...bags.map((b) => count(b, d) ?? -1));
          if (most >= 0 && !((d[arg] as number) >= 1 && (d[arg] as number) <= most && Number.isInteger(d[arg])))
            out.push(
              `${A}: "${arg}" is ${String(d[arg])}, but there ${most === 1 ? 'is 1' : `are ${most}`}, counted from 1`,
            );
        }
        if (
          p &&
          !p.real &&
          !['clip', 'picture', 'post'].includes(use ?? '') /* they say themselves that it is no real piece */ &&
          d.box !== undefined &&
          spec?.args?.box &&
          !(Number(d.box) >= 1 && Number(d.box) <= boxesOn(p))
        )
          out.push(`${A}: "box" is ${String(d.box)}, but the photograph ${plate} has ${boxesOn(p)}`);
      }
      if (!shot.closer) base = shot;
    });
    for (const m of scene.moments ?? []) {
      out.push(
        ...fields(`moment ${m.id}`, m, {}, ['id', 'from', 'to', 'line', 'style', 'room', 'big', 'near', 'stay']),
      );
      out.push(...layoutProblems(m, langs, photos));
      for (const lang of langs)
        for (const [side, special] of [
          ['from', '@start'],
          ['to', '@end'],
        ] as const) {
          const e = m[side];
          const id = typeof e === 'object' && e ? e[lang] : e;
          if (typeof m.from === 'object' && !m.from[lang] && typeof m.to === 'object' && !m.to[lang]) continue; // not in this language
          if (!id) out.push(`moment ${m.id}: "${side}" has no cue for ${lang}`);
          else if (side === 'to' && id.includes('.')) {
            const [far, name] = id.split('.');
            const there = film.scenes.find((x) => x.id === far);
            if (!there || (name !== '@start' && !there.narration?.[lang]?.includes(`{${name}}`)))
              out.push(`moment ${m.id} to: there is no {${name}} in scene "${far}" (${lang})`);
          } else if (id !== special && cues[lang] && !cues[lang]!.has(id))
            out.push(
              `moment ${m.id} ${side}: {${id}} is not in the ${lang} narration (there: ${[...cues[lang]!].join(', ')})`,
            );
        }
    }
  }
  return out;
}
