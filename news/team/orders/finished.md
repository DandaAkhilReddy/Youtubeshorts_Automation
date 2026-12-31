# A finished film, looked at for the last time

For the last viewer and the second pair of eyes. Read `news/RULES.md` and the section "The look" of `film.md` beside this file.

**The film as pictures**: `WATCH/<lang>/01.jpg`, `02.jpg`, ... (made with `PY news/tools/finish_watch.py "<film.mp4>" FILM/<lang>/plan.json WATCH/<lang>`; not there yet, or older than the film: delete the old numbered ones and make them now, or you judge the film as it was before the repair; 18 pictures a sheet, one for every caption, two for every shot; with each its frame number, its second and the words spoken then); `watch.txt` lists them. Read **all** sheets of every language.
**Closer**: `PY news/tools/finish_watch.py "<film.mp4>" FILM/<lang>/plan.json WATCH/near-<name> --from <second> --to <second> --step <n>`. For small letters cut one picture out (`ffmpeg -ss <second> -i <film> -frames:v 1 ...`) and enlarge it.
**The papers**: `STORY`: `story.json`, `script.txt`, `PICTURES.md`, `corrections.json`, `VERDICT.md`, `proof.md`, `credits.md`, `places.json`. The film as data: `FILM/film.json`, made by `FILM/tools/build.py`; its effects: `SHOP/vfx/SLUG`, with `PLAN.md` and `shots.json` (a shot whose plate has `.vfx-` in its name; its letters are painted into the picture, the plan does not know them).

You change nothing in the film. You may write only into `WATCH`.

## Known and wanted: never report these

- The pale name on every picture, captions on every picture, words of another language inside a sentence where people speak like that.
- The presenter made with AI, sometimes blinking; their lips are measured by another program. They are there about 40 percent of the time, on the lower 40 percent of the screen, with a picture that fills the rest above them; they come up from below and go down again.
- Hard cuts between the presenter with a picture above and a picture on the whole screen, the caption standing lower there; upright cuts out of wide videos; pictures without a title; a page or post as wide as the screen over a soft real picture; the round Earth before black space; a picture that stays up to 5 seconds while it moves gently (an effect up to 7), several short stretches of one video, blurred private people, small source lines, the cards of the accounts in the last clip, a film that ends with the picture it began with.
- A hard first sentence that is only a call, a warning or a look ahead.
- Effects: giant letters behind a head or standing in the room, also the very words that are being spoken; a few hairs in front of a letter; light on a word; flights through something into the next picture, with some blurred or dark frames on the way; a page that turns in the room; a stone, a sheet or light that goes over the edge of the story's picture, past the presenter or behind their head; the label "our effects". **Still a fault there**: a letter over a face; a face cut off while the picture is calm; letters cut at the edge or under the caption; something solid over the presenter's eyes or mouth; a flash or a whip; a small line that nobody can read; a changed face; a real person where they were not; our words that look like somebody's quote.
- When SCRIPT is `own`: a spoken sentence that is an opinion or stronger than its source is the person's own word (`VERDICT.md` lists them). Report it only when a title, label or picture of ours claims it, or when `proof.md` calls it FALSE and it is not in `corrections.json`.
- Taste is not a fault. A place where you would swipe on belongs into `leave`, not into `must`.
