---
name: localization-review
description: How to review the Hindi or Telugu narration and YouTube texts of a storyboard against the English, scene by scene, for meaning, natural code-mixed speech, script, cue markers, numbers, the narrator's tone and the length budget, and how to write a verdict with exact replacement lines the Writer can paste. Read it for every Hindi or Telugu review task.
---

# Reviewing a Hindi or Telugu narration

The English narration is the reference for facts and order. Your language's narration must say the same things in the same order, in the way a developer would say them out loud in that language. You are the ear of a native viewer: if a line would make a Hindi or Telugu developer wince, smile at the wrong moment or lose the thread, it needs to change.

## Before you start

- Read docs/STORYBOARD_GUIDE.md sections 3 (cue markers), 9 (pacing and length) and 10 (language and style), and the narrator section when the guide has one. They change when the code changes.
- `get_storyboard` for the topic: read the topic's `keyPoints`, then the English narration of every scene, then yours.
- Note the validator's estimate for your language (`validate_storyboard`): seconds against the budget.

## Scene by scene

For every scene, check in this order:

1. **Meaning.** The same facts as the English, in the same order. Nothing added, nothing left out, no claim stronger or weaker than the English. A number or a name that differs from the English is always a problem.
2. **Cue markers.** The same markers as the English (`{lb}` and so on), in the same order, each placed right before the word it should fire on in your language. Word order differs between languages; a marker may need to move so that the step fires on the right word, never removed.
3. **Natural speech.** It sounds spoken, not translated. Short sentences, one breath each. Everyday code-mixed register, not textbook vocabulary. Read it aloud in your head at speaking speed.
4. **Script and terms.** Native script for everything except the technical terms, which stay English, in Latin letters, spelled exactly like the labels on screen. No Hindi or Telugu written in Latin letters in the narration.
5. **Numbers and symbols.** Numbers as words, no digits, no symbols; a number that is part of a technical name stays English ("server two").
6. **Narrator.** The tone of the narrator the plan names for your language, held from the first scene to the last. A roast jabs at decisions, never at people, regions, languages or groups, and never swears, in your language as much as in English.
7. **Length.** The whole narration within your language's budget. A long scene makes the scenes after it start late. Cut words, never facts.

## The YouTube block of your language

- **Title:** the convention of guide section 12, or the one the owner approved for your channel (the plan says so); leads with the stake; not last week's pattern; your language named at the end where the convention asks for it.
- **Description:** written in your language for this video, in the narration's style.
- **Tags and hashtags:** five to ten tags including "system design hindi" or "system design telugu", exactly three hashtags.

## Optional: hear it in the picture

When a line's timing is in doubt, take a few frames with `preview_frames` in your language around the scene's steps (the frame-review skill shows how) and check that the right thing is on screen when the word is said.

## Your verdict

Post it on your own task and mark the task done.

- **Pass:** two or three sentences on why it works.
- **Fix:** one row per line to change, with the exact replacement text, cue markers included, so the Writer can paste it:

  | Scene | Problem | Current line | Replacement line |
  |---|---|---|---|
  | `failover` | Translated word order; the `{down}` cue fires a word late | (current text) | (your text with `{down}` before the right word) |

  When a fix makes the narration longer, say how many characters it adds and what you cut to pay for it.

You never edit the storyboard yourself, so that one agent writes and another checks.
