---
name: weekly-planning
description: How the studio plans a week of Shorts, on three channels or on English alone. Choosing the week's topics from the curriculum, the analytics and real news, giving each a visual type and a narrator per language, keeping the owner's Sunday slot free and showing what that does to the kept channel's topics, counting the ElevenLabs credits, asking the owner for one approval whose card states the whole decision, and handing the week to the owner as one pull request, pinned to the checked commit, and one run to start. Read it when planning, when checking an approval, or before preparing production.
---

# Planning a week

A week is one topic a day from Monday to Sunday, each made as one video on every channel the pipeline publishes in: the `languages` of `config/channel.json`, English alone for now, later also Hindi and Telugu, each a channel of its own. On Sunday the owner records one video on camera in one language, so that slot is kept free: a full week is then six English videos made by the pipeline and one by the owner, or, with all three channels, 20 and one. The owner approves the topics and the voice budget together, once, on Friday. Nothing is spent until the owner has also merged the week's pull request and started the production run on GitHub.

## 1. Know where the series stands

- `list_topics` with `onlyUnpublished: true`: the next topics in curriculum order, what is published in which language, and the state of each storyboard (missing, invalid, lacking a language, ready).
- The `topics` command: the same as one table.
- The `week plan` command: which topic the weekly job puts on which day and channel. `npm run yts -- week plan --week 2026-W50 --topics id1,id2,...` shows a week with your topics as its list, channel by channel, and makes and saves nothing. `npx tsx scripts/studio-check-approval.ts --print-plan --week 2026-W50 --topics id1,id2,...` prints the same plan as topic ids, in the words the approval uses (section 5).
- The `personas` command: the narrators the owner set up, the rotation, and who narrates next.
- The newest reports: the Analyst's `report` (Monday), the Researcher's `scan` (Wednesday), the SEO specialist's `keywords` and the Strategist's `brief` (Thursday). Read their "make more of", "make less of" and "experiments".
- What the owner said about last week: comments on last week's plan and on the weekend review task.

If a report is missing, plan anyway and say what was missing.

## 2. Choose the week's topics

- **Default to curriculum order.** The curriculum is the owner's syllabus, and its order builds concepts on each other. The week's topics are the next ones the channels without a kept slot have not shown, in that order: seven, one a day. When every channel keeps the Sunday free, as English alone does, there is no such channel, and the list is the next six topics that channel has not shown, one for each day from Monday to Saturday: a seventh would find no day, and the weekly job would leave it out. Skip ahead only with a reason you write down.
- **Mix the pictures.** Use at least three of the four visual types (`diagram`, `sequence`, `ring`, `log`) across the week, where the topics allow. A week of identical-looking videos reads as mass-produced.
- **A narrator per language per video.** Follow the owner's rotation, for the day each video goes out: `npm run yts -- personas --topic <id> --day <YYYY-MM-DD>` with the day `week plan` gives that channel. A channel that shows the topic on another day than the others (the one with the kept Sunday, for example) is cast for its own day, so run it for that day too and take that language's narrator from it. Propose a change only when the Strategist's brief asks for an experiment. Never mix narrators inside one narration.
- **The owner's Sunday.** The owner's own slot is kept free by `schedule.reserved` in `config/channel.json` (docs/WEEKLY_REVIEW.md, "Slots kept free for your own videos"), which the owner sets; the weekly job then makes nothing there. Read it, and plan with the slot it keeps: the plan's owner slot must be exactly that day and language. If the setting is missing or names another slot, say so in the plan and ask the owner to set it before production; you cannot change the configuration.
- **What the kept slot does to that channel, and the plan says it.** Every channel keeps curriculum order, so the channel with the kept slot falls one more topic behind the others for every slot kept free. The weekly job puts the topics that channel still lacks (that Sunday's topic, and any it lacked before) first on that channel, and then the week's listed topics in order, as far as its days go; the other channels show the listed topics day by day. So once a slot has been kept, the kept channel's week is not the other channels' week: its topics are a day or more later, and the last topics of the list wait for its next week. `npm run yts -- week plan --week <week> --topics <ids>` shows each channel's topics; the plan and the card list them per language whenever they differ (sections 4 and 5). A channel alone falls behind nothing: its week is the list itself.
- **The owner's own video.** It is extra, and its topic is the owner's choice. The kept channel does not need it: it shows every topic of the series anyway, later. Suggest a topic that channel has shown already, such as the week's most important concept on that channel or a question viewers asked about one, which needs nothing more; the sunday-video-kit skill prepares the topic the plan suggests. A topic that channel has not shown yet would reach it twice, the owner's video and later the series' own: if the owner chooses one, say in the plan that the owner records it once it is out (`npm run yts -- own <topic> -l <language>`, then commit `content/own-videos.json`; only the owner does this), so the series never makes it there, and that `own` names any video of the series on that topic and channel still to go out, for the owner to skip. That Sunday's topic in the other channels is such a topic: the kept channel shows it in its next week.
- **News, when it is real and teachable.** At most two topics a week may come from what is new in system design, AI agents, MCP or evals, and only when it is a distinct concept that can be explained correctly from a specification, release notes or an engineering write-up. Link the source in the plan. No rumours, no benchmark wars, no product announcements dressed up as concepts.
- **Distinct concepts only.** Never a near-copy of a published topic. Never anything involving the owner's employer or day job, and no claims about how a named company's systems work.
- **New topics go into the curriculum** after every published topic, with the same fields as their neighbours (`id`, `title`, `kicker`, `summary`, `keyPoints`, `visualHint`, `visuals`). The change is part of the plan the owner approves; the CEO puts it on the week's branch only after approval (section 7).

## 3. Count the voice budget

ElevenLabs charges about one credit per character of narration. For a storyboard that exists, count exactly with the project's own code:

```bash
npx tsx --eval "
import fs from 'node:fs';
import {buildNarrationScript} from './src/tts/take.ts';
const languages = JSON.parse(fs.readFileSync('config/channel.json', 'utf8')).languages;
for (const id of process.argv.slice(1)) {
  const sb = JSON.parse(fs.readFileSync('content/storyboards/' + id + '.json', 'utf8'));
  const count = (l) => (sb.scenes.every((scene) => scene.narration[l] !== undefined) ? [...buildNarrationScript(sb, l).text].length : 'none yet, count 850');
  console.log(id, languages.map((l) => l + ' ' + count(l)).join('  '));
}
" TOPIC_ID TOPIC_ID
```

It counts the languages the channels publish in. For a topic without a storyboard yet, or a language its storyboard has no narration for, count 850 credits per language. Count only the videos the pipeline makes this week, channel by channel as `week plan` gives them: not the owner's kept slot, the kept channel's late topic in that language only, and nothing for a topic the kept channel shows in a later week. A week of 20 pipeline videos is then about 17,000 credits, and one of six English videos about 5,000. Ask for the estimate plus ten percent, rounded up to the next thousand, as the budget: that covers one re-recorded narration. A narration recorded before is reused for free, so remaking a video whose words did not change costs nothing.

You cannot read the ElevenLabs balance (no agent has the key). Say so in the request; the owner sees it in the ElevenLabs dashboard.

## 4. Write the plan

Save it as the `plan` document on your routine's task: one row per topic the week makes, with the day each channel shows it. With English alone, one column of days is enough, and a narrator for English.

| Topic id | Title | Visual | Hindi, Telugu | English | Narrator en / hi / te | Storyboard | Credits |
|---|---|---|---|---|---|---|---|
| mcp-tool-call-flow | How a Tool Call Flows | diagram | shown last week | Mon 7 Dec | teacher / - / - | ready | 830 |
| mcp-json-rpc | MCP Speaks JSON-RPC | sequence | Mon 7 Dec | Tue 8 Dec | roast / teacher / teacher | ready | 2,410 |
| mcp-transports | stdio vs Streamable HTTP | diagram | Sun 13 Dec | next week | - / teacher / teacher | missing | 1,700 |

Below the table: why these topics (what the reports changed), the news sources, any curriculum change, the owner's slot and the topic suggested for the owner's own video, what `week plan` shows for each channel, the total credits and the budget asked for, and the risks (a topic that may not fit 59 seconds, a late storyboard).

## 5. Ask for one approval

The owner decides from Paperclip's approval card, often on a phone. The card shows the payload's `title`, `summary`, `recommendedAction`, `nextActionOnApproval` and `risks`; every other field appears only as raw JSON behind "See full request". So the title and the summary must state the whole decision: the week (its first day as `YYYY-MM-DD`), the topic ids in day order, the owner's slot as `YYYY-MM-DD/language` (or the words "no owner video"), the credit budget and, whenever the channels do not show the same topic every day, each channel's own topics. The other fields repeat the same values for the checks.

- `topics`: the week's list, the topics in day order as the channels without a kept slot show them (section 2: seven, or the six of Monday to Saturday when every channel keeps the Sunday free). This is exactly what goes into `content/weeks/overrides.json` (section 7). Never add the kept channel's late topics to it: the weekly job puts them first on that channel by itself, and listing one would give the other channels a topic the approval does not name.
- `topicsByLanguage`: what the weekly job makes of that list, for each channel the topic of each day from Monday to Sunday, `null` where it has no video (the owner's slot). Take it from `npx tsx scripts/studio-check-approval.ts --print-plan --week <week> --topics <ids>`, which runs the weekly planner on the checkout.
- **When the channels' topics differ on any day** (apart from the owner's slot itself), the summary lists each channel's topics in day order on a line of its own that starts with the language names and a colon, such as `Hindi, Telugu: id, id, ...` and `English: id, id, ...`; channels with the same topics share a line. Otherwise a numbered list of the days is enough.
- **With English alone**, `languages` is `["en"]`, `topicsByLanguage` has English's row only (its six topics, then `null` on the owner's Sunday), a numbered list of the six days is enough on the card, and its title counts 6 topics and 6 videos. The check below refuses a seventh topic: that channel has no day for it.

Create one Paperclip approval of type `request_board_approval`, linked to your task. In this example English runs one topic behind the other two channels, because the owner kept the Sunday before free:

```json
{
  "type": "request_board_approval",
  "requestedByAgentId": "<your agent id>",
  "issueIds": ["<your routine task id>"],
  "payload": {
    "title": "Week of 2026-12-07: 7 topics, 20 videos, budget 19,000 credits",
    "summary": "Week 2026-W50, starting 2026-12-07. English runs one topic behind Hindi and Telugu (you kept last Sunday free), so each channel in day order, Monday to Sunday:\nHindi, Telugu: mcp-json-rpc, mcp-tools-list, mcp-tool-schema, mcp-build-server, mcp-tool-errors, mcp-tools-resources-prompts, mcp-transports\nEnglish: mcp-tool-call-flow, mcp-json-rpc, mcp-tools-list, mcp-tool-schema, mcp-build-server, mcp-tool-errors, then your Sunday\n\nOwner slot: 2026-12-13/en, your own video. The plan suggests mcp-json-rpc, which English shows on Tuesday, as a deeper take. English is then two topics behind and shows them first next week.\n\n20 pipeline videos, about 17,000 ElevenLabs credits; budget 19,000 credits. Narrators and reasons are in the linked plan.",
    "recommendedAction": "Approve, so the team finishes and checks the storyboards. Nothing is spent until you merge the week's pull request and start Weekly Shorts.",
    "nextActionOnApproval": "When every storyboard has passed the Judge, you get one task with the pull request to merge and the run to start.",
    "risks": ["Two storyboards are not written yet; the pull request waits for their checks."],
    "week": "2026-W50",
    "weekStarting": "2026-12-07",
    "topics": ["mcp-json-rpc", "mcp-tools-list", "mcp-tool-schema", "mcp-build-server", "mcp-tool-errors", "mcp-tools-resources-prompts", "mcp-transports"],
    "topicsByLanguage": {
      "en": ["mcp-tool-call-flow", "mcp-json-rpc", "mcp-tools-list", "mcp-tool-schema", "mcp-build-server", "mcp-tool-errors", null],
      "hi": ["mcp-json-rpc", "mcp-tools-list", "mcp-tool-schema", "mcp-build-server", "mcp-tool-errors", "mcp-tools-resources-prompts", "mcp-transports"],
      "te": ["mcp-json-rpc", "mcp-tools-list", "mcp-tool-schema", "mcp-build-server", "mcp-tool-errors", "mcp-tools-resources-prompts", "mcp-transports"]
    },
    "languages": ["en", "hi", "te"],
    "ownerSlot": {"day": "2026-12-13", "language": "en"},
    "estimatedCredits": 17000,
    "creditBudget": 19000
  }
}
```

Before you send it, bring the checkout up to date (studio-pipeline skill), save the request in `out/` (which git ignores) and check it the way the Producer will (`--draft` skips the status):

```bash
npx tsx scripts/studio-check-approval.ts --draft out/approval-request.json
```

Fix every problem it prints. Only a person on the board can decide the approval. Put your task in review while you wait, and start nothing that spends.

## 6. Create the week's tasks

While the owner decides, get the storyboards ready. For every topic the week makes on any channel (the kept channel's late topic included), as children of your routine task:

1. **Writer**, when the storyboard is missing, invalid, lacks a language or needs a different narrator: the topic id, the day each channel shows it, the visual type, the narrator per language, the keywords from the SEO brief, and anything the reports suggest.
2. **Designer**, blocked by the Writer's task when there is one: the design pass. Not for a topic whose videos wait on another channel (below).
3. **Judge**, blocked by the Designer's task (by the Writer's when there is no Designer task): the final check, with the week (`2026-W50`), whose branch the storyboard goes to. The Judge brings in the Hindi and Telugu reviewers when the week makes the topic in their languages, the Researcher, Compliance and the Marketer, and puts the storyboard on the week's branch of the fork when it passes.

Every topic gets a Judge task, and a Designer task unless its videos wait on another channel, even when its storyboard already exists and is valid: production uses only storyboards the Judge passed.

**A topic whose videos wait on another channel.** The kept channel's late topic is one: the other channels' videos of it were made in last week's run, and go out this weekend, after the week's pull request is merged. They were made from its storyboard as it is, and the publish job refuses a video whose storyboard changed in what that video shows (the scenes and their pictures, labels, steps and cues, the title, the kicker, the hook) or says (its own language's narration, narrator and YouTube text): such a video would be missed. So, until those videos are out:

- the topic gets no Designer task: its pictures were designed and passed last week;
- its Writer task, when it needs one, changes only the narration and YouTube text of the languages the week makes it in, such as the English narration recast for English's own day, which those videos do not say;
- its Judge task checks the languages the week makes it in, and that nothing else changed. Say in the task which languages those are, and which videos wait.

`npm run yts -- validate`, `validate_storyboard` and `save_storyboard` refuse a storyboard that a video made from it and still to go out no longer matches, and name the video. If the picture is wrong and cannot wait, say so in the plan and in the approval's `risks` instead of changing it: the owner then decides whether those videos are made again (Weekly Shorts for their week) and approved again before their time.

## 7. Hand the week to the owner

You are woken when the approval is decided and when your child tasks finish.

**When the approval is approved,** check it (below), then put the plan's own files on the week's branch of the fork (github-workflows skill, "The week's branch on the fork"): the week's entry in `content/weeks/overrides.json` (`{"2026-W50": ["mcp-json-rpc", "..."]}`, exactly the approval's `topics` in day order; keep the other weeks' entries as they are) and, when the plan adds topics, `content/curriculum.json`. Bring the checkout up to date first and edit those files there, starting from them as they are on the default branch; the commit takes each file from the checkout, where it stays until the owner has merged.

**When every topic of the week also has a passed Judge task,** read the week's branch back, all at one commit, its head:

```bash
WEEK="2026-W50"                                         # the plan's ISO week
TOPICS="mcp-tool-call-flow mcp-json-rpc mcp-transports"  # every topic the week makes on any channel
HEAD_SHA="$(GH_TOKEN="$GH_FORK_TOKEN" gh api "repos/$GH_FORK_REPO/branches/studio/$WEEK" --jq .commit.sha)"
FORK_DEFAULT="$(GH_TOKEN="$GH_FORK_TOKEN" gh api "repos/$GH_FORK_REPO" --jq .default_branch)"
echo "head $HEAD_SHA"
# What the week changes: only allowed paths, each added or modified.
GH_TOKEN="$GH_FORK_TOKEN" gh api "repos/$GH_FORK_REPO/compare/$FORK_DEFAULT...$HEAD_SHA" --jq '.files[] | .status + " " + .filename'
# The week's list.
GH_TOKEN="$GH_FORK_TOKEN" gh api "repos/$GH_FORK_REPO/contents/content/weeks/overrides.json?ref=$HEAD_SHA" -H "Accept: application/vnd.github.raw"
# Every topic's storyboard on the branch, whether the week changed it or not, against the checkout.
for ID in $TOPICS; do
  ON_BRANCH="$(GH_TOKEN="$GH_FORK_TOKEN" gh api "repos/$GH_FORK_REPO/contents/content/storyboards/$ID.json?ref=$HEAD_SHA" --jq .sha 2>/dev/null)" || ON_BRANCH=""
  IN_CHECKOUT="$(git hash-object "content/storyboards/$ID.json" 2>/dev/null)" || IN_CHECKOUT=""
  echo "storyboard $ID branch=${ON_BRANCH:-none} checkout=${IN_CHECKOUT:-none}"
done
```

The compare list shows only what the week changes: a storyboard that passed the Judge unchanged is already on the default branch and is not in it. So the list is only for this: nothing outside `content/storyboards/`, `content/weeks/overrides.json` and, when the plan said so, `content/curriculum.json`, and nothing removed or renamed. Whether every topic's storyboard is there comes from the storyboard lines: each must show the same id twice, `branch` equal to `checkout`; `none`, or two different ids, means it is missing or is not the version the checkout holds. The week's entry in `overrides.json` must be exactly the approved topics in day order. A storyboard of a topic that is no longer planned (the owner changed the plan after the Judge passed it) may stay: it was checked, and it waits for its week; list it. Then create the Producer's task, as a child of your routine task: the approval id, the week, the topic ids in day order, the owner's slot, the credit budget, everything the read-back printed (with the head commit), and a link to the plan. The Producer checks that one run would make exactly the approved videos.

**When the Producer reports the week ready** for a head commit, read the head again (`gh api ".../branches/studio/$WEEK" --jq .commit.sha`, as above). It must be the commit the Producer checked; if it is not, the branch changed since: read it back again and give the Producer a new task. Then create one task assigned to the owner (the board user who approved the plan), titled "Merge and make the week of" and the Monday's date:

- the commit the week was checked at, in full and its first seven characters: "Merge only this commit: <first seven> (<full id>)";
- the compare link of the week's branch (github-workflows skill): open it, tap "Create pull request", and before merging check three things: the pull request's last commit (Commits tab) is that commit; "Files changed" lists only `content/storyboards/*.json`, `content/weeks/overrides.json` and, when the plan said so, `content/curriculum.json`; and each is a plain file with the content you expect, a storyboard many lines of JSON. A file whose whole content is one line naming another path is a symbolic link: do not merge. When the repository runs the "Studio paths" check on pull requests from forks (docs/PAPERCLIP.md), it must be green. If anything differs, do not merge, and say so on the task. From a computer, `gh pr merge <number> --merge --match-head-commit <full id>` merges only that commit;
- then GitHub, Actions, Weekly Shorts, Run workflow, with every field left empty for the coming week (or the week typed in, for a later one). That run records the voices and spends about the approved credits;
- "When the run has started, mark this task done."

From then on nobody puts anything on the week's branch: the owner reviews exactly that commit. If something must change after all (the owner asked for a repair, a check failed), cancel the owner's task first, saying why, have the change made and checked as before, and hand over the new head in a new task.

Then create the Producer's follow-up task, blocked by the owner's task: follow the week's run of `weekly.yml` and report. When the Producer reports the run, create a task for the Judge to check it. When the Judge's verdict is in, close your routine task with a one-paragraph summary; the Saturday reminder takes it from there.

If the approval was rejected or sent back, change the plan as the owner asked and resubmit that approval, or create a new one for a different week or different topics. Never reuse an approval for anything other than what it says.

## Checking an approval

Before acting on the week's approval, the CEO (before putting files on the branch) and the Producer (before reporting the week ready) bring the checkout up to date (studio-pipeline skill), read the approval with their Paperclip credentials and check it:

```bash
curl -sf -H "Authorization: Bearer $PAPERCLIP_API_KEY" "$PAPERCLIP_API_URL/api/approvals/APPROVAL_ID" \
  | npx tsx scripts/studio-check-approval.ts --topics id1,id2,id3,id4,id5,id6,id7 --owner-slot 2026-12-13/en --credits 17000
```

Pass the topics, the owner's slot and the credits you are about to act on. The check also plans the approval's week with the weekly planner on the checkout (its configuration, curriculum, ledger, week records and the owner's own videos), with the approved topics as the week's list, as `npm run yts -- week plan --week <week> --topics <ids>` shows it. It prints `ok` only when the approval is approved; its card states the week, the topics in that order, each channel's own topics when they differ, the owner's slot and the budget; its `topicsByLanguage` and owner slot are exactly what the planner gives and what `config/channel.json` keeps free; and they equal what you passed, with the credits within the budget. Anything else: stop and ask the CEO, or as the CEO, ask the owner again. A plan that changed since the owner approved it (a video published or missed meanwhile) is a new decision for the owner. A comment that says "approved" is not an approval.
