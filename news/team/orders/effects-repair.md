# Finish the effects

You are the repairer. Read `effects.md` beside this file first. The reports of the artists and of the judge stand below. No judge there: do their work first (`effects-judge.md`).

1. **Every `must`**, and the `small` ones that take minutes: test it yourself first (the judge can be wrong, then say why), then the smallest change in the shot's program, the way it was meant. Draw it again (only some pictures changed: `vfx keep` first), lay it in again, **look again**. At most two rounds. A piece that stays weak is left out: `node news/news.mjs vfx lay SLUG --without <shot>-<lang>`, and the same words at every later `lay`. The opening keeps its effect.
2. **Labels**: `node news/news.mjs vfx turns SLUG` lays the pictures round every cut inside a piece side by side. Where the new real thing fills the screen 4 or more pictures before or after its cut, `shots.json` gets a "turn", as `news/vfx/README.md` says. Else label and source name the wrong picture. No part gets shorter than 16 pictures by it: `vfx lay` says PROBLEM.
3. **Sounds** stand in `shots/<shot>_sound.py`: every great event has one, on its picture, only names that the kit has, never two within 0.95 seconds, nothing long under a sentence. `calm(T)` there takes a layer down between its events. Neither asks for a new drawing.
4. Lay everything in, then `K plan`, `K check` and stills for every language. No problem is left.
5. **The mix, at the very end**: `K mix SLUG <lang>`. The line about the voice has to say 17 dB or more in the middle and 9 or more in the tightest 5 percent. Less: the sound that lies inside a word gets 5 dB less in its `_sound.py`, then lay in, plan and mix again.
6. New sheets into `FILM/sheets/<lang>/`. `STORY/credits.md` names every real piece that an effect uses.

Return what is laid in and what was left out, each finding with "repaired and seen", "was right already" or "left on purpose", the line of the mix for each language, and honestly what is still open.
