# How a real piece is brought in

For everybody who collects pictures. Rules for sources, licences and private people: `news/RULES.md`, sections 6 to 9.

## Finding

Search and read the web with the tools you have, `curl` (it says that it is curl: never pretend to be somebody's browser), and a browser (Playwright) for pages that need one. When a site refuses a download, leave it: look for the first-hand source. Videos in public posts, on press pages, in the supplements of papers and on news sites can often be had.

**A clean picture of a page:** `node news/kit/real/page.mjs <address> <folder> --pick <css> --high 640` (it also writes `words.json`, the place of every word, for the marker pen).

**A public post of X:** `python3 news/tools/xpost.py <address> STORY/material <nn-name>` makes a folder with `post.json` (who, when, the words), `clip.mp4` (silent, the first 60 seconds) and/or `photo-1.jpg`, `card.png` (the real post as a clean picture), `sheet.jpg` (frames with their seconds), `credit.json` and `cuts.json` (stretches of 2 to 5 seconds). `... xpost.py read <address>` only looks.
- Look at `sheet.jpg` and fill in `shows` of every stretch. Throw out a stretch that shows nothing or has a cut in its middle.
- Write into `what` of `credit.json` what the picture truly shows: the program can only copy the words of the post.
- Media of a quoted or answered post belong to somebody else and get their own folder and credit.
- A post that cannot be opened is reported as that. It is never drawn or invented.

## A piece

A piece stands on the screen for 2.5 to 5 seconds. Several stretches of one video are several pieces when each shows something new: at most 6 seconds in one go, 8 pieces and 20 seconds from one video. Moving pictures come first.

Each source has its own folder `STORY/material/<nn-name>/` with the file and `credit.json` (`what`, `url`, `author`, `date`, `license`, `credit`: all six). Video of 1080 lines, 2160 when the upright part would else be soft; silent, never enlarged. Take only the seconds you need: `ffmpeg -ss <start> -t <seconds> -i "<address>" ...`.

**Look at each piece** (a video as a sheet of frames with their seconds) and write down what is really seen; whether a private person or a child has to be blurred; where a watermark is; and where the piece is good:
- *with the presenter*: above them, 1080 x 1152, a little higher than wide, so the thing that matters has to be large (wide and square videos, faces, two things side by side);
- *alone*: the whole screen: upright videos, large photographs, maps, wide videos whose thing stays inside an upright third. Write down that part, `[x, 0, 608, 1080]` of a video of 1920 x 1080, looked at in its first and last picture.

People of a film crew, helpers and passers-by in a company's film are private people: blur them now, with boxes that follow the head.

Say honestly what a piece is: an older video of the same thing, a rehearsal, a computer picture, somebody's repost.

## The list

Best first, one entry a piece. The kit reads it as it stands and refuses unknown fields.

```json
{"id": "03-robot-a", "kind": "clip", "file": "material/03-robot/clip.mp4", "from": 12.4, "seconds": 4.2,
 "width": 1920, "height": 1080, "shows": "the robot lifts a plate and turns to the camera",
 "credit": "Example Robotics", "license": "press material", "url": "https://example.com/press", "date": "2026-01-15",
 "blur": [[300, 80, 160, 200]], "marks": [[1700, 40, 180, 60]],
 "crop": "the hand and the plate have to be seen", "use": "with the presenter: 'it washes the dishes'"}
```

- `kind`, what the piece truly is: `clip`, `photo`, `still` (one picture of a video), `chart`, `drawing`, `screenshot`, `illustration`, `post`, `page`.
- `from`: second in the file, `seconds`: 2.5 to 5 (clips only).
- `blur`: `[[x, y, w, h]]` in px of the file for a whole piece, `[{"box": [x, y, w, h], "from": 0.5, "to": 2}]` for a part of it, `[{"follow": [[second, x, y, w, h], ...]}]` for a face that moves. Seconds count from the beginning of the piece.
- `marks`: where a watermark is, so that the source line keeps away from it.
- `crop`: a few words of advice, or four numbers `[x, y, w, h]` when everything outside has to be cut away for good.
- `use` begins with `with the presenter:`, `alone:` or `either:`, then the sentence or beat it is good for.
