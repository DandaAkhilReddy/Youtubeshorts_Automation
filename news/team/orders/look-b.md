# LOOK B: the full-screen look

Only when your values say `LOOK: B`. This page goes before every other sentence about the look in `film.md`, `cut.md` and `RULES.md`; everything else (truth, 90 percent real, words, blocks, maps, sources, lips) stays. A film is finished in the look in which it was begun. The kit's manual has a section "Look B" and an example, `news/kit/examples/reel-film.json`.

- `film.json` has `"form": "reel"` beside `"share": 40`. `whole.py` gets `--look B`.
- **Two layouts take turns with hard cuts.** SPLIT, the blocks S1, S2, ... (about 40 percent): the presenter below, a quick picture above as wide as the screen, the caption on the seam. FULL, all the rest: no presenter, the picture fills the whole screen from edge to edge, voice and captions go on.
- Never the presenter alone, no big line, never in front of a picture. Every block stays `"style": "split"`.
- **In FULL a picture is cut upright**, so that the thing itself stands large above the caption (above y 1200), no head cut off: `"crop": {"box": [x, 0, 608, 1080]}` of a video of 1920 x 1080, `[x, 0, 405, 720]` of a clean one of 1280 x 720, about 1233 x 2192 of a large photograph. Without a box only the middle is seen. A piece that is used in both layouts needs two boxes.
- So look on purpose for upright videos, photographs of 2000 px height and videos of 1080 lines in which the thing stays in an upright third. Two thirds of the pieces have to be good for the whole screen. What cannot fill it (a page, a wide scene, a small clip) belongs above the presenter. A wide strip over a soft copy of itself only for a small clip that is the only proof, never two in a row.
- The map goes over the whole height, 3 to 7 seconds, in steps.
- Titles: 1 to 4 large words that add something, never what is being spoken; many pictures have none, and no note under them.
- Beside the map flight one or two short animated moments of ours, 2 to 5 seconds, that fill the screen; what matters in them between y 400 and 1200.
- The first picture after the presenter is large and strong. A full-screen stretch never feels empty: something in it moves by itself.
- No picture goes on over a change of layout, except the same video cut anew for the other place.
