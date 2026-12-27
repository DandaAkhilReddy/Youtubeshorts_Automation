# The weekly review

Every week works the same way:

> The timers of these jobs are switched off since December 2026: start **Weekly Shorts** and **Publish approved Shorts** by hand in the Actions tab, or switch the timers on (README, "Posting every day").

1. **Friday evening** the weekly job makes next week's videos: 7 days, every language, one video per channel per day (21 videos, fewer when you keep slots free for your own videos). They land in your OneDrive, in `YouTube Shorts/<week>/Review`.
2. **Over the weekend** you watch them on your phone and move the ones you want posted to `Approved`, and the ones you do not to `Skipped`.
3. **From the day before each video's time** the publish job uploads each approved video, private and scheduled, and YouTube makes it public at its time. Monday's videos go up on Sunday around midday (India time), while you may still be reviewing the rest of the week. Nothing you did not approve is ever posted.

This page is the routine, written for the OneDrive app on a phone. The one-time setup is in [ONEDRIVE_SETUP.md](ONEDRIVE_SETUP.md) and [YOUTUBE_SETUP.md](YOUTUBE_SETUP.md).

## The weekend, step by step

1. Open the **OneDrive** app. Go to **YouTube Shorts**, then the folder of next week, for example **2026-W50** (weeks are numbered the ISO way; the folder with the highest number is next week).
2. Open **README.txt** if you want the list of the week: each video's day, time, language and state, the slots kept free for your own videos, and from when the first videos can be uploaded.
3. Open **Review**. The videos are sorted by day: `2026-12-07 Mon 1 EN Load Balancing.mp4`, then the Hindi and Telugu ones of the same day. Tap one to watch it.
4. For each video, decide:
   - **Post it:** tap the three dots (or long-press it) > **Move** > go up to the week's folder > **Approved** > **Move here**.
   - **Do not post it:** the same, into **Skipped**.
   - Move only the `.mp4`. The `.srt` (captions) and `.json` (title, description, time) next to it are moved after it by the publish job, the next time it looks at that week.
5. That is all. You can change your mind until the video's time, also after it was uploaded (see "When things go out").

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

A selector is a slot id, a day (`mon` or `2026-12-07`), a language (`en`, `hi`, `te`), a topic id, or `all`; join two with `/` to mean both. From Friday to Sunday the commands work on the coming week; add `--week 2026-W50` for another. An approval closer than `minLeadMinutes` (20) to the video's time is refused: the upload could not finish before it.

## When things go out

| Language | Time (Asia/Kolkata) |
| --- | --- |
| Hindi | 19:00 |
| Telugu | 19:30 |
| English | 20:30 |

The times, the zone and the number of videos a day are in `config/channel.json` under `schedule` (section "Settings" below).

The publish job runs every six hours (06:11, 12:11, 18:11 and 00:11 India time). It uploads an approved video once its time is less than 36 hours away, so each day's videos go up around midday the day before: Monday's on Sunday at about 12:11. After the upload the files move to **Posted**, and the video waits on YouTube, private, until its time.

- **Changed your mind after the upload?** Until the video's time the folder still decides. Move it from Posted to **Skipped** (or back to Review), and the next publish run takes it off YouTube's schedule: it stays private on YouTube and does not go public. Move it back to Approved before its time and it is scheduled again. `week skip` does the same. The job runs every six hours, so when the time is closer than that, also set the video to Private in YouTube Studio yourself, or start the job by hand (next point). Deleting the `.mp4` instead does not take the video off: deleting can be tidying up, so the next publish run before its time fails once and names the video, its time and the YouTube Studio link. Move it to Skipped (OneDrive keeps deleted files in its recycle bin).
- **Approving late?** A video approved less than about seven hours before its time may miss its slot. Start the job by hand: GitHub > **Actions** > **Publish approved Shorts** > **Run workflow**. It waits for any run already going, so nothing is posted twice. (`npm run yts -- publish` on a computer works too and takes the same lease in OneDrive, but the GitHub button is the one to use: it also records what it posted in the repository.)
- **After the video's time** it is public, and moving files does not take it down. Take it down in YouTube Studio. The ledger keeps it as published, so it is not uploaded again. If you moved it to Skipped after the last publish run before its time, the next run fails once to tell you it went public anyway.

## Slots kept free for your own videos

When you record a video yourself, for example one on camera every Sunday, keep its slot free: the weekly job then plans and makes nothing there, and the publish job never touches it. You upload your own video in YouTube Studio as usual. When it is on a topic of the series, record it afterwards (`npm run yts -- own <topic> -l <language>`, next section), so that channel never gets a video of the series on it too. In `config/channel.json`:

```json
"schedule": {
  "reserved": [{"weekday": "sunday", "languages": ["en"], "note": "owner's on-camera video"}]
}
```

- `weekday`: `monday` to `sunday`.
- `languages`: the channels whose slot is kept free that day, for example `["en"]` or `["en", "hi"]`.
- `note`: what it is for. The week's README.txt lists these slots under **KEPT FREE FOR YOUR OWN VIDEOS**, and `week status` and the `week_status` tool show them too.
- `index` (optional): with more than one video a day per channel, which one to keep free (1 is the earliest). Left out, every video of that day in those languages.

The default is an empty list: nothing is kept free until you add a slot. Each channel keeps the curriculum order, so a channel with a slot kept free shows that day's topic on its next day instead, and falls one more topic behind the other channels for each week a slot is kept free. Every topic still goes out on every channel, also with a list of topics for the week (next section), and viewers never see the difference, because each language is its own channel. A reservation added after a week was made also counts: a video already made for that slot is not posted (it shows as "not posted: the slot is kept free"), and one already uploaded is taken off YouTube's schedule by the next publish run, whichever folder its `.mp4` is in, and stays private there; README.txt and the `week_status` tool list it among the slots kept free for you with what became of it, and `week status` says so on its line and counts it among them, as they do for a video made, planned, skipped or missed there before. When the slot is kept free after the last publish run before the video's time, it goes public, and the next run fails once to tell you. The job runs every six hours, so when the video's time is closer than that, also set it to Private in YouTube Studio. After its time it is public, and only YouTube Studio can take it down. To post it after all, take the slot out of `reserved` and move its `.mp4` to Approved before its time.

A slot kept free only after its video's time, such as a weekday you keep free from now on, looks the same to the publish job as one kept free too late: `config/channel.json` does not say when you changed it. So the run after fails once for that video too, and says what to do either way: nothing, when you kept the slot free only after the video's time and it went public as planned; if YouTube left it private, set it to Public in YouTube Studio yourself.

## Choosing next week's topics

The weekly job takes topics in the order of `content/curriculum.json`, leaving out those already published or planned. Each channel is filled on its own and keeps that order: when a topic is still missing on one channel (its video there was missed, or that day was kept free for you), that channel gets it on its next day while the others go on with the next topic, so no channel is left without a video and none loses a topic. To put your own topics first:

- add them to `content/weeks/overrides.json`, by week, before Friday's run:

  ```json
  {"2026-W50": ["tool-call-evals", "agent-loop"]}
  ```

- or, when you run **Weekly Shorts** by hand, list them in **topics**.

Topics you list come first, in their order, with one exception: a channel that still lacks a topic the others have shown, such as the one whose Sunday you keep free, gets that topic on its next day, before your list, and your list follows there in its order. With a list for the whole week, as the studio writes it (docs/PAPERCLIP.md), that channel shows the topics at the end of the list in a later week, ahead of that week's list, and the run's log names them ("goes out in en in a later week"). No topic is lost on any channel.

When a video of your own covers a topic of the series in a language, for example your Sunday video on that Sunday's topic, record it once it is out:

```bash
npm run yts -- own mcp-transports -l en --video https://youtube.com/shorts/<id>
```

then commit `content/own-videos.json` and push it. The weekly and daily jobs then never make that topic for that channel. Without the record nothing knows about your video, and that channel gets the topic from the series as well, on its next day, as a second video of it. `own` also names any video of the series on that topic and channel that is still to go out, for you to skip.

A topic you list after Friday goes on a day of that week that you skipped: skip the day's videos (on the phone, or `week skip <day>`), then run **Weekly Shorts** by hand with the topic. It is made into Review like the others. When the week has no free or skipped day for it, the run says so and makes nothing for it.

`npm run yts -- week plan` shows what next week would hold, without making anything. A topic you skipped is not planned again by itself; put it in the list to have it made again in a later week (after fixing its storyboard, for example). A missed topic comes back on its own.

## If something goes wrong

GitHub emails you when a run fails. The run's page on GitHub lists the problems at the top. The week's README.txt also says when topics are running out, weeks ahead, and when the OneDrive sign-in is about to end.

| What happened | What it means | Do this |
| --- | --- | --- |
| Weekly run failed with "Cannot open OneDrive" or `AADSTS700082` | The OneDrive sign-in is missing or ran out (it lasts 90 days). Nothing was made, so no credits were spent | Sign in again: [ONEDRIVE_SETUP.md](ONEDRIVE_SETUP.md) section 6, then run **Weekly Shorts** by hand |
| Weekly run failed: "The OneDrive sign-in ... runs out ... in N days" | A week or less is left. The week was made as usual; the run is marked failed only so that you hear about it | [ONEDRIVE_SETUP.md](ONEDRIVE_SETUP.md) section 6 |
| Weekly run failed: "channelId is not set", or a token "belongs to the channel ..." | That language's videos could not be published, so they were not made and no credits were spent on them | [YOUTUBE_SETUP.md](YOUTUBE_SETUP.md) section 8, then run **Weekly Shorts** by hand |
| Weekly run failed: "has no video for ... every topic ... is published or planned" | The curriculum ran out | Add topics to `content/curriculum.json`, then run **Weekly Shorts** by hand |
| Weekly run failed on some videos | Those videos were not made; the others are in Review | The Saturday morning run tries again by itself. Or run **Weekly Shorts** by hand |
| A weekly run stopped at the time limit | It made the first days | The Saturday run, or a manual run, makes the rest; nothing is made twice |
| `validate` (or CI) fails: "made video ... was made from another version of this storyboard and is still to go out" | A storyboard was changed in what a video made from it, and waiting in Review or Approved for its time, shows or says (the pictures, or that video's own narration, narrator or YouTube text). The publish job would refuse that video, and it would be missed | Undo the change until the video is out, or run **Weekly Shorts** for that video's week to make it again and approve it again before its time. `save_storyboard` refuses such a change too |
| A video is "made again" and back in Review | Its storyboard (the pictures, or that video's own narration, narrator or YouTube text; another language's script does not count) or the channel's look (its template, or burned-in captions turned on or off) changed after it was made, or it had no voice-over, so the old video would be refused | Approve the new one |
| Publish run failed: "still PRIVATE after its publish time" | YouTube did not publish a scheduled video | Open it in Studio and make it public. If Studio refuses, see "Switching to public" in [YOUTUBE_SETUP.md](YOUTUBE_SETUP.md) |
| Publish run failed: "could not be taken off YouTube's schedule" | You moved an uploaded video out of Approved, or kept its slot free for your own video, but the change did not go through | Set it to Private in YouTube Studio before its time (the message has the link) |
| Publish run failed: "went public at its time, but its .mp4 is now in Skipped" | It was moved after the last run before its time | Take it down in YouTube Studio if you meant to |
| Publish run failed: "went public at its time, and its slot is kept free" | You kept its slot free after the last run before its time, or only after its time (a weekday kept free from now on) | Take it down in YouTube Studio if you meant it to stay off; if you kept the slot free only after its time, nothing |
| Publish run failed: "still private on YouTube after its time, and its slot is kept free" | You set it to Private yourself after keeping its slot free, or you kept the slot free only after its time and YouTube did not publish it | If you want it out, make it public in YouTube Studio (if Studio refuses, see "Switching to public" in [YOUTUBE_SETUP.md](YOUTUBE_SETUP.md)); otherwise nothing |
| Publish run failed: "its .mp4 is in none of the week's folders (deleted?)" | An uploaded video's file was deleted before its time; the video still goes out | Put the `.mp4` in Skipped (from OneDrive's recycle bin) or set the video to Private in YouTube Studio (the message has the link). If you only tidied up, nothing |
| Publish run failed: "Another publish run is going" | Two runs started together (one may be on a computer); this one uploaded nothing | Nothing, or start **Publish approved Shorts** again once the other run has finished |
| Publish run failed: "The video is on YouTube ... recorded in the ledger" | The upload reached YouTube but ended in an error | Check the video in Studio (the message has the link). It is never uploaded again |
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
  "minLeadMinutes": 20,
  "reserved": []
}
```

| Setting | What it does |
| --- | --- |
| `mode` | `"review"`: this routine. `"auto"`: the older daily job makes and posts one topic a day without review, and the weekly and publish jobs do nothing |
| `timezone` | The zone of the times and of the calendar week. Any IANA name; summer time is handled |
| `weekStartsOn` | `"monday"` (ISO weeks) or `"sunday"`. Either leaves the weekend to review a week made on Friday |
| `perChannelPerDay` | Videos per channel per day. With 2 or more, give each language a list of times: `"en": ["13:00", "20:30"]` |
| `publishAt` | Local time per language |
| `autoApprove` | `true` puts every video straight into Approved: everything is posted unless you move it to Skipped in time |
| `uploadAheadHours` | How far ahead of its time an approved video is uploaded |
| `minLeadMinutes` | An approved video closer than this to its time is not uploaded any more (missed), and cannot be approved |
| `reserved` | Slots kept free for your own videos (section above). Empty by default |

In review mode `youtube.privacyStatus` and `youtube.publishAfterHours` are not used: every video is uploaded private, scheduled for its slot.

## What a week costs

| Item | Per week (21 videos) | Per month |
| --- | --- | --- |
| ElevenLabs voice-over | about 18,000 credits (about 850 per video; 850 less for each slot kept free) | about 77,000: the Creator plan (121,000) covers it, Starter (30,000) does not |
| A video made again from a recorded take | 0 credits | |
| GitHub Actions | about 1 to 2 hours for the weekly run, a few minutes a day for publishing | free on a public repository |
| YouTube API quota | 3 of the 100 daily uploads, about 1,400 of the 10,000 daily units (51 more for each video taken off its schedule) | |
| OneDrive | about 300 to 500 MB | delete old weeks' `Posted` folders when space runs short |
