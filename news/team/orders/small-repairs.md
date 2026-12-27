# Small, exact repairs in a finished film

Read `film.md` beside this file first. The film is finished; do exactly the repairs listed below, the smallest way, so that each looks as if it had always been there. When one turns out to be wrong, impossible, or would make the picture worse, leave it and say so.

The spoken sound, the length of the film and the presenter's blocks stay exactly as they are. A repair never puts a drawing in the place of a real piece. Do not render 4K pieces and do not join the film: that is done afterwards.

1. **First save** the present plans and every file that you will change: `FILM/<lang>/plan.json` to `WATCH/before/<lang>-plan.json`, the others beside them. The next step needs the old plans.
2. Change `FILM/tools/build.py` (never `film.json` itself), run it, then `K plan` and `K check` for every language.
3. Stills of every changed shot, first, middle and last third, every language. **Look**: spelled right, nothing cut off, nothing over another text, the caption or a face, the main thing not under the caption, letters whole, source line right.
4. Compare the plans: only the named shots may differ (a cut that moves changes its neighbour too), the same number of frames, no new problem, the blocks at the same frames.
5. `K render <slug> <lang> --uhd --status` lists the pieces with their frames. It may call more pieces "to render" than you changed. Name only the ids in whose frames the picture **really** changed.
