# News videos with a presenter

Everything we use to make our daily news videos: vertical films of 65 to 90 seconds with real videos, photographs, documents and flights over the map above, a talking presenter below, and captions word by word. The same film in several languages.

You bring a true story, a voice and, if you like, your own face. The tools do the rest on your computer. Three steps can cost money (the voice, the graphics card, rented computers), and none of them does anything without `--go`.

```mermaid
flowchart TD
    A["A true story<br/>new, post"] --> B["Script with markers, facts, pictures<br/>draft, news/team/story.js"]
    B --> C{"check<br/>word for word? right length?"}
    C -- "no: change it, free" --> B
    C -- yes --> D["The voice, every language<br/>record --go &nbsp; COSTS: ElevenLabs"]
    D --> E["shop, begin<br/>when is the presenter on the screen?<br/>the orders for their clips"]
    E --> F["Pictures: bring, maps<br/>film.json, one line for each picture<br/>plan, stills, check"]
    E --> G["The presenter's clips<br/>order, take &nbsp; COSTS: a graphics card"]
    G --> H["lay: lips timed, closed, judged<br/>cut out, laid into the film"]
    E -. "no face yet" .-> I["figure: a drawn presenter, free"]
    F --> J["finish<br/>drawn in 4K, joined, checked"]
    H --> J
    I --> J
    J --> K["watch: a stranger looks at every picture<br/>repair: only the changed pieces again"]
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

`setup` says what is missing and how to install it on Linux and macOS. The example is a film of 21 seconds with a split screen, a globe, moving cards, captions, music and a drawn presenter whose mouth follows the words. It took 5 minutes on a computer with 4 cores. It has music but no voice. Then open `news/example/film.json`, change a word or a picture, and call it again: only what changed is drawn.

`npm run news -- help` lists every command in the order of a film. `npm run news -- help <command>` prints the whole description of one.

## What a finished video consists of

| Part | Where it comes from |
|---|---|
| The spoken words | `story.json`: your script, cut into scenes, with a marker like `{robot}` before every sentence. A picture changes at a marker, in every language at the word that means it |
| The voice | recorded once for each language with an ElevenLabs voice; the service also says when each letter is spoken |
| The pictures | about 75 to 90 percent real videos, photographs, posts and pages, each with a true label and its source; flights over real satellite maps; the rest is our own animation |
| The presenter | on the screen for about 40 percent of the time, in blocks of 3.5 to 8.5 seconds. A model makes the clips from one portrait and the voice; our tools then measure and correct the lips, and cut the person out |
| Captions, titles, source lines | drawn by the kit; the word that is spoken is marked |
| Music and sounds | made by the kit's own code, so there is no licence question |
| The last sentence | made once with special care, then used in every film |

All of it is data (`film.json`). One engine, the kit, draws the data picture by picture, so a mistake on one label is repaired by drawing three seconds again.

What makes a good one is in **[RULES.md](RULES.md)**. It is the most valuable file here: every rule was paid for with a film that had to be repaired.

## What you need for which step

| Step | You need | It costs |
|---|---|---|
| Example, script, checks, directing, drawing, finishing | your computer | nothing |
| Trying the whole way without an account | nothing: `record --pretend` makes a trial voice, a murmur with the times of the words | nothing |
| The voice | an [ElevenLabs](https://elevenlabs.io) account with an API key and a voice | 1 credit a letter, on some plans half: 500 to 1,300 for a film of 65 to 90 seconds in one language |
| Your own talking face | a computer with an NVIDIA card of 24 GB or more, yours or rented for some minutes | rented 0.08 to 0.32 dollars a piece of 3 seconds: 1 to 2 dollars for a film of 65 to 90 seconds, second tries included |
| No own face | nothing: `figure` draws a presenter | nothing |
| Drawing 4K faster | your own Azure account, [cloud/README.md](cloud/README.md) | 1 to 1.40 dollars a film, 20 to 30 minutes. On our 4 cores it is 1 to 3 hours and free |
| Teams of agents | [Claude Code](https://claude.com/claude-code), or any assistant by hand | the tokens of your plan, [team/README.md](team/README.md) |

Prices are what we paid in December 2026. A day with everything rented cost about 4 dollars a video, two thirds of it for the clips, and the voice.

## One film, step by step

`w1` is a workshop (a place for the films of a day), `robot-washes-dishes` the film, `2026-01-31` its day. For three films in two languages on one day read **[DAY.md](DAY.md)**.

**0. Your names, once.** Copy the settings and fill in your channel and your voice. Git never sees the copy.

```bash
mkdir -p news/work
cp news/config.example.json news/config.json
npm run news -- doctor
```

**1. The story** (free). A text of 160 to 230 English words (65 to 90 seconds) that you wrote and that is true. A film has to last at least 40 seconds. At its end stand the first three beats of the ending ([RULES.md](RULES.md), section 15); the last sentence is the same in every film.

```bash
npm run news -- new 2026-01-31 robot-washes-dishes --title "This Robot Washed 400 Plates" --script news/work/my-text.txt
```

Keep everything of yours (texts, photographs, videos) in `news/work/`. This repository is public, and that is the folder git never sees.

This makes `news/work/days/2026-01-31/robot-washes-dishes/`. Read `story.json`: move the markers to the words at which the picture should change, and write the other languages with the same markers. Only one language? Take the others out of `languages` in `news/config.json`. Fill in `PICTURES.md` (what is seen at each marker), `proof.md` (where each fact comes from) and `faces.json` (the sentences that need a face; it may stay empty).

**2. Real pictures** (free). Every piece gets its own folder in `material/` with a `credit.json`, and one entry in `material.json`. [team/orders/material.md](team/orders/material.md) shows both. A public post of X makes its folder itself:

```bash
npm run news -- post https://x.com/... news/work/days/2026-01-31/robot-washes-dishes/material 01-first-post
```

It needs the package playwright-core, which `npm install` brings, and the browser that draws the films.

Write `"ground": "own"` into the entry of a wide video or photograph: when it stands alone on the upright screen, the picture itself lies large and soft behind the card. Without it the rest of the screen is empty and dark.

**3. Check before you pay** (free).

```bash
npm run news -- check 2026-01-31/robot-washes-dishes
```

It has to say WORD FOR WORD and RIGHT. It also shows when the presenter will be on the screen and what that costs.

**4. The voice** (SPENDS with `--go`).

```bash
npm run news -- record 2026-01-31/robot-washes-dishes            # free: the price
npm run news -- record 2026-01-31/robot-washes-dishes --go       # records every language, one to three minutes each
```

Do not stop it. **No account yet?** Take a trial voice. It is free, and steps 5 to 9 work with it:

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

`begin` writes `film.json`, finds every word in the sound, chooses the presenter's blocks, lays a quiet music bed under the film ("music" in `film.json`) and writes the orders for their clips. Read its table; a line "LOOK" says what to change.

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
{"at": "@start", "use": "clip", "plate": "robot-washes-dishes.03-robot-a", "about": "the robot lifts a plate",
 "title": {"en": "400 PLATES", "te": "400 PLATES"}, "do": [{"at": "plate", "act": "ring", "box": [900, 420, 240, 240]}]},
{"at": "rinse", "use": "clip", "plate": "robot-washes-dishes.03-robot-b", "about": "the hand under the water, near",
 "crop": {"box": [560, 120, 700, 800]}}
```

"From the beginning of the scene show this piece of real video, and at the word behind the marker `{plate}` draw a ring round that box. At `{rinse}` show the next piece, nearer."

- **`at`**: the first shot of every scene is `"@start"`, every other one a marker of the same scene. `plate` and `rinse` stand for markers of your text. Markers can still be added: after `begin` write them into the `narration` in `film.json`, in every language, not into `story.json`.
- **`plate`**: the name of the film, a dot, the `id` of the piece in `material.json`.
- **`box`**: `[left, top, width, height]` in px of the piece itself, as large as it is after `bring` (`bring` prints it).
- **A wide picture without the presenter** is a card in the middle. `"ground": "own"` (step 2) fills what is round it, a `crop` of about 700 x 800 px makes the card taller, and a picture with 1140 lines or more fills the whole screen with `"fill": true`. `plan` names the ones that stand on empty ground.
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

**8. Finish it** (free; in 4K 1 to 3 hours for two minutes of film on 4 cores).

```bash
npm run news -- finish robot-washes-dishes en --hd                # 1080 only: quicker, enough for a first film
npm run news -- finish robot-washes-dishes en --tabs 2            # 4K and a 1080 copy; about 1 GB of memory for each tab
npm run news -- watch robot-washes-dishes en                      # one picture for every caption and every shot, with the words
```

Let somebody look who has never seen it. A small change afterwards:

```bash
npm run news -- repair what robot-washes-dishes en                # which pieces the change touches, and the next command
npm run news -- finish robot-washes-dishes en --hd                # a film drawn with --hd: again with --hd, only these pieces
npm run news -- finish robot-washes-dishes en                     # a film in 4K: only these pieces
```

The first time without `--hd` the whole film is drawn in 4K, also when a film in 1080 is there.

**9. Hand it over** (free). Put your posting text and cover into `news/work/days/2026-01-31/robot-washes-dishes/posting/` as `en.md` and `en.jpg`, then:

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
| `channel`, `accounts` | title, handle and motto for each language; the names on the "follow" picture of the example |
| `voices` | the ids of your ElevenLabs voices: `"abc..."`, or `{"id": "abc...", "tempo": 1.05}` to play it a little faster |
| `presenter`, `outfits` | the folder of your face in `news/work/presenter/`; the clothes, the usual one first |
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
| Models and their weights | the setup programs download them from their makers' pages; their licences stand in [presenter/README.md](presenter/README.md) |
| Keys, accounts, addresses | yours, in the environment and in `news/config.json` |

`news/work/` and `news/config.json` are ignored by git. Keep it that way.

## Teams of agents

Every step can be done by hand. We let teams of agents in Claude Code do the reading, writing, directing and looking, because nobody judges their own work well: [team/README.md](team/README.md). The orders are plain text and also work with another assistant. Agents never spend and never post.

## The folders

```
news/news.mjs        the one command            news/kit/         the film kit: draws every picture (KIT.md)
news/README.md       this page                  news/tools/       from the story to the finished film
news/DAY.md          a day with three films     news/presenter/   your own talking face
news/RULES.md        what makes a good video    news/cloud/       optional: rented computers and cards
news/config.example.json                        news/team/        the orders for teams of agents
                                                news/example/     the film to try

news/work/           everything that is made (never in git)
  days/<date>/<film>/      the story: script, story.json, material/, proof.md, posting/
  voices/<film>/           the recorded voice and the time of every word
  <workshop>/data/<film>/  film.json, the plan, stills, drawn pieces, out/
  clips/<date>/<work>/     the presenter's clips and what was measured on them
  presenter/<you>/         your portrait, clothes, finished sentences
  finished/<date>/<lang>/  what you publish
```

Every program begins with a description: what it does, how it is called, what it needs, and why its numbers are as they are.

## Tests

```bash
npm run news:test                   # kit, tools and presenter: free, no network
npm run news:test -- kit            # one part: kit, tools, presenter
npm run news:test -- cloud          # Linux; some need root, all together about 10 minutes
```

They need no key, no face and no graphics card. On a busy computer a single test can miss its time: run it again by name.

## Limits

Honest and as of the end of December 2026:

- **Linux is where we work.** macOS and Windows through WSL are prepared but were not tried. Drawing on rented computers works only from Linux on x86-64.
- **Languages of the kit: English and Telugu.** Another one needs its font measured and its labels written ([kit/KIT.md](kit/KIT.md), "Setup"). The voice tools also know Hindi.
- **These are cleaned-up copies of the tools we use every day.** In this form everything from `new` to `deliver` was run from end to end, in 1080 and in 4K, with a made-up voice and the drawn presenter, on Linux with Python 3.13. The recording (real ElevenLabs), a real portrait (`face new`, `lay`), the programs on the graphics card, everything in a real Azure or Databricks account, and the teams of agents were not yet run in this form, only their older versions or stand-ins. Begin with one short order and watch it.
- The computed face is good, not perfect: 84 percent of the lips that should close did so before our repair, and people see it.
- The training of your own mouth is a recipe with numbers, not a button.
- `check` finds much, not everything. In our films the last faults were found by a stranger who looked.
- RULES.md, sections 7 and 8, says how we work with other people's pictures. It is not legal advice.

## Licences

The code is under the [MIT licence](../LICENSE): you may use, change and pass it on, also to earn money, as long as the licence text stays with it. It does not cover anybody's face, voice or name.

What it uses:

[Remotion](https://www.remotion.dev) draws the films: free for individuals and small companies, larger ones need a paid licence. Fonts: SIL Open Font License. The projects behind the presenter are listed in [presenter/README.md](presenter/README.md), the makers of the maps in [kit/KIT.md](kit/KIT.md).
