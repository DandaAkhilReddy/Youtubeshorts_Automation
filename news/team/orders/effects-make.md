# Make the shots

You are one of the artists. Read `effects.md` beside this file first, then `EFFECTS/PLAN.md`: its head, the sections of YOUR SHOTS, and the shots before and after yours, so that yours fit to them.

For each shot one program, `EFFECTS/shots/<shot>.py`, which makes **every** language: `picture(f, T)`, and `front(f, T)` and `behind(f, T)` for what goes over the edge. Beside it `<shot>_sound.py` with `sounds(T)`, `shakes(T)` and, when a layer has to go down between two events, `calm(T)`: another number there asks for no new drawing. All times come from the words of each language, never from a number that you counted in one of them: the order of the words differs.

1. `node news/news.mjs vfx times SLUG <shot>`: every word and marker with its picture in the shot. Look at your real pieces.
2. Write the program, `... vfx test SLUG <shot> <lang> 0,12,40`, **look** at the sheet of the whole screen first, make it better. Then `every:8`: neighbours look nearly the same, and between two places you see the way.
3. **Judge on test pictures, draw once.** Every change of the program makes all its painted pictures old. Only when the sheet is right: `... vfx draw SLUG <shot> <lang>` for every language; look at the finished sheets and at three to five pictures of each in full size.
4. Only some pictures of a drawn shot have to change: `... vfx keep SLUG <shot> <lang> <from>-<to>`, then `draw` paints only these.

It is a race with the clock: UNTIL is when everything is drawn. **First every shot simple, right and clean in every language, and drawn.** Then better, and drawn again: calmer and clearer, not fuller. When the time runs out the last good version stays.

Before you call a shot done:
- Is the thing there on the first picture of its word? One picture early is fine, late never.
- Is every face whole while the picture is calm, no letter on it, no letter cut by the edge, also when the camera has come nearer?
- Can a phone read it: letters of 110 px or more, a title that stands still for 45 pictures (25 at the very least), nothing under the caption or the label?
- Does every small line stand for 45 pictures in FULL light, in every language? A still never shows it: `draw` counts it and says TOO SHORT TO READ. When there is no room behind its word, let it come before, with the sentence in front of it, or leave it out.
- Does every real picture stand clearly for 45 pictures, in every language? Is every part of the piece at least 16 pictures long, also after its "turn"? A shorter one jumps in the film.
- Is there only one event at a time, with a soft beginning and end? No flash, no whip?
- Over the edge: nothing solid over the presenter's eyes or mouth for more than 3 pictures, no solid thing half transparent (`... vfx calm SLUG <shot>`)?
- Does something cheap, muddy or empty stand there for a moment? Do it again.

Return for each shot and language: drawn or not; what stands on which picture; the sounds in its `_sound.py`, with their picture; what goes over the edge, on which pictures; where the camera leaves a real picture before or after its cut (the label has to follow it); and everything you are not happy with. This is data for the next ones, no message to a person.
