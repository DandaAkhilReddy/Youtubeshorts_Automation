/**
 * A fake Claude client and storyboard material for the script writer tests.
 *
 * Narration is built to the current length budget rather than typed in, so the
 * tests keep passing when the speaking rates in LANGUAGE_INFO are recalibrated.
 */
import {LANGUAGES, type Language} from '../../src/core/languages';
import type {Scene, Storyboard, YoutubeMeta} from '../../src/core/storyboard';
import {narrationBudget} from '../../src/llm/budget';
import type {LlmClient, LlmMessage, LlmRequest} from '../../src/llm/client';
import * as writer from '../../src/llm/generate';
import type {Config} from '../../src/pipeline/config';
import type {Topic} from '../../src/pipeline/topics';
import {testConfig} from '../pipeline/project';

export const topic: Topic = {
  id: 'load-balancing',
  title: 'Load Balancing',
  kicker: 'Scalability',
  summary: 'A load balancer spreads requests over several servers and routes around the ones that fail.',
  keyPoints: ['One server is a single point of failure.', 'A load balancer spreads requests over servers.', 'Health checks take a dead server out of rotation.'],
  visualHint: 'Users on top, a load balancer below, two servers at the bottom; requests travel down.',
  visuals: ['diagram'],
};

// The channel the tests are written for, whatever config/channel.json says today: its languages, voices and
// paces are the owner's to change, and must not change what these tests write. The `llm` block is pinned.
export const config: Config = {...testConfig(), llm: {provider: 'anthropic', model: 'claude-opus-5-5', effort: 'high'}};
// So is who narrates: no personas and no rotation. A rotation, or the weekday the tests run on, must not
// change what these tests write.
const {personas: _personas, rotation: _rotation, ...pinnedVoice} = config.voice;
config.voice = pinnedVoice;

/** The day the storyboards of these tests are for. With no rotation it changes nothing, but the writer needs one. */
export const DAY = '2026-12-07';

type GenerateInput = Parameters<typeof writer.generateStoryboard>[0];
type AddInput = Parameters<typeof writer.addNarrationLanguages>[0];

/** The writer's entry points for tests that are not about who narrates: every storyboard is written for DAY. */
export const generateStoryboard = (input: Omit<GenerateInput, 'day'>) => writer.generateStoryboard({...input, day: DAY});
export const addNarrationLanguages = (input: Omit<AddInput, 'day'>) => writer.addNarrationLanguages({...input, day: DAY});

const SCENE_IDS = ['problem', 'spread', 'failure', 'takeaway'] as const;
const CUES = ['one', 'two', 'three', 'four'] as const;

/** Words that carry no digits and enough native script to count as that language. */
const FILLER: Record<Language, string> = {
  en: 'request moves on to the next server and waits there for a moment while the others keep working',
  hi: 'request अगले server पर जाती है और वहाँ थोड़ी देर रुकती है जबकि बाक़ी काम करते रहते हैं',
  te: 'request తర్వాతి server కి వెళ్తుంది అక్కడ కొంచెం సేపు ఆగుతుంది మిగతావి పని చేస్తూనే ఉంటాయి',
};

/** At most `length` code points of filler, cut at a word boundary. */
function filler(language: Language, length: number): string {
  const words = FILLER[language].split(' ');
  const out: string[] = [];
  let size = 0;
  for (let i = 0; ; i++) {
    const word = words[i % words.length]!;
    const added = Array.from(word).length + (out.length > 0 ? 1 : 0);
    if (size + added > length && out.length > 0) break;
    out.push(word);
    size += added;
  }
  return out.join(' ');
}

/** One scene's narration: every cue in order, each followed by a few seconds of speech. */
export function narration(language: Language, cues: readonly string[] = CUES, scale = 1): string {
  const perCue = (narrationBudget(language, SCENE_IDS.length).target * scale) / (SCENE_IDS.length * CUES.length);
  return `${cues.map((cue) => `{${cue}}${filler(language, perCue - 2)}`).join('. ')}.`;
}

/**
 * One scene's narration with a cue marker on another word, as a sentence that puts its verb last can put it: on
 * the last word of its own sentence ('later'), or on the second word of the sentence before, just after the
 * marker there ('earlier', so not for the first cue). The spoken words stay exactly the same; only the moment
 * its step fires changes.
 */
export function narrationWithMovedCue(language: Language, cue: (typeof CUES)[number], move: 'earlier' | 'later'): string {
  const marker = `{${cue}}`;
  const sentences = narration(language)
    .split('. ')
    .map((sentence) => sentence.split(' '));
  const at = sentences.findIndex((words) => words[0]!.startsWith(marker));
  sentences[at]![0] = sentences[at]![0]!.slice(marker.length);
  const [to, word] = move === 'later' ? [at, sentences[at]!.length - 1] : [at - 1, 1];
  sentences[to]![word] = `${marker}${sentences[to]![word]}`;
  return sentences.map((words) => words.join(' ')).join('. ');
}

const visual: Scene['visual'] = {
  type: 'diagram',
  rows: [['users'], ['lb'], ['s1', 's2']],
  nodes: [
    {id: 'users', kind: 'user', label: 'Users'},
    {id: 'lb', kind: 'loadbalancer', label: 'Load Balancer'},
    {id: 's1', kind: 'server', label: 'Server 1'},
    {id: 's2', kind: 'server', label: 'Server 2'},
  ],
  edges: [
    {from: 'users', to: 'lb'},
    {from: 'lb', to: 's1'},
    {from: 'lb', to: 's2'},
  ],
  steps: [
    {at: 'one', do: 'pulse', ids: ['lb']},
    {at: 'two', do: 'send', path: ['users', 'lb', 's1']},
    {at: 'three', do: 'highlight', ids: ['s2'], color: 'green'},
    {at: 'four', do: 'send', path: ['users', 'lb', 's2'], outcome: 'ok'},
  ],
};

export const youtube: Record<Language, YoutubeMeta> = {
  en: {
    title: 'One server died and nobody noticed | Load Balancing',
    description: 'How a load balancer spreads requests and routes around a dead server.\n\nOne concept a day.',
    tags: ['load balancing', 'system design'],
    hashtags: ['#systemdesign', '#loadbalancing', '#backend'],
  },
  hi: {
    title: 'Server crash, phir bhi site chalu | Load Balancing in Hindi',
    description: 'Load balancer requests को servers में कैसे बाँटता है।\n\nहर दिन एक concept।',
    tags: ['load balancing', 'system design hindi'],
    hashtags: ['#systemdesign', '#loadbalancing', '#hindi'],
  },
  te: {
    title: 'Server crash ayina site aagadu | Load Balancing in Telugu',
    description: 'Load balancer requests ని servers కి ఎలా పంచుతుంది.\n\nప్రతి రోజు ఒక concept.',
    tags: ['load balancing', 'system design telugu'],
    hashtags: ['#systemdesign', '#loadbalancing', '#telugu'],
  },
};

export const HOOK = '1 server. Every user.';

/** A storyboard that passes the validator and every extra check, in the given languages. */
export function storyboard(languages: readonly Language[] = ['en']): Storyboard {
  const has = (language: Language): boolean => languages.includes(language);
  return {
    schemaVersion: 1,
    topicId: topic.id,
    title: topic.title,
    kicker: topic.kicker,
    hook: HOOK,
    scenes: SCENE_IDS.map((id) => ({
      id,
      visual: structuredClone(visual),
      narration: {
        en: narration('en'),
        ...(has('hi') ? {hi: narration('hi')} : {}),
        ...(has('te') ? {te: narration('te')} : {}),
      },
    })),
    youtube: {en: youtube.en, ...(has('hi') ? {hi: youtube.hi} : {}), ...(has('te') ? {te: youtube.te} : {})},
  };
}

/** What the model returns when asked to add a language. */
export function languagePack(language: Language, text: (sceneId: string) => string = () => narration(language)): unknown {
  return {narration: SCENE_IDS.map((sceneId) => ({sceneId, text: text(sceneId)})), youtube: youtube[language]};
}

/** What the model returns when asked to shorten a narration. */
export function narrationReply(text: (sceneId: string) => string): unknown {
  return {narration: SCENE_IDS.map((sceneId) => ({sceneId, text: text(sceneId)}))};
}

export const sceneIds: readonly string[] = SCENE_IDS;
export const allLanguages: readonly Language[] = LANGUAGES;

type Scripted = unknown | Error | {stop: NonNullable<LlmMessage['stop_reason']>; text?: string; details?: LlmMessage['stop_details']};

const isStop = (value: Scripted): value is {stop: NonNullable<LlmMessage['stop_reason']>; text?: string; details?: LlmMessage['stop_details']} =>
  typeof value === 'object' && value !== null && 'stop' in value;

/**
 * A client that answers each request with the next scripted reply.
 * A plain value is returned as JSON text; an Error is thrown; `{stop}` sets the stop reason.
 */
export function fakeClient(script: Scripted[]): {client: LlmClient; requests: LlmRequest[]} {
  const requests: LlmRequest[] = [];
  const queue = [...script];
  const client: LlmClient = {
    beta: {
      messages: {
        stream(body) {
          requests.push(body);
          return {
            async finalMessage(): Promise<LlmMessage> {
              if (queue.length === 0) throw new Error(`fake client: request ${requests.length} was not scripted`);
              const next = queue.shift();
              if (next instanceof Error) throw next;
              if (isStop(next)) {
                return {
                  stop_reason: next.stop,
                  stop_details: next.details ?? null,
                  content: next.text === undefined ? [] : [{type: 'text', text: next.text, citations: null}],
                };
              }
              const text = typeof next === 'string' ? next : JSON.stringify(next);
              return {stop_reason: 'end_turn', stop_details: null, content: [{type: 'text', text, citations: null}]};
            },
          };
        },
      },
    },
  };
  return {client, requests};
}

/** The text of a request's single user message. */
export function userText(request: LlmRequest): string {
  const content = request.messages[0]?.content;
  if (typeof content !== 'string') throw new Error('expected the request to carry one user message as a string');
  return content;
}

/** The text of a request's system prompt. */
export function systemText(request: LlmRequest): string {
  if (typeof request.system === 'string') return request.system;
  return (request.system ?? []).map((block) => block.text).join('');
}
