# What everybody who works on a film has to know

Films are data (`film.json`), one engine draws them: the kit. Read its manual `news/kit/KIT.md` completely: the news layouts, the map, real videos, pictures and posts, music, "what stands on screen". Read `news/RULES.md` completely.

**The papers of the story** in `STORY`: `story.json` (the spoken words), `PICTURES.md` (the plan of pictures, made with estimated times: the blocks in `film.json` count), `faces.json`, `VERDICT.md`, `proof.md`, `material.json` and `material/`, `places.json`, `own-pictures.json`, `own/` (pictures of ours, if there are any).
**The film** in `FILM`: `film.json`, for each language `words.json`, `plan.json`, `early-moments.json`. If `FILM/MAIN.md` is there: wishes of the person, they come first. Look again before you finish.

## The look

- A wide video, a page, a post: a large card on its dark, blurred ground. An upright video, a photograph, the satellite map: the whole screen.
- A small true label, under it the title, where it helps with a small note, and the source line.
- Captions with the spoken word marked (the kit writes them). The marker pen under the words of a page, the ring round the thing that is meant.
- The flight over the real map from the round Earth down to the place, the country lit up with its border, pin with a card, scale.
- "Our drawing" pictures and animations on dark blue, big and simple, moving with the spoken words.
- The presenter below with a picture above, sometimes alone with a big line, sometimes in front of the map.

MODELS in your values, if there are any, are finished films of this show: open their sheets first. Yours has to look as if the same hand had made it. What is new in every film is the story, not the look: nobody invents another layout, title, caption or kind of drawing in the middle of a day.

## What is fixed

- **The voice is recorded and paid.** The spoken words cannot change. Markers may be added.
- **The presenter's blocks S1, S2, ...** are in `film.json` as moments: `id`, `from`, `to` and the markers they name never change, because the clips are made for exactly these cuts and paid. A grey figure stands there until the clips come: no fault. Do not judge lips.
- You choose the style of a block, the clip is the same:
  - `"style": "split"`, the usual one. **Above the presenter only the middle of an upright picture is seen**: of a piece of 1080 x 1920 about the rows 425 to 1330, and label, title and source lie over the first 375 of these. So what matters has to be in the rows 800 to 1330. `check` often says nothing about it. Move the picture down with `"crop": {"box": [x, y, w, h]}`, or make the piece a second time, lower and more compact.
  - `"style": "alone"` with `"big"`: one whole spoken sentence, word for word, in one or two rows; only a block of at most 4.5 seconds in every language; once or twice in a film.
  - the layer (take `style` and `room` away): in front of the map, the Earth or a full picture. What matters stands above the head, y 1060.
- **A shot begins wherever a block begins and wherever one ends**, in every language. These shots are never `optional` and stand at least 1.4 seconds; else the plan drops one or moves the cut, and the clip is too short there. After every plan compare with `FILM/<lang>/early-moments.json`: each block begins 12 frames after its `from` (these 12 are never seen: the model blinks there) and ends 0 to 3 frames before its `to`.

## How to work

- `film.json` has `"version": 2`, `"format": "news"`, `"share": 40`. It is written by **one program**, `FILM/tools/build.py`: every shot, label and number stands in it, so that a small repair is one line. The program begins from `film.begun.json`, a copy of the first `film.json` made once, and can run again and again.
- Real pieces: `PY news/kit/real/import.py STORY [ids ...] --film <slug> --data SHOP/data`. One item with its own `from` and `seconds` for each stretch you use; write a missing one into `material.json`. The px of a crop, ring and marker in a shot are those of the imported piece, which the program prints. "Enlarged too much": look for a larger copy first.
- Maps: `PY news/kit/maps/fetch.py SHOP/data <slug>`.
- `K plan <slug> <lang>` (a second), `K stills <slug> <lang> <shot, scene or frames>`, `K check <slug> <lang>` (`--only <shots>` for a small change), `K host <slug> <lang>`. One kit command at a time. Never a full render.
- Write only in `FILM`, `SHOP/data/public/{maps,real}/<slug>` and `STORY`. Maps of one film under 80 MB, real pieces under 250 MB.
- The line `real: N percent` of the plan: the goal is 90, under 75 is a problem.
