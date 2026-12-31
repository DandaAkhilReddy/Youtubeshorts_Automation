# One day of a daily show

Three stories, two languages, six finished films: the way we do it every day. For your first film read [README.md](README.md) first; one film in one language is the same way with fewer names.

In this page: the day is `2026-01-31`, the workshop `w1`, the stories `robot`, `rocket` and `plastic` (choose names that say more, such as `robot-washes-dishes`), the clothes `blazer`. Every command is given in the repository's folder. **N** stands for `npm run news --`, so `N plan robot` means `npm run news -- plan robot`; or type it once:

```bash
N() { npm run -s news -- "$@"; }
```

## The day at a glance

| | What | Who | How long, for all | At the same time | It costs |
|---|---|---|---|---|---|
| A | choose, prove, write, second language, vote for the opening | team, then you | 70 minutes and your reading | D1, the workshop | tokens |
| B | record six voices | you | 15 minutes | | about 800 voice credits each on our plan, up to 1,300 on others |
| C1 | the presenter's clips, about 80 pieces | a graphics card | 40 to 90 minutes, waiting for a card included | C2, D1 | about 9 dollars, second tries included |
| C2 | direct three films with ordinary cuts | team, then you | 1 to 2 hours | C1, D1 | tokens |
| C4 | the effects, one film after the other; the doubt before the drawing | team, computer, then you | 40 to 60 minutes a story | C2 of the next story, D | tokens; free on your computer, or about 4 dollars for a rented one that paints and checks |
| D | covers, texts | team, then you | 10 minutes | C | tokens |
| E | draw, grade, repair, deliver, one story after the other | computer, team, you | 1 to 2 hours with rented computers, a night or longer without | | about 3 dollars and some traffic, or nothing |
| F | watch, publish, end everything that is rented | you | 30 minutes | | |

The times are ours, from December 2026, with rented computers for C and E. Two measured days, six films each: without effects about 14 dollars and four hours from the first text to the last film; with effects about 18 dollars, 3 a film, the first one ready after five hours and the last one after six. The voice comes on top, about 800 credits a film. **What waits for nobody:** each story goes its own way. As soon as one text is ready it is recorded; as soon as one voice is there its clips are ordered and its director begins. Nobody waits for the slowest story.

**What must never run at the same time** on one computer: two drawings, a drawing and a check of the same film, or the effects of two films. The tools wait for each other, but the computer gets slow and memory runs out.

## Before the first day

`N setup face`, `N doctor`, `news/config.json`, your portrait (`N face new`), and best the finished last sentence in every outfit ([presenter/README.md](presenter/README.md), part 6). It is one short sentence, "Thank you for subscribing to ...!", and it is in every film: once made, it costs nothing and has the best lips you can get. With several outfits make the sentence of tomorrow's outfit today, behind the day's clips on the same card: about 80 cents for two languages with two tries each. Once for all films: `N sounds`, 28 sounds out of free recordings. With rented computers also `N cloud check`, and once `N cloud vm prep` and `N cloud vm rehearse --go` (2 cents).

At the beginning of a day look at the free room: a film of two minutes in 4K takes about 2 GB for each language while it is made (pieces, joined film, copies), six of them 12 GB; less when you deliver, move away and clear one story after the other. A full disk makes empty pictures without any error.

## A. The texts

**A1. Choose.** By hand, or with `news/team/choose.js` (four finders, one editor; result in `news/work/days/2026-01-31/chosen.json`). You decide. A thin story is worse than no story. The newest story goes first wherever only one thing can be done at a time: voice, card, effects, drawing.

**A2. Write and prove.** With the team: the workflow `news/team/story.js` for all three stories at once ([team/README.md](team/README.md) shows the arguments and how to do it with another assistant). By hand, for each story:

```bash
N new 2026-01-31 robot --title "This Robot Washed 400 Plates" --name "1 This Robot Washed 400 Plates" --script news/work/robot.txt
N post <address of a public post> news/work/days/2026-01-31/robot/material 01-first-post
```

Keep your texts and pictures in `news/work/`: git never sees that folder. `--name` is how the finished file is called. Then fill in the second language, `PICTURES.md`, `proof.md`, `material.json` and `faces.json`. Look first for the face that everybody knows and for the real post ([RULES.md](RULES.md), sections 3 and 6). Write eight openings in each language and let three people who do not know the story choose (section 4): it costs nothing, and nothing decides more.

**A3. Meanwhile, the workshop.** One a day, one outfit for each: the last sentence has to be spoken in the same clothes as the film.

```bash
N shop w1 --outfit blazer      # without --outfit: the outfit of the day, when "first_day" stands in news/config.json
```

**A4. Read everything yourself**, sentence by sentence, beside `proof.md` and `VERDICT.md`. A native speaker reads the other language aloud. Then for each story:

```bash
N check 2026-01-31/robot         # has to say WORD FOR WORD and RIGHT
```

Read the two sentences of the opening once more as a tired stranger: does the first one hit, without a false fact in it, and is the second one proven word for word? Look at the printed table of the presenter's blocks: about 40 percent, the whole opening in the first one, the limit of the story and the condition of the hit on the screen. The film lasts 65 to 90 seconds, best 65 to 80. A wish in `faces.json` or one more marker is free now. A changed word after the recording costs a new voice.

## B. The voices

```bash
N record 2026-01-31/robot        # free: the price
N record 2026-01-31/robot --go   # SPENDS. Both languages
```

No account yet, or only trying the way? `N record 2026-01-31/robot --pretend` makes a free trial voice: a murmur with the times of the words. Everything up to `finish` works with it.

Give it no time limit and do not stop it. Then listen to `news/work/voices/robot/cut-en/voice.wav` and `cut-te/voice.wav` once: letters that are spoken one by one, names, numbers.

```bash
N begin w1 2026-01-31/robot --outfit blazer --short robot --clock "Sat 31 Jan 10:14"
```

`begin` also makes the pauses after the sentences longer (0.8 seconds, no film over 88 by it): the clips are ordered for this calmer voice. `--short` is the beginning of the names of the clips: another one for every film of the day. Exit code 3 and a line "LOOK" mean that a limit of the blocks cannot be kept: change what it names and give the same command again. Once clips are ordered, blocks and their markers are fixed: other blocks would be clips paid twice.

## C. Clips and pictures, at the same time

**C1. The clips.** The more in one order the cheaper: loading the model costs as much as five pieces. But do not hold back a finished story for a slow one.

```bash
N order 2026-01-31/roboten 2026-01-31/robotte news/work/orders-robot      # free
N cloud clips news/work/orders-robot --cards 2                            # free: the plan with minutes and dollars
N cloud clips news/work/orders-robot --cards 2 --go                       # SPENDS. Called again it goes on, nothing is made twice
N take news/work/orders-robot-clips 2026-01-31/roboten 2026-01-31/robotte
N lay w1 2026-01-31/roboten:robot:en 2026-01-31/robotte:robot:te
```

`N lay` needs a plan of the film: `N plan robot` before it. It measures how early the lips are in every clip, closes open lips at m, b and p, judges against real videos (LIKE REAL, GOOD, NOT GOOD ENOUGH; only LIKE REAL is shown: the others are made again, or a picture of the story takes their place), cuts the person out and lays the clip into the film. Cutting six films takes hours on a small computer; `N cloud cut` rents computers for it.

Read `news/work/clips/2026-01-31/roboten/judge.txt` and look at `mouths.jpg` beside it. Weak clips once more with another seed:

```bash
N takes weak w1 robot2 2026-01-31/roboten:robot:en    # makes the work 2026-01-31/robot2; then order, cloud clips, take as above
N takes choose 2026-01-31/robot2                       # the better take goes into the film's work; then "lay" once more
```

**C2. The films.** The clips may still be on the card: a grey figure stands in their place. With the team: `news/team/film.js`, three members a film (director, reviewer, repairer). By hand: write the `shots` into `news/work/w1/data/robot/film.json`; `N last robot` then makes the end (the cards of your accounts, the way back into the first picture).

```bash
N bring robot
N maps robot
N plan robot
N stills robot en all
N check robot en
N check robot te
```

**C3. You look** at every film with its ordinary cuts:

- every sheet of every film, both languages; the first three seconds every 5th picture; every map flight every 6th
- the first picture: the famous face, whole, large, with open eyes, its name beside it, the hit as the title with its condition under it; the real post before second 15
- every picture fills its place, the whole screen or the upper 60 percent above the presenter: nothing empty, no title over a face, no head cut off
- slow: one place and one event for a sentence, 2.5 to 5 seconds a picture, about 24 in a film of 78 seconds, never two pages one after the other, no flash
- from the what-if question on only new pictures; then the cards; then the way back into the first picture
- the line `real: N percent` of the plan: 90 is the goal, under 75 is wrong
- after the clips have come: `N look w1 robot en`, above all where the presenter comes and goes
- `N subtitles robot en` and `te`: "the whole spoken text in its order". Found after the drawing, a wrong caption costs a second drawing.

**C4. The effects** (free). The ordinary film is final now: a cut that moves later makes its effect wrong. With the team: `news/team/effects.js`, one film a run, about 40 to 60 minutes for both languages. By hand:

```bash
N vfx cuts robot                 # freezes the cuts
N vfx mattes robot 03-robot-a    # cuts a person out of a piece: letters can stand behind them
N vfx times robot hook           # the words of a shot with their pictures
N vfx test robot hook en every:8 # a sheet to look at: neighbours look nearly the same
N vfx draw robot hook en         # only when the sheet is right: a changed program is painted again from the first picture
N vfx keep robot hook en 40-60   # after a small change of a drawn shot: "draw" then paints only these pictures
N vfx read robot                 # does every small line stand long enough to be read?
N vfx turns robot                # does the label change where the picture changes?
N vfx lay robot                  # the pieces take the place of their shots
N plan robot
N check robot en
N kit w1 mix robot en            # the voice has to be 17 dB over the rest in the middle, 9 at its tightest
```

Where they belong, and what is never allowed: [RULES.md](RULES.md), section 22; how they are made: [vfx/README.md](vfx/README.md). **Little time?** Only the opening, the real post, the question and the way back: about 25 minutes. A piece that is weak is left out (`N vfx lay robot --without number-te`), the ordinary cut is there. After any change of the film: `N vfx off robot`, change it, plan it, `N vfx lay robot`.

Meanwhile, for all stories: `news/team/still-true.js` looks whether anything has happened since the recording. A label costs nothing now.

**C5. The doubt before the drawing.** First `N measure robot en` and `te`: it counts what can be counted, and every line LOOK is a question to you. Then `news/team/doubt.js`, or yourself with the eleven faults of [RULES.md](RULES.md), section 19, in hand. Then the opening in full size, pictures 0, 30, 50 and 74, and once more `N subtitles`. Most of the faults that cost us a round of repair could have been seen on these stills.

## D. Covers and texts

**D1. Faces** for the covers come from the presenter's own finished pictures in the clothes of the day, never from a picture model. Best are those of the finished last sentence, because they are whole; the pictures inside a film are cut smaller:

```bash
N covers news/work/faces-2026-01-31 news/work/presenter/me/outfits/blazer/lines/en/thanks/cut news/work/presenter/me/outfits/blazer/lines/te/thanks/cut
```

Look at `faces.jpg` there. **D2.** The covers and posting texts: `news/team/package.js`, or by hand ([RULES.md](RULES.md), sections 17 and 18): the famous person large, the presenter in a panel of their own, 2 to 5 big words; the text begins with the opening of the film. They lie in `news/work/days/2026-01-31/robot/posting/` as `en.md`, `en.jpg`, `te.md`, `te.jpg`. The text names every source and says that voice and face are made with AI.

## E. Draw, look, deliver: one story after the other

**E1. Draw.** On your own computer `finish` draws by itself: go on with E2, best overnight. On rented computers, one group a story:

```bash
N cloud draw run --shop w1 kit robot en te                       # free: the plan
N cloud draw run --go --budget 3 --shop w1 kit robot en te       # SPENDS
```

Good is only "N of N pieces are here". When pieces are missing give the same command again: only they are drawn.

**E2. Finish**, for each language:

```bash
N finish robot en --tabs 2
```

It ends with READY or names every fault. `python3 news/tools/motion.py robot en` says whether the film is calm. Then look at all sheets in `news/work/w1/data/robot/en/out/sheets/`, and at the mouth in a sentence you are not sure of: `N mouths robot en S3`.

**E3. The ten checks.** `N watch robot en` makes sheets for your own eyes; the team makes its own in `news/work/watch/robot/en`, and again after every repair. `news/team/grade.js`: a viewer who has never seen the film, a checker who looks for news once more, a doubter whose number counts. Ten points for each check of [RULES.md](RULES.md), section 19. **Only 100 is finished.** Under it: E4, then a new viewer who is not told about the first number; at most three rounds. Then you decide, with the true number in hand. Without a team ask a friend three things: who do you see after 3 seconds and what is unbelievable, where would you swipe on, what is wrong? `news/team/viewers.js` is the quick look without a number. About half of all reported faults are misreadings of a small picture: prove each one first.

**E4. Repair** what is proven (`news/team/repairs.js`, or by hand), never the blocks S1, S2, ... or their markers:

```bash
N repair what robot en           # names the pieces your change touches
N stills robot en rinse          # look at the changed picture
N finish robot en --tabs 2       # draws only these pieces and joins again
```

A film that was drawn with `--hd` is repaired with `--hd` too; `repair what` prints the right line. With effects in the film: `N vfx off robot` before the change, `N vfx lay robot` after it. A fault that one language shows is repaired in both before anything is drawn. After a tiny repair (one title, one crop) `news/team/last-check.js` is enough instead of a whole round.

**E5. Deliver and clear.**

```bash
N deliver robot en
N deliver robot te
N deliver check 2026-01-31       # opens every film from outside once more
N repair clear robot en          # when the disk is full: a later repair takes the finished film apart again
```

## F. The end of the day

1. **You watch each film once from beginning to end, with sound.** No tool hears a wrong word.
2. You publish: film, cover, title and text from `news/work/finished/2026-01-31/<lang>/`, the label for synthetic content on.
3. Is something still true that was true this morning? When the last look for news is older than 6 hours, look once more before you publish.
4. `N cloud running` has to say that nothing is rented any more, `N cloud cost` what the day cost. `N cloud down` ends everything.
5. Write down what went wrong twice, as a rule with its reason, in [RULES.md](RULES.md) or in the order of the team. That is how these files came to be.

## When something fails

| What you see | What to do |
|---|---|
| `check` does not say WORD FOR WORD | somebody changed a word: put it back, or write the correction with its reason into `corrections.json` (`N help check`) |
| the recording broke off | do **not** simply record again: `news/work/venv/bin/python news/tools/restore_take.py` lists takes that are paid but did not arrive, and brings them back for nothing |
| `begin` ends with "LOOK", exit code 3 | another wish in `faces.json`, or one more marker before a sentence, in every language; the same command again. `--anyway` takes the blocks as they are |
| no graphics card comes | waiting is free. After 30 minutes stop it (Ctrl-C calls the order off), then another kind: `--card A10`, or `--on azure` |
| a clip is GOOD or NOT GOOD ENOUGH | one or two other seeds (`N takes weak`). After three seeds a person decides: take the best, or leave this block out when it is in the middle and nobody is then away for more than 13 seconds |
| the lips come late or early in the whole film | the clips lie at an old place: `N lay` once more for this film. Look at `N lips robot en` |
| `plan` says PROBLEM | it says in plain words what to change. Never draw a film with a problem |
| "no room", "memory" | it waits half an hour by itself. Clear old films (`N repair clear`), fewer tabs (`--tabs 1`) |
| `finish` broke off | the same command again: drawn pieces are kept |
| FAULT "dark" or "still" at a place that is right | look at it, then `--dark-ok 1311-1506` or `--still-ok 300-420`: remembered for this film |
| rented computers are gone or hang | the same command again goes on; else `N cloud down`, then look with `N cloud running` |
| an effect comes late, or its label names the wrong picture | a cut moved after `N vfx cuts`: freeze them again, draw that shot again, `N vfx lay` |
| an effect is not laid in | the last line of `N vfx lay` says why: not drawn, another length, or older than its program or words. `N vfx draw` makes it anew |
| a sound of an effect covers a word | `N kit w1 mix robot en` measures it: make the sound that lies in the word 5 dB lower in `<shot>_sound.py`, then `N vfx lay`, best **before** the film is drawn |
| `vfx lay` says PROBLEM: only so many pictures long after its turns | a part of a piece under 16 pictures: the kit would move its cut and the picture would jump. Another "turn", or one part less |
| a film feels hectic | `python3 news/tools/motion.py <film.mp4>` names the seconds: fewer events there, longer movements, no flash |
| `verbatim` or `check` speaks of an older ending | a call to comment, follow or share is in the text: take it out, or put it small and unspoken on the picture |
| a fault is found after the delivery | `film.json`, `N repair what`, `N repair back`, `N finish`, `N deliver` |

**What was paid is never made twice:** voices, clips, blocks. When you are not sure whether something was ordered already, ask the tool without `--go`: it says what is there.
