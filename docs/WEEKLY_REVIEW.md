# The weekly review

Every week works the same way:

1. **Friday evening** the weekly job makes next week's videos: 7 days, every language, 21 videos with one video per channel per day. They land in your OneDrive, in `YouTube Shorts/<week>/Review`.
2. **Over the weekend** you watch them on your phone and move the ones you want posted to `Approved`, and the ones you do not to `Skipped`.
3. **From Monday** the publish job uploads each approved video a day or so ahead of its time, private and scheduled, and YouTube makes it public at that time. Nothing you did not approve is ever posted.

This page is the routine, written for the OneDrive app on a phone. The one-time setup is in [ONEDRIVE_SETUP.md](ONEDRIVE_SETUP.md) and [YOUTUBE_SETUP.md](YOUTUBE_SETUP.md).

## The weekend, step by step

1. Open the **OneDrive** app. Go to **YouTube Shorts**, then the folder of next week, for example **2026-W50** (weeks are numbered the ISO way; the folder with the highest number is next week).
2. Open **README.txt** if you want the list of the week: each video's day, time, language and state.
3. Open **Review**. The videos are sorted by day: `2026-12-07 Mon 1 EN Load Balancing.mp4`, then the Hindi and Telugu ones of the same day. Tap one to watch it.
4. For each video, decide:
   - **Post it:** tap the three dots (or long-press it) > **Move** > go up to the week's folder > **Approved** > **Move here**.
   - **Do not post it:** the same, into **Skipped**.
   - Move only the `.mp4`. The `.srt` (captions) and `.json` (title, description, time) next to it follow on their own.
5. That is all. You can change your mind until the video is uploaded: move it from Approved to Skipped or back.

You can select several videos at once (long-press one, then tap the others) and move them together.

**Anything still in Review when its time comes is not posted.** It is marked "missed" and its topic comes back in a later week. Nothing in Skipped is ever posted.

## Approving through Claude or a terminal

The same decisions, without the phone. Claude Code in this repository has the `week_status`, `approve_slots` and `skip_slots` tools: "show me next week", "approve all of next week except Wednesday's Hindi". It moves the files exactly as you would, and it needs your OneDrive sign-in in `.env`, so do this on your own computer.

From a terminal:

```bash
npm run yts -- week status                       # the week being reviewed, as OneDrive has it now
npm run yts -- week approve all                  # everything still in Review
npm run yts -- week approve mon tue/en           # all of Monday, and Tuesday's English
npm run yts -- week skip 2026-12-09-1-hi          # one video, by the id week status shows
npm run yts -- week skip load-balancing           # a topic in every language
```

A selector is a slot id, a day (`mon` or `2026-12-07`), a language (`en`, `hi`, `te`), a topic id, or `all`; join two with `/` to mean both. From Friday to Sunday the commands work on the coming week; add `--week 2026-W50` for another.

## When things go out

| Language | Time (Asia/Kolkata) |
| --- | --- |
| Hindi | 19:00 |
| Telugu | 19:30 |
| English | 20:30 |

The times, the zone and the number of videos a day are in `config/channel.json` under `schedule` (section "Settings" below).

The publish job runs every six hours. It uploads an approved video when its time is less than 36 hours away, so most videos are on YouTube, private and scheduled, a day before they go public. After the upload the files move to **Posted**.

- **Approving late?** A video approved less than about seven hours before its time may miss its slot. Run it by hand: GitHub > **Actions** > **Publish approved Shorts** > **Run workflow**, or `npm run yts -- publish`.
- **Changed your mind about a video in Posted?** It is already on YouTube. Open it in YouTube Studio and set it to Private (or delete it) before its time.
- **A video went out with a mistake?** Take it down in YouTube Studio. The ledger keeps it as published, so it is not uploaded again.

## Choosing next week's topics

The weekly job takes topics in the order of `content/curriculum.json`, leaving out those already published or planned. To put your own first:

- add them to `content/weeks/overrides.json`, by week:

  ```json
  {"2026-W50": ["tool-call-evals", "agent-loop"]}
  ```

- or, when you run **Weekly Shorts** by hand, list them in **topics**.

`npm run yts -- week plan` shows what next week would hold, without making anything. A topic you skipped is not planned again by itself; put it in the list to have it made again (after fixing its storyboard, for example). A missed topic comes back on its own.

## If something goes wrong

GitHub emails you when a run fails. The run's page on GitHub lists the problems at the top.

| What happened | What it means | Do this |
| --- | --- | --- |
| Weekly run failed with "Cannot open OneDrive" or `AADSTS700082` | The OneDrive sign-in is missing or ran out (it lasts 90 days). Nothing was made, so no credits were spent | Sign in again: [ONEDRIVE_SETUP.md](ONEDRIVE_SETUP.md) section 6, then run **Weekly Shorts** by hand |
| Weekly run failed on some videos | Those videos were not made; the others are in Review | The Saturday morning run tries again by itself. Or run **Weekly Shorts** by hand |
| A weekly run stopped at the time limit | It made the first days | The Saturday run, or a manual run, makes the rest; nothing is made twice |
| A video is "made again" and back in Review | Its storyboard or the channel's look changed after it was made, so the old video would no longer match | Approve the new one |
| Publish run failed: "still PRIVATE after its publish time" | YouTube did not publish a scheduled video | Open it in Studio and make it public. If Studio refuses, see "Switching to public" in [YOUTUBE_SETUP.md](YOUTUBE_SETUP.md) |
| Publish run failed: "channelId is not set" | Scheduled uploads need the channel id in `config/channel.json` | [YOUTUBE_SETUP.md](YOUTUBE_SETUP.md) section 8 |
| Publish run says "Stopping: ... quota" | The day's YouTube API quota is used up | Nothing: the next run after midnight Pacific Time uploads the rest |
| Publish run refused a file "not the one that was made" | The `.mp4` in Approved was replaced or damaged | Put the original back, or run **Weekly Shorts** for that week to make it again |
| `week status` warns the sign-in runs out soon | Two weeks or less left | [ONEDRIVE_SETUP.md](ONEDRIVE_SETUP.md) section 6 |

## Settings

In `config/channel.json`:

```json
"mode": "review",
"schedule": {
  "timezone": "Asia/Kolkata",
  "weekStartsOn": "monday",
  "perChannelPerDay": 1,
  "publishAt": {"en": "20:30", "hi": "19:00", "te": "19:30"},
  "autoApprove": false,
  "uploadAheadHours": 36,
  "minLeadMinutes": 20
}
```

| Setting | What it does |
| --- | --- |
| `mode` | `"review"`: this routine. `"auto"`: the older daily job makes and posts one topic a day without review, and the weekly and publish jobs do nothing |
| `timezone` | The zone of the times and of the calendar week. Any IANA name; summer time is handled |
| `weekStartsOn` | `"monday"` (ISO weeks), `"sunday"` or `"saturday"` |
| `perChannelPerDay` | Videos per channel per day. With 2 or more, give each language a list of times: `"en": ["13:00", "20:30"]` |
| `publishAt` | Local time per language |
| `autoApprove` | `true` puts every video straight into Approved: everything is posted unless you move it to Skipped in time |
| `uploadAheadHours` | How far ahead of its time an approved video is uploaded |
| `minLeadMinutes` | An approved video closer than this to its time is not uploaded any more (missed) |

In review mode `youtube.privacyStatus` and `youtube.publishAfterHours` are not used: every video is uploaded private, scheduled for its slot.

## What a week costs

| Item | Per week (21 videos) | Per month |
| --- | --- | --- |
| ElevenLabs voice-over | about 18,000 credits (about 850 per video) | about 77,000: the Creator plan (121,000) covers it, Starter (30,000) does not |
| A video made again from a recorded take | 0 credits | |
| GitHub Actions | about 1 to 2 hours for the weekly run, a few minutes a day for publishing | free on a public repository |
| YouTube API quota | 3 of the 100 daily uploads, about 1,400 of the 10,000 daily units | |
| OneDrive | about 300 to 500 MB | delete old weeks' `Posted` folders when space runs short |
