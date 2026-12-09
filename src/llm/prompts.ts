/**
 * The words sent to the model.
 *
 * The system prompt is the same for every request (the guide and the schema), so
 * it is cached once per run and each request only adds its own short brief.
 */
import {DURATION_SECONDS} from '../core/constants';
import {LANGUAGE_INFO, type Language} from '../core/languages';
import {parseNarration} from '../core/narration';
import type {Storyboard} from '../core/storyboard';
import {storyboardJsonSchema} from '../core/validate';
import type {Topic} from '../pipeline/topics';
import {DEFAULT_PERSONA, type Narrator} from '../tts/persona';
import {narrationBudget, spokenLength} from './budget';
import {HOOK_MAX_WORDS, readableJson, storyboardGuide, wordsFor} from './guide';
import {EVERY_TONE, TONES} from './tone';

/** Scene count assumed when budgeting a storyboard that does not exist yet. */
const EXPECTED_SCENES = 5;

export function systemPrompt(): string {
  return `You are the script writer for a daily YouTube Shorts series that explains one distributed-systems concept in ${DURATION_SECONDS} seconds with an animated diagram. Each video is rendered from a storyboard: a JSON document that describes the diagram, the steps that animate it and the narration that drives those steps. One storyboard produces an English, a Hindi and a Telugu video.

Storyboards are rendered automatically, so they have to be right as written: technically accurate, moving from the first second to the last, and exactly in the format described here. A validator checks every reply. When it finds problems you are shown its report and asked for a corrected version.

The guide between the <storyboard_guide> tags is the full specification of the format and of what makes a storyboard good.

<storyboard_guide>
${storyboardGuide()}
</storyboard_guide>

This is the JSON Schema of a storyboard. It decides field names and limits, and a field it does not list is an error.

<storyboard_json_schema>
${JSON.stringify(storyboardJsonSchema())}
</storyboard_json_schema>

Every reply is exactly one JSON value, as the request describes it: no Markdown code fence and no text before or after.`;
}

const topicBlock = (topic: Topic): string => `<topic>\n${readableJson(topic)}\n</topic>`;

/** Who a narrator is, in the words the requests use. */
const narratorName = (narrator: Pick<Narrator, 'persona' | 'name'>): string =>
  narrator.persona === DEFAULT_PERSONA ? "the channel's default narrator" : `${narrator.name} (persona "${narrator.persona}")`;

/**
 * Who speaks a narration and how: the narrator, the rules of its tone and the
 * owner's note on its style. Every request that writes or rewrites a narration
 * carries the one for that narration's language.
 */
export function narratorBrief(narrator: Narrator, language: Language): string {
  const tone = TONES[narrator.tone];
  return [
    '<narrator>',
    `The ${LANGUAGE_INFO[language].name} narration is spoken by ${narratorName(narrator)}, in the ${narrator.tone} tone (section 10 of the guide).`,
    `Who is talking: ${tone.speaker}`,
    ...(narrator.style ? [`How this narrator talks, in the channel's own words (the rules below still apply): ${narrator.style}`] : []),
    'In this tone the narration:',
    ...tone.does.map((line) => `- ${line}`),
    'It never:',
    ...tone.never.map((line) => `- ${line}`),
    'In every tone:',
    ...EVERY_TONE.map((line) => `- ${line}`),
    '</narrator>',
  ].join('\n');
}

/** Said with a budget when the narrator's voice was measured faster or slower than the language's rate, so the number is not taken for a mistake. */
const paceNote = (narrator: Pick<Narrator, 'pace'>, language: Language): string =>
  narrator.pace === 1 ? '' : ` This narrator's voice speaks at ${narrator.pace} times the usual ${LANGUAGE_INFO[language].name} rate, and this budget is for that voice.`;

export function englishRequest(input: {topic: Topic; recentTitles: readonly string[]; narrator: Narrator}): string {
  // At the pace of the narrator's own voice: a slower voice fits fewer characters into the same seconds.
  const budget = narrationBudget('en', EXPECTED_SCENES, input.narrator.pace);
  const recent =
    input.recentTitles.length > 0
      ? `\n\nThese are the YouTube titles of the most recent videos in the series. Give this video a title that reuses neither their wording nor their pattern.\n\n<recent_titles>\n${input.recentTitles.map((title) => `- ${title}`).join('\n')}\n</recent_titles>`
      : '';
  return `Write the storyboard for today's topic, in English only. Hindi and Telugu are added afterwards by a writer who sees your scenes and cue markers and cannot change them.

${topicBlock(input.topic)}

${narratorBrief(input.narrator, 'en')}

- \`topicId\`, \`title\` and \`kicker\` are the topic's \`id\`, \`title\` and \`kicker\`, unchanged.
- \`hook\` is yours to write: at most ${HOOK_MAX_WORDS} words that state the stake of the first scene. It is on screen in the video of every language, whoever narrates it, so it stays a plain stake line in every tone.
- Write the English narration for the narrator above. Leave \`persona\` out: the pipeline records who narrates.
- \`keyPoints\` are the facts the narration has to get across, in that order. \`visualHint\` says what to draw, and \`visuals\` lists the visual types that suit this topic.
- Every scene's \`narration\` has only \`en\`, and \`youtube\` has only \`en\`.
- The Hindi and Telugu narrations will have to carry your cue markers in the same order, so put each marker before a word those sentences will also contain. That is usually the English technical term.
- Aim for about ${budget.target} characters of spoken English in total (about ${wordsFor('en', budget.target)} words), and no more than ${budget.max}.${paceNote(input.narrator, 'en')}${recent}

Reply with the complete storyboard as one JSON object.`;
}

const cueLine = (storyboard: Storyboard): string =>
  storyboard.scenes
    .map((scene) => {
      const order = parseNarration(scene.narration.en).order;
      return `  - ${scene.id}: ${order.length > 0 ? order.map((id) => `{${id}}`).join(' ') : 'no markers'}`;
    })
    .join('\n');

export function languageRequest(input: {
  topic: Topic;
  storyboard: Storyboard;
  language: Language;
  narrator: Narrator;
  /** Who the English was written for, when that is known. Said only when its tone differs from this narration's. */
  englishNarrator?: Pick<Narrator, 'persona' | 'name' | 'tone'> | null;
}): string {
  const info = LANGUAGE_INFO[input.language];
  const scenes = input.storyboard.scenes.length;
  const budget = narrationBudget(input.language, scenes, input.narrator.pace);
  const english = input.storyboard.scenes.reduce((sum, scene) => sum + spokenLength(scene.narration.en), 0);
  const {narrator, englishNarrator} = input;
  const otherTone =
    englishNarrator && englishNarrator.tone !== narrator.tone
      ? `\n- The English was written for ${narratorName(englishNarrator)} in the ${englishNarrator.tone} tone. Yours is for ${narratorName(narrator)} in the ${narrator.tone} tone: keep every fact and every cue marker, and say it the way your narrator would.`
      : '';
  return `Add the ${info.name} version to this storyboard. The picture is finished and will not change. You are writing what the ${info.name} voice says over it, and the YouTube text for the ${info.name} channel.

${topicBlock(input.topic)}

<storyboard>
${readableJson(input.storyboard)}
</storyboard>

${narratorBrief(narrator, input.language)}

Reply with one JSON object of this shape, with one \`narration\` entry per scene, in the storyboard's order:

{"narration": [{"sceneId": "<the scene's id>", "text": "<${info.name} narration with cue markers>"}], "youtube": {"title": "...", "description": "...", "tags": ["..."], "hashtags": ["#..."]}}

- Style: ${info.style}
- Write it the way a ${info.name}-speaking developer would explain this picture to a colleague, starting from what each scene shows, in the narrator's tone. It must say what the English says, with the same facts, but it should not read as a translation.${otherTone}
- Each scene's text carries exactly the cue markers of that scene's English narration, each one once and in the same order:
${cueLine(input.storyboard)}
- Put each marker immediately before the word that names what its step shows. When the natural word order would swap two markers, move a marker to an earlier word or rephrase.
- Aim for about ${budget.target} characters of spoken ${info.name} in total (about ${wordsFor(input.language, budget.target)} words), and no more than ${budget.max}.${paceNote(narrator, input.language)} Cue markers do not count, spaces do. The English is ${english} characters; give each scene about the same share of the total as it has in English.
- \`youtube\` follows section 12 of the guide for a ${info.name} video.`;
}

export function shortenRequest(input: {
  storyboard: Storyboard;
  language: Language;
  actualSeconds: number;
  targetSeconds: number;
  /** Total spoken characters the rewritten narration may have. */
  allowedChars: number;
  /** Who speaks the narration being shortened. Its tone stays. */
  narrator: Narrator;
}): string {
  const {storyboard, language} = input;
  const info = LANGUAGE_INFO[language];
  const ratio = input.targetSeconds / input.actualSeconds;
  const percent = Math.max(1, Math.round((1 - ratio) * 100));
  // The picture and the narration being rewritten are all the writer needs; other languages would only invite translation.
  const view = {
    title: storyboard.title,
    scenes: storyboard.scenes.map((scene) => ({
      id: scene.id,
      visual: scene.visual,
      narration: language === 'en' ? {en: scene.narration.en} : {en: scene.narration.en, [language]: scene.narration[language]},
    })),
  };
  const lengths = storyboard.scenes
    .map((scene) => {
      const now = spokenLength(scene.narration[language] ?? '');
      return `  - ${scene.id}: ${now} now, about ${Math.floor(now * ratio)}`;
    })
    .join('\n');
  const total = storyboard.scenes.reduce((sum, scene) => sum + spokenLength(scene.narration[language] ?? ''), 0);
  return `The ${info.name} narration of this storyboard is too long. Recorded, it runs ${input.actualSeconds.toFixed(1)} seconds, and it has to fit in ${input.targetSeconds.toFixed(1)}. Rewrite the ${info.name} narration of every scene so that the whole is about ${percent} percent shorter. Nothing else in the storyboard changes.

<storyboard>
${readableJson(view)}
</storyboard>

Spoken characters per scene (cue markers do not count, spaces do):
${lengths}
  - total: ${total} now, at most ${input.allowedChars}

${narratorBrief(input.narrator, language)}

- Shorten every scene by about the same proportion, so the picture keeps its rhythm.
- Keep every cue marker, each one once, in the same order, and still immediately before the word that names what its step shows.
- Keep the meaning and every fact. Cut filler, merge sentences, choose shorter words. Do not drop a step of the explanation or the takeaway, and do not add anything.
- Keep the narrator's tone. When something has to go, a joke goes before a fact.
- Do not cut much more than asked: a narration that ends early leaves the video silent.
- Style: ${info.style}

Reply with one JSON object of this shape, with one entry per scene, in order:

{"narration": [{"sceneId": "<the scene's id>", "text": "<shortened ${info.name} narration with cue markers>"}]}`;
}

/** Appended to a request when the previous reply could not be used. */
export function repairNote(input: {previousReply: string | null; report: string}): string {
  const previous = input.previousReply === null ? '' : `\n\n<previous_attempt>\n${input.previousReply}\n</previous_attempt>`;
  return `${previous}

Your previous attempt at this request was checked. This is the report:

<validator_report>
${input.report}
</validator_report>

Send the whole JSON value again. Fix every ERROR. Fix every IMPROVE item too, unless that would break something that already works. Change only what the report calls for.`;
}
