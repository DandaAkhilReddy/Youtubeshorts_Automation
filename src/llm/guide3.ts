/**
 * The guide to the storyboard of a 3-minute Short (schemaVersion 2, content/shorts3), for whoever writes one by
 * hand: the writer of its narration and the author of its pictures. docs/STORYBOARD_GUIDE_3MIN.md is this text,
 * written by `npm run guide`; tests/llm/guide3.test.ts fails while that file is stale.
 *
 * It is a chapter of its own, not a part of `storyboardGuide()`: that text is also the prompt the 59-second
 * storyboards are written from, and stays as it is. Everything a version 2 storyboard shares with version 1 (cue
 * markers, the four pictures, the layout rules, the language rules, the YouTube text) is said there and only
 * pointed at here. The template it gives is the owner's of 14 December 2026, with the delivery of 15 December (the
 * voice's delivery tags, the ending heard as recorded, and "Watch the next video"), and video 1 remade on it
 * (tests/fixtures/shorts3/the-template.json) is its model, quoted scene by scene, its tags and all. The numbers come
 * from the template's rules and the schemas, so they cannot drift from them.
 */
import {z} from 'zod';
import type {SpokenBrand} from '../core/brand';
import {FORMATS} from '../core/format';
import {LANGUAGE_INFO} from '../core/languages';
import {DELIVERY_TAGS, DELIVERY_TAG_NAMES, codePointLength, parseNarration, tagPauses} from '../core/narration';
import {
  HARDWARE_KINDS,
  PHOTO_AMBIENTS,
  PHOTO_MOTIONS,
  PHOTO_STRENGTHS,
  SCENE_ROLES,
  photoSchema,
  VISUAL_V2_TYPES,
  agendaVisualSchema,
  codeVisualSchema,
  BIG_WORD_CHARS,
  NODE_ART,
  countStepSchema,
  partSchema,
  recapVisualSchema,
  storyboardV2Schema,
  zoomStepSchema,
  type SceneRole,
  type SceneV2,
} from '../core/storyboard';
import {ESTIMATED_PAUSE_S, endingPace, pacingAt, playedPace, teachingPace, type Pacing} from '../core/timing';
import {SHORT3_RULES, TAG_RULES, dayLine, narrationCharsAt, outroClose, outroLine, outroNext, takeSpread} from '../core/validate';
import {SUMMARY_LINES_MOST} from '../core/written';
import {DRIFT_ROLL, FG_EXTRA, MAX_CLIP_UPSCALE, MAX_UPSCALE, MIN_CLIP_WIDTH, STRENGTH_ZOOM} from '../core/photo';
import {QUESTION_SIZE, SUMMARY_LINE_SIZE} from '../video/chrome/caseNote';
import {CASE_TEXT_LEAST} from '../video/lint';
import {CAMERA} from '../video/scenes/diagram/camera';
import {CARGO_RADIUS} from '../video/scenes/diagram/layout';
import {TYPE} from '../video/theme';

type Json = Record<string, unknown>;
/** What each art of a node draws, as the guide says it. */
const ART_NAMES: Readonly<Record<(typeof NODE_ART)[number], string>> = {plug: 'a power plug', usbc: 'a USB-C plug', barrel: 'a round barrel plug', wide: 'a wide, flat plug of an old phone', shop: 'a shop front'};
const json = (schema: z.ZodType): Json => z.toJSONSchema(schema) as Json;
const props = (node: Json): Record<string, Json> => node.properties as Record<string, Json>;
const itemOf = (node: Json): Json => node.items as Json;
const num = (value: unknown, what: string): number => {
  if (typeof value !== 'number') throw new Error(`The 3-minute guide expected a number for ${what}`);
  return value;
};

/**
 * The voice the 3-minute budget is written for, as config/channel.json has the channel's English voice: it speaks at
 * 0.98 of the language's rate as recorded (`pace`, as `yts pace` measured it on 20 December 2026, over 31 takes; 0.94
 * on 15 December, over 19), is played five percent faster while it teaches (`tempo`), its pitch kept, and plays its
 * ending, the next scene and the outro, as it was recorded (`endingTempo`): the owner's "voice D". Its 3-minute Shorts
 * still play 1 to 6% shorter than the estimate at that pace says (`SHORT3_RULES.takes`), which the budget holds.
 */
export const GUIDE3_VOICE = {pace: 0.98, tempo: 1.05, endingTempo: 1} as const;

/** The pace the 3-minute budget is written for: that voice as it is heard while it teaches, its pace times its tempo (1.029). */
export const GUIDE3_PACE = playedPace(GUIDE3_VOICE.pace, GUIDE3_VOICE.tempo);

/** How that voice is heard, scene by scene: at `GUIDE3_PACE` while it teaches, and in the ending at its pace as recorded (0.98). */
export const GUIDE3_PACING: Pacing = pacingAt(GUIDE3_PACE, GUIDE3_VOICE.tempo, GUIDE3_VOICE.endingTempo);

/**
 * The hook of video 1 remade (tests/fixtures/shorts3/the-template.json): the question built on its words, a step on
 * "Want" and the turn on "Here's".
 */
export const GUIDE3_HOOK: SceneV2 = {
  id: 'hook',
  role: 'hook',
  visual: {
    type: 'diagram',
    rows: [['you'], ['chat'], ['github', 'db', 'files']],
    nodes: [
      {id: 'you', kind: 'user', label: 'You'},
      {id: 'chat', kind: 'client', label: 'Chat App', sub: 'model inside'},
      {id: 'github', kind: 'cloud', label: 'GitHub', color: 'violet'},
      {id: 'db', kind: 'database', label: 'Orders DB', sub: 'order 42'},
      {id: 'files', kind: 'storage', label: 'Files'},
    ],
    edges: [
      {from: 'you', to: 'chat', both: true},
      {from: 'chat', to: 'db', dashed: true},
    ],
    steps: [
      {at: 'can', do: 'show', ids: ['chat']},
      {at: 'writes', do: 'show', ids: ['you', 'you>chat']},
      {at: 'writes', do: 'send', path: ['chat', 'you'], label: 'words', color: 'amber'},
      {at: 'find', do: 'show', ids: ['db']},
      {at: 'db', do: 'show', ids: ['chat>db']},
      {at: 'db', do: 'send', path: ['chat', 'db'], label: 'order 42?', color: 'amber', outcome: 'fail'},
      {at: 'want', do: 'pulse', ids: ['chat>db']},
      {at: 'here', do: 'dim', ids: ['you', 'db', 'you>chat', 'chat>db']},
      {at: 'here', do: 'highlight', ids: ['chat'], color: 'cyan'},
    ],
    build: true,
  },
  narration: {en: "[curious] {can}Can an AI that only {writes}writes words {find}find a real order in a {db}real database? [pause] {want}Want to know how? {here}Here's how."},
};

/** The recap of video 1 remade: the story's picture, carried over from the why scene, with the running example sent along the whole path once. */
export const GUIDE3_RECAP: SceneV2 = {
  id: 'recap',
  role: 'recap',
  visual: {
    type: 'diagram',
    rows: [['you'], ['chat'], ['server'], ['db']],
    nodes: [
      {id: 'you', kind: 'user', label: 'You'},
      {id: 'chat', kind: 'client', label: 'Chat App', sub: 'model inside'},
      {id: 'server', kind: 'mcp', label: 'MCP Server'},
      {id: 'db', kind: 'database', label: 'Orders DB', sub: 'order 42'},
    ],
    edges: [
      {from: 'you', to: 'chat', both: true},
      {from: 'chat', to: 'server', both: true},
      {from: 'server', to: 'db', both: true},
    ],
    steps: [
      {at: 'wrote', do: 'clear'},
      {at: 'wrote', do: 'pulse', ids: ['chat']},
      {at: 'carried', do: 'send', path: ['chat', 'server'], label: 'find_order 42', color: 'amber'},
      {at: 'found', do: 'send', path: ['server', 'db'], color: 'amber'},
      {at: 'once', do: 'send', path: ['db', 'server', 'chat'], label: 'shipped', color: 'amber', outcome: 'ok'},
      {at: 'every', do: 'highlight', ids: ['chat>server'], color: 'cyan'},
      {at: 'mcp', do: 'note', text: 'MCP: one shared plug', color: 'cyan'},
    ],
  },
  narration: {en: '[calm] {wrote}It wrote one short request. {carried}Your app carried it to a server, {found}and the server found the order. {once}One server per system, built once, {every}for every app. {mcp}That shared plug is MCP.'},
};

/**
 * The cards of an agenda, as the storyboards made before the template of 14 December 2026 have them as their second
 * scene. A series refuses an agenda in a new narration: this is how to read an older storyboard, not how to write one.
 */
export const GUIDE3_AGENDA: SceneV2 = {
  id: 'agenda',
  role: 'agenda',
  visual: {
    type: 'agenda',
    cards: [
      {part: 'one', at: 'one', tag: 'under load'},
      {part: 'share', at: 'two', tag: 'between copies'},
      {part: 'health', at: 'three', tag: 'health checks', tagAt: 'sick'},
    ],
    sweep: 'all',
  },
  narration: {en: '{one}One server breaks under load. {two}A balancer shares it {three}between copies, and {sick}skips a sick one. {all}Watch each happen.'},
};

/** A panel of code that is written in and then read line by line. */
export const GUIDE3_CODE: SceneV2 = {
  id: 'share-config',
  role: 'teach',
  part: 'share',
  visual: {
    type: 'code',
    title: 'nginx.conf',
    lines: ['upstream app {', '  server app1:8080;', '  server app2:8080;', '}', 'server {', '  proxy_pass http://app;', '}'],
    steps: [
      {at: 'conf', do: 'show', lines: [1, 4]},
      {at: 'block', do: 'mark', lines: [1]},
      {at: 'a', do: 'show', lines: [2]},
      {at: 'b', do: 'show', lines: [3]},
      {at: 'pass', do: 'show', lines: [5, 7]},
      {at: 'sends', do: 'show', lines: [6]},
      {at: 'sends', do: 'mark', lines: [6]},
      {at: 'turn', do: 'mark', lines: [2, 3]},
      {at: 'rr', do: 'note', text: 'Round robin: take turns'},
    ],
  },
  narration: {en: '{conf}Here is the whole balancer config. {block}A block called app {a}lists copy one {b}and copy two. {pass}Then a single rule {sends}passes every request to that block. {turn}By default it just takes turns. {rr}That is round robin.'},
};

/** A diagram that is built as it is explained, with a number that counts. */
export const GUIDE3_DIAGRAM: SceneV2 = {
  id: 'one-breaks',
  role: 'teach',
  part: 'one',
  visual: {
    type: 'diagram',
    rows: [['users'], ['app']],
    nodes: [
      {id: 'users', kind: 'user', label: 'Users'},
      {id: 'app', kind: 'server', label: 'Your app'},
    ],
    edges: [{from: 'users', to: 'app', both: true}],
    steps: [
      {at: 'then', do: 'pulse', ids: ['users']},
      {at: 'viral', do: 'count', id: 'app', from: 100, to: 10000, unit: '/s', color: 'amber'},
      {at: 'flood', do: 'send', path: ['users', 'app'], count: 3},
      {at: 'cpu', do: 'badge', id: 'app', text: 'CPU 100%', color: 'red'},
      {at: 'slow', do: 'send', path: ['users', 'app'], outcome: 'fail'},
      {at: 'down', do: 'fail', ids: ['app']},
      {at: 'error', do: 'note', text: 'One server, one point of failure', color: 'red'},
    ],
  },
  narration: {en: '{then}Then a post goes {viral}viral. Ten thousand requests {flood}arrive in one minute. The {cpu}CPU hits one hundred percent, pages {slow}time out, and then the machine {down}goes down. Every user gets an {error}error.'},
};

/**
 * A diagram of the hardware a request crosses: a radio link and a fiber, a locked message, a padlock stamped by the
 * box that locks it, a stopwatch whose reading counts on its second line, and a box drawn again as what is inside it.
 */
export const GUIDE3_HARDWARE: SceneV2 = {
  id: 'trip',
  role: 'teach',
  part: 'trip',
  visual: {
    type: 'diagram',
    rows: [['phone', 'watch'], ['tower'], ['dc']],
    nodes: [
      {id: 'phone', kind: 'mobile', label: 'Phone'},
      {id: 'watch', kind: 'stopwatch', label: 'Clock', sub: '0.00 s'},
      {id: 'tower', kind: 'tower', label: 'Cell Tower'},
      {id: 'dc', kind: 'datacenter', label: 'Data Center'},
    ],
    edges: [
      {from: 'phone', to: 'tower', medium: 'radio'},
      {from: 'tower', to: 'dc', medium: 'fiber'},
    ],
    steps: [
      {at: '@start', do: 'show', ids: ['phone', 'watch']},
      {at: '@start', do: 'count', id: 'watch', from: 0, to: 0, decimals: 2, unit: ' s', where: 'sub', turn: 2},
      {at: 'locks', do: 'stamp', id: 'phone', stamp: 'locked'},
      {at: 'radio', do: 'send', path: ['phone', 'tower'], label: 'order 42?', color: 'amber', lock: true},
      {at: 'light', do: 'send', path: ['tower', 'dc'], color: 'amber', lock: true},
      {at: 'arrives', do: 'count', id: 'watch', from: 0, to: 0.03, decimals: 2, unit: ' s', where: 'sub', turn: 2, color: 'amber'},
      {at: 'chips', do: 'set', id: 'dc', kind: 'gpu', label: 'Model'},
      {at: 'math', do: 'highlight', ids: ['dc'], color: 'violet'},
    ],
  },
  narration: {en: 'Your phone {locks}locks the question, sends it {radio}as radio waves, then {light}as light in glass, and it {arrives}arrives in thirty milliseconds. Inside the building, {chips}chips {math}do the math.'},
};

/**
 * What the narration of the channel's 3-minute Shorts says the same way in every video, as config/channel.json has it
 * (`brand.spokenName`, `brand.hookLine`, `brand.subscribeLine`, `brand.outroAsk`): the lines the guide asks for.
 * tests/llm/guide3.test.ts fails when the config says otherwise.
 */
export const GUIDE3_CHANNEL = {
  spokenName: 'Akhil Reddy Danda',
  hookLine: "Want to know how? Here's how.",
  subscribeLine: 'If this is helping, tap subscribe.',
  outroAsk: 'Want to know?',
} as const satisfies Required<SpokenBrand>;

/**
 * Video 1 remade on the template (tests/fixtures/shorts3/the-template.json), scene by scene: what each scene does and
 * what it says, with its cue markers left out and its delivery tags in, as the voice is sent it (`request` in
 * src/core/narration.ts). tests/llm/guide3.test.ts holds every line to the storyboard.
 */
export const GUIDE3_FLOW: ReadonlyArray<{id: string; role: SceneRole; does: string; says: string}> = [
  {id: 'hook', role: 'hook', does: 'The question, then the hook line', says: "[curious] Can an AI that only writes words find a real order in a real database? [pause] Want to know how? Here's how."},
  {id: 'model', role: 'teach', does: 'The limit, in plain words, with a gloss for the first new word', says: 'Inside every AI chat app is a model, the AI that writes the replies. It reads and writes text.'},
  {id: 'shop', role: 'teach', does: 'The running example, anchored once: who, what, one concrete value', says: "Say you run an online shop. Its orders sit in a database, like order number forty two. The model can't reach them."},
  {id: 'connector', role: 'teach', does: 'The obvious way: the fix a person would try first', says: 'So someone writes a connector, custom code from this app to this database. Your files, and your code on GitHub, need two more.'},
  {id: 'pileup', role: 'teach', does: 'What it costs, counted on the board', says: 'Now add a second AI app, one that helps you write code. It needs three connectors of its own. Two apps, three systems: six connectors.'},
  {id: 'fix', role: 'teach', does: 'The turn: a question in the viewer\'s words, and one everyday comparison', says: '[curious] So how do you stop rewriting the same code? Phones had all kinds of chargers, until USB-C gave them one shared plug.'},
  {id: 'server', role: 'teach', does: 'The fix, shown before it is named', says: 'AI apps got the same idea. One small program sits next to your database: a server. Every AI app plugs into it the same way.'},
  {id: 'ask', role: 'subscribe', does: 'The subscribe line, right after the first payoff', says: 'If this is helping, tap subscribe.'},
  {id: 'three', role: 'teach', does: 'The fix at full size', says: 'Do the same for your files and for your code on GitHub. Three servers, each built once, for every app.'},
  {id: 'name', role: 'teach', does: 'Its name, with a gloss, and the comparison once more', says: 'That shared way of plugging in is called a protocol, a set of rules. [pause] This one is MCP, the Model Context Protocol: a USB-C port for AI apps.'},
  {id: 'swap', role: 'teach', does: 'Why it matters', says: 'Its rules are public and free, so any AI app can use them. Anyone can build a server for them, in any language. Switch to another app, and the same servers still work.'},
  {id: 'rehook', role: 'teach', does: 'The re-hook: the hook\'s limit said again, and a new question', says: 'But the model only writes words. [curious] So how does it get your order? The server offers tools: actions the model can ask for by name, like find order.'},
  {id: 'list', role: 'teach', does: 'Follow the example: one hop per sentence', says: 'First, your app asks the server which tools it has. Back comes a short description of each one, in plain words the model can read.'},
  {id: 'tool', role: 'teach', does: 'One step closer: the panel of code', says: "Here's one, called find order. Its description tells the model when to use it. Its input is an order number, like forty two. This shape is its input schema, and the model has to follow it."},
  {id: 'request', role: 'teach', does: 'The worked example: the value travels the picture', says: "Now you ask: where is order forty two? The model reads the tool list and writes one short request: find order, forty two. It is a few lines of JSON: the tool's name and its input. It runs nothing. It only writes."},
  {id: 'consent', role: 'teach', does: 'The next hop', says: 'Your app should check with you first, since a tool can change real things. You say yes, and the app sends the request to the server that has the tool.'},
  {id: 'answer', role: 'teach', does: 'The payoff, in words anyone understands', says: "The server runs find order and looks the order up in the shop's database. Its status there says shipped. It sends back the result, as a few lines of JSON too. And your AI tells you: [pause] order forty two shipped yesterday."},
  {id: 'why', role: 'why', does: 'The hook, asked back', says: '[curious] So how did an AI that only writes words find a real order?'},
  {id: 'recap', role: 'recap', does: 'The answer, in plain sentences, with no numbers', says: '[calm] It wrote one short request. Your app carried it to a server, and the server found the order. One server per system, built once, for every app. That shared plug is MCP.'},
  {id: 'next', role: 'next', does: 'What the example just did, the twist, and the open question', says: '[thoughtful] Order forty two came back in seconds. [pause] But where did those seconds go? [long pause]'},
  {id: 'outro', role: 'outro', does: 'The ask, the next video, then subscribe', says: "[curious] Want to know? [pause] Watch the next video: where the seconds go. [warmly] Subscribe to Akhil Reddy Danda so you don't miss it."},
];

/**
 * The beats of the story, in order (the template, section 4.3): what each does, how many scenes of which role it takes,
 * and the scenes of video 1 remade that play it, every scene in one beat. The guide times them by video 1's estimate.
 */
export const GUIDE3_BEATS: ReadonlyArray<{beat: string; scenes: string; does: string; ids: readonly string[]}> = [
  {beat: 'Hook', scenes: '`hook`', does: 'The question and the hook line', ids: ['hook']},
  {beat: 'Start', scenes: '1 or 2 `teach`', does: 'The limit in plain words, and the running example, anchored once', ids: ['model', 'shop']},
  {beat: 'The obvious way', scenes: '2 `teach`', does: 'The first try, then its cost on the board. Bridges: "So ...", "Now add ..."', ids: ['connector', 'pileup']},
  {beat: 'The turn', scenes: '1 or 2 `teach`', does: 'A question, one everyday comparison, the fix shown, then named in a word', ids: ['fix', 'server']},
  {beat: 'Subscribe', scenes: '`subscribe`', does: "The channel's line, word for word", ids: ['ask']},
  {beat: 'Name it', scenes: '2 or 3 `teach`', does: 'The fix at full size, its name with a gloss, why it matters', ids: ['three', 'name', 'swap']},
  {beat: 'Re-hook', scenes: '1 `teach`', does: "The hook's limit said again, and a new question", ids: ['rehook']},
  {beat: 'Follow the example', scenes: '4 or 5 `teach`', does: 'One hop per sentence; the value travels in the picture', ids: ['list', 'tool', 'request', 'consent']},
  {beat: 'Payoff', scenes: '1 `teach`', does: 'The example completes, in words anyone understands', ids: ['answer']},
  {beat: 'Why', scenes: '`why`', does: 'The hook, asked back', ids: ['why']},
  {beat: 'Recap', scenes: '`recap`', does: 'The answer, in three or four sentences with no numbers, while the path replays', ids: ['recap']},
  {beat: 'Next', scenes: '`next`', does: 'What the example just did, the twist, a short question', ids: ['next']},
  {beat: 'Outro', scenes: '`outro`', does: 'The ask, the next video, then subscribe', ids: ['outro']},
];

/**
 * The fewest characters of a hook, by the template: a question of twelve words and the hook line. It is advice, which
 * `validate` does not check; the most is `SHORT3_RULES.series.hookSeconds` at the voice's pace.
 */
export const GUIDE3_HOOK_MIN_CHARS = 95;
/** When the subscribe line is best started, inside the window `validate` holds it to: right after the first payoff. */
export const GUIDE3_SUBSCRIBE_AIM = {min: 50, max: 60} as const;

/**
 * The topics the outro's line can name after "Watch the next video:", the next lesson's title among them, and stay
 * inside the window `validate` holds it to at a voice's rate, in characters as it says them: from the fewest, as the
 * outro's time is said to a tenth of a second, to the most that fit it, or the most `validate` takes if that is fewer
 * (`SHORT3_RULES.series.outroTopicChars`).
 */
export function outroTopics(rate: number): {least: number; most: number} {
  const {outroSeconds, outroTopicChars} = SHORT3_RULES.series;
  const without = Array.from(outroLine(GUIDE3_CHANNEL, outroNext(''))).length;
  return {least: Math.ceil((outroSeconds.min - 0.05) * rate) - without, most: Math.min(outroTopicChars, Math.floor((outroSeconds.max + 0.05) * rate) - without)};
}

/** The lines of the series every video has in its place, by the role of the scene that says them: video 1's, with their tags. */
export const GUIDE3_SERIES = Object.fromEntries(
  (['hook', 'subscribe', 'why', 'recap', 'next', 'outro'] as const).map((role) => [role, GUIDE3_FLOW.find((scene) => scene.role === role)!.says]),
) as Record<'hook' | 'subscribe' | 'why' | 'recap' | 'next' | 'outro', string>;

/** What a line of video 1 says, its tags left out: what is spoken, and counted. */
const spokenOf = (says: string): string => parseNarration(says).text;

/**
 * The standard ending of the series, the next scene and the outro, as the guide gives it to fill in (section 8.7): the
 * cliffhanger read thoughtfully, a pause before the open question and a long one after it, then the outro, curious,
 * with a pause after the ask, and the close said warmly. What a writer fills in is in angle brackets, apart from the
 * tags in square ones.
 */
export const GUIDE3_ENDING = `[thoughtful] <the cliffhanger>. [pause] <the open question>? [long pause] [curious] ${GUIDE3_CHANNEL.outroAsk} [pause] ${outroNext('<the next topic>')} [warmly] ${outroClose(GUIDE3_CHANNEL.spokenName)}`;

const block = (value: unknown): string => ['```json', JSON.stringify(value, null, 2), '```'].join('\n');
const clock = (seconds: number): string => `${Math.floor(seconds / 60)}:${String(Math.round(seconds % 60)).padStart(2, '0')}`;
const tenths = (seconds: number): string => `${Math.floor(seconds / 60)}:${(seconds % 60).toFixed(1).padStart(4, '0')}`;
/** A time as a player shows it, in whole seconds gone by, of the time to a tenth as the guide gives it: 7.7 s is 0:07, 42.0 s is 0:42. */
const shown = (seconds: number): string => clock(Math.floor(Math.round(seconds * 10) / 10));

/** The beats of video 1, each with when it starts and ends by video 1's estimate, and its scenes. */
function video1Beats(pacing: Pacing): Array<(typeof GUIDE3_BEATS)[number] & {start: number; end: number}> {
  const {scenes} = video1Estimate(pacing);
  const at = (id: string): {start: number; end: number} => scenes[GUIDE3_FLOW.findIndex((scene) => scene.id === id)]!;
  return GUIDE3_BEATS.map((beat) => ({...beat, start: at(beat.ids[0]!).start, end: at(beat.ids.at(-1)!).end}));
}

/**
 * Video 1 as the budget estimates it, heard at `pacing` (src/core/timing.ts): each scene at the pace it is heard at, its
 * ending at the ending's, with the pauses of its pause tags. Its spoken characters, its length, when its subscribe line
 * and its first teaching sentence start, when its ending starts, and each scene's characters, start and end, in the
 * order of `GUIDE3_FLOW`.
 */
export function video1Estimate(pacing: Pacing): {
  characters: number;
  seconds: number;
  subscribe: number;
  firstTeach: number;
  question: number;
  ending: number;
  scenes: Array<{characters: number; start: number; end: number}>;
} {
  const format = FORMATS.short3;
  const from = GUIDE3_FLOW.findIndex((scene) => scene.role === 'next');
  const rateAt = (index: number): number => LANGUAGE_INFO.en.charsPerSecond * (index >= from ? endingPace(pacing) : teachingPace(pacing));
  // As the estimate lays a take out: the pauses before a scene's first word and after its last in the gaps, the rest in its speech.
  let cursor = 0;
  const timed = GUIDE3_FLOW.map((scene, index) => {
    const parsed = parseNarration(scene.says);
    const characters = codePointLength(parsed.text);
    const {before, within, after} = tagPauses(parsed);
    if (index > 0) cursor += before;
    const start = cursor;
    const end = start + characters / rateAt(index) + within;
    cursor = end + after + ESTIMATED_PAUSE_S;
    return {characters, start: format.leadInSeconds + start, end: format.leadInSeconds + end};
  });
  const hook = parseNarration(GUIDE3_FLOW[0]!.says);
  const question = codePointLength(hook.text.slice(0, hook.text.indexOf('?') + 1));
  return {
    characters: timed.reduce((sum, scene) => sum + scene.characters, 0),
    seconds: timed.at(-1)!.end + format.tailSeconds,
    subscribe: timed[GUIDE3_FLOW.findIndex((scene) => scene.role === 'subscribe')]!.start,
    firstTeach: timed[1]!.start,
    question: format.leadInSeconds + question / rateAt(0),
    ending: timed.at(-1)!.end - timed[from]!.start,
    scenes: timed,
  };
}

export function short3Guide(): string {
  const format = FORMATS.short3;
  if (format.length.kind !== 'fitted') throw new Error('The 3-minute guide is written for a format that fits its narration');
  const {budget, maxPlayedSeconds, subscribeStart, minSubscribeSeconds, minOutroSeconds, still} = SHORT3_RULES;
  const {hookQuestionWords, hookSeconds, writtenHookWords, whyChars, recapChars, sentenceWords, nextChars, outroSeconds, outroTopicChars, endingSeconds} = SHORT3_RULES.series;
  // Everything a viewer lives through is timed at the voice as it is heard: teaching at its tempo, the ending at the
  // ending's. The budget grows with both.
  const rate = LANGUAGE_INFO.en.charsPerSecond * GUIDE3_PACE;
  const endingHeard = endingPace(GUIDE3_PACING);
  const endingRate = LANGUAGE_INFO.en.charsPerSecond * endingHeard;
  const asRecorded = narrationCharsAt(1);
  const narrationChars = narrationCharsAt(GUIDE3_VOICE.tempo, GUIDE3_VOICE.endingTempo);
  // The outro's window bounds the series' line at the pace the voice records at, whatever its tempo.
  const recordedRate = LANGUAGE_INFO.en.charsPerSecond * GUIDE3_VOICE.pace;
  const topics = outroTopics(recordedRate);
  const pause = DELIVERY_TAGS.pause.pauseSeconds;
  const longPause = DELIVERY_TAGS['long pause'].pauseSeconds;
  const at = (seconds: number): number => Math.round((seconds * rate) / 10) * 10;
  const hookMost = Math.floor(hookSeconds * rate);
  /** The most characters of a hook with one [pause] in it, as video 1's has. */
  const hookMostPaused = Math.floor((hookSeconds - pause) * rate);
  /** The day line of day one, in English, as a hook says it, and how long it takes at the voice's pace. */
  const dayOne = dayLine(1, 'en');
  const dayOneChars = codePointLength(dayOne) + 1;
  const dayOneSeconds = dayOneChars / rate;
  const {spokenName, hookLine, subscribeLine, outroAsk} = GUIDE3_CHANNEL;
  const close = outroClose(spokenName);
  const estimate = video1Estimate(GUIDE3_PACING);
  const tags = DELIVERY_TAG_NAMES.map((name) => `\`[${name}]\``).join(', ');
  /** How the channel's English takes played against their estimate, shortest and longest. */
  const takes = takeSpread('en', GUIDE3_VOICE.pace, GUIDE3_VOICE.tempo, GUIDE3_VOICE.endingTempo);
  const measured = SHORT3_RULES.takes.en!;
  /** How many more [pause] tags fit at the top of the budget before the cap, by the take that played longest. */
  const roomAtTop = Math.floor((maxPlayedSeconds - budget.seconds.max) / takes.high / pause);
  /** The percentages the English takes played shorter than their estimate, the most and the least. */
  const shorter = {most: Math.round((1 - takes.low) * 100), least: Math.round((1 - takes.high) * 1000) / 10};
  const aim = `aim for ${clock(GUIDE3_SUBSCRIBE_AIM.min)} to ${clock(GUIDE3_SUBSCRIBE_AIM.max)}`;
  /** What a beat's scenes are held to, after what it does. */
  const held: Readonly<Record<string, string>> = {
    Hook: `: ${GUIDE3_HOOK_MIN_CHARS} to ${hookMost} characters`,
    Subscribe: `. It starts between ${clock(subscribeStart.min)} and ${clock(subscribeStart.max)}; ${aim}, right after the fix is shown`,
    Why: `: ${whyChars.min} to ${whyChars.max} characters`,
    Recap: `: ${recapChars.min} to ${recapChars.max} characters`,
    Next: `: ${nextChars.warning.min} to ${nextChars.warning.max} characters, then a [long pause]; with the outro, heard for ${endingSeconds.warning} s or more`,
    Outro: `: its words spoken for ${outroSeconds.min} to ${outroSeconds.max} s as recorded, which is how the ending is heard`,
  };
  const beats = video1Beats(GUIDE3_PACING).map(
    (beat) => `| ${beat.beat} | ${beat.scenes} | ${shown(beat.start)} to ${shown(beat.end)}: ${beat.ids.map((id) => `\`${id}\``).join(', ')} | ${beat.does}${held[beat.beat] ?? ''} |`,
  );

  const board = props(json(storyboardV2Schema));
  const part = props(json(partSchema));
  const agendaCard = props(itemOf(props(json(agendaVisualSchema)).cards!));
  const recapCard = props(itemOf(props(json(recapVisualSchema)).cards!));
  const code = props(json(codeVisualSchema));
  const count = props(json(countStepSchema));
  const zoom = props(json(zoomStepSchema));
  const max = (node: Json | undefined, key: 'maxLength' | 'maxItems' | 'minItems' | 'maximum', what: string): number => num(node?.[key], what);
  const termsMost = max(board.terms, 'maxItems', 'terms');
  const termMost = max(itemOf(board.terms!), 'maxLength', 'a term');
  const PHOTO_DIM_MOST = max(props(json(photoSchema)).dim, 'maximum', 'a photo\'s dim');
  const PHOTO_EXTENSIONS = '.jpg, .jpeg, .png or .webp';
  const CLIP_EXTENSIONS = '.mp4 or .webm';
  const list = (items: readonly string[]): string => items.map((item) => `\`${item}\``).join(', ');
  // The budget is worked out for a storyboard's own scenes: each break between them is a pause.
  const scenesLeast = max(board.scenes, 'minItems', 'scenes');
  const scenesMost = max(board.scenes, 'maxItems', 'scenes');
  const fewestScenes = narrationCharsAt(GUIDE3_VOICE.tempo, GUIDE3_VOICE.endingTempo, scenesLeast);
  const mostScenes = narrationCharsAt(GUIDE3_VOICE.tempo, GUIDE3_VOICE.endingTempo, scenesMost);
  const perScene = Math.round(ESTIMATED_PAUSE_S * rate);
  const line = (role: keyof typeof GUIDE3_SERIES): string => `| \`${role}\` | ${GUIDE3_SERIES[role]} |`;

  return `# Storyboard guide: the 3-minute Short

This is the chapter for a storyboard of **schemaVersion 2**: a ${format.name} of ${format.length.minSeconds} to ${format.length.maxSeconds} seconds, in \`content/shorts3/<topicId>.json\`. Read \`docs/STORYBOARD_GUIDE.md\` first. Everything it says about cue markers, the pictures \`diagram\`, \`sequence\`, \`ring\` and \`log\`, their layout rules, on-screen text, language, accuracy and the YouTube text holds here too. This chapter says only what is different. A 59-second storyboard (schemaVersion 1, \`content/storyboards\`) can use none of it.

Every 3-minute Short follows one template, the owner's of 14 December 2026: **one question, asked in the hook, answered by the whole video, and never a plan read aloud.** It is read as the owner chose on 15 December: with a few delivery tags that tell the voice how to say a line, and an ending heard slow and curious (section 8.7). Sections 3 to 8 are the template, for the writer of the narration and the author of the pictures alike; section 9 is what \`validate --format short3\` checks of it.

The models:

- \`tests/fixtures/shorts3/the-template.json\`: video 1, "What Is MCP?", remade on the template, with its delivery tags. It validates with no error and no warning for the channel's voice as it is heard, and its layout has nothing to say. Section 4 quotes it scene by scene. It was lengthened on 21 December 2026, when the owner asked that every 3-minute Short play 2:45 to 3:00, to the budget of section 10, ${narrationChars.min.toLocaleString('en')} to ${narrationChars.max.toLocaleString('en')} characters for that voice: its worked example gained steps: the input schema of the tool, the request and the result as a few lines of JSON, and the order's status in the shop's database.
- \`tests/fixtures/shorts3/every-picture.json\` (every picture, no warning) and \`tests/fixtures/shorts3/load-balancing.json\`: models of the pictures and the budget. Both are older than the template, as are the three videos handed over on 13 December in \`content/shorts3\`: their agenda, their spoken part numbers and their counted recap are what the template removed.

## 1. What is different

| | 59-second Short | 3-minute Short |
|---|---|---|
| File | \`content/storyboards/<topicId>.json\` | \`content/shorts3/<topicId>.json\` |
| \`schemaVersion\` | 1 | 2, with \`"format": "short3"\` |
| Length | exactly 59.000 s | as long as its narration: ${format.length.minSeconds} to ${format.length.maxSeconds} s |
| Scenes | free | ${max(board.scenes, 'minItems', 'scenes')} to ${max(board.scenes, 'maxItems', 'scenes')}, each with a \`role\`, in the order of the template |
| Parts | none | ${max(board.parts, 'minItems', 'parts')} to ${max(board.parts, 'maxItems', 'parts')} \`parts\`; the header writes the one being taught as a quiet chapter line, by its title, never numbered |
| Pictures | \`diagram\`, \`sequence\`, \`ring\`, \`log\` | those, and \`code\`; the \`agenda\` and \`recap\` cards are for older storyboards only |
| Diagram | whole from the start | built as it is explained; a \`count\` step, a \`stamp\`, radio and fiber links and locked messages |
| End | the channel's end card | the subscribe card, over the outro, to the last frame |
| Commands | as in the guide | the same, each with \`--format short3\` |

## 2. The fields

\`\`\`json
{
  "schemaVersion": 2,
  "format": "short3",
  "topicId": "what-is-mcp",
  "title": "What Is MCP?",
  "kicker": "MCP",
  "hook": "Only writes words. Finds orders?",
  "parts": [
    {"id": "reach", "title": "Out of reach"},
    {"id": "plug", "title": "One plug for every app"},
    {"id": "follow", "title": "Follow order 42"}
  ],
  "terms": ["model", "connector", "server", "protocol", "MCP", "tool"],
  "scenes": [],
  "youtube": {"en": {"title": "", "description": "", "tags": [], "hashtags": []}}
}
\`\`\`

(The scenes and the YouTube text are left out here.)

- \`topicId\`, \`title\`, \`kicker\`, \`persona\` and \`youtube\` are as in version 1. The title and the kicker are in the header from the first frame.
- \`hook\`: the written hook line. It is written large in marker on a sticky note at the top of the stage, word by word as the voice says each word, and stays up until "Here's how." ends the hook; the why scene writes it again as it asks it back, and the recap ticks it (section 8.8). It says the spoken question, shortened, in its own words: at most ${writtenHookWords} words and ${max(board.hook, 'maxLength', 'the hook')} characters ("Only writes words. Finds orders?"). Keep to words the question says, so that each is written as it is said. Never a second riddle.
- \`hookWritten\` and \`hookKey\`: style 2 (opt-in): use only when the task asks for style 2. \`"hookWritten": "whole"\` puts the whole written question on its note on the first frame, and a highlighter runs under each word as the voice says it (\`"spoken"\`, the default, writes it word by word). \`hookKey\` is words of \`hook\` as they stand in it, at most ${max(board.hookKey, 'maxLength', 'the hook key')} characters ("real order"), written in the accent colour wherever the question is.
- \`style\`: style 2 (opt-in): use only when the task asks for style 2. \`"style": 2\` presses the subscribe button, the small one during the \`subscribe\` scene and the one on the closing card, on the word "subscribe" of their narration, in Latin or native script (a narration that does not say it keeps the usual press). It also draws the video so that nothing breaks up on a phone: neighbouring diagrams cross-fade with no empty board between them and the boxes both draw alike glide over, a box fades out with its badge, arrows that join boxes of a row keep room to read as arrows, the heads that come into one side of a box stand apart, a code highlight waits for the lines it is pulled across, the recap dims less under its summary, and the next case's note stays on over the closing card.
- \`parts\`: each is \`{id, title}\`, the title at most ${max(part.title, 'maxLength', 'a part title')} plain Latin characters. The header's chapter line writes the title of the part being taught, and no number. Name them like chapter labels a viewer would understand ("Out of reach", "One plug for every app", "Follow order 42"), not "The problem" or "How it works". The narration never says them.
- \`terms\`: the words the video teaches, as the narration says them: at most ${termsMost}, each at most ${termMost} characters. The hook's question says none of them, and a teach scene says each one (section 7).
- \`scenes\`: each is \`{id, role, part?, visual, narration, photo?}\`. \`role\` is one of ${SCENE_ROLES.map((role) => `\`${role}\``).join(', ')}. \`visual\` is one of ${VISUAL_V2_TYPES.map((type) => `\`${type}\``).join(', ')}.
- \`photo\` (optional, on a scene): a photo-real picture of the real thing the scene is about (a person on a sofa with a phone, a street with a cell tower, a data-centre aisle), drawn full frame behind the scene, under the header; the scene's picture is drawn over it as clean overlays (each box on a white card, each line on a halo), in the same places. \`{"src": "sofa.webp", "focus": {"x": 0.5, "y": 0.4}, "motion": "push", "dim": 0.2}\`: \`src\` is a file in \`public/photos/<topicId>/\` (${PHOTO_EXTENSIONS}); \`focus\` (0 to 1 across and down, the middle when left out) is the point kept in the crop and pushed towards; \`motion\` is one of ${list(PHOTO_MOTIONS)} (\`push\` when left out; \`drift\` zooms in slowly with a roll of the camera of at most ${DRIFT_ROLL} degree, as if held by hand); \`dim\` (0 to ${PHOTO_DIM_MOST}) darkens it, the look's own when left out. Consecutive scenes with the same photo are one slow shot; a new photo crossfades in. A storyboard-level \`photo\` gives every scene's photo what it leaves out, and with a \`src\` is the photo of every scene that names none; \`"photo": false\` keeps a scene on the board. \`validate\` refuses a photo that is missing, does not decode, or would be enlarged more than ${MAX_UPSCALE} times to fill the 1080x1920 frame at its largest (1080x1920 or larger is right). A scene without one is drawn on the board as before.
- A photo that lives (all optional, on a scene's \`photo\` or the storyboard's): a still photo reads as "just an image"; these make it read as video. \`strength\` is one of ${list(PHOTO_STRENGTHS)} (\`medium\` when left out): how far the camera moves, a zoom of ${PHOTO_STRENGTHS.map((strength) => STRENGTH_ZOOM[strength]).join(', ')} at its largest, a pan as far as that zoom has room for. \`fg\` is a cut-out of the photo's subject (a PNG or WebP with a clear background, the same size in pixels as \`src\`, in the same folder): drawn over the photo and moved further by the same motion (its zoom ${FG_EXTRA} past the photo's; in a pan it slides with the photo and only grows), it stands out from what is behind it, as in a 2.5D shot; a background with the subject painted out is best under it. A cut-out joined to something that stays in the photo (a hand on a sleeve, a fingertip on a screen) slides at the joint: leave \`fg\` out for those. \`ambient\` is one of ${list(PHOTO_AMBIENTS)} (\`none\` when left out): what floats between the photo and its cut-out, under the overlays: \`rain\` for a wet street at night, \`lights\` for soft out-of-focus city or office lights, \`glow\` for a face or a desk lit by a screen (it pulses about the \`focus\`), \`dust\` for a quiet room or a data centre in a beam of light. \`src\` may also be a clip (${CLIP_EXTENSIONS}, H.264 or VP9, at least ${MIN_CLIP_WIDTH} px wide, a tall 9:16 one is best: enlarged more than ${MAX_CLIP_UPSCALE} times it is reported as soft): it plays muted under the scene from the start of its shot, frame for frame, with the same crop, motion, dim and scrim, and holds its last frame when the shot is longer (\`validate\` warns), or starts again with \`"loop": true\`. Pick one photo per idea, not per scene: a shot of three scenes with one slow move reads as film; a new photo every scene reads as a slideshow. Example: \`{"src": "night-gate.webp", "fg": "night-gate-fg.webp", "focus": {"x": 0.6, "y": 0.62}, "motion": "push", "ambient": "rain"}\`.
- The episode number in the header comes from \`content/lessons.json\`, by \`topicId\`. A topic that is not listed there has none.
- The YouTube text must not call the video a 59-second one: \`validate\` warns on "59 seconds", "59s" and "59-second".

## 3. The template: one question, one answer

### 3.1 The viewer and the promise

**The viewer** uses ChatGPT or Claude and has never heard the words the video teaches. They are on a phone, they did not choose this video, and they can swipe away at any second.

**The promise.** The video is one answer to one question. The hook asks the question. Every scene after it moves the answer one step forward. The \`why\` scene asks the question back, the \`recap\` answers it, and the \`next\` scene opens the next question, which the outro promises the next video answers.

**Three laws:**

1. **A question first.** The first words are the question, and nothing comes before it.
2. **Never announce the structure.** No plan, no part numbers, no count of what is left. The story moves by questions and by "but" and "so". The header's chapter line and the changing board show where we are, silently.
3. **Every word a newcomer can follow.** Plain words. A new word gets a short explanation the first time, and the picture shows it on the same word.

### 3.2 The order of the scenes

| Scene | \`role\` | What it does | Usual picture |
|---|---|---|---|
| first | \`hook\` | The question, then the hook line: "${hookLine}" (section 5) | A \`diagram\` built on the words (\`"build": true\`) |
| then | \`teach\` | The story: the answer, one step at a time, part by part | \`diagram\`, \`code\`, \`sequence\`, \`ring\`, \`log\` |
| among them, once | \`subscribe\` | The channel's subscribe line, right after the first payoff (section 8) | The picture of the part it sits in |
| fourth from the end | \`why\` | Asks the hook's question back, in one short question (section 8) | The hook's two sides again, the rest dimmed |
| third from the end | \`recap\` | Answers it in plain sentences, with no numbers (section 8) | The story's \`diagram\`, replayed once |
| second from the end | \`next\` | The open question the next video answers (section 8) | A small \`diagram\` |
| last | \`outro\` | "${outroAsk}", the next video's name, and the ask to subscribe (section 8) | Any: the closing card covers it |

Rules of the order:

- \`validate --format short3\` refuses any other order. There is **no \`agenda\` scene**: go from the hook's "Here's how." straight into the first step of the answer. (A storyboard voiced before 14 December may have one as its second scene; a new narration may not.)
- Every \`teach\` scene names its \`part\`. Parts are taught in the order of \`parts\`, each in one unbroken run of scenes, each by at least one \`teach\` scene. The \`subscribe\` scene may name one, to keep that part's picture on the board. No other role may.
- There is exactly one \`subscribe\` scene, among the \`teach\` scenes, and one \`why\` scene, right before the \`recap\`.
- **The outro's picture is not seen.** The full subscribe card comes on the outro's first word and stays to the last frame; the picture under it is cleared. Put nothing the viewer has to read in it. Give it a step at \`"@start"\` all the same.
- A small subscribe button is tapped in the strip under the picture during the \`subscribe\` scene. The picture stays.
- **Every Short is also a chapter of its day's lesson** (\`content/lessons.json\`, \`yts lesson\`): one long video of the day's three Shorts, cut from their recorded takes. A day is one concept: video 1 explains it, video 2 its network layer (where the seconds go), video 3 its hardware layer, each ending on the question the next one answers. It leaves the \`subscribe\` scene out of every chapter but the first, and the \`next\` and \`outro\` scenes out of every chapter but the last; it keeps the \`why\` scene in every chapter, as it keeps a \`teach\` scene. So the \`subscribe\` scene adds nothing to the picture that the scene after it goes on from, the \`recap\` closes what the Short teaches, and the \`hook\` of the next Short may ask back the question this \`next\` line poses.

### 3.3 The story

One running example, one question, and a chain of fixes. Every idea arrives as the fix for the problem just shown, and every step changes one thing in the picture.

1. **Start.** The limit that makes the question hard, and the running example, anchored once: who, what, and one concrete value.
2. **The obvious way.** The fix a person would try first, and what it costs, shown as a count or red lines.
3. **The turn.** A question in the viewer's words, one everyday comparison, then the better idea, **shown before it is named**.
4. **Subscribe.** The line, now that something has been delivered.
5. **Name it.** The term, with a gloss of three to six words, and why it matters.
6. **Re-hook.** Call back the hook's limit and ask again: "But <the limit>. So how does it <the hook's verb>?"
7. **Follow the example.** One hop per sentence. The example's value travels through the picture.
8. **Payoff.** The example completes, in words anyone understands.
9. **Why, recap, next, outro.**

### 3.4 Beat by beat

When each beat comes and how many scenes it takes. The times are video 1's (section 4), as the budget estimates it at the voice's pace, its ending as recorded and every pause of its tags included, for a video of about ${Math.round(estimate.seconds)} s; a longer or shorter video moves them with its length, and keeps their order and the windows \`validate\` holds.

| Beat | Scenes | In video 1 | What it does |
|---|---|---|---|
${beats.join('\n')}

## 4. Video 1, scene by scene

Video 1 remade, \`tests/fixtures/shorts3/the-template.json\`, follows the story above. Its parts are "Out of reach", "One plug for every app" and "Follow order 42"; its \`terms\` are model, connector, server, protocol, MCP and tool. With its cue markers left out it says, its delivery tags in square brackets as the voice is sent them (section 8.7), with each scene's spoken characters, tags not counted, and when it starts by the estimate:

| Scene | \`role\` | What it does | Narration | Characters | Starts |
|---|---|---|---|---|---|
${GUIDE3_FLOW.map((scene, index) => `| \`${scene.id}\` | \`${scene.role}\` | ${scene.does} | ${scene.says} | ${estimate.scenes[index]!.characters} | ${tenths(estimate.scenes[index]!.start)} |`).join('\n')}

At the voice's pace it is ${estimate.characters.toLocaleString('en')} spoken characters and about ${Math.round(estimate.seconds)} s by the estimate, which the voice's takes so far would play in ${Math.round(estimate.seconds * takes.low)} to ${Math.round(estimate.seconds * takes.high)} s (section 10). The question ends at about ${estimate.question.toFixed(1)} s, the first teaching sentence starts at about ${estimate.firstTeach.toFixed(1)} s, the subscribe line at about ${tenths(estimate.subscribe)}, and its ending, the next scene and the outro, is heard for about ${estimate.ending.toFixed(1)} s.

## 5. The hook

### 5.1 The formula

> **Can + <something the viewer already uses or knows> + <doing something that sounds impossible for it>?**
> **Day <the day, in words> of learning AI, from zero to hero.**
> **${hookLine}**

Then straight into the story: no plan, no promise of parts. Video 1, as it was handed over before the day line: "${GUIDE3_SERIES.hook}" With it, on day one: "${spokenOf(GUIDE3_SERIES.hook).replace(/\?\s+/u, `? ${dayOne} `)}"

### 5.2 The question

| Rule | Why |
|---|---|
| One sentence, ending on "?". | \`validate\` refuses anything else. |
| Opens with "Can". "Could" or "What if" also work. Never "Why": a why question starts a lecture, and "Want to know how?" cannot follow it. Avoid "How": then "how" is said three times. | The hook line confirms the answer is yes. |
| ${Math.max(12, hookQuestionWords.warning - 4)} to ${hookQuestionWords.warning} words, never more than ${hookQuestionWords.error}: about 4 to 6 seconds. | A viewer from the feed takes it in at once. |
| Only words a newcomer has: AI, chat app, your order, your files, your chat, database, server at most. No acronym but AI (USB, USB-C, TV, PC and OK are known too), and none of the storyboard's \`terms\`. | An answer that ends on an unknown word loses everyone. |
| Concrete: one real thing the viewer can picture (a real order, your whole chat). Never "connect to everything", "systems", "integrations". | A vague gap makes confusion, not curiosity. |
| A paradox whose two halves both stay true after the answer. "Only writes words" stays true: the AI writes a request. Never a half the answer takes back ("can't reach your database" stops being true once it can). | The viewer must not feel tricked. |
| Literally true: check it against the specification of the topic before writing it down. | A hook the video does not pay off is clickbait, and trust goes. |
| The whole video answers it: the \`why\` scene asks it back, and the \`recap\` answers it. Do not hook on something the video never shows, however spectacular. | The video delivers what the opening promised. |
| In a series, it asks back the open question of the \`next\` scene of the episode before, as if for the first time. Never "last time", a greeting, the channel's name or an episode number. | Each ending makes the viewer curious about the next video, and the next video pays it off. |
| A new question every video. The hook line stays; the question never repeats its shape word for word. | The same question every day wears thin. |

### 5.3 The day line and the hook line

> **Day <N> of learning AI, from zero to hero.**

The owner's choice of 19 December 2026: the question stays exactly as it is, and right after it the narrator says which day of the series this is. N is the place of the video's lesson in \`content/lessons.json\`, counted from 1 (the MCP day, \`mcp-end-to-end\`, is day one), and all three videos of a day say the same N. Write N in words, as the narration writes every number the voice says ("${dayOne}", "Day twelve", "Day twenty-one"), so the voice never guesses how to read it. English says it word for word. Hindi and Telugu say it in the narrator's code-mixed words, with "Day", the number and "zero to hero" in Latin letters: "${dayLine(1, 'te')}", "${dayLine(1, 'hi')}". Put a cue marker on "Day" and land a step there (a pulse on the hook's subject), or the picture stands still through it. \`validate\` reads the day from \`content/lessons.json\` and holds the first scene of every video of a day to it; a topic in no day says none.

> **${hookLine}**

The hook line is said word for word after the day line, in every video: a channel setting, \`brand.hookLine\` in \`config/channel.json\`, like the subscribe line. "Want to know how?" names the gap and invites a silent yes; "Here's how." promises the answer and starts it in the same breath. Hindi and Telugu say it in the narrator's own words.

### 5.4 What the hook never says

- Anything between the question and the hook line but the day line, or anything after the hook line. The hook is exactly the question, the day line, then "${hookLine}" A sentence in between answers the question before the picture does ("Nothing connects the two. MCP does.").
- A greeting, "today", "in this video", the channel's name, an episode number, "last time".
- A plan or a part's name.
- An acronym other than AI, or a word the video exists to explain.
- "Have you ever wondered...?", or "Did you know <a term>...?".

### 5.5 The first ten seconds

The hook is ${GUIDE3_HOOK_MIN_CHARS} to ${hookMost} characters, the question and the hook line: at most ${hookSeconds} s at the voice's pace, the pauses of its tags included, so the first teaching sentence starts by 10 s, and enough for a question of twelve words or more. With a [pause] before the hook line, as video 1's has, it is ${hookMostPaused} characters at most. Video 1's is ${codePointLength(spokenOf(GUIDE3_SERIES.hook))}. The day line counts too: "${dayOne}" is ${dayOneChars} characters with its space, about ${dayOneSeconds.toFixed(1)} s, so a hook with it leaves about ${hookMost - dayOneChars} characters to the question and the hook line, and no room for a [pause]: the day line is the beat after the question. Keep the question short.

| By | Said | On screen |
|---|---|---|
| 0.3 s | The voice has started on the question's first word. | Something already moving at frame 0: the question's subject drawing on. No title card, no empty board. |
| about 2.5 s | The subject and its limit ("Can an AI that only writes words..."). | The limit acted out on its word. The written hook line is being written at the top of the stage, each word as it is said. |
| about 4 s | The impossible part ("...find a real order..."). | Both sides of the paradox are on the board: a muted viewer can read the stake. |
| about 5 s | The question is complete. | The barrier lands on its word: a dashed link, a message that fails with the red cross. |
| about 6 s | The day line ("${dayOne}"). | A step on "Day": the hook's subject pulses. |
| about 8 s | "${hookLine}" | A step on "Want" (the gap pulses). On "Here's" the picture turns decisively: everything but where the answer starts dims, and that is highlighted. |
| by 10 s | The first teaching sentence is under way, in plain words. | At least five steps have landed since frame 0, and nothing has stood still for more than 3 s. |

The hook of video 1, its picture built on its words, with a step on "Want" and the turn on "Here's":

${block(GUIDE3_HOOK)}

### 5.6 How to find the question

1. Write the video's answer in one sentence. Video 1: "The model writes one short request, and the app carries it to a server, built once for every app, that finds the order."
2. Find what the viewer believes that makes the answer surprising. Video 1: an AI only writes words; a word cannot open a database.
3. Put the belief and the result in one "Can ...?": "Can an AI that only writes words find a real order in a real database?"
4. Check that both halves stay true after the answer, and check the claim against the specification.
5. Check that the picture can show both halves within 5 seconds.
6. Check that the \`why\` scene can ask it back and the \`recap\` can answer it in three sentences.
7. In a series, check that it asks back the \`next\` question of the episode before.
8. Count: ${hookQuestionWords.warning} words at most. Read it aloud once, fast. If any word makes you say "what?", replace it.

## 6. Moving between ideas, with no numbers

Open each idea with the question it answers, in the viewer's words, or join it to the last with "but" or "so", never "and then".

| Line | Job |
|---|---|
| "So someone writes a ..." | The natural next move |
| "But there's a catch." | Turns something that works into a problem |
| "Now add a second ..." | Raises the stakes |
| "So how do you stop ...?" | From the problem to the fix |
| "That ... is called a ..." | Names what was just shown |
| "But <the hook's limit>. So how does it ...?" | The re-hook, before the last stretch |
| "Now you ask: ...?" | Starts the worked example |
| "Watch what the server gets." | Points the eye before a reveal |
| "So who actually sends it?" | Hands over from one actor to the next |
| "Here's the part most people miss." | A re-hook before a real surprise, at most once a video |

**Never say:** a count of the video's parts ("three parts"), a part's number ("part two"), "the first part", "in this video", "today we'll", "let's start with", "we will follow ...", "it has three roles" (a count before the content), a list read out by number ("One: ... Two: ... Three:"), "so, to recap", "in summary", "that's it", "back in episode one".

Counting **content** is fine and often the best picture: "Two apps, three systems: six connectors." Counting **the video** is not.

## 7. Plain words

- **Words a newcomer has:** AI, chat app, app, your order, your files, your code, your chat, database, program, request, answer, plug, server (once said what it is), tool (once said what it is).
- **Words the video has to earn** (explain them, with the picture, before using them): model, connector, server, protocol, MCP, host, client, tool, tool call, schema, GitHub, code editor.
- **A gloss for every new word,** three to six words, the first time: "a model, the AI that writes the replies"; "a connector, custom code from this app to this database"; "a server, one small program next to your database"; "GitHub, where your code lives". List the video's new words in \`terms\`; aim for eight at most.
- **Show it, then name it.** Draw the thing and say what it does; only then give its name ("One small program sits next to your database: a server.").
- **One idea per sentence.** At most ${sentenceWords} words; aim for about 10. Words joined by a hyphen count as two.
- **Anchor the running example once,** before any use: "Say you run an online shop. Its orders sit in a database, like order number forty two." Say "order number forty two" the first time; on screen it is "order 42".
- **No pronoun without a clear owner** in the first ten seconds ("the two", "it").
- **One everyday comparison a video, at the turn.** Video 1: USB-C, the MCP documentation's own. Say it once at the turn and once more when the idea is named, and push it no further.
- **Cut detours.** A term defined and dropped costs the viewer more than it gives: leave it to the episode that is about it.
- **"Should" stays "should".** Where the specification says SHOULD (a person in the loop before a tool runs), say "should".

## 8. The close: why, recap, next, outro

### 8.1 The why scene

One question, ${whyChars.min} to ${whyChars.max} characters, that asks the hook back in the past tense of the story: "So how did <the hook's subject> <the hook's impossible part>?" It shares at least two words with the hook's question. Its picture returns to the hook's two sides (dim the rest, pulse each side on its word), so the viewer sees the full circle, and the hook's written question comes back on its note, written again as this scene asks it (section 8.8). The pause between it and the recap is the beat in which the viewer answers in their head.

### 8.2 The recap, without counting

Three or four plain sentences, ${recapChars.min} to ${recapChars.max} characters, that answer the why scene. It opens on the answer, never on a question:

1. The answer to the hook, in one sentence ("It wrote one short request.").
2. The path, told once, while the picture replays it ("Your app carried it to a server, and the server found the order.").
3. The idea that makes it work ("One server per system, built once, for every app.").
4. One line the viewer can repeat to a friend ("That shared plug is MCP.").

The picture is the story's \`diagram\`, carried over from the why scene (a scene that is not a \`teach\` scene shows its whole picture at once), with the running example travelling the whole path once, a green tick at the end, and a \`note\` with the line to remember. No numbered cards.

**The summary.** The recap's notes are not written in the strip: each is a line of the summary the question's note grows into (section 8.8), with a green tick, in the order they are cued, ${SUMMARY_LINES_MOST} at most. So write one short note for each sentence of the recap, cued on the words that say it, each a few plain words: video 1 writes "AI writes one short request", "Your app carries it to a server", "Built once, used by every app" and "MCP: one shared plug", the line to remember, last. The model below writes only that line, a summary of one:

${block(GUIDE3_RECAP)}

### 8.3 The subscribe scene

The channel's line, word for word, as its own scene among the teach scenes: "${subscribeLine}" (\`brand.subscribeLine\`). Put it right after the first payoff, when the fix has been shown, starting between ${clock(subscribeStart.min)} and ${clock(subscribeStart.max)}; ${aim}. Never before anything has been delivered.

### 8.4 The next scene

The cliffhanger: what the running example just did, the twist the next video explains, and a short question the viewer now wants answered: ${nextChars.warning.min} to ${nextChars.warning.max} spoken characters, ending on "?". Leave it open: the outro answers it only with "${outroAsk}" and the next video's name, and the next video's hook asks it back. Read it as the standard ending does (section 8.7): \`[thoughtful]\` on the cliffhanger, a \`[pause]\` before the open question, and a \`[long pause]\` after it, where the question hangs. Video 1: "${GUIDE3_SERIES.next}"

Its \`note\` is the next case: the open question in a few words, cued on the question's first word ("Where did the time go?"). It is not written in the strip but on a new note at the top of the stage, under a "NEXT CASE" stamp, word by word as the question is said (section 8.8).

### 8.5 The outro

The outro turns the open question into a promise, names the next video and asks to subscribe, the same way in every video, in the owner's words of 15 December 2026:

> **${outroLine(GUIDE3_CHANNEL)}**

- **"${outroAsk}"** (\`brand.outroAsk\`), word for word, right after the next scene's question: the viewer's silent yes, and the promise that the next video answers.
- **"${outroNext('<the next topic>')}"** The topic of the video after this one in \`content/lessons.json\`, in a few plain words the viewer can repeat, at most ${outroTopicChars} characters: "where the seconds go", "inside the hardware". After the last video of a day, the next video is the first of the next lesson, and the topic is that lesson's title in \`content/lessons.json\`, as it is written there: "${outroNext("<the next lesson's title>")}" \`validate\` holds the outro to that plan. Never "Next video:", "Next lesson:" or "Next episode:", which the outros voiced before say.
- **"${close}"**, word for word, with the channel's name as the voice says it, \`brand.spokenName\`: "${spokenName}", never "Akhilreddydanda", as it is written on screen, which a voice could misread as one word.
- Nothing else: no thanks, no "see you", no second question.

Its words are spoken for ${outroSeconds.min} to ${outroSeconds.max} s at the pace the voice records at, which is how the ending is heard, played as recorded, over the full subscribe card: the line with a topic of ${topics.least} to ${topics.most} characters. The line is the series' own words, which no tempo and no pause makes longer or shorter, so \`validate\` holds its words at the pace the voice records at, without the pauses of its tags, and it takes the same topics at any tempo. Read it as the standard ending does: \`[curious]\` on the ask, a \`[pause]\` after it, and \`[warmly]\` on the close. Video 1: "${GUIDE3_SERIES.outro}"

### 8.6 The lines of the series

| Scene | What it says, the same way in every video |
|---|---|
| \`hook\`, right after the question | The day line: "Day <N> of learning AI, from zero to hero.", N the lesson's day in \`content/lessons.json\`, in words (section 5.3) |
| \`hook\`, after the day line | ${hookLine} (\`brand.hookLine\`) |
| \`subscribe\` | The channel's line, word for word: "${subscribeLine}" (\`brand.subscribeLine\`) |
| \`next\` | Not fixed: "[What the running example just did, and the twist.] [The open question, one to eight words]?" |
| \`outro\` | "${outroLine(GUIDE3_CHANNEL)}" (\`brand.outroAsk\`, \`brand.spokenName\`) |

Video 1 says, with its cue markers left out:

| Scene | Narration |
|---|---|
${line('hook')}
${line('subscribe')}
${line('why')}
${line('recap')}
${line('next')}
${line('outro')}

In Hindi and Telugu the narrator says the day line, the hook line, the subscribe line and the outro in their own words, and the channel's name, "Day", the day's number and "zero to hero" as they are, in Latin letters.

### 8.7 Delivery: tags, pauses and a slow ending

The voice reads a narration as it is written, and a few words in square brackets tell it how: the owner's choice of 15 December 2026, for a voice that sounds like a person and not a machine reading. They are ElevenLabs' audio tags for its v4 model, which takes no SSML pause: the voice follows them and never says them (a take of video 1's hook and ending recorded with them was transcribed with no tag in it). They are sent to the voice with the narration and nowhere else: the captions, the spoken characters, the cue markers and the screen never have them.

| Tag | What it does |
|---|---|
${DELIVERY_TAG_NAMES.map((name) => {
  const tag = DELIVERY_TAGS[name] as {does: string; pauseSeconds?: number};
  return `| \`[${name}]\` | ${tag.does.charAt(0).toUpperCase()}${tag.does.slice(1)}${tag.pauseSeconds === undefined ? '' : `: about ${tag.pauseSeconds} s, as the estimate gives it`} |`;
}).join('\n')}

Where they go:

- **A delivery tag where the mood turns:** \`[curious]\` on a question the viewer should want answered, \`[thoughtful]\` on a result looked back on, \`[serious]\` on what breaks, \`[excited]\` when the fix works, \`[calm]\` back to the plain explanation, \`[warmly]\` on the close. One a scene at most, before the first word it colours.
- **A pause before a reveal:** \`[pause]\` before the answer lands, or after a question ("And your AI tells you: [pause] order forty two shipped yesterday."); \`[long pause]\` only where a question is left hanging, at the end of the next scene.
- **Punctuation does the rest:** a full stop is a breath, a comma a beat, and an ellipsis slows the voice and adds a hesitation ("Where... did those seconds go?"). An ellipsis is spoken text, kept as written.
- **About one tag a scene, never more than ${TAG_RULES.mostPerScene} in a scene:** too many tags in one take can make the voice unstable, and a whole narration is one take. \`validate\` warns over ${TAG_RULES.mostPerScene} in a scene, or over ${TAG_RULES.mostPerSceneOverall} a scene over the narration.
- **Write a tag between words,** with a space before or after it, never inside a word or a cue marker. A cue marker goes after the tags before its word ("[pause] {mcp}This one is MCP"). A tag never moves a cue: the marker points at its word, and the word is said after the pause.
- **Only these tags:** ${tags}. Anything else in square brackets is refused, as the voice would follow a direction the series does not use, or read it aloud. So this guide, and \`validate\`, write the words a writer fills in between angle brackets, "${outroNext('<the next topic>')}", and \`validate\` refuses one left in a narration, which the voice would read aloud.

**The standard ending.** The next scene and the outro are heard slower and more curious than the teaching before them: the voice teaches at a tempo of ${GUIDE3_VOICE.tempo} and plays its ending as it was recorded, at ${GUIDE3_VOICE.endingTempo} (\`endingTempo\` in \`config/channel.json\`; the take is cut in the pause before the next scene, and each side played at its tempo), and the ending is heard for ${endingSeconds.warning} s or more. Every video writes it so, with its cliffhanger, its open question and its next topic in place of the words in angle brackets:

> **${GUIDE3_ENDING}**

Video 1's: "${GUIDE3_SERIES.next}" then "${GUIDE3_SERIES.outro}", heard for about ${estimate.ending.toFixed(1)} s.

**A narration voiced already** keeps counting as voiced when tags are added to it: what makes it voiced is the words it says (\`spokenSha256\`, section 9), and a tag changes none of them. It does change what the voice is sent, so producing it again records a new take, which costs credits.

### 8.8 The case note

Every 3-minute Short writes its case by hand on a sticky note at the top of the stage, inside it, in marker. Nothing new is written in the storyboard for it: it is made of the \`hook\` line and of the notes of the recap and of the next scene.

| When | On the note |
|---|---|
| The hook | The written hook line, large, word by word as the voice says each word, from the first frame until "Here's how." ends the hook |
| The why scene | The same question, smaller, written again as the why scene asks it back |
| The recap | The note grows under the question into a summary, a line at a time: a line for each note of the recap with a green tick, the channel's signature (\`brand.signature\` in \`config/channel.json\`, or the spoken name), and a green tick after the question. Once complete it stands still about two seconds, through the end of the recap and into the next scene when it is completed late |
| The next scene | A new note: "NEXT CASE" stamped on it, and the next scene's note written under it word by word as the question is said, up over the outro's subscribe card when the stage leaves it room |

A written word goes up as the voice says the same word; a word the voice does not say goes between the words around it that it does. A delivery tag (section 8.7) is no word: it is never matched, written or counted, and a \`[pause]\` before a word holds back the word on the note as it holds back the voice. The words are timed as the take is played, so in the ending, played as recorded, the next case is written at the slower pace the ending is heard at. A line the voice says none of (an English line over a Hindi or Telugu narration) is written by the scene's cue markers, which every language marks at the same words: each word as far between the two cues around it as the English narration says it there. So mark the hook's cues in every language at the words that mean the same, and put one inside the question. The note never covers the picture: while it is up, the whole picture steps back just far enough to clear it, and no further, stop by stop as the summary grows: first moved down into the strip under the stage when nothing is written there, then scaled down towards the foot of the strip. It steps forward once the note has gone. The layout checks say when a question would be written under ${QUESTION_SIZE.least} px, a line of the summary under ${SUMMARY_LINE_SIZE.least} px, or the picture stepped back so far that its smallest words (${TYPE.small} px) would be drawn under ${CASE_TEXT_LEAST} px: shorten what is written on the note, or write fewer lines on the summary. Cue the recap's last note early enough that the summary is complete about two seconds before the recap ends: it then stands still over the recap's own last words, and leaves the next scene's opening to the next case.

## 9. What \`validate --format short3\` checks

\`validate\`, \`stills\` and \`produce\` hold every 3-minute storyboard to the template's order before they draw or spend anything. A channel with \`brand.spokenName\`, \`brand.hookLine\`, \`brand.subscribeLine\` or \`brand.outroAsk\` in \`config/channel.json\` is a series, and every storyboard is held to the rest too.

**"An error, a warning once voiced"** means an error for a new or changed narration, and a warning for one already recorded and handed over. Such a narration is told of each rule of the template once, where it is found first, with how many more places do the same: it keeps validating until the owner asks for a remake.

**Delivery tags, in every narration** (section 8.7)

| Check | Level |
|---|---|
| A word in square brackets is one of the delivery tags: ${tags} | error |
| A tag is written between words, never inside a word or a cue marker, and every bracket opens or closes a tag | error |
| No placeholder of a template left in a narration: words in angle brackets, such as \`<the next topic>\` | error |
| No delivery tag in on-screen text: labels, notes, the title, the kicker, the written hook line, part titles | error |
| At most ${TAG_RULES.mostPerScene} delivery tags in a scene, and at most ${TAG_RULES.mostPerSceneOverall} a scene over the narration | warning |

**The order, for every 3-minute storyboard**

| Check | Level |
|---|---|
| \`hook\` first; the teach scenes with one \`subscribe\` scene among them; a \`why\` scene, if any, right before the \`recap\`; \`recap\`, \`next\`, \`outro\` last. An \`agenda\` is taken only as the second scene, for an older storyboard | error |
| Every teach scene names its part; parts are taught in order, each in one run of scenes, each by a teach scene | error |
| The recap writes ${SUMMARY_LINES_MOST} notes at most: they are the lines of its summary (section 8.8) | warning |
| A next scene drawn as a \`diagram\` writes a note: the next case's question (section 8.8) | warning |
| The first sentence of the hook asks a question or names a failure (a channel that is no series) | error |

**The series**

| Check | Level |
|---|---|
| The hook's first sentence is a question: it ends on a question mark | error |
| The hook does not open with a greeting, the episode before ("last time", "in the last episode"), the channel's name or an episode number; the name counts anywhere in the first sentence | error |
| The hook ends with \`brand.hookLine\`, word for word (English) | error, a warning once voiced |
| The hook is its question, the day line and the hook line, nothing else (English); at most three sentences besides the day line (Hindi, Telugu) | error, a warning once voiced |
| The second sentence of the hook of a video in a day of \`content/lessons.json\` is the day line, with that day's number: "Day <N> of learning AI, from zero to hero." word for word (English); "Day", N and "zero to hero" (Hindi, Telugu) | error, a warning once voiced |
| The question does not open with "Why" (English) | error, a warning once voiced |
| The question does not open with "How" (English) | warning |
| The question has at most ${hookQuestionWords.warning} words (English) | warning; an error over ${hookQuestionWords.error} (a warning once voiced) |
| No acronym in the question but AI, USB, USB-C, TV, PC and OK (English) | warning |
| None of the storyboard's \`terms\` in the question (English) | warning |
| The hook is estimated at ${hookSeconds} s or less, the pauses of its tags included: about ${hookMost} characters in English, ${hookMostPaused} with a [pause] | warning |
| A step lands on "Here's how": a cue marker on its words, used by a step (English) | warning |
| The question shares a word with the \`next\` scene of the episode before, as \`content/lessons.json\` orders them (English) | warning |
| The written hook line (\`hook\`) shares a word with the spoken question and has at most ${writtenHookWords} words | warning |
| No \`agenda\` scene | error, a warning once voiced |
| No \`agenda\` cards, and no numbered \`recap\` cards: the recap replays the story's picture | warning |
| No plan or part read aloud: a part with a number ("Part two", "part 2", "पार्ट 2", "పార్ట్ 2", "भाग एक"), a count of parts that opens a sentence and stands alone ("Three parts.", "Three parts:") or comes before a colon ("... has two parts:"), "in this video", "this video has" or "covers", "today we'll", "three things to remember" (every scene; the English words in every language) | error, a warning once voiced |
| No words that sound like a plan or an ending: another count of parts ("Two parts make up each request"), "the first part" or "the next part", "let's start", "to recap", "in summary", "to sum up", "that's it", "that's all" (English) | warning |
| No list read aloud: a sentence that opens on a number and a colon ("One:", "3:"), or sentences of one scene that open on successive count words ("One," then "Two,"; "First," then "Second,") | error, a warning once voiced |
| No look back at a numbered episode past the hook ("episode one", "video 2") (English) | warning |
| No sentence over ${sentenceWords} words, past the hook (English) | warning |
| A teach scene after the subscribe scene asks a question: the re-hook (English) | warning |
| Every word of \`terms\` is said in a teach scene (English) | warning |
| The subscribe scene says \`brand.subscribeLine\` word for word (English) | error, a warning once voiced |
| A \`why\` scene, right before the recap | error, a warning once voiced |
| The why scene is one sentence that ends on a question mark | error |
| The why scene is ${whyChars.min} to ${whyChars.max} characters, and shares at least two words with the hook's question (English) | warning |
| The recap opens on an answer, not a question, and is ${recapChars.min} to ${recapChars.max} characters (English) | warning |
| The next scene ends on a question mark | error |
| The next scene is ${nextChars.warning.min} to ${nextChars.warning.max} spoken characters | warning; an error under ${nextChars.error.min} or over ${nextChars.error.max} (a warning once voiced) |
| The ending, the next scene and the outro, is heard for ${endingSeconds.warning} s or more, at the pace of the ending, the pauses of its tags included | warning; an error under ${endingSeconds.error} s (a warning once voiced) |
| The outro opens with \`brand.outroAsk\`, word for word: "${outroAsk}" (English) | error, a warning once voiced |
| Then it says what comes next: "${outroNext('<the next topic>')}"; not "Next video:", "Next lesson:" or "Next episode:" (English) | error, a warning once voiced |
| After the last video of a day in \`content/lessons.json\`, the topic it names is the next lesson's title, in any case and with or without its commas (English) | error, a warning once voiced |
| An outro that says nothing of what comes next, or, on a channel with no ask, opens on anything else (English) | error |
| It names a topic of at most ${outroTopicChars} characters (English) | error, a warning once voiced |
| The outro says the phrase "Subscribe to ${spokenName}": \`brand.spokenName\` right after "Subscribe to", in quotes or not (English); in Hindi and Telugu, it says \`brand.spokenName\` | error, a warning once voiced |
| It ends on "${close}", word for word, and says nothing between the ask, what comes next and that close (English) | error, a warning once voiced |
| The outro's words are estimated at ${outroSeconds.min} to ${outroSeconds.max} s, at the pace its voice records at (before any tempo, without the pauses of its tags) | warning |

The words a hook and a why scene are compared by are the ones that say what a text is about: words of three letters or more that are not small words (a, the, your, can, how, never and the like), with "-s", "-es", "-ed" and "-ing" taken off.

What counts, and what does not: "one part of each request" and "Two apps, three systems: six connectors" count no part of the video, and "part number 42" and "in this video game" are no plan. The hook line and the subscribe line are compared as the voice says them, so a typographic apostrophe ("Here’s") is a plain one; a hook line said another way ("Here is how.", "here's how!") is told as that alone, and words after the line are quoted by themselves.

Hindi and Telugu are checked for what does not hang on English words: the hook's question mark and opening, its three sentences at most and its length, a part with a number in their own script or in English, a sentence that opens on a number and a colon, the why scene's question mark, the next scene's question mark and length, the channel's name in the outro, and how long the outro is. A number in their own words numbers a part only where it closes the phrase, before a colon or a postposition or with a case ending joined to it ("भाग एक:", "भाग दो में", "పార్ట్ రెండులో"), or where the phrase opens its sentence and ends a clause ("भाग दो।", "అయితే భాగం మూడు,"). So "Request का पहला भाग एक method है" ("एक" is also "a"), "ఈ భాగం రెండు పనులు చేస్తుంది" ("this part does two jobs") and "मुझे इसका एक भाग दो।" ("give me a part of it") pass.

**How a narration counts as voiced.** A 3-minute Short handed over is recorded in \`content/manual-posts.json\` with \`"format": "short3"\` and \`spokenSha256\`, the fingerprint of its narration as spoken: the words of every scene, cue markers and delivery tags left out. A voiced run of \`produce\` writes it into its \`report.json\`, so recording a hand-over is a copy. A storyboard whose narration says those words now counts as voiced: moving a cue marker keeps it voiced, since it re-times a step and keeps the take; adding, moving or taking out a delivery tag keeps it voiced too, since the words are the same, though the voice is sent other text and producing it again records a new take; changing a word, or moving one across scenes, makes a new narration, held to every rule. A post counts for its own format only. The three videos handed over on 13 December are voiced this way, so they pass with warnings; a remake is handed over as a second post beside the first. So is video 1 as remade and handed over on 14 December: its outro, like theirs, was voiced before the ask, says "Next episode:" and names the channel as it was named then, so each rule of the outro is a warning for it until it is remade with the line of section 8.5. Video 1 as handed over on 15 December says "Next video:", which the line of 15 December replaced, and its ending is shorter than the series now gives one: each is a warning for it, until it is remade.

The scenes are shared by every language. So where any language of a storyboard is voiced, what the template asks of the scenes as a whole (no agenda scene, a why scene, no cards) is a warning, as for a voiced narration: changing the scenes would mean recording that language again. A new narration in another language is still held to every rule of its own words.

## 10. The budget

The numbers are for the channel's English voice. It speaks at a pace of ${GUIDE3_VOICE.pace} as recorded (as \`yts pace\` measures it from its takes), and is played a twentieth faster while it teaches, at a tempo of ${GUIDE3_VOICE.tempo} (\`tempo\` in \`config/channel.json\`; the take is stretched, its pitch kept, and nothing is recorded again), so it is heard at ${GUIDE3_PACE} there: about ${rate.toFixed(1)} characters a second. Its ending, the next scene and the outro, is played as recorded (\`endingTempo\`: ${GUIDE3_VOICE.endingTempo}), and heard at ${endingHeard}: about ${endingRate.toFixed(1)} characters a second. The estimate gives ${ESTIMATED_PAUSE_S} s between scenes, ${pause} s for a \`[pause]\` and ${longPause} s for a \`[long pause]\`, what the owner's voice took for them. Every time below is a time of the video, at those paces; only the outro's window is a length of the series' line, at the pace the voice records at. They are estimates: the real length is known only from the take. Its ${measured.takes} takes of 3-minute Shorts so far played ${shorter.least}% to ${shorter.most}% shorter than the estimate gave them, at that pace, the pauses of a take shorter than the estimate's; another take of the same text can land anywhere in that spread.

The budget of characters stands for a video that plays ${clock(budget.seconds.min)} to ${clock(budget.seconds.max)}, inside the owner's 2:45 to 2:58 (20 December 2026), and is worked out from the estimate and from that spread, for the storyboard's own number of scenes: in a video that ends on the standard ending (section 8.7), heard with its pauses at the ending's tempo, the teaching takes the rest of the time at the voice's tempo, less the pause of each break between scenes. Its floor is a narration the take that played shortest would still play for ${clock(budget.seconds.min)}, and its top one the take that played longest would play for ${clock(budget.seconds.max)}. For a video of ${budget.scenes} scenes, as video 1 remade has, it is ${narrationChars.min.toLocaleString('en')} to ${narrationChars.max.toLocaleString('en')} for the channel's voice, played at ${GUIDE3_VOICE.tempo} with its ending at ${GUIDE3_VOICE.endingTempo} (and ${asRecorded.min.toLocaleString('en')} to ${asRecorded.max.toLocaleString('en')} for it played as recorded, a voice none of whose takes are measured, held to 2:45 to 2:55 as estimated), each end rounded inwards to ${budget.step}: a narrow budget, since the takes spread over most of the window. Hindi and Telugu are budgeted the same way at their own voices' paces and takes; where a voice's takes spread wider than the window, as the Telugu clone's do, the top is kept and the floor put ${budget.room} characters under it, and a take that plays short can then play under 2:45. Each scene more is one more break, and takes about ${perScene} characters off both ends; each scene fewer gives about as many: for the channel's voice, ${fewestScenes.min.toLocaleString('en')} to ${fewestScenes.max.toLocaleString('en')} for ${scenesLeast} scenes, the fewest, and ${mostScenes.min.toLocaleString('en')} to ${mostScenes.max.toLocaleString('en')} for ${scenesMost}, the most. \`validate\` holds each storyboard to the budget of its own scenes, and says it. A pause tag beyond the standard ending's adds its time to the video: at the top of the budget there is room for ${roomAtTop} more \`[pause]\` before the cap of ${maxPlayedSeconds} s played by the take that played longest (an estimate of ${(maxPlayedSeconds / takes.high).toFixed(1)} s), whatever the number of scenes, and a narration with more says a little less.

| What | Limit |
|---|---|
| Spoken characters in all (spaces counted, cue markers and delivery tags not) | ${narrationChars.min} to ${narrationChars.max} for ${budget.scenes} scenes; about ${perScene} fewer for each scene more, and more for each scene fewer |
| Estimated length | at most ${(maxPlayedSeconds / takes.high).toFixed(1)} s, which the take that played longest would play for ${maxPlayedSeconds} s |
| The hook | ${GUIDE3_HOOK_MIN_CHARS} to ${hookMost} characters, the question, the day line and the hook line: at most ${hookSeconds} s, its pauses included (${hookMostPaused} characters with a [pause]) |
| The hook's question | at most ${hookQuestionWords.warning} words, never over ${hookQuestionWords.error} |
| The subscribe line starts | between ${clock(subscribeStart.min)} and ${clock(subscribeStart.max)}: about ${at(subscribeStart.min)} to ${at(subscribeStart.max)} characters in; ${aim} |
| The subscribe line is spoken for | about ${minSubscribeSeconds} s or more (a warning under it) |
| The why scene | ${whyChars.min} to ${whyChars.max} characters |
| The recap | ${recapChars.min} to ${recapChars.max} characters |
| The next scene | ${nextChars.warning.min} to ${nextChars.warning.max} characters |
| The ending, the next scene and the outro | heard for ${endingSeconds.warning} s or more, its pauses included; never under ${endingSeconds.error} s |
| The outro is spoken for | at least ${minOutroSeconds} s: about ${Math.ceil(minOutroSeconds * endingRate)} characters; in a series, its words ${outroSeconds.min} to ${outroSeconds.max} s at the pace the voice records at, which is how the ending is heard |
| The topic the outro names | at most ${outroTopicChars} characters after "Watch the next video:", the next lesson's title among them |
| Delivery tags | about one a scene; at most ${TAG_RULES.mostPerScene} in a scene, ${TAG_RULES.mostPerSceneOverall} a scene over the narration |
| Any sentence | at most ${sentenceWords} words |
| The picture stands without a step | never over ${still.errorSeconds} s (an error); ${still.warningSeconds} to ${still.errorSeconds} s is a warning |

A script that is too long cannot be fixed in the mix: a take that does not fit in ${format.length.maxSeconds} s is refused after it is paid for. A script that is too short gives a video of ${format.length.minSeconds} s whose closing card holds for the time left over. Stay inside the budget.

## 11. Movement

Something new is drawn about every 2 seconds. This is the rule a first draft breaks most.

- **A scene change is not a step.** Put a step on \`"@start"\`, or on the first words, of every scene.
- Cue a step about every 25 to 35 characters of narration, and one on "Here's" in the hook.
- Steps that count: every step of a diagram, ring, log or code panel, every message of a sequence, every card, tag, takeaway and sweep of an agenda or a recap. The subscribe animations count for their whole time.
- A \`send\` takes longer the longer its arrows are, and a \`count\` of several messages is a stream, not a burst. A \`send\` with a high \`count\`, or a path of several hops, can run past the next cue. Look at such a scene on a contact sheet.
- Run \`validate --format short3 <topic>\`; it names each still stretch with its times. Then look at the contact sheets.

## 12. \`diagram\` in a 3-minute Short

It is the diagram of version 1 with these additions.

**\`build\`.** A \`teach\` scene's diagram starts empty. A box, an arrow or a group frame comes in when a step first names it: a \`show\`, a message along it, a highlight, a badge, a count. What the scene before left standing in the same picture stays: keep the same \`rows\` and nodes across the scenes of one picture, so that it carries over. So order the steps as the picture should grow, and name every box in some step, or it never appears. \`"build": false\` shows the whole picture at once; any scene that is not a \`teach\` scene does that anyway, unless it says \`"build": true\`, as the hook does.

**\`count\`.** A number that counts up on a box, where a badge would be. It replaces the badge of that box. With \`"where": "sub"\` it is written as the box's second line instead: a reading, such as a stopwatch's.

| Field | Meaning |
|---|---|
| \`id\` | The box |
| \`to\` | Where it ends, 0 to ${max(count.to, 'maximum', 'count.to')} |
| \`from\` | Where it starts; 0 unless given |
| \`unit\` | Written straight after the number, at most ${max(count.unit, 'maxLength', 'count.unit')} characters: "ms", "%", "/s", "x", " s" |
| \`decimals\` | How many decimals it is written with, 0 to ${max(count.decimals, 'maximum', 'count.decimals')}: "0.88 s" has 2. Left out, whole numbers; \`from\` and \`to\` have no more decimals than it says |
| \`where\` | \`"badge"\` (the default) or \`"sub"\`: the box's second line, which keeps the last reading until another count or a \`set\` with \`sub\` |
| \`turn\` | For a reading on a \`stopwatch\`: the reading at which its hand has gone once round, 1 unless given. Give every count on one box the same \`turn\` (the story's two seconds is \`"turn": 2\`: 0.03 s is a sliver of the dial, 2 s all of it) |
| \`color\` | As for a badge. On a reading it colours the slice of the dial the count adds; the figures stay in ink |

${block(GUIDE3_DIAGRAM)}

A reading needs its box declared with a second line (\`"sub": "0.00 s"\`), so the box is measured with one in every scene. A count whose \`from\` is its \`to\` stands at once, with nothing counted: that is how a reading is carried into the next scene, at \`"@start"\`, or set back to 0. A count that runs up at \`"@start"\` of a carried scene is watched running up. A stopwatch's hand points at the reading on its dial, once round every \`turn\`, the slice it has read stands as a light wedge, and its crown is pressed as a count starts.

**\`stamp\`.** \`{"do": "stamp", "id", "stamp": "ok" | "fail" | "locked" | "unlocked" | "none"}\`: a mark that stays by a box, where a message's tick or cross lands (its bottom left corner): a tick ("found it"), a cross ("not here"), a closed padlock ("locked") or a padlock that springs open as it is stamped ("unlocked"). It stays until a \`clear\`, another stamp on that box, or \`"none"\`, which takes it off. Padlocks are drawn in green: locked is safe, not failed. It counts as one of the small things a picture holds at once, and a message's label passing over it is warned of: send that message without a label, or stamp after it has passed. Restate a stamp at \`"@start"\` of a carried scene, as a badge, or it is gone at the cut.

**\`medium\` on an arrow.** \`{"from", "to", "medium": "radio" | "fiber"}\`: the arrow is drawn as what carries the message, and every message that crosses it takes its look. A radio link is the dotted air between two boxes, and its messages fly as arcs of radio waves, rippling out from the sender; a fiber is a cable with a glass core, and its messages run down it as streaks of light. A medium carries both ways, has no heads and is never dashed, so \`both\` and \`dashed\` mean nothing on it (\`validate\` warns of them). One \`send\` along a radio link and then a fiber leaves as radio and arrives as light.

**\`"lock": true\` on \`send\` and \`broadcast\`.** The message travels locked: its head is a padlock, over any arrow. It changes nothing of when it goes or where.

**\`"big": true\` on a \`note\`** (style 2 (opt-in): use only when the task asks for style 2). A keyword or a number (\`{"at": "orders", "do": "note", "text": "50,000", "big": true}\`), at most ${BIG_WORD_CHARS} characters, written large in marker in the middle of the stage over the picture dimmed under it: it pops in on its cue, leaves 1.2 s later, and nothing else moves. In its \`color\`, else in ink. It takes no \`near\`, is not written in the strip and is no line of the summary or the next case. One at a time, and 5 s apart at least: the one moment a viewer should remember.

**\`"bubble": "speech"\` on a \`note\`** (style 2 (opt-in): use only when the task asks for style 2). With \`near\`, the note is a speech bubble with a tail to that box, for what someone says: \`{"at": "asks", "do": "note", "near": "customer", "text": "Where is order 42?", "bubble": "speech"}\`. Its words are written as the voice says them, from its cue to the end of that sentence (a narration that does not say them, as in another script, writes them evenly over it), and it stays until they can be read. It stands above its box (a box at the top of the picture is the best place), or under a box too close to the header for that, and needs that room clear: no arrow, label, title, badge or stored row.

**\`cargo\` on \`send\` and \`broadcast\`** (style 2 (opt-in): use only when the task asks for style 2). \`"cargo": "envelope" | "slip" | "question"\`: the message travels as that thing, about ${2 * CARGO_RADIUS} px across, in place of its dot, and takes no step number: a letter, a slip of paper with something written on it, a question. \`{"at": "asks", "do": "send", "path": ["chat", "db"], "cargo": "question", "label": "order 42?"}\`. Keep it for the one thing the story follows; not with \`lock\`. It is far larger than a dot, so give it a clear way: no label on the arrow it takes, and no box, badge, note or title beside it (the layout lint warns).

**\`art\` on a node** (style 2 (opt-in): use only when the task asks for style 2). \`{"id": "old", "kind": "client", "label": "Old phone", "art": "plug"}\`: the box is drawn as a thing instead of its kind's symbol: ${NODE_ART.map((art) => `\`"${art}"\` (${ART_NAMES[art]})`).join(' or ')}. Its kind still gives its colour, unless \`color\` does. Three kinds of charger are \`plug\`, \`barrel\` and \`wide\`.

**\`"from"\` on a \`show\`** (style 2 (opt-in): use only when the task asks for style 2). \`{"at": "model", "do": "show", "ids": ["model"], "from": "chat"}\`: the boxes it shows come out of the box \`from\` names, growing into their places, for a part that is inside another. That box stays.

**\`"blocked": true\` on a \`send\`** (style 2 (opt-in): use only when the task asks for style 2). The message is stopped halfway along its last arrow, crossed out there, and never arrives: something that cannot reach a box, without the box itself failing. It takes no \`outcome\`.

**\`"stay": true\` on a \`note\`** (style 2 (opt-in): use only when the task asks for style 2). The note stays until a \`clear\` or another note takes its place, however long it is: a question the viewer keeps in mind while the answers are tried.

**\`"port"\` on a \`set\`** (style 2 (opt-in): use only when the task asks for style 2). \`{"at": "port", "do": "set", "id": "chat", "port": "MCP"}\`: a small labelled socket is drawn on the foot of the box, for what plugs into it. At most 8 characters, and leave the room under the box clear of its own arrows' labels.

**\`zoom\`** (style 2 (opt-in): use only when the task asks for style 2). \`{"at": "db", "do": "zoom", "ids": ["db"]}\`: the camera pushes in on what it names (boxes and group frames, up to ${max(zoom.ids, 'maxItems', 'the zoom ids')}; an arrow \`"a>b"\` is both its boxes), half there on its word, as large as fits (at most ${CAMERA.most} times, or \`"scale"\`, ${num(zoom.scale?.minimum, 'the least zoom')} to ${max(zoom.scale, 'maximum', 'the most zoom')}, as far as it fits), and holds until the next \`zoom\`. A speech bubble or note by a box it shows, up while it holds, is framed with it, so it stays whole (and the push-in is smaller); \`validate\` warns of one the view would cut. \`"ids": []\` goes back to the whole board, and the camera is back there by the end of the scene by itself. Only the picture moves: the strip's notes, big words and the captions stay. At most 3 zooms in a scene, 1.5 s apart or more, and zoom back out before a step names something the view has left. A zoom at \`"@start"\` opens the scene close, with a cut; in a scene that carries the picture on from the one before, cue it on a word instead.

**\`drop\`, \`plug\` and \`snap\`** (style 2 (opt-in): use only when the task asks for style 2). Moves whose cue is the word they land on: each starts a few frames before it, never before its scene. Up to 6 ids each. A \`drop\` or \`plug\` cued at \`"@start"\` of a later scene that draws a new picture is over before the picture is seen: cue it on a word.

- \`{"at": "customer", "do": "drop", "ids": ["customer"]}\`: the box falls into its place from above and squashes as it lands. It brings the box in, as a \`show\` does: declare it \`"hidden": true\` in a picture that is not built. A box already on the board cannot be dropped.
- \`{"at": "db", "do": "plug", "ids": ["app>db"]}\`: the arrow grows towards its second box (\`"db>app"\` grows the other way) with a plug at its head, which seats into the box with a small push and a spark. It brings the arrow and its boxes in; an arrow already there, such as a dashed one, is drawn again, solid. A scene that carries the picture on keeps it solid by restating the plug at \`"@start"\`.
- \`{"at": "old", "do": "snap", "ids": ["app>db"]}\`: the arrow strains, then breaks in its middle and its halves spring apart, lit red. It stays broken until a \`clear\`, which closes it, or a later \`plug\`, which grows the arrow in again over the break; the next scene draws it whole unless it restates the snap at \`"@start"\`. The arrow must be drawn already, and no message may cross it while it is broken.

**\`"shake": true\` on a \`fail\`, a \`stamp\`, a \`send\` or a \`snap\`** (style 2 (opt-in): use only when the task asks for style 2): the picture jolts for a moment as the box fails or the stamp comes down, as the message lands (at its last box, or at the box that is down on its way), or as the arrow breaks. For the one break that matters in a video, not for every one.

**A \`set\` that changes a box's \`kind\` to or from a hardware kind** draws the box again: the old symbol goes as the new one is drawn in, over 12 frames. It is how a picture zooms in (a data center becomes the chip inside it, a server its CPU) and back out. Any other change of kind is made at once, as in version 1. A box that is still coming in, or that the \`set\` itself brings in, is drawn in as its new kind. At \`"@start"\` of a carried scene the box is already the new kind.

**The hardware kinds** (${HARDWARE_KINDS.map((kind) => `\`${kind}\``).join(', ')}) are drawn as the things they are, and the first five run while they are highlighted, as while a message goes through them: a tower's waves pulse, a router's and a data center's lights chase, a GPU's tiny cores light in waves and a CPU's four cores in turn. So a \`highlight\` is how to make a chip compute on a word, with no message. A \`mobile\` shows what it is doing on its screen: a chat bubble with dots while it sends, a spinner while it waits for an answer, a tick in the bubble when an answer with an \`ok\` outcome reaches it.

${block(GUIDE3_HARDWARE)}

Keep it sparse. The layout lint warns when a version 2 diagram holds more than five boxes, one group frame and four small things written over them (badges, counts, notes, stored rows) at once. Split such a scene in two.

## 13. \`code\`: a panel of code

A panel with a title tab and a few short lines in a monospace face, and a strip for one note under it.

| Field | Meaning |
|---|---|
| \`title\` | What the listing is, at most ${max(code.title, 'maxLength', 'a code title')} characters: a file name, a command, a format |
| \`lines\` | ${max(code.lines, 'minItems', 'code lines')} to ${max(code.lines, 'maxItems', 'code lines')} lines of at most ${max(itemOf(code.lines!), 'maxLength', 'a code line')} characters, with their indentation. An empty string is a blank line |
| \`steps\` | See below |

| Step | Fields | On screen |
|---|---|---|
| \`show\` | \`lines\` | These lines are written in. Line numbers count from 1 |
| \`mark\` | \`lines\` | The highlighter band jumps to these lines and the others step back. An empty list takes it off |
| \`note\` | \`text\`, \`color\` | A short callout in the strip under the panel |

A line that no \`show\` names is never written. Show the outer lines first, then the lines inside as they are said, and move the \`mark\` to the line the voice is on.

${block(GUIDE3_CODE)}

## 14. \`agenda\` and \`recap\` cards: older storyboards only

The storyboards made before the template (the fixtures and the three videos of 13 December) name their parts on numbered cards: an \`agenda\` as their second scene, and a \`recap\` that ticks each card. A new video uses neither: a series refuses an \`agenda\` scene in a new narration and warns of the cards. This is how to read them.

**\`agenda\`.** One card for each part, in the order of \`parts\`. Each card comes in on its cue; a highlighter is then pulled over the titles.

| Field | Meaning |
|---|---|
| \`cards[].part\` | The part's id |
| \`cards[].at\` | When the card comes in |
| \`cards[].tag\` | Optional. One to three plain words under the title, at most ${max(agendaCard.tag, 'maxLength', 'an agenda tag')} characters |
| \`cards[].tagAt\` | Optional. When the tag is written |
| \`sweep\` | Optional. When the highlighter is pulled over the titles; left out, straight after the last card |

${block(GUIDE3_AGENDA)}

**\`recap\`.** The same cards, all there as the scene starts. Each is ticked on its cue, and its takeaway is written on it.

| Field | Meaning |
|---|---|
| \`cards[].part\` | The part's id |
| \`cards[].at\` | When the card is ticked |
| \`cards[].takeaway\` | What to remember of the part, at most ${max(recapCard.takeaway, 'maxLength', 'a takeaway')} characters |
| \`cards[].takeawayAt\` | Optional. When the takeaway is written, if not with the tick |

## 15. Commands

All of these are free except the one marked.

\`\`\`bash
npm run yts -- validate --format short3 [topic...]              # content/shorts3 against the template
npm run yts -- stills <topic> --format short3 -l en -f 0,300    # frames -> out/<topic>/en/short3/stills
npm run yts -- stills <topic> --format short3 -l en --sheet     # contact sheets -> out/<topic>/en/short3/sheets
npm run yts -- stills <topic> --format short3 -l en -t blackboard --sheet   # the same on the dark board
npm run yts -- produce <topic> --format short3 --silent -l en   # preview without a voice
npm run yts -- produce <topic> --format short3 --cached -l en   # re-render with the recorded take
npm run yts -- produce <topic> --format short3 -l en            # SPENDS about 1,000 ElevenLabs credits
npm run yts -- verify <file.mp4> --format short3                # held to "frames" of the report.json beside it
npx tsx scripts/stills.ts <storyboard.json> en <frames> <outDir> [--sheet]   # any file of either version
\`\`\`

- Plain \`validate\` checks only \`content/storyboards\`.
- \`stills\` prints each scene's frame range and step frames. With \`--sheet\` and no \`-f\` it draws a tile 12 frames after every cue.
- The request for a take is sent once and never again. If it fails with a timeout, 408 or 5xx, the take may be charged all the same: run \`npm run yts -- credits\` before producing again.
- \`upload\` and the publish job do not post a 3-minute Short yet: \`upload\` refuses one. A Short handed over by hand goes into \`content/manual-posts.json\` with its \`spokenSha256\` from the run's \`report.json\`.

## 16. Checklist

- [ ] \`schemaVersion\` is 2 and \`format\` is \`"short3"\`; the file is in \`content/shorts3\`.
- [ ] Scenes are in the template's order: hook, the teach scenes with one subscribe scene among them, why, recap, next, outro. No agenda.
- [ ] The hook is exactly one question of at most ${hookQuestionWords.warning} words that opens with "Can", then the day line ("Day <N> of learning AI, from zero to hero.", N the lesson's day in words), then "${hookLine}"
- [ ] The question is literally true, concrete, free of acronyms (but AI) and of the video's \`terms\`, and the video answers it; in a series it asks back the \`next\` question of the episode before, with no "last time".
- [ ] The written hook line says the same question in ${writtenHookWords} words or fewer.
- [ ] By 3 s both sides of the paradox are on the board; a step lands on "Want" and on "Here's".
- [ ] No spoken plan, part number, "first part", "in this video", "to recap", or list read out by number.
- [ ] The running example is anchored once, before any use, and travels the whole picture.
- [ ] Every new word has a gloss of three to six words and is listed in \`terms\`; no sentence over ${sentenceWords} words.
- [ ] Every \`teach\` scene names its part; parts are taught in order, each in one run, named like chapter labels.
- [ ] The subscribe line starts ${clock(subscribeStart.min)} to ${clock(subscribeStart.max)}, right after the fix has been shown, and a re-hook question follows it.
- [ ] A \`why\` scene asks the hook back; the \`recap\` answers it in three or four sentences over the story's picture, with no numbers, and writes one short note for each sentence, ${SUMMARY_LINES_MOST} at most: the lines of its summary.
- [ ] The next scene writes the open question as its note, in a few words, cued on the question's first word: the next case.
- [ ] The next scene is a cliffhanger of ${nextChars.warning.min} to ${nextChars.warning.max} characters that ends on a question mark; the outro is "${outroLine(GUIDE3_CHANNEL)}", its topic at most ${outroTopicChars} characters, the next lesson's title after the last video of a day.
- [ ] The ending is the standard one, with its tags: "${GUIDE3_ENDING}", heard for ${endingSeconds.warning} s or more.
- [ ] About one delivery tag a scene, where the mood turns, and a [pause] before a reveal; never more than ${TAG_RULES.mostPerScene} in a scene, and none on screen.
- [ ] ${narrationChars.min} to ${narrationChars.max} spoken characters for ${budget.scenes} scenes, about ${perScene} fewer for each scene more and more for each scene fewer; the outro is spoken for ${minOutroSeconds} s or more.
- [ ] Every scene has a step at \`"@start"\` or on its first words, and a step every 25 to 35 characters.
- [ ] Every box of a built diagram is named by a step; every line of a code panel by a \`show\`.
- [ ] Nothing the viewer must read is in the outro's picture.
- [ ] \`validate --format short3 <topic>\` prints no error and no warning.
- [ ] The contact sheets were looked at on the white board and on the dark one.
`;
}
