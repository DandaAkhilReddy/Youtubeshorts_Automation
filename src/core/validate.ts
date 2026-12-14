/**
 * Everything the schema cannot express: ids that must resolve, cues that must
 * exist in every language, messages that need an edge to travel along,
 * narration that has to fit its format (59 seconds, or the template of a
 * 3-minute Short, and the opening and ending of the channel's series), and
 * words no video may say.
 */
import {z} from 'zod';
import {DEFAULT_BRAND, type SpokenBrand} from './brand';
import {FPS, MAX_TEMPO, MAX_VOICE_S, MIN_VOICE_S} from './constants';
import {forbiddenMessage, forbiddenWords} from './forbidden';
import {FORMATS, shortestLength, type FormatId} from './format';
import {CAPTION_RANGES, DRAWABLE_CHARS} from './glyphs.gen';
import {LANGUAGES, LANGUAGE_INFO, type Language} from './languages';
import {codePointLength, parseNarration} from './narration';
import {resolveStoryboard, type RenderProps} from './resolve';
import {
  cuedOf,
  schemaOf,
  storyboardSchema,
  type AgendaVisual,
  type AnyScene,
  type AnyStoryboard,
  type CodeVisual,
  type DiagramVisual,
  type DiagramVisualV2,
  type Part,
  type RecapVisual,
  type LogVisual,
  type RingVisual,
  type SequenceVisual,
  type Storyboard,
  type StoryboardOf,
  type StoryboardV2,
} from './storyboard';
import {estimateSpeechSeconds, estimateTiming, type PaceOf} from './timing';

export type Issue = {
  level: 'error' | 'warning';
  /** Where in the storyboard, e.g. `scenes[2].visual.steps[4]`. */
  path: string;
  message: string;
};

/** What checking a storyboard found. `S` is the storyboard of the format it was checked as: the 59-second one unless another is asked for. */
export type ValidationResult<S extends AnyStoryboard = Storyboard> =
  | {ok: true; storyboard: S; issues: Issue[]}
  | {ok: false; storyboard: null; issues: Issue[]};

const SPECIAL_AT = /^@/;

const duplicates = (ids: string[]): string[] => [...new Set(ids.filter((id, i) => ids.indexOf(id) !== i))];

/** Languages for which this storyboard carries narration. English is always one of them. */
export function storyboardLanguages(storyboard: Pick<AnyStoryboard, 'scenes'>): Language[] {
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

function checkDiagram(visual: DiagramVisual | DiagramVisualV2, path: string, add: (level: Issue['level'], p: string, m: string) => void): void {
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
      case 'count':
        checkNode(s.id, p);
        if ((s.from ?? 0) >= s.to) add('error', p, `a count runs up: "to" (${s.to}) has to be more than ${s.from === undefined ? 'where it starts, 0' : `"from" (${s.from})`}`);
        if (s.unit !== undefined) {
          checkDrawable(s.unit, `${p}.unit`, add);
          checkWords(s.unit, `${p}.unit`, 'en', add);
        }
        break;
      case 'note':
        if (s.near !== undefined) checkNode(s.near, p);
        break;
      case 'clear':
        break;
    }
  });
}

/** The most words a tag on a card of the agenda may have. */
const TAG_WORDS = 3;

/** A text that is drawn on screen from a field `checkVisualText` does not know by name. */
function checkWritten(text: string, path: string, add: (level: Issue['level'], p: string, m: string) => void): void {
  checkDrawable(text, path, add);
  checkWords(text, path, 'en', add);
}

/** The cards of an agenda or a recap are the parts of the video, one each, in their order. */
function checkCards(what: 'agenda' | 'recap', cards: ReadonlyArray<{part: string}>, parts: readonly Part[], path: string, add: (level: Issue['level'], p: string, m: string) => void): void {
  const wanted = parts.map((part) => part.id);
  const given = cards.map((card) => card.part);
  if (JSON.stringify(given) !== JSON.stringify(wanted)) {
    add('error', `${path}.cards`, `the ${what} has one card for each part, in the order of "parts" (${wanted.join(', ')}), and these are for ${given.join(', ')}`);
  }
}

function checkAgenda(visual: AgendaVisual, parts: readonly Part[], path: string, add: (level: Issue['level'], p: string, m: string) => void): void {
  checkCards('agenda', visual.cards, parts, path, add);
  visual.cards.forEach((card, index) => {
    if (card.tag === undefined) {
      if (card.tagAt !== undefined) add('error', `${path}.cards[${index}].tagAt`, 'this card has no "tag" to write on that cue: give it one, or take "tagAt" out');
      return;
    }
    const p = `${path}.cards[${index}].tag`;
    checkWritten(card.tag, p, add);
    const words = card.tag.trim().split(/\s+/).length;
    if (words > TAG_WORDS) add('error', p, `"${card.tag}" has ${words} words: a tag is one to ${TAG_WORDS} words. The title of the part says what it is; the tag only adds to it.`);
  });
}

function checkRecap(visual: RecapVisual, parts: readonly Part[], path: string, add: (level: Issue['level'], p: string, m: string) => void): void {
  checkCards('recap', visual.cards, parts, path, add);
  visual.cards.forEach((card, index) => checkWritten(card.takeaway, `${path}.cards[${index}].takeaway`, add));
}

function checkCode(visual: CodeVisual, path: string, add: (level: Issue['level'], p: string, m: string) => void): void {
  checkWritten(visual.title, `${path}.title`, add);
  visual.lines.forEach((line, index) => checkWritten(line, `${path}.lines[${index}]`, add));
  const count = visual.lines.length;
  const written = new Set<number>();
  (visual.steps ?? []).forEach((s, i) => {
    if (s.do === 'note') return;
    const p = `${path}.steps[${i}]`;
    for (const line of s.lines) {
      if (line > count) add('error', p, `line ${line} is not in this listing, which has ${count} ${count === 1 ? 'line' : 'lines'}: lines are counted from 1`);
      else if (s.do === 'show') written.add(line);
    }
    for (const line of duplicates(s.lines.map(String))) add('error', p, `line ${line} is named more than once`);
  });
  // A line no step writes in is never seen: say so, since the listing looks complete to its author.
  const never = visual.lines.map((_, index) => index + 1).filter((line) => !written.has(line) && visual.lines[line - 1]!.trim() !== '');
  if (never.length > 0) {
    add('warning', `${path}.steps`, `${never.length === 1 ? `line ${never[0]} is` : `lines ${never.join(', ')} are`} never written in: a line appears when a "show" step names it`);
  }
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
export function sceneCueRefs(scene: Pick<AnyScene, 'visual'>): Array<{at: string; path: string}> {
  return cuedOf(scene.visual).map(({at, path}) => ({at, path: `visual.${path}`}));
}

/**
 * Whether a storyboard's narration in a language, as it stands, has been voiced: its video is out, or it is being made
 * or uploaded from a recorded take of it.
 */
export type VoicedOf = (storyboard: AnyStoryboard, language: Language) => boolean;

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
  /**
   * What the narration of the channel's 3-minute Shorts says the same way in every video: its name as the voice says
   * it, the line every hook ends on, and its subscribe line (`SpokenBrand` in src/core/brand.ts). A channel with any of
   * them is a series, and a version 2 storyboard is held to the template its videos share (`checkSeries`). Without it,
   * or with none of the settings, a storyboard is held to the template of a 3-minute Short alone.
   * src/pipeline/inspect.ts gives the channel's (`channelSeries`).
   */
  series?: SpokenBrand;
};

/** Semantic checks on a storyboard, of either version, that already matches its schema. */
export function checkStoryboard(storyboard: AnyStoryboard, options: CheckOptions = {}): Issue[] {
  const issues: Issue[] = [];
  const add = (level: Issue['level'], path: string, message: string): void => {
    issues.push({level, path, message});
  };

  for (const id of duplicates(storyboard.scenes.map((s) => s.id))) {
    add('error', 'scenes', `scene id "${id}" is used more than once`);
  }
  if (storyboard.schemaVersion === 2) checkTemplate(storyboard, add);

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
      case 'agenda':
        checkAgenda(scene.visual, storyboard.schemaVersion === 2 ? storyboard.parts : [], `${path}.visual`, add);
        break;
      case 'recap':
        checkRecap(scene.visual, storyboard.schemaVersion === 2 ? storyboard.parts : [], `${path}.visual`, add);
        break;
      case 'code':
        checkCode(scene.visual, `${path}.visual`, add);
        break;
      default: {
        // Every picture is checked. One added to version 2 (`visualV2Schema`) without its checks does not compile here.
        const unchecked: never = scene.visual;
        throw new Error(`No checks for the picture of scene "${scene.id}": ${JSON.stringify(unchecked)}`);
      }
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

  // What the narration of a 3-minute Short is held to goes by the cues and the narration checked above: only a
  // storyboard without an error so far can be timed.
  const sound = !issues.some((issue) => issue.level === 'error');
  for (const language of languages) {
    if (storyboard.youtube[language] === undefined) {
      add('error', `youtube.${language}`, `missing YouTube title and description for ${LANGUAGE_INFO[language].name}`);
    }
    if (storyboard.schemaVersion === 2) {
      checkShort3Narration(storyboard, language, languages.length > 1, sound, options, add);
      // The channel's older series is "59 seconds" long, and its post texts say so: one copied into a 3-minute Short would be wrong.
      const meta = storyboard.youtube[language];
      for (const [field, text] of meta ? ([['title', meta.title], ['description', meta.description], ['tags', meta.tags.join(' ')], ['hashtags', meta.hashtags.join(' ')]] as const) : []) {
        const said = NAMES_59_SECONDS.exec(text);
        if (said) add('warning', `youtube.${language}.${field}`, `"${said[0]}" names the 59-second series, and this is a 3-minute Short: say how long this video is, or leave the length out.`);
      }
      continue;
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

// ---------------------------------------------------------------------------
// Version 2: the template of a 3-minute Short
// ---------------------------------------------------------------------------

/**
 * The numbers of the template every 3-minute Short follows. The narration budget and the times are for the voice
 * the channel records with, and are meant to be set again from its first 3-minute take.
 */
export const SHORT3_RULES = {
  /** Spoken characters of the whole narration: cue markers and the breaks between scenes excluded, spaces included. */
  narrationChars: {min: 2150, max: 2350},
  /** The longest a video may be estimated at, in seconds: 3 under the 179 the format allows, for a voice that reads slower than its pace. */
  maxEstimatedSeconds: 176,
  /** When the line that asks to subscribe starts, in seconds from the start of the video. */
  subscribeStart: {min: 40, max: 65},
  /** The least the subscribe line is spoken for: the tap animation plays over it. */
  minSubscribeSeconds: 2,
  /** The least the outro is spoken for: the closing subscribe animation plays over it. */
  minOutroSeconds: 4.5,
  /** How long the picture may stand without a step: a warning over the first, an error over the second. */
  still: {warningSeconds: 3, errorSeconds: 4},
  /**
   * The opening and ending every video of a series shares (`checkSeries`), for a channel that has a spoken name or a
   * subscribe line (`series` in `CheckOptions`).
   */
  series: {
    /** The most words the first sentence of the hook, its question, has in English: a warning over it. */
    hookQuestionWords: 18,
    /** Spoken characters of the next scene, about 4 to 5 s: a warning outside the first range, an error outside the second. */
    nextChars: {warning: {min: 55, max: 70}, error: {min: 45, max: 80}},
    /** How long the outro is spoken for, as estimated, over the full subscribe card: a warning outside. */
    outroSeconds: {min: 5.5, max: 6.5},
  },
} as const;

/** A length of 59 seconds as a post text writes it: "59s", "59 sec", "59-second", "59 seconds". */
const NAMES_59_SECONDS = /\b59[\s-]?(?:s|secs?|seconds?)\b/i;

/** The order of the roles, as a message names it. */
const ROLE_ORDER = 'hook, the teach scenes with one subscribe scene among them, why, recap, next, outro';

/**
 * The template of a 3-minute Short, as far as the order of its scenes says it: the hook first; then the teach scenes,
 * with one scene among them that asks for a subscription mid-way; the why scene, which asks the hook's question back,
 * right before the recap; and the recap, the next scene and the outro to close. Every part is taught, in order, each
 * in one run of scenes.
 *
 * The why scene is the template's since 14 December 2026, and the storyboards voiced before have none, so here it may
 * be left out; the agenda that named the parts after the hook was dropped then, and may still be the second scene of
 * those. A series holds a storyboard to the template as it is now: a why scene and no agenda (`checkSeriesShape`).
 */
function checkTemplate(storyboard: StoryboardV2, add: (level: Issue['level'], p: string, m: string) => void): void {
  const {scenes, parts} = storyboard;
  const last = scenes.length - 1;
  const fixed = new Map<number, {role: StoryboardV2['scenes'][number]['role']; where: string}>([
    [0, {role: 'hook', where: 'the first scene'}],
    [last - 2, {role: 'recap', where: 'the third scene from the end'}],
    [last - 1, {role: 'next', where: 'the scene before the last'}],
    [last, {role: 'outro', where: 'the last scene'}],
  ]);
  scenes.forEach((scene, index) => {
    const path = `scenes[${index}].role`;
    const place = fixed.get(index);
    if (place !== undefined) {
      if (scene.role !== place.role) add('error', path, `${place.where} of a 3-minute Short is its ${place.role}, not a "${scene.role}" scene. The order is: ${ROLE_ORDER}.`);
      return;
    }
    switch (scene.role) {
      case 'teach':
      case 'subscribe':
        return;
      case 'why':
        if (index !== last - 3) add('error', path, `the why scene comes right before the recap: it asks the hook's question back, and the recap answers it. The order is: ${ROLE_ORDER}.`);
        return;
      case 'agenda':
        // An older storyboard's, which named the parts right after the hook.
        if (index !== 1) add('error', path, `an agenda scene can only be the second scene, right after the hook, as in the storyboards made before it was dropped. The order is: ${ROLE_ORDER}.`);
        return;
      default:
        add('error', path, `a "${scene.role}" scene cannot come here: after the hook there are only teach scenes and the one subscribe scene, then the why scene right before the recap. The order is: ${ROLE_ORDER}.`);
    }
  });
  const asks = scenes.flatMap((scene, index) => (scene.role === 'subscribe' ? [index] : []));
  if (asks.length === 0) add('error', 'scenes', 'no scene has the role "subscribe": a 3-minute Short asks for a subscription once mid-way, in a scene of its own among the teach scenes, and again in its outro.');
  for (const index of asks.slice(1)) add('error', `scenes[${index}].role`, `scenes[${asks[0]}] is the subscribe scene already: a video asks once mid-way, and again in its outro.`);

  const ids = parts.map((part) => part.id);
  for (const id of duplicates(ids)) add('error', 'parts', `part id "${id}" is used more than once`);
  parts.forEach((part, index) => {
    checkDrawable(part.title, `parts[${index}].title`, add);
    checkWords(part.title, `parts[${index}].title`, 'en', add);
  });
  const named = ids.map((id) => `"${id}"`).join(', ');
  /** The furthest part a scene so far belongs to, to see one come back after a later one. */
  let furthest = -1;
  scenes.forEach((scene, index) => {
    const path = `scenes[${index}].part`;
    if (scene.part === undefined) {
      if (scene.role === 'teach') add('error', path, `a teach scene names the part it belongs to: one of ${named}.`);
      return;
    }
    if (scene.role !== 'teach' && scene.role !== 'subscribe') {
      add('error', path, `a "${scene.role}" scene belongs to no part: only teach scenes name one, and the subscribe scene when it keeps the picture of a part.`);
      return;
    }
    const at = ids.indexOf(scene.part);
    if (at < 0) {
      add('error', path, `"${scene.part}" is not a part of this storyboard: its parts are ${named}.`);
      return;
    }
    if (at < furthest) add('error', path, `part "${scene.part}" comes back after part "${ids[furthest]}": the parts are taught in the order "parts" lists them, each in one run of scenes.`);
    furthest = Math.max(furthest, at);
  });
  parts.forEach((part, index) => {
    if (!scenes.some((scene) => scene.role === 'teach' && scene.part === part.id)) add('error', `parts[${index}]`, `no teach scene belongs to part "${part.id}": every part is taught by at least one scene, or is not a part.`);
  });
}

const FAILURE_WORDS_EN = [
  // Something stops working.
  'fail\\w*', 'broke\\w*', 'break\\w*', 'crash\\w*', 'outage\\w*', 'down(?:time)?', 'dead', 'die[sd]?', 'dying', 'kill\\w*', 'stuck', 'stall\\w*', 'hang\\w*', 'hung', 'freez\\w*', 'froze\\w*',
  'fall\\w* over', 'fell over', 'overload\\w*', 'flood\\w*', 'drown\\w*', 'chok\\w*', 'melt\\w*', 'max\\w* out', 'run\\w* out', 'ran out', 'bottleneck\\w*', 'deadlock\\w*',
  // Something is slow, lost or late.
  'slow\\w*', 'lag\\w*', 'wait\\w*', 'late', 'timeout\\w*', 'time[sd]? out', 'lost', 'lose\\w*', 'losing', 'loss\\w*', 'drop\\w*', 'miss\\w*', 'forget\\w*', 'forgot\\w*', 'stale',
  // Something is wrong.
  'wrong\\w*', 'error\\w*', 'bug\\w*', 'mistak\\w*', 'bad', 'worse', 'worst', 'useless', 'corrupt\\w*', 'garbage', 'mess\\w*', 'chaos', 'duplicate\\w*', 'twice', 'conflict\\w*', 'collid\\w*', 'collision\\w*',
  'confus\\w*', 'guess\\w*', 'halluc\\w*', 'lie[sd]?', 'lying', 'blame\\w*', 'blind\\w*', 'problem\\w*', 'trouble\\w*', 'pain\\w*', 'risk\\w*', 'danger\\w*', 'expensive', 'waste\\w*',
  // Something is not safe.
  'unsafe', 'insecure', 'attack\\w*', 'hack\\w*', 'steal\\w*', 'stole\\w*', 'hijack\\w*', 'inject\\w*', 'poison\\w*', 'trick\\w*', 'fool\\w*', 'leak\\w*', 'expos\\w*', 'in the clear', 'stranger\\w*', 'anyone',
  // Something cannot be done, or never is.
  "can['\u2019]?t", 'cannot', "couldn['\u2019]?t", "won['\u2019]?t", "wouldn['\u2019]?t", "doesn['\u2019]?t", "don['\u2019]?t", "didn['\u2019]?t", "isn['\u2019]?t", "aren['\u2019]?t", "wasn['\u2019]?t",
  'never', 'nobody', 'no one', 'nothing', 'none', 'no idea', 'without', 'block\\w*', 'reject\\w*', 'refus\\w*', 'den(?:y|ies|ied)',
];
const NAMES_FAILURE_EN = new RegExp(`\\b(?:${FAILURE_WORDS_EN.join('|')})\\b`, 'iu');
/**
 * What says that something is not so, or is wrong, in the script a language is written in. Hindi and Telugu
 * narration is code-mixed, so the English words count there too; of their own words only a few plain ones are
 * known here, and a hook that uses others asks a question instead.
 */
const FAILURE_WORDS_NATIVE: Partial<Record<Language, readonly string[]>> = {
  // "not", "wrong".
  hi: ['नहीं', 'गलत'],
  // "is not there", "is not", "wrong".
  te: ['లేదు', 'కాదు', 'తప్పు'],
};

/** Short forms written with a full stop that does not end a sentence: "e.g. for your tools", "REST vs. MCP". */
const ABBREVIATION = /(?:^|[\s("'\u2018\u201C])(?:e\.g|i\.e|vs|cf|mr|mrs|ms|dr)\.$/iu;

/**
 * The first sentence of some spoken text: up to its first full stop, question mark, exclamation mark or danda that
 * ends a word. The full stop of a short form ("e.g.", "i.e.", "vs.") in the middle of the text does not end it.
 */
export function firstSentence(text: string): string {
  const end = /[.?!\u0964]+(?=["'\u2019\u201D)\]]*(?:\s|$))["'\u2019\u201D)\]]*/gsu;
  for (let match = end.exec(text); match; match = end.exec(text)) {
    const upTo = text.slice(0, match.index + match[0].length);
    const more = text.slice(upTo.length).trim().length > 0;
    if (more && match[0] === '.' && ABBREVIATION.test(upTo)) continue;
    return upTo.trim();
  }
  return text.trim();
}

/** Text that ends on a question mark, with an exclamation mark ("How?!") or a closing quote or bracket after it. */
const ENDS_ON_A_QUESTION = /[?\uFF1F][!\uFF01]*["'\u2019\u201D)\]]*$/u;

/**
 * Whether a sentence opens a video on a stake: it asks a question, or it names a failure, which is to say it has a
 * word for something that breaks, is slow, lost, wrong or unsafe, or that cannot be done ("fails", "the wrong
 * tool", "never", "can't"). The list is a wide net, not a judge of hooks: what it lets through is still read by a
 * person, and a stake it does not know can always be asked as a question.
 */
export function opensOnAStake(sentence: string, language: Language = 'en'): boolean {
  if (ENDS_ON_A_QUESTION.test(sentence.trim())) return true;
  if (NAMES_FAILURE_EN.test(sentence)) return true;
  return (FAILURE_WORDS_NATIVE[language] ?? []).some((word) => sentence.includes(word));
}

// ---------------------------------------------------------------------------
// The series: how every 3-minute Short of a channel opens and ends
// ---------------------------------------------------------------------------

/** Whether a channel's settings make its 3-minute Shorts a series: it has a spoken name, a hook line or a subscribe line. */
export const isSeries = (series: SpokenBrand | undefined): series is SpokenBrand =>
  series !== undefined && (series.spokenName !== undefined || series.hookLine !== undefined || series.subscribeLine !== undefined);

/**
 * Around a match, a Latin letter or a digit would make it part of a longer word. A Devanagari or Telugu ending that
 * code-mixed narration joins to an English word ("episodeमें", "Chainsని") does not.
 */
const NOT_AFTER_A_LETTER = '(?<![\\p{Script=Latin}\\p{N}])';
const NOT_BEFORE_A_LETTER = '(?![\\p{Script=Latin}\\p{N}])';
const latinWords = (pattern: string): string => `${NOT_AFTER_A_LETTER}(?:${pattern})${NOT_BEFORE_A_LETTER}`;

/**
 * Where a word of a hook's opening ends: no Latin letter, digit or vowel sign follows it, and no hyphen that joins it to
 * another word ("Part two-phase"). An ending of another script joined to it may follow ("episodeमें", "వీడియోలో"), but
 * a word never ends inside a syllable ("पिछली बार" is not the start of "पिछली बारिश").
 */
const WORD_END = '(?![\\p{Script=Latin}\\p{N}\\p{M}]|-[\\p{L}\\p{N}])';
/**
 * Where a phrase ends: the end of the opening, a mark that ends a phrase or a closing quote or bracket, but no hyphen that
 * joins a word ("Hi-fi").
 */
const PAUSE = '\\s*(?:$|[,!.?:;\\u0964\\u2013\\u2014"\'\\u2019\\u201D)\\]]|-(?![\\p{L}\\p{N}]))';

/** Whom a hook may speak to before it says anything: "Guys,", "Friends,", "दोस्तों,", "ఫ్రెండ్స్,". */
const VOCATIVES = ['everyone', 'everybody', 'friends', 'guys', 'folks', "y['\\u2019]?all", 'दोस्तों', 'दोस्तो', 'मित्रों', 'साथियों', 'ఫ్రెండ్స్', 'మిత్రులారా'];

/**
 * Words a hook may start on before it says anything, which its opening leaves out with an opening quote or bracket
 * before them: "So,", "Okay,", "Oh", "Well", whom it speaks to ("Guys,", "Okay everyone,"), and a few plain words of
 * Hindi and Telugu that do the same.
 */
const LEAD_INS = [
  ...['so', 'and', 'now', 'ok', 'okay', 'well', 'alright', 'all\\s+right', 'right', 'oh', 'but', 'hm+', 'um+', 'uh+'],
  ...VOCATIVES,
  // "So", "okay", "come on", "remember?".
  ...['तो', 'अच्छा', 'चलो', 'ओके', 'याद\\s+है', 'याद\\s+करो', 'याद\\s+कीजिए'],
  // "So", "okay", "then", "remember?".
  ...['సో', 'సరే', 'ఓకే', 'అయితే', 'మరి', 'గుర్తుందా'],
];
const LEADING = new RegExp(`^["'\\u2018\\u201C(\\[]*\\s*(?:(?:${LEAD_INS.join('|')})${WORD_END}[,!]?\\s+)*`, 'iu');

/** A number as narration says it, in English, Hindi or Telugu: "2", "two", "दो", "రెండు". */
const NUMBERS = [
  ...['\\p{Nd}+', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve'],
  ...['एक', 'दो', 'तीन', 'चार', 'पांच', 'पाँच', 'छह', 'छः', 'सात', 'आठ', 'नौ', 'दस'],
  ...['ఒకటి', 'రెండు', 'మూడు', 'నాలుగు', 'ఐదు', 'ఆరు', 'ఏడు', 'ఎనిమిది', 'తొమ్మిది', 'పది'],
].join('|');
/** A place in an order: "3rd", "second", "दूसरे", "రెండో". */
const ORDINALS = [
  ...['\\p{Nd}+(?:st|nd|rd|th)', 'first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth', 'ninth', 'tenth'],
  ...['पहले', 'पहला', 'पहली', 'दूसरे', 'दूसरा', 'दूसरी', 'तीसरे', 'तीसरा', 'तीसरी', 'चौथे', 'चौथा', 'चौथी'],
  ...['మొదటి', 'రెండో', 'రెండవ', 'మూడో', 'మూడవ', 'నాలుగో', 'నాలుగవ'],
].join('|');
/** What a series is made of, as a viewer looks back at it: "episode", "video", "एपिसोड", "వీడియో". */
const EPISODES = ['episode', 'lesson', 'video', 'एपिसोड', 'वीडियो', 'ఎపిసోడ్', 'వీడియో'].join('|');
/** What a series is made of, as it is numbered: an episode, and a part or a chapter too ("Part two", "పార్ట్ 2", not "First part of the request"). */
const NUMBERED = [EPISODES, 'part', 'chapter', 'पार्ट', 'పార్ట్'].join('|');
/** The one before: "last", "previous". */
const LAST = '(?:very\\s+)?(?:last|previous|earlier|prior)';
/**
 * The last episode, lesson or video, after "in", "on" or "from", or on its own: "in the last episode", "in last
 * video", "last video" ("At the last video frame" and "After the last episode aired" are no look back).
 */
const LAST_EPISODE = `(?:(?:in|on|from)\\s+(?:(?:the|our|my|this|that)\\s+)?)?${LAST}\\s+(?:${EPISODES})s?`;
/** "Hi" or "Welcome" greets before a pause or whom it greets ("Hi everyone", "Hey,", "Welcome back"), not in "Welcome emails" or "Hey Siri". */
const GREETED = `(?=${PAUSE}|\\s+(?:back|again|aboard|to|and|there|all|${VOCATIVES.join('|')})${WORD_END})`;

/**
 * What a hook may not open with, each looked for at the start of its opening (`openingOf`), after the words it may
 * start on before it says anything. A question that opens on its running example ("Why can the last episode of your
 * show load at once ...?") opens with none of them, whatever words it has after.
 *
 * A greeting or a welcome ("Hey everyone", "Welcome back", "नमस्ते", "హలో"). The episode before, which a viewer from
 * the feed has not seen: "Last time", "Previously,", the last episode, lesson or video, yesterday's video, and the
 * narrator's look back ("We asked last time", "हमने पिछली बार", "మనం గత సారి"). And an episode's number ("Episode two",
 * "In our 3rd episode", "Part two", "एपिसोड दो", "రెండో episode"). The English words count in every language, as
 * code-mixed Hindi and Telugu narration uses them, and so do a few plain words of Hindi and Telugu: a hook that greets
 * or looks back in other words is not caught here, and is still read by a person.
 */
const OPENERS: ReadonlyArray<{what: string; pattern: RegExp}> = [
  // Words that greet before a pause or whom they greet, and words that only greet.
  {what: 'a greeting', pattern: new RegExp(`^(?:hi|hello|hey|welcome|good\\s+(?:morning|afternoon|evening))${GREETED}|^(?:hiya|howdy|greetings|namaste|namaskar(?:am)?)${WORD_END}`, 'iu')},
  // "Namaste", "namaskar", "hello", "hi", "welcome", "you are welcome (again)".
  {what: 'a greeting', pattern: new RegExp(`^(?:नमस्ते|नमस्कार|हेलो|हैलो|हाय|वेलकम|(?:आपका|आप\\s+सबका|आप\\s+सभी\\s+का)\\s+(?:फिर\\s+से\\s+)?स्वागत|स्वागत)${WORD_END}`, 'iu')},
  // "Namaskaram", "namaste", "hello", "hi", "welcome", "welcome to you".
  {what: 'a greeting', pattern: new RegExp(`^(?:నమస్కారం|నమస్కారాలు|నమస్తే|హలో|హాయ్|వెల్\\u200C?కమ్|(?:మీకు\\s+)?స్వాగతం)${WORD_END}`, 'iu')},
  {
    what: 'the episode before',
    pattern: new RegExp(
      [
        // "Last time", "Remember last time", but not "Remember the last time your app crashed" or "After last time's outage".
        `^(?:(?:remember|recall),?\\s+)?last\\s+time${WORD_END}`,
        // "Previously,", "Previously on", "Earlier, we": not "Previously cached pages".
        `^previously(?=${PAUSE}|\\s+(?:on|in|we|I|you|here)${WORD_END})`,
        `^earlier(?=,?\\s+(?:on|we|I)${WORD_END})`,
        // "In the last episode", "Remember the previous lesson", "Our last video", "Last video,": not "The last video you watched".
        `^(?:(?:remember|recall),?\\s+(?:(?:the|our|my|that)\\s+)?|(?:our|my)\\s+)?${LAST_EPISODE}${WORD_END}`,
        // "In yesterday's video", "Yesterday we asked": not "Yesterday's backup".
        `^(?:(?:in|from|on)\\s+)?yesterday['\\u2019]s\\s+(?:${EPISODES}|question)s?${WORD_END}`,
        `^yesterday,?\\s+(?:we|I)${WORD_END}`,
        // The narrator's look back: "We asked last time", "As I said in the last episode", "As we saw previously,". Not
        // "We cache the last time a user logged in" or "We store your previously cached pages".
        `^(?:(?:as|like)\\s+)?(?:we|I)(?:\\s+[\\p{L}'\\u2019]+){0,3}?\\s+(?<!\\bthe\\s+)(?:last\\s+time|${LAST_EPISODE}|previously(?=${PAUSE}))${WORD_END}`,
      ].join('|'),
      'iu',
    ),
  },
  {
    what: 'the episode before',
    pattern: new RegExp(
      [
        // "Last time" and the last episode or video, on their own or after "we" or "I"; "yesterday's video".
        `^(?:(?:जैसा\\s+)?(?:हमने|हम|मैंने)(?:\\s+\\S+){0,2}?\\s+)?(?:पिछली|पिछले|पिछला|लास्ट)\\s*(?:बार|टाइम|time|(?:${EPISODES})s?)${WORD_END}`,
        `^कल\\s+(?:के|की|का|वाले|वाली)\\s+(?:${EPISODES})${WORD_END}`,
        // The same, with "last time" said four ways, with and without the space.
        `^(?:(?:మనం|మేము|నేను)(?:\\s+\\S+){0,2}?\\s+)?(?:గత|పోయిన|క్రితం|లాస్ట్)\\s*(?:సారి|టైమ్|టైం|time|(?:${EPISODES})s?)${WORD_END}`,
        `^నిన్నటి\\s*(?:${EPISODES})${WORD_END}`,
      ].join('|'),
      'iu',
    ),
  },
  {
    what: 'an episode number',
    pattern: new RegExp(
      `^(?:(?:in|from|on|for|of|this\\s+is|it['\\u2019]s|here['\\u2019]s)\\s+(?:(?:the|our|my|this|today['\\u2019]s)\\s+)?|(?:our|my|today['\\u2019]s)\\s+)?(?:(?:${NUMBERED}|ep\\.?)\\s*(?:#|no\\.?|number)?\\s*(?:${NUMBERS})|(?:${ORDINALS})\\s+(?:${EPISODES}))${WORD_END}`,
      'iu',
    ),
  },
];

/** The most words of a hook's first sentence that are its opening: as many as the longest thing it may not open with. */
const OPENING_WORDS = 8;

/**
 * The words a hook opens with: those of its first sentence after an opening quote and the words it may start on before
 * it says anything ("So,", "Guys,", "Okay everyone,"), eight at most. What a hook may not open with is looked for at
 * their start.
 */
export function openingOf(sentence: string): string {
  return sentence.trim().replace(LEADING, '').split(/\s+/u).slice(0, OPENING_WORDS).join(' ');
}

/** Titles a voice says in full that are often written short: the spoken name "Doctor Agent Chains" is written "Dr. AgentChains". */
const SHORT_TITLES: Readonly<Record<string, string>> = {doctor: 'dr', mister: 'mr', professor: 'prof', saint: 'st'};
const escapeRegExp = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&');
const nameWords = (spokenName: string): string[] => spokenName.trim().split(/\s+/u).map(escapeRegExp);

/**
 * The channel's name however narration may write it, from the name the voice says: its words in any case, with or
 * without what is between them ("AgentChains"), and a title also written short ("Dr.").
 */
function writtenName(spokenName: string): RegExp {
  const [first = '', ...rest] = nameWords(spokenName);
  const short = SHORT_TITLES[first.toLowerCase()];
  return new RegExp(latinWords([short === undefined ? first : `(?:${first}|${short}\\.?)`, ...rest].join('[\\s.-]*')), 'iu');
}

/** The channel's name as the voice says it: its words as they are, in any case, with spaces between them. */
const saidName = (spokenName: string): string => nameWords(spokenName).join('\\s+');

/** What the outro of every video of a series opens with: what comes next. */
const OUTRO_OPENS = /^["'\u2018\u201C]?next (?:episode|lesson):/iu;

/** The series' question as a writer fills it in, for a message to show. */
const HOOK_QUESTION = '"Why can [the running example] [what already works], but not [what today\'s video closes]?"';

/** Things found, in a sentence: "a greeting", "a greeting and the channel's name", "a, b and c". */
const listed = (things: readonly string[]): string => (things.length < 2 ? things.join('') : `${things.slice(0, -1).join(', ')} and ${things.at(-1)}`);

/**
 * The opening and ending every 3-minute Short of a series shares, in one language (`SpokenBrand` in src/core/brand.ts;
 * the template is the owner's, and docs/STORYBOARD_GUIDE_3MIN.md gives it): a hook whose first sentence is its question,
 * the one the next scene of the episode before left open, and that never opens with a greeting, the episode before, the
 * channel's name or an episode's number; the channel's subscribe line; a next scene that ends on the open question the
 * next video's hook asks back; and an outro that says what comes next and asks to subscribe to the channel by the name
 * the voice says. How long the outro is spoken for goes by the estimate, and is checked with the others that do, in
 * `checkShort3Narration`.
 *
 * Hindi and Telugu narration says these lines in words of its own, so there only what does not hang on English words
 * is checked: the hook's question mark and its opening, in the English words code-mixed narration uses and a few plain
 * words of its own; the channel's name, which every language writes in Latin letters as the voice says it; and the next
 * scene, by its question mark and its length. The number of words in the hook's question, the subscribe line and the
 * words the outro begins with ("Next episode:", "Subscribe to") are English, and are checked in English only.
 *
 * What is wrong with the text is an error whether or not it is voiced, as the opening sentence is. Only the length of
 * the next scene, a budget like that of the whole narration, is a warning for a narration voiced already (`level`).
 */
function checkSeries(
  storyboard: StoryboardV2,
  language: Language,
  spoken: readonly string[],
  series: SpokenBrand,
  voiced: {level: Issue['level']; since: string},
  add: (level: Issue['level'], p: string, m: string) => void,
): void {
  const indexOf = (role: StoryboardV2['scenes'][number]['role']): number => storyboard.scenes.findIndex((scene) => scene.role === role);
  const where = (index: number): string => `scenes[${index}].narration.${language}`;
  const english = language === 'en';
  const rules = SHORT3_RULES.series;

  const hook = indexOf('hook');
  if (hook >= 0) {
    const first = firstSentence(spoken[hook]!);
    // The question the next scene of the episode before left open, asked back: a question mark in every language.
    if (!ENDS_ON_A_QUESTION.test(first)) {
      add('error', where(hook), `the hook opens with "${first}", which is not a question. Every video of the series opens on its question, the one the next scene of the episode before left open, asked as if for the first time: ${HOOK_QUESTION}`);
    }
    // A sentence of Hindi has more words than its English (postpositions and auxiliaries are words of their own), and
    // one of Telugu fewer (they are joined to the word before): the count is an English one.
    const words = first.split(/\s+/u).filter((word) => /[\p{L}\p{N}]/u.test(word)).length;
    if (english && words > rules.hookQuestionWords) {
      add('warning', where(hook), `the hook's first sentence is ${words} words; the series asks its question in ${rules.hookQuestionWords} or fewer, for a viewer from the feed to take in at once: ${HOOK_QUESTION} Leave the cause and the answer to the two short sentences after it.`);
    }
    const opening = openingOf(first);
    const found = new Map<string, string>();
    for (const {what, pattern} of OPENERS) {
      const match = pattern.exec(opening);
      if (match && !found.has(what)) found.set(what, match[0]);
    }
    // The channel's name counts anywhere in the first sentence: it has no other meaning there.
    const name = series.spokenName === undefined ? null : writtenName(series.spokenName).exec(first);
    if (name) found.set("the channel's name", name[0]);
    if (found.size > 0) {
      add(
        'error',
        where(hook),
        `the hook opens with ${listed([...found].map(([what, said]) => `${what} ("${said}")`))}; a viewer who comes from the feed must never feel behind. Open on the question itself: ${HOOK_QUESTION}${name ? ' The outro names the channel.' : ''}`,
      );
    }
  }

  const ask = indexOf('subscribe');
  // The channel's line is its English one; Hindi and Telugu say it in the narrator's words, which no setting holds.
  if (english && ask >= 0 && series.subscribeLine !== undefined) {
    const line = series.subscribeLine.replace(/\s+/gu, ' ').trim();
    if (spoken[ask] !== line) add('warning', where(ask), `the subscribe scene says "${spoken[ask]}"; every video of the series says the channel's line (brand.subscribeLine), word for word: "${line}"`);
  }

  const next = indexOf('next');
  if (next >= 0) {
    const text = spoken[next]!;
    if (!ENDS_ON_A_QUESTION.test(text)) {
      add('error', where(next), `the next scene does not end on a question mark: it is the open loop the next video's hook asks back. End it on that question, in one to eight words: "[what the running example just did, and the twist]. [the open question]?"`);
    }
    const {warning, error} = rules.nextChars;
    const characters = codePointLength(text);
    const hard = characters < error.min || characters > error.max;
    if (hard || characters < warning.min || characters > warning.max) {
      const over = characters > warning.max;
      add(
        hard ? voiced.level : 'warning',
        where(next),
        `the next scene is ${characters} spoken characters; the series says it in ${warning.min} to ${warning.max}${hard ? `, and never in ${over ? `more than ${error.max}` : `fewer than ${error.min}`}` : ''}. ${over ? `Cut about ${characters - warning.max}` : `Add about ${warning.min - characters}`}.${hard ? voiced.since : ''}`,
      );
    }
  }

  const outro = indexOf('outro');
  if (outro >= 0) {
    const text = spoken[outro]!;
    // "Next episode" and "Next lesson" are English words, which Hindi and Telugu say in their own.
    if (english && !OUTRO_OPENS.test(text)) {
      add('error', where(outro), `the outro opens with "${firstSentence(text)}"; every video of the series opens it on what comes next: "Next episode: [the next topic]." or, after the last video of a lesson, "Next lesson: [the next lesson's title]."`);
    }
    const name = series.spokenName;
    if (name !== undefined) {
      if (english) {
        // The name may be in quotes, which the voice does not say: "Subscribe to “Doctor Agent Chains” to follow the series."
        if (!new RegExp(latinWords(`subscribe\\s+to\\s+["'\\u2018\\u201C]?${saidName(name)}["'\\u2019\\u201D]?`), 'iu').test(text)) {
          // The name written another way ("Dr. AgentChains") is what the spoken name is there to keep the voice from misreading.
          const written = writtenName(name).exec(text)?.[0];
          const misread = written !== undefined && !new RegExp(`^${saidName(name)}$`, 'iu').test(written);
          add(
            'error',
            where(outro),
            `the outro does not say "Subscribe to ${name}"${misread ? `: it writes the channel's name "${written}", which the voice may misread` : ''}. Every video of the series ends on it, with the channel's name as the voice says it (brand.spokenName): "Subscribe to ${name} to follow the series."`,
          );
        }
      } else if (!new RegExp(latinWords(saidName(name)), 'iu').test(text)) {
        add('error', where(outro), `the outro does not name the channel as the voice says it, "${name}" (brand.spokenName): every video of the series ends asking to subscribe to it. Write the name as it is, in Latin letters.`);
      }
    }
  }
}

/** A stretch of a video in which no step fires and no subscribe animation plays, in frames of the video. */
export type StillStretch = {
  /** The scene on screen when it starts, by its place in the storyboard. */
  scene: number;
  from: number;
  to: number;
};

/**
 * The stretches of a video, from its first frame to the end of its last word, in which nothing new is drawn: no
 * step of any scene fires, and no subscribe animation plays. Longest first is not promised: they come in the order
 * they happen. A scene taking over from another is not a step, since a scene that carries the picture on changes
 * nothing a viewer sees; a picture that is built again says so with a step at "@start".
 */
export function stillStretches(props: Pick<RenderProps, 'scenes' | 'voiceEndFrame' | 'subscribe'>): StillStretch[] {
  /** Every stretch in which something happens: a step is one frame of it, a subscribe animation its whole window. */
  const busy: Array<[number, number]> = [[0, 0]];
  for (const scene of props.scenes) {
    const steps = scene.visual.type === 'sequence' ? scene.visual.messages : scene.visual.steps;
    for (const step of steps) busy.push([scene.from + step.frame, scene.from + step.frame]);
  }
  for (const window of props.subscribe ?? []) busy.push([window.from, window.from + window.durationInFrames]);
  busy.push([props.voiceEndFrame, props.voiceEndFrame]);
  busy.sort((a, b) => a[0] - b[0] || a[1] - b[1]);

  const sceneAt = (frame: number): number => {
    const index = props.scenes.findIndex((scene) => frame < scene.from + scene.durationInFrames);
    return index < 0 ? props.scenes.length - 1 : index;
  };
  const stretches: StillStretch[] = [];
  let reached = 0;
  for (const [from, to] of busy) {
    if (from > props.voiceEndFrame) break;
    if (from > reached) stretches.push({scene: sceneAt(reached), from: reached, to: from});
    reached = Math.max(reached, Math.min(to, props.voiceEndFrame));
  }
  return stretches;
}

/** A time of the video as a viewer reads it on the player: 1:02.5. */
const clock = (seconds: number): string => `${Math.floor(seconds / 60)}:${(seconds % 60).toFixed(1).padStart(4, '0')}`;

/**
 * What the narration of a 3-minute Short is held to, in one language: its budget of characters, a video estimated
 * inside the format, an opening sentence that is a question or names a failure, the subscribe line at its time, an
 * outro long enough for its animation, and a picture that never stands still for long. And for a channel that is a
 * series (`series` in `CheckOptions`), the opening and ending its videos share (`checkSeries`), whose opening sentence
 * is a question and not only a stake, and an outro as long as theirs.
 *
 * All of it but the opening sentence goes by an estimate, at the pace of the voice that reads the language. So for a
 * narration voiced already, whose take and not the estimate says when things happen, each is a warning (`voiced`).
 * `timed` is false when the storyboard has an error already: the cues or the narration the estimate needs are not sound.
 */
function checkShort3Narration(
  storyboard: StoryboardV2,
  language: Language,
  several: boolean,
  timed: boolean,
  options: CheckOptions,
  add: (level: Issue['level'], p: string, m: string) => void,
): void {
  const format = FORMATS.short3;
  const name = LANGUAGE_INFO[language].name;
  const pace = options.pace?.(storyboard, language) ?? 1;
  const at = pace === 1 ? '' : ` at the pace of its voice (${pace} times the ${name} rate)`;
  const voiced = options.voiced?.(storyboard, language) ?? false;
  const level: Issue['level'] = voiced ? 'warning' : 'error';
  const sinceVoiced = voiced ? ' It is voiced already, and its take, not this estimate, says how it is: this matters only if it is voiced again.' : '';
  const where = `narration.${language}`;
  // A scene without this language's narration is reported where it is; nothing of the language can be counted or timed.
  if (storyboard.scenes.some((scene) => scene.narration[language] === undefined)) return;
  const spoken = storyboard.scenes.map((scene) => parseNarration(scene.narration[language]!).text);

  const {min, max} = SHORT3_RULES.narrationChars;
  const characters = spoken.reduce((sum, text) => sum + codePointLength(text), 0);
  const budget = `${name} narration is ${characters} spoken characters; a 3-minute Short takes ${min} to ${max}.`;
  if (characters < min) add(level, where, `${budget} Add about ${min - characters}.${sinceVoiced}`);
  else if (characters > max) add(level, where, `${budget} Cut about ${characters - max}.${sinceVoiced}`);

  const series = isSeries(options.series) ? options.series : undefined;
  const first = firstSentence(spoken[0]!);
  // A series holds its hook to more: its first sentence is a question (`checkSeries`), which is always a stake.
  if (series === undefined && !opensOnAStake(first, language)) {
    add(
      'error',
      `scenes[0].narration.${language}`,
      `the video opens with "${first}", which neither asks a question nor names a failure. Open on the question a viewer would ask ("Why can't your AI app just use your tools?"), or on what goes wrong without the idea.`,
    );
  }
  if (series) checkSeries(storyboard, language, spoken, series, {level, since: sinceVoiced}, add);

  const seconds = format.leadInSeconds + estimateSpeechSeconds(storyboard, language, pace) + format.tailSeconds;
  const least = shortestLength(format).seconds;
  if (seconds > SHORT3_RULES.maxEstimatedSeconds) {
    const over = Math.ceil((seconds - SHORT3_RULES.maxEstimatedSeconds) * LANGUAGE_INFO[language].charsPerSecond * pace);
    add(level, where, `the ${name} video is estimated at ${seconds.toFixed(0)}s${at}; at most ${SHORT3_RULES.maxEstimatedSeconds}s keeps it safely a Short. Cut about ${over} characters.${sinceVoiced}`);
  } else if (seconds < least) {
    add('warning', where, `the ${name} video is estimated at only ${seconds.toFixed(0)}s${at}; a 3-minute Short is at least ${least}s long, so it would hold on its last picture for about ${(least - seconds).toFixed(0)}s.`);
  }
  if (!timed) return;

  const timing = estimateTiming(storyboard, language, pace);
  const estimated = `estimated${pace === 1 ? '' : ` at its voice's pace of ${pace}`}${several ? `, in ${name}` : ''}`;
  const ask = storyboard.scenes.findIndex((scene) => scene.role === 'subscribe');
  if (ask >= 0) {
    const {start, end} = timing.scenes[ask]!;
    const {min: earliest, max: latest} = SHORT3_RULES.subscribeStart;
    if (start < earliest || start > latest) {
      add(level, `scenes[${ask}].narration.${language}`, `the subscribe line starts at ${clock(start)} (${estimated}); it belongs between ${clock(earliest)} and ${clock(latest)}. Move the scene ${start < earliest ? 'later' : 'earlier'}, or move words across it.${sinceVoiced}`);
    }
    if (end - start < SHORT3_RULES.minSubscribeSeconds) {
      add('warning', `scenes[${ask}].narration.${language}`, `the subscribe line is spoken in ${(end - start).toFixed(1)}s (${estimated}); its tap animation plays over it and wants about ${SHORT3_RULES.minSubscribeSeconds}s.`);
    }
  }
  const outro = storyboard.scenes.length - 1;
  const close = timing.scenes[outro]!.end - timing.scenes[outro]!.start;
  if (close < SHORT3_RULES.minOutroSeconds) {
    const short = Math.ceil((SHORT3_RULES.minOutroSeconds - close) * LANGUAGE_INFO[language].charsPerSecond * pace);
    add(level, `scenes[${outro}].narration.${language}`, `the outro is spoken in ${close.toFixed(1)}s (${estimated}); the closing subscribe animation plays over it and needs at least ${SHORT3_RULES.minOutroSeconds}s. Add about ${short} characters.${sinceVoiced}`);
  } else if (series) {
    // The outro of a series, as long in every video: to a tenth of a second, as it is said.
    const {min: shortest, max: longest} = SHORT3_RULES.series.outroSeconds;
    const said = Math.round(close * 10) / 10;
    if (said < shortest || said > longest) {
      const off = Math.max(1, Math.ceil((said < shortest ? shortest - close : close - longest) * LANGUAGE_INFO[language].charsPerSecond * pace));
      const line = `"Next episode: [the next topic]. Subscribe to ${series.spokenName ?? '[the channel]'} to follow the series."`;
      // Hindi and Telugu say the line in the narrator's words, with the channel's name as it is.
      const says = language === 'en' ? line : `the narrator's own words for ${line}`;
      add(
        'warning',
        `scenes[${outro}].narration.${language}`,
        `the outro is spoken in ${said.toFixed(1)}s (${estimated}); the series' outro takes ${shortest} to ${longest}s, over the full subscribe card: ${says} ${said < shortest ? 'Add' : 'Cut'} about ${off} characters.${sinceVoiced}`,
      );
    }
  }

  const {warningSeconds, errorSeconds} = SHORT3_RULES.still;
  for (const stretch of stillStretches(resolveStoryboard(storyboard, timing, {brand: DEFAULT_BRAND}))) {
    // To a tenth of a second, as it is said: a stretch a frame over the limit is at the limit.
    const length = Math.round(((stretch.to - stretch.from) / FPS) * 10) / 10;
    if (length <= warningSeconds) continue;
    add(
      length > errorSeconds ? level : 'warning',
      `scenes[${stretch.scene}].visual`,
      `nothing new is drawn for ${length.toFixed(1)}s, from ${clock(stretch.from / FPS)} to ${clock(stretch.to / FPS)} (${estimated}), in scene "${storyboard.scenes[stretch.scene]!.id}": cue a step on a word in that stretch. The picture changes about every 2s and never stands longer than ${warningSeconds}s.${length > errorSeconds ? sinceVoiced : ''}`,
    );
  }
}

/** What a format's storyboards are, as a message names them. */
const KIND: Record<FormatId, string> = {short59: 'a 59-second storyboard (schemaVersion 1, in content/storyboards)', short3: 'a 3-minute Short (schemaVersion 2, in content/shorts3, checked with --format short3)'};

/** How a storyboard is validated: as `checkStoryboard` checks it, and as the storyboard of a format. */
export type ValidateOptions<F extends FormatId = 'short59'> = CheckOptions & {
  /** The format the input is a storyboard of: the 59-second Short unless another is named. A storyboard of another format is refused. */
  format?: F;
};

/** Parse unknown JSON into a storyboard of a format (the 59-second Short unless another is named) and run every check. */
export function validateStoryboard<F extends FormatId = 'short59'>(input: unknown, options: ValidateOptions<F> = {}): ValidationResult<StoryboardOf<F>> {
  const format: FormatId = options.format ?? 'short59';
  const other: FormatId = format === 'short3' ? 'short59' : 'short3';
  // A storyboard of the other format would be refused field by field. Said once instead: it is the wrong kind.
  const version = typeof input === 'object' && input !== null ? (input as {schemaVersion?: unknown}).schemaVersion : undefined;
  if (version === (other === 'short3' ? 2 : 1) && version !== (format === 'short3' ? 2 : 1)) {
    return {ok: false, storyboard: null, issues: [{level: 'error', path: 'schemaVersion', message: `this is ${KIND[other]}, and ${KIND[format]} was asked for.`}]};
  }
  const parsed = schemaOf(format).safeParse(input);
  if (!parsed.success) {
    const issues: Issue[] = parsed.error.issues.map((issue) => ({
      level: 'error',
      path: issue.path.map((part, i) => (typeof part === 'number' ? `[${part}]` : `${i === 0 ? '' : '.'}${String(part)}`)).join(''),
      message: issue.message,
    }));
    return {ok: false, storyboard: null, issues};
  }
  const storyboard = parsed.data as StoryboardOf<F>;
  const issues = checkStoryboard(storyboard, options);
  if (issues.some((issue) => issue.level === 'error')) return {ok: false, storyboard: null, issues};
  return {ok: true, storyboard, issues};
}

export const formatIssues = (issues: Issue[]): string =>
  issues.map((issue) => `${issue.level.toUpperCase()} ${issue.path}: ${issue.message}`).join('\n');

/** JSON Schema of the storyboard format, for prompts, MCP tool descriptions and editors. */
export const storyboardJsonSchema = (): unknown => z.toJSONSchema(storyboardSchema);
