/**
 * Everything the schema cannot express: ids that must resolve, cues that must
 * exist in every language, messages that need an edge to travel along,
 * narration that has to fit in 59 seconds, and words no video may say.
 */
import {z} from 'zod';
import {MAX_TEMPO, MAX_VOICE_S, MIN_VOICE_S} from './constants';
import {forbiddenMessage, forbiddenWords} from './forbidden';
import {CAPTION_RANGES, DRAWABLE_CHARS} from './glyphs.gen';
import {LANGUAGES, LANGUAGE_INFO, type Language} from './languages';
import {parseNarration} from './narration';
import {
  storyboardSchema,
  type DiagramVisual,
  type LogVisual,
  type RingVisual,
  type Scene,
  type SequenceVisual,
  type Storyboard,
} from './storyboard';
import {estimateSpeechSeconds, type PaceOf} from './timing';

export type Issue = {
  level: 'error' | 'warning';
  /** Where in the storyboard, e.g. `scenes[2].visual.steps[4]`. */
  path: string;
  message: string;
};

export type ValidationResult =
  | {ok: true; storyboard: Storyboard; issues: Issue[]}
  | {ok: false; storyboard: null; issues: Issue[]};

const SPECIAL_AT = /^@/;

const duplicates = (ids: string[]): string[] => [...new Set(ids.filter((id, i) => ids.indexOf(id) !== i))];

/** Languages for which this storyboard carries narration. English is always one of them. */
export function storyboardLanguages(storyboard: Storyboard): Language[] {
  return LANGUAGES.filter((language) => storyboard.scenes.some((scene) => scene.narration[language] !== undefined));
}

const DRAWABLE = new Set(Array.from(DRAWABLE_CHARS));
/** Fields of a visual whose text is drawn on screen. */
const ON_SCREEN_FIELDS = new Set(['label', 'sub', 'text']);

/**
 * On-screen text may only use characters the bundled fonts contain. Anything
 * else (an arrow, an emoji, a letter of another script) would be drawn in
 * whatever font the rendering machine happens to have, or as an empty box.
 */
function checkDrawable(text: string, path: string, add: (level: Issue['level'], p: string, m: string) => void): void {
  const missing = [...new Set(Array.from(text).filter((char) => !DRAWABLE.has(char)))];
  if (missing.length === 0) return;
  add(
    'error',
    path,
    `"${text}" contains ${missing.map((char) => `"${char}"`).join(', ')}, which the video's fonts cannot draw. On-screen text is limited to Latin letters, digits and common punctuation: no arrows, emoji or other scripts.`,
  );
}

const CAPTION_DRAWS = new Set(CAPTION_RANGES.flatMap(([first, last]) => Array.from({length: last - first + 1}, (_, index) => first + index)));
/** What the browser draws as one character: a flag, or emoji joined by a zero-width joiner, is one. */
const graphemes = new Intl.Segmenter('en', {granularity: 'grapheme'});

/**
 * What of `text` no face of burned-in captions can draw (`CAPTION_RANGES`), each as the browser draws it, once.
 * Spaces and the joiners between letters draw nothing and are never in it. A letter typed with a combining mark is
 * drawn as the one character the two compose into (NFC) when the file of the face that has the letter has that
 * character too: the Latin faces keep Latin-1 in one file, so Chrome draws "e" and a combining acute as the face's "é",
 * but "o" and a combining double acute ("ő" is in another file), or a sign that stands for a letter (U+212B for "Å"),
 * in a font of the machine.
 */
export function undrawnInCaptions(text: string): string[] {
  const drawn = (char: string): boolean => /[\s\p{Cf}]/u.test(char) || CAPTION_DRAWS.has(char.codePointAt(0)!);
  const latin1 = (char: string): boolean => char.length === 1 && char.codePointAt(0)! < 0x100 && drawn(char);
  const whole = (cluster: string): boolean => Array.from(cluster).every(drawn) || (latin1(cluster[0]!) && latin1(cluster.normalize('NFC')));
  return [...new Set(Array.from(graphemes.segment(text), ({segment}) => segment).filter((cluster) => !whole(cluster)))];
}

/** Hyphens no face of the captions draws, which stand for the plain one: U+2010 and the non-breaking U+2011. */
const HYPHENS = new Set(['\u2010', '\u2011']);
const codePoints = (text: string): string => Array.from(text, (char) => `U+${char.codePointAt(0)!.toString(16).toUpperCase().padStart(4, '0')}`).join(' ');

/**
 * What to type in place of `cluster`, which no face of the captions draws, when it stands for something one does: a
 * plain hyphen for another hyphen, and the letter a face has for one typed otherwise ("ő" for "o" and a combining
 * double acute, "Å" for the Angstrom sign).
 */
function typeInstead(cluster: string): string | undefined {
  if (HYPHENS.has(cluster)) return 'a plain hyphen, "-",';
  const composed = cluster.normalize('NFC');
  return composed !== cluster && undrawnInCaptions(composed).length === 0 ? `"${composed}" (${codePoints(composed)}), the same letter as the faces have it,` : undefined;
}

/**
 * Narration may only use characters that a face of burned-in captions can draw (`undrawnInCaptions`). Anything else,
 * such as an arrow, a root or an approximation sign, a check mark, an emoji, a flag or a letter of another script,
 * would be drawn in whatever font the rendering machine has, at a width that differs from one machine to the next, so
 * no caption page with it could be checked to fit (nor measured once for all: on one machine Chrome set "√" at about
 * half an em and "⟶" at more than 1.3). The voice reads such symbols unpredictably anyway, which is why the guide
 * keeps them out of narration. One that stands for what a face draws is asked for as that (`typeInstead`).
 */
function checkCaptionDrawable(text: string, path: string, add: (level: Issue['level'], p: string, m: string) => void): void {
  const undrawn = undrawnInCaptions(text);
  for (const cluster of undrawn) {
    const instead = typeInstead(cluster);
    if (instead !== undefined) add('error', path, `the narration has "${cluster}" (${codePoints(cluster)}), which no font of the captions can draw: type ${instead} in its place.`);
  }
  const missing = undrawn.filter((cluster) => typeInstead(cluster) === undefined);
  if (missing.length === 0) return;
  add(
    'error',
    path,
    `the narration has ${missing.map((cluster) => `"${cluster}"`).join(', ')}, which no font of the captions can draw and the voice reads unpredictably. Say ${missing.length === 1 ? 'it' : 'them'} in words: narration uses Latin, Devanagari and Telugu letters and common punctuation only.`,
  );
}

/**
 * Profanity and insults, which no narrator's tone allows (src/core/forbidden.ts).
 * Checked here, in every narration, every piece of on-screen text and the YouTube
 * text, so the rule holds for a storyboard however it was written. `language` is
 * the language the text is in: a narration's or YouTube text's own, English for
 * what is drawn on screen.
 */
function checkWords(text: string, path: string, language: Language, add: (level: Issue['level'], p: string, m: string) => void): void {
  const words = forbiddenWords(text, language);
  if (words.length > 0) add('error', path, forbiddenMessage(words));
}

/** Every piece of on-screen text inside a visual, wherever the format puts it. */
function checkVisualText(value: unknown, path: string, add: (level: Issue['level'], p: string, m: string) => void): void {
  if (Array.isArray(value)) {
    value.forEach((item, index) => checkVisualText(item, `${path}[${index}]`, add));
  } else if (typeof value === 'object' && value !== null) {
    for (const [key, child] of Object.entries(value)) {
      if (typeof child === 'string') {
        if (ON_SCREEN_FIELDS.has(key)) {
          checkDrawable(child, `${path}.${key}`, add);
          checkWords(child, `${path}.${key}`, 'en', add);
        }
      } else checkVisualText(child, `${path}.${key}`, add);
    }
  }
}

function checkDiagram(visual: DiagramVisual, path: string, add: (level: Issue['level'], p: string, m: string) => void): void {
  const nodeIds = visual.nodes.map((n) => n.id);
  const groupIds = (visual.groups ?? []).map((g) => g.id);
  const nodeSet = new Set(nodeIds);
  for (const id of duplicates([...nodeIds, ...groupIds])) add('error', `${path}.nodes`, `id "${id}" is used more than once`);

  const placed = visual.rows.flat();
  for (const id of duplicates(placed)) add('error', `${path}.rows`, `node "${id}" appears in rows more than once`);
  for (const id of placed) if (!nodeSet.has(id)) add('error', `${path}.rows`, `rows mention "${id}", which is not a node`);
  for (const id of nodeIds) if (!placed.includes(id)) add('error', `${path}.rows`, `node "${id}" is missing from rows`);

  const edgeKey = (a: string, b: string): string => `${a}>${b}`;
  const edges = new Set<string>();
  (visual.edges ?? []).forEach((edge, i) => {
    for (const end of [edge.from, edge.to]) {
      if (!nodeSet.has(end)) add('error', `${path}.edges[${i}]`, `edge refers to "${end}", which is not a node`);
    }
    if (edge.from === edge.to) add('error', `${path}.edges[${i}]`, 'an edge cannot connect a node to itself');
    if (edges.has(edgeKey(edge.from, edge.to)) || edges.has(edgeKey(edge.to, edge.from))) {
      add('error', `${path}.edges[${i}]`, `there is already an edge between "${edge.from}" and "${edge.to}"`);
    }
    edges.add(edgeKey(edge.from, edge.to));
  });
  const connected = (a: string, b: string): boolean => edges.has(edgeKey(a, b)) || edges.has(edgeKey(b, a));

  (visual.groups ?? []).forEach((group, i) => {
    for (const member of group.members) {
      if (!nodeSet.has(member)) add('error', `${path}.groups[${i}]`, `group member "${member}" is not a node`);
    }
  });

  const checkRef = (ref: string, p: string): void => {
    if (ref.includes('>')) {
      const [a, b] = ref.split('>') as [string, string];
      if (!connected(a, b)) add('error', p, `"${ref}" is not an edge in this diagram`);
    } else if (!nodeSet.has(ref) && !groupIds.includes(ref)) {
      add('error', p, `"${ref}" is not a node or group in this diagram`);
    }
  };
  const checkNode = (id: string, p: string): void => {
    if (!nodeSet.has(id)) add('error', p, `"${id}" is not a node in this diagram`);
  };

  (visual.steps ?? []).forEach((s, i) => {
    const p = `${path}.steps[${i}]`;
    switch (s.do) {
      case 'show':
      case 'hide':
      case 'highlight':
      case 'pulse':
      case 'dim':
        s.ids.forEach((ref) => checkRef(ref, p));
        break;
      case 'send':
        s.path.forEach((id) => checkNode(id, p));
        for (let k = 1; k < s.path.length; k++) {
          const a = s.path[k - 1]!;
          const b = s.path[k]!;
          if (nodeSet.has(a) && nodeSet.has(b) && !connected(a, b)) {
            add('error', p, `send goes from "${a}" to "${b}" but there is no edge between them`);
          }
        }
        break;
      case 'broadcast':
        checkNode(s.from, p);
        for (const target of s.to) {
          checkNode(target, p);
          if (nodeSet.has(s.from) && nodeSet.has(target) && !connected(s.from, target)) {
            add('error', p, `broadcast goes from "${s.from}" to "${target}" but there is no edge between them`);
          }
        }
        break;
      case 'fail':
      case 'recover':
        s.ids.forEach((id) => checkNode(id, p));
        break;
      case 'badge':
      case 'set':
      case 'store':
        checkNode(s.id, p);
        break;
      case 'note':
        if (s.near !== undefined) checkNode(s.near, p);
        break;
      case 'clear':
        break;
    }
  });
}

function checkSequence(visual: SequenceVisual, path: string, add: (level: Issue['level'], p: string, m: string) => void): void {
  const ids = visual.actors.map((a) => a.id);
  for (const id of duplicates(ids)) add('error', `${path}.actors`, `actor id "${id}" is used more than once`);
  visual.messages.forEach((message, i) => {
    for (const end of [message.from, message.to]) {
      if (!ids.includes(end)) add('error', `${path}.messages[${i}]`, `"${end}" is not an actor`);
    }
  });
}

function checkRing(visual: RingVisual, path: string, add: (level: Issue['level'], p: string, m: string) => void): void {
  const nodeIds = visual.nodes.map((n) => n.id);
  const keyIds = (visual.keys ?? []).map((k) => k.id);
  for (const id of duplicates([...nodeIds, ...keyIds])) add('error', path, `id "${id}" is used more than once`);
  if (visual.nodes.every((n) => n.hidden)) add('error', `${path}.nodes`, 'at least one ring node must be visible from the start');
  const positions = visual.nodes.map((n) => n.pos);
  if (new Set(positions).size !== positions.length) add('error', `${path}.nodes`, 'two ring nodes share the same position');

  // Which nodes are on the ring as the steps go by, in the order the storyboard lists them.
  const onRing = new Map(visual.nodes.map((n) => [n.id, !n.hidden]));
  (visual.steps ?? []).forEach((s, i) => {
    const p = `${path}.steps[${i}]`;
    switch (s.do) {
      case 'place':
        for (const key of s.keys) if (!keyIds.includes(key)) add('error', p, `"${key}" is not a key on this ring`);
        break;
      case 'add':
        if (!nodeIds.includes(s.node)) add('error', p, `"${s.node}" is not a node on this ring`);
        else if (onRing.get(s.node)) add('warning', p, `node "${s.node}" is already on the ring when this step adds it, so nothing happens. Mark it hidden to have it join here.`);
        onRing.set(s.node, true);
        break;
      case 'remove':
        if (!nodeIds.includes(s.node)) add('error', p, `"${s.node}" is not a node on this ring`);
        onRing.set(s.node, false);
        break;
      case 'highlight':
        for (const id of s.ids) {
          if (!nodeIds.includes(id) && !keyIds.includes(id)) add('error', p, `"${id}" is not a node or key on this ring`);
        }
        break;
      case 'arc':
      case 'clear':
      case 'note':
        break;
    }
  });
}

function checkLog(visual: LogVisual, path: string, add: (level: Issue['level'], p: string, m: string) => void): void {
  const ids = visual.lanes.map((l) => l.id);
  const capacity = visual.capacity ?? 6;
  for (const id of duplicates(ids)) add('error', `${path}.lanes`, `lane id "${id}" is used more than once`);
  const lane = (id: string, p: string): void => {
    if (!ids.includes(id)) add('error', p, `"${id}" is not a lane`);
  };
  // What each lane holds as the steps go by, in the order the storyboard lists them: enough to
  // catch a step that asks for an entry which is not there.
  const held = new Map(ids.map((id) => [id, 0]));
  const down = new Set<string>();
  const holds = (id: string): number => held.get(id) ?? 0;
  (visual.steps ?? []).forEach((s, i) => {
    const p = `${path}.steps[${i}]`;
    switch (s.do) {
      case 'append':
        lane(s.lane, p);
        if (holds(s.lane) >= capacity) add('warning', p, `lane "${s.lane}" already holds ${capacity} entries, so this one is dropped. Raise "capacity" or truncate the lane first.`);
        else held.set(s.lane, holds(s.lane) + 1);
        break;
      case 'truncate':
        lane(s.lane, p);
        if (s.count > holds(s.lane)) add('warning', p, `lane "${s.lane}" holds ${holds(s.lane)} entries at this point, fewer than the ${s.count} this step drops.`);
        held.set(s.lane, Math.max(0, holds(s.lane) - s.count));
        break;
      case 'fail':
        lane(s.lane, p);
        down.add(s.lane);
        break;
      case 'recover':
        lane(s.lane, p);
        down.delete(s.lane);
        break;
      case 'read':
        lane(s.lane, p);
        if (s.index > capacity) add('error', p, `index ${s.index} is beyond the lane capacity of ${capacity}`);
        // One past the last entry is where a reader that has caught up waits; further out there is nothing.
        else if (s.index > holds(s.lane) + 1) add('warning', p, `lane "${s.lane}" holds ${holds(s.lane)} entries at this point, so there is nothing to read at position ${s.index}.`);
        break;
      case 'replicate':
        lane(s.from, p);
        s.to.forEach((id) => lane(id, p));
        // A lane that is down neither sends nor receives.
        if (!down.has(s.from)) for (const id of s.to) if (!down.has(id)) held.set(id, Math.max(holds(id), holds(s.from)));
        break;
      case 'commit': {
        const most = Math.max(0, ...held.values());
        if (s.index > capacity) add('error', p, `index ${s.index} is beyond the lane capacity of ${capacity}`);
        else if (s.index > most) add('warning', p, `no lane holds more than ${most} entries at this point, so there is nothing to commit at position ${s.index}.`);
        break;
      }
      case 'highlight':
        s.lanes.forEach((id) => lane(id, p));
        break;
      case 'clear':
      case 'note':
        break;
    }
  });
}

/** Every `at` value used by a scene's visual. */
export function sceneCueRefs(scene: Scene): Array<{at: string; path: string}> {
  const visual = scene.visual;
  const steps = visual.type === 'sequence' ? visual.messages : (visual.steps ?? []);
  const key = visual.type === 'sequence' ? 'messages' : 'steps';
  return steps.map((s, i) => ({at: s.at, path: `visual.${key}[${i}]`}));
}

/**
 * Whether a storyboard's narration in a language, as it stands, has been voiced: its video is out, or it is being made
 * or uploaded from a recorded take of it.
 */
export type VoicedOf = (storyboard: Storyboard, language: Language) => boolean;

/** How a storyboard is checked. */
export type CheckOptions = {
  /**
   * The pace of the voice that reads each language (src/core/timing.ts), which its 59-second estimate goes by. Without
   * it every voice speaks at its language's rate. src/pipeline/inspect.ts gives the channel's (`channelPace`).
   */
  pace?: PaceOf;
  /**
   * Which narrations are voiced already, as they stand. The estimate is for a narration still to be voiced: once there
   * is a take, the take says whether it fits (NarrationTooLongError when it is laid on the timeline,
   * src/render/verify.ts on the finished file), so a voiced narration the estimate finds too long is warned about, not
   * refused. A pace measured after it was voiced changes no take. Without it, every narration is still to be voiced.
   * src/pipeline/inspect.ts gives the ones its video's records count as voiced (`voicedNarrations`).
   */
  voiced?: VoicedOf;
};

/** Semantic checks on a storyboard that already matches the schema. */
export function checkStoryboard(storyboard: Storyboard, options: CheckOptions = {}): Issue[] {
  const issues: Issue[] = [];
  const add = (level: Issue['level'], path: string, message: string): void => {
    issues.push({level, path, message});
  };

  for (const id of duplicates(storyboard.scenes.map((s) => s.id))) {
    add('error', 'scenes', `scene id "${id}" is used more than once`);
  }

  const languages = storyboardLanguages(storyboard);

  checkDrawable(storyboard.title, 'title', add);
  if (storyboard.kicker !== undefined) checkDrawable(storyboard.kicker, 'kicker', add);
  if (storyboard.hook !== undefined) checkDrawable(storyboard.hook, 'hook', add);
  for (const [field, text] of [['title', storyboard.title], ['kicker', storyboard.kicker], ['hook', storyboard.hook]] as const) {
    if (text !== undefined) checkWords(text, field, 'en', add);
  }

  storyboard.scenes.forEach((scene, index) => {
    const path = `scenes[${index}]`;
    checkVisualText(scene.visual, `${path}.visual`, add);
    switch (scene.visual.type) {
      case 'diagram':
        checkDiagram(scene.visual, `${path}.visual`, add);
        break;
      case 'sequence':
        checkSequence(scene.visual, `${path}.visual`, add);
        break;
      case 'ring':
        checkRing(scene.visual, `${path}.visual`, add);
        break;
      case 'log':
        checkLog(scene.visual, `${path}.visual`, add);
        break;
    }

    const refs = sceneCueRefs(scene);
    const used = new Set(refs.filter((r) => !SPECIAL_AT.test(r.at)).map((r) => r.at));

    for (const language of languages) {
      const raw = scene.narration[language];
      const p = `${path}.narration.${language}`;
      if (raw === undefined) {
        add('error', p, `scene "${scene.id}" has no ${LANGUAGE_INFO[language].name} narration, but other scenes do`);
        continue;
      }
      const parsed = parseNarration(raw);
      for (const id of parsed.duplicates) add('error', p, `cue marker {${id}} appears more than once`);
      for (const fragment of parsed.malformed) {
        add('error', p, `"${fragment}" looks like a broken cue marker; markers are written {like-this}`);
      }
      if (parsed.text.length === 0) add('error', p, 'narration has no spoken text');
      checkWords(parsed.text, p, language, add);
      checkCaptionDrawable(parsed.text, p, add);
      for (const id of used) {
        if (!(id in parsed.cues)) add('error', p, `a step fires at cue "${id}" but the narration has no {${id}} marker`);
      }
      for (const id of parsed.order) {
        if (!used.has(id)) add('warning', p, `cue marker {${id}} is not used by any step`);
      }
      // The next scene takes over as soon as this one has been spoken, so a step cued after the last word is barely seen.
      if (index < storyboard.scenes.length - 1) {
        const spoken = Array.from(parsed.text);
        for (const id of used) {
          const offset = parsed.cues[id];
          if (offset !== undefined && !spoken.slice(offset).some((ch) => /[\p{L}\p{N}]/u.test(ch))) {
            add('warning', p, `cue marker {${id}} comes after the last word, so its step gets under a second on screen. Move the marker a few words earlier.`);
          }
        }
      }
    }
    if (index < storyboard.scenes.length - 1) {
      for (const ref of refs) {
        if (ref.at === '@end') add('warning', `${path}.${ref.path}`, 'a step at "@end" gets under a second on screen before the next scene. Cue it on a word near the end instead.');
      }
    }
  });

  for (const language of LANGUAGES) {
    const meta = storyboard.youtube[language];
    if (meta === undefined) continue;
    const p = `youtube.${language}`;
    checkWords(meta.title, `${p}.title`, language, add);
    checkWords(meta.description, `${p}.description`, language, add);
    meta.tags.forEach((tag, index) => checkWords(tag, `${p}.tags[${index}]`, language, add));
    meta.hashtags.forEach((hashtag, index) => checkWords(hashtag, `${p}.hashtags[${index}]`, language, add));
  }

  for (const language of languages) {
    if (storyboard.youtube[language] === undefined) {
      add('error', `youtube.${language}`, `missing YouTube title and description for ${LANGUAGE_INFO[language].name}`);
    }
    const pace = options.pace?.(storyboard, language) ?? 1;
    const seconds = estimateSpeechSeconds(storyboard, language, pace);
    const p = `narration.${language}`;
    const name = LANGUAGE_INFO[language].name;
    // A voice measured faster or slower than the language's rate is estimated at its own pace, and the author is told so.
    const at = pace === 1 ? '' : ` at the pace of its voice (${pace} times the ${name} rate)`;
    if (seconds > MAX_VOICE_S * MAX_TEMPO) {
      const estimate = `${name} narration is estimated at ${seconds.toFixed(0)}s${at}; at most ${MAX_VOICE_S.toFixed(0)}s fits.`;
      if (options.voiced?.(storyboard, language)) {
        add('warning', p, `${estimate} It is voiced already, and its take, not this estimate, says whether it fits: this matters only if it is voiced again.`);
      } else add('error', p, `${estimate} Cut about ${Math.ceil((1 - MAX_VOICE_S / seconds) * 100)}% of the words.`);
    } else if (seconds > MAX_VOICE_S) {
      add('warning', p, `${name} narration is estimated at ${seconds.toFixed(0)}s${at}, slightly over the ${MAX_VOICE_S.toFixed(0)}s budget; the take may need speeding up.`);
    } else if (seconds < MIN_VOICE_S) {
      add('warning', p, `${name} narration is estimated at only ${seconds.toFixed(0)}s${at}; aim for 50 to 56 seconds so the video does not feel empty.`);
    }
  }

  return issues;
}

/** Parse unknown JSON into a storyboard and run every check. */
export function validateStoryboard(input: unknown, options: CheckOptions = {}): ValidationResult {
  const parsed = storyboardSchema.safeParse(input);
  if (!parsed.success) {
    const issues: Issue[] = parsed.error.issues.map((issue) => ({
      level: 'error',
      path: issue.path.map((part, i) => (typeof part === 'number' ? `[${part}]` : `${i === 0 ? '' : '.'}${String(part)}`)).join(''),
      message: issue.message,
    }));
    return {ok: false, storyboard: null, issues};
  }
  const issues = checkStoryboard(parsed.data, options);
  if (issues.some((issue) => issue.level === 'error')) return {ok: false, storyboard: null, issues};
  return {ok: true, storyboard: parsed.data, issues};
}

export const formatIssues = (issues: Issue[]): string =>
  issues.map((issue) => `${issue.level.toUpperCase()} ${issue.path}: ${issue.message}`).join('\n');

/** JSON Schema of the storyboard format, for prompts, MCP tool descriptions and editors. */
export const storyboardJsonSchema = (): unknown => z.toJSONSchema(storyboardSchema);
