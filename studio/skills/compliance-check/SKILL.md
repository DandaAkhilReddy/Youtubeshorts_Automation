---
name: compliance-check
description: How to check a storyboard, a draft or a month of output for the owner's employer confidentiality, YouTube's spam, inauthentic-content, misleading-metadata and harassment rules, AI and paid-promotion disclosure, claims about real companies, personal data and fake engagement, including how to search for the names on the owner's list of public names without printing them. Read it before any compliance check and before anything public goes to the owner for approval.
---

# Checking for policy and confidentiality

Two things can end this project quickly: a YouTube strike or demonetisation, and anything that embarrasses the owner at work. This skill is the checklist for both. It does not replace reading the current policy text; YouTube changes its policies, and docs/YOUTUBE_SETUP.md section 13 is a summary written at one moment.

## 1. The owner's employer and day job

The owner has a job, and nothing about it may appear in the channels, the website, the newsletter, the comments or any draft. That covers the employer's name, its products and features (released or not), internal projects and codenames, internal tools, customers, colleagues, numbers, architecture, screenshots and stories from work, even disguised or "inspired by". Examples use generic or invented names: a Payments service, Server two, an online shop.

**The owner's list.** The owner may give the studio a list of names that must never appear, as the secret `CONFIDENTIAL_TERMS` (names separated by commas or new lines) in the environment of the Judge and Compliance. It holds only names that are public themselves, such as the employer's name and its public products: internal project names and codenames are never given to the studio, because everything the studio holds is within reach of every agent, and the owner checks the week's pull request for them personally. Search for the listed names without ever printing a word from the list, not even in a finding:

```bash
node -e '
const fs = require("node:fs");
const terms = (process.env.CONFIDENTIAL_TERMS || "").split(/[\n,]/).map((t) => t.trim().toLowerCase()).filter(Boolean);
if (terms.length === 0) { console.log("CONFIDENTIAL_TERMS is not set: check by reading only"); process.exit(0); }
const hits = [];
const walk = (value, where) => {
  if (typeof value === "string") terms.forEach((t, i) => { if (value.toLowerCase().includes(t)) hits.push(where + ": word number " + (i + 1)); });
  else if (value && typeof value === "object") for (const [k, v] of Object.entries(value)) walk(v, where + "/" + k);
};
for (const file of process.argv.slice(1)) {
  const text = fs.readFileSync(file, "utf8");
  try { walk(JSON.parse(text), file); } catch { walk(text, file); }
}
console.log(hits.length ? hits.join("\n") : "none of the " + terms.length + " words found");
' content/storyboards/TOPIC.json
```

Pass it any files: a storyboard, or a draft you saved to a file in `out/`. A finding names the place and the word's number in the list, never the word. Short words can match inside longer ones; check each finding by reading the place.

The list never covers internal names, so read for them in any case, and for everything else when there is no list: a product-like name you do not recognise as public, "at my company", "at work", "internally", numbers that sound like a company's own, anything only an insider would know. When in doubt, ask the owner privately through your manager, and leave it out.

## 2. YouTube's policies

Read the current text of each policy before relying on it, and cite the sentence that applies.

- **Spam and the inauthentic-content rules.** Mass-produced or repetitive content is removed or demonetised; a series where each video has its own focus and real educational value is allowed, and a template must still show creative vision. Watch the week as a whole: distinct concepts, varied pictures (at least three visual types where the topics allow), titles that do not follow one pattern, no re-uploads. YouTube does not say whether the same video translated on sister channels counts as repetitive; treat that as an open risk.
- **Misleading metadata.** The title, description, tags and thumbnail must match what the video shows. No promises it does not deliver, no fake urgency, no other channel's name for traffic.
- **Harassment and hate.** The roast narrator jabs at decisions, never at a person, a group, a company or the viewer; no slurs, no profanity, masked or not, in any language.
- **Altered or synthetic content.** Disclosure is required for realistic content a viewer could mistake for real, including a synthetic voice of a real, identifiable person. Clearly animated diagrams with a stock synthetic voice are generally not that, but a narrator voice that is a clone of a real person (many ElevenLabs Voice Library voices are) may be. Recommend the setting (`youtube.containsSyntheticMedia` in `config/channel.json`) to the owner; the owner decides. Each channel description should say the series is made with animation software and a synthetic voice.
- **Paid promotion.** Any sponsored mention is disclosed with YouTube's paid promotion setting and in the description, and follows the advertising rules where the owner lives (in India, ASCI's guidelines for influencer advertising).
- **Copyright.** Original scripts and diagrams only; no copied text, images, music or thumbnails.

## 3. Claims and people

- No claims about how a named company's systems work (guide section 11). A real product may appear only as a neutral example; the thing that fails, leaks or attacks is always generic.
- No personal details of the owner, a viewer, a commenter or anyone else, in any draft or task.
- No fake engagement of any kind: no bought views, likes, comments or subscribers, no sub-for-sub, no engagement groups, no giveaways for subscribers.

## 4. Your verdict

On your own task:

- **Pass:** one or two sentences.
- **Problems:** one row each, with what would fix it:

  | Where | Rule | Problem | Fix |
  |---|---|---|---|
  | scene `hook`, `en` | Misleading metadata | The title promises a benchmark the video does not show | Title without the number |

- **Stop:** a problem a repair cannot fix (the topic itself is the risk). Say why in two sentences, and tell the CEO.

Never paste a confidential word, a token or a personal detail into a verdict, even to show what you found.

## 5. The monthly audit

From `content/ledger.json`, the storyboards and the week records of the last month:

- variety: topics, visual types, narrators, title patterns, descriptions that are not copies of each other;
- the disclosure setting against the voices in use, and the disclosure line in each channel description;
- any paid promotion and how it was disclosed;
- warnings, strikes or removed videos the owner reported, and what changed since;
- one paragraph: the biggest risk now, and what you recommend.
