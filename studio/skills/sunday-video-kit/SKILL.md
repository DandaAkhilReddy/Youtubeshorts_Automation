---
name: sunday-video-kit
description: How the Writer and the Designer prepare the kit for the owner's own Sunday video, recorded on camera every week. Finding the topic and language in the approved plan, writing talking points rather than a script, making the on-screen diagram from the day's storyboard for free, drafting the title and thumbnail text, and handing it all to the owner. Read it for the Sunday video kit routine and its tasks.
---

# The owner's Sunday video

Every Sunday the owner records one video on camera, in one language. It is the only video on the channels with a real face and a real voice, and the strongest sign to viewers and to YouTube that a person stands behind Akhilreddydanda. The weekly plan leaves that language's Sunday slot free, and the pipeline does not make a video for it. The studio prepares a kit by Wednesday evening, so the owner has the rest of the week to prepare. Whether and what to record is always the owner's choice.

## 1. Find the topic

Read the `plan` document of the approved plan for this week (the latest "Plan next week" task whose approval was approved). It names the topic suggested for the owner's video and the owner's language. By default that is a topic the owner's channel has shown already, such as the week's most important concept there or a question viewers asked about one: the channel with the kept Sunday shows every topic of the series itself, later than the other channels, so a video on a topic it has not shown yet (that Sunday's topic in the other channels, for one) would reach it twice. If the plan says there is no owner video this week, close the task in one line. If the topic or the language is missing, ask the CEO and stop.

## 2. The outline (Writer)

Save it as the task's `outline` document, in the owner's language, with the technical terms in English:

- **The hook:** one sentence for the first three seconds: the stake or the surprise, said the way the owner would say it.
- **Three to five beats:** one idea each, in the order of the topic's key points, each with what the diagram shows at that moment.
- **The takeaway:** the one rule to remember, and the cost or trade-off.
- **The close:** one line pointing to the series on the channel's website. No begging for subscribers.
- **Length:** a vertical Short of up to 60 seconds, unless the owner asked for a longer video.

Talking points, not a script: the owner speaks in their own words, and the video is better for it. Never write lines about the owner's life, work or opinions.

## 3. The diagram (Designer)

The Writer gives the Designer a child task. The topic's storyboard already exists when the owner's channel has shown it.

- Render a free silent preview in the owner's language: `produce_short` with voice `"silent"` (or `npm run yts -- produce <topic> --silent -l <lang>`). It writes to `out/<topic>/<lang>/preview/`.
- Render three to six stills at the beats of the outline with `preview_frames`.
- Upload the preview video and the stills to the task as artifacts, so the owner can use them as an on-screen insert or a backdrop. Its timing comes from text length, not from the owner's voice; it is a visual aid, not a finished video.
- Write the first-frame and thumbnail text with the first-frame-and-thumbnail skill, with the language label in the owner's language. Whether the owner's face is on the thumbnail is the owner's choice.

When the topic is not one with a storyboard (the owner asked for something else), make no new storyboard for it: offer stills from the closest existing one, or none, and tell the CEO in case the topic should join the curriculum.

## 4. Title and description (Writer)

Save them as the task's `metadata` document: a title, a description, five to ten tags and three hashtags in the owner's language, following docs/STORYBOARD_GUIDE.md section 12. Say that the Marketer can review them if the owner wants.

## 5. A short checklist for the owner

Add it at the end of the outline:

- nothing about the employer, its products, projects, colleagues or customers, and no screens or windows from work in the background;
- no personal details of anyone else on camera or on screen;
- the claims stay within the topic's key points;
- the video is the owner's own face and voice, so no AI disclosure is needed unless something in it is synthetic or altered;
- the owner uploads the Sunday video themselves; it does not go through the publish workflow;
- when the video is on a topic of the series that the channel has not shown yet, the owner records it once it is out, on their own computer: `npm run yts -- own <topic> -l <language> --video <its address>`, then commits `content/own-videos.json`, so the pipeline never makes that topic for that channel as well, and skips any video of the series on it that `own` names. A topic the channel has shown already needs nothing.

## 6. Hand it over

When both parts are done, create one task assigned to the owner, "Your Sunday video kit" and the topic, with links to the documents and the artifacts, and close your task. Never schedule, upload or publish the owner's video, and never chase the owner to record it.
