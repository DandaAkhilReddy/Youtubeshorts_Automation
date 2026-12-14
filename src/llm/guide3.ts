/**
 * The guide to the storyboard of a 3-minute Short (schemaVersion 2, content/shorts3), for whoever writes one by
 * hand. docs/STORYBOARD_GUIDE_3MIN.md is this text, written by `npm run guide`; tests/llm/guide3.test.ts fails
 * while that file is stale.
 *
 * It is a chapter of its own, not a part of `storyboardGuide()`: that text is also the prompt the 59-second
 * storyboards are written from, and stays as it is. Everything a version 2 storyboard shares with version 1 (cue
 * markers, the four pictures, the layout rules, the language rules, the YouTube text) is said there and only
 * pointed at here. The numbers come from the template's rules and the schemas, so they cannot drift from them.
 */
import {z} from 'zod';
import type {SpokenBrand} from '../core/brand';
import {FORMATS} from '../core/format';
import {LANGUAGE_INFO} from '../core/languages';
import {
  SCENE_ROLES,
  VISUAL_V2_TYPES,
  agendaVisualSchema,
  codeVisualSchema,
  countStepSchema,
  partSchema,
  recapVisualSchema,
  storyboardV2Schema,
  type SceneRole,
  type SceneV2,
} from '../core/storyboard';
import {ESTIMATED_PAUSE_S} from '../core/timing';
import {SHORT3_RULES} from '../core/validate';

type Json = Record<string, unknown>;
const json = (schema: z.ZodType): Json => z.toJSONSchema(schema) as Json;
const props = (node: Json): Record<string, Json> => node.properties as Record<string, Json>;
const itemOf = (node: Json): Json => node.items as Json;
const num = (value: unknown, what: string): number => {
  if (typeof value !== 'number') throw new Error(`The 3-minute guide expected a number for ${what}`);
  return value;
};

/** The pace the 3-minute budget is written for: the channel's recorded voice reads at nine tenths of the language's rate. */
export const GUIDE3_PACE = 0.9;

/** An agenda, as the guide shows one. */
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
  narration: {en: 'Three parts. {one}Why one server breaks, {two}how a balancer shares the load, {three}and how it skips a {sick}sick server. {all}All of it in three minutes.'},
};

/** A recap of the same parts. */
export const GUIDE3_RECAP: SceneV2 = {
  id: 'recap',
  role: 'recap',
  visual: {
    type: 'recap',
    cards: [
      {part: 'one', at: 'single', takeaway: 'A single point of failure', takeawayAt: 'one'},
      {part: 'share', at: 'spreads', takeaway: 'Requests spread over copies', takeawayAt: 'two'},
      {part: 'health', at: 'route', takeaway: 'Sick servers get no traffic', takeawayAt: 'three'},
    ],
  },
  narration: {en: 'Three things to keep. {one}One server alone is a {single}single point of failure. {two}A load balancer {spreads}spreads requests over the copies. {three}And health checks let it {route}route around a server that breaks.'},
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
 * What the narration of the channel's 3-minute Shorts says the same way in every video, as config/channel.json has it
 * (`brand.spokenName`, `brand.hookLine`, `brand.subscribeLine`): the lines the guide asks for. tests/llm/guide3.test.ts
 * fails when the config says otherwise.
 */
export const GUIDE3_CHANNEL = {
  spokenName: 'Doctor Agent Chains',
  hookLine: "Want to know how? Here's how.",
  subscribeLine: 'If this is helping, tap subscribe.',
} as const satisfies Required<SpokenBrand>;

/**
 * The opening and ending of video 1, What Is MCP? (content/shorts3/what-is-mcp.json), as it is spoken: the series'
 * example of each of its lines, by the role of the scene that says it.
 */
export const GUIDE3_SERIES = {
  hook: 'Why can your AI chat app write a poem, but not find order forty two in your database? Nothing connects the two. MCP does.',
  agenda: 'Three parts: the problem, what MCP is, and how your app finally finds that order.',
  subscribe: 'If this is helping, tap subscribe.',
  next: 'The server found order forty two, but never saw your whole chat. How?',
  outro: 'Next episode: host, client, server. Subscribe to Doctor Agent Chains to follow the series.',
} as const satisfies Partial<Record<SceneRole, string>>;

/**
 * The chapter on the opening and ending every video of the series shares: the owner's template, line by line, video
 * 1's lines, and what `validate` checks of them. The numbers it checks come from `SHORT3_RULES.series`; the others (how
 * long the hook and the agenda are, how long the next topic and the open question) are the template's, for the writer.
 */
function seriesChapter(): string {
  const {hookQuestionWords, nextChars, outroSeconds} = SHORT3_RULES.series;
  const {warning, error} = nextChars;
  const {spokenName, subscribeLine} = GUIDE3_CHANNEL;
  const line = (role: keyof typeof GUIDE3_SERIES): string => `| \`${role}\` | ${GUIDE3_SERIES[role]} |`;
  return `## 4. The series: one opening, one ending

Every 3-minute Short opens and ends the same way, so that the three videos of a day read as one series and each ending makes the viewer curious about the next. The channel's name as the voice says it and its subscribe line are settings: \`brand.spokenName\` and \`brand.subscribeLine\` in \`config/channel.json\`. A channel that has either is a series, and \`validate --format short3\` holds every storyboard to the checks the last table of this section lists, as \`stills\` and \`produce\` do before they draw or spend anything. The rest of the template (how long the hook and the agenda are, the open question's one to eight words, the next topic's 22 characters) is for the writer to keep. Video 1, \`content/shorts3/what-is-mcp.json\`, is the model.

| Scene | How long | What it says |
|---|---|---|
| \`hook\` | 8 to 10 s: 115 to 140 spoken characters | Three sentences: "Why can [the running example] [what already works], but [not / never] [what today's video closes]? [The cause, six words or fewer.] [Today's concept named as the answer, six words or fewer.]" |
| \`agenda\` | about 5.5 s | "Three parts: [part one], [part two], and [part three]." |
| \`subscribe\` | the line | The channel's line, word for word: "${subscribeLine}" |
| \`next\` | 4 to 5 s: ${warning.min} to ${warning.max} spoken characters | "[What the running example just did, and the twist the next episode explains.] [The open question, one to eight words]?" |
| \`outro\` | ${outroSeconds.min} to ${outroSeconds.max} s, over the full subscribe card | "Next episode: [the next topic, at most 22 characters]. Subscribe to ${spokenName} to follow the series." After the last video of a lesson: "Next lesson: [the next lesson's title]. Subscribe to ${spokenName} to follow the series." |

Video 1 says, with its cue markers left out:

| Scene | Narration |
|---|---|
${line('hook')}
${line('agenda')}
${line('subscribe')}
${line('next')}
${line('outro')}

- **The hook asks back the open question.** Its first sentence is a question of at most ${hookQuestionWords.warning} words: the one the \`next\` scene of the episode before left open, asked as if for the first time. Never open with "last time", a greeting or a welcome, the channel's name or an episode number, even after whom it speaks to ("Guys, last time..."): a viewer who comes from the feed must never feel behind. Words of the running example are its own: "Why can episode one of your show stream at once...?" opens on the question.
- **The next scene is the open loop.** What the running example just did, the twist the next episode explains, and a short question to end on. It ends on a question mark, and the next video's hook asks it back.
- **The outro says what comes next, then asks to subscribe** to the channel by the name the voice says: "${spokenName}", never "Dr. AgentChains", which a voice could misread at "Dr." or read as one joined word.
- **In Hindi and Telugu** the narrator says these lines in their own words, and the channel's name as it is, in Latin letters.

What \`validate --format short3\` checks of it:

| Check | Level |
|---|---|
| The hook's first sentence is a question: it ends on a question mark | error |
| The hook's first sentence has at most ${hookQuestionWords.warning} words (English) | warning; an error over ${hookQuestionWords.error} |
| The hook does not open with a greeting, the episode before ("last time", "in the last episode"), the channel's name or an episode number; the name counts anywhere in the first sentence | error |
| The subscribe scene says \`brand.subscribeLine\` word for word (English) | warning |
| The next scene ends on a question mark | error |
| The next scene is ${warning.min} to ${warning.max} spoken characters | warning; an error under ${error.min} or over ${error.max} (a warning once the narration is voiced) |
| The outro starts with "Next episode:" or "Next lesson:" (English) | error |
| The outro says the phrase "Subscribe to ${spokenName}": \`brand.spokenName\` right after "Subscribe to", in quotes or not (English); in Hindi and Telugu, it says \`brand.spokenName\` | error |
| The outro is estimated at ${outroSeconds.min} to ${outroSeconds.max} s | warning |

Hindi and Telugu are checked for what does not hang on English words: the hook's question mark and its opening (the English words code-mixed narration uses, and a few plain words of their own), the channel's name, the next scene's question mark and length, and how long the outro is.

`;
}

const block = (value: unknown): string => ['```json', JSON.stringify(value, null, 2), '```'].join('\n');
const clock = (seconds: number): string => `${Math.floor(seconds / 60)}:${String(Math.round(seconds % 60)).padStart(2, '0')}`;

export function short3Guide(): string {
  const format = FORMATS.short3;
  if (format.length.kind !== 'fitted') throw new Error('The 3-minute guide is written for a format that fits its narration');
  const {narrationChars, maxEstimatedSeconds, subscribeStart, minSubscribeSeconds, minOutroSeconds, still} = SHORT3_RULES;
  const rate = LANGUAGE_INFO.en.charsPerSecond * GUIDE3_PACE;
  const at = (seconds: number): number => Math.round((seconds * rate) / 10) * 10;

  const board = props(json(storyboardV2Schema));
  const part = props(json(partSchema));
  const agendaCard = props(itemOf(props(json(agendaVisualSchema)).cards!));
  const recapCard = props(itemOf(props(json(recapVisualSchema)).cards!));
  const code = props(json(codeVisualSchema));
  const count = props(json(countStepSchema));
  const max = (node: Json | undefined, key: 'maxLength' | 'maxItems' | 'minItems' | 'maximum', what: string): number => num(node?.[key], what);

  return `# Storyboard guide: the 3-minute Short

This is the chapter for a storyboard of **schemaVersion 2**: a ${format.name} of ${format.length.minSeconds} to ${format.length.maxSeconds} seconds, in \`content/shorts3/<topicId>.json\`. Read \`docs/STORYBOARD_GUIDE.md\` first. Everything it says about cue markers, the pictures \`diagram\`, \`sequence\`, \`ring\` and \`log\`, their layout rules, on-screen text, language, accuracy and the YouTube text holds here too. This chapter says only what is different. A 59-second storyboard (schemaVersion 1, \`content/storyboards\`) can use none of it.

Two fixtures are valid models of the pictures and the budget: \`tests/fixtures/shorts3/every-picture.json\` (every new picture, no warning) and \`tests/fixtures/shorts3/load-balancing.json\`. Both are older than the series' opening and ending (section 4), which video 1, \`content/shorts3/what-is-mcp.json\`, shows.

## 1. What is different

| | 59-second Short | 3-minute Short |
|---|---|---|
| File | \`content/storyboards/<topicId>.json\` | \`content/shorts3/<topicId>.json\` |
| \`schemaVersion\` | 1 | 2, with \`"format": "short3"\` |
| Length | exactly 59.000 s | as long as its narration: ${format.length.minSeconds} to ${format.length.maxSeconds} s |
| Scenes | free | ${max(board.scenes, 'minItems', 'scenes')} to ${max(board.scenes, 'maxItems', 'scenes')}, each with a \`role\`, in the order of the template |
| Parts | none | ${max(board.parts, 'minItems', 'parts')} to ${max(board.parts, 'maxItems', 'parts')} numbered \`parts\`; the header names the one being taught |
| Pictures | \`diagram\`, \`sequence\`, \`ring\`, \`log\` | those, and \`agenda\`, \`recap\`, \`code\` |
| Diagram | whole from the start | built as it is explained; a \`count\` step |
| End | the channel's end card | the subscribe card, over the outro, to the last frame |
| Commands | as in the guide | the same, each with \`--format short3\` |

## 2. The fields

\`\`\`json
{
  "schemaVersion": 2,
  "format": "short3",
  "topicId": "load-balancing",
  "title": "Load Balancing",
  "kicker": "Scaling",
  "parts": [
    {"id": "one", "title": "One server breaks"},
    {"id": "share", "title": "Share the load"},
    {"id": "health", "title": "Skip a sick server"}
  ],
  "scenes": [],
  "youtube": {"en": {"title": "", "description": "", "tags": [], "hashtags": []}}
}
\`\`\`

(The scenes and the YouTube text are left out here.)

- \`topicId\`, \`title\`, \`kicker\`, \`hook\`, \`persona\` and \`youtube\` are as in version 1.
- \`parts\`: each is \`{id, title}\`. The title is at most ${max(part.title, 'maxLength', 'a part title')} plain Latin characters. It is drawn on the agenda and recap cards and, as "1 · title", under the header while that part is taught.
- \`scenes\`: each is \`{id, role, part?, visual, narration}\`. \`role\` is one of ${SCENE_ROLES.map((role) => `\`${role}\``).join(', ')}. \`visual\` is one of ${VISUAL_V2_TYPES.map((type) => `\`${type}\``).join(', ')}.
- The episode number in the header comes from \`content/lessons.json\`, by \`topicId\`. A topic that is not listed there has none.
- The YouTube text must not call the video a 59-second one: \`validate\` warns on "59 seconds", "59s" and "59-second".

## 3. The template

Every 3-minute Short has the same order. \`validate --format short3\` refuses any other.

| Scene | \`role\` | What it does | Usual picture |
|---|---|---|---|
| first | \`hook\` | Asks the question the video answers (section 4) | Something already moving |
| second | \`agenda\` | Names the parts | \`agenda\` |
| then | \`teach\` | The scenes of part 1, then part 2, and so on | \`diagram\`, \`code\`, \`sequence\`, \`ring\`, \`log\` |
| among them, once | \`subscribe\` | The channel's subscribe line (section 4) | The picture of the part it sits in |
| third from the end | \`recap\` | One thing to remember of each part | \`recap\` |
| second from the end | \`next\` | The open question the next video answers (section 4) | A small \`diagram\` |
| last | \`outro\` | Names the next episode and asks to subscribe (section 4) | Any: the closing card covers it |

Rules of the order:

- Every \`teach\` scene names its \`part\`. The \`subscribe\` scene may name one, to keep that part's picture on the board. No other role may.
- Parts are taught in the order of \`parts\`, each in one unbroken run of scenes, each by at least one \`teach\` scene.
- There is exactly one \`subscribe\` scene, and it is among the \`teach\` scenes.
- **The first sentence of the hook** ends in a question mark, or has a word for a failure (crash, fails, wrong, never, can't and the like). When unsure, ask a question. In a series it is a question (section 4).
- **The outro's picture is not seen.** The full subscribe card comes on the outro's first word and stays to the last frame; the picture under it is cleared. Do not put anything the viewer has to read in the outro's picture. Give it a step at \`"@start"\` all the same.
- A small subscribe button is tapped in the strip under the picture during the \`subscribe\` scene. The picture stays.
- **Every Short is also a chapter of its day's lesson** (\`content/lessons.json\`, \`yts lesson\`): one long video of the day's three Shorts, cut from their recorded takes. It leaves the \`subscribe\` scene out of every chapter but the first, and the \`next\` and \`outro\` scenes out of every chapter but the last. So the \`subscribe\` scene adds nothing to the picture that the scene after it goes on from, the \`recap\` closes what the Short teaches, and the \`hook\` of the next Short may ask back the question this \`next\` line poses.

${seriesChapter()}## 5. The budget

The numbers are for the channel's recorded English voice, which reads about ${rate.toFixed(1)} characters a second (pace ${GUIDE3_PACE}), with ${ESTIMATED_PAUSE_S} s between scenes. They are estimates: the real length is known only from the take.

| What | Limit |
|---|---|
| Spoken characters in all (spaces counted, cue markers not) | ${narrationChars.min} to ${narrationChars.max} |
| Estimated length | at most ${maxEstimatedSeconds} s |
| The subscribe line starts | between ${clock(subscribeStart.min)} and ${clock(subscribeStart.max)}: about ${at(subscribeStart.min)} to ${at(subscribeStart.max)} characters in |
| The subscribe line is spoken for | about ${minSubscribeSeconds} s or more (a warning under it) |
| The outro is spoken for | at least ${minOutroSeconds} s: about ${Math.ceil(minOutroSeconds * rate)} characters |
| The picture stands without a step | never over ${still.errorSeconds} s (an error); ${still.warningSeconds} to ${still.errorSeconds} s is a warning |

A script that is too long cannot be fixed in the mix: a take that does not fit in ${format.length.maxSeconds} s is refused after it is paid for. A script that is too short gives a video of ${format.length.minSeconds} s whose closing card holds for the time left over. Stay inside the budget.

## 6. Movement

Something new is drawn about every 2 seconds. This is the rule a first draft breaks most.

- **A scene change is not a step.** Put a step on \`"@start"\`, or on the first words, of every scene.
- Cue a step about every 25 to 35 characters of narration.
- Steps that count: every step of a diagram, ring, log or code panel, every message of a sequence, every card, tag, takeaway and sweep of an agenda or a recap. The subscribe animations count for their whole time.
- A \`send\` takes longer the longer its arrows are, and a \`count\` of several messages is a stream, not a burst. A \`send\` with a high \`count\`, or a path of several hops, can run past the next cue. Look at such a scene on a contact sheet.
- Run \`validate --format short3 <topic>\`; it names each still stretch with its times. Then look at the contact sheets.

## 7. \`diagram\` in a 3-minute Short

It is the diagram of version 1 with two additions.

**\`build\`.** A \`teach\` scene's diagram starts empty. A box, an arrow or a group frame comes in when a step first names it: a \`show\`, a message along it, a highlight, a badge, a count. What the scene before left standing in the same picture stays. So order the steps as the picture should grow, and name every box in some step, or it never appears. \`"build": false\` shows the whole picture at once; any scene that is not a \`teach\` scene does that anyway.

**\`count\`.** A number that counts up on a box, where a badge would be. It replaces the badge of that box.

| Field | Meaning |
|---|---|
| \`id\` | The box |
| \`to\` | Where it ends, 0 to ${max(count.to, 'maximum', 'count.to')} |
| \`from\` | Where it starts; 0 unless given |
| \`unit\` | Written straight after the number, at most ${max(count.unit, 'maxLength', 'count.unit')} characters: "ms", "%", "/s", "x" |
| \`color\` | As for a badge |

${block(GUIDE3_DIAGRAM)}

Keep it sparse. The layout lint warns when a version 2 diagram holds more than five boxes, one group frame and four small things written over them (badges, counts, notes, stored rows) at once. Split such a scene in two.

## 8. \`agenda\`: the parts on cards

One card for each part, in the order of \`parts\`. Each card comes in on its cue; a highlighter is then pulled over the titles.

| Field | Meaning |
|---|---|
| \`cards[].part\` | The part's id |
| \`cards[].at\` | When the card comes in: about a second after the one before |
| \`cards[].tag\` | Optional. One to three plain words under the title, at most ${max(agendaCard.tag, 'maxLength', 'an agenda tag')} characters |
| \`cards[].tagAt\` | Optional. When the tag is written, for a card that is talked about for a while |
| \`sweep\` | Optional. When the highlighter is pulled over the titles; left out, straight after the last card |

${block(GUIDE3_AGENDA)}

## 9. \`recap\`: the same cards, ticked

All cards are there as the scene starts. Each is ticked on its cue, and its takeaway is written on it. A ticked card steps back when the next is talked about.

| Field | Meaning |
|---|---|
| \`cards[].part\` | The part's id |
| \`cards[].at\` | When the card is ticked |
| \`cards[].takeaway\` | What to remember of the part, at most ${max(recapCard.takeaway, 'maxLength', 'a takeaway')} characters |
| \`cards[].takeawayAt\` | Optional. When the takeaway is written, if not with the tick |

${block(GUIDE3_RECAP)}

## 10. \`code\`: a panel of code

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

## 11. Commands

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
- \`upload\` and the publish job do not post a 3-minute Short yet: \`upload\` refuses one.

## 12. Checklist

- [ ] \`schemaVersion\` is 2 and \`format\` is \`"short3"\`; the file is in \`content/shorts3\`.
- [ ] Scenes are in the template's order: hook, agenda, the teach scenes with one subscribe scene among them, recap, next, outro.
- [ ] Every \`teach\` scene names its part; parts are taught in order, each in one run.
- [ ] The hook's first sentence is a question or names a failure.
- [ ] The series' lines follow section 4: a hook whose first sentence is its question, in ${SHORT3_RULES.series.hookQuestionWords.warning} words or fewer, and opens on nothing else; the channel's subscribe line; a next scene of ${SHORT3_RULES.series.nextChars.warning.min} to ${SHORT3_RULES.series.nextChars.warning.max} characters that ends on a question mark; an outro that starts "Next episode:" or "Next lesson:" and ends "Subscribe to ${GUIDE3_CHANNEL.spokenName} to follow the series."
- [ ] ${narrationChars.min} to ${narrationChars.max} spoken characters; the subscribe line starts ${clock(subscribeStart.min)} to ${clock(subscribeStart.max)}; the outro is spoken for ${minOutroSeconds} s or more.
- [ ] Every scene has a step at \`"@start"\` or on its first words, and a step every 25 to 35 characters.
- [ ] Every box of a built diagram is named by a step; every line of a code panel by a \`show\`.
- [ ] Nothing the viewer must read is in the outro's picture.
- [ ] \`validate --format short3 <topic>\` prints no error and no warning.
- [ ] The contact sheets were looked at on the white board and on the dark one.
`;
}
