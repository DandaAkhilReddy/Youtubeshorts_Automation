---
name: weekly-planning
description: How the studio plans a week of Shorts. Choosing seven topics from the curriculum, the analytics and real news, giving each video a visual type and a narrator per language, leaving the owner's Sunday slot free, counting the ElevenLabs credits, asking the owner for one approval of topics and budget, creating the week's tasks and handing an approved week to production. Read it when planning, when checking an approval, or before starting weekly.yml.
---

# Planning a week

A week is seven topics, one per day from Monday to Sunday. Each topic becomes one video per language channel: English, Hindi and Telugu. On Sunday the owner records one video on camera in one language, so that language's Sunday slot is left free: a full week is 20 videos made by the pipeline and one by the owner. The owner approves the topics and the voice budget together, once, on Friday.

## 1. Know where the series stands

- `list_topics` with `onlyUnpublished: true`: the next topics in curriculum order, what is published in which language, and the state of each storyboard (missing, invalid, lacking a language, ready).
- The `topics` command: the same as one table. The `week plan` command, when your checkout has it, shows which topic the weekly job would put on which day.
- The `personas` command, when your checkout has it: the narrators the owner set up, the rotation, and who narrates next. Without it, every narration is the default teacher.
- The newest reports: the Analyst's `report` (Monday), the Researcher's `scan` (Wednesday), the SEO specialist's `keywords` and the Strategist's `brief` (Thursday). Read their "make more of", "make less of" and "experiments".
- What the owner said about last week: comments on last week's plan and on the weekend review task.

If a report is missing, plan anyway and say what was missing.

## 2. Choose the seven topics

- **Default to curriculum order.** The curriculum is the owner's syllabus, and its order builds concepts on each other. Skip ahead only with a reason you write down.
- **Mix the pictures.** Use at least three of the four visual types (`diagram`, `sequence`, `ring`, `log`) across the week, where the topics allow. A week of identical-looking videos reads as mass-produced.
- **A narrator per language per video.** Follow the owner's rotation; propose a change only when the Strategist's brief asks for an experiment. Never mix narrators inside one narration.
- **The owner's Sunday.** Name the Sunday topic (by default the day's topic, so the owner's video and the pipeline's other two languages teach the same concept) and the language the owner records in (ask in the plan if you do not know it). That language's Sunday video is not made by the pipeline.
- **News, when it is real and teachable.** At most two topics a week may come from what is new in system design, AI agents, MCP or evals, and only when it is a distinct concept that can be explained correctly from a specification, release notes or an engineering write-up. Link the source in the plan. No rumours, no benchmark wars, no product announcements dressed up as concepts.
- **Distinct concepts only.** Never a near-copy of a published topic. Never anything involving the owner's employer or day job, and no claims about how a named company's systems work.
- **New topics go into the curriculum** after every published topic, with the same fields as their neighbours (`id`, `title`, `kicker`, `summary`, `keyPoints`, `visualHint`, `visuals`). The change is part of the plan the owner approves; the CEO commits it only after approval (github-workflows skill).

## 3. Count the voice budget

ElevenLabs charges about one credit per character of narration. For a storyboard that exists, count exactly with the project's own code:

```bash
npx tsx --eval "
import fs from 'node:fs';
import {buildNarrationScript} from './src/tts/take.ts';
for (const id of process.argv.slice(1)) {
  const sb = JSON.parse(fs.readFileSync('content/storyboards/' + id + '.json', 'utf8'));
  console.log(id, ['en', 'hi', 'te'].map((l) => l + ' ' + [...buildNarrationScript(sb, l).text].length).join('  '));
}
" TOPIC_ID TOPIC_ID
```

For a topic without a storyboard yet, count 850 credits per language. A week of 20 pipeline videos is then about 17,000 credits, and 21 about 17,850. Ask for the estimate plus ten percent, rounded up to the next thousand, as the budget: that covers one re-recorded narration. A narration recorded before is reused for free, so remaking a video whose words did not change costs nothing.

You cannot read the ElevenLabs balance (no agent has the key). Say so in the request; the owner sees it in the ElevenLabs dashboard.

## 4. Write the plan

Save it as the `plan` document on your routine's task:

| Day | Topic id | Title | Visual | Narrator en / hi / te | Storyboard | Credits |
|---|---|---|---|---|---|---|
| Mon 7 Dec | consistent-hashing | Consistent Hashing | ring | teacher / roast / teacher | ready | 2,410 |
| Sun 13 Dec | rate-limiting | Rate Limiting | diagram | owner's video / teacher / teacher | missing | 1,700 |

Below the table: why these topics (what the reports changed), the news sources, any curriculum change, the owner's Sunday topic and language, the total credits and the budget asked for, and the risks (a topic that may not fit 59 seconds, a late storyboard).

## 5. Ask for one approval

Create one Paperclip approval of type `request_board_approval`, linked to your task, with a payload the owner can decide from a phone:

```json
{
  "type": "request_board_approval",
  "requestedByAgentId": "<your agent id>",
  "issueIds": ["<your routine task id>"],
  "payload": {
    "title": "Week of 7 Dec: 7 topics, 20 videos, voice budget 19,000 credits",
    "summary": "Seven topics, 20 pipeline videos (en, hi, te) and the owner's Sunday video in en. Estimated 17,000 ElevenLabs credits. Plan in the linked task.",
    "recommendedAction": "Approve, so the Producer starts weekly.yml for these topics once every storyboard has passed the Judge.",
    "risks": ["Two storyboards are not written yet; production waits for their checks."],
    "weekStarting": "2026-12-07",
    "topics": ["consistent-hashing", "..."],
    "languages": ["en", "hi", "te"],
    "ownerSlot": {"day": "2026-12-13", "language": "en"},
    "estimatedCredits": 17000,
    "creditBudget": 19000
  }
}
```

Only a person on the board can decide it. Put your task in review while you wait, and start nothing that spends.

## 6. Create the week's tasks

While the owner decides, get the storyboards ready. For every planned topic, as children of your routine task:

1. **Writer**, when the storyboard is missing, invalid, lacks a language or needs a different narrator: the topic id, the day, the visual type, the narrator per language, the keywords from the SEO brief, and anything the reports suggest.
2. **Designer**, blocked by the Writer's task when there is one: the design pass.
3. **Judge**, blocked by the Designer's task: the final check. The Judge brings in the Hindi and Telugu reviewers, the Researcher, Compliance and the Marketer, and commits the storyboard when it passes.

Every topic gets a Designer and a Judge task, even when its storyboard already exists and is valid: production starts only from storyboards the Judge passed.

## 7. Hand over to production

You are woken when the approval is decided and when your child tasks finish. Hand over only when both hold:

- the approval's status is `approved`, and
- every planned topic has a passed Judge task (its storyboard is committed on the default branch).

Then:

1. If `weekly.yml` has no input for the topics, pin them: add the week to `content/weeks/overrides.json` (`{"2026-W50": ["topic-id", "..."]}`, the approved topics in day order) and commit it (github-workflows skill).
2. Create the Producer's task, as a child of your routine task: the approval id, the week, the topic ids in day order, the owner's Sunday slot to leave out, the credit budget, and a link to the plan.

When the Producer reports the run, create a task for the Judge to check it. When the Judge's verdict is in, close your routine task with a one-paragraph summary; the Saturday reminder takes it from there.

If the approval was rejected or sent back, change the plan as the owner asked and resubmit that approval, or create a new one for a different week or different topics. Never reuse an approval for anything other than what it says.

## For the Producer: checking an approval

Before starting `weekly.yml`, read the approval named in your task (`GET /api/approvals/{approvalId}` with your Paperclip credentials, as the Paperclip skill shows). It must be `approved`; its `weekStarting`, `topics` and `ownerSlot` must equal what you are about to start; and its `creditBudget` must be at least the estimate for those topics. Anything else: stop and ask the CEO.
