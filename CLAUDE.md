# Working in this repository

This project makes 59-second vertical YouTube Shorts that explain one system-design concept with an animated diagram. One storyboard per topic drives the same animation in English, Hindi and Telugu; only the voice-over differs. `README.md` has the full picture.

## Commands

```bash
npm run check                                        # typecheck + tests (no network, no credits)
npm run yts -- validate                              # check every storyboard: format, layout fit, overlaps, missing languages
npm run yts -- stills <topic> -l en -f 0,300,900     # free preview frames -> out/<topic>/<lang>/stills
npm run yts -- stills <topic> -l en -t paper         # the same frames in another template -> out/<topic>/<lang>/templates/paper/stills
npm run yts -- templates <topic> -l en               # free: one sample video per template -> out/<topic>/<lang>/templates/<name>/
npm run yts -- produce <topic> --silent -l en        # free preview without voice -> out/<topic>/<lang>/preview/
npm run yts -- produce <topic> --cached              # re-render with the recorded take; fails rather than spend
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
- **Every video is exactly 59.000 s.** The numbers in `src/core/constants.ts` are a contract shared by the timeline planner, the renderer, the audio assembler and the verifier. `src/render/verify.ts` is the gate; never weaken a check to make a video pass.
- **Rendering must be deterministic.** Scene components draw from a pure `state(visual, frame)` function. No `Math.random`, `Date`, timers, or state carried between frames. No CSS `filter: blur()` on large elements (it makes renders about four times slower).
- **`src/core` is shared with the browser bundle.** No Node APIs there.
- **Colours and motion come from the template.** `theme` and `COLOR_HEX` in `src/video/theme.ts` are switched in place when a video starts. Read them while drawing, never into a constant at the top of a module, and write no colour, shadow or corner radius into a shared component: add a token to `Look` in `src/video/templates/types.ts` instead.
- **A design draws, the layout places.** `src/video/design/<name>/` holds the drawing code of a look: the body of a box, a line, a travelling message, the header, the backdrop, the notes and labels written over them, the burned-in captions (`src/video/design/types.ts` lists the pieces). A piece draws what it is handed, where it is handed it: it never moves, resizes or retimes anything, because the lint and the carry-over between scenes rely on the shared layout. Scenes ask `design()` for their pieces while drawing. A new template has to pass `tests/scenes/templates.test.ts`; look at it on all four scene types before calling it done. The channel's template is `brand.template` in `config/channel.json`, and it is the owner's choice: upload refuses a video drawn in another one, so after it changes, produce again with `--cached`.
- **Diagrams, not slides.** On-screen text is short English labels. Narration is not drawn on screen; captions are uploaded as a separate track. The one exception is `brand.burnCaptions` (off unless the owner turns it on): each design's `Captions` piece then writes the narration under a shorter stage. Every check of a storyboard lays it out on the stage the channel draws on without being told: `src/pipeline/inspect.ts` reads it from `config/channel.json` (`channelStage`) whenever a caller names none, so only something drawn otherwise, such as a sample with `--captions`, passes a `stage`. A video records whether it has them, and `upload` and the publish job refuse one made the other way than the channel has them now, as they refuse another template.
- **Storyboards.** Read `docs/STORYBOARD_GUIDE.md` first. Cue markers such as `{lb}` must exist in every language's narration of that scene. On-screen text uses plain Latin characters only (no arrows or emoji), and every label has to fit its box: `validate` measures both. After editing a storyboard, run `validate`, then `stills`, and look at the frames. Upload refuses a video made from an older version of its storyboard, so produce again afterwards.
- **The guide is generated.** `docs/STORYBOARD_GUIDE.md` comes from `src/llm/guide.ts`; after changing the schema, the timing constants or the speaking rates, run `npm run guide`, or a test fails.
- **Generated font data.** `src/video/fonts.gen.ts`, `src/video/kit/metrics.gen.ts` and `src/core/glyphs.gen.ts` come from `npm run fonts`. Text is fitted with those widths, never by measuring in a browser. Hindi and Telugu caption words are measured with shaping rules in `src/video/kit/scripts.ts`, held to Chrome's real widths by `tests/fixtures/measured/caption-widths.json`; after changing a caption face or its weight, run `node scripts/measure-caption-widths.mjs` too. New narration does not need it: a word it has not measured is checked with the font tables.
- **Hindi and Telugu narration** is conversational and code-mixed: native script, technical terms in English in Latin script. Measured speaking rates live in `src/core/languages.ts`, and a voice measured faster or slower carries its own `pace` in `config/channel.json`; a script that is too long cannot be fixed in the mix.
- **Narrator personas.** A storyboard's `persona` says who narrates each language: that narration is written in the persona's tone and recorded with its voice (`src/tts/persona.ts`, README "Narrator personas"). The channel's rotation decides who, for the day the video is published: before writing a storyboard yourself, run `npm run yts -- personas --topic <topic> --day <publish day>` (MCP: `narrators`), set `persona` to the field it prints and write each narration in that narrator's tone. A storyboard without it uses the default voices. `validate` and `produce` refuse a persona `config/channel.json` cannot voice before anything is spent; fix the config rather than deleting the field. Changing a voiced narration's persona, or a persona's voice or settings, records it again and spends credits. A roast jabs at decisions, never at people, and never swears; `validate` refuses profanity and insults anywhere in a storyboard (`src/core/forbidden.ts`), so do not loosen that list to let a line through.
- **Secrets** never go in the repository, in `config/`, or in a setup script. See the README for where each one lives. The OneDrive refresh token (`ONEDRIVE_REFRESH_TOKEN`) lasts about 90 days from the sign-in that made it; renewing it is `scripts/onedrive-auth.ts` on the owner's computer (docs/ONEDRIVE_SETUP.md). Never print a token.

## In a Claude Code cloud session

- The ElevenLabs key is a network secret: the proxy adds it to requests for `api.elevenlabs.io`. The environment sets `ELEVENLABS_API_KEY=proxy-injected` as a placeholder. Every request to that host is billed to the owner, including ones made "just to check".
- There is no model API key and no YouTube credential in the environment by design. Write storyboards yourself from the guide (or through the `youtube-shorts` MCP tools); uploads happen in GitHub Actions.
- There is no OneDrive credential either, so `week status`, `week approve` and the week MCP tools cannot reach the owner's storage from a cloud session; they work from the owner's own computer, where `.env` holds the OneDrive sign-in. Everything else of the weekly schedule is tested with fakes (`tests/storage/fakeGraph.ts`, `tests/youtube/fake.ts`) and the local storage backend.
- Rendering uses the pre-installed headless shell at `/opt/pw-browsers/chromium_headless_shell`; nothing is downloaded.
