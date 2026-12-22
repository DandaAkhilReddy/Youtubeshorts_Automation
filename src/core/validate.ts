/**
 * Everything the schema cannot express: ids that must resolve, cues that must
 * exist in every language, messages that need an edge to travel along,
 * narration that has to fit its format (59 seconds, or the template of a
 * 3-minute Short, and the template of the channel's series), and words no
 * video may say.
 */
import {z} from 'zod';
import {DEFAULT_BRAND, type SpokenBrand} from './brand';
import {FPS, MAX_TEMPO, MAX_VOICE_S, MIN_VOICE_S} from './constants';
import {forbiddenMessage, forbiddenWords} from './forbidden';
import {FORMATS, shortestLength, type FormatId} from './format';
import {CAPTION_RANGES, DRAWABLE_CHARS} from './glyphs.gen';
import {LANGUAGES, LANGUAGE_INFO, type Language} from './languages';
import {DELIVERY_TAG_NAMES, DELIVERY_TAGS, codePointLength, isDeliveryTag, parseNarration, tagPauses, type ParsedNarration, type TagProblem} from './narration';
import {isBigWord} from './build';
import {BIG_WORD_CHARS} from './storyboard';
import {keyedWords, RX_LINES_MOST} from './written';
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
import {ESTIMATED_PAUSE_S, endingFrom, endingPace, estimateSpeechSeconds, estimateTiming, estimatedSceneSeconds, pacingAt, playedPace, recordedPace, type PaceOf, type TempoOf} from './timing';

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

/** Whether a number is written whole with this many decimals: 0.88 with 2, 3 with 0, not 0.035 with 2. */
const hasDecimals = (value: number, decimals: number): boolean => {
  const scaled = value * 10 ** decimals;
  return Math.abs(scaled - Math.round(scaled)) < 1e-6;
};

/**
 * Every count on one box reads its stopwatch's dial the same way all through the video: one `turn` for every reading
 * of a box, by its id, in every scene that draws it (1 when a count gives none). Said of the counts that differ from
 * the first.
 */
function checkTurns(storyboard: AnyStoryboard, add: (level: Issue['level'], p: string, m: string) => void): void {
  const first = new Map<string, {turn: number; path: string}>();
  storyboard.scenes.forEach((scene, index) => {
    if (scene.visual.type !== 'diagram') return;
    (scene.visual.steps ?? []).forEach((step, at) => {
      if (step.do !== 'count' || step.where !== 'sub') return;
      const turn = step.turn ?? 1;
      const path = `scenes[${index}].visual.steps[${at}]`;
      const known = first.get(step.id);
      if (!known) first.set(step.id, {turn, path});
      else if (known.turn !== turn) add('error', `${path}.turn`, `the readings of "${step.id}" turn its hand once round every ${known.turn} (${known.path}), and this one every ${turn}: give every count on one box the same "turn", so that its dial means the same all through the video.`);
    });
  });
}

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

/** The delivery tags written in some text, in any case: "[pause]", "[Curious]". A word in brackets that names none ("[0]") is no tag. */
const tagsIn = (text: string): string[] => Array.from(text.matchAll(/\[([^[\]]*)\]/gu), (match) => match[0]).filter((tag) => isDeliveryTag(tag.slice(1, -1).trim().replace(/\s+/gu, ' ').toLowerCase()));

/**
 * A delivery tag written where text is drawn. It is a direction for the voice (src/core/narration.ts): on screen it
 * would be drawn as it is written, and nothing on screen is read aloud.
 */
function checkNoTags(text: string, path: string, add: (level: Issue['level'], p: string, m: string) => void): void {
  const tags = tagsIn(text);
  if (tags.length === 0) return;
  add('error', path, `"${text}" has ${tags.map((tag) => `"${tag}"`).join(', ')}, a delivery tag, which is for the voice and only ever written in narration. On-screen text is short labels: leave the tag out.`);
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
          checkNoTags(child, `${path}.${key}`, add);
          checkWords(child, `${path}.${key}`, 'en', add);
        }
      } else checkVisualText(child, `${path}.${key}`, add);
    }
  }
}

/**
 * How many delivery tags a narration may use before `validate` warns: more than this in one scene, or more than this
 * many a scene over the whole narration. ElevenLabs: too many audio tags in one generation can make the voice unstable,
 * and one take is the whole narration. About one a scene, where the mood turns, is what the guide asks for.
 */
export const TAG_RULES = {mostPerScene: 3, mostPerSceneOverall: 1.5} as const;

/** The delivery tags, as a message lists them. */
const TAG_LIST = DELIVERY_TAG_NAMES.map((name) => `[${name}]`).join(', ');

/** What is wrong with a narration's delivery tags, said: each an error, voiced or not, as a broken cue marker is. */
function tagMessage(problem: TagProblem): string {
  switch (problem.kind) {
    case 'unknown': {
      const near = problem.tag.slice(1, -1).trim().replace(/\s+/gu, ' ').toLowerCase();
      const meant = isDeliveryTag(near) ? ` Write it "[${near}]", as the list has it.` : '';
      return `"${problem.tag}" is not a delivery tag of the series: a narration uses ${TAG_LIST}, and nothing else in square brackets, which the voice would take as a direction it may not follow, or read aloud.${meant}`;
    }
    case 'in-marker':
      return `"${problem.tag}" is written inside a cue marker, or a cue marker inside it: write them one after the other, the tag first, "[pause] {where}Where".`;
    case 'joins':
      return `"${problem.said}": the tag runs the words on both sides of it together, and splits a word or two. Put it between words, with a space before or after it: "go? [pause] Next".`;
    case 'unclosed':
      return `"${problem.fragment}" opens or closes no delivery tag: a tag is one of ${TAG_LIST}, in square brackets.`;
  }
}

/**
 * A placeholder of a template left in a narration: the guide and these messages write the words a writer fills in
 * between angle brackets ("Watch the next video: <the next topic>."), since square brackets are delivery tags.
 */
const PLACEHOLDER = /<\p{L}[^<>]*>/gu;

/**
 * A narration's delivery tags, in one scene and in one language: what is wrong with them, and how many there are. And
 * a placeholder left in it, which the voice would read aloud: an error, voiced or not, as a tag that is none is.
 */
function checkTags(parsed: ParsedNarration, path: string, add: (level: Issue['level'], p: string, m: string) => void): void {
  for (const problem of parsed.tagProblems) add('error', path, tagMessage(problem));
  for (const placeholder of parsed.text.match(PLACEHOLDER) ?? []) {
    add('error', path, `"${placeholder}" is a placeholder of a template, which the voice would read aloud: write the words it stands for in its place.`);
  }
  if (parsed.tags.length > TAG_RULES.mostPerScene) {
    add(
      'warning',
      path,
      `the scene has ${parsed.tags.length} delivery tags; more than ${TAG_RULES.mostPerScene} in one scene can make the voice unstable. Keep one where the mood turns and a pause before a reveal: the standard ending has three in each of its two scenes.`,
    );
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
    // A medium is drawn as what carries the messages, both ways: it has no heads and no dashes to give it.
    const medium = 'medium' in edge ? edge.medium : undefined;
    const unused = medium === undefined ? [] : (['both', 'dashed'] as const).filter((field) => edge[field] === true);
    if (unused.length > 0) {
      add('warning', `${path}.edges[${i}]`, `a ${medium} link carries messages both ways and is drawn without heads or dashes, so ${unused.map((field) => `"${field}"`).join(' and ')} ${unused.length > 1 ? 'do' : 'does'} nothing on it: leave ${unused.length > 1 ? 'them' : 'it'} out.`);
    }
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
  /** A message has one head: a locked one is a padlock, so it cannot be a thing as well. */
  const checkHead = (message: object, p: string): void => {
    if ('cargo' in message && message.cargo !== undefined && 'lock' in message && message.lock === true) {
      add('error', p, 'a message travels as one thing: a locked one is drawn as a padlock, so leave "cargo" or "lock" out.');
    }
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
        if ('from' in s && s.do === 'show' && s.from !== undefined) {
          checkNode(s.from, p);
          if (s.ids.includes(s.from)) add('error', p, `"${s.from}" cannot come out of itself: name the box it comes out of in "from", and only the new boxes in "ids".`);
        }
        break;
      case 'send':
        checkHead(s, p);
        if ('blocked' in s && s.blocked === true && s.outcome !== undefined) add('error', p, 'a blocked message never arrives, so it has no outcome: leave out "outcome" or "blocked".');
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
        checkHead(s, p);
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
      case 'drop':
        s.ids.forEach((id) => checkNode(id, p));
        break;
      case 'snap':
      case 'plug':
        for (const ref of s.ids) {
          if (ref.includes('>')) checkRef(ref, p);
          else add('error', p, `"${s.do}" names arrows, written "from>to": "${ref}" is not one`);
        }
        break;
      case 'badge':
      case 'set':
      case 'store':
        checkNode(s.id, p);
        break;
      case 'count': {
        checkNode(s.id, p);
        // A reading on the second line may stand still: one whose start is its end is in place at once.
        const reading = s.where === 'sub';
        if (reading ? (s.from ?? 0) > s.to : (s.from ?? 0) >= s.to) {
          add('error', p, `a count runs up: "to" (${s.to}) has to be ${reading ? 'at least' : 'more than'} ${s.from === undefined ? 'where it starts, 0' : `"from" (${s.from})`}`);
        }
        // Written with as many decimals as it says, and no more: whole numbers unless it says.
        const decimals = s.decimals ?? 0;
        for (const [field, value] of [['to', s.to], ['from', s.from]] as const) {
          if (value !== undefined && !hasDecimals(value, decimals)) {
            add('error', `${p}.${field}`, `${value} has more decimals than the count is written with (${decimals}): ${s.decimals === undefined ? 'give the count "decimals"' : `write it with ${decimals === 0 ? 'none' : `at most ${decimals}`}, or give the count more "decimals"`}.`);
          }
        }
        if (s.turn !== undefined && !reading) add('error', `${p}.turn`, '"turn" says how far a reading turns the hand of a stopwatch, and a reading is written as the second line: add "where": "sub", or leave "turn" out.');
        if (reading) {
          const node = visual.nodes.find((each) => each.id === s.id);
          if (node && node.sub === undefined) {
            add('error', p, `a reading replaces the second line of "${s.id}", which has none: declare it with the reading it starts at (such as "sub": "0.00 s"), so that the box is measured with a second line in every scene that draws it.`);
          }
        }
        if (s.unit !== undefined) {
          checkDrawable(s.unit, `${p}.unit`, add);
          checkWords(s.unit, `${p}.unit`, 'en', add);
        }
        break;
      }
      case 'stamp':
        checkNode(s.id, p);
        break;
      case 'note':
        if (s.near !== undefined) checkNode(s.near, p);
        if ('big' in s && s.big === true) {
          if ('stay' in s && s.stay === true) add('error', p, 'a big word leaves the board on its own: leave out "stay" or "big".');
          if (s.near !== undefined) add('error', p, 'a big word is written in the middle of the stage, not near a box: leave out "near".');
          if (s.text.length > BIG_WORD_CHARS) add('error', `${p}.text`, `a big word is a keyword or a number of at most ${BIG_WORD_CHARS} characters ("${s.text}" is ${s.text.length}).`);
        }
        if ('bubble' in s && s.bubble !== undefined) {
          if ('big' in s && s.big === true) add('error', p, 'a big word is not a speech bubble: leave out "big" or "bubble".');
          else if (s.near === undefined) add('error', p, 'a speech bubble needs "near": the box its tail points to.');
        }
        break;
      case 'zoom':
        for (const ref of s.ids) checkRef(ref, p);
        if (s.ids.length === 0 && s.scale !== undefined) add('warning', p, 'a zoom that names nothing shows the whole board, at full size: its "scale" does nothing.');
        break;
      case 'clear':
        break;
    }
  });
}

/**
 * How a 3-minute Short writes its hook's question ("style 2"): `hookWritten` and `hookKey` are about `hook`, and the
 * words of `hookKey` are words of it, as they stand in it.
 */
function checkHookWriting(storyboard: StoryboardV2, add: (level: Issue['level'], p: string, m: string) => void): void {
  const {hook, hookWritten, hookKey} = storyboard;
  if (hook === undefined) {
    if (hookWritten !== undefined) add('error', 'hookWritten', '"hookWritten" says how the written question comes on, and this storyboard writes none: add "hook".');
    if (hookKey !== undefined) add('error', 'hookKey', '"hookKey" names words of the written question, and this storyboard writes none: add "hook".');
    return;
  }
  if (hookKey !== undefined && keyedWords(hook, hookKey).length === 0) add('error', 'hookKey', `"${hookKey}" is not words of the hook "${hook}" as they stand in it, one after another.`);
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

/**
 * The question the episode before a 3-minute Short left open: the next scene of the topic before it in the series, as
 * its English narration says it, cue markers left out. Undefined for a first episode, or one whose episode before is not
 * known.
 */
export type PreviousNextOf = (storyboard: StoryboardV2) => string | undefined;

/**
 * What comes after a 3-minute Short in the plan of its series, which its outro names: another video of its day, or,
 * after the last video of a day, the next day's lesson, by its title.
 */
export type ComesNext = {kind: 'video'} | {kind: 'lesson'; title: string};

/**
 * What comes after a 3-minute Short in the plan of its series (`ComesNext`). Undefined for a topic no day lists, or the
 * last video of the last day planned: nothing is known to come next, and its outro is held to the series' line alone.
 */
export type ComesNextOf = (storyboard: StoryboardV2) => ComesNext | undefined;

/**
 * Which day of the series a 3-minute Short is in: its lesson's place in content/lessons.json, counted from 1, which
 * the day line of its hook says (`checkDayLine`). Undefined for a topic no lesson lists: it is in no day, and says none.
 */
export type DayOf = (storyboard: StoryboardV2) => number | undefined;

/** How a storyboard is checked. */
export type CheckOptions = {
  /**
   * The pace of the voice that reads each language (src/core/timing.ts), which its 59-second estimate goes by. Without
   * it every voice speaks at its language's rate. src/pipeline/inspect.ts gives the channel's (`channelPace`). It is the
   * pace as heard: a voice played faster than it was recorded (`voiceTempo`) is estimated at that faster pace.
   */
  pace?: PaceOf;
  /**
   * How much faster than it was recorded the voice that reads each language is played (`tempo` in
   * config/channel.json). Its pace above already includes it; the tempo is for what has to know it apart: the budget
   * of a 3-minute Short's characters, which grows with it (`narrationCharsAt`), and the outro's window, which bounds a
   * line of the series and is held at the pace the voice records at, so that a voice played faster keeps exactly the
   * lines it had. Without it every voice is played as recorded. src/pipeline/inspect.ts gives the channel's
   * (`channelVoiceTempo`).
   */
  voiceTempo?: TempoOf;
  /**
   * The tempo the ending of a 3-minute Short, its next scene and outro, is played at in each language (`endingTempo` in
   * config/channel.json): its pace there is the voice's as recorded at that tempo, and what is estimated of the ending,
   * the budget among it, goes by it. Without it, the ending is played at the voice's tempo (`voiceTempo`), as everything
   * before it is. src/pipeline/inspect.ts gives the channel's (`channelEndingTempo`).
   */
  endingTempo?: TempoOf;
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
   * it, the line every hook ends on, its subscribe line and the line every outro opens with (`SpokenBrand` in
   * src/core/brand.ts). A channel with any of them is a series, and a version 2 storyboard is held to the template its
   * videos share (`checkSeries`). Without it, or with none of the settings, a storyboard is held to the template of a
   * 3-minute Short alone.
   * src/pipeline/inspect.ts gives the channel's (`channelSeries`).
   */
  series?: SpokenBrand;
  /**
   * The question the episode before each 3-minute Short left open, which the hook of a series asks back
   * (`checkSeries`). Without it, no hook is held to an episode before. src/pipeline/inspect.ts gives the channel's
   * (`channelPreviousNext`), from content/lessons.json and content/shorts3.
   */
  previousNext?: PreviousNextOf;
  /**
   * What comes after each 3-minute Short in the plan of the series, which the outro of a series names (`checkOutro`):
   * "Watch the next video:" and its topic, which after the last video of a day is the next day's title.
   * Without it, an outro is held to the series' line alone. src/pipeline/inspect.ts gives the channel's
   * (`channelComesNext`), from content/lessons.json.
   */
  comesNext?: ComesNextOf;
  /**
   * Which day of the series each 3-minute Short is in, which the day line right after its hook's question says
   * (`checkDayLine`): "Day one of learning AI, from zero to hero." Without it, for a topic in no day, or for a channel
   * that is no series (`series`), no narration is held to a day line. src/pipeline/inspect.ts gives the channel's (`channelDay`), from content/lessons.json.
   */
  day?: DayOf;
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
  if (storyboard.schemaVersion === 2) {
    checkTemplate(storyboard, add);
    checkTurns(storyboard, add);
  }

  const languages = storyboardLanguages(storyboard);

  checkDrawable(storyboard.title, 'title', add);
  if (storyboard.kicker !== undefined) checkDrawable(storyboard.kicker, 'kicker', add);
  if (storyboard.hook !== undefined) checkDrawable(storyboard.hook, 'hook', add);
  if (storyboard.schemaVersion === 2) checkHookWriting(storyboard, add);
  for (const [field, text] of [['title', storyboard.title], ['kicker', storyboard.kicker], ['hook', storyboard.hook]] as const) {
    if (text === undefined) continue;
    checkNoTags(text, field, add);
    checkWords(text, field, 'en', add);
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
      checkTags(parsed, p, add);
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

  // Over the whole narration of a language, which is one take: about one tag a scene, never many more.
  for (const language of languages) {
    if (storyboard.scenes.some((scene) => scene.narration[language] === undefined)) continue;
    const count = storyboard.scenes.reduce((sum, scene) => sum + parseNarration(scene.narration[language]!).tags.length, 0);
    const most = TAG_RULES.mostPerSceneOverall * storyboard.scenes.length;
    if (count > most) {
      add(
        'warning',
        `narration.${language}`,
        `the ${LANGUAGE_INFO[language].name} narration has ${count} delivery tags over ${storyboard.scenes.length} scenes, more than ${TAG_RULES.mostPerSceneOverall} a scene (${Math.floor(most)}): it is recorded as one take, and too many tags in one take can make the voice unstable. Keep about one a scene, where the mood turns.`,
      );
    }
  }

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
  // What the template of a series asks of the scenes as a whole, in every language at once: voiced, as handed over, if
  // any language of it is.
  if (storyboard.schemaVersion === 2 && isSeries(options.series)) {
    checkSeriesShape(storyboard, options.series, languages.some((language) => options.voiced?.(storyboard, language) ?? false), add);
  }

  return issues;
}

// ---------------------------------------------------------------------------
// Version 2: the template of a 3-minute Short
// ---------------------------------------------------------------------------

/**
 * The numbers of the template every 3-minute Short follows. The narration budget and the times are for the voice
 * the channel records with, and are set again whenever `yts pace` measures it anew.
 *
 * What a voice played faster than it was recorded (its `tempo` in config/channel.json) changes is told apart. The times
 * a viewer lives through (the length of the format and the estimate's cap, when the subscribe line starts, how long it
 * and the outro play for, how long the ending is heard for, how long the picture may stand, how long the hook may take)
 * are seconds of the video, and a faster voice says more in them. The budget of characters stands for the length of
 * the video, so it grows with the tempo, and with the ending's (`narrationCharsAt`). The outro's window bounds a line,
 * the series' own words, which no tempo makes longer or shorter, so it is in seconds of the voice as it records, and
 * holds exactly the same lines at any tempo.
 */
export const SHORT3_RULES = {
  /**
   * The budget of spoken characters of the whole narration (cue markers, delivery tags and the breaks between scenes
   * excluded, spaces included): what the voice that reads it says in a video that plays `seconds`, 2:45 to 2:57, by
   * the estimate of a narration (src/core/timing.ts) and what the takes of that voice played against it (`takes`),
   * worked out by `narrationCharsAt` for the tempo it is played at, the tempo of its ending and its number of scenes.
   * The video it is worked out for has the template's shape: its scenes, the pause the estimate gives each break
   * between them, and the standard ending of the guide (`ending`), video 1 remade's next scene and outro
   * (tests/fixtures/shorts3/the-template.json), heard at the ending's tempo with its three pause tags. Each break
   * between scenes is a pause of the video, so a storyboard of more scenes says a few characters fewer in the same
   * time, and one of fewer scenes a few more: each storyboard is held to the budget of its own scenes. `scenes` is the
   * number the guide gives the numbers for, video 1 remade's.
   *
   * The owner's rule of 20 December 2026 is that every 3-minute Short plays 2:45 to 3:00: 165 to 178 s, a second
   * under the 179 the format allows. `seconds` is that window, its top a second lower still, the room a pause tag
   * beyond the standard ending's takes before the cap (`maxPlayedSeconds`). Each language is budgeted at its own
   * voice's pace as config/channel.json has it, when the caller knows it; `pace` is the voice a caller that names none
   * gets, the owner's English clone as `yts pace` measured it on 20 December 2026, 0.98 over 31 takes. The budget's
   * floor is where the take that played shortest against its estimate would still play `seconds.min`, and its top
   * where the take that played longest would still play `seconds.max`, so that, by every take measured, a narration
   * inside it plays inside the window. Where the takes of a voice spread wider than the window (Telugu's do), the top
   * is kept, and the floor is put `room` characters under it: the take that played shortest would then play under
   * 2:45. Each end is rounded inwards to a multiple of `step`.
   */
  budget: {
    seconds: {min: 165, max: 177},
    pace: 0.98,
    scenes: 21,
    // Video 1 remade's next scene and outro say 69 and 105 spoken characters.
    ending: {characters: 174, pauseSeconds: DELIVERY_TAGS.pause.pauseSeconds * 2 + DELIVERY_TAGS['long pause'].pauseSeconds},
    step: 5,
    room: 40,
  },
  /**
   * How long the takes of the channel's voice of a language played, against the length the estimate gave them before
   * they were recorded, at the pace and tempos config/channel.json gives that voice: the shortest (`low`) and the
   * longest (`high`), over `takes` takes, rounded outwards to three decimals. Measured on 21 December 2026 from the
   * report.json of every 3-minute Short voiced from the template on (days 1 to 4), and since with each day recorded
   * after them (day 5): their frames against the estimate at the English clone's 0.98, played at 1.05 with its ending
   * at 1, and the Telugu clone's 1.11, played at 0.94 (tests/fixtures/measured/short3-takes.json). First 12 English
   * takes and 12 Telugu ones (the budget was calibrated from the English twelve and eleven of the Telugu: Day 4's Telugu
   * video 3 was left out, and added on review that day, inside the spread of the eleven); then, later that day, the
   * second takes of the four English narrations of days 3 and 4 that had played under 2:45, each lengthened into the
   * budget the first twelve gave and recorded again. Those four played 2:47 to 2:53, inside the owner's window, and one
   * of them 0.9378 of its estimate, shorter than any take before it, so `low` went from 0.939 to 0.937. Then the six
   * takes of Day 5 (handed over for 23 December 2026), three English and three Telugu, each of a narration written to
   * the calibrated budget: 19 English takes and 15 Telugu in all. The English three played 2:50 to 2:57.7, inside the
   * spread before them; the Telugu take of mcp-errors-network played 178.93 s, 1.0440 of its estimate, longer against it
   * than any Telugu take before (the longest had played 1.035), so the Telugu `high` went from 1.035 to 1.045, and with
   * it the Telugu budget's top, 25 characters lower (2,355 to 2,395 for 21 scenes, where it was 2,380 to 2,420). The
   * estimate gives the English voice too long a video, by 1 to 6% (a mean of 3%), the pauses of its take shorter than
   * the estimate's; the Telugu voice runs from 4.5% short to 4.4% long (a mean of 0.5% long). A take's own length can
   * differ from another's of the same length of text by that much: no budget makes every take land on one length, and
   * the budget and the cap hold the whole spread. They are of those voices as config/channel.json plays them (`pace`
   * as recorded, `tempo`, `endingTempo`): a voice at any other pace or tempo, such as a stock voice at the language's
   * rate, has no takes measured, and is held as before.
   */
  takes: {
    en: {pace: 0.98, tempo: 1.05, endingTempo: 1, low: 0.937, high: 0.993, takes: 19},
    te: {pace: 1.11, tempo: 0.94, endingTempo: 0.94, low: 0.954, high: 1.045, takes: 15},
  } as Partial<Record<Language, {pace: number; tempo: number; endingTempo: number; low: number; high: number; takes: number}>>,
  /**
   * The longest a video may play, in seconds, by the take of its voice that played longest against its estimate
   * (`takes`): the top of the owner's window of 20 December 2026, a second under the 179 the format allows. A narration
   * estimated over it is refused.
   */
  maxPlayedSeconds: 178,
  /**
   * The longest a video may be estimated at, in seconds, for a voice whose takes are not measured (`takes`): 3 under
   * the 179 the format allows, for a voice that reads slower than its pace. Such a voice is held to it as one whose
   * longest take played `maxPlayedSeconds / maxEstimatedSeconds` of its estimate, and to its budget as one whose
   * shortest played all of it.
   */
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
   * The template every video of a series follows (`checkSeries`, `checkSeriesShape`), for a channel that has a spoken
   * name, a hook line or a subscribe line (`series` in `CheckOptions`).
   */
  series: {
    /**
     * The most words the first sentence of the hook, its question, has in English: a warning over the first, an error
     * over the second (a warning once the narration is voiced).
     */
    hookQuestionWords: {warning: 16, error: 18},
    /** The longest the hook is estimated at, in seconds, at the pace of its voice, so that the first teaching sentence starts by 10 s: a warning over it. */
    hookSeconds: 9.2,
    /** The most words the written hook line (the storyboard's `hook`) has: a warning over it. */
    writtenHookWords: 6,
    /** Spoken characters of the why scene, one short question: a warning outside. */
    whyChars: {min: 40, max: 80},
    /** Spoken characters of the recap, three or four plain sentences: a warning outside. */
    recapChars: {min: 140, max: 260},
    /** The most words a sentence of the narration has in English, for a viewer who hears it once: a warning over it. */
    sentenceWords: 16,
    /**
     * Spoken characters of the next scene, about 3.6 to 4.5 s at the pace the channel's English voice is heard at in
     * the ending, as recorded (0.98): a warning outside the first range, an error outside the second.
     */
    nextChars: {warning: {min: 55, max: 70}, error: {min: 45, max: 80}},
    /**
     * How long the outro's words are spoken for, as estimated at the pace its voice records at (before any tempo, and
     * without the pauses of its tags), over the full subscribe card: a warning outside. The window of the owner's line
     * of 15 December 2026 ("Want to know? Watch the next video: <the next topic>. Subscribe to Doctor Punch so you don't
     * miss it.") with a topic of 7 to 24 characters, 92 to 109 spoken characters, at the pace the channel's English
     * voice was measured to record at then (0.94), which is the pace its ending is heard at, played as recorded. Held
     * at the pace the voice records at, it admits the same lines however fast the voice is played. It is a length of
     * the subscribe card, so it is kept as the voice is measured anew: at 0.98 (20 December 2026) the line takes a topic
     * of 11 to 24 characters, the shorter ones now said faster than the card plays.
     */
    outroSeconds: {min: 6.2, max: 7.3},
    /**
     * The most characters of the topic the outro names after "Watch the next video:", in English, the next lesson's
     * title after the last video of a day among them: the most that kept the owner's line inside `outroSeconds`, 109
     * spoken characters, at the pace of 0.94 the channel's English voice was measured at on 15 December 2026. At the 0.98
     * measured on 20 December the window takes a few characters more, and the titles stay held to this.
     */
    outroTopicChars: 24,
    /**
     * How long the ending is heard for, its next scene and its outro, from the next scene's first word to the outro's
     * last, as estimated at the pace it is heard at there, with the pauses of its tags (the owner, 15 December 2026:
     * "make it slow at last, very curious"): a warning under `warning`, and for a narration still to be voiced, an error
     * under `error`. The standard ending of the guide is heard for about 14 s at the pace of the channel's English voice
     * as recorded; a take of it, played so, lasted 13 to 14 s.
     */
    endingSeconds: {warning: 13, error: 10},
  },
} as const;

/** How the takes of a voice played against its estimate (`SHORT3_RULES.takes`), shortest and longest. */
export type TakeSpread = {low: number; high: number};

/** A voice whose takes are not measured: held to `maxEstimatedSeconds` as estimated, and its budget to the window as estimated. */
export const UNMEASURED_TAKES: TakeSpread = {low: 1, high: SHORT3_RULES.maxPlayedSeconds / SHORT3_RULES.maxEstimatedSeconds};

/**
 * How the takes of a voice of a language that records at `pace`, played at `tempo` and its ending at `endingTempo`,
 * played against their estimate: the spread `SHORT3_RULES.takes` measured for the channel's voice of the language, when
 * the voice is that one as config/channel.json plays it, and otherwise none measured (`UNMEASURED_TAKES`), a voice held
 * as before: its budget to the window's seconds as estimated, and its estimate to `maxEstimatedSeconds`.
 */
export function takeSpread(language: Language, pace: number, tempo: number, endingTempo: number = tempo): TakeSpread {
  const measured = SHORT3_RULES.takes[language];
  const same = (a: number, b: number): boolean => Math.abs(a - b) < 1e-6;
  return measured && same(measured.pace, pace) && same(measured.tempo, tempo) && same(measured.endingTempo, endingTempo) ? {low: measured.low, high: measured.high} : UNMEASURED_TAKES;
}

/**
 * The budget of spoken characters of a 3-minute Short of `scenes` scenes whose voice is played at `tempo`, and its
 * ending, the next scene and the outro, at `endingTempo` (the voice's tempo unless it is given one of its own): the
 * characters the voice says, at those tempos, in a video that plays 2:45 to 2:57 (`SHORT3_RULES.budget`) by the estimate
 * of a narration of the template's shape with that many scenes, a pause at each break between them, and by how the
 * takes of the voice played against the estimate (`voice.takes`): the floor is what the take that played shortest
 * would play for 2:45, the top what the take that played longest would play for 2:57. The ending is the standard one,
 * heard with its pause tags at the ending's tempo, and the teaching takes the rest of the video at the voice's tempo.
 * Each end is rounded inwards to a multiple of the step; where the takes spread wider than the window, so that no
 * narration is inside it by all of them, the top is kept and the floor put the budget's `room` under it. For 21 scenes,
 * 2,680 to 2,710 for the channel's English voice played at 1.05 with its ending at 1; about 6 characters fewer for each
 * scene more, and more for each scene fewer. `voice` is the language's rate, the pace its voice records at and how its
 * takes played (`takeSpread`); without it, the channel's English voice at `SHORT3_RULES.budget.pace`, with the takes
 * measured of it when it is played at the tempos they were measured at. A voice with no takes measured is budgeted to
 * the window as estimated, 2:45 to 2:55 under the cap of `maxEstimatedSeconds`, as before. The standard ending is the
 * English one's, an approximation for another language.
 */
export function narrationCharsAt(
  tempo: number,
  endingTempo: number = tempo,
  scenes: number = SHORT3_RULES.budget.scenes,
  voice: {charsPerSecond: number; pace: number; takes?: TakeSpread} = {charsPerSecond: LANGUAGE_INFO.en.charsPerSecond, pace: SHORT3_RULES.budget.pace},
): {min: number; max: number} {
  const {seconds, ending, step, room} = SHORT3_RULES.budget;
  const format = FORMATS.short3;
  // Without the takes named, the voice's: the channel's English clone's, measured, when it is played as the channel plays it.
  const takes = voice.takes ?? (voice.charsPerSecond === LANGUAGE_INFO.en.charsPerSecond ? takeSpread('en', voice.pace, tempo, endingTempo) : UNMEASURED_TAKES);
  // The budget is for the voice that reads it: by default the channel's English clone at its measured pace; a voice
  // of another language is budgeted at that language's rate and its own measured pace.
  const rate = (at: number): number => voice.charsPerSecond * playedPace(voice.pace, at);
  /** The characters of a narration of the template's shape estimated at `length` seconds. */
  const characters = (length: number): number => {
    const speech = length - format.leadInSeconds - format.tailSeconds - ESTIMATED_PAUSE_S * (scenes - 1) - ending.pauseSeconds - ending.characters / rate(endingTempo);
    return speech * rate(tempo) + ending.characters;
  };
  // A sum of decimals is a hair off a multiple of the step it lands on.
  const steps = (value: number): number => Math.round(value * 1e6) / 1e6 / step;
  // The estimate the take that played shortest would play for the window's floor, and the one the take that played
  // longest would play for its top.
  const max = Math.floor(steps(characters(seconds.max / takes.high))) * step;
  const min = Math.ceil(steps(characters(seconds.min / takes.low))) * step;
  // Takes that spread wider than the window leave no narration inside it by every one of them: the top is kept.
  return {min: min > max ? max - room : min, max};
}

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
    checkNoTags(part.title, `parts[${index}].title`, add);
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
  checkCaseNotes(storyboard, add);
}

/**
 * What a 3-minute Short writes on its case note (src/core/written.ts): the notes its recap writes in the strip are the
 * lines of the prescription, four at most, and the note of its next scene is the next case's question, so a next
 * scene drawn as a diagram has one.
 */
function checkCaseNotes(storyboard: StoryboardV2, add: (level: Issue['level'], p: string, m: string) => void): void {
  const stripNotes = (scene: StoryboardV2['scenes'][number]): number => (scene.visual.type === 'diagram' ? (scene.visual.steps ?? []).filter((step) => step.do === 'note' && step.near === undefined && !isBigWord(step)).length : 0);
  storyboard.scenes.forEach((scene, index) => {
    if (scene.role === 'recap' && stripNotes(scene) > RX_LINES_MOST) {
      add('warning', `scenes[${index}].visual.steps`, `the recap writes ${stripNotes(scene)} notes, and they are the lines of its prescription, which holds ${RX_LINES_MOST}: the notes after the fourth are not written. One short note for each sentence of the recap, four at most.`);
    }
    if (scene.role === 'next' && scene.visual.type === 'diagram' && stripNotes(scene) === 0) {
      add('warning', `scenes[${index}].visual.steps`, 'the next scene writes no note, and its note is the next case: the question written in marker under "NEXT CASE" as it is said. Add a note of a few words that asks it, on the question\'s first word ("Where did the time go?").');
    }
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

/** Whether a channel's settings make its 3-minute Shorts a series: it has a spoken name, a hook line, a subscribe line or an outro ask. */
export const isSeries = (series: SpokenBrand | undefined): series is SpokenBrand =>
  series !== undefined && (series.spokenName !== undefined || series.hookLine !== undefined || series.subscribeLine !== undefined || series.outroAsk !== undefined);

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

/** Numbers in words, one to ten or twelve, in English, Hindi and Telugu, each list from one up. */
const NUMBER_WORDS_EN = ['one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve'];
const NUMBER_WORDS_NATIVE = [
  ['एक', 'दो', 'तीन', 'चार', 'पांच', 'पाँच', 'छह', 'छः', 'सात', 'आठ', 'नौ', 'दस'],
  ['ఒకటి', 'రెండు', 'మూడు', 'నాలుగు', 'ఐదు', 'ఆరు', 'ఏడు', 'ఎనిమిది', 'తొమ్మిది', 'పది'],
];
/** A number as narration says it, in English, Hindi or Telugu: "2", "two", "दो", "రెండు". */
const NUMBERS = ['\\p{Nd}+', ...NUMBER_WORDS_EN, ...NUMBER_WORDS_NATIVE.flat()].join('|');
/** A number of two or more, which is what counts parts: "three parts", "2 parts", "दो parts"; "one part" counts nothing. */
const MANY = ['(?!0*1(?!\\p{Nd}))\\p{Nd}+', ...NUMBER_WORDS_EN.slice(1), ...NUMBER_WORDS_NATIVE.flatMap((words) => words.slice(1))].join('|');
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

/** Titles a voice says in full that are often written short: the spoken name "Doctor Punch" is written "Dr. Punch". */
const SHORT_TITLES: Readonly<Record<string, string>> = {doctor: 'dr', mister: 'mr', professor: 'prof', saint: 'st'};
const escapeRegExp = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&');
const nameWords = (spokenName: string): string[] => spokenName.trim().split(/\s+/u).map(escapeRegExp);

/**
 * The channel's name however narration may write it, from the name the voice says: its words in any case, with or
 * without what is between them ("DoctorPunch"), and a title also written short ("Dr. Punch", "Dr.Punch").
 */
function writtenName(spokenName: string): RegExp {
  const [first = '', ...rest] = nameWords(spokenName);
  const short = SHORT_TITLES[first.toLowerCase()];
  return new RegExp(latinWords([short === undefined ? first : `(?:${first}|${short}\\.?)`, ...rest].join('[\\s.-]*')), 'iu');
}

/** The channel's name as the voice says it: its words as they are, in any case, with spaces between them. */
const saidName = (spokenName: string): string => nameWords(spokenName).join('\\s+');

/**
 * A sentence that says what comes next, as the outro of a series does after its ask: "Watch the next video: <the next
 * topic>.", the owner's words of 15 December 2026, which after the last video of a day name the next lesson by its
 * title. "Next video:" and "Next lesson:" are how the outros voiced before them said it, and "Next episode:" how those
 * voiced before the ask did. How it is said, and the topic after the colon.
 */
const SAYS_NEXT = /^["'\u2018\u201C]?(watch\s+the\s+next\s+video|next\s+video|next\s+lesson|next\s+episode)\s*:\s*(.*)$/isu;

/** How the outro of the series names what comes next, before the topic: "Watch the next video:". */
const WATCH_NEXT = 'Watch the next video:';

/** The sentence of the outro that names what comes next: "Watch the next video: where the seconds go." */
export const outroNext = (topic: string): string => `${WATCH_NEXT} ${topic}.`;

/**
 * The words the outro of every video of a series ends on, word for word, with the channel's name as the voice says it
 * (`brand.spokenName`): "Subscribe to Doctor Punch so you don't miss it."
 */
export const outroClose = (spokenName: string): string => `Subscribe to ${spokenName} so you don't miss it.`;

/**
 * The outro of every video of a series, as a writer fills it in: the channel's ask (`brand.outroAsk`), what comes next,
 * and its close: "Want to know? Watch the next video: <the next topic>. Subscribe to Doctor Punch so you don't miss it."
 * After the last video of a day, the topic is the next lesson's title. A placeholder is in angle brackets: square brackets
 * are delivery tags, and a narration that says "[the next topic]" is refused for it.
 */
export const outroLine = (series: SpokenBrand, next = outroNext('<the next topic>')): string =>
  [series.outroAsk, next, outroClose(series.spokenName ?? '<the channel>')].filter((part) => part !== undefined).join(' ');

/** The series' question as a writer fills it in, for a message to show. */
const HOOK_QUESTION = '"Can <something the viewer already uses> <do something that sounds impossible for it>?"';

/** Things found, in a sentence: "a greeting", "a greeting and the channel's name", "a, b and c". */
const listed = (things: readonly string[]): string => (things.length < 2 ? things.join('') : `${things.slice(0, -1).join(', ')} and ${things.at(-1)}`);

type AddIssue = (level: Issue['level'], p: string, m: string) => void;

/** What a rule of the series' template says after its finding, of a narration voiced already. */
const VOICED_ALREADY = ' It is voiced already, as it was handed over: this matters only if the narration is written again.';

/**
 * The words of a sentence as a viewer hears them: runs of letters and digits, with an apostrophe inside one ("AI's",
 * "can't"), and two joined by a hyphen counted as two ("built-in", "USB-C").
 */
export const wordsOf = (text: string): string[] => text.match(/[\p{L}\p{M}\p{N}]+(?:['’][\p{L}\p{M}\p{N}]+)*/gu) ?? [];

/** The sentences of some spoken text, each up to the mark that ends it, as `firstSentence` finds the first. */
export function sentencesOf(text: string): string[] {
  const sentences: string[] = [];
  let rest = text.trim();
  while (rest.length > 0) {
    const sentence = firstSentence(rest);
    sentences.push(sentence);
    rest = rest.slice(sentence.length).trim();
  }
  return sentences;
}

/**
 * Text as a voice says it, to compare it with a line of the channel (`brand.hookLine`, `brand.subscribeLine`):
 * typographic quotes and apostrophes as plain ones ("Here’s" is "Here's"), and single spaces.
 */
export const asSaid = (text: string): string => text.replace(/[‘’]/gu, "'").replace(/[“”]/gu, '"').replace(/\s+/gu, ' ').trim();

/** Whether two texts say the same words, in any case and whatever is between them: "MCP, end to end" is "mcp end to end". */
const sameWords = (one: string, other: string): boolean => wordsOf(asSaid(one).toLowerCase()).join(' ') === wordsOf(asSaid(other).toLowerCase()).join(' ');

/** What a short form says in full: "here's" is "here is". */
const FULL_FORMS: Readonly<Record<string, string>> = {s: 'is', re: 'are', ll: 'will', ve: 'have', d: 'would', m: 'am'};
/** The words of a text as said, in lower case, each short form in full. */
const fullWords = (text: string): string[] =>
  wordsOf(asSaid(text).toLowerCase()).flatMap((word) => {
    const short = /^(.+)'(s|re|ll|ve|d|m)$/u.exec(word);
    return short ? [short[1]!, FULL_FORMS[short[2]!]!] : [word];
  });

/**
 * Whether a sentence is a line of the channel said another way, not a sentence of its own: half its words or more are
 * the line's. "Here is how.", "here's how!" and "Want to know?" are the hook line said another way; "MCP does." and
 * "Let's go." are sentences more.
 */
export const soundsLike = (sentence: string, line: string): boolean => {
  const words = fullWords(sentence);
  const its = new Set(fullWords(line));
  return words.length > 0 && words.filter((word) => its.has(word)).length * 2 >= words.length;
};

// ---------------------------------------------------------------------------
// The day line: which day of the series a video is, right after its hook's question

/** The numbers below twenty in English words. */
const UNITS_EN = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'];
/** The tens in English words, from twenty. */
const TENS_EN = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];

/** The most days a day line is written for: a number a voice says as words, written as words. */
export const MOST_DAYS = 99;

/**
 * A day's number in English words, as a voice reads it without a guess: "one", "twelve", "twenty-one". The series
 * writes it so in every language, in Latin letters, as its narration writes "two seconds" and "రెండు seconds".
 */
export function dayInWords(day: number): string {
  if (!Number.isInteger(day) || day < 1 || day > MOST_DAYS) throw new Error(`a day is a whole number from 1 to ${MOST_DAYS}: ${day}`);
  if (day < 20) return UNITS_EN[day]!;
  const unit = day % 10;
  return unit === 0 ? TENS_EN[Math.floor(day / 10)]! : `${TENS_EN[Math.floor(day / 10)]}-${UNITS_EN[unit]}`;
}

/** Each day's number as a day line may say it: in words, with a hyphen or a space in "twenty-one", and in digits. */
const DAY_NUMBERS: ReadonlyMap<string, number> = new Map(
  Array.from({length: MOST_DAYS}, (_, index) => index + 1).flatMap((day) => {
    const words = dayInWords(day);
    return [[words, day], [words.replace('-', ' '), day], [String(day), day]] as Array<[string, number]>;
  }),
);
/** "Day" and a number after it, in words or digits, in Latin letters: "Day one", "day 12", "Day twenty-one". */
const DAY_SAID = new RegExp(
  `(?<![\\p{L}\\p{M}\\p{N}])day\\s+(?<number>\\p{Nd}+|${[...DAY_NUMBERS.keys()].filter((key) => !/^\d/u.test(key)).sort((a, b) => b.length - a.length).map((key) => key.replace(/[ -]/gu, '[\\s-]')).join('|')})${WORD_END}`,
  'iu',
);
/** The series' name, which every language's day line says in English words. */
const ZERO_TO_HERO = /(?<![\p{L}\p{N}])zero\s+to\s+hero(?![\p{L}\p{N}])/iu;

/**
 * The day line in English, word for word: "Day <the number> of learning AI, from zero to hero." The comma may be left
 * out, and it may end on an exclamation mark.
 */
const DAY_LINE_EN = new RegExp(`^${DAY_SAID.source}\\s+of\\s+learning\\s+AI,?\\s+from\\s+zero\\s+to\\s+hero[.!]?$`, 'iu');

/**
 * The day line of the series in a language, for a writer to say right after the hook's question: the owner's English
 * of 19 December 2026, and in Hindi and Telugu the same in the narrator's code-mixed words, with "Day", the number in
 * words and "zero to hero" in Latin letters.
 */
export function dayLine(day: number, language: Language): string {
  const number = dayInWords(day);
  switch (language) {
    case 'en':
      return `Day ${number} of learning AI, from zero to hero.`;
    case 'hi':
      return `Day ${number}, AI को zero to hero सीखते हैं।`;
    case 'te':
      return `Day ${number}, AI ని zero to hero నేర్చుకుందాం.`;
  }
}

/**
 * The day a sentence says, if it is a day line: "Day" and a number, and "zero to hero", in any language. Undefined
 * for any other sentence.
 */
export function dayOfLine(sentence: string): number | undefined {
  const said = DAY_SAID.exec(sentence);
  if (said === null || !ZERO_TO_HERO.test(sentence)) return undefined;
  const number = said.groups!.number!.toLowerCase().replace(/\s+/gu, ' ');
  return DAY_NUMBERS.get(number) ?? Number.NaN;
}

/** Whether a sentence is a day line, whatever day it says. */
export const isDayLine = (sentence: string): boolean => dayOfLine(sentence) !== undefined;

/**
 * The day line of a video of the series (the owner, 19 December 2026): its hook asks its question exactly as before,
 * and right after it the narrator says which day of the series this is, "Day <N> of learning AI, from zero to hero.",
 * in English word for word, and in Hindi and Telugu in their own words with "Day", the number and "zero to hero" in
 * Latin letters (`dayLine`). N is the place of the video's lesson in content/lessons.json, and all three videos of a
 * day say the same N. Then the hook line follows as before. An error, a warning for a narration voiced already, which
 * was handed over without it.
 */
function checkDayLine(text: string, language: Language, day: number, path: string, level: Issue['level'], add: AddIssue): void {
  const line = dayLine(day, language);
  const since = level === 'warning' ? VOICED_ALREADY : '';
  const sentences = sentencesOf(text);
  const at = sentences.findIndex(isDayLine);
  if (at < 0) {
    add(level, path, `the hook does not say which day of the series this is: this video is in day ${day} of content/lessons.json. Right after the hook's question, say the day line: "${line}"${since}`);
    return;
  }
  const said = sentences[at]!;
  const says = dayOfLine(said)!;
  if (says !== day) {
    add(level, path, `the day line says "${said}", but this video is in day ${day} of content/lessons.json, as the other videos of its day are: "${line}"${since}`);
  } else if (language === 'en' && !DAY_LINE_EN.test(said)) {
    add(level, path, `the day line is said "${said}"; every video of the series says it word for word: "${line}"${since}`);
  }
  if (at !== 1) {
    add(level, path, `the day line "${said}" comes right after the hook's question, before the hook line: the question first, then the day, then "Want to know how? Here's how."${since}`);
  }
}

/** Small words, which say nothing of what a sentence is about (`contentWords`). */
const SMALL_WORDS = new Set(
  (
    'a an the and or but so to of in on at for with without by from as is are was were be been it its it\'s this that these those your you my our their his her ' +
    'can could will would should do does did how why what who which when where if not never ever no yes just only than then there here also very really one\'s'
  ).split(' '),
);

/**
 * The words of an English text that say what it is about, as the series compares two texts (the hook's question with
 * the question the episode before left open, the why scene with the hook, the written hook line with the spoken one):
 * words of three letters or more that are not small words, in lower case, with an ending "-s", "-es", "-ed" or "-ing"
 * taken off, so that "orders" is "order" and "writes" is "writ".
 */
export function contentWords(text: string): Set<string> {
  const words = new Set<string>();
  for (const [found] of text.toLowerCase().replace(/’/gu, "'").matchAll(/[a-z0-9']+/gu)) {
    let word = found.replace(/'s/gu, '');
    if (word.length < 3 || SMALL_WORDS.has(word)) continue;
    for (const ending of ['ing', 'ed', 'es', 's']) {
      if (word.endsWith(ending) && word.length - ending.length >= 3) {
        word = word.slice(0, -ending.length);
        break;
      }
    }
    words.add(word);
  }
  return words;
}

const sharedWords = (a: string, b: string): string[] => {
  const other = contentWords(b);
  return [...contentWords(a)].filter((word) => other.has(word));
};

/** The first words of a sentence, for a message to point at it: "The model reads the tool list and writes...". */
const opening = (sentence: string, words = 8): string => {
  const all = sentence.split(/\s+/u);
  return all.length <= words ? sentence : `${all.slice(0, words).join(' ')}...`;
};

/** Where a word starts: no letter, mark or digit of any script just before it. */
const WORD_START = '(?<![\\p{L}\\p{M}\\p{N}])';
const spokenWords = (pattern: string): string => `${WORD_START}(?:${pattern})${WORD_END}`;

/** A part of a video, as narration names it: in English, and in the Hindi and Telugu words for it. */
const PART_WORDS = ['part', 'chapter', 'section', 'पार्ट', 'भाग', 'పార్ట్', 'భాగం'].join('|');

/**
 * A part word and a number after it: "Part two", "part 2", "chapter three", "पार्ट 2", "భాగం 2", "भाग एक". Not "part
 * number 42", which is a shop's. A number in words of Hindi or Telugu is taken only where `numbersAPart` says.
 */
const PART_NUMBER = new RegExp(
  `${WORD_START}(?:${PART_WORDS})\\s*(?:(?:\\p{Nd}+|${NUMBER_WORDS_EN.join('|')})${WORD_END}|(?<native>${NUMBER_WORDS_NATIVE.flat().join('|')}))`,
  'giu',
);
/**
 * What closes the phrase "part N" after a number in words of Hindi or Telugu, which numbers a part there: a colon or a
 * dash ("भाग एक: ..."), a Hindi postposition ("भाग दो में"), or a Telugu case ending, on its own or joined to the number
 * ("పార్ట్ రెండు లో", "పార్ట్ రెండులో"; not "భాగం పదిలంగా", "the part, safely").
 */
const CLOSES_A_PART = /^(?:\s*[:–—]|\s+(?:में|का|की|के|से|को|पर|तक)(?![\p{L}\p{M}])|\s*(?:లో|లోని|కి|కు|ని|ను|తో|నుంచి|నుండి|వరకు)(?![\p{L}\p{M}]))/u;
/** A pause or the end after it, where the phrase ends its clause: "भाग तीन।", "భాగం మూడు,". */
const ENDS_A_CLAUSE = /^\s*(?:$|[,.!?;।"'’”)\]])/u;
/** What precedes a phrase that opens its sentence: the start, after a few words that lead in ("अब", "so") and an opening quote. */
const OPENS_A_SENTENCE = /(?:^|[.!?:।]\s+)["'‘“(]*\s*(?:(?:अब|तो|चलो|ओके|अच्छा|ఇప్పుడు|సో|సరే|ఓకే|మరి|అయితే|now|so|okay|ok)[,!]?\s+)*$/iu;

/**
 * Whether a part word and a number after it number a part of the video. In English the number always does ("Part two
 * is about the client"). A number in words of Hindi or Telugu says something of what follows it too: "एक" is also "a",
 * "दो" also "give", "ఒకటి" also "one of". There it numbers a part only where it closes the phrase, before a colon or a
 * postposition ("भाग एक: ...", "भाग दो में", "పార్ట్ రెండులో"), or where the phrase opens its sentence and ends a clause
 * ("भाग दो।", "अब भाग दो, ..."). Not in "Request का पहला भाग एक method है" ("the first part of a request is a method"),
 * "ఈ భాగం రెండు పనులు చేస్తుంది" ("this part does two jobs"), "मुझे इसका एक भाग दो।" ("give me a part of it") or "ఇది కూడా
 * ముఖ్యమైన భాగం ఒకటి." ("this is an important part too").
 */
function numbersAPart(match: RegExpMatchArray, text: string): boolean {
  if (match.groups?.native === undefined) return true;
  const after = text.slice(match.index! + match[0].length);
  if (CLOSES_A_PART.test(after)) return true;
  return ENDS_A_CLAUSE.test(after) && OPENS_A_SENTENCE.test(text.slice(0, match.index));
}

/** Nouns that "video" names a kind of: "in this video game", "in today's video call" are not about the video. */
const VIDEO_THINGS = '(?!\\s+(?:games?|calls?|chats?|players?|files?|clips?|streams?|feeds?|cameras?|editors?|frames?|links?|formats?|codecs?|recordings?|conferences?|cards?)(?![\\p{L}\\p{N}]))';

/**
 * Words that read the video's plan aloud or count its parts, each with what it does (a rule of the series: an error,
 * a warning once voiced). They are English words, which code-mixed Hindi and Telugu narration uses too, and the
 * words for a part in those two scripts, with a number in any of the three. Content that has parts says so in other
 * words ("a URL has three parts" is a warning at most, `PLAN_WORDS`), and "one part of it" counts nothing.
 *
 * In order: where two overlap, the first is said. `accept` turns down a match its pattern finds, and `advice` replaces
 * the advice every other one gives (`PLAN_ADVICE`).
 */
const SPOKEN_PLAN: ReadonlyArray<{what: string; pattern: RegExp; sentenceStart?: true; accept?: (match: RegExpMatchArray, text: string) => boolean; advice?: string}> = [
  {what: 'names a part of the video', pattern: PART_NUMBER, accept: numbersAPart},
  // "Three parts." and "Three parts: ...": a count of parts that opens a sentence and stands alone, as a plan does. "Two
  // parts make up each request" counts what a request is made of (`PLAN_WORDS`).
  {
    what: 'counts the parts of the video',
    pattern: new RegExp(`^["'\\u2018\\u201C(]?\\s*(?:${MANY})\\s+parts(?:\\s*:|(?=\\s*(?:$|[.!?;\\u0964\\u2013\\u2014"'\\u2019\\u201D)\\]])))`, 'iu'),
    sentenceStart: true,
  },
  // "... has three parts: ...": a count before what it counts, as the plan was read aloud, whatever has the parts.
  {
    what: 'counts parts before it says what they are, as a plan read aloud does',
    pattern: new RegExp(`${WORD_START}(?:${MANY})\\s+parts\\s*:`, 'giu'),
    advice: 'Never count the parts of the video. Of a thing that has parts, say them without the count: "Each tool has a name and an input."',
  },
  {
    what: 'talks about the video instead of its subject',
    pattern: new RegExp(spokenWords(`in\\s+(?:this|today['\\u2019]s)\\s+video${VIDEO_THINGS}|this\\s+video\\s+(?:has|covers|is\\s+in)|today,?\\s+(?:we['\\u2019]ll|we\\s+will|I['\\u2019]ll|I\\s+will|we['\\u2019]re\\s+going)`), 'giu'),
  },
  {what: 'counts what is left to say', pattern: new RegExp(spokenWords(`(?:${NUMBERS})\\s+things\\s+to\\s+(?:keep|remember|know)`), 'giu')},
];
const PLAN_ADVICE =
  'Never say the plan or count the parts: move to the next idea with a question in the viewer\'s words ("So how does it get your order?"), and let the header\'s chapter line show where we are.';

/** Words that sound like a plan or an ending, in English (a rule of the series: a warning), and what to do instead. */
const PLAN_WORDS: ReadonlyArray<{pattern: RegExp; advice: (said: string) => string}> = [
  ...[spokenWords(`(?:${MANY})\\s+parts`), spokenWords('(?:first|second|third|fourth|fifth|last|final|next)\\s+part')].map((pattern) => ({
    pattern: new RegExp(pattern, 'giu'),
    advice: (said: string): string =>
      `"${said}" sounds like a part of the video. Say what happens instead, and let the header's chapter line show where we are. (Content that has parts can say "the start of the address".)`,
  })),
  {
    pattern: new RegExp(spokenWords("let['\\u2019]s\\s+(?:start|begin)"), 'giu'),
    advice: (said: string): string => `"${said}" announces the story instead of telling it: start with its first step.`,
  },
  ...[spokenWords('to\\s+recap|in\\s+summary|to\\s+sum\\s+up|quick\\s+recap'), spokenWords("that['\\u2019]s\\s+(?:it|all)")].map((pattern) => ({
    pattern: new RegExp(pattern, 'giu'),
    advice: (said: string): string => `"${said}" tells the viewer the video is ending, and they take it as their cue to leave: ask the hook back instead.`,
  })),
];

/** A sentence that opens on a number and a colon, a point of a list read aloud: "One:", "3:", "दो:". Not a time ("3:00"). */
const COUNTED = new RegExp(`^["'\\u2018\\u201C(]?\\s*(?:${NUMBERS})\\s*:(?!\\p{Nd})`, 'iu');
/** A sentence that opens on a count word and a comma or a colon, in English, and the place in the list it says. */
const COUNT_MARK = /^["'‘“(]?\s*(one|two|three|four|first|second|third|fourth|firstly|secondly|thirdly)\s*[,:]/iu;
const COUNT_PLACES: Readonly<Record<string, number>> = {one: 1, two: 2, three: 3, four: 4, first: 1, second: 2, third: 3, fourth: 4, firstly: 1, secondly: 2, thirdly: 3};

/** A numbered episode, lesson or video, which a viewer from the feed has not seen: "episode one", "video 2". */
const LOOK_BACK = new RegExp(spokenWords(`(?:${EPISODES})s?\\s*(?:#|no\\.?|number)?\\s*(?:${NUMBERS})`), 'giu');

/** A word written in capitals, an acronym: "MCP", "API", "JSON-RPC", "LLMs" (as "LLM"). */
const ACRONYM = /(?<![\p{L}\p{N}])[A-Z][A-Z0-9]+(?:-[A-Z0-9]+)*(?=s?(?![\p{L}\p{N}]))/gu;
/** The acronyms a viewer from the feed already has. */
const KNOWN_ACRONYMS = new Set(['AI', 'USB', 'USB-C', 'TV', 'PC', 'OK']);

/** A word of a storyboard's `terms` wherever narration says it, in any case, and in the plural: "server", "servers". */
const termPattern = (term: string): RegExp => new RegExp(`(?<![\\p{L}\\p{N}])${term.trim().split(/\s+/u).map(escapeRegExp).join('\\s+')}(?:s|es)?(?![\\p{L}\\p{N}])`, 'iu');

/**
 * A finding of a rule of the series' template (`checkSeries`, `checkSeriesShape`) before it is said: the rule, its
 * level ("voiced" for an error that is a warning once the narration is voiced), where it is, and what it says.
 */
type RuleFinding = {rule: string; level: Issue['level'] | 'voiced'; path: string; message: string};

/**
 * Say what the rules of the template found. Of a narration still to be voiced, every finding, at its level. Of one
 * voiced already (`voiced`), which was handed over as it is and is not remade until the owner asks, each rule once,
 * where it is found first, with how many more places do the same: a warning, unless the rule is an error voiced or not.
 */
function sayFindings(findings: readonly RuleFinding[], voiced: boolean, of: 'narration' | 'storyboard', add: AddIssue): void {
  if (!voiced) {
    for (const finding of findings) add(finding.level === 'voiced' ? 'error' : finding.level, finding.path, finding.message);
    return;
  }
  for (const rule of new Set(findings.map((finding) => finding.rule))) {
    const all = findings.filter((finding) => finding.rule === rule);
    const first = all[0]!;
    const level: Issue['level'] = first.level === 'voiced' ? 'warning' : first.level;
    const more = all.length - 1;
    const also = more === 0 ? '' : ` ${more} more ${more === 1 ? 'place' : 'places'} of this ${of} ${more === 1 ? 'does' : 'do'} the same.`;
    add(level, first.path, `${first.message}${also}${level === 'warning' ? VOICED_ALREADY : ''}`);
  }
}

/**
 * The template every 3-minute Short of a series follows, in one language (`SpokenBrand` in src/core/brand.ts; the
 * template is the owner's of 14 December 2026, and docs/STORYBOARD_GUIDE_3MIN.md gives it).
 *
 * The hook is exactly a question and the channel's hook line: one question in plain words that asks whether something
 * that sounds impossible can be done ("Can ...?", never "Why"), at most 16 words, with no acronym but AI and none of the
 * words the video teaches, sharing a word with the question the episode before left open; then "Want to know how?
 * Here's how." (`brand.hookLine`), with a step on "Here's". It never opens with a greeting, the episode before, the
 * channel's name or an episode's number, and the written hook line says the same question, in six words or fewer.
 * Nothing in the narration reads a plan aloud, numbers a part or counts what is left ("Part two", "Three parts:", "in
 * this video", "One: ... Two: ..."), and no sentence runs over 16 words. The subscribe line is the channel's, word
 * for word, and a teach scene after it asks a question again (the re-hook). The channel's lines are compared as the
 * voice says them (`asSaid`), and a hook line said another way is told as that alone (`soundsLike`). The why scene
 * asks the hook back in one short question, and the recap answers it in a few plain sentences. The next scene ends on
 * the open question the next video's hook asks back, and the outro answers it with the channel's ask, names the next
 * video, or the next day's lesson, as the plan of the series has it, and asks to subscribe to the channel by the name
 * the voice says (`checkOutro`). How long the outro is spoken for goes by the estimate, and is checked with the others
 * that do, in `checkShort3Narration`; what the template asks of the scenes as a whole is `checkSeriesShape`.
 *
 * Hindi and Telugu narration says these lines in words of its own, so there only what does not hang on English words
 * is checked: the hook's question mark, its opening (in the English words code-mixed narration uses and a few plain
 * words of its own), its three sentences at most and its length; a part and a number in any of the three scripts and
 * a sentence that opens on a number and a colon; the why scene's question mark; the next scene, by its question mark
 * and its length; and the channel's name in the outro, which every language writes in Latin letters as the voice says
 * it.
 *
 * What was wrong with the text before the template of 14 December is an error whether or not it is voiced, as the
 * question mark is; the length of the next scene, the subscribe line and the hook's longest question are errors that
 * are warnings for a narration voiced already (`voiced`). So is every rule the template added, and every rule of the
 * outro's ask, its next video and its close, which a narration voiced already, handed over before them, is told of
 * once each (`sayFindings`), so that it keeps validating: the channel's name among them, which it had another way.
 */
function checkSeries(
  storyboard: StoryboardV2,
  language: Language,
  spoken: readonly string[],
  series: SpokenBrand,
  voiced: {is: boolean; level: Issue['level']; since: string},
  context: {pace: number; hookPauses: {before: number; within: number; after: number}; previousNext: string | undefined; comesNext: ComesNext | undefined; day: number | undefined},
  add: AddIssue,
): void {
  const indexOf = (role: StoryboardV2['scenes'][number]['role']): number => storyboard.scenes.findIndex((scene) => scene.role === role);
  const where = (index: number): string => `scenes[${index}].narration.${language}`;
  const english = language === 'en';
  const rules = SHORT3_RULES.series;
  const findings: RuleFinding[] = [];
  const find = (rule: string, level: RuleFinding['level'], path: string, message: string): void => {
    findings.push({rule, level, path, message});
  };
  const since = voiced.is ? VOICED_ALREADY : '';
  const hookLine = series.hookLine === undefined ? undefined : asSaid(series.hookLine);

  const hook = indexOf('hook');
  /** The hook's question: its first sentence. */
  let question = '';
  /** Whether the hook opens with an episode's number, which is not said twice ("Part two: ..."). */
  let openedOnNumber = false;
  if (hook >= 0) {
    const text = spoken[hook]!;
    const first = firstSentence(text);
    question = first;
    // The question the next scene of the episode before left open, asked back: a question mark in every language.
    if (!ENDS_ON_A_QUESTION.test(first)) {
      add('error', where(hook), `the hook opens with "${first}", which is not a question. Every video of the series opens on its question, the one the next scene of the episode before left open, asked as if for the first time: ${HOOK_QUESTION}`);
    }
    // A sentence of Hindi has more words than its English (postpositions and auxiliaries are words of their own), and
    // one of Telugu fewer (they are joined to the word before): the count is an English one.
    const words = wordsOf(first).length;
    const {warning: most, error: never} = rules.hookQuestionWords;
    if (english && words > most) {
      const hard = words > never;
      add(
        hard ? voiced.level : 'warning',
        where(hook),
        `the hook's question is ${words} words; the series asks it in ${most} or fewer${hard ? `, and never in more than ${never}` : ''}, for a viewer from the feed to take in at once: ${HOOK_QUESTION}${hard ? since : ''}`,
      );
    }
    const opened = openingOf(first);
    const found = new Map<string, string>();
    for (const {what, pattern} of OPENERS) {
      const match = pattern.exec(opened);
      if (match && !found.has(what)) found.set(what, match[0]);
    }
    openedOnNumber = found.has('an episode number');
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

    // The question, then the hook line, and nothing else: a sentence more answers the question before the picture does.
    const rest = text.slice(first.length).trim();
    /**
     * The sentences after the question, and those of the hook line, which the hook says as a run of them, word for word.
     * The day line of a video in a day of the series is no sentence more: it says it between the two (`checkDayLine`
     * holds it to its place and its words). Only its first one, and only in a video that has a day: a second day line,
     * or one in a video of no day, is a sentence more like any other.
     */
    const withoutDayLine = (sentences: readonly string[]): string[] => {
      const at = context.day === undefined ? -1 : sentences.findIndex(isDayLine);
      return at < 0 ? [...sentences] : sentences.filter((_, index) => index !== at);
    };
    const after = withoutDayLine(sentencesOf(rest));
    const line = hookLine === undefined ? [] : sentencesOf(hookLine);
    const lineAt = hookLine === undefined ? -1 : after.findIndex((_, index) => line.every((sentence, offset) => asSaid(after[index + offset] ?? '') === sentence));
    const more = (said: string): string =>
      `the hook says more than its question and the hook line ("${said}"). A sentence between them answers the question before the picture does: move it into the first teach scene.`;
    if (english && hookLine !== undefined) {
      if (lineAt >= 0) {
        const between = after.slice(0, lineAt).join(' ');
        const beyond = after.slice(lineAt + line.length).join(' ');
        if (between.length > 0) find('hook-shape', 'voiced', where(hook), more(between));
        if (beyond.length > 0) {
          find('hook-shape', 'voiced', where(hook), `the hook says more after the hook line ("${beyond}"). It ends on "${line.at(-1)}", where the picture turns to the answer: move the rest into the first teach scene.`);
        }
      } else {
        // The line said another way ("Here is how.", "here's how!") is what the hook ends on, not a sentence more.
        let from = after.length;
        while (from > 0 && soundsLike(after[from - 1]!, hookLine)) from -= 1;
        const ending = after.slice(from).join(' ') || rest || first;
        find('hook-line', 'voiced', where(hook), `the hook ends "${ending}". Every video of the series asks its question and then says the channel's hook line, word for word (brand.hookLine): "${hookLine}"`);
        const others = after.filter((sentence) => !soundsLike(sentence, hookLine));
        if (others.length > 0) find('hook-shape', 'voiced', where(hook), more(others.join(' ')));
      }
    } else {
      const count = withoutDayLine(sentencesOf(text)).length;
      if (count > 3) {
        find('hook-shape', 'voiced', where(hook), `the hook says ${count} sentences: it is its question and the hook line, three at most. A sentence more answers the question before the picture does: move it into the first teach scene.`);
      }
    }
    if (english) {
      if (/^why(?![\p{L}\p{N}])/iu.test(opened)) {
        find(
          'hook-opener',
          'voiced',
          where(hook),
          `the hook opens with "Why": a why question starts a lecture, and "${hookLine ? firstSentence(hookLine) : 'Want to know how?'}" cannot follow it. Ask whether something that sounds impossible can be done: ${HOOK_QUESTION}`,
        );
      } else if (/^how(?![\p{L}\p{N}])/iu.test(opened)) {
        find('hook-how', 'warning', where(hook), `the hook opens with "How", and the hook line says "how" again straight after: open with "Can".`);
      }
      const acronyms = [...new Set(Array.from(first.matchAll(ACRONYM), (match) => match[0]))].filter((acronym) => !KNOWN_ACRONYMS.has(acronym));
      if (acronyms.length > 0) {
        const them = acronyms.length === 1 ? 'it' : 'them';
        find(
          'hook-acronym',
          'warning',
          where(hook),
          `the hook's question says ${listed(acronyms.map((acronym) => `"${acronym}"`))}, which a viewer from the feed may not know yet. Ask in words they already have, and let the video name ${them} when the picture has earned ${them}.`,
        );
      }
      const taught = (storyboard.terms ?? []).filter((term) => termPattern(term).test(first));
      if (taught.length > 0) {
        find('hook-terms', 'warning', where(hook), `the hook's question says ${listed(taught.map((term) => `"${term}"`))}, ${taught.length === 1 ? 'a word' : 'words'} this video teaches (terms). Ask in words the viewer already has.`);
      }
    }
    // To a tenth of a second, as it is said, with the pauses of its tags: those after its first word delay the first teaching sentence too.
    const characters = codePointLength(text);
    const seconds = Math.round((characters / (LANGUAGE_INFO[language].charsPerSecond * context.pace) + context.hookPauses.within + context.hookPauses.after) * 10) / 10;
    if (seconds > rules.hookSeconds) {
      find('hook-length', 'warning', where(hook), `the hook is estimated at ${seconds.toFixed(1)} s (${characters} characters), over the ${rules.hookSeconds} s the series gives it: the first teaching sentence should start by 10 s.`);
    }
    // The picture turns as the voice promises the answer: a step on a word of the hook line's last sentence, where it is said.
    if (english && hookLine !== undefined && lineAt >= 0) {
      const last = line.at(-1)!;
      const index = lineAt + line.length - 1;
      // Where each sentence after the question starts in the hook (the rest ends where the hook does).
      let cursor = text.length - rest.length;
      const starts = after.map((sentence) => {
        const at = text.indexOf(sentence, cursor);
        cursor = at + sentence.length;
        return at;
      });
      // In characters as the cue markers count them, from the first word of that sentence to its end.
      const from = codePointLength(text.slice(0, starts[index]!));
      const to = from + codePointLength(after[index]!);
      const scene = storyboard.scenes[hook]!;
      const used = new Set(sceneCueRefs(scene).map((ref) => ref.at));
      const lands = Object.entries(parseNarration(scene.narration[language]!).cues).some(([id, offset]) => used.has(id) && offset >= from && offset < to);
      if (!lands) {
        const said = last.replace(/[.!?]+$/u, '');
        find('hook-turn', 'warning', where(hook), `no step lands on "${said}": the picture turns there, as the voice promises the answer. Cue a step on "${wordsOf(last)[0] ?? said}" (dim the rest, highlight where the answer starts).`);
      }
    }
    if (english && context.previousNext !== undefined && sharedWords(first, context.previousNext).length === 0) {
      find('hook-continuity', 'warning', where(hook), `the hook's question shares no word with the question the episode before left open ("${context.previousNext}"): ask that question back, as if for the first time.`);
    }
    // The written hook line says the spoken question, shorter: a second riddle in writing splits the viewer's attention.
    if (english && storyboard.hook !== undefined) {
      const written = storyboard.hook;
      const count = wordsOf(written).length;
      if (sharedWords(written, first).length === 0) {
        find('hook-written', 'warning', 'hook', `the written hook line "${written}" says something the voice does not: write the question's paradox in its own words, in ${rules.writtenHookWords} words or fewer. A second riddle in writing splits the viewer's attention.`);
      } else if (count > rules.writtenHookWords) {
        find('hook-written', 'warning', 'hook', `the written hook line "${written}" is ${count} words: write the question's paradox in ${rules.writtenHookWords} words or fewer, for a viewer to read in the moment it is up.`);
      }
    }
  }

  const ask = indexOf('subscribe');
  // The channel's line is its English one; Hindi and Telugu say it in the narrator's words, which no setting holds. It is
  // compared as it is said: a typographic apostrophe is the same apostrophe to the voice.
  if (english && ask >= 0 && series.subscribeLine !== undefined) {
    const line = asSaid(series.subscribeLine);
    if (asSaid(spoken[ask]!) !== line) add(voiced.level, where(ask), `the subscribe scene says "${spoken[ask]}"; every video of the series says the channel's line (brand.subscribeLine), word for word: "${line}"${since}`);
  }

  const next = indexOf('next');
  if (next >= 0) {
    const text = spoken[next]!;
    if (!ENDS_ON_A_QUESTION.test(text)) {
      add('error', where(next), `the next scene does not end on a question mark: it is the open loop the next video's hook asks back. End it on that question, in one to eight words: "<what the running example just did, and the twist>. <the open question>?"`);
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
  if (outro >= 0) checkOutro(spoken[outro]!, where(outro), english, series, context.comesNext, find, add);

  // Scene by scene: no plan read aloud, no part numbered, no list counted, no look back, no sentence too long to hear once.
  storyboard.scenes.forEach((scene, index) => {
    const text = spoken[index]!;
    const path = where(index);
    const sentences = sentencesOf(text);
    let cursor = 0;
    const starts = sentences.map((sentence) => {
      const at = text.indexOf(sentence, cursor);
      cursor = at + sentence.length;
      return at;
    });
    const taken: Array<[number, number]> = [];
    const overlaps = (from: number, to: number): boolean => taken.some(([a, b]) => from < b && to > a);
    // An episode's number the hook opens with is said once, as that.
    const from = index === hook && openedOnNumber ? (starts[0] ?? 0) + (sentences[0]?.length ?? 0) : 0;
    const plans: Array<{at: number; said: string; what: string; advice: string}> = [];
    const plan = (at: number, said: string, what: string, advice: string): void => {
      if (at < from || overlaps(at, at + said.length)) return;
      taken.push([at, at + said.length]);
      plans.push({at, said: said.replace(/^["'‘“(\s]+/u, '').trim(), what, advice});
    };
    for (const {what, pattern, sentenceStart, accept, advice = PLAN_ADVICE} of SPOKEN_PLAN) {
      if (sentenceStart) {
        sentences.forEach((sentence, s) => {
          const match = pattern.exec(sentence);
          if (match && (accept?.(match, sentence) ?? true)) plan(starts[s]! + match.index, match[0], what, advice);
        });
      } else {
        for (const match of text.matchAll(pattern)) if (accept?.(match, text) ?? true) plan(match.index, match[0], what, advice);
      }
    }
    for (const {said, what, advice} of plans.sort((a, b) => a.at - b.at)) find('plan', 'voiced', path, `"${said}" ${what}. ${advice}`);
    if (english) {
      for (const {pattern, advice} of PLAN_WORDS) {
        for (const match of text.matchAll(pattern)) {
          if (overlaps(match.index, match.index + match[0].length)) continue;
          taken.push([match.index, match.index + match[0].length]);
          find('plan-words', 'warning', path, advice(match[0]));
        }
      }
    }

    // A list read aloud: a sentence that opens on "One:", or, in English, sentences that open on "One," then "Two,".
    let counted = sentences.find((sentence) => COUNTED.test(sentence));
    if (english && counted === undefined) {
      const marks = sentences.flatMap((sentence) => {
        const match = COUNT_MARK.exec(sentence);
        return match ? [{place: COUNT_PLACES[match[1]!.toLowerCase()]!, sentence}] : [];
      });
      const second = marks.findIndex((mark, at) => at > 0 && mark.place === marks[at - 1]!.place + 1);
      if (second > 0) counted = marks[second - 1]!.sentence;
    }
    if (counted !== undefined) {
      const recap = scene.role === 'recap';
      find(
        'counted',
        'voiced',
        path,
        `the ${recap ? 'recap' : `${scene.role} scene`} counts ("${opening(counted, 6)}"): a list read aloud, which tells the viewer how much is left. ${recap ? "Ask the hook's question back in the why scene, then answer it in plain sentences while the picture replays the story." : 'Join the steps with "so" and "but" instead, and let the picture show each one.'}`,
      );
    }

    if (english && index !== hook) {
      for (const match of text.matchAll(LOOK_BACK)) {
        find('look-back', 'warning', path, `"${match[0]}" looks back at an episode a viewer from the feed has not seen: say what they need again, in a few words.`);
      }
      for (const sentence of sentences) {
        const count = wordsOf(sentence).length;
        if (count > rules.sentenceWords) find('long-sentence', 'warning', path, `"${opening(sentence)}" is ${count} words, and a viewer hears it once: split it, one idea each, ${rules.sentenceWords} words at most.`);
      }
    }
  });

  // The why scene asks the hook back, in one short question.
  const why = indexOf('why');
  if (why >= 0) {
    const text = spoken[why]!;
    const count = sentencesOf(text).length;
    if (!ENDS_ON_A_QUESTION.test(text)) find('why-question', 'error', where(why), 'the why scene does not end on a question mark: it asks the hook back.');
    else if (count > 1) find('why-question', 'error', where(why), `the why scene says ${count} sentences: it is one question, the hook asked back, which the recap answers.`);
    if (english) {
      const characters = codePointLength(text);
      const {min, max} = rules.whyChars;
      if (characters < min || characters > max) find('why-length', 'warning', where(why), `the why scene is ${characters} characters: it is one short question, ${min} to ${max}.`);
      if (hook >= 0 && sharedWords(text, question).length < 2) find('why-asks-back', 'warning', where(why), `the why scene does not ask the hook back: it shares fewer than two words with "${question}".`);
    }
  }

  // The recap answers it, in plain sentences.
  const recap = indexOf('recap');
  if (english && recap >= 0) {
    const text = spoken[recap]!;
    const first = firstSentence(text);
    if (ENDS_ON_A_QUESTION.test(first)) find('recap-opens', 'warning', where(recap), `the recap opens on a question ("${first}"): the why scene asked it, and the recap answers.`);
    const characters = codePointLength(text);
    const {min, max} = rules.recapChars;
    if (characters < min || characters > max) find('recap-length', 'warning', where(recap), `the recap is ${characters} characters: it answers in three or four plain sentences, ${min} to ${max}.`);
  }

  // After the subscribe line, the hook is called back with a question before the last stretch.
  if (english && ask >= 0) {
    const after = storyboard.scenes.flatMap((scene, index) => (index > ask && scene.role === 'teach' ? [index] : []));
    if (after.length > 0 && !after.some((index) => spoken[index]!.includes('?'))) {
      find('rehook', 'warning', where(after[0]!), 'no teach scene after the subscribe scene asks a question. Call back the hook before the last stretch: "But <the limit>. So how does it <the hook\'s verb>?"');
    }
  }

  // Every word the video teaches is said where it is taught.
  if (english) {
    (storyboard.terms ?? []).forEach((term, index) => {
      if (!storyboard.scenes.some((scene, at) => scene.role === 'teach' && termPattern(term).test(spoken[at]!))) {
        find('terms-said', 'warning', `terms[${index}]`, `"${term}" is in terms, but no teach scene says it.`);
      }
    });
  }

  sayFindings(findings, voiced.is, 'narration', add);
}

/** How `checkSeries` collects a finding of a rule of the template, to say it as `sayFindings` does. */
type Find = (rule: string, level: RuleFinding['level'], path: string, message: string) => void;

/**
 * The outro of a series, in one language (`checkSeries`): the channel's ask (`brand.outroAsk`), word for word, which
 * answers the open question the next scene ends on; then what comes next, "Watch the next video: <the next topic>.",
 * the topic in a few plain words, and after the last video of a day the next lesson's title; then the close,
 * "Subscribe to <brand.spokenName> so you don't miss it." (`outroClose`), with the channel's name as the voice says it;
 * and nothing else: "Want to know? Watch the next video: where the seconds go. Subscribe to Doctor Punch so you don't
 * miss it." (the owner's words of 15 December 2026). Its words are its spoken text: a delivery tag between them changes
 * none of them.
 *
 * What comes next is what the plan of the series has next (`comesNext`, from content/lessons.json): after the last
 * video of a day, the next day's lesson, named by its title as the plan writes it, in any case and with or without its
 * commas. A topic no day lists, and the last video of the last day planned, are held to the line alone.
 *
 * The ask, "Watch the next video" and the close are English words, which Hindi and Telugu say in their own, so there
 * only the channel's name is looked for, written as it is, in Latin letters. How long the outro is spoken for goes by
 * the estimate, in `checkShort3Narration`.
 *
 * An outro that says nothing of what comes next was wrong before the ask too, and is an error whether or not it is
 * voiced, as is one that opens on something else when the channel has no ask. Every other rule of it is an error for a
 * narration still to be voiced and a warning for one voiced already (`sayFindings`): the outros handed over said "Next
 * video:", "Next lesson:" or, before the ask, "Next episode:", named the channel by the name it had then and asked to
 * "follow the series", and a plan re-made after a video was voiced may have another day next.
 */
function checkOutro(text: string, path: string, english: boolean, series: SpokenBrand, comesNext: ComesNext | undefined, find: Find, add: AddIssue): void {
  // An outro with no words is said to have none where its narration is checked, and has nothing to hold to the line.
  if (text.trim().length === 0) return;
  const name = series.spokenName;
  /** The line, for a message to show. */
  const line = `"${outroLine(series)}"`;
  const lesson = 'after the last video of a day, the topic is the next lesson\'s title';
  if (!english) {
    if (name !== undefined && !new RegExp(latinWords(saidName(name)), 'iu').test(text)) {
      find('outro-name', 'voiced', path, `the outro does not name the channel as the voice says it, "${name}" (brand.spokenName): every video of the series ends asking to subscribe to it. Write the name as it is, in Latin letters.`);
    }
    return;
  }
  const sentences = sentencesOf(text);
  const ask = series.outroAsk === undefined ? [] : sentencesOf(asSaid(series.outroAsk));
  const opens = ask.every((sentence, index) => asSaid(sentences[index] ?? '') === sentence);
  /** The sentence that says what comes next. */
  const at = sentences.findIndex((sentence) => SAYS_NEXT.test(sentence));

  if (ask.length > 0) {
    if (!opens) find('outro-ask', 'voiced', path, `the outro opens with "${sentences[0]}"; every video of the series opens it with the channel's ask, word for word (brand.outroAsk): ${line}`);
    if (at < 0) add('error', path, `the outro does not say what comes next. After its ask, every video of the series names the next video: ${line} (${lesson}).`);
  } else if (at !== 0) {
    add('error', path, `the outro opens with "${sentences[0]}"; every video of the series opens it on what comes next: ${line} (${lesson}).`);
  }

  if (at >= 0) {
    const [said, how, rest] = SAYS_NEXT.exec(sentences[at]!)!;
    const topic = rest!.replace(/[.!?\u2026]+["'\u2019\u201D)\]]*$/u, '').trim();
    const characters = codePointLength(topic);
    // What the plan has next after the last video of a day: the next day's lesson, by its title.
    const title = comesNext?.kind === 'lesson' ? comesNext.title : undefined;
    if (how!.toLowerCase().replace(/\s+/gu, ' ') !== WATCH_NEXT.slice(0, -1).toLowerCase()) {
      const instead =
        title === undefined
          ? `the series says "${outroNext('<the next topic>')}"`
          : `this is the last video of its day in content/lessons.json, and the series names the next lesson by its title: "${outroNext(title)}"`;
      find('outro-next', 'voiced', path, `the outro says "${said}"; ${instead}`);
    }
    const most = SHORT3_RULES.series.outroTopicChars;
    if (characters === 0) {
      find('outro-topic', 'voiced', path, `the outro says "${said}" and names nothing: name the next video in a few plain words, ${most} characters at most.`);
    } else if (characters > most) {
      find('outro-topic', 'voiced', path, `the outro names the next video in ${characters} characters ("${topic}"); the series names it in ${most} or fewer, in a few plain words. Cut about ${characters - most}.`);
    }
    // What comes next as the plan of the series has it: after the last video of a day, the next day's lesson by its title.
    if (title !== undefined && characters > 0 && !sameWords(topic, title)) {
      find(
        'outro-plan',
        'voiced',
        path,
        `the outro names "${topic}", but this is the last video of its day in content/lessons.json, and the next video starts the next lesson: the series names it by that lesson's title, "${outroNext(title)}"`,
      );
    }
  }

  if (name === undefined) return;
  // The name may be in quotes, which the voice does not say: "Subscribe to “Doctor Punch” so you don't miss it."
  const quoted = new RegExp(`["'](${saidName(name)})["']`, 'iu');
  if (!new RegExp(latinWords(`subscribe\\s+to\\s+["'\\u2018\\u201C]?${saidName(name)}["'\\u2019\\u201D]?`), 'iu').test(text)) {
    // The name written another way ("Dr. Punch") is what the spoken name is there to keep the voice from misreading.
    const written = writtenName(name).exec(text)?.[0];
    const misread = written !== undefined && !new RegExp(`^${saidName(name)}$`, 'iu').test(written);
    find(
      'outro-name',
      'voiced',
      path,
      `the outro does not say "Subscribe to ${name}"${misread ? `: it writes the channel's name "${written}", which the voice may misread` : ''}. Every video of the series ends on it, with the channel's name as the voice says it (brand.spokenName): "${outroClose(name)}"`,
    );
    return;
  }
  const last = sentences.at(-1)!;
  const closes = asSaid(last).replace(quoted, '$1') === outroClose(name);
  if (!closes) {
    find('outro-close', 'voiced', path, `the outro ends "${last}"; every video of the series ends on the same words, with the channel's name as the voice says it (brand.spokenName): "${outroClose(name)}"`);
    return;
  }
  // The ask, what comes next and the close are all there, in their places: nothing else is said between them.
  if ((ask.length === 0 || opens) && at >= 0) {
    const more = [...sentences.slice(ask.length, at), ...sentences.slice(at + 1, -1)];
    if (more.length > 0) {
      find('outro-more', 'voiced', path, `the outro says more than ${ask.length > 0 ? 'its ask, ' : ''}what comes next and its close ("${more.join(' ')}"): every video of the series says exactly ${line}`);
    }
  }
}

/**
 * What the template of a series asks of a 3-minute Short's scenes as a whole, whatever the language: no agenda, which
 * reads the plan aloud before anything is shown, and no agenda cards; a why scene to ask the hook back before the
 * recap; and a recap that replays the story rather than numbered cards. The storyboards voiced before the template had
 * an agenda and no why scene, so for one voiced in any language each is said once, as a warning (`voiced`).
 */
function checkSeriesShape(storyboard: StoryboardV2, series: SpokenBrand, voiced: boolean, add: AddIssue): void {
  const findings: RuleFinding[] = [];
  const promise = series.hookLine === undefined ? undefined : sentencesOf(asSaid(series.hookLine)).at(-1);
  storyboard.scenes.forEach((scene, index) => {
    if (scene.role === 'agenda') {
      findings.push({
        rule: 'agenda-scene',
        level: 'voiced',
        path: `scenes[${index}].role`,
        message: `an agenda reads the plan aloud before anything is shown. Go from the hook's ${promise === undefined ? 'question' : `"${promise}"`} straight into the first step of the answer.`,
      });
    }
    if (scene.visual.type === 'agenda') findings.push({rule: 'agenda-picture', level: 'warning', path: `scenes[${index}].visual`, message: "the agenda cards list the parts: a plan, drawn. Show the story's picture instead."});
  });
  if (!storyboard.scenes.some((scene) => scene.role === 'why')) {
    findings.push({rule: 'why-scene', level: 'voiced', path: 'scenes', message: 'there is no why scene: the scene before the recap asks the hook\'s question back ("So how did ...?"), so that the recap can answer it.'});
  }
  const recap = storyboard.scenes.findIndex((scene) => scene.role === 'recap');
  if (recap >= 0 && storyboard.scenes[recap]!.visual.type === 'recap') {
    findings.push({
      rule: 'recap-picture',
      level: 'warning',
      path: `scenes[${recap}].visual`,
      message: "the recap shows the parts on numbered cards. Replay the story's picture: the running example travels the whole path once while the voice answers.",
    });
  }
  sayFindings(findings, voiced, 'storyboard', add);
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
  // How much faster than recorded the voice is played, and its ending: its pace above is already as heard before it.
  const tempo = options.voiceTempo?.(storyboard, language) ?? 1;
  const endingTempo = options.endingTempo?.(storyboard, language) ?? tempo;
  /** Each scene at the pace it is heard at: the ending, at its own tempo, at the voice's pace as recorded played at that tempo. */
  const pacing = pacingAt(pace, tempo, endingTempo);
  const endingAt = endingPace(pacing);
  const at = pace === 1 && endingAt === 1 ? '' : ` at the pace of its voice (${pace} times the ${name} rate${endingAt === pace ? '' : `, ${endingAt} in its ending`})`;
  const voiced = options.voiced?.(storyboard, language) ?? false;
  const level: Issue['level'] = voiced ? 'warning' : 'error';
  const sinceVoiced = voiced ? ' It is voiced already, and its take, not this estimate, says how it is: this matters only if it is voiced again.' : '';
  const where = `narration.${language}`;
  // A scene without this language's narration is reported where it is; nothing of the language can be counted or timed.
  if (storyboard.scenes.some((scene) => scene.narration[language] === undefined)) return;
  const parsed = storyboard.scenes.map((scene) => parseNarration(scene.narration[language]!));
  const spoken = parsed.map((each) => each.text);

  // A voice played faster says more in the same time: its budget grows with its tempo, and with its ending's. Each
  // break between scenes is a pause, so it is worked out for the storyboard's own scenes.
  const scenes = storyboard.scenes.length;
  // Each language's voice is budgeted at its own rate and measured pace (as recorded: the pace above is as heard, its
  // tempo included), English too: budgeting English at a fixed pace of its own, apart from the voice's, put the top of
  // its budget at 2:41 to 2:45 played when the voice was measured faster (20 December 2026).
  // And by how the takes of its voice played against the estimate (SHORT3_RULES.takes), measured 21 December 2026: the
  // English voice's played 1 to 6% shorter, so the budget of its pace alone let narrations play 2:39 to 2:47.
  const spread = takeSpread(language, recordedPace(pace, tempo), tempo, endingTempo);
  const own = options.pace === undefined ? undefined : {charsPerSecond: LANGUAGE_INFO[language].charsPerSecond, pace: recordedPace(pace, tempo), takes: spread};
  const {min, max} = narrationCharsAt(tempo, endingTempo, scenes, own);
  const characters = spoken.reduce((sum, text) => sum + codePointLength(text), 0);
  const played = tempo === 1 && endingTempo === 1 ? '' : ` from a voice played at a tempo of ${tempo}${endingTempo === tempo ? '' : `, its ending at ${endingTempo}`}`;
  const budget = `${name} narration is ${characters} spoken characters; a 3-minute Short of ${scenes} scenes takes ${min} to ${max}${played}.`;
  if (characters < min) add(level, where, `${budget} Add about ${min - characters}.${sinceVoiced}`);
  else if (characters > max) add(level, where, `${budget} Cut about ${characters - max}.${sinceVoiced}`);

  const series = isSeries(options.series) ? options.series : undefined;
  // Which day of the series it is, right after the hook's question, in a video of a day of a series.
  const day = series === undefined ? undefined : options.day?.(storyboard);
  if (day !== undefined) checkDayLine(spoken[0]!, language, day, `scenes[0].narration.${language}`, level, add);
  const first = firstSentence(spoken[0]!);
  // A series holds its hook to more: its first sentence is a question (`checkSeries`), which is always a stake.
  if (series === undefined && !opensOnAStake(first, language)) {
    add(
      'error',
      `scenes[0].narration.${language}`,
      `the video opens with "${first}", which neither asks a question nor names a failure. Open on the question a viewer would ask ("Why can't your AI app just use your tools?"), or on what goes wrong without the idea.`,
    );
  }
  if (series) {
    const previousNext = language === 'en' ? options.previousNext?.(storyboard) : undefined;
    // "Watch the next video" is English, which Hindi and Telugu say in their own words.
    const comesNext = language === 'en' ? options.comesNext?.(storyboard) : undefined;
    checkSeries(storyboard, language, spoken, series, {is: voiced, level, since: sinceVoiced}, {pace, hookPauses: tagPauses(parsed[0]!), previousNext, comesNext, day}, add);
  }

  const seconds = format.leadInSeconds + estimateSpeechSeconds(storyboard, language, pacing) + format.tailSeconds;
  const least = shortestLength(format).seconds;
  // The cap is on what the take of the voice that played longest against its estimate would play: for a voice whose
  // takes are not measured, an estimate of at most maxEstimatedSeconds, as before.
  const measured = spread !== UNMEASURED_TAKES;
  const high = spread.high;
  const cap = SHORT3_RULES.maxPlayedSeconds / high;
  if (seconds > cap) {
    const over = Math.ceil((seconds - cap) * LANGUAGE_INFO[language].charsPerSecond * pace);
    const longest = measured ? `, which the take of its voice that played longest against its estimate would play at ${(seconds * high).toFixed(0)}s` : '';
    const most = measured ? `${SHORT3_RULES.maxPlayedSeconds}s played` : `${SHORT3_RULES.maxEstimatedSeconds}s`;
    add(level, where, `the ${name} video is estimated at ${seconds.toFixed(0)}s${at}${longest}; at most ${most} keeps it safely a Short. Cut about ${over} characters.${sinceVoiced}`);
  } else if (seconds < least) {
    add('warning', where, `the ${name} video is estimated at only ${seconds.toFixed(0)}s${at}; a 3-minute Short is at least ${least}s long, so it would hold on its last picture for about ${(least - seconds).toFixed(0)}s.`);
  }
  if (!timed) return;

  const timing = estimateTiming(storyboard, language, pacing);
  const estimated = `estimated${pace === 1 && endingAt === 1 ? '' : ` at its voice's pace of ${pace}${endingAt === pace ? '' : `, ${endingAt} in its ending`}`}${several ? `, in ${name}` : ''}`;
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
  /** To a tenth of a second, as it is said. */
  const tenth = (seconds: number): number => Math.round(seconds * 10) / 10;
  if (close < SHORT3_RULES.minOutroSeconds) {
    const short = Math.ceil((SHORT3_RULES.minOutroSeconds - close) * LANGUAGE_INFO[language].charsPerSecond * endingAt);
    add(level, `scenes[${outro}].narration.${language}`, `the outro is spoken in ${close.toFixed(1)}s (${estimated}); the closing subscribe animation plays over it and needs at least ${SHORT3_RULES.minOutroSeconds}s. Add about ${short} characters.${sinceVoiced}`);
  } else if (series) {
    // The outro of a series, as long in every video. Its window bounds the series' line, the outro's words, which no
    // tempo and no pause of a tag lengthens: it is held at the pace the voice records at, the estimate of its words alone
    // at that pace, so that a voice played faster, or an outro with a [pause] in it, keeps exactly the lines it had.
    const {min: shortest, max: longest} = SHORT3_RULES.series.outroSeconds;
    const recorded = recordedPace(pace, tempo);
    const length = estimatedSceneSeconds(spoken[outro]!, language, recorded);
    const said = tenth(length);
    if (said < shortest || said > longest) {
      const off = Math.max(1, Math.ceil((said < shortest ? shortest - length : length - longest) * LANGUAGE_INFO[language].charsPerSecond * recorded));
      const line = `"${outroLine(series)}"`;
      // Hindi and Telugu say the line in the narrator's words, with the channel's name as it is.
      const says = language === 'en' ? line : `the narrator's own words for ${line}`;
      // What makes the outro as heard another length than its words at the pace the voice records at.
      const apart = [...(endingTempo === 1 ? [] : [`before its tempo of ${endingTempo}`]), ...(tagPauses(parsed[outro]!).within > 0 ? ['without the pauses of its tags'] : [])];
      const spokenFor =
        apart.length === 0 && tenth(close) === said
          ? `the outro is spoken in ${said.toFixed(1)}s (${estimated}); the series' outro takes ${shortest} to ${longest}s`
          : `the outro is spoken in ${tenth(close).toFixed(1)}s (${estimated}), its words in ${said.toFixed(1)}s at the pace its voice records at (${recorded}${apart.length > 0 ? `, ${apart.join(' and ')}` : ''}); the series' outro takes ${shortest} to ${longest}s at that pace`;
      add('warning', `scenes[${outro}].narration.${language}`, `${spokenFor}, over the full subscribe card: ${says} ${said < shortest ? 'Add' : 'Cut'} about ${off} characters.${sinceVoiced}`);
    }
  }
  // The ending of a series, the next scene and the outro, heard slow and curious: from the next scene's first word to the
  // outro's last, its pauses included.
  const next = endingFrom(storyboard);
  if (series && next !== null && next < outro) {
    const {warning, error} = SHORT3_RULES.series.endingSeconds;
    const heard = tenth(timing.scenes[outro]!.end - timing.scenes[next]!.start);
    if (heard < warning) {
      const hard = heard < error;
      add(
        hard ? level : 'warning',
        `scenes[${next}].narration.${language}`,
        `the ending, the next scene and the outro, is heard for ${heard.toFixed(1)}s (${estimated}); the series gives it ${warning}s or more${hard ? `, and never under ${error}s` : ''}, so that it lands slow and curious. Write it as the standard ending: a [pause] before the open question, a [long pause] after it and a [pause] after the ask, or a few more words in the next scene.${hard ? sinceVoiced : ''}`,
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

/** The fields of a diagram that only a 3-minute Short has, and what each goes on; and the steps only its diagram has. */
const SHORT3_FIELDS: Readonly<Record<string, string>> = {
  medium: 'on an arrow',
  art: 'on a node',
  lock: 'on a send or a broadcast',
  cargo: 'on a send or a broadcast',
  shake: 'on a send, a fail, a stamp or a snap',
  big: 'on a note',
  bubble: 'on a note',
  hookWritten: 'at the top',
  hookKey: 'at the top',
  style: 'at the top',
  from: 'on a show',
  stay: 'on a note',
  blocked: 'on a send',
  port: 'on a set',
};
const SHORT3_STEPS: readonly string[] = ['count', 'stamp', 'zoom', 'drop', 'snap', 'plug'];

/**
 * What to add to the schema's refusal of a 59-second storyboard that uses a field or a step of the 3-minute Short's
 * diagram: that it belongs to that format. Empty for any other refusal.
 */
function onlyIn3Minutes(issue: z.core.$ZodIssue, input: unknown): string {
  const of3Minutes = '3-minute Short (schemaVersion 2), not of a 59-second one';
  if (issue.code === 'unrecognized_keys') {
    const fields = issue.keys.filter((key) => Object.hasOwn(SHORT3_FIELDS, key));
    return fields.length === 0 ? '' : ` (${fields.map((key) => `"${key}" ${SHORT3_FIELDS[key]}`).join(' and ')} ${fields.length > 1 ? 'are fields' : 'is a field'} of a ${of3Minutes})`;
  }
  if (issue.code === 'invalid_union' && issue.path[issue.path.length - 1] === 'do') {
    // The step's own `do`, read from the input where the schema could not tell it.
    const value = issue.path.reduce<unknown>((at, part) => (typeof at === 'object' && at !== null ? (at as Record<PropertyKey, unknown>)[part as PropertyKey] : undefined), input);
    return typeof value === 'string' && SHORT3_STEPS.includes(value) ? ` ("${value}" is a step of a ${of3Minutes})` : '';
  }
  return '';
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
      message: format === 'short59' ? `${issue.message}${onlyIn3Minutes(issue, input)}` : issue.message,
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
