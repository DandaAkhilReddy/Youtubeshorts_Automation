# Effects over the real pictures

Giant letters behind a head, a flight through something into the next place, a thing that lights up on its word, a real page as a sheet in the room, something that falls out of the story past the presenter, a loop that nobody notices. Programs in Python (numpy and OpenCV) draw them over the real videos and photographs of your story, on your own computer, for nothing. No model makes a picture here: everything you see was really filmed, or it is a letter, light or a camera of ours.

An effect replaces a shot of a finished film, or several that follow each other, at exactly the same pictures. If it is not good enough, the ordinary cut stays.

**Contents:** [See it first](#see-it-first) · [The way](#the-way) · [The list of the shots](#the-list-of-the-shots) · [The program of a shot](#the-program-of-a-shot) · [Over the edge](#over-the-edge) · [Sounds](#sounds) · [The pace](#the-pace) · [Where effects belong](#where-effects-belong) · [Where things may stand](#where-things-may-stand) · [What makes it look real](#what-makes-it-look-real) · [How to build each move](#how-to-build-each-move) · [The six finished moves](#the-six-finished-moves) · [Cutting out](#cutting-out) · [What the label says](#what-the-label-says) · [What is never allowed](#what-is-never-allowed) · [Traps](#traps) · [Before you call it done](#before-you-call-it-done) · [The files](#the-files) · [Licences](#licences)

## See it first

```bash
npm run news -- vfx example             # 8 seconds: letters behind a robot, plates that fall past the presenter, a flight, light, a loop
npm run news -- vfx demo                # the six finished moves by name
npm run news -- vfx demo words_out      # one of them on a sheet, half a minute; --film: as a film too
```

Both draw their own pictures (`made_up.py`: a robot, a shelf of plates, a post that says "example"), so they need no account and no material. The example goes the same way as a film of yours; on 4 cores it takes three to four minutes. A grey figure stands where the presenter would be, and the sounds are only printed: the film kit mixes them. **Its programs, [hook.py](example/shots/hook.py), [hook_sound.py](example/shots/hook_sound.py) and [loop.py](example/shots/loop.py), are the ones to copy from**, also for the pace.

## The way

The film is finished with ordinary cuts first: `plan` and `check` have nothing to say any more. `robot` is the film, `hook` a shot.

```bash
npm run news -- vfx cuts robot                       # freezes where every shot begins and ends
#   write WORK/<workshop>/vfx/robot/shots.json: which shots become effects (next section)
npm run news -- vfx mattes robot 03-robot-a          # cuts a figure out, when letters stand behind it
npm run news -- vfx times robot hook                 # every word and marker with its picture IN THIS SHOT
#   write WORK/<workshop>/vfx/robot/shots/hook.py
npm run news -- vfx test robot hook en 0,12,40       # only these pictures, on sheets; or every:8; --full: single ones too
npm run news -- vfx draw robot hook en               # the whole shot: pieces/hook-en.mp4 and its sheets
npm run news -- vfx keep robot hook en 40-62         # after a SMALL change: only these pictures again, then draw
npm run news -- vfx calm robot hook                  # does calm() make something solid half transparent?
npm run news -- vfx read robot                       # does every small line stand long enough to be read?
npm run news -- vfx turns robot                      # does the label change where the picture changes?
npm run news -- vfx lay robot                        # the finished pieces take the place of their shots
npm run news -- plan robot                           # then check and stills, as always
```

`vfx off robot` gives the ordinary film back, to the last byte. **Change `film.json` only after `off`**, then `lay` again. When a cut moved: `vfx cuts` again. While the plan has other cuts than the frozen ones, `lay` stops. A piece that became old (another program, other words, another length) is not laid in, and `lay` says so. A piece that lies in the film already, unchanged, is not read in again. `lay robot en` lays in one language only.

`test` prints two sheets (one in a film without `"upper": 60` when nothing goes over the edge). **"The whole screen" is the one that counts**: the story, the presenter in their room (a grey figure while their pictures are not there), what goes over the edge, the caption. The other one shows the picture of the program alone.

A picture costs 0.3 to 1.5 seconds of one core, a shot of 5 seconds one to three minutes. **Draw once.** Every change of a program makes all its painted pictures old. So judge on test pictures, best `every:8`: neighbours look nearly the same, and between two places you see the way. Change, test again, and only then `draw`. When a shot that is drawn needs a small change, `vfx keep` takes all other pictures out of the finished piece and `draw` paints only the ones you name: two more on both sides, not after a change of the words or the length, at most three times for one shot, because a kept picture goes through the encoder once more. Then look at the joints.

At most three painters work at the same time, whoever started them. With rented computers `news/cloud/bench` paints faster; it is not needed.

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
  "sources": {"hook.2": {"source": "Example Museum", "when": ""}},
  "turns": {"en": {"hook.2": -9}}
 }
}
```

| Field | Meaning |
|---|---|
| the name | small letters, digits and dashes; also the name of the program |
| `place` | `split`: the picture above the presenter, 1080 x 1214 in a film with `"upper": 60` (every new one), 1080 x 1000 in an older one. `full`: the whole screen, 1080 x 1920 |
| `parts` | the `id`s of the shots in `plan.json` that it replaces, in each language, in their order. Several = one flight without a cut. A shot that goes `closer` on one of them belongs to them too, or gets its own `plate` and `from` in place of `closer`: `lay` stops at one that would go closer on an effect |
| `credit` | complete, as for every real piece: all real things that are seen in it, and that it was changed. Longer than 20 seconds is refused |
| `labels`, `sources` | for one part, when those of the ordinary cut are not right any more. Usual: the ordinary label and ", our effects"; the ordinary source. `"when": ""` takes an old date away, when the shot shows something else now |
| `turns` | the camera leaves one real thing earlier (-) or later (+) than the plan cuts: so many pictures. Label and source change exactly there. No part may get shorter than 16 pictures by it: the kit would make it 16, its cut would move and the picture would jump. `lay` calls that a PROBLEM |
| `sounds` | `{"en": [{"name": "thud@-14", "picture": 52}]}`, counted in the pictures of the shot. Better is [`<shot>_sound.py`](#sounds): it finds the words by itself, and it wins |

## The program of a shot

One file with one function, and two more for what goes [over the edge](#over-the-edge). The same program makes every language.

```python
import numpy as np
import fx

TITLE = {'en': '400 PLATES', 'te': '400 PLATES'}

def picture(f, T):                       # f = 0 .. T.n - 1
    on = T.word('plates')                # the picture in this shot at which it is spoken; T.at('marker') for a marker
    robot = T.cache('robot', lambda: fx.Piece('03-robot-a'))       # computed once, used on every picture
    x, y = fx.sway(f)                    # the hand that holds the camera
    camera = (960 + x, 540 + y, 1 + .05 * f / T.n, 0)              # middle of the screen in px of the piece, size, turn
    I, matte, wall = robot.at(f, camera, T.size)
    letters = T.cache('letters', lambda: fx.letters(TITLE[T.lang], 300))
    k = min(1, 850 / letters[0]['width'])
    come = fx.go(f, on - 16, 18)         # one calm movement: it begins before the word and stands on it
    title = fx.place(fx.rise(letters, 999), T.size, 80, 500 + 80 * (1 - come) - k * fx.title_line(letters), k) * come
    return fx.title_behind(I, title, matte, wall)                  # linear light, T.size; the grain comes by itself
```

- **Every time comes from `T`**, never a number that you counted in one language. The order of the words differs from language to language: look at `vfx times` of each.
- **Every picture is drawn from its number alone.** No clock, no chance (`np.random.default_rng(7)` with a fixed number is fine), no memory of the picture before.
- Things that several shots use lie in a file beside them (`import common_robot`). A change there makes all of them old, as it has to.
- numpy and OpenCV only, no loops over single px. Reduce a large photograph once to the size you need. No picture larger than 2.5 times the screen. `fx.view` for a calm camera, `fx.camera` with its blur only while it is fast.

## Over the edge

While the presenter is there, the screen is cut in two: the story above, they below. An effect that crosses this line makes one picture of both. Two more functions of the same program draw over the **whole screen**, 1080 x 1920, also in a `split` shot:

```python
def front(f, T):    # before the presenter, under the captions only: a stone that falls past them, a sheet of paper, sparks
    d = f - T.word('plates')
    if not 0 <= d < 60:
        return None                                # nothing is there
    plate = T.cache('plate', lambda: ...)          # a layer: float32 BGRA, linear, premultiplied, as fx makes them
    return fx.place(plate, (fx.W, fx.H), 60, 850 + .21 * d * d)

def behind(f, T):   # between them and their room, their head covers it: light, smoke, giant letters
    k = fx.go(f, T.at('day'), 26)
    return fx.pool(540, 1180, 720, 460, (.70, .90, 1.0), .10 * k, top=(1130, 1230)) if k else None
```

Light has no cover (alpha 0): it only makes brighter what lies under it. `T.seam` is the height at which the presenter's part begins. In a `full` shot `front` is for what flies past the lens. `lay` brings the layers and the hits into the film by itself, as the fields `front`, `behind` and `shake` of the shot ([kit/KIT.md](../kit/KIT.md), "Over the edge").

- **One or two clear events in a shot, then nothing.** In at most half of its pictures something falls or shines round the presenter; after an event there is rest for a second or more. No trickling dust, no lasting haze, no crumbs without a cause. The best way is to leave it out of the program.
- **The presenter stays a human being who talks to us.** Nothing solid covers their eyes or mouth for more than 3 pictures. Coloured light on their face stays under 35 percent and goes within 12 pictures. No effect changes the face.
- **Their room stays their room.** Light, dust, sparks, letters, single things that fly past: yes. Never the walls of the story behind them, as if they had been there.
- **A solid thing is there or not there.** Only light, dust and smoke may fade.

**`calm(T)`** in `<shot>_sound.py` takes a layer down between its events, without a new drawing: `{'behind': [(0, 1), (90, 1), (116, 0)]}` is its strength at these pictures, with straight lines between them. Where that would make a stone, a page or a letter half transparent, `vfx calm` and `vfx lay` name the pictures. Look at the layers themselves before you write the numbers (`pieces/<shot>-<lang>-front/`): never take one away while a thing of the story is in it.

## Sounds

`WORK/<workshop>/vfx/<film>/shots/<shot>_sound.py` lies beside the program. Another number there asks for no new drawing, only for `vfx lay`.

```python
def sounds(T):      # [(name in the kit with its level, the picture in the shot)]; two at once: 'thud@-14+tick@-20'
    return [('stone_hit@-14', T.word('plates')), ('whoosh_long@-20', T.at('day') - 38)]

def shakes(T):      # a hit that shakes the whole screen, the presenter too: (the picture, how hard)
    return [(T.word('plates'), .4)]
```

- **Every great event has one, on its picture. Never more than one in 1.3 seconds**: the mix leaves out the weaker of two that lie within 0.95 seconds. A small thing that appears needs none.
- **The voice is always on top.** While it speaks, the mix holds every effect 23 dB under it in the band of speech and 17 dB outside it; only the first 50 ms of a great hit come nearer. So take short, clear sounds, and nothing long (`rumble`, `wind_storm`, `siren`, `rubble`) under a sentence. (All this in a film with `"upper": 60`; an older one keeps its older mix.)
- **What sounds how.** A slow movement: a soft long one (`whoosh_long`, `riser_soft` at -18 to -22) or none. A landing: a soft deep one, of its own material (`stone_hit`, `thud`, `boom`, `stamp_hit`, `gold_clank`, at -14 to -18). A light: `lamp_on`, `electric`. Something that flies past: `swish`, `paper_fly`. A word: `tag_tick`, `pop`.
- **28 of them are made of real recordings** (`npm run news -- sounds` makes them once; while they are missing, calculated ones stand in). Give the picture of the event: their hit or their loudest moment falls on it. The calculated ones begin on their picture, so count back what comes before the loudest moment: `whoosh` 3 pictures, `ui_slide` 5, `whoosh_in` 7, `fly` 12, `whoosh_long` 23. `npm run news -- kit <workshop> sounds` lists all of them.
- **Shakes at most twice in a whole film**, 0.5 or less, and only for a hit that one sees.

## The pace

A viewer first understands the picture and then listens to the voice over it. When something new comes in every second they do only the first. So a film moves like a slow, expensive camera: something always moves, but gently. **These numbers win over every other number about time in this file and in the heads of the moves.** 30 pictures are a second.

| What | Pictures |
|---|---|
| **One place for a sentence**: a new real picture, a new background | 75 at least, better 90 to 150; up to 210 when the effect moves it gently all the time. At most 24 places in a film of 78 seconds. Two short sentences may share one |
| **One event for a sentence**, on its word | first the letters arrive and stand, then the thing lights up: never both at once |
| letters | arrive in 16 to 22: they rise 60 to 120 px out of the dark, or grow from 1.12 to 1.00, sharp. They begin about 14 before their word and stand on it. Then still for at least 45 (under 0.4 px a picture). They leave in 14 to 18, by fading or because the camera moves on |
| a flight, a change of place | 24 to 40, one single movement. The new thing fills more than half of the screen on the word that names it, so begin earlier |
| the camera inside a place | one even move: 4 to 7 percent nearer over the whole place, or a glide of 40 to 90 px |
| a page, a sheet | 20 to 26 from below until it stands, then at least 50; the marker runs with the voice |
| a lamp, an alarm light | comes up in 10 to 14, goes in 20 to 30, does not flicker |
| what falls | about 0.4 of its real speed. Few and large: at most 14 stones, 6 sheets, 30 sparks, once in a block of the presenter |

- `fx.go(f, a, n)` is the movement for all of it: 0 before picture a, 1 from a + n on, soft at both ends. Nothing goes too far and comes back, nothing slams.
- **No whip, no flash, no white explosion.** A white flash at a cut stays a flash, however soft it is.
- **When the words come too fast for these numbers, leave something out, never squeeze.** A title that could stand still for less than 25 pictures is not made, or becomes one with the next. A place that would last less than 45 shares the place of its neighbour. Count this with `vfx times` **before** you write the program, in every language.
- **A slow one out of a fast one:** first take away every second event, all crumbs, dust that lies over everything, flashes and whips. Then stretch what is left to these numbers.
- `python3 news/tools/motion.py <video.mp4>` measures how calm a piece or a whole film is.

## Where effects belong

Together **45 to 60 seconds** of a film, one shot 2.5 to 8 seconds long; more is no fault as long as the film is calm:

1. **the whole opening**: the famous face on picture 0 with the giant hit behind the head, then one slow flight into the thing the film is about
2. **the real post or page**, large
3. **four to six key moments**: the best word of every 8 to 10 seconds
4. **the what-if question**
5. **the loop**: its last picture is the one before picture 0

Between them ordinary real videos run, clear and bright: the eye needs the rest. Never an effect over the cards of the last sentence or over the presenter alone. When a moment has no strong real piece, leave it to its ordinary cut. Plan first what has to be there on which word, then what stays away, then how it moves.

## Where things may stand

| px | `split`, 1080 x 1214 (`"upper": 60`) | `full`, 1080 x 1920 |
|---|---|---|
| y 0 to 160 | the kit writes label and source there: calm, no letters | the same |
| titles | y 175 to 975 | y 175 to 1150 |
| captions cover | y 1082 to 1246, on the edge: nothing to read, a chin ends at y 1070 | y 1215 to 1385: nothing to read, a chin ends at y 1190 |
| the presenter | begins at y 1152: hair at y 1246, eyes about 1444, mouth 1529, chin 1606 | none |
| the buttons of the apps | x over 930 below y 1000: nothing to read, also in `front` | the same |
| the small name of the channel | y 1740 to 1800 in the middle: calm | the same |
| at the sides | 45 px of air on both sides; all of the picture is seen | 45 px of air |

A film without `"upper": 60` has a split picture of 1080 x 1000, and shows it 1.056 times larger: x 0 to 29 and 1051 to 1080 are never seen (red on the test sheet), letters stand from x 75 to 1005, titles y 175 to 860, the captions cover y 875 to 1000, a chin ends at y 850, the presenter begins at y 1000.

- **Count with the camera's push.** A title that grows is measured at its LAST picture. A letter at x 46 has left the picture after a second. Start with 830 px of width, not 880.
- **A full screen is full.** A real video fills all 1920 px. A dark floor or a mirrored continuation of ours under it is at most the lowest fifth, never the lower third of a calm picture.
- **Every face is whole while the picture is calm**, from the hair to the chin, above the captions, in every shot. In the opening it is about 450 px wide. When the person moves, measure the head in the mattes and let the camera follow it.
- **No letter on a face, no page over a face**, not for ten pictures.
- **Who it is** stands in a name strap on the shoulder or beside the neck, as on television (`fx.strap('YOUR NAME', 'runs Example Robotics')`), at least **60 px clear of the giant words**. Directly under them it looks like the signature under a sentence that the person never said.
- **The condition of the hit** ("if the robots go on strike") stands in one small line right under it from picture 0 on, as long as the hit stands (`fx.small`, capitals of 25 to 36 px). Every other small line stands for 45 pictures in FULL light, and never two of them at the same time. It is the line with the date or the limit that gets too little time: it waits for its word, fades in, and the sentence is over, sooner still in the language that says the word later. On a still it looks perfect. So `vfx draw` measures every line of `fx.small` in the finished pictures and says TOO SHORT TO READ, and `vfx read` says it for the whole film (`reading.py`). Then it comes earlier, with the sentence before, or it is left out.
- **Scripts with signs below the line**, such as Telugu, need about 1.6 times the height of the letters from row to row, and 100 px from the last row to a small line. Otherwise the loops touch.
- **A sign, a logo, a name plate** in a real picture is whole or not in the picture.

## What makes it look real

1. **The near thing is blurred, the place behind stays sharp.** Blur sits only on what passes the lens.
2. **The camera never stands and never moves evenly.** Between two moves a place comes nearer by 4 to 7 percent in all. A movement begins and ends softly (`fx.go`); a long flight is a bell: fastest after 60 percent, long soft landing (`fx.ease(t, 'bell')`).
3. **Near grows 3 to 5 times faster than far.** That difference alone makes the depth.
4. **The next place is seen before we get there**, for 14 pictures or more, small, in the hole. The hole is never empty.
5. **After a passage the light needs a moment.** The new place is 25 percent too bright at first and settles in about 25 pictures (`1 + .25 * .9 ** d`), as an eye does.
6. **One thing at a time.** While a part lights up, everything else is untouched. Each effect has a cause in the sentence.
7. **The scene makes room for the title.** A calm ground gives up 17 percent of its light, a busy one half to three quarters. The face keeps its light.
8. **What is read stands almost still**: 0 to 0.03 percent a picture. Only places move more.
9. **One word is giant**, 50 to 90 percent of the width, everything else four to six times smaller. No middle size. At most 5 words, letters of 110 px or more. At most one title and one small line at the same time.
10. **The LANDING lies on the word, never the start.** Letters stand, a page has arrived, the flight is over when the word is spoken. How early each has to begin stands in [The pace](#the-pace).
11. **The event lies on the first picture of its word.** One picture early is fine, late never.
12. **Before light there is dark**: the scene goes down for 10 to 14 pictures before something lights up.
13. **An event, then a rest.** Never two events one right after the other.
14. **Every real picture stands clearly for 45 pictures**, from the end of the flight that brings it to the beginning of the next, in every language. Is its word short, begin the flight earlier and let the thing wait in the dark until its word lights it.
15. **Measure the light.** At most half a percent of a picture over 245 of 255; letters end at about 235; a mean under 40 means that nobody sees anything on a phone.
16. **Real videos run at their own speed or slower** (0.5 to 1). Slowed ones hop, unless the pictures in between are calculated: `fx.between`, `page.Slow`, `ground.Slow`.

## How to build each move

All of it is in [fx.py](fx.py); every function says what its numbers mean.

| Move | Pictures | How |
|---|---|---|
| **Opening**: one slow push in towards the face | the whole place | `at = lambda f: (cx, cy, s * (1 + .06 * f / n), 0)`, then `fx.camera(pic, at, f, S)`. The first picture is complete at picture 0: face, letters, condition |
| **Title** | 16 to 22, stands 45 or more, gone in 14 to 18 | `fx.letters`, `fx.rise(L, 999)` (all letters stand), `fx.place` with its foot 60 to 120 px lower at first, times `fx.go`: it rises softly out of the dark. Gone: `* (1 - fx.go(...))` or `fx.mist(T, k)`. In the opening it STANDS from picture 0 on. (`fx.rise(L, f, start)` lets the letters grow one by one and a little too high: a livelier way, only where nothing else moves) |
| **Behind the figure** | | `fx.title_behind(pic, title, matte, clean)`: the letters take light and a part of the colour of their wall, throw a soft shadow on it and shine a little on the edge of the hair. Hair may cut a quarter of ONE letter; the middle of a word is never hidden |
| **One part changes**, the camera stands | 12 for each, the next one 4 to 6 later | two pictures of the same camera and a soft mask: `x * (1 - m * k) + y * m * k` |
| **Through something**: an arch, a window, a round lid, a visor | 30 to 40 | `fx.zoom_through(a, b, hole, f, n, S, start, goal, power=1.8, creep=.0006)` (a smaller `power` = calmer in the middle). `hole` is any mask in the px of picture a (`fx.round_hole`, a matte, a polygon). An arch: `wall=.12` to `.2`, `dark=.6`; a lid: `wall=.03`, `dark=.3`; a lid that lifts: `a_extra` |
| **A part lights up** | up in 10 to 14, on its word; down in 20 to 30 | `fx.light_up(x, mask, k, gain=2.1, tint=(.6, .78, 1), lift=.35)`. On dark things only `lift` does anything |
| **Depth in a photograph** | | `fx.depth_move(pic, matte, clean, at, f, near=1.8, behind=title)`. Not more than 25 percent of growth: beyond it the filled ground behind the figure is seen |
| **A page as a sheet** in the room, the marker on its words | | `fx.sheet3d`, `fx.lit_words`. It comes from below in 20 to 26 pictures and stands. Only the spoken lines, a dashed line where something is left out, 45 px of air, sharp for a second or more |
| **Alarm light** | | `fx.alarm(x, f, start, speed=.06, k=..., matte=m)`: one red beam wanders slowly through the darkened place, once; `k` comes and goes with `fx.go` |
| **Loop** | 36 to 46 | the camera of the last shot runs into the camera of picture 0: draw the first shot's picture `f - T.n` and fly into it, as [example/shots/loop.py](example/shots/loop.py) does. Let the real video run on: the loop shows the moments before the first one |

The library also has `fx.whip`, `fx.flash` and `fx.shake`, for a film that wants to be loud. A calm film has none of them.

A camera is `(cx, cy, scale, turn)`; `fx.cover(pic, S, cx, cy, zoom)` and `fx.from_box(box, S)` give one.

## The six finished moves

In [moves/](moves). Read the head of a file before you use it: it holds the recipe, the numbers, the traps. Tell each one the size of your shot (`size=T.size` or `S=T.size`). Two or three of them are enough for a film, each once. `vfx demo` shows them at the speed for which they were made; where that is faster than [The pace](#the-pace), give them more pictures and let what they bring stand for its 45.

| Move | What one sees | When | Pictures before its word |
|---|---|---|---|
| `post_out` | a running real video draws back and was the video in its own real post all the time | "they posted this themselves": the best way to show a real post that holds a video. Strongest in `split` | 65 |
| `page_turn` | we read the real post, it turns away round its own video, we stand in the place | "watch what they uploaded", "this is it" | 55 |
| `words_out` | the spoken words come off the real page as strips of its paper; the one that is spoken now is yellow | a quote or a number from a page of words, when there is no real picture of the things. Better in `split` | 36 |
| `number_stands` | a thick coloured number counts up on the real floor of a moving video and stays there | the ONE most important number of the film | 27 |
| `word_lies` | the name of a place lies painted on its real sea, field or road while the aircraft flies on | the first time a place is named | 3 |
| `same_spot` | four to eight real pictures of the same person or thing, the eyes always on the same spot, then it stops on a running video | "look at this face", "again and again" | up to 32 |

`post_out` and `page_turn` only with the post that holds exactly this video: with another one the source is forged. Not both in one film. `same_spot` is the one fast move: its chain counts as ONE picture, and its last picture stands. At most once in a film, and only when the sentence asks for "again and again".

## Cutting out

`vfx mattes <film> <piece>` makes one alpha for every picture and a sheet to look at. **Look at it at once**: hair, ears, glasses, a hand near the lens. It uses MODNet, the same small net as the presenter's portraits (`setup face` or `vfx fetch modnet`): good for people, picture by picture. `--edge` measures the edge again from the colours when the wall is smooth. When hair flickers, try `--net rvm`; mind its licence below.

**Without any net** everything else works, and often you need none:

- a thing with straight sides, or one that hardly moves: a polygon (`cv2.fillPoly`), its edge 2 to 3 px soft
- a dark figure before a pale wall: `ground.dark_figure(picture)`
- the empty place behind a standing camera: `fx.median_plate(row, mattes)`; for a curtain or a wall `fx.clean_plate`

Then use `fx.cut` and `fx.title_behind`, never a plain `x * a`: they take the colour of the old wall out of the single hairs. A piece with black sleeves before a black wall is not worth it; take another one.

## What the label says

**It names the picture that is seen, and that we changed it**: "Real video, our effects", "Photo, our effects", "Real page, our effects". 28 letters at most. `lay` writes it from the label of the ordinary cut. When that is too long for ", our effects" or names no video, photo, page or post, `lay` says LOOK: write one yourself (`labels`). **What we painted into a real picture counts too**: one lamp, a shadow, a light on the wall, a hole in the floor. However real the rest is, the label says "our effects", because somebody could take it for true. The label belongs to the picture that fills most of the screen, and the credit names every maker whose picture is seen, also behind a door that opens for half a second. Three things it has to say in your words (`labels`):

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
- **An older program with `S=page.SPLIT` or `ground.SPLIT`** in a film without `"upper": 60`: these are 1080 x 1214 now, the shot is 1080 x 1000, and `draw` stops. Write `T.size` (or `SPLIT_OLD`) there, and give the size to every move.
- **Label and picture drift apart** when a flight begins before the cut: `turns`. A part that gets shorter than 16 pictures by them jumps in the film: PROBLEM in `lay`.
- **Two pages or posts one after the other**, also joined by a flight: never. A real video plays clear and bright between them. Behind a page that follows an effect the film lays the ordinary picture of that moment, soft; blurred letters would look like dirt there.
- **Two effects at the same moment look cheap.** So do a flash without a cause, a glow round a title, an even zoom, a hole with a hard edge, a title without a shadow, particles, glitches, shaking without a hit.
- **A layer of another size than the whole screen**, or 8 bit, stops with a plain word. Nothing to draw is `None`, not an empty picture: it costs nothing.
- **Blur over a face** for more than three pictures: nobody sees who it is. Keep the fast part away from the words about the person.
- **A word whose moment has gone.** In another language a title can have been spoken before its shot begins. Leave it out, or take the word that is spoken there.
- **Many "real" videos repeat every third or sixth picture**, because they were made from 20 or 25 a second. Slowed down they hop: `page.Slow` and `ground.Slow` throw the copies out.
- **Fetch the fonts before the first piece** (`setup` does it). A piece keeps the letters it was drawn with.
- **The single pictures** of a shot lie in `folders.fast` while it is drawn: about 4 MB each on the whole screen, so 700 MB for 6 seconds; the layers are small.

## Before you call it done

Look at both sheets of every piece in every language, the whole screen first, and at three to five pictures in full size. Better: let somebody look who has not seen it.

1. Picture 0, 30, 50 and 74 of the opening: is the face whole on each of them, no letter cut or touching the edge, the name in its strap, the condition there from the beginning?
2. Is every event on the first picture of its word (`vfx times`)?
3. Every wide title at its last picture, every small line whole and there for 45 pictures (`vfx read`), every page at its nearest point?
4. Does anything stand under the captions, the label or the buttons?
5. Does the cut into the next picture jump? Is the end of the loop the beginning of the film?
6. Does only one thing happen at a time, does every movement begin and end softly, does every place stand for 75 pictures, or at least 45 when two share a sentence?
7. Is there rest round the presenter after every event, and are their eyes and mouth free?
8. Is there a moment that looks cheap, muddy, empty or frozen? Do it again, or leave the piece out: `vfx lay robot --without mind-te`.

## The files

```
fx.py        the library: light, camera, letters, flights, small lines, sheets
moves/       six finished moves; ground.py (a real floor in metres) and page.py (a post in a dark room) serve them
run.py       cuts, times, test, draw, keep, calm, turns   film.py  where a film lies, its words, its sounds, the stamp of a piece
layers.py    what goes over the edge; the whole screen for the eye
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
