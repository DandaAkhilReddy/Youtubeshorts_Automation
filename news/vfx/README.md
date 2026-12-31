# Effects over the real pictures

Giant letters behind a head, a flight through something into the next place, a thing that lights up on its word, a real page as a sheet in the room, a loop that nobody notices. Programs in Python (numpy and OpenCV) draw them over the real videos and photographs of your story, on your own computer, for nothing. No model makes a picture here: everything you see was really filmed, or it is a letter, light or a camera of ours.

An effect replaces a shot of a finished film, or several that follow each other, at exactly the same pictures. If it is not good enough, the ordinary cut stays.

**Contents:** [See it first](#see-it-first) · [The way](#the-way) · [The list of the shots](#the-list-of-the-shots) · [The program of a shot](#the-program-of-a-shot) · [Where effects belong](#where-effects-belong) · [Where things may stand](#where-things-may-stand) · [What makes it look real](#what-makes-it-look-real) · [How to build each move](#how-to-build-each-move) · [The six finished moves](#the-six-finished-moves) · [Cutting out](#cutting-out) · [What the label says](#what-the-label-says) · [What is never allowed](#what-is-never-allowed) · [Traps](#traps) · [Before you call it done](#before-you-call-it-done) · [The files](#the-files) · [Licences](#licences)

## See it first

```bash
npm run news -- vfx example             # 5 seconds, full screen: letters behind a robot, a flight, light, a loop
npm run news -- vfx demo                # the six finished moves by name
npm run news -- vfx demo words_out      # one of them on a sheet, half a minute; --film: as a film too
```

Both draw their own pictures (`made_up.py`: a robot, a shelf of plates, a post that says "example"), so they need no account and no material. The example goes the same way as a film of yours; on 4 cores it takes one to three minutes. **Its two programs, [example/shots/hook.py](example/shots/hook.py) and [example/shots/loop.py](example/shots/loop.py), are the ones to copy from.**

## The way

The film is finished with ordinary cuts first: `plan` and `check` have nothing to say any more. `robot` is the film, `hook` a shot.

```bash
npm run news -- vfx cuts robot                       # freezes where every shot begins and ends
#   write WORK/<workshop>/vfx/robot/shots.json: which shots become effects (next section)
npm run news -- vfx mattes robot 03-robot-a          # cuts a figure out, when letters stand behind it
npm run news -- vfx times robot hook                 # every word and marker with its picture IN THIS SHOT
#   write WORK/<workshop>/vfx/robot/shots/hook.py
npm run news -- vfx test robot hook en 0,12,40       # only these pictures, on a sheet; or every:8; --full: single ones too
npm run news -- vfx draw robot hook en               # the whole shot: pieces/hook-en.mp4 and a sheet
npm run news -- vfx turns robot                      # does the label change where the picture changes?
npm run news -- vfx lay robot                        # the finished pieces take the place of their shots
npm run news -- plan robot                           # then check and stills, as always
```

`vfx off robot` gives the ordinary film back, to the last byte. **Change `film.json` only after `off`**, then `lay` again. When a cut moved: `vfx cuts` again. While the plan has other cuts than the frozen ones, `lay` stops. A piece that became old (another program, other words, another length) is not laid in, and `lay` says so.

A picture costs 0.3 to 1.5 seconds of one core, a shot of 5 seconds one to three minutes. Test with 6 to 12 pictures, never with all, and draw nothing whole before its sheet looks right. At most three painters work at the same time, whoever started them. With rented computers `news/cloud/bench` paints faster; it is not needed.

## The list of the shots

`WORK/<workshop>/vfx/<film>/shots.json`:

```json
{
 "hook": {
  "place": "split",
  "parts": {"en": ["hook.1", "hook.2"], "te": ["hook.1", "hook.2"]},
  "credit": {"what": "A robot washes plates; our letters and light", "url": "https://example.com/robot", "author": "Example Robotics",
             "date": "2026-01-31", "license": "All rights reserved; a short quotation with its source, changed by us and marked as changed",
             "credit": "Example Robotics, 31 January 2026"},
  "labels": {"hook.2": {"en": "Photo, our effects", "te": "Photo, మా effects"}},
  "turns": {"en": {"hook.2": -9}},
  "sounds": {"en": [{"name": "whoosh@-15", "picture": 43}, {"name": "bigline@-12", "picture": 52}]}
 }
}
```

| Field | Meaning |
|---|---|
| the name | small letters, digits and dashes; also the name of the program |
| `place` | `split`: the picture above the presenter, 1080 x 1000. `full`: the whole screen, 1080 x 1920 |
| `parts` | the `id`s of the shots in `plan.json` that it replaces, in each language, in their order. Several = one flight without a cut. A shot that goes `closer` on one of them belongs to them too, or gets its own `plate` and `from` in place of `closer`: `lay` stops at one that would go closer on an effect |
| `credit` | complete, as for every real piece: all real things that are seen in it, and that it was changed. Longer than 20 seconds is refused |
| `labels`, `sources` | for one part, when those of the ordinary cut are not right any more. Usual: the ordinary label and ", our effects"; the ordinary source |
| `turns` | the camera leaves one real thing earlier (-) or later (+) than the plan cuts: so many pictures. Label and source change exactly there |
| `sounds` | names of the kit (`npm run news -- kit <workshop> sounds`) and the picture in the shot |

## The program of a shot

One file with one function. The same program makes every language.

```python
import numpy as np
import fx

TITLE = {'en': '400 PLATES', 'te': '400 PLATES'}

def picture(f, T):                       # f = 0 .. T.n - 1
    on = T.word('plates')                # the picture in this shot at which it is spoken; T.at('marker') for a marker
    robot = T.cache('robot', lambda: fx.Piece('03-robot-a'))       # computed once, used on every picture
    x, y = fx.sway(f)                    # the hand that holds the camera
    camera = (960 + x, 540 + y, 1.0 * 1.004 ** f, 0)               # middle of the screen in px of the piece, size, turn
    I, matte, wall = robot.at(f, camera, T.size)
    letters = T.cache('letters', lambda: fx.letters(TITLE[T.lang], 300))
    k = min(1, 850 / letters[0]['width'])
    title = fx.place(fx.rise(letters, f, on - 8), T.size, 80, 500 - k * fx.title_line(letters), k)
    return fx.title_behind(I, title, matte, wall)                  # linear light, T.size; the grain comes by itself
```

- **Every time comes from `T`**, never a number that you counted in one language. The order of the words differs from language to language: look at `vfx times` of each.
- **Every picture is drawn from its number alone.** No clock, no chance (`np.random.default_rng(7)` with a fixed number is fine), no memory of the picture before.
- Things that several shots use lie in a file beside them (`import common_robot`). A change there makes all of them old, as it has to.
- numpy and OpenCV only, no loops over single px. Reduce a large photograph once to the size you need. No picture larger than 2.5 times the screen. `fx.view` for a calm camera, `fx.camera` with its blur only while it is fast.

## Where effects belong

Together **30 to 45 seconds** of a film, one shot 1.5 to 8 seconds long:

1. **the whole opening**: the famous face on picture 0 with the giant hit behind the head, then a flight into the thing the film is about. The first big turn of the picture lies between second 1.1 and 1.7, with the strongest sound of the opening
2. **the real post or page**, large
3. **four to six key moments**: the best word of every 8 to 10 seconds
4. **the what-if question**
5. **the loop**: its last picture is the one before picture 0

Between them ordinary real videos run, clear and bright: the eye needs the rest. Never an effect over the cards of the last sentence or over the presenter alone. When a moment has no strong real piece, leave it to its ordinary cut. Plan first what has to be there on which word, then how it moves.

## Where things may stand

| px | `split`, 1080 x 1000 | `full`, 1080 x 1920 |
|---|---|---|
| y 0 to 160 | the kit writes label and source there: calm, no letters | the same |
| titles | y 175 to 860 | y 175 to 1150 |
| captions cover | y 875 to 1000: nothing to read, a chin ends at y 850 | y 1215 to 1385: nothing to read, a chin ends at y 1190 |
| the buttons of the apps | none | x over 930 below y 1000: nothing to read |
| the small name of the channel | none | y 1740 to 1800 in the middle: calm |
| at the sides | letters from x 75 to 1005, a face from x 45 to 1035. The film shows a split piece 1.056 times larger: x 0 to 29 and 1051 to 1080 are never seen (red on the test sheet) | 45 px of air on both sides |

- **Count with the camera's push.** A title that grows is measured at its LAST picture. A letter at x 46 has left the picture after a second. Start with 830 px of width, not 880.
- **A full screen is full.** A real video fills all 1920 px. A dark floor or a mirrored continuation of ours under it is at most the lowest fifth, never the lower third of a calm picture.
- **Every face is whole while the picture is calm**, from the hair to the chin, above the captions, in every shot. In the opening it is about 450 px wide. When the person moves, measure the head in the mattes and let the camera follow it.
- **No letter on a face, no page over a face**, not for ten pictures.
- **Who it is** stands in a name strap on the shoulder or beside the neck, as on television (`fx.strap('YOUR NAME', 'runs Example Robotics')`), at least **60 px clear of the giant words**. Directly under them it looks like the signature under a sentence that the person never said.
- **The condition of the hit** ("if the robots go on strike") stands in one small line right under it from picture 0 on, as long as the hit stands (`fx.small`, capitals of 25 to 36 px). Every other small line needs 25 pictures of its own.
- **Scripts with signs below the line**, such as Telugu, need about 1.6 times the height of the letters from row to row, and 100 px from the last row to a small line. Otherwise the loops touch.
- **A sign, a logo, a name plate** in a real picture is whole or not in the picture.

## What makes it look real

1. **The near thing is blurred, the place behind stays sharp.** Blur sits only on what passes the lens.
2. **The camera never stands and never moves evenly.** Between two moves places creep on by 0.3 to 0.5 percent a picture. A move is a bell: slow, fastest after 60 percent, long soft landing (`fx.ease(t, 'bell')`).
3. **Near grows 3 to 5 times faster than far.** That difference alone makes the depth.
4. **The next place is seen before we get there**, for 12 to 14 pictures, small, in the hole. The hole is never empty.
5. **After a passage the light needs a moment.** The new place is 25 percent too bright at first and settles in about 25 pictures (`1 + .25 * .9 ** d`), as an eye does.
6. **One thing at a time.** While a part lights up, everything else is untouched. Each effect has a cause in the sentence.
7. **The scene makes room for the title.** A calm ground gives up 17 percent of its light, a busy one half to three quarters. The face keeps its light.
8. **What is read stands almost still**: 0 to 0.15 percent a picture. Only places creep faster.
9. **One word is giant**, 50 to 90 percent of the width, everything else four to six times smaller. No middle size. At most 5 words, letters of 110 px or more, 24 pictures or longer.
10. **A word, a number, a name is there in ONE picture**, without a fade or a slide. Only what carries us moves in a bell, and its LANDING lies on the word, never its start.
11. **The event lies on the first picture of its word.** One picture early is fine, late never. The way to it begins 6 to 12 pictures earlier, a large flight 10 to 30.
12. **Before light there is dark**: the scene goes down for 8 to 10 pictures before something lights up.
13. **One rush, then a rest**: fast pieces for at most 1.5 seconds, then a picture stands. Never two rushes one after the other.
14. **Every real picture stands clearly for 36 pictures**, from the end of the flight that brings it to the beginning of the next, in every language. Is its word short, begin the flight earlier and let the thing wait in the dark until its word lights it.
15. **Measure the light.** At most half a percent of a picture over 245 of 255; letters end at about 235; a mean under 40 means that nobody sees anything on a phone.
16. **Real videos run at their own speed or slower** (0.5 to 1). Slowed ones hop, unless the pictures in between are calculated: `fx.between`, `page.Slow`, `ground.Slow`.

**Sound.** Air is loudest on the fastest picture, the hit marks the landing. Before the fastest picture start `whoosh` by 3, `ui_slide` 5, `whoosh_in` 7, `fly` 12, `whoosh_long` 23 pictures. Small things get a bright click, only the giant word gets the bass: `bigline`, because a phone plays almost nothing of `low_hit` and `impact`. At most one loud sound a second, none under a word that has to be understood. Once or twice in a film leave 6 to 12 pictures of near silence right before the greatest word.

## How to build each move

All of it is in [fx.py](fx.py); every function says what its numbers mean.

| Move | Pictures | How |
|---|---|---|
| **Opening**: from a detail into the wide view | 46 | `at = lambda f: fx.path(f, [(0, near), (46, wide, 'fall')])`, then `fx.camera(pic, at, f, S, shutter=.25)`: full speed at once, no slow start, crisp. Go on with 0.4 percent a picture |
| **Title** that grows | 16, stands 57, gone in 16 | `fx.letters`, `fx.rise(L, f, start, each=1.5, dur=16, over=.18)`, `fx.place`: the letters grow out of their ground line at different speeds, a little too high, and settle. Gone: `fx.mist(T, k)`. In the opening it STANDS from picture 0 on (`rise(L, 999)`) |
| **Behind the figure** | | `fx.title_behind(pic, title, matte, clean)`: the letters take light and a part of the colour of their wall, throw a soft shadow on it and shine a little on the edge of the hair. Hair may cut a quarter of ONE letter; the middle of a word is never hidden |
| **One part changes**, the camera stands | 6 to 8 for each, the next one 3 to 5 later | two pictures of the same camera and a soft mask: `x * (1 - m * k) + y * m * k` |
| **Through something**: an arch, a window, a round lid, a visor | 30 to 36 | `fx.zoom_through(a, b, hole, f, n, S, start, goal)`. `hole` is any mask in the px of picture a (`fx.round_hole`, a matte, a polygon). An arch: `wall=.12` to `.2`, `dark=.6`; a lid: `wall=.03`, `dark=.3`; a lid that lifts: `a_extra` |
| **Whip** to the next real thing | 14 to 18 | `fx.whip(a, b, f, n, cam_a, cam_b, way=(1, -.4))`: both real things can still be recognised, it is no smear. At the landing `fx.flash(x, fx.flash_k(f, at))` and `fx.shake(f, at)`; ONE flash in a film |
| **A part lights up** | on in ONE picture, 4 to 8 long, off in ONE | `fx.light_up(x, mask, k, gain=2.1, tint=(.6, .78, 1), lift=.35)`. On dark things only `lift` does anything |
| **Depth in a photograph** | | `fx.depth_move(pic, matte, clean, at, f, near=1.8, behind=title)`. Not more than 25 percent of growth: beyond it the filled ground behind the figure is seen |
| **A page as a sheet** in the room, the marker on its words | | `fx.sheet3d`, `fx.lit_words`. Only the spoken lines, a dashed line where something is left out, 45 px of air, sharp for a second or more |
| **Alarm light** | | `fx.alarm(x, f, start, matte=m)`: a red beam sweeps through the darkened place |
| **Loop** | 28 to 46 | the camera of the last shot runs into the camera of picture 0: draw the first shot's picture `f - T.n` and fly into it, as [example/shots/loop.py](example/shots/loop.py) does. Let the real video run on: the loop shows the moments before the first one |

A camera is `(cx, cy, scale, turn)`; `fx.cover(pic, S, cx, cy, zoom)` and `fx.from_box(box, S)` give one.

## The six finished moves

In [moves/](moves). Read the head of a file before you use it: it holds the recipe, the numbers, the traps. Two or three of them are enough for a film, each once.

| Move | What one sees | When | Pictures before its word |
|---|---|---|---|
| `post_out` | a running real video draws back and was the video in its own real post all the time | "they posted this themselves": the best way to show a real post that holds a video. Strongest in `split` | 65 |
| `page_turn` | we read the real post, it turns away round its own video, we stand in the place | "watch what they uploaded", "this is it" | 55 |
| `words_out` | the spoken words come off the real page as strips of its paper; the one that is spoken now is yellow | a quote or a number from a page of words, when there is no real picture of the things. Better in `split` | 36 |
| `number_stands` | a thick coloured number counts up on the real floor of a moving video and stays there | the ONE most important number of the film | 27 |
| `word_lies` | the name of a place lies painted on its real sea, field or road while the aircraft flies on | the first time a place is named | 3 |
| `same_spot` | four to eight real pictures of the same person or thing, the eyes always on the same spot, then it stops on a running video | "look at this face", "again and again" | up to 32 |

`post_out` and `page_turn` only with the post that holds exactly this video: with another one the source is forged. Not both in one film. The chain of `same_spot` counts as one picture and is the only exception from the 36 pictures.

## Cutting out

`vfx mattes <film> <piece>` makes one alpha for every picture and a sheet to look at. **Look at it at once**: hair, ears, glasses, a hand near the lens. It uses MODNet, the same small net as the presenter's portraits (`setup face` or `vfx fetch modnet`): good for people, picture by picture. `--edge` measures the edge again from the colours when the wall is smooth. When hair flickers, try `--net rvm`; mind its licence below.

**Without any net** everything else works, and often you need none:

- a thing with straight sides, or one that hardly moves: a polygon (`cv2.fillPoly`), its edge 2 to 3 px soft
- a dark figure before a pale wall: `ground.dark_figure(picture)`
- the empty place behind a standing camera: `fx.median_plate(row, mattes)`; for a curtain or a wall `fx.clean_plate`

Then use `fx.cut` and `fx.title_behind`, never a plain `x * a`: they take the colour of the old wall out of the single hairs. A piece with black sleeves before a black wall is not worth it; take another one.

## What the label says

**It names the picture that is seen, and that we changed it**: "Real video, our effects", "Photo, our effects", "Real page, our effects". 28 letters at most. `lay` writes it from the label of the ordinary cut. When that is too long for ", our effects" or names no video, photo, page or post, `lay` says LOOK: write one yourself (`labels`). Three things it has to say in your words (`labels`):

- an example that is not from the story: whose it is ("Example, our effects")
- something that we drew: "our drawing"
- a real thing of another place or time than the sentence: where and when

While the camera flies from one real thing into the next, label and source change when the new one fills more than half of the screen. `vfx turns` lays the pictures round every cut side by side; from 4 pictures on it needs a `turn`.

## What is never allowed

A shot with one of these is thrown away, however good it looks:

- **a real person in a place, with things or beside people where they were not**
- **a changed face**, body, mouth or expression; something lit, opened or moved in a person or a machine so that it says what is not true
- words that nobody said; our own words so near to a name that they look like a quote
- **a drawn post**, a real page, post or letter with changed words, words in another order, a word without the neighbour that changes it ("not")
- a number, a date or a name that is not in the `proof.md` of the story
- somebody else's house, tool or money that looks as if it belonged to the person of the story
- private people, children and film crews who can be recognised: `page.soft_heads`, before anything else

Giant letters behind a real person, coloured light on the whole picture, flights from one real picture into the next are fine: everybody sees that they are effects, and the label says so.

**What stands on a phone, a screen or a sheet belongs to the sentence.** A phone with some other chat under "look what she wrote about the plates" makes people swipe. Show the real post of the story there.

## Traps

- **Never write over a picture in `data/public/real`.** The pieces of a film can be hard links to those of another workshop: who writes over one changes both films. `fx.save` and `fx.write_row` make new files and rename them; `cv2.imwrite` and `sed -i` onto an old one do not.
- **A piece that became old.** Every piece has a stamp of its program, its words and its length. `lay` leaves an old one out and says so; draw it again. `--old-too` is only for a preview. After a change in the library itself, in the mattes or in a real piece nothing becomes old by itself: `vfx test ... --again`, `vfx draw ... --again`. Both begin with their first picture again.
- **Label and picture drift apart** when a flight begins before the cut: `turns`.
- **Two pages or posts one after the other**, also joined by a flight: a real video of a second or more belongs between them. Behind a page that follows an effect the film lays the ordinary picture of that moment, soft; blurred letters would look like dirt there.
- **Two effects at the same moment look cheap.** So do a flash without a cause, a glow round a title, an even zoom, a hole with a hard edge, a title without a shadow, particles, glitches, shaking without a hit.
- **Blur over a face** for more than three pictures: nobody sees who it is. Keep the fast part away from the words about the person.
- **A word whose moment has gone.** In another language a title can have been spoken before its shot begins. Leave it out, or take the word that is spoken there.
- **Many "real" videos repeat every third or sixth picture**, because they were made from 20 or 25 a second. Slowed down they hop: `page.Slow` and `ground.Slow` throw the copies out.
- **Fetch the fonts before the first piece** (`setup` does it). A piece keeps the letters it was drawn with.
- **The single pictures** of a shot lie in `folders.fast` while it is drawn: about 4 MB each on the whole screen, so 700 MB for 6 seconds.

## Before you call it done

Look at the sheet of every piece in every language, and at three to five pictures in full size. Better: let somebody look who has not seen it.

1. Picture 0, 30, 50 and 74 of the opening: is the face whole on each of them, no letter cut or touching the edge, the name in its strap, the condition there from the beginning?
2. Is every event on the first picture of its word (`vfx times`)?
3. Every wide title at its last picture, every small line whole and there for 25 pictures, every page at its nearest point?
4. Does anything stand under the captions, the label or the buttons?
5. Does the cut into the next picture jump? Is the end of the loop the beginning of the film?
6. Is there a moment that looks cheap, muddy, empty or frozen? Do it again, or leave the piece out: `vfx lay robot --without mind-te`.

## The files

```
fx.py        the library: light, camera, letters, flights, small lines, sheets
moves/       six finished moves; ground.py (a real floor in metres) and page.py (a post in a dark room) serve them
run.py       cuts, times, test, draw, turns          film.py      where a film lies, its words, the stamp of a piece
lay.py       lay, off, status                        mattes.py    cutting out
demo.py      vfx demo                                example.py   vfx example; example/shots/ its programs
made_up.py   the drawn robot, plates, post, hall and coast            fetch.py   fonts and nets of others
tests/       npm run news:test -- vfx

WORK/<workshop>/vfx/<film>/    cuts.json, shots.json, shots/, mattes/, pieces/; a plan of yours (PLAN.md) lies well here
```

## Licences

The programs here are ours, under the MIT licence of the repository. What they can use of others is fetched from its own place, checked against its sum, and never lies in git:

| What | For | Licence |
|---|---|---|
| [Anton](https://github.com/googlefonts/AntonFont), [Archivo Black](https://github.com/Omnibus-Type/ArchivoBlack) | giant letters, small lines | SIL Open Font License 1.1 |
| Anek Latin, Anek Telugu (`npm install` brings them) | when the two above are missing; Telugu | SIL Open Font License 1.1 |
| [MODNet](https://github.com/ZHKKKe/MODNet) | cuts people out | Apache-2.0 |
| [Robust Video Matting](https://github.com/PeterL1n/RobustVideoMatting), only when you ask for it | cuts people out of a video, calmer | **GPL-3.0**: you may use it, also for money, but whoever passes it or a program built on it on has to do so under the GPL |
| numpy, OpenCV, Pillow | everything | BSD-3-Clause, Apache-2.0, MIT-CMU |

As we knew them in December 2026. Look before you use something for money.
