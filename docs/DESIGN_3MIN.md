# How a 3-minute Short moves

The pieces of a 3-minute Short on the white board (`sketch`) and the dark board (`blackboard`) move by numbers measured, frame by frame, from two hand-drawn reference explainers. Only our own numbers are kept here; the reference videos and their frames are not in the repository.

The numbers live in one place, `BOARD_MOTION` and `BOARD_TEMPO` in `src/video/templates/tempo.ts`, and `tests/scenes/boardMotion.test.ts` holds each piece to them (the state at given frames). A 59-second Short has none of this: its tempo (`STEADY_TEMPO`) names no motion of a board, and it moves exactly as it always did.

Frames are at 30 a second.

| Piece | How it moves | Where |
|---|---|---|
| **travel** (a message on an arrow) | One speed, no easing: 11.3 px a frame (338 px a second), so the time follows the length of the arrow, held to 18 to 54 frames. It fades in over 5 frames while already moving and out over its last 5, and stops 28 px short of the end of the arrow. The arrow does not change while a message is on it. A reply (a message that turns back along the arrow it came by) leaves 10 frames after its request has gone. A burst is a stream: one message every 15 frames. | `diagram/state.ts` (`wayOf`, `burstGapOf`), `hopLengths` in `diagram/layout.ts` |
| **arrival** (the box a message reaches) | Its ring starts 1 frame after the message has gone: up over 10 frames easing out, 4 held, down over 10. The box keeps its size. | `diagram/state.ts`, `NodeCard.tsx` |
| **ping ring** (a `pulse` step on a box) | A whole ring: it starts at 1.55 times its size at rest and 12% strong, closes to rest over 10 frames easing out while it brightens, holds 2, and opens to 1.5 times over 10 frames easing in while it fades. 22 frames, centre fixed. | `NodeState.ping`, `design/sketch/Shell.tsx` |
| **highlight** | In over 18 frames easing out, out over 15. It holds until the storyboard's `clear`. Nothing it marks changes size. | `diagram/state.ts` |
| **line draw-on** | 17 frames along the curve browsers call "ease". Its label fades in over 3 frames from frame 2. | `diagram/state.ts`, `edgeLabelFade` |
| **box enters** | No scale. The outline is drawn over 12 frames easing out; the icon and the label fade in over 4 frames from frame 4. | `diagram/state.ts`, `enterInk` in `Shell.tsx` |
| **pop** (a badge) | 7 frames from the middle, no travel: size 0.90, 1.00, 1.012, 1.012, 1.006, 1.003, 1.00; strength 0.4, 0.9, then 1. | `popAt` in `kit/anim.ts` |
| **count** (a number on a box) | The badge fades in over 4 frames where it stands, at its size, then the number counts over 66 frames along "ease". It never moves or scales. | `badgeAt` in `diagram/state.ts` |
| **agenda card** | Whole, on its cue: opacity over 4 frames at one rate, and a rise of 8% of its own height over 8 frames, quick at first (easeOutQuint). A tag with a cue of its own fades in over 4 frames where it stands. | `boardCards` in `cards/state.ts` |
| **sweep** (the highlighter over the titles) | A stroke of 21 frames, easing in and out; the next stroke starts 10 frames after the one before. | `cards/state.ts` |
| **recap tick** | The tick starts 5 frames after its cue, fades in over 8 frames and grows from 63% of its size to all of it in 3, never past it. What to remember fades in whole over 6 frames. A card that is done settles to 70% over 14 frames once the next card is talked about. | `cards/state.ts`, `design/sketch/PartCard.tsx` |
| **dim** | To 40% over 14 frames easing out (half of the drop in the first 3 frames), back the same way. Every piece drops to the same level. The header never dims. | `dimTo` in `theme.ts` |
| **scene change** | The old picture leaves by opacity only, over 11 frames easing out. The board is empty for 4 frames inside a part and 15 where a new part, or the recap, starts. A picture shown whole fades in over 14 frames easing out; one that is built comes on its words. Nothing slides. | `sceneFade` in `scenes/transition.ts`, `partOpenings` in `Short.tsx` |
| **section line** (header) | The words fade in place at one rate: one line out over its last 6 frames, the next in over its first 6. Its underline is drawn over 18 frames easing out. | `chrome/sections.ts` |
| **code panel** | Whole, by opacity over 4 frames. A line fades in whole over 11 frames easing out; several shown at once take 6 frames each, 4 apart. | `code/state.ts`, `design/sketch/Code.tsx` |
| **code mark** (the band on the spoken lines) | On in 1 frame, and every other line drops to 34% in that same frame. It jumps to other lines in 1 frame and goes in 1. A note fades in whole over 6 frames at one rate. | `code/state.ts` |
| **underline** (under the label of a highlighted box) | Drawn as far as its highlight has risen: 18 frames easing out, two thirds of it in the first 5 or 6. | `Shell.tsx` |

Ours, and kept: the slight boil of idle hand-drawn lines, the marker loops round notes and stored rows, the subscribe tap, the marks at the top and the bottom of the frame.

Not built yet: a dot riding the tip of a line being drawn; a frame round the card of the part being taught (the header's section line names the part instead); the number of a recap card giving way to its tick (our tick has a square of its own at the right of the card); the left bar of the code band; the pop of a tick or cross a message leaves on a box, and of notes and stored rows, which keep their own motion. The `sequence`, `ring` and `log` pictures move in a 3-minute Short as they do in a 59-second one.
