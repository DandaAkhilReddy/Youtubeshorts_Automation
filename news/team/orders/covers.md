# Cover pictures

Read `news/RULES.md`, sections 7 to 9 and 17. For each film and language one picture, 1080 x 1920: `POSTING/<lang>.jpg`, for example `en.jpg` (POSTING stands beside each film in your values; the delivery tool looks for exactly these names), its sources in `POSTING/cover-src/`.

- One object, two to four giant words, one face with one honest feeling, strong colours, understood in one second by a stranger. The feeling of these films is surprise: the picture makes one ask "wait, what?".
- **The face is only a frame of the presenter's own video**: FACES in your values, a folder made by `news/tools/finish_cover_faces.py` (`faces.jpg` to choose from, `face-1.png` ... transparent and enlarged already). Never a picture model, never repaint, reshape or recolour it, enlarge at most 1.15 times. Choose the frame whose look fits the story. No faces there: make the cover without a face and say so.
- The object is a real picture of the story, cut out cleanly, beside the person and not in their hands. Private people stay blurred. "Source: ..." small.
- Everything that matters inside the middle 1080 x 1350 and not in the lowest 320 px.
- Another language gets the words that are read fastest there.

A simple way to make them: an HTML page of 1080 x 1920, photographed with Playwright. The fonts of the repository are in `node_modules/@fontsource`.

Make two different ideas for each film, look at them beside each other at 180 px width, keep the stronger one, polish it.
Return the paths, and one line for each: why it works.
