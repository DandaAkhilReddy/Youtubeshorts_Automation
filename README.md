# YouTube Shorts Automation

## Two systems

| | What it makes | Start here |
|---|---|---|
| **News videos with a presenter** (`news/`): the way we work now | vertical films of 90 to 150 seconds: real videos, photographs, documents and map flights above, a talking presenter below (from your own portrait, or a drawn one), captions word by word, several languages | **[news/README.md](news/README.md)** |
| **Animated Shorts** (everything else here) | 59-second and 3-minute diagrams that explain one system-design concept, in English, Hindi and Telugu, made and uploaded by jobs on GitHub (their timers are switched off) | the rest of this page |

Try the news videos, free and without any account: `npm install`, `npm run news -- setup`, `npm run news -- example`.

Nobody's face, recordings, videos or keys are in this repository; you bring your own.

**In a clone of your own** change `config/channel.json` before you use the animated Shorts: the ids of the voices there belong to the account of this channel and do nothing in another one. `recorder.branch` is the branch whose `content/recorder.json` a cloud session reads before it records a 3-minute Short: `main`, unless you work on another one.

**Licence:** [MIT](LICENSE). You may use, change and pass on the code, also to earn money, as long as the licence text stays with it. It does not cover the channel's name, or the face and the voice of its owner. The projects this code uses have licences of their own: [Remotion](https://www.remotion.dev), for example, needs a paid one in larger companies.

## The animated Shorts

One system-design concept a day, explained in exactly 59 seconds with an animated diagram, in English, Hindi and Telugu.

Each topic has one **storyboard**: a diagram script (boxes, arrows, messages moving between them) plus a narration per language. The same animation is rendered for every language; only the voice changes, and every animation step fires on the matching spoken word in that language.

```
topic ──▶ storyboard ──▶ voice-over ──▶ timeline ──▶ animation ──▶ mix + mux ──▶ verify ──▶ upload
          Claude          ElevenLabs     59.000 s     Remotion      ffmpeg        hard gate   YouTube
          (or you)        + timestamps   exactly      1080×1920                   on the file (3 channels)
```

## What you need

| What | Used for | Where it lives |
|---|---|---|
| ElevenLabs API key | Voice-over in three languages | `.env` locally, a repository secret in GitHub Actions, a network secret in the Claude Code cloud environment |
| Claude API key (or Claude through Microsoft Foundry) | Writing a storyboard when a topic has none yet | Repository secret. Not needed if you write storyboards yourself or in a Claude Code session |
| YouTube Data API OAuth client + one refresh token per channel | Uploading | Repository secrets. One-time setup: [docs/YOUTUBE_SETUP.md](docs/YOUTUBE_SETUP.md) |
| Your personal Microsoft account's OneDrive (never an employer's) and an app registration | Where the week's videos wait for your approval | Repository secrets. One-time setup: [docs/ONEDRIVE_SETUP.md](docs/ONEDRIVE_SETUP.md) |
| Node 22 and ffmpeg | Running anything | Your machine or the CI runner |

## Quick start

```bash
npm ci
```

```bash
cp .env.example .env
```

Fill in `ELEVENLABS_API_KEY` in `.env`, then:

```bash
npm run yts -- validate
```

```bash
npm run yts -- stills load-balancing -l en -f 0,520,1180
```

```bash
npm run yts -- produce load-balancing --silent -l en
```

```bash
npm run yts -- produce load-balancing -l en
```

The first three cost nothing. `--silent` writes a preview without a voice to `out/load-balancing/en/preview/`; a preview can never be uploaded. The last command generates the real voice-over (about 860 ElevenLabs credits for the English sample) and writes `out/load-balancing/en/load-balancing-en.mp4`.

A recorded take is kept in `.cache/tts`, so re-rendering the same narration is free. Add `--cached` to make that a guarantee: the command then reuses the recorded take and fails instead of recording a new one.

| Command | What it does |
|---|---|
| `npm run yts -- validate [topic...] [--format short3]` | Checks storyboards: schema, references, cue markers in every language, narration length, whether every label fits its box, whether anything in a diagram is drawn over something else (it plays each diagram scene as it is drawn, in every language, to see), and which languages are still missing. `--format short3` checks the 3-minute storyboards in `content/shorts3` instead, against their template |
| `npm run yts -- stills <topic> -l <lang> -f <frames> [-t <template>] [--captions] [--format short3] [--sheet]` | Renders preview frames (free), in another template if you name one, with burned-in captions if you ask for them. `--sheet` tiles them, a dozen to a picture, each with its scene, its cue and its frame number; without `-f`, one frame 12 frames after every cue |
| `npm run yts -- templates <topic> [-l <lang>] [--only <names>] [--captions]` | Renders the same video in every template, to choose the channel's look by (free). `--captions` burns captions into the samples |
| `npm run yts -- produce <topic> [-l <lang>] [--silent \| --cached] [--format short3]` | Makes the finished video and verifies it. `--silent`: a free preview without voice. `--cached`: only with a take that is already recorded. `--format short3`: the topic's 3-minute Short, into `out/<topic>/<lang>/short3/` |
| `npm run yts -- verify <file> [--format short3 \| lesson [--frames <n>]]` | Runs the 59.000 s gate on any MP4, the gate of a 3-minute Short (150 to 179 s), or the gate of a lesson (1920x1080, at most 900 s, sound until its end screen), held to exactly the frames planned for it when you give them (`frames` in the `report.json` of the run that made it) |
| `npm run yts -- lesson <lesson> [-l <lang>] [--silent] [--topics <ids>] [-f <frames>]` | Makes the long widescreen video (1920x1080, a regular YouTube video) of a lesson in `content/lessons.json` from the recorded takes of its 3-minute Shorts, into `out/lessons/<lesson>/` with its captions, post text, thumbnail and report. Free: it never records a voice, and refuses before rendering anything when a chapter has no take for its words. `--silent`: a free preview timed from the text. `--topics`: make it of other Shorts (topic ids or storyboard files), to try it before all of its storyboards exist. `-f`: only draw those frames (and its thumbnail, beside them) |
| `npm run yts -- upload <topic> -l <lang> --yes` | Uploads a produced video to that language's channel |
| `npm run yts -- daily [--no-upload] [--topic <id>]` | The whole daily run (uploads only in `"mode": "auto"`) |
| `npm run yts -- week plan [--week <w>] [--days <d>] [--topics <ids>]` | Which topic goes out when in a week, without making anything (free) |
| `npm run yts -- week produce [--week <w>] [--days <d>] [--topics <ids>] [--dry-run \| --silent] [--write \| --no-write]` | Makes a week and puts every video in storage for review, writing missing storyboards with the model. Spends voice credits unless `--silent`: a free rehearsal, which writes no storyboard unless `--write` |
| `npm run yts -- week status [--week <w>]` | Every video of a week and whether it waits for you, is approved, skipped or on YouTube |
| `npm run yts -- week approve <videos...>` / `week skip <videos...>` | Moves videos to Approved (they will be posted) or Skipped (never posted; an uploaded one is taken off its schedule until its time) |
| `npm run yts -- own <topic> -l <lang> [--video <url>] [--date <YYYY-MM-DD>]` | Records a video you posted yourself on a topic, such as your Sunday one, so the weekly and daily jobs never make that topic for that channel. Writes `content/own-videos.json`; commit it |
| `npm run yts -- publish [--dry-run]` | Uploads the approved videos that are due, scheduled for their times, takes off their schedule the ones moved out of Approved, and checks that earlier ones went public. The "Publish approved Shorts" workflow is the usual way; a run here takes the same lease |
| `npm run yts -- storage` | Checks that OneDrive (or the local folder) can be reached and written |
| `npm run yts -- topics [--next]` | The curriculum and what is published |
| `npm run yts -- voices` / `credits` | Voices in your ElevenLabs account / credits left |
| `npm run yts -- personas [--topic <id> --day <YYYY-MM-DD>]` | The narrator personas, their voices, the rotation and who narrates a topic (free) |
| `npm run yts -- pace [--cache <dir>]` | How fast each voice speaks as recorded, measured from the takes in `.cache/tts`, and the `pace` to give it, with its `tempo` where it has one (free: reads files only) |
| `npm run yts -- guide` | Prints the storyboard authoring guide |
| `npm run studio` | Opens Remotion Studio to scrub through the animation |
| `npm run check` | Typecheck and tests |

## How a video is made

1. **Storyboard** (`content/storyboards/<topic>.json`). Scenes are diagrams of four kinds: `diagram` (boxes and arrows), `sequence` (who says what to whom), `ring` (consistent hashing), `log` (append-only logs). Each scene has a list of steps (`send`, `fail`, `highlight`, `badge`, …) and a narration per language. A cue marker in the narration, such as `{lb}`, ties a step to the word spoken after it. [docs/STORYBOARD_GUIDE.md](docs/STORYBOARD_GUIDE.md) is the full authoring guide. A storyboard is checked twice before anything is rendered: against the rules of the format, and against the real layout, where text is measured with the fonts' own character widths so a label that would not fit its box is reported with the length that would.
2. **Voice** (`src/tts`). The narration of all scenes goes to ElevenLabs in one request with character timestamps. Those timestamps give the second at which every cue word is spoken.
3. **Timeline** (`src/core/timing.ts`, `src/audio/quiet.ts`). The take is cut between scenes where the audio is actually silent (the voice model's timestamps alone are not precise enough for that) and laid out on a 59-second timeline: 0.3 s lead-in, spare time shared out as pauses between scenes, at least 1.5 s held at the end. A take that runs slightly long is sped up by at most 7%; anything longer is rejected and the script is tightened, because a rushed voice is worse than a shorter script.
4. **Animation** (`src/video`). Remotion renders 1770 frames at 30 fps. Every component draws from a pure function of the frame number, so renders are reproducible. Fonts are bundled; nothing is fetched at render time.
5. **Mix and mux** (`src/audio`, `src/render/mux.ts`). Voice plus an optional quiet background bed, ducked under the voice, normalised to −14 LUFS, as exactly 2,832,000 samples. The video stream is copied untouched and the audio is attached.
6. **Verify** (`src/render/verify.ts`). The finished file must have exactly 1770 frames, 30 fps, 1080×1920, container, video and audio durations of 59.000 s, sound all the way through, and sane loudness. The voice track is checked separately before the mix: it must run to the end of the last word and no scene may be silent. A file that fails is never uploaded.
7. **Upload** (`src/youtube`). Each language goes to its own channel with its own title, description, tags and caption track. Only a narrated video whose report matches the storyboard and the file on disk is accepted, so after editing a storyboard you produce again (`--cached` is free when the narration did not change). The match is per language: the pictures every language shares, and that language's own narration, narrator and YouTube text, so editing one language's script leaves the others' videos uploadable. The channel a token belongs to is checked before every upload, privacy is always sent explicitly, and the result is recorded in `content/ledger.json`.

### Why 59.000 s is exact

The video is a fixed 1770 frames. The audio is assembled by sample index to exactly 59 × 48,000 samples before it is encoded. `tests/integration/final-file.test.ts` builds a file this way and checks that one frame short, the wrong size, or audio that stops early are all rejected.

### Formats: the 59-second Short and the 3-minute Short

A format says how large a video's frame is and what decides its length (`src/core/format.ts`). `short59` is everything above, and what every command makes unless told otherwise. `short3` is the 3-minute Short: the same 1080×1920 frame, and as long as its narration. The take is laid out as it was spoken, from the 0.3 s lead-in, with its own pauses and none added, and the video ends 1.5 s after the last word, on a whole frame: never under 150 s, never over 179.0 s, which keeps it under the 3 minutes up to which YouTube treats a vertical video as a Short. A take that would run over is sped up by at most 7%, and one that still does not fit is refused.

One length is worked out for each video, from where its narration ends (`videoLength`), and every stage is handed that one: the voice track and the mix are made exactly that many samples (1,600 to a frame), the composition takes its size and its length from the props, the mux trims to it, and the gate holds the file to exactly the frames planned for it, to the limits of the format besides (`length limit`, `least length`), and to sound that reaches the same share of the video as 40 s is of 59. `tests/integration/short3.test.ts` builds such files and runs a whole preview and a whole narrated run of a small storyboard through the real mix, mux and gate.

A 3-minute Short is written as storyboard version 2 (`schemaVersion: 2`, `format: "short3"`), kept in `content/shorts3/<topic>.json`, apart from the 59-second storyboards, which are version 1 and unchanged: a topic can have one of each, and their videos never share a folder. It has the same pictures and narration, and besides them 2 to 4 `parts`, which the header names while each is taught by its title alone, never by a number, the `terms` the video teaches (optional), and up to 28 scenes that each play a `role` in the template every video follows: a `hook`, the `teach` scenes of each part with one `subscribe` scene among them, a `why` scene that asks the hook back, a `recap`, a `next` and an `outro`. The storyboards made before the template of 14 December 2026 have an `agenda` as their second scene and no `why` scene, which the template alone still takes. `validate --format short3` holds a storyboard to that template: the roles in order, every part taught and in order, a first sentence that asks a question or names a failure, the spoken characters a video of 2:40 to 2:55 takes by the estimate (2,225 to 2,425 from a voice played as recorded, and more from one played faster: 2,325 to 2,550 for the owner's English voice, which teaches at a tempo of 1.05 and plays its ending as recorded), a video estimated at 176 s at most at the pace of its voice as heard, its ending at the ending's and every pause tag with it, the subscribe line starting between 0:40 and 1:05, an outro of at least 4.5 s, and no stretch of more than 3 s in which no step fires (a warning up to 4 s, an error above). What goes by the estimate is an error for a narration still to be voiced and a warning for one voiced already, whose take decides. The subscribe animation plays small over the speech of the `subscribe` scene and full over the speech of the `outro`.

A diagram of a 3-minute Short does more than version 1's. It is built as it is explained; a `count` runs a number up on a box's badge or, with `"where": "sub"`, as its second line (a reading, written with its `decimals`, which turns a `stopwatch`'s hand once round every `turn`); a `stamp` leaves a tick, a cross or a padlock by a box until it is cleared; an arrow can be a `medium`, `"radio"` (the air its waves cross, its messages flying as arcs) or `"fiber"` (a cable its messages run down as light); a message can travel locked (`"lock": true`, its head a padlock); and a `set` that changes a box to or from a hardware kind (`tower`, `router`, `datacenter`, `gpu`, `cpu`, `stopwatch`) draws the box again, which is how a picture zooms into a data center's chips and back out (any other change of kind is made at once, as before). On the whiteboard a phone shows what it is doing on its screen, and a tower, a router, a data center and the chips run while they are highlighted. None of it is in version 1; `docs/STORYBOARD_GUIDE_3MIN.md` (section 12) and `tests/fixtures/shorts3/hardware.json`, which uses every piece, show how.

A scene of a 3-minute Short can open on a photo of the real thing it is about (someone on a sofa with a phone, a street with a cell tower, a data-centre aisle): `"photo": {"src": "sofa.webp", "focus": {"x": 0.5, "y": 0.4}, "motion": "push", "dim": 0.2}` on the scene, the file in `public/photos/<topic>/`. The photo fills the whole frame, cropped about its `focus`, and drifts slowly while the scene is on (`push`, `pull`, `pan-left`, `pan-right` or `still`), always covering the frame; consecutive scenes with the same photo are one shot, and a new photo crossfades in over 12 frames. The header and the scene stay in front: the scene is drawn in the same places as on the board, as overlays (each box on a white card with a soft shadow, every line and message on a light halo, `overlay` of the look), and the board's own white fades in behind the header and the footer (`photo.scrim` of the look). A storyboard-level `photo` gives every scene's photo what it leaves out, and with a `src` is the photo of every scene that names none (`"photo": false` keeps a scene on the board). `validate` refuses a photo that is missing, does not decode, or would be enlarged more than 1.25 times to fill the frame at its largest (`src/pipeline/photos.ts`); a scene without one is drawn on the board exactly as before. `tests/fixtures/shorts3/photo-demo.json` opens video 1 on three photos of `tests/fixtures/photos/` (copy them to `public/photos/photo-demo/` to draw it).

A channel that is a series holds its 3-minute Shorts to the owner's template of 14 December 2026: one question, asked in the hook and answered by the whole video, and never a plan read aloud. It is a series when `config/channel.json` names, under `"brand"`, its name as the voice says it (`"spokenName"`: "Akhil Reddy Danda", the channel Akhilreddydanda written as separate words so that the voice cannot misread it), the line every hook ends on (`"hookLine"`: "Want to know how? Here's how."), its subscribe line (`"subscribeLine"`: "If this is helping, tap subscribe.") or the line every outro opens with (`"outroAsk"`: "Want to know?"); none is drawn, and a channel without them is held to the template of a 3-minute Short alone. `validate --format short3`, `stills` and `produce` then also hold a storyboard to this:

- **The hook** is exactly a question and the hook line: one question that asks whether something that sounds impossible can be done ("Can an AI that only writes words find a real order in a real database?"), never opening with "Why" (an error) or "How" (a warning), at most 16 words (a warning; an error over 18), with no acronym but AI and none of the storyboard's `terms`, sharing a word with the question the `next` scene of the episode before left open (by `content/lessons.json`), and estimated at 9.2 s at most; then the hook line word for word, with a step cued on "Here's". It never opens with a greeting, the episode before, the channel's name or an episode number, even after whom it speaks to ("Guys, last time"). The written hook line (`hook`) says the same question in six words or fewer.
- **No scene** reads the plan aloud or numbers a part ("Three parts:", "Part two", "in this video", "One: ... Two: ..."): an error, as is a count of parts before a colon ("Each tool has two parts: ..."). Words that sound like a plan or an ending ("to recap", "let's start", "the first part", another count of parts such as "Two parts make up each request"), a look back at a numbered episode and a sentence of more than 16 words are warnings; "one part of it" and "part number 42" are neither. There is no `agenda`; a teach scene after the subscribe scene asks a question again (the re-hook); every word of `terms` is said in a teach scene.
- **The close**: the subscribe scene says the channel's line word for word; a `why` scene right before the recap asks the hook back in one question of 40 to 80 characters; the `recap` answers it in plain sentences, 140 to 260 characters, over the story's picture rather than numbered cards; the next scene, a cliffhanger, ends on a question mark and is 55 to 70 spoken characters (a warning outside, an error under 45 or over 80); and the outro is the same line in every video, the owner's words of 15 December 2026: the ask word for word, then what comes next, then the close, "Want to know? Watch the next video: \<the next topic>. Subscribe to Akhil Reddy Danda so you don't miss it." (a placeholder is written in angle brackets, as square brackets are delivery tags) What comes next is what `content/lessons.json` has next: after the last video of a day, the topic is the next lesson's title as the plan writes it, in any case; a topic no lesson lists, or the last video of the last lesson, is held to the line alone. "Next video:", "Next lesson:" and "Next episode:", which the outros voiced before said, are refused for a new narration. The topic is at most 24 characters; the name may be in quotes, and nothing else is said; an outro that names nothing next is an error, voiced or not. Its words are estimated at 6.2 to 7.3 s (a warning outside): the line with a topic of 6 to 23 characters at the pace the channel's English voice records at. The window bounds the series' own line, so it is held at that pace, without the pauses of its tags, whatever the voice's tempo, and takes the same lines at any tempo. The ending, the next scene and the outro, is heard for 13 s or more by the estimate, its pauses included: slow and curious, as the owner asked ("make it slow at last"); a warning under 13 s, and for a new narration an error under 10 s. The guide's standard ending reads the cliffhanger `[thoughtful]`, pauses before the open question and long after it, and asks `[curious]` with a pause after the ask before it closes `[warmly]`.

Hindi and Telugu say these lines in words of their own, so there only what does not hang on English words is checked. The rules the template of 14 December added are errors for a new or changed narration and warnings for one voiced and handed over, said once each: a 3-minute Short handed over is recorded in `content/manual-posts.json` with `spokenSha256`, the fingerprint of its narration as spoken (cue markers left out), which a voiced run of `produce` writes into its `report.json`, and a storyboard that says those words counts as voiced. So the three Shorts handed over on 13 December, and video 1 as remade on 14 December, keep validating until the owner asks for a remake; the rules of the outro and the channel's name in it, which they said before the ask, are warnings for them too. `docs/STORYBOARD_GUIDE_3MIN.md` gives the template scene by scene, with video 1 remade on it (`tests/fixtures/shorts3/the-template.json`) as the example.

Every 3-minute Short writes its case by hand, in marker, on a sticky note at the top of its stage (`src/core/written.ts` says what and when, `src/video/chrome/caseNote.ts` where, and each design's `CaseNote` draws it): the written hook line, large, word by word as the voice says each word, from the first frame until "Here's how." ends the hook; the same question, written again as the why scene asks it back; at the recap a summary grown under it, the recap's notes as its lines with a green tick each (they are no longer written in the strip), the channel's signature (`"signature"` under `"brand"`, or the spoken name when it is left out: changing that one setting changes it everywhere, and only 3-minute Shorts carry it) and a tick on the question, which then stands still for about two seconds; and the next case, the next scene's note written under a "NEXT CASE" stamp as the question is said. Nothing is added to a storyboard for it; over a Hindi or Telugu narration, which says none of the written words, they are written by the scene's cue markers. A delivery tag is no word: it is never matched, written or counted on the note, and the notes are timed by the words of the take as it is played, so that the next case is written at the pace the ending is heard at when the voice plays its ending at a tempo of its own. While a note is up, the whole picture steps back just far enough to clear it, stop by stop as the summary grows: moved down into the strip under the stage when nothing is written there, and only then scaled down towards the strip's foot. It steps forward once the note has gone, so the note never covers a box, a label or a message; the layout checks say when a note would be written too small to read, or would push the picture back so far that its smallest words are drawn under 18 px, on whatever stage the channel draws on. A 59-second Short keeps its hook on the sticky in the strip and draws none of this.

For now only `validate`, `stills`, `produce`, `verify` and `lesson` know the 3-minute Short. The writer, the MCP tools, the daily and weekly runs and the uploads make and post 59-second Shorts only, and the published records count for those only, but for the posts of 3-minute Shorts handed over by hand, which count for their own format by the words their takes said.

### The lesson: the long video of a day

Every day the channel posts three 3-minute Shorts that make one lesson (`content/lessons.json`: an id, a title and three topics, in the order they are taught), and one long widescreen video of that lesson (1920x1080, a regular YouTube video, not a Short): the three Shorts played one after another as its chapters, topic by topic, in the voice they were recorded with. `npm run yts -- lesson <lesson>` makes it, from the takes in `.cache/tts`, so it costs no credits.

Since 14 December a day is one concept: video 1 explains it, video 2 its network layer (where the seconds go: latency, reliability, scaling), video 3 its hardware layer (radio, towers, fiber, chips, encryption). The first day, "MCP, end to end", is `what-is-mcp`, `mcp-call-network` ("Where the Seconds Go") and `mcp-call-hardware` ("Inside the Hardware"); the days after it are the plan made before, kept in order, more MCP before how models use tools, and each is re-planned as a concept day before it is written (the file's `about` says so). A day may name a topic whose storyboard is not written yet: its episode number is kept for it, the hook after it is held to no question left open, and `validate` checks the storyboards that are written; `lesson` refuses that day, naming the first Short it lacks, until it is written or `--topics` names the ones there are. The two Shorts handed over on 13 December as episodes 2 and 3, `mcp-host-client-server` and `mcp-tool-call-flow`, are in no day now, and their headers would draw no number if they were made again.

- **A chapter is its Short, less what the lesson would say twice.** The `subscribe` scene stays in the first chapter only, so the ask is heard once about fifty seconds in and once at the very end; the `next` and `outro` scenes stay in the last chapter only, since each chapter's hook asks back the question the chapter before it ended on. The `why` scene stays in every chapter, as a teach scene does. A chapter's voice is cut from its own take where its Short's plan cuts it, in the pause between two scenes and never inside a word, and faded at every splice so that nothing clicks; what follows a scene left out moves up by exactly the stretch of take that scene had, pictures and words together.
- **Between two chapters**, a card of two seconds without voice names the next one on the board ("2" circled and its title written in). Every chapter but the last ends on a whole second, so every card, and every chapter's start in YouTube's chapter list, is a whole second of the video.
- **The frame** is widescreen, 1920x1080, a regular YouTube video that plays full frame on computers and TVs. Each chapter's board is its Short's (`ShortBoard` in `src/video/Short.tsx`: the stage and the strip, laid out and checked exactly as the Short lays them out), drawn in the middle as large as the frame's height lets it be, a little over half the frame's width once the title has left; the burned-in captions are written in a band at the bottom, under the board, with no box; the chapter's title is at the top left from its start through its hook and leaves after it, as a Short's does (`chrome/headerExit.ts`), and the board then grows into the room; the "Akhilreddydanda" mark is at the top right. Where each goes is worked out, not chosen, in `src/video/theme.ts` (`LESSON_WIDE_*`: a 48 px margin, a 24 px gap), and `tests/scenes/lessonWide.test.ts` holds them apart on every frame. There is no side panel or rail: the card that names the next chapter fills the frame between two chapters (`ChapterCard`, a piece of the design, in the look's colours and motion). A Short draws exactly what it drew before (`tests/scenes/shortUnchanged.test.ts`).
- **The end screen.** The last 20 seconds are calm, over the outro: the board moves into the left half, the mark leaves, and the right half is clear for the boxes of YouTube's end screen. When the outro is said in less than 20 seconds, the last chapter holds its last picture (the bed plays on) until 20 seconds after the outro's first word.
- **The thumbnail**, `thumbnail.png`, 1280x720: the lesson's title large in the template's handwriting across the picture, fitted by the font tables, and one picture of the day's diagram faint behind it (the `Thumbnail` composition, `src/video/Thumbnail.tsx`). The same lesson always gives the same picture.
- **Its length** is worked out once (`planLesson` in `src/core/lesson.ts`): the chapters and the cards, a whole number of frames under a cap of 900 s. A chapter before a card ends a breath (0.8 s) after its last word, on the next whole second, since the card is the pause; the last ends a Short's tail after its close, or 20 s after its outro's first word if that is later (the end screen). The voice, the bed, the mix, the picture and the mux are made exactly that long, and the gate holds the file to those frames, to 1920x1080, to a Short's loudness and true peak, and to sound until 21 s before its end (the end screen and a second).
- **Next to it**, in `out/lessons/<lesson>/`: `<lesson>.mp4`, one caption track of the kept scenes moved to their chapters (`<lesson>.srt`), the post text (`<lesson>.txt`: a title and a description written for search, with what it covers and the chapter list, tags, hashtags, the altered content label when the voice is a clone, that it is widescreen, and how to set the thumbnail and the end screen), `thumbnail.png`, and `report.json` (each chapter's frames, the scenes it kept and left out, the take it was cut from, and the level of the take at every place it was spliced). A lesson in `content/lessons.json` may carry its own `youtube` text, as a storyboard does; without it one is made from its title and its chapters.
- **It never records a voice, and cannot.** It reads takes through `src/tts/cache.ts`, which reads files only, and nothing it loads can reach the voice service (`tests/pipeline/lesson.test.ts` walks its imports). When a chapter's take is missing, or was recorded for other words (its narration was edited since), it refuses before anything is rendered, and, for a storyboard of `content/shorts3`, names the command that records it: making that chapter's Short (a storyboard file named with `--topics` has none). Where the lesson joins a take to another stretch of itself, round a scene it leaves out, the take has to be silent (-50 dBFS or quieter within 20 ms either side). Its Short's plan cuts between the words as the alignment places them, and the alignment lags the voice at a pause, so a plan's cut can fall on the start of the next word: the lesson then moves that cut within the same pause, from the start of the last word before it to the start of the first word after it, to the middle of the longest silent stretch there (the later on a tie: a shorter one can be a stop closure inside a word either side), and every word, cue and caption keeps its place against its audio (`placeSplices` in `src/pipeline/lesson.ts`, `moveCuts` in `src/core/lesson.ts`). `report.json` records each moved cut's time in its Short's plan (`splices[].moved`), and a warning names it. It refuses only when that pause has no silence at all, since any cut there would fall inside a sound; the Short, which plays its take through, is not affected.
- **Before all of a lesson's storyboards exist**, `--topics` makes it of other Shorts, by topic id or storyboard file (`--topics what-is-mcp,tests/fixtures/shorts3/load-balancing.json`); voiced, such a lesson lands in `out/lessons/<lesson>/trial/`. `--silent` makes a free preview timed from the text in `out/lessons/<lesson>/preview/`, and `-f` draws only the frames asked for.

## Templates: the look of the channel

A template is the look of a video. It never changes what is drawn or when, so one storyboard gives the same diagram, in step with the same voice, in every template.

The first five share one design and differ in background, colours, the shape of the boxes and the way things move. `sketch` is a design of its own: it draws its boxes, arrows, messages, header and backdrop by hand, like a whiteboard, and writes its labels, notes, badges, stored rows and title in a handwriting face. A box of any kind but `box` is drawn as the thing it is, filling the box the layout measured for it (`src/video/design/sketch/symbols`): a person, a drum with a lid for a database, a laptop, a rack, a plug, a cell tower, a data center, the chips inside it, a stopwatch; a person acts out the messages of its scene and of the scenes its picture is carried into (it talks, waits with an hourglass until a message reaches it, looks up, cheers at a tick), on the video's clock, so that two scenes dissolving into each other draw it in one pose. Whatever a box is drawn as, its outline, wash, marks, scribble and underline, the ring of a hit and the flicks of a changed value are drawn inside the box the layout measured for it, and the outline, the marks, the ring and the flicks keep 3 px of clean board from its icon and text (`tests/scenes/sketch.test.ts`, `tests/scenes/symbols.test.ts`); notes, labels, badges, stored rows and marks are drawn inside the boxes the layout measured for them. In every look a box's text keeps 22 px from its sides (`CARD.inset` in `src/video/kit/card.ts`), so the ring runs in a lane of its own between the outline and the text, and a long label or second line is set smaller rather than run out to the outline. So what `validate` checked is what is drawn (`tests/scenes/sketch.test.ts`), except where the hand goes a few pixels past it. An arrow's line bows up to 5 px off the line the layout checks measure (by 2% of its length on a shorter arrow) and wavers about a pixel more, so its ink reaches up to 6.4 px past the 3.5 px line they assume, and up to 8.7 px for the bolder stroke it is gone over with while a message is on it. The strokes of an arrowhead reach past the sides of its triangle, never past its back, by up to half their width and 0.9 px (2.9 px, or 3.9 px while a message is on the arrow): the checks of a badge and of a note over a head take that in, and those of a label and a stored row, which ask whether the point of a head or the point half a head behind it is covered, need not. The loop round a group reaches up to about 13 px past the group's frame: its bow (4.5 px), its wavering (1.6 px), the drift of its end (5 px) and half its width (2.1 px). And in every template a box is drawn up to 1.05 times its measured size for a moment while a message lands on it or a step pings it, and up to 1.11 times when its value changes as well, which the layout checks allow for only in some places (a badge over an arrow, a message label beside the box). The channel uses `sketch`.

The `sketch` header is on the board from the first frame to the last, so whichever frame a feed shows as a video's picture says what it is about and in which language: the episode number in a circle, the title, the topic, the language on a small sticky note (English, हिन्दी or తెలుగు), and a mark of the channel when it has one (`"watermark"` under `"brand"` in `config/channel.json`; `null` or left out for none). The channel's is "Akhilreddydanda", written small at the right end of the topic's line, in the top corner of the board. While a part of a 3-minute Short is taught, the topic's line names it by its title ("One plug for every app"), never by a number, and nothing in the header counts the parts: the title's underline shows how far the video has got. It does not show the series name (`"seriesName"` under `"brand"`), which only the first five templates write, at the top of their header. `tests/scenes/sketchHeader.test.ts` checks that the three on the topic line keep apart for every topic of the curriculum, and that the mark is never dropped. A video that writes its captions low on the frame (a 3-minute Short on this channel, see [Captions low on the frame](#captions-low-on-the-frame)) keeps its header only through the hook: on the first frame after the hook scene (after "Here's how.") the title, its underline, the topic line and the language note fade and rise away over 15 frames (`header` in the look's board motion, `src/video/templates/tempo.ts`) and never come back; once they have all but faded, the mark goes up into the top right corner, in the row the title had (`HEADER_MARK_ROW`), so it never crosses a long title, and stays there to the last frame. A part that starts as the header leaves is not written in on its line (`headerSections`), so in those videos the parts are named only by the narration and the board after the hook. `headerExitFor`, `headerPresence`, `headerSections` and `boardTransform` in `src/video/chrome/headerExit.ts` say when and how far, from the frame alone (`tests/board/headerExit.test.ts`).

A second mark, `"footer"` under `"brand"` (`null` for none), is written small and quiet at the bottom of every frame, between two short dashes, in the line under the strip of the hook and the end card (`FOOTER` in `src/video/theme.ts`): above the bottom 12 percent that the Shorts player covers with the channel name and title, and left of its button column. The channel has none: it writes one mark only, "Akhilreddydanda", at the top. The summary of every 3-minute Short's recap is signed with the same name (`"signature"`), and the voice says whose the video is at the end of every 3-minute Short, by the channel's spoken name (`"spokenName"`: "Akhil Reddy Danda").

`sketch` fills its pictures (`fills` in `src/video/templates/types.ts`, `src/video/templates/fills.ts`), in the spirit of a clean, colourful system-design diagram: each kind of box is filled by its role (a database warm yellow with a lighter top, an app lavender, a person light blue, a service mint, a model coral, the network sand) and outlined in one dark marker, a box the storyboard gives a colour of its own is filled with a pale share of it, a highlight deepens a fill in its own hue rather than mixing in another colour, a message carries a numbered badge in the order the messages of its scene go (messages sent on one cue share a number; purple on its way, yellow for a reply, which is a message going against the way its arrow was drawn; `src/video/scenes/order.ts`, nothing numbered in a scene of one message) and passes under the labels of arrows, a group is a dark dashed frame with its title in white on a black tab that is exactly the room the layout measured for the title, and a tick or a cross is a filled disc. None of it moves, resizes or retimes anything; `tests/scenes/fills.test.ts` holds every fill, lit by any colour, to the label's and the second line's contrast. `blackboard` keeps outlines on a wash (`fills: null`).

`blackboard` is the `sketch` design on a dark board: the same pieces, with the colours of a look's paper notes, highlighter and eraser marks taken from the look (`paper`, `highlighter` and `ground` in `src/video/templates/types.ts`), so that each look sets them for its own board. `tests/scenes/templates.test.ts` holds every text and wash of both to WCAG AA on what it sits on.

Both designs can also draw a subscribe animation (`Subscribe` in `src/video/design/types.ts`, laid out and timed in `src/video/chrome/Subscribe.tsx`): a button that a hand-drawn finger taps, which fills and reads Subscribed while a small bell rings, small in the strip under the stage or full over the stage. A video asks for it with `subscribe` in its render props; the 59-second Shorts never do, and without it nothing is drawn. `tests/scenes/subscribe.test.ts` keeps it inside its box at every frame and out of every frame outside its window.

| Template | What it looks like |
|---|---|
| `midnight` | Deep navy with a drifting dot grid, glowing neon boxes, messages as bright dots that bounce in. The look the project started with |
| `blueprint` | Blueprint blue with a drawing grid, boxes as pale outlines with square corners that are drawn in from the left, messages as rings |
| `paper` | Warm off-white page, white cards with soft shadows and dark text, strong ink colours, boxes that slide up into place |
| `sunset` | Plum-to-orange evening sky, dark rounded cards with warm colours, bouncy pop-ins and glowing dots |
| `terminal` | Black screen with scan lines, sharp-cornered boxes in phosphor green, amber and red that flicker on, messages as square blocks |
| `sketch` | A whiteboard: boxes and arrows drawn in marker that draw themselves in and keep boiling slightly, filled in colour by what they are, numbered steps, handwritten labels, the hook and the end card on sticky notes |
| `blackboard` | The whiteboard drawing on a dark slate board: the same hand-drawn boxes, arrows and handwriting in light chalky ink, colours lightened to read on the dark, a faint dot grid, the hook and the end card on paper notes |

To compare them on a real video:

```bash
npm run yts -- templates load-balancing -l en
```

That writes one sample per template to `out/load-balancing/en/templates/<name>/`, with the recorded voice when there is one and without a voice otherwise. With `--captions` each sample has burned-in captions and goes to `templates/<name>-captions/` instead, so you can see them before switching them on (see [Languages and voices](#languages-and-voices)). It never spends credits, and a sample can never be uploaded. To choose, set `"template"` under `"brand"` in `config/channel.json`; every video made after that uses it. A video you made before choosing is still in the old look, and `upload` refuses it for that reason: produce the topic again to redraw it (`--cached` reuses its voice, so it costs nothing).

A template is one file of settings in `src/video/templates/`. Its drawing code is a design in `src/video/design/`: a design is handed the place and the state of every box, line and message by the shared layout, and only decides how to draw it, so what `validate` measured holds in every design. `tests/scenes/templates.test.ts` holds every template to the same legibility rules: text against what it is written on, each colour against cards and background, red for failure and green for success.

## Captions low on the frame

With `"burnCaptions": "low"` under `"brand"` in `config/channel.json`, as the channel has it, the 3-minute Short and the lesson have the narration written low on the frame, and the 59-second Short keeps its whole stage and has none. Such a video lays its diagram out on a shorter stage, 880 x 656 px (`STAGE_LOW_CAPTIONS` in `src/video/theme.ts`); `validate` checks its storyboards on that stage, and says when a picture has four rows, which that stage cannot hold at a size that reads.

The captions of a 3-minute Short are one line of large words in a slim band at the bottom of the board (880 x 80 px at y 1410, `LOW_CAPTION_BAND`), straight on the board with no box drawn under them, each letter ringed in the board's white (`captionInk` of the look) so that a word reads over a line. The whole board (the stage, the strip and the captions) is drawn about 14 percent larger in one transform (`GROWN_BOARD`), from under the header down to y 1650 (`SHORTS_CAPTION_LINE`): the bottom of the captions sits 40 px above the bottom 12 percent where the Shorts player writes the channel's name and the title. That is how it is drawn through the hook. Once the header's title has left (see the `sketch` header above), the board moves up and grows into the room in the same 15 eased frames, in the same one transform (`GROWN_BOARD_OPEN`), and its captions never go below y 1650. Nothing is laid out again: every check is still made on the board as it is laid out. The words end at `SAFE.right`, clear of the player's button column; the scaled board is wider than the safe area (x 37 to 1043), so the right edge of the stage's lowest boxes and of the strip can reach a little under the top of that column.

The widescreen lesson draws a chapter's stage and strip in the middle of its frame, with the captions in a band under the board (see the lesson above).

## Languages and voices

`config/channel.json` holds the voice per language, and under `languages` the ones the channel publishes in. For now that is English alone, narrated in the owner's own cloned voice. Telugu videos are narrated in the owner's Telugu clone, whenever the owner asks for one; the Hindi voice stays in place for its channel, which comes later:

| Language | Default voice | Rate scripts are written to |
|---|---|---|
| English | Owner clone: the owner's cloned voice, marked `"clone": true` (see [Your own voice](#your-own-voice)) | 15.8 characters a second; for the clone, 15.5 as recorded (its `"pace": 0.98`, measured over 31 takes on 20 December 2026), played a twentieth faster while it teaches (`"tempo": 1.05`), so 16.3 as heard, and as recorded in a 3-minute Short's ending (`"endingTempo": 1`) |
| Hindi | Bunty | 14.5 characters a second |
| Telugu | Owner clone (Telugu): the owner's own voice cloned in Telugu, marked `"clone": true` | 14.5 characters a second, until its first take measures its own `pace` |

The rates are in `src/core/languages.ts`. A voice that speaks faster or slower than its language's rate carries its own `pace` (see [A voice's own pace](#narrator-personas)), and one the owner wants heard faster or slower than it speaks carries a `tempo` (see [A voice's tempo](#narrator-personas)).

All use the `eleven_v4` model, the only current ElevenLabs family that speaks Telugu. To change a voice, put another voice id in `config/channel.json` (`npm run yts -- voices` lists the ones in your account; any Voice Library id works on a paid plan). Your own cloned voice works too: mark it `"clone": true` and every video it narrates is uploaded with YouTube's altered or synthetic content label (see [Your own voice](#your-own-voice)).

Hindi and Telugu narration is conversational and code-mixed: native script, with technical terms left in English. Diagram labels are English in every language. Nothing of the narration is drawn on screen; a caption track is uploaded with each video instead.

Set `brand.burnCaptions` to `true` if you want the narration drawn into the video as well, a few words at a time under the diagram, or to `"low"` to have it only in the 3-minute Short and the lesson, written low on the frame (see [Captions low on the frame](#captions-low-on-the-frame)). In `sketch` they are written on the whiteboard in ink, with no panel behind them: the word being said is marked with a highlighter, words already said are in full ink and the ones to come a little lighter. English is in the board's handwriting; in Hindi and Telugu each word is in a face that can draw it (Anek Devanagari, Anek Telugu), so the English terms keep the handwriting, even with a Hindi or Telugu ending joined to them. A page is at most two lines and is sized from the font files so that it never runs past its strip (`src/video/design/sketch/captionLayout.ts`). The other templates draw the first design's captions, a dark chip with the spoken word in the accent colour. To make room, the diagram's stage is 190 px shorter with captions on (`"low"` has a stage of its own), and every check of a storyboard (`validate`, `produce`, the daily and weekly jobs, the MCP tools, the script writer) lays it out on that shorter stage, so a picture that no longer fits is reported before anything is made. A video records whether it has them, and `upload` and the publish job refuse one made the other way than the channel has them now, as they refuse one drawn in another template: the caption track is uploaded with every video, so burned-in captions you turned off would show the narration twice. Produce it again with `--cached` (free), or let the weekly job make the week's videos again for your approval. It is off by default; look at a sample first:

```bash
npm run yts -- templates load-balancing -l hi --only sketch --captions
```

The background bed is generated by code (`src/audio/synth.ts`), so it has no licence attached. Set `audio.music` to `"none"` for voice only, or to a path to your own track.

## Narrator personas

A persona is a narrator with a voice of its own in each language and a tone. The voices under `voice.voices` are the **default narrator**, who explains in the `teacher` tone: clear and energetic, the style the channel has always had. A storyboard that names no persona is narrated by it, as every video so far has been. `voice.personas` adds more. The shipped config has one, `roast`: a blunt senior engineer who roasts the bad engineering decision before explaining the fix. Its voices are `{}`, the default narrator's voice of each language: it speaks with whatever `voice.voices` has until you give it voices of its own, and nothing picks it until you add a rotation. Every request to the script writer names its narrator and the rules of that narrator's tone, the default narrator's included.

```json
"personas": [
  {
    "id": "roast",
    "name": "The Roaster",
    "tone": "roast",
    "style": "A tired, funny staff engineer in a code review: deadpan, quick, a little smug.",
    "voices": {
      "en": {"id": "<voice id>", "name": "Gravel", "stability": 0.35},
      "hi": {"id": "<voice id>", "name": "Tez"}
    }
  }
],
"rotation": {"by": "weekday", "weekdays": {"sat": "roast", "sun": "roast"}}
```

Both keys go inside `"voice"`. `tone` is `teacher` or `roast` (`src/llm/tone.ts` says what each does); `style` is your own note on how the narrator talks, which the script writer gets along with the tone's rules and cannot use to break them.

**Adding a voice from ElevenLabs.** Pick or make the voice in ElevenLabs: from the Voice Library (add it to My Voices), with Voice Design (describe it in words), or as a clone of your own voice (see [Your own voice](#your-own-voice)). For Hindi and Telugu choose voices that speak them with `eleven_v4`, the only family that speaks Telugu. `npm run yts -- voices` lists the voices in your account with their ids; put the id and a name under the persona's `voices.<language>`. A voice without an id (`{}`, or `{"stability": 0.35}` with a setting of its own) is the default narrator's voice of that language, so the persona follows `voice.voices` when you change it. Each voice may set `stability` (lower is more expressive and less predictable, which can suit a roast; the shared value is 0.5) and `similarityBoost`. The request also has `style` and `speed`, but ElevenLabs' v4 models do not use them, so with `eleven_v4` the config refuses them: a setting that does nothing would still record every narration again. A persona narrates only the languages it has a voice for; the default narrator speaks the others, in its own tone.

**A voice's own pace.** Scripts are written to each language's rate (the table in [Languages and voices](#languages-and-voices)), and a voice that speaks faster or slower carries its own `pace`: its rate against the language's, such as `0.94` for a voice six percent slower. The writer's budget, `validate`'s 59-second estimate, the layout checks and a preview's timing all go by the pace of the voice that will read the narration, so a slow voice is written a shorter script rather than one that runs long and is shortened and voiced again, a voice-over each time, and a fast one a longer script rather than one that leaves a silent stretch at the end. That is for a narration still to be voiced. Once it is voiced, its take says whether it fits, so a pace written later stops no video made from it: `validate` only warns when the new pace estimates too long a narration whose video is published or handed over to be uploaded by hand, if it fits at its language's own rate (the records keep no copy of the text, and one too long even at that rate was edited since: it is refused like any other), and `upload`, and `produce` from the recorded take (`--cached`, or a take still in `.cache/tts`), go ahead, as do the MCP tool `produce_short`, previews and the daily and weekly runs; a narration voiced anew is held to the estimate first. `npm run yts -- pace` measures every voice that has takes in `.cache/tts`, for free: it reads the takes earlier voice-overs left there, sends nothing and writes nothing, and says where each voice is used and the pace to write on it, as in `"en": {"id": "<voice id>", "name": "Gravel", "pace": 0.94}` (or on the voice under `voice.voices`). A new voice has no takes yet, so voice one narration per language with it first (with your OK: about 800 credits each), then measure. Within a few percent of 1 a pace changes little, since the timeline absorbs that much. A persona voice without an id has the default voice's pace, unless it has settings of its own: those can make the same voice speak slower or faster, so `npm run yts -- pace` measures its takes apart, says they are the persona's, and it may carry a pace of its own while it still follows `voice.voices` (`"en": {"stability": 0.35, "pace": 0.92}`).

**A voice's tempo.** A voice can be played faster or slower than it was recorded: `"tempo": 1.1` on a voice plays its takes a tenth faster, with its pitch kept, anywhere from 0.8 to 1.25. The `eleven_v4` models take no speed setting, so the take is recorded as the voice speaks and stretched afterwards, by FFmpeg's `rubberband` filter with options chosen for speech (`src/audio/stretch.ts` says why each), and every time of its alignment, each character's start and end, is divided by the tempo (`src/tts/played.ts`). From there on everything is made from the take as it is played: where it is cut, the timeline, every cue and word, the captions and the pauses they wait for, the voice track, the lesson's chapters. The stretched take is exactly its length divided by the tempo, to the sample, and the same bytes every time; it is kept in `.cache/tempo`, beside the take cache and never in it. The take, the request that recorded it and the key it is kept under do not change, so a new tempo records nothing and costs nothing: `npm run yts -- produce <topic> --cached` makes the video again at the tempo `config/channel.json` has now, for free, and `report.json` records the tempo as `voiceTempo`, beside `narration.tempo`, which is the timeline's own fit of the take as played (a report without one was played as recorded). A preview reuses a saved timing only at the tempo it was measured at, which `timing.json` records the same way. Everything that estimates a narration before it is voiced goes by the pace as heard, the pace times the tempo, which `npm run yts -- personas` and the MCP tool `narrators` give: 1.029 for the owner's English voice, recorded at 0.98 and played at 1.05. `npm run yts -- pace` still measures the pace as recorded, which is what to write as `pace`: every take is recorded at speed 1. In a 3-minute Short the times a viewer lives through stay what they are, and a voice played faster says more in them: the budget of characters grows with the tempo (each break between scenes is a pause, so a storyboard is held to the budget of its own scenes, about 6 characters fewer for each scene more). For the voices of the channel as `config/channel.json` plays them, it also goes by how their takes of 3-minute Shorts played against the estimate (`SHORT3_RULES.takes` in `src/core/validate.ts`, measured on 21 December 2026 from every `report.json` of days 1 to 4, and since from each day recorded after them, day 5 so far, `tests/fixtures/measured/short3-takes.json`): the owner's English takes played 0.7 to 6% shorter than estimated, the Telugu ones 4.5% shorter to 4.4% longer. So that every 3-minute Short plays 2:45 to 3:00 (the owner's rule of 20 December 2026), the budget's floor is what the take that played shortest would still play for 2:45 and its top what the take that played longest would play for 2:57, and a narration the longest take would play over 2:58 is refused: for 21 scenes, 2,680 to 2,710 for the owner's English voice at 1.05 with its ending as recorded, and 2,355 to 2,395 for the Telugu clone (2,380 to 2,420 until Day 5's Telugu mcp-errors-network played 1.044 of its estimate, 2:58.9), whose takes spread wider than the window, so that its floor is put 40 characters under its top and its shortest takes can play under 2:45. A voice played at any other pace or tempo has no takes measured and is held, as before, to 2:45 to 2:55 as estimated and an estimate of at most 176 s. When the voice's pace, tempo or takes are measured anew, the numbers in `SHORT3_RULES.takes` are measured anew with them. `validate --format short3` counts a narration whose take is recorded in `.cache/tts` as voiced, as `produce` does, so what the estimate says of it is a warning, and the outro's window, which bounds the series' own line, is held at the pace the voice records at, so it takes the same lines at any tempo. A persona's voice may have a tempo of its own; without an id and without one, it is played at the default voice's tempo. A tempo of 1, or none, leaves every video exactly as it was made before there were tempos.

**A voice's ending tempo.** A 3-minute Short's ending, its next scene and its outro, can be played at a tempo of its own: `"endingTempo": 1` on the owner's English voice plays it as recorded, slower and more curious than the teaching before it, which is played at 1.05 (the owner's "voice D" of 15 December 2026). The take is cut in the pause before the next scene, where it is silent by the rule a lesson splices by (nothing over -50 dBFS within 20 ms either side), at the middle of the longest such stretch between the last word of the scene before and the next scene's first spoken character. That stretch is looked for from the start of that last word, or from 0.6 s before its end when that is earlier, as the alignment places them, since ElevenLabs' alignment lags the voice at a pause: it can put a scene's last word over the pause after it, so that the gap it leaves before the next scene lies inside the next scene's first word. The part before the cut is stretched at the voice's tempo and the part after at the ending's, and they are joined there, each faded over 5 ms, and held to the same silence once played (`src/tts/played.ts`, `src/audio/stretch.ts`). A take with no such silence before its ending is played at the voice's tempo throughout, and the report's warnings say so. Every time of the alignment is mapped the same way, piece by piece, so the cuts, cues, words, captions, the pauses the captions wait for and a lesson's splices are all on the take as played. It is kept in `.cache/tempo` like a take played at one tempo, records nothing and costs nothing; `report.json` and `timing.json` record it as `endingTempo` beside `voiceTempo`, and a preview reuses a saved timing only while both are what they were. The estimate hears the ending at the voice's pace as recorded played at the ending's tempo (0.94 for the owner's voice). Left out, the ending is played at the voice's tempo; a 59-second Short has no ending and never uses it. A persona's voice without an id follows the default voice's ending tempo unless it has a tempo of its own.

**Delivery tags.** A narration may tell the voice how to read it with a few words in square brackets: `[pause]` and `[long pause]` for a pause (about 0.5 and 1.1 s, as the owner's clone took them), and `[curious]`, `[thoughtful]`, `[excited]`, `[warmly]`, `[calm]` and `[serious]` for how a line is read. They are ElevenLabs' audio tags for `eleven_v4`, which takes no SSML pause: the voice follows them and says nothing of them. They are sent to the voice where they are written and are nowhere else: what is spoken (`parseNarration` in `src/core/narration.ts`), the captions, the characters counted, the cue markers and the screen never have them, and the take's alignment, which covers every character sent, tags included, is read back through the place of each spoken character (`src/tts/take.ts`; `tests/tts/tags.test.ts` holds it to a real take). `validate` refuses any other word in brackets, a tag inside a word or a cue marker, a tag in on-screen text, and a placeholder of a template left in a narration (the guide and `validate` write one in angle brackets, `<the next topic>`), and warns of more than 3 tags in a scene or more than 1.5 a scene over a narration: too many tags in one take can make the voice unstable. The estimate adds the seconds of each pause tag where it is written. A tag changes what the voice is sent, so a narration with a new tag is a new take, but not what it says: the spoken fingerprint of a narration handed over (`spokenSha256`) is of its words, so a voiced narration with tags added stays voiced.

**Rotation.** `voice.rotation` decides who narrates a topic:

| `by` | Example | Who narrates |
|---|---|---|
| `fixed` | `{"by": "fixed", "persona": "roast"}` | One persona, every topic |
| `weekday` | `{"by": "weekday", "weekdays": {"sat": "roast", "sun": "roast"}}` | Goes by the weekday of the day the video is published, counted in `timeZone` (default `Asia/Kolkata`). A weekday left out gets the default narrator |
| `cycle` | `{"by": "cycle", "cycle": ["default", "default", "roast"]}` | Takes turns by episode: here every third video is the roast |

Each of them takes `"languages": {"te": "default"}` to keep a language with one narrator whatever the rule says. Without a `rotation`, the default narrator speaks every video.

The persona is chosen when a language's narration is written, for the day its video is published, and it is recorded in the storyboard: `"persona": {"en": "roast", "hi": "roast"}`. The writer is always told that day: the daily run passes today (in `Asia/Kolkata`, or the rotation's `timeZone`); the weekly run passes the day of each language's own video, since a channel can show a topic on another day than the others, weeks later when it keeps a day free for you (a language with no video of the topic planned yet is cast for the day the coming weeks give it, planned ahead in memory as their Friday runs would plan them if everything planned so far goes out; only when no week within half a year would, for the topic's first day in that run; the log says which); and the MCP tool `write_storyboard` takes a `day`, today when left out. Before the weekly run makes a video, it checks that the config can voice the narrator its storyboard names, even in a free rehearsal, and it says in its log and in the week's README.txt when that narrator is not the one the rotation picks for the video's day (a later list of topics, or a missed video, can move a day after its narration was written). Someone writing a storyboard by hand, or an agent through the MCP tools, asks first: `npm run yts -- personas --topic <id> --day YYYY-MM-DD` (or the MCP tool `narrators`) prints who narrates each language, in which tone, and the `persona` field to write. `npm run yts -- personas` alone shows the personas, their voices, the rotation and who would narrate the next topics.

The same topic on the same day always gets the same narrator, and from then on the storyboard decides: the narration is written in that persona's tone, recorded with that persona's voice, and the upload is tagged `persona-roast` so analytics can tell the narrators apart (the title is not touched, and `report.json` records the persona too). Changing the rotation later leaves storyboards already written as they are. A storyboard that names a persona the config cannot voice is refused by `validate` (and so by CI), by the MCP tools that check and save storyboards, and by `produce` before anything is paid for; it never falls back to another voice, so a roast script cannot be read by the teacher's voice by accident.

**Retiring a persona.** Take it out of the rotation first, and keep it under `voice.personas` while any storyboard still to be published names it: until then `validate` fails that storyboard. Once a language's video is in `content/ledger.json`, or handed over to be uploaded by hand (`content/manual-posts.json`), `validate` only warns about its persona, because that narration is voiced again only if the video is produced again.

**What the roast may and may not do.** It roasts decisions, never people: the single server, the missing health check, the retry loop without backoff, the shortcut the viewer is about to take. A short, deadpan jab where the picture earns one, at most two in a scene, then the real mechanism said straight, ending on the fix; a jab lands on something the picture shows, so the diagram never stands still for a joke. It never calls anyone a name, never jokes about a group or anyone's identity (juniors, managers, a country, a language, an accent, a gender, a religion), never mocks a real company, product, team or person, never swears or uses a slur, and never says something false as sarcasm, because a voice-over cannot be heard winking. The explanation stays complete and accurate within the same 59 seconds, and Hindi and Telugu keep their code-mixed style and their speaking rates. Three things hold it to that. The writer gets these rules with every narration. `validate`, which the writer, CI, the MCP tools and `produce` all run, reads every narration, on-screen text and YouTube text of a storyboard, however it was written, with a word guard (`src/core/forbidden.ts`), and refuses the storyboard for what the guard finds: strong English profanity (spelled out, masked or inside a compound), the strongest Hindi and Telugu swear words, and names and insults in the wordings the guard knows, said to the viewers ("you guys are idiots", "you're just an idiot", "don't be an idiot", "can you stop being an idiot?") or as a name for whoever would do something ("only an idiot would", "it's only fools who"). It passes the reassurances, and the conditions on where the viewer stands, that it knows: "it doesn't mean you're dumb", "don't feel like you're stupid for asking", "it's okay to feel like you're clueless", "think you're clueless? You're not", "if you're clueless about caching, start here", "if you're a noob, start here" and "never be clueless about caching again" pass. And it knows some insults put in a reassurance's words: a condition is no cover for an insulting name ("if you're an idiot"), "unless" hands the insult to whoever does not ("unless you're stupid, you'd use a queue"), and "I feel you're an idiot", "I can't believe you're so stupid", "who wouldn't call you a clown?", "name one person who wouldn't call you a clown", "think you're clueless? You are" and "I'm not saying you're dumb. You just are" are refused. But a word guard reads words, not what they mean, so it cannot catch every paraphrase: the same insult in other words can pass, as "who out there wouldn't call you a clown?", "good luck finding anyone who wouldn't call you a clown", "think you're clueless? Of course you are", "I can't stop thinking you're an idiot" and "engineers who skip backups are idiots" do. Everyday Hindi and Telugu written in Latin letters, as the titles are, pass ("samjha denge", "tappuku"); "denge", "dengi" and "dengey" (or "dengee", "dengein", "dengay") are also forms of a Telugu swear word, so they pass in Hindi text only. So the guard is a short backstop, not the rule: the rules the writer gets, and you, are what keep a roast on the decision. And nothing goes public before you have watched it, because uploads are private by default.

**What it costs.** A voice-over costs about one credit per character: about 850 credits for an English video and about 780 for a Hindi or Telugu one. For one video a day on each language's channel that is the 2,400 credits a day and about 71,000 a month in [Costs](#costs); three a day on each channel, nine in all, would be three times that, over 210,000 a month, more than the Creator plan's 121,000. A persona does not change the price of a character, whichever voice reads it. What does cost is recording a narration again: changing the persona of a narration that has already been voiced, or changing a persona's voice or its settings, records each affected narration anew, and so does a slow voice without its measured `pace`, whose scripts keep running long. A pace itself changes no take and records nothing again: it changes how long the next script is written and what is still to be voiced is estimated at. Nor does a tempo: the same take is played faster, for free. Takes are kept by voice and settings, so switching back costs nothing while the old take is still in `.cache/tts`.

### Your own voice

A clone of your own voice in your ElevenLabs account can narrate too. `npm run yts -- voices` lists it with its id and marks it `cloned`; the examples below call it "Owner clone" and write its id as `<your clone's voice id>`. There are two ways to use it; the shipped `config/channel.json` uses the first, with the owner's clone as the English voice, at the pace `npm run yts -- pace` measured from its takes: 0.94 over 19 takes on 15 December 2026, about 14.9 characters a second (a single narration measured anywhere from 0.85 to 0.96, so a script estimated near the limit can still run long). Since 15 December 2026 it teaches a twentieth faster, `"tempo": 1.05`, and plays a 3-minute Short's ending as recorded, `"endingTempo": 1`, at the owner's wish ("voice D", after hearing it a tenth faster): about 15.6 characters a second as heard while it teaches and 14.9 in the ending, its pitch kept.

As the default English voice, set this under `voice.voices`:

```json
"en": {"id": "<your clone's voice id>", "name": "Owner clone", "clone": true}
```

It then speaks every English video of the default narrator, and of every persona whose English voice has no id of its own, such as the shipped `roast`. A persona whose English voice has an id keeps that voice: to hear the clone in its videos too, put the clone's id there, or leave the id out.

Or as a persona, which the rotation picks for the videos you choose. `eleven_v4` speaks Hindi and Telugu with this clone too, so one voice can narrate all three languages; with `"tone": "roast"` it is the roast in your own voice:

```json
{
  "id": "own",
  "name": "Own voice",
  "tone": "teacher",
  "voices": {
    "en": {"id": "<your clone's voice id>", "name": "Owner clone", "clone": true},
    "hi": {"id": "<your clone's voice id>", "name": "Owner clone", "clone": true},
    "te": {"id": "<your clone's voice id>", "name": "Owner clone", "clone": true}
  }
}
```

Before either:

- Mark it `"clone": true`, as above. A cloned voice of a real person needs YouTube's altered or synthetic content label (`docs/YOUTUBE_SETUP.md`), so every video narrated in a voice marked so is uploaded with `containsSyntheticMedia` true, whatever `youtube.containsSyntheticMedia` says: `produce` records in `report.json` (`narration.clonedVoice`) and the weekly run in the week's record that the narration is in a clone, the daily job, `upload`, the MCP tool `upload_short` and the publish job set the label from that, and the uploader refuses a clone-narrated video whose request leaves it out. A voice is marked once: wherever else its id is used it counts as the clone, and a persona voice without an id has the default voice's mark. A video made before you marked the voice is labelled too, since the upload also asks whether its narrator's voice is marked now. ElevenLabs' own category for the voice (`cloned`, shown by `npm run yts -- voices`) is not read during a run, so the mark is what counts.
- Give it its pace in each language you will use it for: once it has narrated one video in a language (about 800 credits each, with your OK), `npm run yts -- pace` measures it from that take for free.
- Takes are kept per voice, so a video already made with another voice is voiced again, about 800 credits, the next time it is produced, and `produce --cached` refuses it until then. Videos already published are not touched.

## Posting a week at a time, reviewed

This is how the channels run by default (`"mode": "review"` in `config/channel.json`):

```
Friday         weekly.yml     plan next week -> storyboard -> voice -> render -> verify -> OneDrive: <week>/Review/
the weekend    you            watch on your phone, move each video to Approved or Skipped
every 6 hours  publish.yml    Approved and due within 36 h -> verify again -> upload private, scheduled for its time
                              -> ledger -> Posted/; afterwards check that it went public
```

- **The week.** 7 days times the configured languages, one video per channel per day by default (`schedule.perChannelPerDay`), each language at its own local time (`schedule.publishAt`: Hindi 19:00, Telugu 19:30, English 20:30 in Asia/Kolkata). Topics come in curriculum order, leaving out what is published or planned, after any you list in `content/weeks/overrides.json`. Normally one topic goes out on one day in every language. Each channel keeps the curriculum order: a channel that still lacks a topic the others have shown (its video there was missed, or its slot was kept free for you) gets it on its next day, ahead of any topic you list, and the listed topics follow there in their order (the studio lists each week's seven topics). So no channel loses a topic, and for each week a slot is kept free, that channel falls one more topic behind the others; viewers never see it, because each language is its own channel. A topic you cover with a video of your own is done on that channel once you record it (`npm run yts -- own <topic> -l <language>`, then commit `content/own-videos.json`); unrecorded, the series makes it there too ([docs/WEEKLY_REVIEW.md](docs/WEEKLY_REVIEW.md)).
- **Your own videos.** `schedule.reserved` keeps chosen slots free, for example `[{"weekday": "sunday", "languages": ["en"], "note": "owner's on-camera video"}]`: nothing is planned, made or posted there, and the week's README.txt and `week status` say which slots are yours. A video uploaded before its slot was kept free is taken off YouTube's schedule by the next publish run; if its time comes first, the run after fails once to say it went public. Empty by default.
- **Storage.** `YouTube Shorts/2026-W49/Review`, `Approved`, `Posted`, `Skipped` in your OneDrive, with a `README.txt` that says how to approve and lists the week. Files are named so they sort by date on a phone: `2026-11-30 Mon 1 EN Load Balancing.mp4`, with the captions (`.srt`) and a small `.json` (title, description, publish time) next to each. A local folder works the same way (`storage.backend: "local"`).
- **Your decision is the folder, until the video's time.** Only a video in Approved is posted. One still in Review at its time is missed and never posted; its topic comes back later. One moved out of Approved after its upload (to Skipped, or back to Review) is taken off YouTube's schedule by the next publish run, and stays private. Deleting its `.mp4` does not take it off (deleting can be tidying up): the next publish run before its time fails once and names it, with its time and the YouTube Studio link. You can also decide through Claude (`approve_slots`, `skip_slots`) or `npm run yts -- week approve`. The routine is in [docs/WEEKLY_REVIEW.md](docs/WEEKLY_REVIEW.md).
- **The record.** `content/weeks/<week>.json` (committed by the workflows next to the ledger, and copied into the week's folder) holds the plan and what became of every video. A run that stops is continued by the next one; nothing is made or posted twice. The ledger is written the moment an upload succeeds.
- **Safety before every upload.** The file must be byte for byte the one that was made, with a voice, its storyboard unchanged in what that video shows and says (the pictures and its own language's narration, narrator and YouTube text: another language's script may change), its look (template and burned-in captions) unchanged, and it must pass the 59-second gate again; it must still be in Approved right before the upload; the channel id must be configured; the day's YouTube quota (costs in `quota` in the config) must hold it. One publish run uploads at a time, wherever it runs (a lease in OneDrive), and it reads the week's record again once it holds the lease, so a run that waited works from what the one before it recorded; every run also merges the record in OneDrive into its own before writing, so no run drops an upload another one recorded. An upload that reached YouTube but ended in an error is recorded like any other, so it is never uploaded again. After its time, a video that YouTube did not make public fails the run once, with what to do.
- **Before anything is paid for.** The weekly run reaches OneDrive first, and checks for each language that its channel id is set and its YouTube token belongs to that channel; a language that could not be published is not made.

Secrets for these workflows, under **Settings > Secrets and variables > Actions**:

| Secret | Used by | Value |
| --- | --- | --- |
| `ELEVENLABS_API_KEY`, `ANTHROPIC_API_KEY` | weekly | As for the daily job below |
| `ONEDRIVE_CLIENT_ID`, `ONEDRIVE_REFRESH_TOKEN` | weekly, publish | From [docs/ONEDRIVE_SETUP.md](docs/ONEDRIVE_SETUP.md). The sign-in lasts about 90 days; set the variable `ONEDRIVE_SIGNED_IN` to its date and the runs warn two weeks ahead |
| `YT_CLIENT_ID`, `YT_CLIENT_SECRET`, `YT_REFRESH_TOKEN_EN`, `YT_REFRESH_TOKEN_HI`, `YT_REFRESH_TOKEN_TE` | weekly (checks only), publish | As for the daily job below |
| `ONEDRIVE_TENANT_ID`, `ONEDRIVE_CLIENT_SECRET` | weekly, publish | Not for the personal OneDrive: only for an app-only sign-in to a Microsoft 365 tenant of the channel's own ([docs/ONEDRIVE_SETUP.md](docs/ONEDRIVE_SETUP.md) section 7) |

The weekly run takes about an hour or two for 21 videos (it starts no new video after 195 minutes, so it can record what it made before its limit, and a Saturday-morning run continues one that stopped). Starting **Weekly Shorts** by hand takes a week, days, topics, languages, a dry run (makes the videos without storing or recording anything) and a free preview without a voice. **Publish approved Shorts** takes a dry run.

## Posting every day

**The timers are switched off.** The three jobs that make and post videos (`daily.yml`, `weekly.yml`, `publish.yml`) start only by hand, from the Actions tab, so that nothing is recorded or posted by itself. To switch a timer on, take the `#` away in front of `schedule:` and the lines below it in that file. The times named on this page are the ones that count then.

In `"mode": "auto"`, `.github/workflows/daily.yml` runs once a day (17:47 IST) and on demand from the Actions tab; in review mode it uploads nothing. It picks the first topic in `content/curriculum.json` that a language still lacks (one not in `content/ledger.json`, not handed to you to upload by hand in `content/manual-posts.json`, and not covered by a video of your own in `content/own-videos.json`), writes its storyboard with Claude if there is none, produces and verifies one video per language, uploads each to its channel, and commits the ledger and any new storyboard.

Before it writes or voices anything, the run checks for every language that the YouTube credentials are there, that the token still works and that it belongs to the configured channel. A language that fails this is skipped before any credits are spent.

`content/curriculum.json` is the order of the series: Load Balancing first, then 24 videos on MCP (what it is, building a server, tools, how a tool call flows, transports, authorization), the agent loop and evals of tool calls (which tool was picked, with which arguments, in which order), then general system design: 133 topics in all. Reorder or edit the file to change what comes next; do not move a topic above one that is already published, because the episode number in the header is its position in the list.

Add these under **Settings → Secrets and variables → Actions**:

| Secret | Value |
|---|---|
| `ELEVENLABS_API_KEY` | ElevenLabs key |
| `ANTHROPIC_API_KEY` | Claude API key |
| `YT_CLIENT_ID`, `YT_CLIENT_SECRET` | The OAuth client from Google Cloud |
| `YT_REFRESH_TOKEN_EN`, `YT_REFRESH_TOKEN_HI`, `YT_REFRESH_TOKEN_TE` | One per channel, from `scripts/youtube-auth.ts` |

To write storyboards with Claude through Microsoft Foundry instead, set `llm.provider` to `"foundry"` in `config/channel.json` and add `ANTHROPIC_FOUNDRY_API_KEY` and `ANTHROPIC_FOUNDRY_RESOURCE` in place of `ANTHROPIC_API_KEY`. Three optional settings for the writer go on the **Variables** tab of the same page: `YTS_LLM_MAX_TOKENS` (for a small per-minute output quota), `YTS_LLM_FALLBACK` (`off` stops a declined request from being retried on another model) and `YTS_FOUNDRY_FALLBACK_MODEL`.

Then fill in `youtube.channels` in `config/channel.json` (channel id, optional playlist id, the handle shown on the end card). Public, unlisted and scheduled uploads are refused until a channel's `channelId` is set.

Runs that upload must be started from the default branch, whose ledger is the record of what is on the channels; with "Upload to YouTube" switched off, a manual run can try any branch. If a run cannot push its record, it fails and keeps the ledger and any new storyboard as an artifact named `unrecorded-…`: commit those before the next run, or the topic is made again.

**Uploads are private until you say otherwise.** `youtube.privacyStatus` starts as `"private"`. Two ways to go live:

- Set `youtube.publishAfterHours` (for example `6`): each upload is scheduled to go public that many hours later, which leaves you a window to watch it first.
- Set `youtube.privacyStatus` to `"public"`: uploads publish immediately.

To make topics ahead of time and review them, write or generate their storyboards, look at `stills`, and commit them. The daily job uses a committed storyboard as it is.

## MCP server

The pipeline is also an MCP server, so an agent can run it through tool calls:

```bash
npm run mcp
```

`.mcp.json` registers it for Claude Code in this repository. For another MCP client, the command is `npx tsx src/mcp/server.ts`, run from the repository root.

| Tool | What it does |
|---|---|
| `list_topics`, `next_topic` | The curriculum and what to make next |
| `narrators` | Who narrates each language of a topic on the day its video is published, in which tone, and the `persona` field to write |
| `get_storyboard_guide` | The authoring guide and JSON Schema |
| `get_storyboard`, `validate_storyboard`, `save_storyboard` | Read, check and write storyboards |
| `preview_frames` | Renders frames and returns them as images |
| `write_storyboard` | Has the configured Claude model write a storyboard |
| `voice_credits` | ElevenLabs credits left |
| `produce_short` | Voice, render, mix, verify. `voice: "tts"` spends credits and needs `confirmSpend: true` unless that narration is already recorded; `"cached"` only reuses a recording; `"silent"` makes a free preview |
| `verify_short` | The 59.000 s gate |
| `upload_short` | Uploads to YouTube; requires `confirm: true` |
| `week_status` | A week of the schedule: every video, its time and state, as OneDrive has it now, and the slots kept free for your own videos, each with what became of a video of the series planned, made or uploaded there before |
| `approve_slots`, `skip_slots` | Move videos of a week to Approved or Skipped; approving requires `confirm: true`. An uploaded video can be skipped until its time |

## Studio agents (Paperclip)

`studio/` is Akhilreddydanda Studio, an agent company for [Paperclip](https://github.com/paperclipai/paperclip) with 17 agents: a CEO who plans each week and asks you to approve the topics and their ElevenLabs budget; a Writer, a Designer, Hindi and Telugu reviewers, a Researcher, Compliance and a Judge who get every storyboard right in all three languages before anything is made; a Producer who checks that each approved week is ready and follows the production run you start, and a Publisher who checks the daily uploads; and a Strategist, an Analyst, a Marketer, an SEO specialist, Community, a Web editor and Partnerships who learn from the numbers and draft everything that faces the audience, for you to approve and post. Every Wednesday they also prepare the kit for the video you record yourself on Sunday.

It is a planning, approval and analysis layer on top of the pipeline, not a replacement for it. The agents hold no ElevenLabs, YouTube, OneDrive, social media or email credentials, and no GitHub token that can change this repository or start a workflow: each finished week reaches you as one pull request to merge and one run to start. The GitHub Actions workflows do the making and the publishing, and keep publishing whether or not Paperclip is running. [docs/PAPERCLIP.md](docs/PAPERCLIP.md) covers what actually protects you, running Paperclip on your computer or on Azure, importing the package and the settings the import cannot carry (`scripts/studio-after-import.ts`), connecting it to the pipeline, giving the agents a model, what it costs and what is still missing.

## Claude Code cloud environment

The `YoutubeShorts_Automation` environment is set up for building and rendering:

- **Setup script**: makes sure ffmpeg is present and runs `npm ci`.
- **Network**: limited to the default allowlist (package registries, GitHub, Google APIs). No extra hosts are needed.
- **Secret**: the ElevenLabs key is a network secret for `api.elevenlabs.io`. The proxy adds it to requests, so the key is never inside the session.
- **Variable**: `ELEVENLABS_API_KEY=proxy-injected`, a placeholder the SDK needs in order to start.

There is deliberately no Claude API key and no YouTube credential in that environment: a session can write storyboards itself, and uploads happen in GitHub Actions where the secrets are encrypted.

## Costs

| Item | Per day (3 languages) | Per month |
|---|---|---|
| ElevenLabs `eleven_v4` | about 2,400 credits | about 71,000 credits: needs the Creator plan (121,000). Starter (30,000) covers one video a day |
| Claude (storyboard writing) | well under $1 | |
| GitHub Actions | about 15 minutes (a weekly run: 1 to 2 hours for the week) | free on a public repository |
| Remotion | | free for individuals and companies of up to three people |

Switching `voice.model` to `eleven_v4_turbo` halves the ElevenLabs cost. Unused Starter credits roll over for a while, so a balance above the monthly 30,000 is a one-off cushion, not the monthly allowance.

## Keeping the channels healthy

YouTube's spam and monetisation policies name mass-produced, templated, AI-narrated content as something they remove or demonetise, and they apply to networks of channels too. What keeps this project on the right side:

- A curriculum where every topic is a distinct idea, and a bespoke diagram per topic. The list in this repository was drafted and cross-checked by Claude: read it, reorder it and make it yours before the job runs unattended.
- Review before publishing: uploads default to private.
- Your own angle. Edit the storyboards. Use examples from systems you have built. Consider your own voice.
- Do not post the same video twice, and do not let the ledger get out of sync with the channels.

`docs/YOUTUBE_SETUP.md` covers the policy details, quotas and the consent-screen choices for three channels.

## Project layout

```
config/channel.json        brand, voices, YouTube settings, model
content/curriculum.json    ordered topics
content/storyboards/       one JSON per topic: the 59-second storyboards (version 1)
content/shorts3/           the 3-minute storyboards (version 2), one JSON per topic
content/lessons.json       the days of the 3-minute series: each a lesson of three topics, made into one long video by "lesson"
content/ledger.json        what has been published (written by the daily and publish jobs)
content/own-videos.json    videos you posted yourself on a topic (written by "own"), which the series then never makes for that channel
content/manual-posts.json  the videos handed to you to upload by hand, three a day for now (Monday to Saturday), which the series then never makes again for that channel; a 3-minute Short's post records the words its take said (spokenSha256)
content/recorder.json      who records the 3-minute Shorts, "cloud" or "computer": a cloud session records no new take while this says "computer" on the branch that recorder.branch in config/channel.json names
content/weeks/             one record per week (written by the weekly and publish jobs), overrides.json for your own topics
news/                      the news videos with a presenter, a system of its own (news/README.md)
src/core/                  storyboard schemas, validation, cue parsing, the formats and their timeline (no Node APIs)
src/video/                 Remotion compositions (the Short, the lesson, its thumbnail): chrome, kit, scenes (diagram, sequence, ring, log), layout lint
src/tts/                   ElevenLabs client, take -> timing, narrator personas and their rotation
src/audio/                 sample-exact assembly, background bed, mix
src/render/                render, mux, verify
src/llm/                   storyboard writer and authoring guide
src/youtube/               metadata, upload, one-time consent
src/pipeline/              produce, lesson, daily, weekly, publisher, review, topics, config, storyboard inspection
src/schedule/              the week: calendar and time zones, planning, the week record, what became of each video
src/storage/               where the week's videos wait: OneDrive through Microsoft Graph, or a local folder
src/mcp/server.ts          the MCP server
src/cli.ts                 the command line
scripts/                   stills preview, font generation, YouTube consent, OneDrive sign-in
tests/                     unit and integration tests
```

Fonts (Anek Latin, Anek Devanagari, Anek Telugu, JetBrains Mono) are bundled from `@fontsource` packages under the SIL Open Font License.
