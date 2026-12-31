# The teams

Orders for teams of AI agents that do the work around a film: find the story, prove it, write it, direct it, make its effects, doubt it, grade it with fresh eyes. You do not need them to make a film: every step can be done by hand with `news/DAY.md`. But this is how we work every day, and most of our quality comes from here.

```
news/team/*.js          the teams: who works when, and what each one hands on
news/team/orders/*.md   the orders: what each member does. Read and change these
news/team/print.mjs     prints the messages of a team, for any other assistant, without starting anything
                        (print.test.mjs: does every example of this page still print?)
news/RULES.md           what makes a good video; every member reads it
```

## The five ideas behind them

1. **Nobody judges their own work.** The writer is followed by a judge, the director by a reviewer who may change nothing, the artists of the effects by a judge who has not seen the making, the last viewer by a doubter who tries to prove them wrong. Many reported faults are misreadings of a small picture.
2. **Fresh eyes.** The last viewer has never seen the story. They read its papers only after they have watched.
3. **First refute, then prove.** The checker begins with the claims that are most likely wrong.
4. **A fault is cheapest before the drawing.** So a doubter looks at the stills for the faults that we used to find only in finished films.
5. **Agents never spend and never post.** They stop at texts, data and still pictures. You record, you order the graphics card, you publish.

## Start a team in Claude Code

The files are scripts for the Workflow tool of Claude Code. In a session in this repository, ask for it in words:

> Run the workflow news/team/story.js with these arguments: { ... }

Claude Code calls `Workflow({scriptPath: "<home>/news/team/story.js", args: { ... }})`. `home` is always the absolute path of this repository. A run that broke off is continued with `resumeFromRunId`; finished members are not paid again.

They use your Claude plan or API credits: tokens are the only cost. The numbers below are from our own runs in December 2026, with the older form of the same orders; take them as a size, not as a promise.

| Team | Members | Time | Tokens, about |
|---|---|---|---|
| `choose.js` | 4 finders, 1 editor | not measured | |
| `story.js` | for each story 8 with two languages and your own script, 9 when the team writes it; 3 of them are strangers who only vote | 70 minutes for three stories, then without the vote | 4.5 million for three |
| `film.js` | 3 for each film | 60 to 105 minutes a film, up to 220 when the machine is busy | 1.1 to 1.6 million a film |
| `effects.js` | for each film 1 planner, 3 artists, 1 judge, 1 repairer | 40 to 60 minutes a film in two languages | not counted |
| `still-true.js` | 1 for each story | some minutes | not counted |
| `doubt.js` | 1 for each story | about 3 minutes for three stories, longer when the machine is busy | not counted |
| `package.js` | 2 makers, 1 judge | 3 to 10 minutes for one part | 0.3 to 0.4 million |
| `grade.js` | for each story 1 viewer a language, 1 checker, 1 doubter | about 20 minutes | not counted |
| `viewers.js` | 1 or 2 for each film | 2 to 5 minutes | 0.25 to 0.5 million a film |
| `repairs.js` | 1 for each film | 10 to 70 minutes | 0.2 million a film |
| `last-check.js` | 1 for each story | 10 to 20 minutes | not counted |
| `judges.js` | 4 | under 1 minute | 0.5 million |

Several films can go through a team at the same time (up to three were good on a computer with 4 cores). Not through `effects.js`: painting needs the whole computer, so one film after the other.

**The order in a day:** `choose`, `story`, then you record; `film`, `effects` (with `still-true` and `package` beside it), `doubt`, then the film is drawn; `grade`, `repairs` until the number is 100, `last-check` after a tiny repair. Then you watch.

## The teams, one after the other

Common arguments: `home` (needed), `work` (only when `folders.work` in `news/config.json` is another folder than `news/work`), `languages` (`["en"]` when left out; the first one is the language of the script; the kit draws `en` and `te` today), `look` (`"A"` for a film that was begun in the older look with cards, see `orders/look-a.md`; left out: the whole screen, [RULES.md](../RULES.md), section 21).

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
   "what": "what happened, in three sentences", "sources": ["https://example.com/news"], "x_urls": [], "ask": "is it really without a remote control? does it really belong to her?"},
  {"slug": "my-own-story", "headline": "...", "script": "own", "beats": "1. the hand closer; 2. the map", "note": "a wish of yours"}
 ]}
```

- `script: "own"`: your finished text lies in `WORK/days/<date>/<slug>/script.txt` first (`news/tools/new_story.py` makes the folder). It stays word for word; only this changes, and you are told: a sentence that is proven false gets the smallest correction, a missing opening or what-if question is written, and calls to comment, follow or share are left out.
- `script: "write"` (usual): the team writes it, after the facts are proven.
- `ask`: the claims you doubt. `beats`, `media_note`, `x_urls`: pictures and posts that you want to see. `outro` (`{"en": "...", "te": "..."}`, with its markers): the last sentence of the show, when it is another than the one that `new_story.py draft` makes from your channel's name ("Thank you for subscribing to ...!"). `notes` (`{"te": "..."}`): how a language should sound.

Order: checker (with the picture hunter beside them, or first the writer), film writer, one storyteller for each other language, three strangers, judge. **The strangers** know nothing about the story: they see the first picture, hear eight openings in each language and give points; the judge strikes what is not true and takes the best of the rest. In the folder of the story afterwards: `proof.md`, `material.json` and `material/`, `story.json`, `openings.md`, `faces.json`, `PICTURES.md`, `VERDICT.md`. `waits: true` in the result = the story is false or dangerous: read why.

**Before you record**: read the texts yourself, and let a native speaker read every language.

### 3. `film.js`: direct the film

```json
{"home": "/path/to/this/repository", "date": "2026-01-15", "workshop": "w1", "clock": "Thu 15 Jan 10:14", "languages": ["en", "te"], "outfit": "a dark blazer",
 "models": [], "films": [{"slug": "robot-washes-dishes", "title": "This Robot Washed 400 Plates", "note": ""}]}
```

The voice is recorded and `film.json` is begun, with the presenter's blocks in it (`news/DAY.md`). The clips of the presenter may still be on the graphics card: a grey figure stands there. Director, reviewer, repairer. They make a film with ordinary cuts that is good enough to be shown as it is. Result: `film.json` with its `tools/build.py`, `SHOTS.md` (at its end the moments that deserve an effect), `REVIEW.json`, `sheets/`, `credits.md`.

- `models`: folders of finished films whose look you like. The best way to get the same show every day.
- `begin`: `"repair"` finishes a film whose repairs were interrupted and never looked at; `"review"` begins with the reviewer.

### 4. `effects.js`: the effects of one film

```json
{"home": "/path/to/this/repository", "date": "2026-01-15", "workshop": "w1", "slug": "robot-washes-dishes", "title": "This Robot Washed 400 Plates",
 "now": "Thu 15 Jan 2026, 12:00", "until": "12:50", "languages": ["en", "te"], "artists": 3}
```

The film with ordinary cuts is final (`plan` and `check` without a problem): a cut that moves later makes its effect wrong. A planner freezes the cuts and chooses the shots (45 to 60 seconds of the film: the opening, the real post, four to six key moments, the question, the loop); each artist makes a group of shots in every language; a judge who has not seen the making looks at them in the film; a repairer finishes them with their sounds and measures whether the voice stays on top. The pace is slow: one place and one event for a sentence. All on your own computer, free; how the effects are made stands in [vfx/README.md](../vfx/README.md).

- `until`: when everything has to be drawn. The artists make every shot simple and right first, then better.
- `artists`: 1 to 4. Three share a computer with 4 cores; the program of the effects lets them wait for each other.
- `groups` (`[["hook", "loop"], ["post", "number"]]`): the plan is there already, only make these.
- `note`: a wish of yours. Little time: "only the opening, the real post, the question and the loop", with two artists.

Result: `WORK/<workshop>/vfx/<slug>/` with `PLAN.md`, `shots.json`, the programs and the finished pieces, laid into the film. `left_out` names what was not good enough: the ordinary cut is there. Look yourself, then `doubt.js`.

### 5. `still-true.js`: has anything happened since the recording?

```json
{"home": "/path/to/this/repository", "today": "15 January 2026", "workshop": "w1", "languages": ["en", "te"],
 "films": [{"slug": "robot-washes-dishes", "name": "1 This Robot Washed 400 Plates", "date": "2026-01-15"}]}
```

Start it while the effects are being made. A checker searches for news about the story and for the answer of the other side of every quarrel, and writes `fresh.md` into the folder of the story: `nothing new`, `small change` (with the exact label for the picture), or `the voice is false now`: then the film is not published as it is. `grade.js` does the same once more at the end.

### 6. `doubt.js`: the doubter before the drawing

The same arguments as `still-true.js`; `note` in a film names what is known and decided.

The effects are laid in, `plan` and `check` have no problem, and `kit w1 stills <film> <lang> all --three` has drawn the pictures. One fresh doubter for each story goes through the ten checks and the eleven faults of [RULES.md](../RULES.md), section 19. Result: `faults`, the heaviest first, each with its proof and the smallest repair. Repair, look again, then draw.

### 7. `package.js`: covers and texts for posting

```json
{"home": "/path/to/this/repository", "date": "2026-01-15", "languages": ["en", "te"], "parts": "both", "faces": "/path/to/a/folder/of/finish_cover_faces",
 "films": [{"slug": "robot-washes-dishes", "name": "1 This Robot Washed 400 Plates", "picture": "Ada Example, the robot with a plate behind her"}]}
```

`faces` comes from `news/tools/finish_cover_faces.py`; without it the covers have no presenter. `picture`: who or what stands large on the cover; left out: the famous face, or the thing in its place, that `PICTURES.md` names. Result: `en.md`, `en.jpg` ... in `posting/` of each story, where `finish_deliver.py` looks for them, and `WORK/days/<date>/covers-overview.jpg`. The texts need `credits.md`, so order them after `film.js`, beside the effects; covers can come earlier (`parts`).

### 8. `grade.js`: the ten checks

```json
{"home": "/path/to/this/repository", "today": "15 January 2026", "workshop": "w1", "languages": ["en", "te"],
 "films": [{"slug": "robot-washes-dishes", "name": "1 This Robot Washed 400 Plates", "date": "2026-01-15",
            "files": {"en": "/absolute/path/of/the/film.mp4", "te": "/absolute/path/of/the/other.mp4"}}]}
```

The film is finished, its sheets are made (see `viewers.js`), cover and texts are there. A new viewer for every language grades it after the ten checks of [RULES.md](../RULES.md), section 19, 10 points each; a checker looks for news; then a doubter tests every pass and every fault. **The doubter's number counts** (`score`). `failed` names each check that is not passed, with the smallest repair and what it needs; `publish: false` = check 3 failed, or a rule about sources or private people is broken.

- `script`: `"own"` when the text was yours and had to be spoken word for word (here, in `viewers.js` and in `last-check.js`; for one film alone inside its entry): an opinion in it is no fault then.
- One language alone, as soon as that film is ready: `"languages": ["en"]` in the film.
- Only 100 is finished. Under it: `repairs.js` with what failed, draw the changed pieces, make the sheets again (the command in `viewers.js` below), then `grade.js` **anew**. Never write into the arguments that there was an earlier number. At most three rounds; then you decide.
- `score` is a sentence instead of a number: the doubter did not come. Start it again; that is no round.

### 9. `viewers.js`: the quick look for faults, without a number

```json
{"home": "/path/to/this/repository", "today": "15 January 2026", "workshop": "w1", "languages": ["en"], "script": "write",
 "films": [{"slug": "robot-washes-dishes", "name": "1 This Robot Washed 400 Plates", "date": "2026-01-15", "files": {"en": "/absolute/path/of/the/film.mp4"}}]}
```

A stranger who scrolls and hunts for faults, and a second pair of eyes that tries to prove each one wrong. Enough for a first film, or when you want no number. They look at sheets of pictures made with `news/tools/finish_watch.py` (18 pictures a sheet, with the words spoken then). Make these first, or the viewer makes them:

```bash
bash -c 'source news/tools/where.sh; "$PY" news/tools/finish_watch.py <film.mp4> "$WORK/w1/data/<slug>/en/plan.json" "$WORK/watch/<slug>/en"'
```

Read in the result: `stop` (would the first second stop a thumb?), `leave` (where a tired stranger goes away), `must`, and `proved`: which of the faults are real, with the exact repair. **They see pictures, not sound.** Listen yourself.

### 10. `repairs.js`: small repairs

```json
{"home": "/path/to/this/repository", "workshop": "w1", "languages": ["en"],
 "films": [{"slug": "robot-washes-dishes", "date": "2026-01-15", "todo": ["shot ask.3: the title says 12, the source says 11: change it to 11"]}]}
```

`todo`: the real faults out of `proved`, `failed` or `faults`, with their repairs. The result names the pieces whose picture changed. Compare with `python3 news/tools/finish_repair.py what <film> <lang>`; `finish_film.py` then draws only these.

### 11. `last-check.js`: after a tiny repair

```json
{"home": "/path/to/this/repository", "today": "15 January 2026", "workshop": "w1", "languages": ["en"],
 "films": [{"slug": "robot-washes-dishes", "name": "1 This Robot Washed 400 Plates", "date": "2026-01-15", "files": {"en": "/absolute/path/of/the/film.mp4"},
            "before": "90: check 9, the note under the title at 0:31 was cut at the right edge", "repaired": "shot rinse.2, 30.8 to 32.4 s: the note is shorter, one piece drawn again"}]}
```

One title, one crop, one label was changed and nothing else: a whole new round would be too much. One new doubter gets the old faults word for word, looks at the changed place in the finished film, once through all sheets, and gives the number. Anything larger: `grade.js`.

### 12. `judges.js`: a blind test

```json
{"home": "/path/to/this/repository", "about": "lips", "portrait": "/absolute/portrait.png", "sheets": ["/absolute/sheet-1.jpg"], "letters": ["A", "B", "C"],
 "sentence": "Thank you for subscribing to Your Channel!", "sounds": "closed at the b of subscribing"}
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
- The members marked "find", "prove", "pieces", "still true" and "doubt" need access to the web; everybody who reviews, watches, grades or judges has to be able to look at pictures, and the artists of the effects to give commands.

## Change them

Change the orders in `orders/`, not the scripts: they are plain text. When a fault comes twice, write the rule with its reason into `news/RULES.md`: the next team reads it. A workflow script cannot read files itself, which is why the same few lines stand at the top of each one; `print.mjs` shows whether your arguments and orders fit.
