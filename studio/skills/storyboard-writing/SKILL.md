---
name: storyboard-writing
description: How to write or repair a storyboard for the Akhilreddydanda channels with the youtube-shorts MCP tools, from curriculum topic to a validated, previewed storyboard in every language the channels publish in (the languages in config/channel.json, English alone for now), each in its narrator's tone. Points to docs/STORYBOARD_GUIDE.md as the authority instead of repeating it. Read it before writing, repairing, designing or judging a storyboard.
---

# Writing a storyboard

**The authority is `docs/STORYBOARD_GUIDE.md`** (also returned by `get_storyboard_guide`; pass `includeSchema: true` for the JSON Schema). It is generated from the code, so it is always current, and it wins over anything here. Read all of it at the start of every run in which you write, design or judge a storyboard. This skill is only the order of work, who does what, and the mistakes that send storyboards back.

## Who does what

| Step | Who | What they may change |
|---|---|---|
| Write | Writer | Everything in the storyboard |
| Design pass | Designer | The picture: diagram, labels, groups, notes, the `hook`. Never a narration |
| Reviews | Hindi and Telugu reviewers, Researcher, Compliance, Marketer | Nothing. They post verdicts and exact replacement texts on their own tasks |
| Final check | Judge | Nothing. The Judge sends repairs back and puts what passes on the week's branch |
| Repairs | Writer for words and YouTube texts, Designer for the picture | What the repair task lists |

One agent edits a storyboard at a time, in the order the tasks' blockers set.

## The order of work for the Writer

1. **Know the topic.** `get_storyboard` for the topic id (there may already be a draft), and the topic's entry in `content/curriculum.json`: its `summary`, `keyPoints` (cover them, in order, and nothing more), `visualHint` and `visuals`. Your task gives the day, the visual type, the narrator per language and the SEO keywords.
2. **Plan before writing.** One idea per scene, following the beat order of the guide: hook, problem, mechanism, failure or edge case, takeaway. Decide what the viewer sees in each scene before writing a word of narration.
3. **Draft.** Write the storyboard JSON yourself from the guide. `write_storyboard` can give you a first draft when the project's own writer has model credentials in your environment, but it spends tokens outside your Paperclip budget and its draft is yours to check line by line; if it fails for credentials, do not look for keys.
4. **Validate until clean.** `validate_storyboard` with the whole object. Fix every error; read every warning. It checks the schema, the references, the cue markers in every language, the narration length against 59 seconds, label fit and overlaps, exactly as the renderer will draw them.
5. **Save.** `save_storyboard` writes `content/storyboards/<topicId>.json`, only when there are no errors.
6. **Look at it.** `preview_frames` for `en`, then for Hindi and Telugu when the channels publish in them (`languages` in `config/channel.json`; English alone for now), and look at every image (the frame-review skill lists what to look for). Without a recorded voice, timing is estimated from text length; the result says so. When a still is not enough, `produce_short` with voice `"silent"` renders the whole motion for free.
7. **Hand over** with the note your instructions describe.

## English first, then Hindi and Telugu

Write the English first. Write Hindi and Telugu only for the channels that publish in them (`languages` in `config/channel.json`; English alone for now), and then **natively** from what each scene shows, the way a developer would explain it to a colleague in that language: native script, code-mixed, technical terms in English in Latin letters, spelled exactly like the labels on screen. The facts, the order and the cue markers match the English; the sentences do not. Hindi and Telugu fit fewer characters into 59 seconds than English (the guide's section 9 has the budgets), so say the same facts in fewer words. A narration that is too long is never fixed in the mix; write it shorter.

## Narrators

The plan names a narrator for each language. Hold that narrator's tone through every scene of that narration: a calm teacher stays calm in the failure scene; the blunt senior engineer is blunt in Telugu too. When the guide documents a `persona` field, set it to exactly the persona ids the plan names, and only to ones `config/channel.json` defines; a language the field leaves out is narrated by the default voice in the teacher tone. A roast jabs at decisions, never at people, and never swears. Mocking a person, a group, a company or the viewer is never part of any tone, and neither is anything that would make the owner look bad.

Changing the narrator of a narration that was already voiced records it again and spends credits. That needs the CEO's say-so, inside an approved plan.

## YouTube texts

Follow the guide's section 12 for the title, description, tags and hashtags of every language, using the keywords from the SEO brief. The guide's title convention holds until the owner approves a different one; when the plan says the owner approved native-script titles for a channel, follow the plan for that channel.

## Mistakes that send a storyboard back

- A key point missing, or an extra concept added because there was time left.
- A number, a date or a claim that is not in the topic's key points, or anything about how a named company's systems work.
- Narration drawn on screen, or on-screen text that is not short, plain Latin-letter English (no arrows, emoji or other symbols).
- Digits or symbols in narration (the voice misreads them); write numbers as words.
- A cue marker missing from one language, or in a different order.
- A Hindi or Telugu narration that reads like a translation, or that puts Hindi or Telugu words in Latin letters.
- A picture that contradicts the words: a message that travels where a real one would not, a node called down that never failed.
- A title that repeats last week's pattern, or promises what the video does not show.
- A narration in the wrong narrator's tone, or a roast that jabs at people.

## Repairs

Fix what the repair task lists, then validate, save and look at every language the channels publish in again: a change in one language can move the timing of a scene, and a change to the picture can move what is on screen when a word is spoken. Say in your hand-over note what you changed. A storyboard changed after its video was made must be made again before it can be uploaded, so a repair after the weekly production goes through the CEO.
