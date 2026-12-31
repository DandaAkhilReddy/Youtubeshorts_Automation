/**
 * record_voice.mts: one language of a story, read by your voice at ElevenLabs. record.py calls it.
 *
 *   npx tsx news/tools/record_voice.mts <story folder> <lang>          free: says what it would cost
 *   npx tsx news/tools/record_voice.mts <story folder> <lang> --go     records. SPENDS ElevenLabs credits
 *   npx tsx news/tools/record_voice.mts <story folder> <lang> --pretend   free: a trial voice, a murmur (pretend_voice.mts)
 *   ... --without-last   leaves the last scene "outro" out: its finished sentence is laid behind the voice (last_line.py). When
 *                        the whole text was recorded or sent before, that take is used all the same: nothing is paid twice
 *
 * It uses the voice code of this repository (src/tts) with the voices of news/config.json:
 *   "voices": {"en": "<voice id>"}    or, when the voice should be played a little faster or slower than it was recorded
 *                                     (0.8 to 1.25, its pitch kept): {"en": {"id": "<voice id>", "tempo": 1.05}}
 * Every other setting (model, stability, seed) comes from "voice" in config/channel.json.
 * Needs the environment variable ELEVENLABS_API_KEY, only with --go. ffmpeg has to be installed.
 *
 * NEVER PAID TWICE. A take is kept in WORK/takes under a name made of its words and voice settings; the same words are
 * played from there for nothing. Markers are not words: a marker may still be added after the recording. A request is
 * written down in WORK/takes/open/ just before it is sent, and taken away when its take is safe. When the connection or
 * the program dies in between, the take was probably made and paid: the next --go stops there and restore_take.py brings
 * the take back from ElevenLabs' history, free.
 *
 * THE TRIAL VOICE never comes near a paid one: its takes lie in WORK/takes-pretend, it is not laid over a real recording, and
 * timing.json says "pretend": true. A real recording later takes its place.
 *
 * Makes WORK/voices/<slug>/<lang>/voice.wav (48 kHz), timing.json (every word and marker with its second), script.json.
 */
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {ensureProxyAwareNode} from '../../src/bootstrap';
import {isLanguage, type Language} from '../../src/core/languages';
import {formatOf, videoLengthOf} from '../../src/core/timing';
import {loadConfig, type Config} from '../../src/pipeline/config';
import {takeCacheKey, type TtsRequest} from '../../src/tts/cache';
import {synthesize, VoiceConfigError} from '../../src/tts/elevenlabs';
import {narrate, narrationCost, narrationTakeKey, type VoiceService} from '../../src/tts/narrate';
import {pretend} from './pretend_voice.mts';
import {CONFIG, VOICES, WORK} from './where.mjs';

export const TAKES = path.join(WORK, 'takes');
const OPEN = path.join(TAKES, 'open');
/** The takes of the trial voice, apart from the ones that were paid. */
const TRIAL = path.join(WORK, 'takes-pretend');
type OwnVoice = {id: string; tempo?: number};

/** The voice of a language as news/config.json names it, or null when it is not filled in yet. */
export function voiceOf(lang: string): OwnVoice | null {
  const own = (CONFIG.voices ?? {})[lang] as string | OwnVoice | undefined;
  const voice = typeof own === 'string' ? {id: own} : own;
  return voice?.id && !/ELEVENLABS|VOICE_ID/.test(voice.id) ? voice : null;
}

/** The settings of the repository with your voice in them; nobody else's voice is ever used by mistake. */
function configFor(lang: Language, voice: OwnVoice): Config {
  const config = loadConfig();
  const {personas: _personas, rotation: _rotation, ...shared} = config.voice;
  const own = {id: voice.id, name: 'news', clone: true, ...(voice.tempo ? {tempo: voice.tempo} : {})};
  return {...config, voice: {...shared, voices: {...shared.voices, [lang]: own}}};
}

/** After these answers nothing was made, so nothing can be lost: the key or the request was refused. */
const refused = (error: unknown): boolean => {
  if (error instanceof VoiceConfigError) return true;
  const status = ((error as Error)?.cause as {statusCode?: number} | undefined)?.statusCode ?? 0;
  return status >= 400 && status < 500 && status !== 408;
};

type Story = Parameters<typeof narrate>[0]['storyboard'];
function storyOf(folder: string, withoutLast = false): {slug: string; story: Story} {
  const {persona: _persona, ...story} = JSON.parse(fs.readFileSync(path.join(folder, 'story.json'), 'utf8'));
  const slug = path.basename(path.resolve(folder));
  const scenes = withoutLast ? story.scenes.filter((s: {id: string}) => s.id !== 'outro') : story.scenes;
  return {slug, story: {...story, scenes, topicId: slug, schemaVersion: 2, format: 'short3'}};
}

export async function record(
  folder: string,
  lang: string,
  go: boolean,
  service: Partial<VoiceService> = {},
  withoutLast = false,
): Promise<void> {
  if (!isLanguage(lang))
    throw new Error(`"${lang}": the voice code of this repository knows en, hi and te (src/core/languages.ts)`);
  const voice = voiceOf(lang);
  if (!voice && go)
    throw new Error(`voices.${lang} in news/config.json is not filled in: the id of your voice at ElevenLabs`);
  const config = configFor(lang, voice ?? {id: 'none'});
  let {slug, story} = storyOf(folder);
  // The whole text was sent and never arrived: that take is brought back, not left behind for a shorter one.
  const sent = fs.existsSync(path.join(OPEN, `${narrationTakeKey(story, lang, config)}.json`));
  if (withoutLast && !sent && !narrationCost(story, lang, config, TAKES).recorded)
    ({story} = storyOf(folder, true));
  const key = narrationTakeKey(story, lang, config)!;
  const cost = narrationCost(story, lang, config, TAKES);
  const free = cost.recorded
    ? 'recorded already: free'
    : `new: up to ${cost.characters} credits (one a character; some plans pay about half)`;
  console.log(
    `${slug} ${lang}: ${cost.characters} characters, take ${key}, ${free}${voice ? '' : `; voices.${lang} in news/config.json is not filled in yet`}`,
  );
  if (!go) return;

  const open = path.join(OPEN, `${key}.json`);
  if (!cost.recorded && fs.existsSync(open)) {
    throw new Error(
      `this text was sent before and its take never arrived: it is probably paid. Bring it back first: python3 news/tools/restore_take.py ${key}`,
    );
  }
  const send = service.synthesize ?? synthesize;
  const carefully: VoiceService['synthesize'] = async (request: TtsRequest, cache: string) => {
    fs.mkdirSync(OPEN, {recursive: true});
    fs.writeFileSync(path.join(OPEN, `${takeCacheKey(request)}.json`), JSON.stringify(request, null, 2));
    try {
      const take = await send(request, cache);
      fs.rmSync(open, {force: true});
      return take;
    } catch (error) {
      if (refused(error)) fs.rmSync(open, {force: true});
      throw error;
    }
  };
  await lay(story, lang, config, slug, key, {cacheDir: TAKES, service: {...service, synthesize: carefully}});
}

/** The trial voice of one language: free, and never over a real recording. */
export async function recordPretend(folder: string, lang: string, withoutLast = false): Promise<void> {
  if (!isLanguage(lang)) throw new Error(`"${lang}": the voice code of this repository knows en, hi and te`);
  const {slug, story} = storyOf(folder, withoutLast);
  const there = path.join(VOICES, slug, lang, 'timing.json');
  if (fs.existsSync(there) && !JSON.parse(fs.readFileSync(there, 'utf8')).pretend)
    throw new Error(`${path.dirname(there)} holds a real recording: the trial voice is not laid over it`);
  const config = configFor(lang, {id: 'pretend'});
  const key = narrationTakeKey(story, lang, config)!;
  await lay(story, lang, config, slug, key, {cacheDir: TRIAL, service: pretend}, true);
}

/** The take on the timeline of the film: voice.wav, timing.json and script.json in WORK/voices/<slug>/<lang>/. */
async function lay(
  story: Story,
  lang: Language,
  config: Config,
  slug: string,
  key: string,
  from: {cacheDir: string; service: Partial<VoiceService>},
  trial = false,
): Promise<void> {
  const dir = path.join(VOICES, slug, lang);
  fs.mkdirSync(dir, {recursive: true});
  const n = await narrate({
    storyboard: story,
    language: lang,
    config,
    outputFile: path.join(dir, 'voice.wav'),
    tempoCacheDir: path.join(WORK, 'takes-tempo'),
    ...from,
  });
  const length = videoLengthOf(n.timing, formatOf(story));
  const timing = {
    topic: slug,
    lang,
    takeKey: key,
    ...(trial ? {pretend: true} : {}),
    frames: length.frames,
    seconds: length.seconds,
    stats: n.stats,
    timing: n.timing,
  };
  fs.writeFileSync(path.join(dir, 'timing.json'), JSON.stringify(timing, null, 1));
  fs.writeFileSync(path.join(dir, 'script.json'), JSON.stringify(story, null, 1));
  const paid = trial
    ? 'a trial voice (a murmur, no speech), free'
    : n.stats.cached
      ? 'from the kept takes, 0 credits'
      : `${n.stats.creditsCharged ?? '?'} credits`;
  console.log(`${slug} ${lang}: ${paid}; ${n.stats.rawSpeechSeconds.toFixed(1)} s of voice`);
  // The older films of this repository hold their last picture up to 150 s; here pauses.py cuts the end, so that note is not true.
  for (const w of n.warnings) if (!w.includes('holds on its last picture')) console.log(`  note: ${w}`);
}

if (process.argv[1] && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const all = process.argv.slice(2);
  const withoutLast = all.includes('--without-last');
  const [folder, lang, go] = all.filter((x) => x !== '--without-last');
  if (!folder || !lang || (go !== undefined && go !== '--go' && go !== '--pretend')) {
    console.error('npx tsx news/tools/record_voice.mts <story folder> <lang> [--go | --pretend] [--without-last]');
    process.exit(2);
  }
  ensureProxyAwareNode();
  const done =
    go === '--pretend'
      ? recordPretend(folder, lang, withoutLast)
      : record(folder, lang, go === '--go', {}, withoutLast);
  done.catch((error: Error) => {
    console.error(`NOT RECORDED: ${error.message}`);
    process.exit(1);
  });
}
