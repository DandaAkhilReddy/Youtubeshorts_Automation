---
name: first-frame-and-thumbnail
description: How to make the first frame of a Short stop the scroll and say the topic, how every first frame and thumbnail shows the language (English, Hindi or Telugu, in its own script) and the Akhilreddydanda mark, and how to write a thumbnail spec per language that the owner can apply. Read it for every design pass and every thumbnail.
---

# The first frame and the thumbnail

In the Shorts feed a viewer sees the video already playing and decides in about a second whether to stay. The first frame does the job a thumbnail does for a long video. Where YouTube does show a still for a Short (search results, the channel page, a shared link), it is a frame of the video or a thumbnail the owner sets. Both must say, at a glance: what this is about, and that it is in the viewer's language.

## What every first frame shows

Check frame `0` and frame `45` in every language the channels publish in (`languages` in `config/channel.json`; English alone for now) with `preview_frames`, and look at them on the Read tool at their real size.

1. **The topic in a few words.** The header title (the concept name, at most 28 characters) and the hook (the stake line, at most six words, shown large for the first two and a half seconds). The hook says why the viewer should care: "1 server. 1 million users." beats "Load balancing explained". Both are English and plain Latin letters, the same in every language.
2. **A picture already in motion.** The diagram has started drawing by frame `45`: the first boxes are there, and the viewer can see what kind of system this is.
3. **Nothing else.** No notes under the diagram during the hook, no crowded rows, nothing near the edges where the phone's interface sits.
4. **The language label:** English, हिंदी or తెలుగు, each in its own script.
5. **The Akhilreddydanda mark.**

Items 1 to 3 are in the storyboard and yours to fix in the design pass. Items 4 and 5 cannot be: storyboard text is plain Latin and identical in every language, so a language label or a brand mark has to be drawn by the video's template (the header or a corner mark). If the template does not draw them yet, write it down once for the CEO as a proposal for the owner (what, where, how large, in which script), and keep checking that the storyboard leaves room for them. Never fake them with storyboard labels.

## A good hook

- At most six words, read in under two seconds.
- A stake or a surprise, not a definition: a number that sounds like a problem, a failure about to happen, a question the video answers.
- True. The video must deliver what the hook promises within its 59 seconds.
- Different from the last few days' hooks in rhythm and wording.

## The thumbnail spec

The pipeline does not make thumbnails yet. For every planned topic, write a spec the owner can use in YouTube Studio wherever YouTube lets a Short have a custom thumbnail, and that a future pipeline feature could follow. Save it as your task's `thumbnail` document, with a row for each language the channels publish in (the example below has all three):

| Language | Background | Big words | Language label | Mark | Notes |
|---|---|---|---|---|---|
| en | frame 812, the moment server two fails | Load Balancing | English | Akhilreddydanda, top left | The red failed box must stay visible |
| hi | the same frame | Load Balancing | हिंदी | Akhilreddydanda, top left | |
| te | the same frame | Load Balancing | తెలుగు | Akhilreddydanda, top left | |

- **Background:** a frame of the video itself, chosen with `preview_frames`: the moment that shows the idea best, usually the key step. Upload the frame to your task so the owner can use it.
- **Big words:** two to four words, the concept name as on the header, large enough to read at the size of a phone's search result.
- **Language label:** in its own script, always on the same corner, so a viewer scrolling the channel page learns where to look.
- **Mark:** Akhilreddydanda, small, the same place every time.
- **Style:** the whiteboard look of the videos: marker colours on white, high contrast, no photographs, no faces, no arrows pointing at nothing. The owner's Sunday video is the exception: whether their face is on its thumbnail is the owner's choice.

## Never

- A thumbnail or first frame that promises something the video does not show.
- Images, logos or styles taken from other channels, or anyone's face without their say-so.
- A language label that does not match the video's language.
