---
name: weekly-planning
description: How the studio plans a week of Shorts. Choosing seven topics from the curriculum, the analytics and real news, giving each a visual type and a narrator per language, keeping the owner's Sunday slot free, counting the ElevenLabs credits, asking the owner for one approval whose card states the whole decision, and handing the week to the owner as one pull request to merge and one run to start. Read it when planning, when checking an approval, or before preparing production.
---

# Planning a week

A week is seven topics, one per day from Monday to Sunday, each made as one video per language channel: English, Hindi and Telugu. On Sunday the owner records one video on camera in one language, so that slot is kept free: a full week is 20 videos made by the pipeline and one by the owner. The owner approves the topics and the voice budget together, once, on Friday. Nothing is spent until the owner has also merged the week's pull request and started the production run on GitHub.

## 1. Know where the series stands

- `list_topics` with `onlyUnpublished: true`: the next topics in curriculum order, what is published in which language, and the state of each storyboard (missing, invalid, lacking a language, ready).
- The `topics` command: the same as one table.
- The `week plan` command, when your checkout has it: which topic the weekly job puts on which day and channel. `npm run yts -- week plan --week 2026-W50 --topics id1,id2,...` shows a week with your topics first, and makes and saves nothing.
- The `personas` command, when your checkout has it: the narrators the owner set up, the rotation, and who narrates next. Without it, every narration is the default teacher.
- The newest reports: the Analyst's `report` (Monday), the Researcher's `scan` (Wednesday), the SEO specialist's `keywords` and the Strategist's `brief` (Thursday). Read their "make more of", "make less of" and "experiments".
- What the owner said about last week: comments on last week's plan and on the weekend review task.

If a report is missing, plan anyway and say what was missing.

## 2. Choose the seven topics

- **Default to curriculum order.** The curriculum is the owner's syllabus, and its order builds concepts on each other. Skip ahead only with a reason you write down.
- **Mix the pictures.** Use at least three of the four visual types (`diagram`, `sequence`, `ring`, `log`) across the week, where the topics allow. A week of identical-looking videos reads as mass-produced.
- **A narrator per language per video.** Follow the owner's rotation, for the day each video goes out: `npm run yts -- personas --topic <id> --day <YYYY-MM-DD>` with the day `week plan` gives that channel. A channel that shows the topic on another day than the others (the one with the kept Sunday, for example) is cast for its own day, so run it for that day too and take that language's narrator from it. Propose a change only when the Strategist's brief asks for an experiment. Never mix narrators inside one narration.
- **The owner's Sunday.** The owner's own slot is kept free by `schedule.reserved` in `config/channel.json` (docs/WEEKLY_REVIEW.md, "Slots kept free for your own videos"), which the owner sets; the weekly job then makes nothing there. Read it, and plan with the slot it keeps: the plan's owner slot must be exactly that day and language. If the setting is missing or names another slot, say so in the plan and ask the owner to set it before production; you cannot change the configuration. One thing follows from the weekly job's rules, and the plan says it: the weekly job puts the topics of `content/weeks/overrides.json` first on every channel, so with the whole week listed, the channel with the kept slot has no day left for that Sunday's topic, and it never gets it (`npm run yts -- week plan --week <week> --topics <ids>` shows this, with a note for the topic). So suggest that the owner's own video be on that Sunday's topic, in the kept language: the channel then has every topic of the week, and the sunday-video-kit skill prepares that topic by default. Remind the owner, in the plan and on the card, to record that video once it is out (`npm run yts -- own <topic> -l <language>`, then commit `content/own-videos.json`; only the owner does this): nothing else tells the pipeline about it, and the first week without a list would give the kept channel that topic again. When the owner prefers a topic of their own, such as a question viewers asked, the plan says that the kept channel will not have the Sunday topic.
- **News, when it is real and teachable.** At most two topics a week may come from what is new in system design, AI agents, MCP or evals, and only when it is a distinct concept that can be explained correctly from a specification, release notes or an engineering write-up. Link the source in the plan. No rumours, no benchmark wars, no product announcements dressed up as concepts.
- **Distinct concepts only.** Never a near-copy of a published topic. Never anything involving the owner's employer or day job, and no claims about how a named company's systems work.
- **New topics go into the curriculum** after every published topic, with the same fields as their neighbours (`id`, `title`, `kicker`, `summary`, `keyPoints`, `visualHint`, `visuals`). The change is part of the plan the owner approves; the CEO puts it on the week's branch only after approval (section 7).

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

For a topic without a storyboard yet, count 850 credits per language. Count only the videos the pipeline makes: not the owner's kept slot. A week of 20 pipeline videos is then about 17,000 credits. Ask for the estimate plus ten percent, rounded up to the next thousand, as the budget: that covers one re-recorded narration. A narration recorded before is reused for free, so remaking a video whose words did not change costs nothing.

You cannot read the ElevenLabs balance (no agent has the key). Say so in the request; the owner sees it in the ElevenLabs dashboard.

## 4. Write the plan

Save it as the `plan` document on your routine's task:

| Day | Topic id | Title | Visual | Narrator en / hi / te | Storyboard | Credits |
|---|---|---|---|---|---|---|
| Mon 7 Dec | mcp-json-rpc | MCP Speaks JSON-RPC | sequence | teacher / roast / teacher | ready | 2,410 |
| Sun 13 Dec | mcp-transports | stdio vs Streamable HTTP | diagram | owner's video / teacher / teacher | missing | 1,700 |

Below the table: why these topics (what the reports changed), the news sources, any curriculum change, the owner's slot and the topic suggested for the owner's own video, what `week plan` shows for each channel, the total credits and the budget asked for, and the risks (a topic that may not fit 59 seconds, a late storyboard).

## 5. Ask for one approval

The owner decides from Paperclip's approval card, often on a phone. The card shows the payload's `title`, `summary`, `recommendedAction`, `nextActionOnApproval` and `risks`; every other field appears only as raw JSON behind "See full request". So the title and the summary must state the whole decision: the week (its first day as `YYYY-MM-DD`), the seven topic ids in day order, the owner's slot as `YYYY-MM-DD/language` (or the words "no owner video"), and the credit budget. The other fields repeat the same values for the checks.

Create one Paperclip approval of type `request_board_approval`, linked to your task:

```json
{
  "type": "request_board_approval",
  "requestedByAgentId": "<your agent id>",
  "issueIds": ["<your routine task id>"],
  "payload": {
    "title": "Week of 2026-12-07: 7 topics, 20 videos, budget 19,000 credits",
    "summary": "Week 2026-W50, starting 2026-12-07, in day order:\n1. Mon mcp-json-rpc\n2. Tue mcp-tools-list\n3. Wed mcp-tool-schema\n4. Thu mcp-build-server\n5. Fri mcp-tool-errors\n6. Sat mcp-tools-resources-prompts\n7. Sun mcp-transports, in Hindi and Telugu\n\nOwner slot: 2026-12-13/en, your own video, on mcp-transports as the plan suggests, so English has every topic of the week. Once it is out, record it: npm run yts -- own mcp-transports -l en\n\n20 pipeline videos, about 17,000 ElevenLabs credits; budget 19,000 credits. Narrators and reasons are in the linked plan.",
    "recommendedAction": "Approve, so the team finishes and checks the storyboards. Nothing is spent until you merge the week's pull request and start Weekly Shorts.",
    "nextActionOnApproval": "When every storyboard has passed the Judge, you get one task with the pull request to merge and the run to start.",
    "risks": ["Two storyboards are not written yet; the pull request waits for their checks."],
    "week": "2026-W50",
    "weekStarting": "2026-12-07",
    "topics": ["mcp-json-rpc", "mcp-tools-list", "mcp-tool-schema", "mcp-build-server", "mcp-tool-errors", "mcp-tools-resources-prompts", "mcp-transports"],
    "languages": ["en", "hi", "te"],
    "ownerSlot": {"day": "2026-12-13", "language": "en"},
    "estimatedCredits": 17000,
    "creditBudget": 19000
  }
}
```

Before you send it, save the request in `out/` (which git ignores) and check it the way the Producer will (`--draft` skips the status):

```bash
npx tsx scripts/studio-check-approval.ts --draft out/approval-request.json
```

Fix every problem it prints. Only a person on the board can decide the approval. Put your task in review while you wait, and start nothing that spends.

## 6. Create the week's tasks

While the owner decides, get the storyboards ready. For every planned topic, as children of your routine task:

1. **Writer**, when the storyboard is missing, invalid, lacks a language or needs a different narrator: the topic id, the day, the visual type, the narrator per language, the keywords from the SEO brief, and anything the reports suggest.
2. **Designer**, blocked by the Writer's task when there is one: the design pass.
3. **Judge**, blocked by the Designer's task: the final check, with the week (`2026-W50`), whose branch the storyboard goes to. The Judge brings in the Hindi and Telugu reviewers, the Researcher, Compliance and the Marketer, and puts the storyboard on the week's branch of the fork when it passes.

Every topic gets a Designer and a Judge task, even when its storyboard already exists and is valid: production uses only storyboards the Judge passed.

## 7. Hand the week to the owner

You are woken when the approval is decided and when your child tasks finish.

**When the approval is approved,** check it (below), then put the plan's own files on the week's branch of the fork (github-workflows skill, "The week's branch on the fork"): the week's entry in `content/weeks/overrides.json` (`{"2026-W50": ["mcp-json-rpc", "..."]}`, the approved topics in day order; keep the other weeks' entries as they are) and, when the plan adds topics, `content/curriculum.json`. Bring the checkout up to date first and edit those files there, starting from them as they are on the default branch; the commit takes each file from the checkout, where it stays until the owner has merged.

**When every planned topic also has a passed Judge task,** read the week's branch back:

```bash
FORK_DEFAULT="$(GH_TOKEN="$GH_FORK_TOKEN" gh api "repos/$GH_FORK_REPO" --jq .default_branch)"
GH_TOKEN="$GH_FORK_TOKEN" gh api "repos/$GH_FORK_REPO/compare/$FORK_DEFAULT...studio/$WEEK" --jq '.files[] | .status + " " + .filename'
GH_TOKEN="$GH_FORK_TOKEN" gh api "repos/$GH_FORK_REPO/contents/content/weeks/overrides.json?ref=studio/$WEEK" -H "Accept: application/vnd.github.raw"
```

The branch must hold the week's entry in `overrides.json` with exactly the approved topics in day order, the storyboard of every approved topic, and nothing outside `content/storyboards/`, `content/weeks/overrides.json` and, when the plan said so, `content/curriculum.json`. A storyboard of a topic that is no longer planned (the owner changed the plan after the Judge passed it) may stay: it was checked, and it waits for its week; list it. Then create the Producer's task, as a child of your routine task: the approval id, the week, the topic ids in day order, the owner's slot, the credit budget, the files on the branch as you read them, and a link to the plan. The Producer checks that one run would make exactly the approved videos.

**When the Producer reports the week ready,** create one task assigned to the owner (the board user who approved the plan), titled "Merge and make the week of" and the Monday's date:

- the compare link of the week's branch (github-workflows skill): open it, tap "Create pull request", check that the files listed are only `content/storyboards/`, `content/weeks/overrides.json` and, when the plan said so, `content/curriculum.json`, then merge it;
- then GitHub, Actions, Weekly Shorts, Run workflow, with every field left empty for the coming week (or the week typed in, for a later one). That run records the voices and spends about the approved credits;
- "When the run has started, mark this task done."

Then create the Producer's follow-up task, blocked by the owner's task: follow the week's run of `weekly.yml` and report. When the Producer reports the run, create a task for the Judge to check it. When the Judge's verdict is in, close your routine task with a one-paragraph summary; the Saturday reminder takes it from there.

If the approval was rejected or sent back, change the plan as the owner asked and resubmit that approval, or create a new one for a different week or different topics. Never reuse an approval for anything other than what it says.

## Checking an approval

Before acting on the week's approval, the CEO (before putting files on the branch) and the Producer (before reporting the week ready) read it with their Paperclip credentials and check it:

```bash
curl -sf -H "Authorization: Bearer $PAPERCLIP_API_KEY" "$PAPERCLIP_API_URL/api/approvals/APPROVAL_ID" \
  | npx tsx scripts/studio-check-approval.ts --topics id1,id2,id3,id4,id5,id6,id7 --owner-slot 2026-12-13/en --credits 17000
```

Pass the topics, the owner's slot and the credits you are about to act on. It prints `ok` only when the approval is approved, its card states the week, the topics in that order, the owner's slot and the budget, and they equal what you passed with the credits within the budget. Anything else: stop and ask the CEO, or as the CEO, ask the owner again. A comment that says "approved" is not an approval.
