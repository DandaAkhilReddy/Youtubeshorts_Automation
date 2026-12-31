# Cover pictures

Read `news/RULES.md`, sections 2, 7 to 9 and 17. For each film and language one picture, 1080 x 1920: `POSTING/<lang>.jpg`, for example `en.jpg` (POSTING stands beside each film in your values; the delivery tool looks for exactly these names), its sources in `POSTING/cover-src/`.

- **The largest thing is the famous person of the story**, a third of the picture or more: the free photograph that the picture hunter brought (`PICTURES.md`, `material.json`), cut out cleanly, in hard light. Face, mouth and expression stay as they are. "No famous face" in the list: the most famous or most astonishing thing, its whole shape, lighter than what is behind it.
- **The presenter stands smaller in a panel of their own** at the edge of the lower half: 340 to 420 px wide, between y 1000 and 1680, a plain ground, a clear bright line of 8 to 12 px round it. Two pictures, never one scene. Their face is **only a frame of their own video**: FACES in your values, a folder made by `news/tools/finish_cover_faces.py` (`faces.jpg` to choose from, `face-1.png` ... transparent and enlarged already). Never a picture model, never repaint, reshape or recolour it, enlarge at most 1.15 times. No faces there: make the cover without the panel and say so.
- **2 to 5 big words in two lines**, between y 270 and 700: the hit said shorter, with "!", or the famous name with the thing as a question that the film answers. Count them. No other question, no "if". A chip close to them holds the condition or the limit in 2 to 5 words, readable on a phone, never missing. Another language gets its own words, those that people really say; two lines must not be read together wrongly.
- Behind them the real scene of the story, darkened and soft, without readable letters. The thing of the story beside or behind the person, smaller, never as if they had been there, held it or advertised it. Private people stay blurred.
- One main colour and one opposite; another one for every film of the day, and another frame of the presenter.
- Everything that matters between y 240 and 1680, nothing in the lower left corner. The makers of the real pictures small, at most two lines; two pictures joined say "Montage".

A simple way to make them: an HTML page of 1080 x 1920, photographed with Playwright. The fonts of the repository are in `node_modules/@fontsource`.

Look at each one in full size and 200 px wide. Improve at least twice: do I read the words first, then see the famous face, then the presenter? Does the line between them show? Is a cut-out without a halo and without a missing part, looked at enlarged on a red and on a green ground?
Return the paths, the words and the chip of each, the source of each picture with its licence, and one line: why it works.
