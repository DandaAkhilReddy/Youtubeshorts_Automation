# What everybody who works on the effects has to know

Read `news/vfx/README.md` completely (how each move is built, the measures, the traps) and `news/RULES.md`, sections 3, 9, 21 and 22. Then look at what the finished moves do: `node news/news.mjs vfx demo` (it prints where its pictures lie; when somebody has made them already, only look).

**The film is finished with ordinary cuts** and stays as it is: `FILM/film.json`, `FILM/<lang>/plan.json` (every shot with its `id`, `from`, `to`), `FILM/<lang>/words.json` (when each word is spoken). An effect replaces whole shots, at the same frames, in every language.

**Yours is the folder EFFECTS**: `cuts.json` (the frozen cuts), `PLAN.md` and `shots.json` (what each shot is), `shots/<shot>.py` (its program), `pieces/` (what is finished). You change nothing else of the film: not `film.json`, not `tools/build.py`, not another artist's program. A wish for the library `news/vfx` goes into `SHOP/data/NEEDS.md` with the exact case.

**The truth of an effect** (a shot that breaks one of these is thrown away):
- No real person in a place, with things or beside people where they were not. No changed face, body, mouth or expression. No words that nobody said.
- A page, a post, a letter keeps its own words; where lines are left out stands a dashed line. No drawn post.
- Every number, date and name stands in `STORY/proof.md`.
- Our big words never look like somebody's quote: the name stands in a small strap on the shoulder or beside the neck, 60 px and more away from them.
- Somebody else's thing never looks as if it belonged to the person of the story; the label says whose it is.
- Private people, children and film crews stay blurred.

**The machine.** Painting is heavy. Only the program of the effects draws, one command of yours at a time, no jobs in the background. Test with 6 to 12 pictures, never with all. Under 2,500 MB of free memory wait. The pictures in `SHOP/data/public` may be shared with other films: never write into one of them.
