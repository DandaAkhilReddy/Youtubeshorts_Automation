# What everybody who works on a film has to know

Films are data (`film.json`), one engine draws them: the kit. Read its manual `news/kit/KIT.md` completely: the news layouts, the look with the whole screen, the map, real videos, pictures and posts, music, "what stands on screen". Read `news/RULES.md` completely.

**The papers of the story** in `STORY`: `story.json` (the spoken words), `PICTURES.md` (the plan of pictures, made with estimated times: the blocks in `film.json` count), `faces.json`, `VERDICT.md`, `proof.md`, `material.json` and `material/`, `places.json`, `own-pictures.json`, `own/` (pictures of ours, if there are any).
**The film** in `FILM`: `film.json`, for each language `words.json`, `plan.json`, `early-moments.json`. If `FILM/MAIN.md` is there: wishes of the person, they come first. Look again before you finish.

## The look

The whole screen (`RULES.md`, section 21): `film.json` has `"form": "reel", "upper": 60` beside `"share": 40`, and a film keeps the look in which it was begun. Without `"upper"` the presenter has the lower half (the kit's manual gives those numbers). A film without `"form"` was begun in look A: then `look-a.md` counts. You say so in your report.

- **Split**, the blocks S1, S2, ..., about 40 percent: the presenter on the lower 40 percent of the screen, a picture that fills the whole upper 60 (1080 x 1152), the caption on the edge between them (y 1082 to 1246), not on the picture. **Full**, all the rest: nobody below, the picture fills the screen from edge to edge. The pictures cut hard between the two, the presenter comes up from below and goes down by itself; no picture goes on over the change, except the same video cut anew for the other place.
- **Cut upright**, so that the thing itself stands large above the caption (y 1218), no head cut off: `"crop": {"box": [x, 0, 608, 1080]}` of a video of 1920 x 1080, `[x, 0, 1215, 2160]` of 3840 x 2160, `[x, 0, 405, 720]` of a clean one of 1280 x 720, about 1233 x 2192 of a large photograph. Without a box only the middle is seen, and the plan says so in a note. Look at the first **and** the last picture of the shot. A piece that is used in both layouts needs two boxes: above the presenter one a little higher than wide, with what matters inside [60, 170, 1020, 1070] of the screen.
- **Slow** (section 5): one place and one event for a sentence, a picture 2.5 to 5 seconds, none under 2; about 24 places in a film of 78 seconds. Too many words: leave a picture out, never squeeze it. No flash at a cut.
- Never here: empty space above or below, a card, a strip (one with its `"strip": "<why>"` in the whole film), a title over a face, a head cut off, a blurred enlargement, two pages or posts one after the other, the presenter alone or in front of a picture.
- Titles: 1 to 4 large words that add something; many pictures have none. A small true label and the source in one row at the top.
- Pages and posts as wide as the screen over the soft real picture, at the line that is spoken; the marker pen under the words. The ring round the thing that is meant.
- The flight over the real map over the whole height, 3 to 7 seconds in steps, from the round Earth down to the place, the country lit up with its border, a pin, a scale.
- One or two short animated moments of ours, upright, filling the screen, moving with the spoken words; what matters in them between y 300 and 1205.
- Captions with the spoken word marked (the kit writes them).
- **Effects** (section 22) come after you and replace whole shots: `"plate": "<slug>.vfx-..."`. Whoever changes the film after that takes them out first (`node news/news.mjs vfx off SLUG`) and lays them in again at the end.

MODELS in your values, if there are any, are finished films of this show: open their sheets first. Yours has to look as if the same hand had made it. What is new in every film is the story, not the look: nobody invents another layout, title, caption or kind of drawing in the middle of a day.

## What is fixed

- **The voice is recorded and paid.** The spoken words cannot change. Markers may be added.
- **The presenter's blocks S1, S2, ...** are in `film.json` as moments: `id`, `from`, `to` and the markers they name never change, because the clips are made for exactly these cuts and paid. Every block stays `"style": "split"`. A grey figure stands there until the clips come: no fault. Do not judge lips.
- **A shot begins wherever a block begins and wherever one ends**, in every language. These shots are never `optional` and stand at least 2 seconds; else the plan drops one or moves the cut, and the clip is too short there. After every plan compare with `FILM/<lang>/early-moments.json`: each block begins 12 frames after its `from` (these 12 are never seen: the model blinks there) and ends 0 to 3 frames before its `to`.
- **The last clip** (scene `outro`): its words and its shot with the cards (`"use": "follow"`) are finished; `begin` wrote them. Copy that shot unchanged. Only the loop behind it is yours.

## The ending

- Scene `whatif`: the question in at most 5 words as the title, under it the note "Tell me in the comments", both as long as the question is spoken. The strongest moving real picture that is left, large and close, never a page or a post first. **From here on nothing that the film has shown**, also no other second of the same take.
- Scene `outro`: two shots. The cards, then **the loop**, always the last shot of the film: `{"at": "last", ...}` with the same plate, crop and speed as the very first shot, its label and source, no title. Its `from` is chosen so that its last picture is the one just before the first picture of the film: `first.from - frames x speed / 30`. So the first shot begins about 1.5 seconds into its piece. `python3 news/tools/last_line.py SLUG` makes the cards and this shot, or only sets its `from` right (`--dry`: says what it would do). It writes into `film.json`: carry what it prints into `FILM/tools/build.py`, else the next build brings the old one back.

## How to work

- `film.json` has `"version": 2`, `"format": "news"`, `"form": "reel"`, `"upper": 60`, `"share": 40`. It is written by **one program**, `FILM/tools/build.py`: every shot, label and number stands in it, so that a small repair is one line. The program begins from `film.begun.json`, a copy of the first `film.json` made once, and can run again and again.
- **Every shot has an `id` of its own**, letters and digits, unique in the film ("hook1", "post", "loop"). The effects name their shots by it, so it never changes afterwards.
- Real pieces: `PY news/kit/real/import.py STORY [ids ...] --film <slug> --data SHOP/data`. One item with its own `from` and `seconds` for each stretch you use; write a missing one into `material.json`. The px of a crop, ring and marker in a shot are those of the imported piece, which the program prints. "Enlarged too much": look for a larger copy first, then for another piece.
- Maps: `PY news/kit/maps/fetch.py SHOP/data <slug>`.
- `K plan <slug> <lang>` (a second), `K stills <slug> <lang> <shot, scene or frames>`, `K check <slug> <lang>` (`--only <shots>` for a small change), `K host <slug> <lang>`. One kit command at a time. Never a full render.
- **At most 8 pieces and 20 seconds from one video** of somebody else (the loop is not one of the 8). Count before you add one.
- **No video runs out**: its `from` plus its seconds on the screen times its speed lie inside the piece, in every language.
- Write only in `FILM`, `SHOP/data/public/{maps,real}/<slug>` and `STORY`. Maps of one film under 80 MB, real pieces under 250 MB.
- The line `real: N percent` of the plan: the goal is 90, under 75 is a problem.
