# News videos with a presenter

Everything we use to make our daily news videos: vertical films of 65 to 90 seconds in real videos, photographs, documents and flights over the map that fill the whole screen, with our own slow effects over them, a talking presenter on the lower 40 percent of the screen for part of the time, and captions word by word. The same film in several languages.

You bring a true story, a voice and, if you like, your own face. The tools do the rest on your computer. Three steps can cost money (the voice, the graphics card, rented computers), and none of them does anything without `--go`.

```mermaid
flowchart TD
    A["A true story<br/>new, post"] --> B["Script with markers, facts, pictures<br/>draft, news/team/story.js"]
    B --> C{"check<br/>word for word? right length?"}
    C -- "no: change it, free" --> B
    C -- yes --> D["The voice, every language<br/>record --go &nbsp; COSTS: ElevenLabs"]
    D --> E["shop, begin<br/>longer pauses after the sentences<br/>when is the presenter on the screen?<br/>the orders for their clips"]
    E --> F["Pictures: bring, maps<br/>film.json, one line for each picture<br/>plan, stills, check"]
    F --> V["Effects over the real pictures, free: vfx<br/>45 to 60 seconds of the film"]
    V --> X["The doubt before the drawing<br/>eleven faults, news/team/doubt.js"]
    E --> G["The presenter's clips<br/>order, take &nbsp; COSTS: a graphics card"]
    G --> H["lay: lips timed, closed, judged<br/>cut out, laid into the film"]
    E -. "no face yet" .-> I["figure: a drawn presenter, free"]
    X --> J["finish<br/>drawn in 4K, joined, checked"]
    H --> J
    I --> J
    J --> K["watch: ten checks by a stranger, only 100 is finished<br/>repair: only the changed pieces again"]
    K --> L["covers, texts, deliver<br/>YOU watch it and publish it"]
```

**Contents:** [Try it in 5 minutes](#try-it-in-5-minutes) · [What a finished video consists of](#what-a-finished-video-consists-of) · [What you need for which step](#what-you-need-for-which-step) · [One film, step by step](#one-film-step-by-step) · [Settings](#settings) · [Keys](#keys) · [Your own face and voice](#your-own-face-and-voice) · [What is not in this repository](#what-is-not-in-this-repository) · [Teams of agents](#teams-of-agents) · [The folders](#the-folders) · [Tests](#tests) · [Limits](#limits)

## Try it in 5 minutes

You need [Node](https://nodejs.org) 22.12 or newer, Python 3.11 or newer and ffmpeg. No account and no key.

```bash
npm install                     # once, in the repository's folder
npm run news -- setup           # once: the Python packages and a browser, about 400 MB
npm run news -- example         # makes news/work/example/out/example-en.mp4
```

`setup` says what is missing and how to install it on Linux and macOS. The example is a film of 26 seconds, made like ours: the hit over the Sun, pictures that fill the whole screen, a drawn presenter on the lower 40 percent of it whose mouth follows the words, one what-if question, the thank-you with your accounts, the way back into the first picture. It takes some minutes on a computer with 4 cores. It has music but no voice, and no effects: `npm run news -- vfx example` shows those. Then open `news/example/film.json`, change a word or a picture, and call it again: only what changed is drawn.

`npm run news -- help` lists every command in the order of a film. `npm run news -- help <command>` prints the whole description of one.

## What a finished video consists of

| Part | Where it comes from |
|---|---|
| The spoken words | `story.json`: your script, cut into scenes, with a marker like `{robot}` before every sentence. It begins with the hit and a famous name and ends with one question ([RULES.md](RULES.md), sections 4 and 15). A picture changes at a marker, in every language at the word that means it |
| The voice | recorded once for each language with an ElevenLabs voice; the service also says when each letter is spoken |
| The pictures | about 75 to 90 percent real videos, photographs, posts and pages, each with a true label and its source; flights over real satellite maps; the rest is our own animation. All of them fill the screen, cut upright |
| The effects | 45 to 60 seconds of a film, slow, one for a sentence: giant letters behind a head, flights from one real picture into the next, words that light up on a page, a stone that falls out of the story's picture past the presenter. Programs on your own computer draw them over the real pictures, [vfx/README.md](vfx/README.md) |
| The presenter | on the screen for about 40 percent of the time, in blocks of 3.5 to 8.5 seconds, always on its lower 40 percent: the upper 60 belong to the story. A model makes the clips from one portrait and the voice; our tools then measure and correct the lips, and cut the person out |
| Captions, titles, source lines | drawn by the kit; the word that is spoken is marked |
| Music and sounds | made by the kit's own code, so there is no licence question; 28 sounds are made out of free recordings (public domain, CC0) that you fetch once. The voice is always on top: the kit holds everything else down while it speaks |
| The last sentence | "Thank you for subscribing to Your Channel!", made once for each outfit and language with special care, then used in every film, with the cards of one to three accounts over it |

All of it is data (`film.json`). One engine, the kit, draws the data picture by picture, so a mistake on one label is repaired by drawing three seconds again.

What makes a good one is in **[RULES.md](RULES.md)**. It is the most valuable file here: every rule was paid for with a film that had to be repaired.

## What you need for which step

| Step | You need | It costs |
|---|---|---|
| Example, script, checks, directing, effects, drawing, finishing | your computer | nothing |
| Trying the whole way without an account | nothing: `record --pretend` makes a trial voice, a murmur with the times of the words | nothing |
| The voice | an [ElevenLabs](https://elevenlabs.io) account with an API key and a voice | 1 credit a letter, on some plans half: 500 to 1,300 for a film of 65 to 90 seconds in one language |
| Your own talking face | a computer with an NVIDIA card of 24 GB or more, yours or rented for some minutes | rented 0.08 to 0.32 dollars a piece of 3 seconds: about 1.50 dollars for a film of 65 to 90 seconds, second tries included |
| No own face | nothing: `figure` draws a presenter | nothing |
| Drawing 4K faster | your own Azure account, [cloud/README.md](cloud/README.md) | 0.50 to 0.80 dollars a film of 70 to 90 seconds, 15 to 20 minutes for one story in two languages. On our 4 cores it is 1 to 3 hours a film and free |
| Teams of agents | [Claude Code](https://claude.com/claude-code), or any assistant by hand | the tokens of your plan, [team/README.md](team/README.md) |

Prices are what we paid in December 2026: sizes, not promises. Six films of 70 to 85 seconds with effects cost about 18 dollars of rented computers, about 3 a film: not quite half of it for the clips, the rest for a computer that checks and paints effects, for drawing, cutting, traffic and storage. The voice comes on top.

## One film, step by step

`w1` is a workshop (a place for the films of a day), `robot-washes-dishes` the film, `2026-01-31` its day. For three films in two languages on one day read **[DAY.md](DAY.md)**.

**0. Your names, once.** Copy the settings and fill in your channel and your voice. Git never sees the copy.

```bash
mkdir -p news/work
cp news/config.example.json news/config.json
npm run news -- doctor
```

**1. The story** (free). A text of 160 to 220 English words (65 to 90 seconds) that you wrote and that is true. A film has to last at least 40 seconds. It begins with two short sentences, the hit and then the famous name with the proven fact ([RULES.md](RULES.md), section 4), and ends with one what-if question. No call to comment, to follow or to share; the last sentence is the same in every film.

```bash
npm run news -- new 2026-01-31 robot-washes-dishes --title "This Robot Washed 400 Plates" --script news/work/my-text.txt
```

Keep everything of yours (texts, photographs, videos) in `news/work/`. This repository is public, and that is the folder git never sees.

This makes `news/work/days/2026-01-31/robot-washes-dishes/`. Read `story.json`: move the markers to the words at which the picture should change (one place for a sentence, 2.5 to 5 seconds a picture), and write the other languages with the same markers. Only one language? Take the others out of `languages` in `news/config.json`. Fill in `PICTURES.md` (what is seen at each marker), `proof.md` (where each fact comes from) and `faces.json` (the sentences that need a face; name at least the one with the limit of the story, `"limit": true`, and the one that says the condition of the hit, `"condition": true`).

**2. Real pictures** (free). Every piece gets its own folder in `material/` with a `credit.json`, and one entry in `material.json`. [team/orders/material.md](team/orders/material.md) shows both. A public post of X makes its folder itself:

```bash
npm run news -- post https://x.com/... news/work/days/2026-01-31/robot-washes-dishes/material 01-first-post
```

It needs the package playwright-core, which `npm install` brings, and the browser that draws the films.

Look for **the most famous face of the story first**, a real video for the first picture and a free photograph for the cover, then for its real post or headline. The pictures fill an upright screen: take upright videos, videos of 1080 lines and more whose main thing stays inside an upright third, photographs of 2000 px and more.

**3. Check before you pay** (free).

```bash
npm run news -- check 2026-01-31/robot-washes-dishes
```

It has to say WORD FOR WORD and RIGHT. Lines that begin with LOOK say where the beginning or the end is made in another way than ours. It also shows when the presenter will be on the screen and what that costs.

**4. The voice** (SPENDS with `--go`).

```bash
npm run news -- record 2026-01-31/robot-washes-dishes            # free: the price
npm run news -- record 2026-01-31/robot-washes-dishes --go       # records every language, one to three minutes each
```

Do not stop it. **No account yet?** Take a trial voice. It is free, and steps 5 to 10 work with it:

```bash
npm run news -- record 2026-01-31/robot-washes-dishes --pretend
```

It is a murmur with the times of every word at the usual pace, kept apart from real recordings. No clips are ordered for it; `figure` draws a presenter. When you record for real later, give `begin` once more: it takes the real times, and the shots you directed stay.

After a real recording listen to `news/work/voices/robot-washes-dishes/cut-en/voice.wav` from beginning to end. From here on the words are fixed; markers can still be added.

**5. The workshop and the film's data** (free).

```bash
npm run news -- shop w1
npm run news -- begin w1 2026-01-31/robot-washes-dishes
```

`begin` writes `film.json`, finds every word in the sound, makes the pauses after the sentences longer (0.8 seconds, so that the viewer has time to look; no word changes; `--breath 0` leaves them), chooses the presenter's blocks, writes the cards of the last sentence, lays a quiet music bed under the film ("music" in `film.json`) and writes the orders for their clips. Read its table; a line "LOOK" says what to change.

**6. The presenter's clips** (the card costs money). At the same time as step 7: a grey figure stands in the film until they come.

```bash
npm run news -- order 2026-01-31/robotwashen 2026-01-31/robotwashte news/work/orders-1     # free: pieces, minutes, dollars
npm run news -- cloud clips news/work/orders-1                                             # free: the plan
npm run news -- cloud clips news/work/orders-1 --go                                        # SPENDS
npm run news -- take news/work/orders-1-clips 2026-01-31/robotwashen 2026-01-31/robotwashte
npm run news -- lay w1 2026-01-31/robotwashen:robot-washes-dishes:en 2026-01-31/robotwashte:robot-washes-dishes:te
npm run news -- look w1 robot-washes-dishes en
```

`begin` printed the names of the works (the first letters of the film and the language). With a card of your own, or one rented by hand, `gpu/start.sh` takes the place of the `cloud` lines: [presenter/README.md](presenter/README.md). `lay` needs a `plan` of the film (step 7), and once more when it says "no plan yet". **No face yet:** `npm run news -- figure robot-washes-dishes en`, after the first `plan` without a PROBLEM (before that the plan has no presenter to draw); after every change that moves a cut, once more. It never draws over a real clip.

**7. Direct it** (free; most of the work). Write the `shots` of every scene into `news/work/w1/data/robot-washes-dishes/film.json`, one line for each picture:

```json
{"id": "lift", "at": "@start", "use": "clip", "plate": "robot-washes-dishes.03-robot-a", "about": "the robot lifts a plate",
 "crop": {"box": [640, 0, 608, 1080]}, "title": {"en": "400 PLATES", "te": "400 PLATES"},
 "do": [{"at": "plate", "act": "ring", "box": [900, 420, 240, 240]}]},
{"id": "rinse", "at": "rinse", "use": "clip", "plate": "robot-washes-dishes.03-robot-b", "about": "the hand under the water, near",
 "crop": {"box": [700, 0, 608, 1080]}}
```

"From the beginning of the scene show this piece of real video, and at the word behind the marker `{plate}` draw a ring round that box. At `{rinse}` show the next piece." The `crop` is the upright part of a wide video of 1920 x 1080 that fills the screen.

- **`at`**: the first shot of every scene is `"@start"`, every other one a marker of the same scene. `plate` and `rinse` stand for markers of your text. Markers can still be added: after `begin` write them into the `narration` in `film.json`, in every language, not into `story.json`.
- **`plate`**: the name of the film, a dot, the `id` of the piece in `material.json`.
- **`box`**: `[left, top, width, height]` in px of the piece itself, as large as it is after `bring` (`bring` prints it).
- **`id`**: a name of its own for every shot. The effects of step 8 find their shots by it.
- **Every picture fills its place** ([RULES.md](RULES.md), section 21): the whole screen, or the upper 60 percent of it above the presenter, where the box is a little higher than wide (about 960 x 1080 of a video of 1920 x 1080). Without a `crop` the middle of a wide picture is taken; `plan` names these: look, and give the box. A piece that is too small is refused.
- **The way back to the beginning**: behind the cards of the last sentence, which `begin` wrote, comes one more shot, the first video of the film again. `npm run news -- last robot-washes-dishes` makes it from your first shot and sets it so that its last picture leads into picture 0; give it again when the first shot has changed. It needs room: let the first shot of the film begin about 1.5 seconds into its piece (`"from": 1.5`).
- **Slow** ([RULES.md](RULES.md), section 5): one place and one event for a sentence, a picture 2.5 to 5 seconds, about 24 places in a film of 78 seconds, never two pages one after the other.
- **Music**: `begin` wrote `"music": {"bpm": 100, "level": -20, "parts": [...]}` at the top of `film.json`: `news` for the story, `soft` for the last sentence. [example/film.json](example/film.json) has another one.

The manual is [kit/KIT.md](kit/KIT.md); the example film shows a whole one in twenty lines.

```bash
npm run news -- bring robot-washes-dishes            # the pieces of material.json, with labels and sources
npm run news -- maps robot-washes-dishes             # only when a map is in it: free satellite pictures
npm run news -- plan robot-washes-dishes             # says in plain words what is wrong
npm run news -- stills robot-washes-dishes en all    # LOOK at every sheet
npm run news -- check robot-washes-dishes en         # measures the pictures: "all clear"
npm run news -- subtitles robot-washes-dishes en     # before drawing: captions and spoken words are the same
```

**8. The effects** (free; they need a film that is finished with ordinary cuts). Letters behind a head, flights, light on a word, over the real pictures of your story: 45 to 60 seconds of the film, the opening first, every movement slow. For a first film you may leave this step out.

```bash
npm run news -- vfx example                          # once: what an effect looks like, from pictures the program draws itself
npm run news -- vfx cuts robot-washes-dishes         # freezes the cuts: from now on no shot moves
npm run news -- vfx mattes robot-washes-dishes 03-robot-a   # cuts a person out: letters can stand behind them
npm run news -- vfx times robot-washes-dishes hook   # every word with its picture in the shot
npm run news -- vfx test robot-washes-dishes hook en 0,12,40     # judge here; a changed program makes all drawn pictures old
npm run news -- vfx draw robot-washes-dishes hook en
npm run news -- vfx keep robot-washes-dishes hook en 40-60       # after a small change: draw paints only these again
npm run news -- vfx lay robot-washes-dishes          # the finished pieces take the place of their shots
npm run news -- sounds                               # once for all films: 28 sounds out of free recordings, 67 MB
npm run news -- kit w1 mix robot-washes-dishes en    # does the voice stay on top?
```

Five of the 40 packs of `sounds` are .7z archives: `sudo apt install 7zip` first (a Mac can open them already). Without it 17 of the 28 sounds are made and the other 11 stay calculated.

How a shot is written, what makes it look real and what is never allowed: [vfx/README.md](vfx/README.md) and [RULES.md](RULES.md), section 22. Afterwards `plan`, `stills` and `check` once more. `npm run news -- vfx off robot-washes-dishes` gives the ordinary film back; do that before you change anything in `film.json`, then `lay` again.

**Before you draw**, look at all stills for the eleven faults in [RULES.md](RULES.md), section 19. Found now, they cost nothing. A program counts what can be counted (length, real seconds, pictures that stand too short or too long or were seen before, the voice over the effects, the opening, the ending):

```bash
npm run news -- measure robot-washes-dishes en
```

**9. Finish it** (free; in 4K 1 to 3 hours for two minutes of film on 4 cores).

```bash
npm run news -- finish robot-washes-dishes en --hd                # 1080 only: quicker, enough for a first film
npm run news -- finish robot-washes-dishes en --tabs 2            # 4K and a 1080 copy; about 1 GB of memory for each tab
npm run news -- watch robot-washes-dishes en                      # one picture for every caption and every shot, with the words
python3 news/tools/motion.py robot-washes-dishes en               # how calm is it? CALM, or the seconds that move too fast
```

Let somebody look who has never seen it, and grade the film with the ten checks of [RULES.md](RULES.md), section 19: 10 points each, and only 100 is finished. A small change afterwards:

```bash
npm run news -- repair what robot-washes-dishes en                # which pieces the change touches, and the next command
npm run news -- finish robot-washes-dishes en --hd                # a film drawn with --hd: again with --hd, only these pieces
npm run news -- finish robot-washes-dishes en                     # a film in 4K: only these pieces
```

The first time without `--hd` the whole film is drawn in 4K, also when a film in 1080 is there.

**10. Hand it over** (free). Put your posting text and cover into `news/work/days/2026-01-31/robot-washes-dishes/posting/` as `en.md` and `en.jpg`, then:

```bash
npm run news -- deliver robot-washes-dishes en
npm run news -- deliver check 2026-01-31
```

It says MISSING for what it did not find (the text, the cover, a 4K film, a real voice) and delivers the rest. The folder `news/work/finished/2026-01-31/en/` holds the film in 4K and 1080, subtitles, text and cover. **Nothing here posts anything.** Watch the film once with sound, then publish it yourself, with the label for synthetic content switched on.

**The same film for another account:** make a short film with only another last sentence, once, then `npm run news -- other-ending <film> en --ending <that film>`. Everything before the last sentence stays the same, bit for bit.

## Settings

`news/config.json`, a copy of `config.example.json`:

| Field | Meaning |
|---|---|
| `name`, `watermark` | who made the drawings (source line); the small name on every picture |
| `languages` | the first one is the language of your script when it is not English. The kit draws `en` and `te` (Telugu) today |
| `channel`, `accounts` | title, handle and motto for each language; the accounts on the cards of the last sentence, one to three in your order; a name may differ by language |
| `look` | `"B"`, the usual one: the pictures fill the screen. `"A"`: the older look with cards. A film keeps the look in which it was begun |
| `voices` | the ids of your ElevenLabs voices: `"abc..."`, or `{"id": "abc...", "tempo": 1.05}` to play it a little faster |
| `presenter`, `outfits` | the folder of your face in `news/work/presenter/`; the clothes in their order. With `first_day` every day wears the next one, then again from the first; without it always the first |
| `rooms` | the pictures behind the presenter, used in turn: names of photographs of the kit. Your own: `npm run news -- kit w1 photos --add my-room room.jpg` |
| `neverInPictures` | words that must not be readable in any picture, such as the name of another channel; `finish` looks for them |
| `piece_cents` | what a piece costs you on the graphics card, for the sums of `check` and `begin` |
| `folders.work`, `folders.fast` | another place for what is made (it needs room: about 2 GB for a film of two minutes in 4K and one language), and for short-lived files |
| `programs` | your own Python or Chrome instead of the ones that are found |
| `cloud` | [cloud/README.md](cloud/README.md) |

A workshop keeps its own copy of the names (`kit.local.json`). After a change delete that file, or make a new workshop.

## Keys

Keys come from the environment of your terminal. No tool here reads a file with keys, and none belongs in `news/config.json` or in git.

| Variable | For what | Needed |
|---|---|---|
| `ELEVENLABS_API_KEY` | the voice (`record --go`). For `restore_take.py` it also needs the right to read the history | only for a voice |
| `OPENAI_API_KEY` | only `presenter/wardrobe/dress.py`: other clothes by a picture model | hardly ever |
| Azure, Databricks | no key: sign in once with `az login` | only for `cloud` |

```bash
read -rs ELEVENLABS_API_KEY && export ELEVENLABS_API_KEY     # paste it, Enter: it is not shown and not in the history
```

## Your own face and voice

- **Only your own, or those of a person who has agreed in writing to exactly this use.** `face new` asks for the consent and writes it down. Not a famous person, not a colleague "for fun".
- **Say it.** Switch on the label for altered or synthetic content wherever a platform has one (on YouTube: "Altered or synthetic content: Yes") and write it into the text.
- The face says only what you wrote and stand behind.
- Portrait, voice, clips and trained parts stay in `news/work/`. With them anybody can make you say anything: never put them into git or a public storage.

```bash
npm run news -- setup face          # once: more packages (700 MB) and small models (460 MB), free
npm run news -- face new news/work/me.jpg --consent "my own face" --who "A woman with short dark hair" --wear "wearing a grey suit" --pronouns "She her"
```

Put the photograph into `news/work/` first, as here: in any other folder of the repository a `git add .` would publish your face. What a good photograph is, how to rent a card, other clothes, the last sentence, and training the model on your own mouth: [presenter/README.md](presenter/README.md). For the voice, use one of ElevenLabs' or make a clone of your own there, and write its id into `voices`.

## What is not in this repository

| Not here | How you get your own |
|---|---|
| Faces, portraits, voices | your photograph and your voice (above) |
| Finished films, real videos, photographs, posts | you collect them for each story, with their sources |
| The kit's photographs of laptops, phones and servers | only their measures are here; a simple drawing stands in their place. [kit/KIT.md](kit/KIT.md), "Your own photographs" |
| Satellite maps and borders | `maps` fetches them from NASA, EOX, Copernicus, USGS and Natural Earth |
| The recordings behind 28 sounds | `sounds` fetches them from opengameart.org, all in the public domain (CC0); their makers stand in [kit/audio/sounds/CREDITS.md](kit/audio/sounds/CREDITS.md) |
| Models and their weights | the setup programs download them from their makers' pages; their licences stand in [presenter/README.md](presenter/README.md) |
| Keys, accounts, addresses | yours, in the environment and in `news/config.json` |

`news/work/` and `news/config.json` are ignored by git. Keep it that way.

## Teams of agents

Every step can be done by hand. We let teams of agents in Claude Code do the reading, writing, directing and looking, because nobody judges their own work well: [team/README.md](team/README.md). Others make the effects, doubt the film before it is drawn, and grade it when it is finished. The orders are plain text and also work with another assistant. Agents never spend and never post.

## The folders

```
news/news.mjs        the one command            news/kit/         the film kit: draws every picture (KIT.md)
news/README.md       this page                  news/tools/       from the story to the finished film
news/DAY.md          a day with three films     news/presenter/   your own talking face
news/RULES.md        what makes a good video    news/vfx/         effects over the real pictures
news/config.example.json                        news/cloud/       optional: rented computers and cards
                                                news/team/        the orders for teams of agents
                                                news/example/     the film to try

news/work/           everything that is made (never in git)
  days/<date>/<film>/      the story: script, story.json, material/, proof.md, posting/
  voices/<film>/           the recorded voice and the time of every word
  <workshop>/data/<film>/  film.json, the plan, stills, drawn pieces, out/
  <workshop>/vfx/<film>/   the effects: their plan, programs and pieces
  clips/<date>/<work>/     the presenter's clips and what was measured on them
  presenter/<you>/         your portrait, clothes, finished sentences
  sounds/                  the recorded sounds, once fetched
  finished/<date>/<lang>/  what you publish
```

Every program begins with a description: what it does, how it is called, what it needs, and why its numbers are as they are.

## Tests

```bash
npm run news:test                   # kit, tools, presenter, effects, teams: free, no network
npm run news:test -- kit            # one part: kit, tools, presenter, vfx, team
npm run news:test -- cloud          # Linux; some need root, all together about 10 minutes
```

They need no key, no face and no graphics card. On a busy computer a single test can miss its time: run it again by name.

## Limits

Honest and as of the end of December 2026:

- **Linux is where we work.** macOS and Windows through WSL are prepared but were not tried. Drawing on rented computers works only from Linux on x86-64.
- **Languages of the kit: English and Telugu.** Another one needs its font measured and its labels written ([kit/KIT.md](kit/KIT.md), "Setup"). The voice tools also know Hindi.
- **These are cleaned-up copies of the tools we use every day.** The form of 29 December 2026 was run from `new` to `deliver`, in 1080 and in 4K, with a made-up voice and the drawn presenter, on Linux with Python 3.13; what came after it (the whole screen as the usual look with the presenter on its lower 40 percent, the effects and what goes over their edge, the longer pauses, the recorded sounds, the new beginning and ending) was tested in parts. The recording (real ElevenLabs), a real portrait (`face new`, `lay`), the programs on the graphics card, everything in a real Azure or Databricks account, and the teams of agents were not yet run in this form (the teams for the effects, the doubt and the grades are new here), only their older versions or stand-ins. Begin with one short order and watch it.
- The computed face is good, not perfect: 84 percent of the lips that should close did so before our repair, and people see it.
- The training of your own mouth is a recipe with numbers, not a button.
- `check` finds much, not everything. In our films the last faults were found by a stranger who looked.
- RULES.md, sections 7 and 8, says how we work with other people's pictures. It is not legal advice.

## Licences

The code is under the [MIT licence](../LICENSE): you may use, change and pass it on, also to earn money, as long as the licence text stays with it. It does not cover anybody's face, voice or name.

What it uses:

[Remotion](https://www.remotion.dev) draws the films: free for individuals and small companies, larger ones need a paid licence. Fonts: SIL Open Font License. The projects behind the presenter are listed in [presenter/README.md](presenter/README.md), the makers of the maps in [kit/KIT.md](kit/KIT.md), the makers of the recorded sounds (CC0) in [kit/audio/sounds/CREDITS.md](kit/audio/sounds/CREDITS.md). To open five of their packs you need [7-Zip](https://www.7-zip.org) or [py7zr](https://github.com/miurahr/py7zr), both under the LGPL (parts of 7-Zip under BSD licences and the unRAR restriction, which forbids only to build a RAR packer out of them); they are not part of this repository. What the effects can use is listed in [vfx/README.md](vfx/README.md#licences): nothing there is needed under the GPL; the one net that has this licence is only fetched when you ask for it. The signs of YouTube, Instagram and LinkedIn are drawn from simple-icons (CC0) and stay trade marks of these companies: use them only to say where your own account is.
