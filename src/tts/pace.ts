/**
 * How fast a voice really speaks, measured from the takes already recorded in
 * the take cache (.cache/tts). Free: it reads the files earlier voice-overs
 * left behind, writes nothing and sends nothing anywhere.
 *
 * A voice's pace is its speaking rate against its language's
 * (`LANGUAGE_INFO[language].charsPerSecond`), the rate scripts are budgeted
 * at. It is measured the way the validator estimates a narration: spoken
 * characters, scene breaks and delivery tags left out, over the seconds of
 * speech less the pause the estimate allows between scenes and the pauses it
 * gives the take's pause tags within that speech ([pause], [long pause]:
 * `DELIVERY_TAGS` in src/core/narration.ts). A voice given its measured pace in
 * config/channel.json is then estimated at about the length its takes have.
 */
import fs from 'node:fs';
import path from 'node:path';
import {LANGUAGE_INFO, isLanguage, type Language} from '../core/languages';
import {codePointLength, parseNarration, tagPauses} from '../core/narration';
import {ESTIMATED_PAUSE_S, playedPace} from '../core/timing';
import type {Config} from '../pipeline/config';
import type {Alignment} from './elevenlabs';
import {SCENE_SEPARATOR} from './take';

/** What a recorded take holds, as the validator would count it. */
export type TakeSpeech = {
  /** Spoken characters, scene breaks and delivery tags left out. */
  characters: number;
  scenes: number;
  /** From the first spoken character to the end of the last letter, the pauses between scenes and of the pause tags included. */
  seconds: number;
  /**
   * The seconds the estimate gives the pause tags of the text it was recorded from that are within `seconds`: none for a
   * take recorded without any, and none for a tag before its first word or after its last, which are outside it.
   */
  pauseSeconds: number;
};

/** A letter, a digit or a mark that belongs to one (Devanagari and Telugu vowel signs are marks): what is spoken. */
const isSpoken = (char: string): boolean => /[\p{L}\p{N}\p{M}]/u.test(char);

/** For each character of an alignment, whether it is part of a delivery tag: a bracket and what it holds up to the bracket that closes it. */
function tagMask(characters: readonly string[]): boolean[] {
  const mask = characters.map(() => false);
  for (let open = 0; open < characters.length; open++) {
    if (characters[open] !== '[') continue;
    let close = open + 1;
    while (close < characters.length && characters[close] !== ']' && characters[close] !== '[') close++;
    if (characters[close] !== ']') continue;
    for (let i = open; i <= close; i++) mask[i] = true;
    open = close;
  }
  return mask;
}

/**
 * The speech in one take: the text it was recorded from, and the voice model's alignment of it. Null when the
 * alignment has no spoken character or does not hang together. A delivery tag is no speech: its characters are not
 * counted, a take that opens on one starts with the word after it, and the pauses its pause tags were given are told
 * apart (`pauseSeconds`), as the estimate adds them: those within a scene, and those before or after one that fall
 * between two scenes, but not one before the take's first word or after its last, which its seconds leave out.
 */
export function takeSpeech(text: string, alignment: Alignment): TakeSpeech | null {
  const {characters, starts, ends} = alignment;
  if (!Array.isArray(characters) || characters.length === 0 || starts?.length !== characters.length || ends?.length !== characters.length) return null;
  const tag = tagMask(characters);
  const first = characters.findIndex((char, index) => !tag[index] && !/^\s*$/u.test(char));
  let last = characters.length - 1;
  while (last >= 0 && (tag[last] || !isSpoken(characters[last]!))) last--;
  if (first < 0 || last < first) return null;
  const seconds = ends[last]! - starts[first]!;
  if (!(seconds > 0)) return null;
  // Each scene's text as it was sent, its tags in it: what of it is spoken, and the pauses its tags ask for within the
  // speech measured, from the first spoken character to the last letter.
  const scenes = text.split(SCENE_SEPARATOR).map(parseNarration);
  return {
    characters: scenes.reduce((sum, scene) => sum + codePointLength(scene.text), 0),
    scenes: scenes.length,
    seconds,
    pauseSeconds: scenes.reduce((sum, scene, index) => {
      const {before, within, after} = tagPauses(scene);
      return sum + within + (index > 0 ? before : 0) + (index < scenes.length - 1 ? after : 0);
    }, 0),
  };
}

/** The settings a take was recorded with, as the take cache tells takes apart. */
export type TakeSettings = {stability: number; similarityBoost: number; style?: number; speed?: number};

/** The takes of one voice in one language, with one model and one set of settings, and the pace they show. */
export type MeasuredPace = {
  voiceId: string;
  language: Language;
  modelId: string;
  settings: TakeSettings;
  takes: number;
  characters: number;
  /** Seconds of speech, less the pause the estimate allows between scenes. */
  seconds: number;
  charsPerSecond: number;
  /** `charsPerSecond` against the language's rate: what to write as the voice's `pace`. */
  pace: number;
};

type Recorded = {voiceId: string; language: Language; modelId: string; settings: TakeSettings; speech: TakeSpeech};

const readJson = (file: string): unknown => {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
};

/** One take folder of the cache, or null when it is not a complete take this pipeline recorded. */
function readTake(folder: string): Recorded | null {
  const request = readJson(path.join(folder, 'request.json')) as Record<string, unknown> | null;
  const alignment = readJson(path.join(folder, 'alignment.json')) as Alignment | null;
  if (request === null || alignment === null || typeof request !== 'object') return null;
  const {text, voiceId, modelId, language, stability, similarityBoost, style, speed} = request;
  if (typeof text !== 'string' || typeof voiceId !== 'string' || typeof modelId !== 'string' || typeof language !== 'string' || !isLanguage(language)) return null;
  if (typeof stability !== 'number' || typeof similarityBoost !== 'number') return null;
  const speech = takeSpeech(text, alignment);
  if (speech === null) return null;
  const settings: TakeSettings = {stability, similarityBoost, ...(typeof style === 'number' ? {style} : {}), ...(typeof speed === 'number' ? {speed} : {})};
  return {voiceId, language, modelId, settings, speech};
}

/**
 * The pace of every voice that has takes in the cache, by language, model and settings, slowest first within a
 * language. Reads only. Takes recorded before the cache kept their request (request.json) are left out.
 */
export function measurePaces(cacheDir: string): MeasuredPace[] {
  if (!fs.existsSync(cacheDir)) return [];
  const groups = new Map<string, Recorded[]>();
  for (const entry of fs.readdirSync(cacheDir, {withFileTypes: true})) {
    if (!entry.isDirectory()) continue;
    const take = readTake(path.join(cacheDir, entry.name));
    if (take === null) continue;
    const key = JSON.stringify([take.language, take.voiceId, take.modelId, take.settings.stability, take.settings.similarityBoost, take.settings.style ?? null, take.settings.speed ?? null]);
    groups.set(key, [...(groups.get(key) ?? []), take]);
  }
  const order: readonly string[] = ['en', 'hi', 'te'];
  return [...groups.values()]
    .map((takes): MeasuredPace => {
      const {voiceId, language, modelId, settings} = takes[0]!;
      const characters = takes.reduce((sum, take) => sum + take.speech.characters, 0);
      // The estimate counts a fixed pause per scene break and per pause tag; whatever the real pauses take beyond them is the voice's pace too.
      const seconds = takes.reduce((sum, take) => sum + take.speech.seconds - ESTIMATED_PAUSE_S * (take.speech.scenes - 1) - take.speech.pauseSeconds, 0);
      const charsPerSecond = characters / seconds;
      return {voiceId, language, modelId, settings, takes: takes.length, characters, seconds, charsPerSecond, pace: charsPerSecond / LANGUAGE_INFO[language].charsPerSecond};
    })
    .sort((a, b) => order.indexOf(a.language) - order.indexOf(b.language) || a.pace - b.pace);
}

/** Whether takes recorded with `settings` are what config/channel.json records with `expected` now. */
const sameSettings = (settings: TakeSettings, expected: TakeSettings): boolean =>
  settings.stability === expected.stability && settings.similarityBoost === expected.similarityBoost && settings.style === expected.style && settings.speed === expected.speed;

/**
 * Where config/channel.json uses the voice of a group of takes in its language, with the model and the settings the
 * takes were recorded with, and the pace it gives it there: those are the narrations the takes measure. The default
 * voice is recorded with the shared settings under `voice`, and a persona's voice with its own where it gives them,
 * so takes made with a persona's settings are that persona's, even on the default voice. Empty when nothing records
 * such takes now; `elsewhere` then says whether the voice is used with other settings or another model.
 */
function usesOf(config: Config, found: MeasuredPace): {uses: string[]; elsewhere: boolean} {
  const {voice} = config;
  const {language, voiceId} = found;
  const shared: TakeSettings = {stability: voice.stability, similarityBoost: voice.similarityBoost};
  const recorded = (id: string, settings: TakeSettings): boolean => id === voiceId && found.modelId === voice.model && sameSettings(found.settings, settings);
  // A tempo plays the takes faster than they were recorded; the pace measured here is still the one to write.
  // And a 3-minute Short's ending played at a tempo of its own: the pace to write is still the one measured.
  const played = (tempo: number | undefined, pace: number | undefined, endingTempo: number | undefined = tempo): string => {
    const [teaching, ending] = [tempo ?? 1, endingTempo ?? tempo ?? 1];
    if (teaching === 1 && ending === 1) return '';
    const own = ending === teaching ? '' : `, its ending at ${ending}`;
    const heard = ending === teaching ? '' : ` and at ${playedPace(pace ?? 1, ending)} in the ending`;
    return `, played at tempo ${teaching}${own}, so heard at ${playedPace(pace ?? 1, teaching)}${heard}`;
  };
  const own = (pace: number | undefined, tempo: number | undefined, otherwise = 'no pace set, so 1', heard = pace, endingTempo = tempo): string =>
    `${pace === undefined ? otherwise : `pace ${pace}`}${played(tempo, heard, endingTempo)}`;
  const fallback = voice.voices[language];
  const uses: string[] = [];
  let elsewhere = fallback.id === voiceId;
  if (recorded(fallback.id, shared)) uses.push(`voice.voices.${language} "${fallback.name}" (${own(fallback.pace, fallback.tempo, undefined, fallback.pace, fallback.endingTempo ?? fallback.tempo)})`);
  for (const persona of voice.personas ?? []) {
    const entry = persona.voices[language];
    if (entry === undefined) continue;
    const id = entry.id ?? fallback.id;
    const settings: TakeSettings = {
      stability: entry.stability ?? voice.stability,
      similarityBoost: entry.similarityBoost ?? voice.similarityBoost,
      ...(entry.style !== undefined ? {style: entry.style} : {}),
      ...(entry.speed !== undefined ? {speed: entry.speed} : {}),
    };
    elsewhere ||= id === voiceId;
    if (!recorded(id, settings)) continue;
    const where = `persona "${persona.id}", voices.${language}`;
    // Without an id, the persona's voice is played at the default voice's tempo unless it has one of its own.
    const tempo = entry.id !== undefined ? entry.tempo : (entry.tempo ?? fallback.tempo);
    // Its ending as `narratorFor` plays it: its own, or its own tempo, or without an id the default voice's.
    const endingTempo = entry.endingTempo ?? (entry.id !== undefined || entry.tempo !== undefined ? tempo : (fallback.endingTempo ?? fallback.tempo));
    if (entry.id !== undefined) uses.push(`${where} (${own(entry.pace, tempo, undefined, entry.pace, endingTempo)})`);
    else if (sameSettings(settings, shared)) uses.push(`${where}, which follows voice.voices.${language}${played(tempo, fallback.pace, endingTempo)}`);
    else uses.push(`${where}, the default voice with settings of its own (${own(entry.pace, tempo, `no pace of its own, so voice.voices.${language}'s ${fallback.pace ?? 1}`, entry.pace ?? fallback.pace, endingTempo)})`);
  }
  return {uses, elsewhere};
}

const round = (value: number, digits: number): string => value.toFixed(digits);

/** The measured paces in words, with where each voice is used now and what to write: for `yts pace`. */
export function describePaces(measured: readonly MeasuredPace[], config: Config, cacheDir: string): string[] {
  if (measured.length === 0) {
    return [`No recorded takes in ${cacheDir} to measure. A pace is measured from the takes of earlier voice-overs; it costs nothing, but there have to be some.`];
  }
  const lines = [`Paces measured from the takes in ${cacheDir} (free: read from disk, nothing is sent or written).`];
  for (const found of measured) {
    const info = LANGUAGE_INFO[found.language];
    const settings = Object.entries(found.settings)
      .map(([key, value]) => `${key} ${value}`)
      .join(', ');
    lines.push(
      `${found.language}  ${found.voiceId}  ${found.modelId}, ${settings}: ${found.takes} take${found.takes === 1 ? '' : 's'}, ` +
        `${found.characters} characters in ${round(found.seconds, 1)} s of speech, ${round(found.charsPerSecond, 1)} a second against the ${info.name} rate of ${info.charsPerSecond}: pace ${round(found.pace, 2)}`,
    );
    const {uses, elsewhere} = usesOf(config, found);
    lines.push(
      uses.length > 0
        ? `    used in config/channel.json as ${uses.join('; ')}`
        : elsewhere
          ? '    not used in config/channel.json with this model and these settings: the takes are from before they changed'
          : '    not used in config/channel.json',
    );
  }
  lines.push(
    'To have scripts for a voice budgeted and estimated at its own rate, write its pace where the takes are used, in config/channel.json, such as "pace": 0.95.',
    "A persona's voice without an id takes a pace of its own when it has settings of its own; one that follows voice.voices has the pace set there.",
    'Within a few percent of 1 it changes little. One take is a rough measure; a few full narrations are a better one.',
    'Every take is recorded at speed 1, so this is the pace as recorded, whatever "tempo" a voice is played at: write it as it is. Scripts are estimated at the pace times the tempo.',
  );
  return lines;
}
