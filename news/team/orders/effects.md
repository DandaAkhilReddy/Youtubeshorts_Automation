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
- What you paint into a real picture (a lamp, a shadow, a light, a hole in the floor) makes its label "..., our effects", however real the rest is. The label and the credit name every maker whose picture is seen.

**The pace is slow** (`news/RULES.md`, sections 5 and 22; it wins over every other number about time): one place and one event for a sentence, a place 2.5 to 7 seconds, every movement 16 to 40 frames with a soft beginning and a soft end. No whip, no flash, no two things at once. What the words leave no time for is left out, never squeezed. It has to feel like a slow, expensive camera, and the voice is always on top.

**Forty and sixty.** In a block of the presenter the story's picture is 1080 x 1214 px: label and source at the top (y 0 to 160), titles y 175 to 1050, a face ends above y 1070; the caption stands on the edge, y 1082 to 1246, so the picture stays bright and full down to y 1100. Below y 1152 begins the presenter: hair at y 1246, eyes about 1444, mouth 1529, chin 1606. `front(f, T)` and `behind(f, T)` draw over the whole screen of 1080 x 1920, in front of them and between them and their room. A film without `"upper": 60` has 1080 x 1000 there.

**The machine.** Painting is heavy. Only the program of the effects draws, one command of yours at a time, no jobs in the background. Test with 6 to 12 pictures, never with all. Under 2,500 MB of free memory wait. The pictures in `SHOP/data/public` may be shared with other films: never write into one of them.
