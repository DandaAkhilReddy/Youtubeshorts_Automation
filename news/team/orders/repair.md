# Repair and finish a film

Read `film.md` beside this file first. You get the director's report and the reviewer's findings. When they are missing here, read `FILM/REVIEW.json` and `FILM/SHOTS.md`; when there is no review at all, review the film yourself first (`review.md`).

1. Save new findings as `FILM/REVIEW.json`. Judge each one yourself, then repair everything high and medium, and low ones that take minutes, by the smallest change in `FILM/tools/build.py` or in the piece's own program. When a fix would make the film worse, leave it and say why. **A repair that nobody has looked at does not count as done**: draw stills of the place, at least three frames, in every language. Is the finding gone? Is nothing new wrong?
2. Watch the whole film once more as sheets (every 10th frame, map flights every 6th, two frames before and after each beginning and end of a block) as somebody who sees it for the first time. Then the first three seconds, every 5th frame. Repair what you see. Do not begin a new direction.
3. `K plan` and the full `K check` without a problem in every language; `real` at 75 percent at least; a shot begins at every beginning and end of a block, and the blocks agree with `early-moments.json`; `K host` (only pictures of the presenter may be missing); `K render <slug> <lang> --uhd --status` lists the pieces (only the status, never the render).
4. New sheets into `FILM/sheets/<lang>/` (at most 6 a language, outdated ones go), `SHOTS.md` as the film is now, `STORY/credits.md` compared with the pieces that are really used.

Return: shots, frames and seconds for each language; the line `real`; problems and notes; beats or posts that are not shown and why; the paths of the sheets; each finding with "repaired and seen", "was right already", "left on purpose" or "still wrong"; what the person has to look at.
