# Working in this repository

This project makes 59-second vertical YouTube Shorts that explain one system-design concept with an animated diagram. One storyboard per topic drives the same animation in English, Hindi and Telugu; only the voice-over differs. `README.md` has the full picture.

There are two systems. The news videos with a presenter, the way we work now, live in `news/`: see "The news videos (news/)" below. Everything else in this file is about the animated Shorts.

## Commands

```bash
npm run check                                        # typecheck + tests (no network, no credits)
npm run yts -- validate                              # check every storyboard: format, layout fit, overlaps, missing languages
npm run yts -- stills <topic> -l en -f 0,300,900     # free preview frames -> out/<topic>/<lang>/stills
npm run yts -- stills <topic> -l en -t paper         # the same frames in another template -> out/<topic>/<lang>/templates/paper/stills
npm run yts -- templates <topic> -l en               # free: one sample video per template -> out/<topic>/<lang>/templates/<name>/
npm run yts -- produce <topic> --silent -l en        # free preview without voice -> out/<topic>/<lang>/preview/
npm run yts -- validate --format short3              # the 3-minute Shorts (content/shorts3, storyboard version 2)
npm run yts -- stills <topic> --format short3 -l en --sheet   # free contact sheets, one tile after every cue
npm run yts -- produce <topic> --format short3 --silent -l en # free preview of a 3-minute Short
npm run yts -- produce <topic> --format short3 -l en # a 3-minute Short with its voice: SPENDS about 1,000 credits (--cached re-renders free)
npm run yts -- produce <topic> --cached              # re-render with the recorded take; fails rather than spend
npm run yts -- lesson <lesson> --silent -l en -f 60,900   # free frames of the long video (widescreen 1920x1080) and its thumbnail
npm run yts -- lesson <lesson> -l en                 # the long video from the Shorts' recorded takes: free, it never records
npm run yts -- produce <topic> -l en                 # real voice-over: SPENDS ElevenLabs credits
npm run yts -- credits                               # ElevenLabs credits left
npm run yts -- personas --topic <topic> --day <date> # who narrates each language of a topic, in which tone (free)
npm run yts -- pace                                  # each voice's speaking pace, measured from the takes in .cache/tts (free)
npm run yts -- topics --next                         # what the daily job would make next
npm run yts -- week plan                             # which topic goes out when next week (free, changes nothing)
npm run yts -- week produce --silent --days 1        # free rehearsal of the weekly run: previews; writes, stores and records nothing
npm run yts -- week status                           # the week being reviewed, as storage (OneDrive) has it now
npm run yts -- week produce                          # the weekly run: SPENDS ElevenLabs credits, about 850 per video
npm run yts -- week approve <videos>                 # decides that videos are posted; week skip keeps them off
npm run yts -- own <topic> -l en --video <url>       # records the owner's own video of a topic: the series never makes it for that channel
npm run yts -- publish --dry-run                     # what the publish job would upload now (changes nothing)
npm run yts -- publish                               # PUBLISHES approved videos to YouTube (the publish workflow is the usual way)
```

Look at rendered frames with the Read tool before calling a visual change done. `scripts/stills.ts` renders any storyboard file, including ones under `tests/fixtures/`, in the channel's template from `config/channel.json`; add `--template=<name>` for another.

## Rules that are easy to break

- **Spending and publishing need the owner's say-so.** `produce` without `--silent` or `--cached` spends ElevenLabs credits when the narration has no recorded take (about one per character, 750 to 900 per video per language). `upload` and `daily` publish to YouTube. Do neither unless the owner asked for it in this conversation. Takes in `.cache/tts` are free to reuse; use `--cached` whenever you only mean to re-render.
- **The weekly schedule spends and publishes too.** `week produce` without `--silent` spends ElevenLabs credits (about 850 per video per language, about 18,000 for a week of 21). `publish` posts to YouTube. `week approve` (and the `approve_slots` MCP tool) decides that a video is posted, and `own` keeps a topic off a channel for good. None of them without the owner's say-so in this conversation. `week plan`, `week status`, `publish --dry-run` and `week produce --silent` are free and safe.
- **Review mode is the default.** With `"mode": "review"` in `config/channel.json` only videos the owner moved to Approved are posted, each at its slot's time, and `daily` uploads nothing. Never move videos into Approved or out of it, or change `mode`, `schedule.autoApprove` or `schedule.reserved` (the owner's slots for their own videos), on your own initiative: moving an uploaded video out of Approved, or keeping its slot free, takes it off YouTube's schedule. A week's record is `content/weeks/<week>.json`; approval is the folder an `.mp4` is in, and the ledger says what is posted: never edit either to make a video go out.
- **The lesson is widescreen.** The long video of a day (`lesson`, `FORMATS.lesson`) is 1920x1080, a regular YouTube video, not a Short. Each chapter's board is still its 3-minute Short's, laid out and checked in a Short's px; `src/video/Lesson.tsx` only places it (board in the middle, captions at the bottom, title top left, mark top right; `LESSON_WIDE_*` in `src/video/theme.ts`), and its last 20 s keep the right half clear for YouTube's end screen. No side panel or rail: the owner turned one down. A change for the lesson never changes a Short (`tests/scenes/shortUnchanged.test.ts`).
- **Every format's length is a contract.** A 59-second Short is exactly 59.000 s: the numbers in `src/core/constants.ts` are shared by the timeline planner, the renderer, the audio assembler and the verifier. A 3-minute Short (`--format short3`, `content/shorts3`, storyboard version 2, `src/core/format.ts`) is as long as its narration, 150 to 179 s, and is held to the frames its run planned (`frames` in its `report.json`). `src/render/verify.ts` is the gate; never weaken a check to make a video pass.
- **Rendering must be deterministic.** Scene components draw from a pure `state(visual, frame)` function. No `Math.random`, `Date`, timers, or state carried between frames. No CSS `filter: blur()` on large elements (it makes renders about four times slower).
- **`src/core` is shared with the browser bundle.** No Node APIs there.
- **Colours and motion come from the template.** `theme` and `COLOR_HEX` in `src/video/theme.ts` are switched in place when a video starts. Read them while drawing, never into a constant at the top of a module, and write no colour, shadow or corner radius into a shared component: add a token to `Look` in `src/video/templates/types.ts` instead.
- **A design draws, the layout places.** `src/video/design/<name>/` holds the drawing code of a look: the body of a box, a line, a travelling message, the header, the backdrop, the notes and labels written over them, the crosses, keys, counts, cells, markers and pointers of the sequence, ring and log scenes, and the burned-in captions (`src/video/design/types.ts` lists the pieces). A piece draws what it is handed, where it is handed it: it never moves, resizes or retimes anything, because the lint and the carry-over between scenes rely on the shared layout. Scenes ask `design()` for their pieces while drawing. A new template has to pass `tests/scenes/templates.test.ts`; look at it on all four scene types before calling it done. The channel's template is `brand.template` in `config/channel.json`, and it is the owner's choice: upload refuses a video drawn in another one, so after it changes, produce again with `--cached`.
- **Diagrams, not slides.** On-screen text is short English labels. Narration is not drawn on screen; captions are uploaded as a separate track. The one exception is `brand.burnCaptions` (off unless the owner turns it on): each design's `Captions` piece then writes the narration under a shorter stage. Every check of a storyboard lays it out on the stage the channel draws on without being told: `src/pipeline/inspect.ts` reads it from `config/channel.json` (`channelStage`) whenever a caller names none, so only something drawn otherwise, such as a sample with `--captions`, passes a `stage`. A video records whether it has them, and `upload` and the publish job refuse one made the other way than the channel has them now, as they refuse another template.
- **Storyboards.** Read `docs/STORYBOARD_GUIDE.md` first, and for a 3-minute Short `docs/STORYBOARD_GUIDE_3MIN.md` too. Cue markers such as `{lb}` must exist in every language's narration of that scene. On-screen text uses plain Latin characters only (no arrows or emoji), and every label has to fit its box: `validate` measures both. After editing a storyboard, run `validate`, then `stills`, and look at the frames. Upload refuses a video made from an older version of its storyboard, so produce again afterwards.
- **The guide is generated.** `docs/STORYBOARD_GUIDE.md` comes from `src/llm/guide.ts`; after changing the schema, the timing constants or the speaking rates, run `npm run guide` (it writes both guides), or a test fails.
- **Generated font data.** `src/video/fonts.gen.ts`, `src/video/kit/metrics.gen.ts` and `src/core/glyphs.gen.ts` come from `npm run fonts`. Text is fitted with those widths, never by measuring in a browser. Hindi and Telugu caption words are measured with shaping rules in `src/video/kit/scripts.ts`, held to Chrome's real widths by `tests/fixtures/measured/caption-widths.json`; after changing a caption face or its weight, run `node scripts/measure-caption-widths.mjs` too. New narration does not need it: a word it has not measured is checked with the font tables.
- **Hindi and Telugu narration** is conversational and code-mixed: native script, technical terms in English in Latin script. Measured speaking rates live in `src/core/languages.ts`, and a voice measured faster or slower carries its own `pace` in `config/channel.json`; a script that is too long cannot be fixed in the mix.
- **Narrator personas.** A storyboard's `persona` says who narrates each language: that narration is written in the persona's tone and recorded with its voice (`src/tts/persona.ts`, README "Narrator personas"). The channel's rotation decides who, for the day the video is published: before writing a storyboard yourself, run `npm run yts -- personas --topic <topic> --day <publish day>` (MCP: `narrators`), set `persona` to the field it prints and write each narration in that narrator's tone. A storyboard without it uses the default voices. `validate` and `produce` refuse a persona `config/channel.json` cannot voice before anything is spent; fix the config rather than deleting the field. Changing a voiced narration's persona, or a persona's voice or settings, records it again and spends credits. A roast jabs at decisions, never at people, and never swears; `validate` refuses profanity and insults anywhere in a storyboard (`src/core/forbidden.ts`), so do not loosen that list to let a line through. A voice marked `"clone": true` (a clone of a real person's voice, such as the owner's) makes every video it narrates go up with YouTube's altered or synthetic content label, and the uploader refuses one without it; never take the mark off a clone.
- **Secrets** never go in the repository, in `config/`, or in a setup script. See the README for where each one lives. The OneDrive refresh token (`ONEDRIVE_REFRESH_TOKEN`) lasts about 90 days from the sign-in that made it; renewing it is `scripts/onedrive-auth.ts` on the owner's computer (docs/ONEDRIVE_SETUP.md). Never print a token.

## The news videos (news/)

Vertical films of 65 to 90 seconds: real videos, photographs, documents and map flights that fill the screen, our own slow effects over them, a talking presenter on the lower 40 percent for part of the time, captions word by word. Read `news/README.md` first (the whole way), `news/RULES.md` before you write, direct or judge a film, `news/kit/KIT.md` before you touch a `film.json`, `news/vfx/README.md` before you make an effect, `news/DAY.md` for a day with several films. The orders for teams of agents are `news/team/`.

```bash
npm run news -- help                                 # every command in the order of a film; "help <command>" prints a tool's own description
npm run news -- setup                                # once: Python packages and the browser ("setup face": also for a presenter of your own)
npm run news -- doctor                               # what is there and what is missing
npm run news -- example                              # a small finished film, free
npm run news -- new <date> <slug> --title "..." --script text.txt     # a story: news/work/days/<date>/<slug>/
npm run news -- check <date>/<slug>                  # before the recording: WORD FOR WORD and RIGHT
npm run news -- record <date>/<slug>                 # the price of the voice; with --go it SPENDS ElevenLabs credits
npm run news -- record <date>/<slug> --pretend       # a free trial voice (a murmur with word times): the whole way without an account
npm run news -- shop w1                              # a workshop; then: begin w1 <date>/<slug>
npm run news -- plan <film> en                       # then: stills <film> en all, check <film> en
npm run news -- vfx example                          # a clip of 8 seconds made only of our effects, free ("vfx" alone lists its commands)
npm run news -- vfx draw <film> <shot> en            # one effect as a finished piece, free; "vfx lay <film>" puts the pieces into the film, "vfx off" takes them out
npm run news -- vfx keep <film> <shot> en 40-62      # after a small change of a drawn shot: draw paints only these pictures again
npm run news -- sounds                               # once: 28 sounds out of free recordings (CC0); without them calculated ones stand in
npm run news -- last <film>                          # the end: the finished last sentence, the cards, the loop into the first picture
npm run news -- cloud clips <orders>                 # the plan for the graphics card; with --go it SPENDS
npm run news -- cloud running                        # what is rented at this moment; "cloud down" ends it all
npm run news -- finish <film> en                     # draws, joins, checks; then watch, deliver
npm run news:test                                    # the tests of news/ (free, no network)
```

Rules that are easy to break:

- **Nothing spends without `--go`, and `--go` needs the owner's say-so in this conversation**: the voice (`record`), the graphics card and rented computers (`cloud clips|draw|cut|bench|vm`), other clothes by a picture model (`presenter/wardrobe/dress.py`). Without `--go` they say what it would cost. What was recorded or made once is never ordered twice: after a broken recording `news/tools/restore_take.py`, not a second `record --go`. At the end of a day `cloud running` has to be empty.
- **Never a face, a voice or somebody else's material in git.** Portraits, recordings, clips, trained parts, photographs, videos, posts, finished films and model weights live in `news/work/`, names and ids in `news/config.json`; git ignores both. Never add them with `-f`, never copy a piece of them into a test or an example. This repository is public.
- **No private word in `news/`:** no name, handle, address, account, storage, voice id, key, link to a private place or path of one computer, and no quotation from a conversation. The person on the screen is "the presenter". `tests/repo/names.test.ts` refuses the names of old mascots, also inside other words; a nearer shot of the same picture is called `closer`.
- **Every picture has a source.** A real piece carries its true label (Real video, Real photo, Real post ...) and "Source: ...", and its `credit.json` is complete. What we drew says "our drawing". A post, a page or a message is never drawn as if it were real. Maps only from the free sources that `news/kit/maps/fetch.py` knows.
- **The presenter's blocks (S1, S2, ...) are paid.** After `begin` has ordered clips, `id`, `from`, `to` and the markers they name never change. After the recording no word changes; markers may be added.
- **All paths come from `news/tools/where.py`, `where.sh`, `where.mjs`.** No tool has a path of its own, and a workshop never holds a copy of the kit.
- **An effect belongs to the story's own real pictures** and says so in its label ("Real video, our effects"). It never puts a real person into a place, among people or beside things where they were not, and never changes a face. Effects come after the ordinary cuts are good: a shot without a finished effect keeps its ordinary cut.
- **Slow, forty and sixty, the voice on top.** One place and one event for a sentence, a picture 2.5 to 5 seconds, movements of 16 to 40 frames, no flash; new films have `"upper": 60` (the presenter on the lower 40 percent of the screen); the mix keeps the voice 17 dB over everything else. A film that has begun without `"upper"` keeps its look.
- **The kit draws every frame from its number alone**, and so does every effect: no clock, no chance, no memory of the frame before. A film's picture is judged by eye on `stills`, never only by `check`.
- **Nothing in `news/` posts anything.** A person watches the film once with sound and publishes it, with the label for synthetic content.

## In a Claude Code cloud session

- The ElevenLabs key is a network secret: the proxy adds it to requests for `api.elevenlabs.io`. The environment sets `ELEVENLABS_API_KEY=proxy-injected` as a placeholder. Every request to that host is billed to the owner, including ones made "just to check".
- One recorder at a time, so that no day is paid for twice: `content/recorder.json` says `cloud` (a cloud session, such as the daily routine) or `computer` (the owner's own computer). Before any voiced `produce`, read it from origin (`git fetch origin <branch>`, then `git show FETCH_HEAD:content/recorder.json`; the branch is `recorder.branch` in `config/channel.json`) and record only if it says `cloud`. If it says `computer`, or origin cannot be read, record nothing; `--silent` and `--cached` stay free. `produce --format short3` asks the same itself before each new take (`src/tts/recorder.ts`). Only the owner changes the switch.
- There is no model API key and no YouTube credential in the environment by design. Write storyboards yourself from the guide (or through the `youtube-shorts` MCP tools); uploads happen in GitHub Actions.
- There is no OneDrive credential either, so `week status`, `week approve` and the week MCP tools cannot reach the owner's storage from a cloud session; they work from the owner's own computer, where `.env` holds the OneDrive sign-in. Everything else of the weekly schedule is tested with fakes (`tests/storage/fakeGraph.ts`, `tests/youtube/fake.ts`) and the local storage backend.
- Rendering uses the pre-installed headless shell at `/opt/pw-browsers/chromium_headless_shell`; nothing is downloaded.
