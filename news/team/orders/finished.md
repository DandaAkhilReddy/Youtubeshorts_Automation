# A finished film, looked at for the last time

For the last viewer and the second pair of eyes. Read `news/RULES.md` and the section "The look" of `film.md` beside this file.

**The film as pictures**: `WATCH/<lang>/01.jpg`, `02.jpg`, ... (made with `PY news/tools/finish_watch.py "<film.mp4>" FILM/<lang>/plan.json WATCH/<lang>`; not there yet: make them now; 18 pictures a sheet, one for every caption, two for every shot; with each its frame number, its second and the words spoken then); `watch.txt` lists them. Read **all** sheets of every language.
**Closer**: `PY news/tools/finish_watch.py "<film.mp4>" FILM/<lang>/plan.json WATCH/near-<name> --from <second> --to <second> --step <n>`. For small letters cut one picture out (`ffmpeg -ss <second> -i <film> -frames:v 1 ...`) and enlarge it.
**The papers**: `STORY`: `story.json`, `script.txt`, `PICTURES.md`, `corrections.json`, `VERDICT.md`, `proof.md`, `credits.md`, `places.json`. The film as data: `FILM/film.json`, made by `FILM/tools/build.py`.

You change nothing in the film. You may write only into `WATCH`.

## Known and wanted: never report these

- The pale name on every picture, captions on every picture, words of another language inside a sentence where people speak like that.
- The presenter made with AI, sometimes blinking; their lips are measured by another program. They are there about 40 percent of the time: below, sometimes alone with a big line (then without a caption for that sentence), sometimes in front of a picture.
- Cards on dark blurred grounds, drawings on dark blue, titles with a small note, a new picture every 1.5 to 3 seconds, several short stretches of one video, blurred private people, small source lines, a film that ends with the picture it began with.
- When SCRIPT is `own`: a spoken sentence that is an opinion or stronger than its source is the person's own word (`VERDICT.md` lists them). Report it only when a title, label or picture of ours claims it, or when `proof.md` calls it FALSE and it is not in `corrections.json`.
- Taste is not a fault. A place where you would swipe on belongs into `leave`, not into `must`.
