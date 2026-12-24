---
name: frame-review
description: How to review a storyboard by rendering frames in every language the channels publish in (the languages in config/channel.json, English alone for now), looking at every one, checking the facts and the words against the storyboard guide, and writing a pass, fix or stop verdict someone can act on without asking. Used by the Judge for the final check, by the Designer for the design pass, and by the Writer and the language reviewers to check their own work.
---

# Reviewing frames and facts

Checks run by code (`validate_storyboard`) catch what can be measured: schema, references, cue markers, narration length, label fit and overlaps. Your eyes catch the rest: whether the picture explains the idea, whether it matches the words at each moment, and whether the words are true. Do both, in every language your task covers.

## 1. Run the checks

`validate_storyboard` with the saved storyboard (from `get_storyboard`), or `npm run yts -- validate <topic>`. Any error is an automatic fix verdict. Note the warnings and the estimated narration seconds per language.

## 2. Take the frames

`preview_frames` takes at most six frames per call. For each language:

1. One call with no `frames`: the middle of each scene. The result also lists each scene's frame range and the frames where its steps fire.
2. One call with frames `0` (the first frame, which the Shorts feed shows), `45` (one and a half seconds: something must already be moving), one frame just after the most important step (a `fail`, a `recover`, the message that proves the point), the first frame of the last scene, and `1740` (the end card).

The Judge does this for every language the week makes the topic in, which the CEO's task names: the languages the channels publish in (`languages` in `config/channel.json`; English alone for now), or fewer for a topic whose videos on another channel wait for their time. The Designer does it for `en`, plus the first call for Hindi and Telugu when the channels publish in them. A language reviewer takes a few frames in their own language when a line's timing is in doubt.

Until a voice is recorded, timing comes from text length, so a step may land a little early or late in the preview. Judge whether the right thing is on screen around the right words, not the exact frame.

Look at every image with the Read tool. Never pass a frame you have not looked at.

## 3. What to look for in every frame

- **Readable:** every label inside its box, nothing cut off at the edges, nothing drawn over something else, text large enough to read on a phone.
- **Diagram, not slide:** on-screen text is short English labels in plain Latin letters; no narration on screen; at most two notes in a scene, none under the diagram during the hook or the end card.
- **True picture:** messages travel only along edges where a real message would go; a node the narration calls down has visibly failed; red means failure and green means success; the same thing keeps the same label and place from scene to scene.
- **Pace:** something moves in the first two seconds; no long stretch where nothing changes.
- **Same video in every language:** the boxes, labels and steps are identical in every language you look at; only timing differs.
- **First frame:** the topic is clear in a few words (the header title and the hook), and the picture already shows something. The first-frame-and-thumbnail skill has the full list, including the language label and the Akhilreddydanda mark.
- **Captions:** when the channel burns captions in (`brand.burnCaptions` in `config/channel.json`), they are readable, in the right language, and cover nothing important.
- **End card:** the end card text and the channel handle are there and nothing covers them.

## 4. Check the words

Read the narration of every scene in the languages your task covers, and the YouTube block.

- **Facts** (guide section 11): every key point of the topic, in order, and nothing invented: no numbers, dates or quotes that are not in the key points, no claim about how a named company's systems work, nothing false for the sake of simplicity. The standard name of the concept is said. A cost or trade-off is mentioned where it matters.
- **Language** (guide section 10): Hindi in Devanagari and Telugu in Telugu script, code-mixed, technical terms in English in Latin letters and spelled like the labels; natural speech, not a translation; no digits or symbols in narration; the same cue markers in the same order as the English.
- **Narrator:** each narration in the tone of the narrator the plan names for it, held through every scene, and nothing in it that mocks a person, a group, a company or the viewer.
- **YouTube** (guide section 12): a title per language that leads with the stake, fits the video and does not copy last week's pattern; a description written for this video; five to ten tags; exactly three hashtags; no `<` or `>`.

If you cannot judge a fact with confidence, say which and why. Do not pass what you could not check.

## 5. Write the verdict

On your own task:

- **Pass:** one paragraph on why it works. (The Judge then puts the storyboard on the week's branch; see the github-workflows skill.)
- **Fix:** a table that can be worked through without asking you anything:

  | Scene | Language | Frame | Problem | What would be right |
  |---|---|---|---|---|
  | `failover` | `te` | 812 | The label "Replica 2" overflows its box | Shorten to "Replica" or widen the row; validate again |

- **Stop:** the topic should not be made as planned (a false premise, a near-copy of a published topic, a policy problem). Say why in two sentences.

Review only what is in your task. Problems you notice in other storyboards go to the CEO as a separate note.
