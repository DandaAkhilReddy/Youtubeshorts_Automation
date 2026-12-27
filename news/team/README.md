# The teams

Orders for teams of AI agents that do the work around a film: find the story, prove it, write it, direct it, look at it with fresh eyes. You do not need them to make a film: every step can be done by hand with `news/DAY.md`. But this is how we work every day, and most of our quality comes from here.

```
news/team/*.js          the teams: who works when, and what each one hands on
news/team/orders/*.md   the orders: what each member does. Read and change these
news/team/print.mjs     prints the messages of a team, for any other assistant, without starting anything
news/RULES.md           what makes a good video; every member reads it
```

## The four ideas behind them

1. **Nobody judges their own work.** The writer is followed by a judge, the director by a reviewer who may change nothing, the last viewer by somebody who tries to prove them wrong. Many reported faults are misreadings of a small picture.
2. **Fresh eyes.** The last viewer has never seen the story. They read its papers only after they have watched.
3. **First refute, then prove.** The checker begins with the claims that are most likely wrong.
4. **Agents never spend and never post.** They stop at texts, data and still pictures. You record, you order the graphics card, you publish.

## Start a team in Claude Code

The files are scripts for the Workflow tool of Claude Code. In a session in this repository, ask for it in words:

> Run the workflow news/team/story.js with these arguments: { ... }

Claude Code calls `Workflow({scriptPath: "<home>/news/team/story.js", args: { ... }})`. `home` is always the absolute path of this repository. A run that broke off is continued with `resumeFromRunId`; finished members are not paid again.

They use your Claude plan or API credits: tokens are the only cost. The numbers below are from our own runs in December 2026, with the older form of the same orders; take them as a size, not as a promise.

| Team | Members | Time | Tokens, about |
|---|---|---|---|
| `choose.js` | 4 finders, 1 editor | not measured | |
| `story.js` | for each story 5 with two languages and your own script, 6 when the team writes it | 70 minutes for three stories | 4.5 million for three |
| `film.js` | 3 for each film | 60 to 105 minutes a film, up to 220 when the machine is busy | 1.1 to 1.6 million a film |
| `package.js` | 2 makers, 1 judge | 3 to 10 minutes for one part | 0.3 to 0.4 million |
| `viewers.js` | 1 or 2 for each film | 2 to 5 minutes | 0.25 to 0.5 million a film |
| `repairs.js` | 1 for each film | 10 to 70 minutes | 0.2 million a film |
| `judges.js` | 4 | under 1 minute | 0.5 million |

Several films can go through a team at the same time (up to three were good on a computer with 4 cores).

## The teams, one after the other

Common arguments: `home` (needed), `work` (only when `folders.work` in `news/config.json` is another folder than `news/work`), `languages` (`["en"]` when left out; the first one is the language of the script; the kit draws `en` and `te` today), `look` (`"B"` for the full-screen look, see `orders/look-b.md`; left out: the usual one).

### 1. `choose.js`: which stories today?

```json
{"home": "/path/to/this/repository", "date": "2026-01-15", "now": "Thu 15 Jan 2026, 08:00 in Los Angeles", "count": 3, "old": ["headlines you had in the last weeks"]}
```

Four finders look in four places (posts, videos, front pages, newspapers of many countries), one editor chooses by numbers. `kinds` replaces the three kinds of stories by yours. Result: `WORK/days/<date>/chosen.json`; its entries fit into `story.js`. **You** decide whether you want them.

### 2. `story.js`: from a story to texts that can be recorded

```json
{"home": "/path/to/this/repository", "date": "2026-01-15", "now": "Thu 15 Jan 2026, 09:00", "languages": ["en", "te"],
 "stories": [
  {"slug": "robot-washes-dishes", "headline": "This Robot Washed 400 Plates", "script": "write",
   "what": "what happened, in three sentences", "sources": ["https://example.com/news"], "x_urls": [], "ask": "is it really without a remote control?"},
  {"slug": "my-own-story", "headline": "...", "script": "own", "beats": "1. the hand closer; 2. the map", "note": "a wish of yours"}
 ]}
```

- `script: "own"`: your finished text lies in `WORK/days/<date>/<slug>/script.txt` first (`news/tools/new_story.py` makes the folder). It stays word for word; only a sentence that is proven false gets the smallest correction, and you are told.
- `script: "write"` (usual): the team writes it, after the facts are proven.
- `ask`: the claims you doubt. `beats`, `media_note`, `x_urls`: pictures and posts that you want to see. `outro` (`{"en": "...", "te": "..."}`): the last sentence of the show, when it is another than the one that `new_story.py draft` makes from your channel's name. `notes` (`{"te": "..."}`): how a language should sound.

Order: checker (with the picture hunter beside them, or first the writer), film writer, one storyteller for each other language, judge. In the folder of the story afterwards: `proof.md`, `material.json` and `material/`, `story.json`, `faces.json`, `PICTURES.md`, `VERDICT.md`. `waits: true` in the result = the story is false or dangerous: read why.

**Before you record**: read the texts yourself, and let a native speaker read every language.

### 3. `film.js`: direct the film

```json
{"home": "/path/to/this/repository", "date": "2026-01-15", "workshop": "w1", "clock": "Thu 15 Jan 10:14", "languages": ["en", "te"], "outfit": "a dark blazer",
 "models": [], "films": [{"slug": "robot-washes-dishes", "title": "This Robot Washed 400 Plates", "note": ""}]}
```

The voice is recorded and `film.json` is begun, with the presenter's blocks in it (`news/DAY.md`). The clips of the presenter may still be on the graphics card: a grey figure stands there. Director, reviewer, repairer. Result: `film.json` with its `tools/build.py`, `SHOTS.md`, `REVIEW.json`, `sheets/`, `credits.md`.

- `models`: folders of finished films whose look you like. The best way to get the same show every day.
- `begin`: `"repair"` finishes a film whose repairs were interrupted and never looked at; `"review"` begins with the reviewer.

### 4. `package.js`: covers and texts for posting

```json
{"home": "/path/to/this/repository", "date": "2026-01-15", "languages": ["en", "te"], "parts": "both", "faces": "/path/to/a/folder/of/finish_cover_faces",
 "films": [{"slug": "robot-washes-dishes", "name": "1 This Robot Washed 400 Plates", "picture": "the robot with the plate"}]}
```

`faces` comes from `news/tools/finish_cover_faces.py`; without it the covers have no face. Result: `en.md`, `en.jpg` ... in `posting/` of each story, where `finish_deliver.py` looks for them, and `WORK/days/<date>/covers-overview.jpg`. The texts need `credits.md`, so order them after `film.js`; covers can come earlier (`parts`).

### 5. `viewers.js`: the last viewers

```json
{"home": "/path/to/this/repository", "today": "15 January 2026", "workshop": "w1", "languages": ["en"], "script": "write",
 "films": [{"slug": "robot-washes-dishes", "name": "1 This Robot Washed 400 Plates", "date": "2026-01-15", "files": {"en": "/absolute/path/of/the/film.mp4"}}]}
```

They look at sheets of pictures made with `news/tools/finish_watch.py` (18 pictures a sheet, with the words spoken then). Make these first, or the viewer makes them:

```bash
bash -c 'source news/tools/where.sh; "$PY" news/tools/finish_watch.py <film.mp4> "$WORK/w1/data/<slug>/en/plan.json" "$WORK/watch/<slug>/en"'
```

Read in the result: `stop` (would the first second stop a thumb?), `leave` (where a tired stranger goes away), `must`, and `proved`: which of the faults are real, with the exact repair. **They see pictures, not sound.** Listen yourself.

### 6. `repairs.js`: small repairs

```json
{"home": "/path/to/this/repository", "workshop": "w1", "languages": ["en"],
 "films": [{"slug": "robot-washes-dishes", "date": "2026-01-15", "todo": ["shot ask.3: the title says 12, the source says 11: change it to 11"]}]}
```

`todo`: the real faults out of `proved`, with their repairs. The result names the pieces whose picture changed. Compare with `python3 news/tools/finish_repair.py what <film> <lang>`; `finish_film.py` then draws only these.

### 7. `judges.js`: a blind test

```json
{"home": "/path/to/this/repository", "about": "lips", "portrait": "/absolute/portrait.png", "sheets": ["/absolute/sheet-1.jpg"], "letters": ["A", "B", "C"],
 "sentence": "Subscribe so you don't miss it.", "sounds": "closed at the b of Subscribe and at the m of miss"}
```

Four fresh judges grade versions of the presenter without knowing how each was made. `about`: `"lips"` (every second mouth of one sentence, with the word heard then) or `"face"` (a row of faces and a row of mouths). The sheets are made by `news/presenter/ending.py sheets` (one sentence) or `news/presenter/training/sheets.py blind` (a whole round), with letters in a mixed order. **Keep the key to yourself**, never in the arguments. When two versions lie close together, look at the faults that the judges name, not at the numbers.

## The same orders by hand, with any other assistant

```bash
node news/team/print.mjs story my-arguments.json          # the messages, one after the other
node news/team/print.mjs story my-arguments.json --full   # the same with all orders and rules in them
```

`my-arguments.json` holds the same arguments as above. Give message 1 to your assistant, put its answer where the next message says `<put here the report of ...>`, and so on. It starts nothing and costs nothing.

- An assistant that can read files and give commands in this repository needs only the short form.
- A chat without files needs `--full`, and you copy its files and give the commands yourself.
- Take a **new conversation for every message**. A reviewer who has just written the film sees no faults.
- The members marked "find", "prove" and "pieces" need access to the web; "review", "watch" and the judges have to be able to look at pictures.

## Change them

Change the orders in `orders/`, not the scripts: they are plain text. When a fault comes twice, write the rule with its reason into `news/RULES.md`: the next team reads it. A workflow script cannot read files itself, which is why the same few lines stand at the top of each one; `print.mjs` shows whether your arguments and orders fit.
