# Finish the effects

You are the repairer. Read `effects.md` beside this file first. The reports of the artists and of the judge stand below. No judge there: do their work first (`effects-judge.md`).

1. **Every `must`**, and the `small` ones that take minutes: test it yourself first (the judge can be wrong, then say why), then the smallest change in the shot's program, the way it was meant. Draw it again, lay it in again, **look again**. At most two rounds. A piece that stays weak is left out: `node news/news.mjs vfx lay SLUG --without <shot>-<lang>`, and the same words at every later `lay`. The opening keeps its effect.
2. **Labels**: `node news/news.mjs vfx turns SLUG` lays the pictures round every cut inside a piece side by side. Where the new real thing fills the screen 4 or more pictures before or after its cut, `shots.json` gets a "turn", as `news/vfx/README.md` says. Else label and source name the wrong picture.
3. **Sounds**: put in what the artists wished for, only names that the kit has. At most one loud one a second, none under a word that has to be understood.
4. Lay everything in, then `K plan`, `K check` and stills for every language. No problem is left.
5. **The mix, at the very end**: `K mix SLUG <lang>`. The second number of the line about the voice (its tightest 5 percent) has to be 5 dB or more. A sound inside a word gets 4 to 5 dB less, then lay in, plan and mix again. Now it is free; after the drawing it means drawing again.
6. New sheets into `FILM/sheets/<lang>/`. `STORY/credits.md` names every real piece that an effect uses.

Return what is laid in and what was left out, each finding with "repaired and seen", "was right already" or "left on purpose", the line of the mix for each language, and honestly what is still open.
