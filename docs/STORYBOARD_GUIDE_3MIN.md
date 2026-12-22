# Storyboard guide: the 3-minute Short

This is the chapter for a storyboard of **schemaVersion 2**: a 3-minute Short of 150 to 179 seconds, in `content/shorts3/<topicId>.json`. Read `docs/STORYBOARD_GUIDE.md` first. Everything it says about cue markers, the pictures `diagram`, `sequence`, `ring` and `log`, their layout rules, on-screen text, language, accuracy and the YouTube text holds here too. This chapter says only what is different. A 59-second storyboard (schemaVersion 1, `content/storyboards`) can use none of it.

Every 3-minute Short follows one template, the owner's of 14 December 2026: **one question, asked in the hook, answered by the whole video, and never a plan read aloud.** It is read as the owner chose on 15 December: with a few delivery tags that tell the voice how to say a line, and an ending heard slow and curious (section 8.7). Sections 3 to 8 are the template, for the writer of the narration and the author of the pictures alike; section 9 is what `validate --format short3` checks of it.

The models:

- `tests/fixtures/shorts3/the-template.json`: video 1, "What Is MCP?", remade on the template, with its delivery tags. It validates with no error and no warning for the channel's voice as it is heard, and its layout has nothing to say. Section 4 quotes it scene by scene. It was lengthened on 21 December 2026, when the owner asked that every 3-minute Short play 2:45 to 3:00, to the budget of section 10, 2,680 to 2,710 characters for that voice: its worked example gained steps: the input schema of the tool, the request and the result as a few lines of JSON, and the order's status in the shop's database.
- `tests/fixtures/shorts3/every-picture.json` (every picture, no warning) and `tests/fixtures/shorts3/load-balancing.json`: models of the pictures and the budget. Both are older than the template, as are the three videos handed over on 13 December in `content/shorts3`: their agenda, their spoken part numbers and their counted recap are what the template removed.

## 1. What is different

| | 59-second Short | 3-minute Short |
|---|---|---|
| File | `content/storyboards/<topicId>.json` | `content/shorts3/<topicId>.json` |
| `schemaVersion` | 1 | 2, with `"format": "short3"` |
| Length | exactly 59.000 s | as long as its narration: 150 to 179 s |
| Scenes | free | 8 to 28, each with a `role`, in the order of the template |
| Parts | none | 2 to 4 `parts`; the header writes the one being taught as a quiet chapter line, by its title, never numbered |
| Pictures | `diagram`, `sequence`, `ring`, `log` | those, and `code`; the `agenda` and `recap` cards are for older storyboards only |
| Diagram | whole from the start | built as it is explained; a `count` step, a `stamp`, radio and fiber links and locked messages |
| End | the channel's end card | the subscribe card, over the outro, to the last frame |
| Commands | as in the guide | the same, each with `--format short3` |

## 2. The fields

```json
{
  "schemaVersion": 2,
  "format": "short3",
  "topicId": "what-is-mcp",
  "title": "What Is MCP?",
  "kicker": "MCP",
  "hook": "Only writes words. Finds orders?",
  "parts": [
    {"id": "reach", "title": "Out of reach"},
    {"id": "plug", "title": "One plug for every app"},
    {"id": "follow", "title": "Follow order 42"}
  ],
  "terms": ["model", "connector", "server", "protocol", "MCP", "tool"],
  "scenes": [],
  "youtube": {"en": {"title": "", "description": "", "tags": [], "hashtags": []}}
}
```

(The scenes and the YouTube text are left out here.)

- `topicId`, `title`, `kicker`, `persona` and `youtube` are as in version 1. The title and the kicker are in the header from the first frame.
- `hook`: the written hook line. It is written large in marker on a sticky note at the top of the stage, word by word as the voice says each word, and stays up until "Here's how." ends the hook; the why scene writes it again as it asks it back, and the recap ticks it (section 8.8). It says the spoken question, shortened, in its own words: at most 6 words and 34 characters ("Only writes words. Finds orders?"). Keep to words the question says, so that each is written as it is said. Never a second riddle.
- `hookWritten` and `hookKey`: style 2 (opt-in): use only when the task asks for style 2. `"hookWritten": "whole"` puts the whole written question on its note on the first frame, and a highlighter runs under each word as the voice says it (`"spoken"`, the default, writes it word by word). `hookKey` is words of `hook` as they stand in it, at most 24 characters ("real order"), written in the accent colour wherever the question is.
- `style`: style 2 (opt-in): use only when the task asks for style 2. `"style": 2` presses the subscribe button, the small one during the `subscribe` scene and the one on the closing card, on the word "subscribe" of their narration, in Latin or native script (a narration that does not say it keeps the usual press). It also draws the video so that nothing breaks up on a phone: neighbouring diagrams cross-fade with no empty board between them and the boxes both draw alike glide over, a box fades out with its badge, arrows that join boxes of a row keep room to read as arrows, the heads that come into one side of a box stand apart, a code highlight waits for the lines it is pulled across, the lane's subscribe button is larger and the plush keeps out of its way, the recap dims less under its prescription, and the next case's note stays on over the closing card.
- `parts`: each is `{id, title}`, the title at most 22 plain Latin characters. The header's chapter line writes the title of the part being taught, and no number. Name them like chapter labels a viewer would understand ("Out of reach", "One plug for every app", "Follow order 42"), not "The problem" or "How it works". The narration never says them.
- `terms`: the words the video teaches, as the narration says them: at most 10, each at most 24 characters. The hook's question says none of them, and a teach scene says each one (section 7).
- `scenes`: each is `{id, role, part?, visual, narration, photo?}`. `role` is one of `hook`, `agenda`, `teach`, `subscribe`, `why`, `recap`, `next`, `outro`. `visual` is one of `diagram`, `sequence`, `ring`, `log`, `agenda`, `recap`, `code`.
- `photo` (optional, on a scene): a photo-real picture of the real thing the scene is about (a person on a sofa with a phone, a street with a cell tower, a data-centre aisle), drawn full frame behind the scene, under the header and Dr. Punch; the scene's picture is drawn over it as clean overlays (each box on a white card, each line on a halo), in the same places. `{"src": "sofa.webp", "focus": {"x": 0.5, "y": 0.4}, "motion": "push", "dim": 0.2}`: `src` is a file in `public/photos/<topicId>/` (.jpg, .jpeg, .png or .webp); `focus` (0 to 1 across and down, the middle when left out) is the point kept in the crop and pushed towards; `motion` is one of `push`, `pull`, `pan-left`, `pan-right`, `drift`, `still` (`push` when left out; `drift` zooms in slowly with a roll of the camera of at most 0.8 degree, as if held by hand); `dim` (0 to 0.6) darkens it, the look's own when left out. Consecutive scenes with the same photo are one slow shot; a new photo crossfades in. A storyboard-level `photo` gives every scene's photo what it leaves out, and with a `src` is the photo of every scene that names none; `"photo": false` keeps a scene on the board. `validate` refuses a photo that is missing, does not decode, or would be enlarged more than 1.25 times to fill the 1080x1920 frame at its largest (1080x1920 or larger is right). A scene without one is drawn on the board as before.
- A photo that lives (all optional, on a scene's `photo` or the storyboard's): a still photo reads as "just an image"; these make it read as video. `strength` is one of `soft`, `medium`, `strong` (`medium` when left out): how far the camera moves, a zoom of 1.06, 1.12, 1.18 at its largest, a pan as far as that zoom has room for. `fg` is a cut-out of the photo's subject (a PNG or WebP with a clear background, the same size in pixels as `src`, in the same folder): drawn over the photo and moved further by the same motion (its zoom 0.08 past the photo's; in a pan it slides with the photo and only grows), it stands out from what is behind it, as in a 2.5D shot; a background with the subject painted out is best under it. A cut-out joined to something that stays in the photo (a hand on a sleeve, a fingertip on a screen) slides at the joint: leave `fg` out for those. `ambient` is one of `rain`, `lights`, `glow`, `dust`, `none` (`none` when left out): what floats between the photo and its cut-out, under the overlays: `rain` for a wet street at night, `lights` for soft out-of-focus city or office lights, `glow` for a face or a desk lit by a screen (it pulses about the `focus`), `dust` for a quiet room or a data centre in a beam of light. `src` may also be a clip (.mp4 or .webm, H.264 or VP9, at least 720 px wide, a tall 9:16 one is best: enlarged more than 2 times it is reported as soft): it plays muted under the scene from the start of its shot, frame for frame, with the same crop, motion, dim and scrim, and holds its last frame when the shot is longer (`validate` warns), or starts again with `"loop": true`. Pick one photo per idea, not per scene: a shot of three scenes with one slow move reads as film; a new photo every scene reads as a slideshow. Example: `{"src": "night-gate.webp", "fg": "night-gate-fg.webp", "focus": {"x": 0.6, "y": 0.62}, "motion": "push", "ambient": "rain"}`.
- The episode number in the header comes from `content/lessons.json`, by `topicId`. A topic that is not listed there has none.
- The YouTube text must not call the video a 59-second one: `validate` warns on "59 seconds", "59s" and "59-second".

## 3. The template: one question, one answer

### 3.1 The viewer and the promise

**The viewer** uses ChatGPT or Claude and has never heard the words the video teaches. They are on a phone, they did not choose this video, and they can swipe away at any second.

**The promise.** The video is one answer to one question. The hook asks the question. Every scene after it moves the answer one step forward. The `why` scene asks the question back, the `recap` answers it, and the `next` scene opens the next question, which the outro promises the next video answers.

**Three laws:**

1. **A question first.** The first words are the question, and nothing comes before it.
2. **Never announce the structure.** No plan, no part numbers, no count of what is left. The story moves by questions and by "but" and "so". The header's chapter line and the changing board show where we are, silently.
3. **Every word a newcomer can follow.** Plain words. A new word gets a short explanation the first time, and the picture shows it on the same word.

### 3.2 The order of the scenes

| Scene | `role` | What it does | Usual picture |
|---|---|---|---|
| first | `hook` | The question, then the hook line: "Want to know how? Here's how." (section 5) | A `diagram` built on the words (`"build": true`) |
| then | `teach` | The story: the answer, one step at a time, part by part | `diagram`, `code`, `sequence`, `ring`, `log` |
| among them, once | `subscribe` | The channel's subscribe line, right after the first payoff (section 8) | The picture of the part it sits in |
| fourth from the end | `why` | Asks the hook's question back, in one short question (section 8) | The hook's two sides again, the rest dimmed |
| third from the end | `recap` | Answers it in plain sentences, with no numbers (section 8) | The story's `diagram`, replayed once |
| second from the end | `next` | The open question the next video answers (section 8) | A small `diagram` |
| last | `outro` | "Want to know?", the next video's name, and the ask to subscribe (section 8) | Any: the closing card covers it |

Rules of the order:

- `validate --format short3` refuses any other order. There is **no `agenda` scene**: go from the hook's "Here's how." straight into the first step of the answer. (A storyboard voiced before 14 December may have one as its second scene; a new narration may not.)
- Every `teach` scene names its `part`. Parts are taught in the order of `parts`, each in one unbroken run of scenes, each by at least one `teach` scene. The `subscribe` scene may name one, to keep that part's picture on the board. No other role may.
- There is exactly one `subscribe` scene, among the `teach` scenes, and one `why` scene, right before the `recap`.
- **The outro's picture is not seen.** The full subscribe card comes on the outro's first word and stays to the last frame; the picture under it is cleared. Put nothing the viewer has to read in it. Give it a step at `"@start"` all the same.
- A small subscribe button is tapped in the strip under the picture during the `subscribe` scene. The picture stays.
- **Every Short is also a chapter of its day's lesson** (`content/lessons.json`, `yts lesson`): one long video of the day's three Shorts, cut from their recorded takes. A day is one concept: video 1 explains it, video 2 its network layer (where the seconds go), video 3 its hardware layer, each ending on the question the next one answers. It leaves the `subscribe` scene out of every chapter but the first, and the `next` and `outro` scenes out of every chapter but the last; it keeps the `why` scene in every chapter, as it keeps a `teach` scene. So the `subscribe` scene adds nothing to the picture that the scene after it goes on from, the `recap` closes what the Short teaches, and the `hook` of the next Short may ask back the question this `next` line poses.

### 3.3 The story

One running example, one question, and a chain of fixes. Every idea arrives as the fix for the problem just shown, and every step changes one thing in the picture.

1. **Start.** The limit that makes the question hard, and the running example, anchored once: who, what, and one concrete value.
2. **The obvious way.** The fix a person would try first, and what it costs, shown as a count or red lines.
3. **The turn.** A question in the viewer's words, one everyday comparison, then the better idea, **shown before it is named**.
4. **Subscribe.** The line, now that something has been delivered.
5. **Name it.** The term, with a gloss of three to six words, and why it matters.
6. **Re-hook.** Call back the hook's limit and ask again: "But <the limit>. So how does it <the hook's verb>?"
7. **Follow the example.** One hop per sentence. The example's value travels through the picture.
8. **Payoff.** The example completes, in words anyone understands.
9. **Why, recap, next, outro.**

### 3.4 Beat by beat

When each beat comes and how many scenes it takes. The times are video 1's (section 4), as the budget estimates it at the voice's pace, its ending as recorded and every pause of its tags included, for a video of about 178 s; a longer or shorter video moves them with its length, and keeps their order and the windows `validate` holds.

| Beat | Scenes | In video 1 | What it does |
|---|---|---|---|
| Hook | `hook` | 0:00 to 0:07: `hook` | The question and the hook line: 95 to 149 characters |
| Start | 1 or 2 `teach` | 0:07 to 0:20: `model`, `shop` | The limit in plain words, and the running example, anchored once |
| The obvious way | 2 `teach` | 0:20 to 0:37: `connector`, `pileup` | The first try, then its cost on the board. Bridges: "So ...", "Now add ..." |
| The turn | 1 or 2 `teach` | 0:37 to 0:52: `fix`, `server` | A question, one everyday comparison, the fix shown, then named in a word |
| Subscribe | `subscribe` | 0:52 to 0:55: `ask` | The channel's line, word for word. It starts between 0:40 and 1:05; aim for 0:50 to 1:00, right after the fix is shown |
| Name it | 2 or 3 `teach` | 0:55 to 1:21: `three`, `name`, `swap` | The fix at full size, its name with a gloss, why it matters |
| Re-hook | 1 `teach` | 1:22 to 1:30: `rehook` | The hook's limit said again, and a new question |
| Follow the example | 4 or 5 `teach` | 1:31 to 2:14: `list`, `tool`, `request`, `consent` | One hop per sentence; the value travels in the picture |
| Payoff | 1 `teach` | 2:14 to 2:28: `answer` | The example completes, in words anyone understands |
| Why | `why` | 2:28 to 2:32: `why` | The hook, asked back: 40 to 80 characters |
| Recap | `recap` | 2:32 to 2:42: `recap` | The answer, in three or four sentences with no numbers, while the path replays: 140 to 260 characters |
| Next | `next` | 2:43 to 2:48: `next` | What the example just did, the twist, a short question: 55 to 70 characters, then a [long pause]; with the outro, heard for 13 s or more |
| Outro | `outro` | 2:49 to 2:56: `outro` | The ask, the next video, then subscribe: its words spoken for 6.2 to 7.3 s as recorded, which is how the ending is heard |

## 4. Video 1, scene by scene

Video 1 remade, `tests/fixtures/shorts3/the-template.json`, follows the story above. Its parts are "Out of reach", "One plug for every app" and "Follow order 42"; its `terms` are model, connector, server, protocol, MCP and tool. With its cue markers left out it says, its delivery tags in square brackets as the voice is sent them (section 8.7), with each scene's spoken characters, tags not counted, and when it starts by the estimate:

| Scene | `role` | What it does | Narration | Characters | Starts |
|---|---|---|---|---|---|
| `hook` | `hook` | The question, then the hook line | [curious] Can an AI that only writes words find a real order in a real database? [pause] Want to know how? Here's how. | 100 | 0:00.3 |
| `model` | `teach` | The limit, in plain words, with a gloss for the first new word | Inside every AI chat app is a model, the AI that writes the replies. It reads and writes text. | 94 | 0:07.3 |
| `shop` | `teach` | The running example, anchored once: who, what, one concrete value | Say you run an online shop. Its orders sit in a database, like order number forty two. The model can't reach them. | 114 | 0:13.4 |
| `connector` | `teach` | The obvious way: the fix a person would try first | So someone writes a connector, custom code from this app to this database. Your files, and your code on GitHub, need two more. | 126 | 0:20.8 |
| `pileup` | `teach` | What it costs, counted on the board | Now add a second AI app, one that helps you write code. It needs three connectors of its own. Two apps, three systems: six connectors. | 134 | 0:28.9 |
| `fix` | `teach` | The turn: a question in the viewer's words, and one everyday comparison | [curious] So how do you stop rewriting the same code? Phones had all kinds of chargers, until USB-C gave them one shared plug. | 116 | 0:37.5 |
| `server` | `teach` | The fix, shown before it is named | AI apps got the same idea. One small program sits next to your database: a server. Every AI app plugs into it the same way. | 123 | 0:45.0 |
| `ask` | `subscribe` | The subscribe line, right after the first payoff | If this is helping, tap subscribe. | 34 | 0:52.9 |
| `three` | `teach` | The fix at full size | Do the same for your files and for your code on GitHub. Three servers, each built once, for every app. | 102 | 0:55.3 |
| `name` | `teach` | Its name, with a gloss, and the comparison once more | That shared way of plugging in is called a protocol, a set of rules. [pause] This one is MCP, the Model Context Protocol: a USB-C port for AI apps. | 139 | 1:02.0 |
| `swap` | `teach` | Why it matters | Its rules are public and free, so any AI app can use them. Anyone can build a server for them, in any language. Switch to another app, and the same servers still work. | 167 | 1:11.4 |
| `rehook` | `teach` | The re-hook: the hook's limit said again, and a new question | But the model only writes words. [curious] So how does it get your order? The server offers tools: actions the model can ask for by name, like find order. | 144 | 1:22.0 |
| `list` | `teach` | Follow the example: one hop per sentence | First, your app asks the server which tools it has. Back comes a short description of each one, in plain words the model can read. | 130 | 1:31.2 |
| `tool` | `teach` | One step closer: the panel of code | Here's one, called find order. Its description tells the model when to use it. Its input is an order number, like forty two. This shape is its input schema, and the model has to follow it. | 188 | 1:39.5 |
| `request` | `teach` | The worked example: the value travels the picture | Now you ask: where is order forty two? The model reads the tool list and writes one short request: find order, forty two. It is a few lines of JSON: the tool's name and its input. It runs nothing. It only writes. | 212 | 1:51.4 |
| `consent` | `teach` | The next hop | Your app should check with you first, since a tool can change real things. You say yes, and the app sends the request to the server that has the tool. | 150 | 2:04.8 |
| `answer` | `teach` | The payoff, in words anyone understands | The server runs find order and looks the order up in the shop's database. Its status there says shipped. It sends back the result, as a few lines of JSON too. And your AI tells you: [pause] order forty two shipped yesterday. | 216 | 2:14.4 |
| `why` | `why` | The hook, asked back | [curious] So how did an AI that only writes words find a real order? | 58 | 2:28.5 |
| `recap` | `recap` | The answer, in plain sentences, with no numbers | [calm] It wrote one short request. Your app carried it to a server, and the server found the order. One server per system, built once, for every app. That shared plug is MCP. | 167 | 2:32.5 |
| `next` | `next` | What the example just did, the twist, and the open question | [thoughtful] Order forty two came back in seconds. [pause] But where did those seconds go? [long pause] | 69 | 2:43.1 |
| `outro` | `outro` | The ask, the next video, then subscribe | [curious] Want to know? [pause] Watch the next video: where the seconds go. [warmly] Subscribe to Doctor Punch so you don't miss it. | 105 | 2:49.5 |

At the voice's pace it is 2,688 spoken characters and about 178 s by the estimate, which the voice's takes so far would play in 167 to 177 s (section 10). The question ends at about 4.6 s, the first teaching sentence starts at about 7.3 s, the subscribe line at about 0:52.9, and its ending, the next scene and the outro, is heard for about 13.7 s.

## 5. The hook

### 5.1 The formula

> **Can + <something the viewer already uses or knows> + <doing something that sounds impossible for it>?**
> **Day <the day, in words> of learning AI, from zero to hero.**
> **Want to know how? Here's how.**

Then straight into the story: no plan, no promise of parts. Video 1, as it was handed over before the day line: "[curious] Can an AI that only writes words find a real order in a real database? [pause] Want to know how? Here's how." With it, on day one: "Can an AI that only writes words find a real order in a real database? Day one of learning AI, from zero to hero. Want to know how? Here's how."

### 5.2 The question

| Rule | Why |
|---|---|
| One sentence, ending on "?". | `validate` refuses anything else. |
| Opens with "Can". "Could" or "What if" also work. Never "Why": a why question starts a lecture, and "Want to know how?" cannot follow it. Avoid "How": then "how" is said three times. | The hook line confirms the answer is yes. |
| 12 to 16 words, never more than 18: about 4 to 6 seconds. | A viewer from the feed takes it in at once. |
| Only words a newcomer has: AI, chat app, your order, your files, your chat, database, server at most. No acronym but AI (USB, USB-C, TV, PC and OK are known too), and none of the storyboard's `terms`. | An answer that ends on an unknown word loses everyone. |
| Concrete: one real thing the viewer can picture (a real order, your whole chat). Never "connect to everything", "systems", "integrations". | A vague gap makes confusion, not curiosity. |
| A paradox whose two halves both stay true after the answer. "Only writes words" stays true: the AI writes a request. Never a half the answer takes back ("can't reach your database" stops being true once it can). | The viewer must not feel tricked. |
| Literally true: check it against the specification of the topic before writing it down. | A hook the video does not pay off is clickbait, and trust goes. |
| The whole video answers it: the `why` scene asks it back, and the `recap` answers it. Do not hook on something the video never shows, however spectacular. | The video delivers what the opening promised. |
| In a series, it asks back the open question of the `next` scene of the episode before, as if for the first time. Never "last time", a greeting, the channel's name or an episode number. | Each ending makes the viewer curious about the next video, and the next video pays it off. |
| A new question every video. The hook line stays; the question never repeats its shape word for word. | The same question every day wears thin. |

### 5.3 The day line and the hook line

> **Day <N> of learning AI, from zero to hero.**

The owner's choice of 19 December 2026: the question stays exactly as it is, and right after it the narrator says which day of the series this is. N is the place of the video's lesson in `content/lessons.json`, counted from 1 (the MCP day, `mcp-end-to-end`, is day one), and all three videos of a day say the same N. Write N in words, as the narration writes every number the voice says ("Day one of learning AI, from zero to hero.", "Day twelve", "Day twenty-one"), so the voice never guesses how to read it. English says it word for word. Hindi and Telugu say it in the narrator's code-mixed words, with "Day", the number and "zero to hero" in Latin letters: "Day one, AI ని zero to hero నేర్చుకుందాం.", "Day one, AI को zero to hero सीखते हैं।". Put a cue marker on "Day" and land a step there (a pulse on the hook's subject), or the picture stands still through it. `validate` reads the day from `content/lessons.json` and holds the first scene of every video of a day to it; a topic in no day says none.

> **Want to know how? Here's how.**

The hook line is said word for word after the day line, in every video: a channel setting, `brand.hookLine` in `config/channel.json`, like the subscribe line. "Want to know how?" names the gap and invites a silent yes; "Here's how." promises the answer and starts it in the same breath. Hindi and Telugu say it in the narrator's own words.

### 5.4 What the hook never says

- Anything between the question and the hook line but the day line, or anything after the hook line. The hook is exactly the question, the day line, then "Want to know how? Here's how." A sentence in between answers the question before the picture does ("Nothing connects the two. MCP does.").
- A greeting, "today", "in this video", the channel's name, an episode number, "last time".
- A plan or a part's name.
- An acronym other than AI, or a word the video exists to explain.
- "Have you ever wondered...?", or "Did you know <a term>...?".

### 5.5 The first ten seconds

The hook is 95 to 149 characters, the question and the hook line: at most 9.2 s at the voice's pace, the pauses of its tags included, so the first teaching sentence starts by 10 s, and enough for a question of twelve words or more. With a [pause] before the hook line, as video 1's has, it is 141 characters at most. Video 1's is 100. The day line counts too: "Day one of learning AI, from zero to hero." is 43 characters with its space, about 2.6 s, so a hook with it leaves about 106 characters to the question and the hook line, and no room for a [pause]: the day line is the beat after the question. Keep the question short.

| By | Said | On screen |
|---|---|---|
| 0.3 s | The voice has started on the question's first word. | Something already moving at frame 0: the question's subject drawing on. No title card, no empty board. |
| about 2.5 s | The subject and its limit ("Can an AI that only writes words..."). | The limit acted out on its word. The written hook line is being written at the top of the stage, each word as it is said. |
| about 4 s | The impossible part ("...find a real order..."). | Both sides of the paradox are on the board: a muted viewer can read the stake. |
| about 5 s | The question is complete. | The barrier lands on its word: a dashed link, a message that fails with the red cross. |
| about 6 s | The day line ("Day one of learning AI, from zero to hero."). | A step on "Day": the hook's subject pulses. |
| about 8 s | "Want to know how? Here's how." | A step on "Want" (the gap pulses). On "Here's" the picture turns decisively: everything but where the answer starts dims, and that is highlighted. |
| by 10 s | The first teaching sentence is under way, in plain words. | At least five steps have landed since frame 0, and nothing has stood still for more than 3 s. |

The hook of video 1, its picture built on its words, with a step on "Want" and the turn on "Here's":

```json
{
  "id": "hook",
  "role": "hook",
  "visual": {
    "type": "diagram",
    "rows": [
      [
        "you"
      ],
      [
        "chat"
      ],
      [
        "github",
        "db",
        "files"
      ]
    ],
    "nodes": [
      {
        "id": "you",
        "kind": "user",
        "label": "You"
      },
      {
        "id": "chat",
        "kind": "client",
        "label": "Chat App",
        "sub": "model inside"
      },
      {
        "id": "github",
        "kind": "cloud",
        "label": "GitHub",
        "color": "violet"
      },
      {
        "id": "db",
        "kind": "database",
        "label": "Orders DB",
        "sub": "order 42"
      },
      {
        "id": "files",
        "kind": "storage",
        "label": "Files"
      }
    ],
    "edges": [
      {
        "from": "you",
        "to": "chat",
        "both": true
      },
      {
        "from": "chat",
        "to": "db",
        "dashed": true
      }
    ],
    "steps": [
      {
        "at": "can",
        "do": "show",
        "ids": [
          "chat"
        ]
      },
      {
        "at": "writes",
        "do": "show",
        "ids": [
          "you",
          "you>chat"
        ]
      },
      {
        "at": "writes",
        "do": "send",
        "path": [
          "chat",
          "you"
        ],
        "label": "words",
        "color": "amber"
      },
      {
        "at": "find",
        "do": "show",
        "ids": [
          "db"
        ]
      },
      {
        "at": "db",
        "do": "show",
        "ids": [
          "chat>db"
        ]
      },
      {
        "at": "db",
        "do": "send",
        "path": [
          "chat",
          "db"
        ],
        "label": "order 42?",
        "color": "amber",
        "outcome": "fail"
      },
      {
        "at": "want",
        "do": "pulse",
        "ids": [
          "chat>db"
        ]
      },
      {
        "at": "here",
        "do": "dim",
        "ids": [
          "you",
          "db",
          "you>chat",
          "chat>db"
        ]
      },
      {
        "at": "here",
        "do": "highlight",
        "ids": [
          "chat"
        ],
        "color": "cyan"
      }
    ],
    "build": true
  },
  "narration": {
    "en": "[curious] {can}Can an AI that only {writes}writes words {find}find a real order in a {db}real database? [pause] {want}Want to know how? {here}Here's how."
  }
}
```

### 5.6 How to find the question

1. Write the video's answer in one sentence. Video 1: "The model writes one short request, and the app carries it to a server, built once for every app, that finds the order."
2. Find what the viewer believes that makes the answer surprising. Video 1: an AI only writes words; a word cannot open a database.
3. Put the belief and the result in one "Can ...?": "Can an AI that only writes words find a real order in a real database?"
4. Check that both halves stay true after the answer, and check the claim against the specification.
5. Check that the picture can show both halves within 5 seconds.
6. Check that the `why` scene can ask it back and the `recap` can answer it in three sentences.
7. In a series, check that it asks back the `next` question of the episode before.
8. Count: 16 words at most. Read it aloud once, fast. If any word makes you say "what?", replace it.

## 6. Moving between ideas, with no numbers

Open each idea with the question it answers, in the viewer's words, or join it to the last with "but" or "so", never "and then".

| Line | Job |
|---|---|
| "So someone writes a ..." | The natural next move |
| "But there's a catch." | Turns something that works into a problem |
| "Now add a second ..." | Raises the stakes |
| "So how do you stop ...?" | From the problem to the fix |
| "That ... is called a ..." | Names what was just shown |
| "But <the hook's limit>. So how does it ...?" | The re-hook, before the last stretch |
| "Now you ask: ...?" | Starts the worked example |
| "Watch what the server gets." | Points the eye before a reveal |
| "So who actually sends it?" | Hands over from one actor to the next |
| "Here's the part most people miss." | A re-hook before a real surprise, at most once a video |

**Never say:** a count of the video's parts ("three parts"), a part's number ("part two"), "the first part", "in this video", "today we'll", "let's start with", "we will follow ...", "it has three roles" (a count before the content), a list read out by number ("One: ... Two: ... Three:"), "so, to recap", "in summary", "that's it", "back in episode one".

Counting **content** is fine and often the best picture: "Two apps, three systems: six connectors." Counting **the video** is not.

## 7. Plain words

- **Words a newcomer has:** AI, chat app, app, your order, your files, your code, your chat, database, program, request, answer, plug, server (once said what it is), tool (once said what it is).
- **Words the video has to earn** (explain them, with the picture, before using them): model, connector, server, protocol, MCP, host, client, tool, tool call, schema, GitHub, code editor.
- **A gloss for every new word,** three to six words, the first time: "a model, the AI that writes the replies"; "a connector, custom code from this app to this database"; "a server, one small program next to your database"; "GitHub, where your code lives". List the video's new words in `terms`; aim for eight at most.
- **Show it, then name it.** Draw the thing and say what it does; only then give its name ("One small program sits next to your database: a server.").
- **One idea per sentence.** At most 16 words; aim for about 10. Words joined by a hyphen count as two.
- **Anchor the running example once,** before any use: "Say you run an online shop. Its orders sit in a database, like order number forty two." Say "order number forty two" the first time; on screen it is "order 42".
- **No pronoun without a clear owner** in the first ten seconds ("the two", "it").
- **One everyday comparison a video, at the turn.** Video 1: USB-C, the MCP documentation's own. Say it once at the turn and once more when the idea is named, and push it no further.
- **Cut detours.** A term defined and dropped costs the viewer more than it gives: leave it to the episode that is about it.
- **"Should" stays "should".** Where the specification says SHOULD (a person in the loop before a tool runs), say "should".

## 8. The close: why, recap, next, outro

### 8.1 The why scene

One question, 40 to 80 characters, that asks the hook back in the past tense of the story: "So how did <the hook's subject> <the hook's impossible part>?" It shares at least two words with the hook's question. Its picture returns to the hook's two sides (dim the rest, pulse each side on its word), so the viewer sees the full circle, and the hook's written question comes back on its note, written again as this scene asks it (section 8.8). The pause between it and the recap is the beat in which the viewer answers in their head.

### 8.2 The recap, without counting

Three or four plain sentences, 140 to 260 characters, that answer the why scene. It opens on the answer, never on a question:

1. The answer to the hook, in one sentence ("It wrote one short request.").
2. The path, told once, while the picture replays it ("Your app carried it to a server, and the server found the order.").
3. The idea that makes it work ("One server per system, built once, for every app.").
4. One line the viewer can repeat to a friend ("That shared plug is MCP.").

The picture is the story's `diagram`, carried over from the why scene (a scene that is not a `teach` scene shows its whole picture at once), with the running example travelling the whole path once, a green tick at the end, and a `note` with the line to remember. No numbered cards.

**The prescription.** The recap's notes are not written in the strip: each is a line of the prescription the question's note grows into (section 8.8), with a green tick, in the order they are cued, 4 at most. So write one short note for each sentence of the recap, cued on the words that say it, each a few plain words: video 1 writes "AI writes one short request", "Your app carries it to a server", "Built once, used by every app" and "MCP: one shared plug", the line to remember, last. The model below writes only that line, a prescription of one:

```json
{
  "id": "recap",
  "role": "recap",
  "visual": {
    "type": "diagram",
    "rows": [
      [
        "you"
      ],
      [
        "chat"
      ],
      [
        "server"
      ],
      [
        "db"
      ]
    ],
    "nodes": [
      {
        "id": "you",
        "kind": "user",
        "label": "You"
      },
      {
        "id": "chat",
        "kind": "client",
        "label": "Chat App",
        "sub": "model inside"
      },
      {
        "id": "server",
        "kind": "mcp",
        "label": "MCP Server"
      },
      {
        "id": "db",
        "kind": "database",
        "label": "Orders DB",
        "sub": "order 42"
      }
    ],
    "edges": [
      {
        "from": "you",
        "to": "chat",
        "both": true
      },
      {
        "from": "chat",
        "to": "server",
        "both": true
      },
      {
        "from": "server",
        "to": "db",
        "both": true
      }
    ],
    "steps": [
      {
        "at": "wrote",
        "do": "clear"
      },
      {
        "at": "wrote",
        "do": "pulse",
        "ids": [
          "chat"
        ]
      },
      {
        "at": "carried",
        "do": "send",
        "path": [
          "chat",
          "server"
        ],
        "label": "find_order 42",
        "color": "amber"
      },
      {
        "at": "found",
        "do": "send",
        "path": [
          "server",
          "db"
        ],
        "color": "amber"
      },
      {
        "at": "once",
        "do": "send",
        "path": [
          "db",
          "server",
          "chat"
        ],
        "label": "shipped",
        "color": "amber",
        "outcome": "ok"
      },
      {
        "at": "every",
        "do": "highlight",
        "ids": [
          "chat>server"
        ],
        "color": "cyan"
      },
      {
        "at": "mcp",
        "do": "note",
        "text": "MCP: one shared plug",
        "color": "cyan"
      }
    ]
  },
  "narration": {
    "en": "[calm] {wrote}It wrote one short request. {carried}Your app carried it to a server, {found}and the server found the order. {once}One server per system, built once, {every}for every app. {mcp}That shared plug is MCP."
  }
}
```

### 8.3 The subscribe scene

The channel's line, word for word, as its own scene among the teach scenes: "If this is helping, tap subscribe." (`brand.subscribeLine`). Put it right after the first payoff, when the fix has been shown, starting between 0:40 and 1:05; aim for 0:50 to 1:00. Never before anything has been delivered.

### 8.4 The next scene

The cliffhanger: what the running example just did, the twist the next video explains, and a short question the viewer now wants answered: 55 to 70 spoken characters, ending on "?". Leave it open: the outro answers it only with "Want to know?" and the next video's name, and the next video's hook asks it back. Read it as the standard ending does (section 8.7): `[thoughtful]` on the cliffhanger, a `[pause]` before the open question, and a `[long pause]` after it, where the question hangs. Video 1: "[thoughtful] Order forty two came back in seconds. [pause] But where did those seconds go? [long pause]"

Its `note` is the next case: the open question in a few words, cued on the question's first word ("Where did the time go?"). It is not written in the strip but on a new note at the top of the stage, under a "NEXT CASE" stamp, word by word as the question is said (section 8.8).

### 8.5 The outro

The outro turns the open question into a promise, names the next video and asks to subscribe, the same way in every video, in the owner's words of 15 December 2026:

> **Want to know? Watch the next video: <the next topic>. Subscribe to Doctor Punch so you don't miss it.**

- **"Want to know?"** (`brand.outroAsk`), word for word, right after the next scene's question: the viewer's silent yes, and the promise that the next video answers.
- **"Watch the next video: <the next topic>."** The topic of the video after this one in `content/lessons.json`, in a few plain words the viewer can repeat, at most 24 characters: "where the seconds go", "inside the hardware". After the last video of a day, the next video is the first of the next lesson, and the topic is that lesson's title in `content/lessons.json`, as it is written there: "Watch the next video: <the next lesson's title>." `validate` holds the outro to that plan. Never "Next video:", "Next lesson:" or "Next episode:", which the outros voiced before say.
- **"Subscribe to Doctor Punch so you don't miss it."**, word for word, with the channel's name as the voice says it, `brand.spokenName`: "Doctor Punch", never "Dr. Punch" or "Dr.Punch", which a voice could misread at "Dr.".
- Nothing else: no thanks, no "see you", no second question.

Its words are spoken for 6.2 to 7.3 s at the pace the voice records at, which is how the ending is heard, played as recorded, over the full subscribe card: the line with a topic of 11 to 24 characters. The line is the series' own words, which no tempo and no pause makes longer or shorter, so `validate` holds its words at the pace the voice records at, without the pauses of its tags, and it takes the same topics at any tempo. Read it as the standard ending does: `[curious]` on the ask, a `[pause]` after it, and `[warmly]` on the close. Video 1: "[curious] Want to know? [pause] Watch the next video: where the seconds go. [warmly] Subscribe to Doctor Punch so you don't miss it."

### 8.6 The lines of the series

| Scene | What it says, the same way in every video |
|---|---|
| `hook`, right after the question | The day line: "Day <N> of learning AI, from zero to hero.", N the lesson's day in `content/lessons.json`, in words (section 5.3) |
| `hook`, after the day line | Want to know how? Here's how. (`brand.hookLine`) |
| `subscribe` | The channel's line, word for word: "If this is helping, tap subscribe." (`brand.subscribeLine`) |
| `next` | Not fixed: "[What the running example just did, and the twist.] [The open question, one to eight words]?" |
| `outro` | "Want to know? Watch the next video: <the next topic>. Subscribe to Doctor Punch so you don't miss it." (`brand.outroAsk`, `brand.spokenName`) |

Video 1 says, with its cue markers left out:

| Scene | Narration |
|---|---|
| `hook` | [curious] Can an AI that only writes words find a real order in a real database? [pause] Want to know how? Here's how. |
| `subscribe` | If this is helping, tap subscribe. |
| `why` | [curious] So how did an AI that only writes words find a real order? |
| `recap` | [calm] It wrote one short request. Your app carried it to a server, and the server found the order. One server per system, built once, for every app. That shared plug is MCP. |
| `next` | [thoughtful] Order forty two came back in seconds. [pause] But where did those seconds go? [long pause] |
| `outro` | [curious] Want to know? [pause] Watch the next video: where the seconds go. [warmly] Subscribe to Doctor Punch so you don't miss it. |

In Hindi and Telugu the narrator says the day line, the hook line, the subscribe line and the outro in their own words, and the channel's name, "Day", the day's number and "zero to hero" as they are, in Latin letters.

### 8.7 Delivery: tags, pauses and a slow ending

The voice reads a narration as it is written, and a few words in square brackets tell it how: the owner's choice of 15 December 2026, for a voice that sounds like a person and not a machine reading. They are ElevenLabs' audio tags for its v4 model, which takes no SSML pause: the voice follows them and never says them (a take of video 1's hook and ending recorded with them was transcribed with no tag in it). They are sent to the voice with the narration and nowhere else: the captions, the spoken characters, the cue markers and the screen never have them.

| Tag | What it does |
|---|---|
| `[pause]` | A short pause, before a reveal or after a question: about 0.5 s, as the estimate gives it |
| `[long pause]` | A long pause, where a question is left hanging: about 1.1 s, as the estimate gives it |
| `[curious]` | A curious, wondering read: a question the viewer should want answered |
| `[thoughtful]` | A slower, reflective read: a result looked back on |
| `[excited]` | A brighter, quicker read: the moment the fix works |
| `[warmly]` | A warm read: thanks, and the ask to subscribe |
| `[calm]` | An even, settled read: after a turn, back to the plain explanation |
| `[serious]` | A grave read: what breaks, or what is unsafe |

Where they go:

- **A delivery tag where the mood turns:** `[curious]` on a question the viewer should want answered, `[thoughtful]` on a result looked back on, `[serious]` on what breaks, `[excited]` when the fix works, `[calm]` back to the plain explanation, `[warmly]` on the close. One a scene at most, before the first word it colours.
- **A pause before a reveal:** `[pause]` before the answer lands, or after a question ("And your AI tells you: [pause] order forty two shipped yesterday."); `[long pause]` only where a question is left hanging, at the end of the next scene.
- **Punctuation does the rest:** a full stop is a breath, a comma a beat, and an ellipsis slows the voice and adds a hesitation ("Where... did those seconds go?"). An ellipsis is spoken text, kept as written.
- **About one tag a scene, never more than 3 in a scene:** too many tags in one take can make the voice unstable, and a whole narration is one take. `validate` warns over 3 in a scene, or over 1.5 a scene over the narration.
- **Write a tag between words,** with a space before or after it, never inside a word or a cue marker. A cue marker goes after the tags before its word ("[pause] {mcp}This one is MCP"). A tag never moves a cue: the marker points at its word, and the word is said after the pause.
- **Only these tags:** `[pause]`, `[long pause]`, `[curious]`, `[thoughtful]`, `[excited]`, `[warmly]`, `[calm]`, `[serious]`. Anything else in square brackets is refused, as the voice would follow a direction the series does not use, or read it aloud. So this guide, and `validate`, write the words a writer fills in between angle brackets, "Watch the next video: <the next topic>.", and `validate` refuses one left in a narration, which the voice would read aloud.

**The standard ending.** The next scene and the outro are heard slower and more curious than the teaching before them: the voice teaches at a tempo of 1.05 and plays its ending as it was recorded, at 1 (`endingTempo` in `config/channel.json`; the take is cut in the pause before the next scene, and each side played at its tempo), and the ending is heard for 13 s or more. Every video writes it so, with its cliffhanger, its open question and its next topic in place of the words in angle brackets:

> **[thoughtful] <the cliffhanger>. [pause] <the open question>? [long pause] [curious] Want to know? [pause] Watch the next video: <the next topic>. [warmly] Subscribe to Doctor Punch so you don't miss it.**

Video 1's: "[thoughtful] Order forty two came back in seconds. [pause] But where did those seconds go? [long pause]" then "[curious] Want to know? [pause] Watch the next video: where the seconds go. [warmly] Subscribe to Doctor Punch so you don't miss it.", heard for about 13.7 s.

**A narration voiced already** keeps counting as voiced when tags are added to it: what makes it voiced is the words it says (`spokenSha256`, section 9), and a tag changes none of them. It does change what the voice is sent, so producing it again records a new take, which costs credits.

### 8.8 The case note

Every 3-minute Short writes its case by hand on a sticky note at the top of the stage, inside it, in marker. Nothing new is written in the storyboard for it: it is made of the `hook` line and of the notes of the recap and of the next scene.

| When | On the note |
|---|---|
| The hook | The written hook line, large, word by word as the voice says each word, from the first frame until "Here's how." ends the hook |
| The why scene | The same question, smaller, written again as the why scene asks it back |
| The recap | The note grows under the question into a prescription, a line at a time: "Rx", a line for each note of the recap with a green tick, the doctor's signature (`brand.signature` in `config/channel.json`, or the spoken name), and a green tick after the question. Once complete it stands still about two seconds, through the end of the recap and into the next scene when it is completed late |
| The next scene | A new note: "NEXT CASE" stamped on it, and the next scene's note written under it word by word as the question is said, up over the outro's subscribe card when the stage leaves it room |

A written word goes up as the voice says the same word; a word the voice does not say goes between the words around it that it does. A delivery tag (section 8.7) is no word: it is never matched, written or counted, and a `[pause]` before a word holds back the word on the note as it holds back the voice. The words are timed as the take is played, so in the ending, played as recorded, the next case is written at the slower pace the ending is heard at. A line the voice says none of (an English line over a Hindi or Telugu narration) is written by the scene's cue markers, which every language marks at the same words: each word as far between the two cues around it as the English narration says it there. So mark the hook's cues in every language at the words that mean the same, and put one inside the question. The note never covers the picture: while it is up, the whole picture steps back just far enough to clear it, and no further, stop by stop as the prescription grows: first moved down into the strip under the stage when nothing is written there, then scaled down towards the foot of the strip. It steps forward once the note has gone. The layout checks say when a question would be written under 34 px, a line of the prescription under 26 px, or the picture stepped back so far that its smallest words (26 px) would be drawn under 18 px: shorten what is written on the note, or write fewer lines on the prescription. Cue the recap's last note early enough that the prescription is complete about two seconds before the recap ends: it then stands still over the recap's own last words, and leaves the next scene's opening to the next case.

## 9. What `validate --format short3` checks

`validate`, `stills` and `produce` hold every 3-minute storyboard to the template's order before they draw or spend anything. A channel with `brand.spokenName`, `brand.hookLine`, `brand.subscribeLine` or `brand.outroAsk` in `config/channel.json` is a series, and every storyboard is held to the rest too.

**"An error, a warning once voiced"** means an error for a new or changed narration, and a warning for one already recorded and handed over. Such a narration is told of each rule of the template once, where it is found first, with how many more places do the same: it keeps validating until the owner asks for a remake.

**Delivery tags, in every narration** (section 8.7)

| Check | Level |
|---|---|
| A word in square brackets is one of the delivery tags: `[pause]`, `[long pause]`, `[curious]`, `[thoughtful]`, `[excited]`, `[warmly]`, `[calm]`, `[serious]` | error |
| A tag is written between words, never inside a word or a cue marker, and every bracket opens or closes a tag | error |
| No placeholder of a template left in a narration: words in angle brackets, such as `<the next topic>` | error |
| No delivery tag in on-screen text: labels, notes, the title, the kicker, the written hook line, part titles | error |
| At most 3 delivery tags in a scene, and at most 1.5 a scene over the narration | warning |

**The order, for every 3-minute storyboard**

| Check | Level |
|---|---|
| `hook` first; the teach scenes with one `subscribe` scene among them; a `why` scene, if any, right before the `recap`; `recap`, `next`, `outro` last. An `agenda` is taken only as the second scene, for an older storyboard | error |
| Every teach scene names its part; parts are taught in order, each in one run of scenes, each by a teach scene | error |
| The recap writes 4 notes at most: they are the lines of its prescription (section 8.8) | warning |
| A next scene drawn as a `diagram` writes a note: the next case's question (section 8.8) | warning |
| The first sentence of the hook asks a question or names a failure (a channel that is no series) | error |

**The series**

| Check | Level |
|---|---|
| The hook's first sentence is a question: it ends on a question mark | error |
| The hook does not open with a greeting, the episode before ("last time", "in the last episode"), the channel's name or an episode number; the name counts anywhere in the first sentence | error |
| The hook ends with `brand.hookLine`, word for word (English) | error, a warning once voiced |
| The hook is its question, the day line and the hook line, nothing else (English); at most three sentences besides the day line (Hindi, Telugu) | error, a warning once voiced |
| The second sentence of the hook of a video in a day of `content/lessons.json` is the day line, with that day's number: "Day <N> of learning AI, from zero to hero." word for word (English); "Day", N and "zero to hero" (Hindi, Telugu) | error, a warning once voiced |
| The question does not open with "Why" (English) | error, a warning once voiced |
| The question does not open with "How" (English) | warning |
| The question has at most 16 words (English) | warning; an error over 18 (a warning once voiced) |
| No acronym in the question but AI, USB, USB-C, TV, PC and OK (English) | warning |
| None of the storyboard's `terms` in the question (English) | warning |
| The hook is estimated at 9.2 s or less, the pauses of its tags included: about 149 characters in English, 141 with a [pause] | warning |
| A step lands on "Here's how": a cue marker on its words, used by a step (English) | warning |
| The question shares a word with the `next` scene of the episode before, as `content/lessons.json` orders them (English) | warning |
| The written hook line (`hook`) shares a word with the spoken question and has at most 6 words | warning |
| No `agenda` scene | error, a warning once voiced |
| No `agenda` cards, and no numbered `recap` cards: the recap replays the story's picture | warning |
| No plan or part read aloud: a part with a number ("Part two", "part 2", "पार्ट 2", "పార్ట్ 2", "भाग एक"), a count of parts that opens a sentence and stands alone ("Three parts.", "Three parts:") or comes before a colon ("... has two parts:"), "in this video", "this video has" or "covers", "today we'll", "three things to remember" (every scene; the English words in every language) | error, a warning once voiced |
| No words that sound like a plan or an ending: another count of parts ("Two parts make up each request"), "the first part" or "the next part", "let's start", "to recap", "in summary", "to sum up", "that's it", "that's all" (English) | warning |
| No list read aloud: a sentence that opens on a number and a colon ("One:", "3:"), or sentences of one scene that open on successive count words ("One," then "Two,"; "First," then "Second,") | error, a warning once voiced |
| No look back at a numbered episode past the hook ("episode one", "video 2") (English) | warning |
| No sentence over 16 words, past the hook (English) | warning |
| A teach scene after the subscribe scene asks a question: the re-hook (English) | warning |
| Every word of `terms` is said in a teach scene (English) | warning |
| The subscribe scene says `brand.subscribeLine` word for word (English) | error, a warning once voiced |
| A `why` scene, right before the recap | error, a warning once voiced |
| The why scene is one sentence that ends on a question mark | error |
| The why scene is 40 to 80 characters, and shares at least two words with the hook's question (English) | warning |
| The recap opens on an answer, not a question, and is 140 to 260 characters (English) | warning |
| The next scene ends on a question mark | error |
| The next scene is 55 to 70 spoken characters | warning; an error under 45 or over 80 (a warning once voiced) |
| The ending, the next scene and the outro, is heard for 13 s or more, at the pace of the ending, the pauses of its tags included | warning; an error under 10 s (a warning once voiced) |
| The outro opens with `brand.outroAsk`, word for word: "Want to know?" (English) | error, a warning once voiced |
| Then it says what comes next: "Watch the next video: <the next topic>."; not "Next video:", "Next lesson:" or "Next episode:" (English) | error, a warning once voiced |
| After the last video of a day in `content/lessons.json`, the topic it names is the next lesson's title, in any case and with or without its commas (English) | error, a warning once voiced |
| An outro that says nothing of what comes next, or, on a channel with no ask, opens on anything else (English) | error |
| It names a topic of at most 24 characters (English) | error, a warning once voiced |
| The outro says the phrase "Subscribe to Doctor Punch": `brand.spokenName` right after "Subscribe to", in quotes or not (English); in Hindi and Telugu, it says `brand.spokenName` | error, a warning once voiced |
| It ends on "Subscribe to Doctor Punch so you don't miss it.", word for word, and says nothing between the ask, what comes next and that close (English) | error, a warning once voiced |
| The outro's words are estimated at 6.2 to 7.3 s, at the pace its voice records at (before any tempo, without the pauses of its tags) | warning |

The words a hook and a why scene are compared by are the ones that say what a text is about: words of three letters or more that are not small words (a, the, your, can, how, never and the like), with "-s", "-es", "-ed" and "-ing" taken off.

What counts, and what does not: "one part of each request" and "Two apps, three systems: six connectors" count no part of the video, and "part number 42" and "in this video game" are no plan. The hook line and the subscribe line are compared as the voice says them, so a typographic apostrophe ("Here’s") is a plain one; a hook line said another way ("Here is how.", "here's how!") is told as that alone, and words after the line are quoted by themselves.

Hindi and Telugu are checked for what does not hang on English words: the hook's question mark and opening, its three sentences at most and its length, a part with a number in their own script or in English, a sentence that opens on a number and a colon, the why scene's question mark, the next scene's question mark and length, the channel's name in the outro, and how long the outro is. A number in their own words numbers a part only where it closes the phrase, before a colon or a postposition or with a case ending joined to it ("भाग एक:", "भाग दो में", "పార్ట్ రెండులో"), or where the phrase opens its sentence and ends a clause ("भाग दो।", "అయితే భాగం మూడు,"). So "Request का पहला भाग एक method है" ("एक" is also "a"), "ఈ భాగం రెండు పనులు చేస్తుంది" ("this part does two jobs") and "मुझे इसका एक भाग दो।" ("give me a part of it") pass.

**How a narration counts as voiced.** A 3-minute Short handed over is recorded in `content/manual-posts.json` with `"format": "short3"` and `spokenSha256`, the fingerprint of its narration as spoken: the words of every scene, cue markers and delivery tags left out. A voiced run of `produce` writes it into its `report.json`, so recording a hand-over is a copy. A storyboard whose narration says those words now counts as voiced: moving a cue marker keeps it voiced, since it re-times a step and keeps the take; adding, moving or taking out a delivery tag keeps it voiced too, since the words are the same, though the voice is sent other text and producing it again records a new take; changing a word, or moving one across scenes, makes a new narration, held to every rule. A post counts for its own format only. The three videos handed over on 13 December are voiced this way, so they pass with warnings; a remake is handed over as a second post beside the first. So is video 1 as remade and handed over on 14 December: its outro, like theirs, was voiced before the ask, says "Next episode:" and names the channel as it was named then, so each rule of the outro is a warning for it until it is remade with the line of section 8.5. Video 1 as handed over on 15 December says "Next video:", which the line of 15 December replaced, and its ending is shorter than the series now gives one: each is a warning for it, until it is remade.

The scenes are shared by every language. So where any language of a storyboard is voiced, what the template asks of the scenes as a whole (no agenda scene, a why scene, no cards) is a warning, as for a voiced narration: changing the scenes would mean recording that language again. A new narration in another language is still held to every rule of its own words.

## 10. The budget

The numbers are for the channel's English voice. It speaks at a pace of 0.98 as recorded (as `yts pace` measures it from its takes), and is played a twentieth faster while it teaches, at a tempo of 1.05 (`tempo` in `config/channel.json`; the take is stretched, its pitch kept, and nothing is recorded again), so it is heard at 1.029 there: about 16.3 characters a second. Its ending, the next scene and the outro, is played as recorded (`endingTempo`: 1), and heard at 0.98: about 15.5 characters a second. The estimate gives 0.35 s between scenes, 0.5 s for a `[pause]` and 1.1 s for a `[long pause]`, what the owner's voice took for them. Every time below is a time of the video, at those paces; only the outro's window is a length of the series' line, at the pace the voice records at. They are estimates: the real length is known only from the take. Its 19 takes of 3-minute Shorts so far played 0.7% to 6% shorter than the estimate gave them, at that pace, the pauses of a take shorter than the estimate's; another take of the same text can land anywhere in that spread.

The budget of characters stands for a video that plays 2:45 to 2:57, inside the owner's 2:45 to 2:58 (20 December 2026), and is worked out from the estimate and from that spread, for the storyboard's own number of scenes: in a video that ends on the standard ending (section 8.7), heard with its pauses at the ending's tempo, the teaching takes the rest of the time at the voice's tempo, less the pause of each break between scenes. Its floor is a narration the take that played shortest would still play for 2:45, and its top one the take that played longest would play for 2:57. For a video of 21 scenes, as video 1 remade has, it is 2,680 to 2,710 for the channel's voice, played at 1.05 with its ending at 1 (and 2,390 to 2,540 for it played as recorded, a voice none of whose takes are measured, held to 2:45 to 2:55 as estimated), each end rounded inwards to 5: a narrow budget, since the takes spread over most of the window. Hindi and Telugu are budgeted the same way at their own voices' paces and takes; where a voice's takes spread wider than the window, as the Telugu clone's do, the top is kept and the floor put 40 characters under it, and a take that plays short can then play under 2:45. Each scene more is one more break, and takes about 6 characters off both ends; each scene fewer gives about as many: for the channel's voice, 2,755 to 2,785 for 8 scenes, the fewest, and 2,640 to 2,670 for 28, the most. `validate` holds each storyboard to the budget of its own scenes, and says it. A pause tag beyond the standard ending's adds its time to the video: at the top of the budget there is room for 2 more `[pause]` before the cap of 178 s played by the take that played longest (an estimate of 179.3 s), whatever the number of scenes, and a narration with more says a little less.

| What | Limit |
|---|---|
| Spoken characters in all (spaces counted, cue markers and delivery tags not) | 2680 to 2710 for 21 scenes; about 6 fewer for each scene more, and more for each scene fewer |
| Estimated length | at most 179.3 s, which the take that played longest would play for 178 s |
| The hook | 95 to 149 characters, the question, the day line and the hook line: at most 9.2 s, its pauses included (141 characters with a [pause]) |
| The hook's question | at most 16 words, never over 18 |
| The subscribe line starts | between 0:40 and 1:05: about 650 to 1060 characters in; aim for 0:50 to 1:00 |
| The subscribe line is spoken for | about 2 s or more (a warning under it) |
| The why scene | 40 to 80 characters |
| The recap | 140 to 260 characters |
| The next scene | 55 to 70 characters |
| The ending, the next scene and the outro | heard for 13 s or more, its pauses included; never under 10 s |
| The outro is spoken for | at least 4.5 s: about 70 characters; in a series, its words 6.2 to 7.3 s at the pace the voice records at, which is how the ending is heard |
| The topic the outro names | at most 24 characters after "Watch the next video:", the next lesson's title among them |
| Delivery tags | about one a scene; at most 3 in a scene, 1.5 a scene over the narration |
| Any sentence | at most 16 words |
| The picture stands without a step | never over 4 s (an error); 3 to 4 s is a warning |

A script that is too long cannot be fixed in the mix: a take that does not fit in 179 s is refused after it is paid for. A script that is too short gives a video of 150 s whose closing card holds for the time left over. Stay inside the budget.

## 11. Movement

Something new is drawn about every 2 seconds. This is the rule a first draft breaks most.

- **A scene change is not a step.** Put a step on `"@start"`, or on the first words, of every scene.
- Cue a step about every 25 to 35 characters of narration, and one on "Here's" in the hook.
- Steps that count: every step of a diagram, ring, log or code panel, every message of a sequence, every card, tag, takeaway and sweep of an agenda or a recap. The subscribe animations count for their whole time.
- A `send` takes longer the longer its arrows are, and a `count` of several messages is a stream, not a burst. A `send` with a high `count`, or a path of several hops, can run past the next cue. Look at such a scene on a contact sheet.
- Run `validate --format short3 <topic>`; it names each still stretch with its times. Then look at the contact sheets.

## 12. `diagram` in a 3-minute Short

It is the diagram of version 1 with these additions.

**`build`.** A `teach` scene's diagram starts empty. A box, an arrow or a group frame comes in when a step first names it: a `show`, a message along it, a highlight, a badge, a count. What the scene before left standing in the same picture stays: keep the same `rows` and nodes across the scenes of one picture, so that it carries over. So order the steps as the picture should grow, and name every box in some step, or it never appears. `"build": false` shows the whole picture at once; any scene that is not a `teach` scene does that anyway, unless it says `"build": true`, as the hook does.

**`count`.** A number that counts up on a box, where a badge would be. It replaces the badge of that box. With `"where": "sub"` it is written as the box's second line instead: a reading, such as a stopwatch's.

| Field | Meaning |
|---|---|
| `id` | The box |
| `to` | Where it ends, 0 to 999999 |
| `from` | Where it starts; 0 unless given |
| `unit` | Written straight after the number, at most 4 characters: "ms", "%", "/s", "x", " s" |
| `decimals` | How many decimals it is written with, 0 to 3: "0.88 s" has 2. Left out, whole numbers; `from` and `to` have no more decimals than it says |
| `where` | `"badge"` (the default) or `"sub"`: the box's second line, which keeps the last reading until another count or a `set` with `sub` |
| `turn` | For a reading on a `stopwatch`: the reading at which its hand has gone once round, 1 unless given. Give every count on one box the same `turn` (the story's two seconds is `"turn": 2`: 0.03 s is a sliver of the dial, 2 s all of it) |
| `color` | As for a badge. On a reading it colours the slice of the dial the count adds; the figures stay in ink |

```json
{
  "id": "one-breaks",
  "role": "teach",
  "part": "one",
  "visual": {
    "type": "diagram",
    "rows": [
      [
        "users"
      ],
      [
        "app"
      ]
    ],
    "nodes": [
      {
        "id": "users",
        "kind": "user",
        "label": "Users"
      },
      {
        "id": "app",
        "kind": "server",
        "label": "Your app"
      }
    ],
    "edges": [
      {
        "from": "users",
        "to": "app",
        "both": true
      }
    ],
    "steps": [
      {
        "at": "then",
        "do": "pulse",
        "ids": [
          "users"
        ]
      },
      {
        "at": "viral",
        "do": "count",
        "id": "app",
        "from": 100,
        "to": 10000,
        "unit": "/s",
        "color": "amber"
      },
      {
        "at": "flood",
        "do": "send",
        "path": [
          "users",
          "app"
        ],
        "count": 3
      },
      {
        "at": "cpu",
        "do": "badge",
        "id": "app",
        "text": "CPU 100%",
        "color": "red"
      },
      {
        "at": "slow",
        "do": "send",
        "path": [
          "users",
          "app"
        ],
        "outcome": "fail"
      },
      {
        "at": "down",
        "do": "fail",
        "ids": [
          "app"
        ]
      },
      {
        "at": "error",
        "do": "note",
        "text": "One server, one point of failure",
        "color": "red"
      }
    ]
  },
  "narration": {
    "en": "{then}Then a post goes {viral}viral. Ten thousand requests {flood}arrive in one minute. The {cpu}CPU hits one hundred percent, pages {slow}time out, and then the machine {down}goes down. Every user gets an {error}error."
  }
}
```

A reading needs its box declared with a second line (`"sub": "0.00 s"`), so the box is measured with one in every scene. A count whose `from` is its `to` stands at once, with nothing counted: that is how a reading is carried into the next scene, at `"@start"`, or set back to 0. A count that runs up at `"@start"` of a carried scene is watched running up. A stopwatch's hand points at the reading on its dial, once round every `turn`, the slice it has read stands as a light wedge, and its crown is pressed as a count starts.

**`stamp`.** `{"do": "stamp", "id", "stamp": "ok" | "fail" | "locked" | "unlocked" | "none"}`: a mark that stays by a box, where a message's tick or cross lands (its bottom left corner): a tick ("found it"), a cross ("not here"), a closed padlock ("locked") or a padlock that springs open as it is stamped ("unlocked"). It stays until a `clear`, another stamp on that box, or `"none"`, which takes it off. Padlocks are drawn in green: locked is safe, not failed. It counts as one of the small things a picture holds at once, and a message's label passing over it is warned of: send that message without a label, or stamp after it has passed. Restate a stamp at `"@start"` of a carried scene, as a badge, or it is gone at the cut.

**`medium` on an arrow.** `{"from", "to", "medium": "radio" | "fiber"}`: the arrow is drawn as what carries the message, and every message that crosses it takes its look. A radio link is the dotted air between two boxes, and its messages fly as arcs of radio waves, rippling out from the sender; a fiber is a cable with a glass core, and its messages run down it as streaks of light. A medium carries both ways, has no heads and is never dashed, so `both` and `dashed` mean nothing on it (`validate` warns of them). One `send` along a radio link and then a fiber leaves as radio and arrives as light.

**`"lock": true` on `send` and `broadcast`.** The message travels locked: its head is a padlock, over any arrow. It changes nothing of when it goes or where.

**`"big": true` on a `note`** (style 2 (opt-in): use only when the task asks for style 2). A keyword or a number (`{"at": "orders", "do": "note", "text": "50,000", "big": true}`), at most 14 characters, written large in marker in the middle of the stage over the picture dimmed under it: it pops in on its cue, leaves 1.2 s later, and nothing else moves. In its `color`, else in ink. It takes no `near`, is not written in the strip and is no line of the prescription or the next case. One at a time, and 5 s apart at least: the one moment a viewer should remember.

**`"bubble": "speech"` on a `note`** (style 2 (opt-in): use only when the task asks for style 2). With `near`, the note is a speech bubble with a tail to that box, for what someone says: `{"at": "asks", "do": "note", "near": "customer", "text": "Where is order 42?", "bubble": "speech"}`. Its words are written as the voice says them, from its cue to the end of that sentence (a narration that does not say them, as in another script, writes them evenly over it), and it stays until they can be read. It stands above its box (a box at the top of the picture is the best place), or under a box too close to the header for that, and needs that room clear: no arrow, label, title, badge or stored row.

**`cargo` on `send` and `broadcast`** (style 2 (opt-in): use only when the task asks for style 2). `"cargo": "envelope" | "slip" | "question"`: the message travels as that thing, about 64 px across, in place of its dot, and takes no step number: a letter, a slip of paper with something written on it, a question. `{"at": "asks", "do": "send", "path": ["chat", "db"], "cargo": "question", "label": "order 42?"}`. Keep it for the one thing the story follows; not with `lock`. It is far larger than a dot, so give it a clear way: no label on the arrow it takes, and no box, badge, note or title beside it (the layout lint warns).

**`art` on a node** (style 2 (opt-in): use only when the task asks for style 2). `{"id": "old", "kind": "client", "label": "Old phone", "art": "plug"}`: the box is drawn as a thing instead of its kind's symbol: `"plug"` (a power plug) or `"usbc"` (a USB-C plug) or `"barrel"` (a round barrel plug) or `"wide"` (a wide, flat plug of an old phone) or `"shop"` (a shop front). Its kind still gives its colour, unless `color` does. Three kinds of charger are `plug`, `barrel` and `wide`.

**`"from"` on a `show`** (style 2 (opt-in): use only when the task asks for style 2). `{"at": "model", "do": "show", "ids": ["model"], "from": "chat"}`: the boxes it shows come out of the box `from` names, growing into their places, for a part that is inside another. That box stays.

**`"blocked": true` on a `send`** (style 2 (opt-in): use only when the task asks for style 2). The message is stopped halfway along its last arrow, crossed out there, and never arrives: something that cannot reach a box, without the box itself failing. It takes no `outcome`.

**`"stay": true` on a `note`** (style 2 (opt-in): use only when the task asks for style 2). The note stays until a `clear` or another note takes its place, however long it is: a question the viewer keeps in mind while the answers are tried.

**`"port"` on a `set`** (style 2 (opt-in): use only when the task asks for style 2). `{"at": "port", "do": "set", "id": "chat", "port": "MCP"}`: a small labelled socket is drawn on the foot of the box, for what plugs into it. At most 8 characters, and leave the room under the box clear of its own arrows' labels.

**`zoom`** (style 2 (opt-in): use only when the task asks for style 2). `{"at": "db", "do": "zoom", "ids": ["db"]}`: the camera pushes in on what it names (boxes and group frames, up to 6; an arrow `"a>b"` is both its boxes), half there on its word, as large as fits (at most 1.8 times, or `"scale"`, 1.2 to 2, as far as it fits), and holds until the next `zoom`. A speech bubble or note by a box it shows, up while it holds, is framed with it, so it stays whole (and the push-in is smaller); `validate` warns of one the view would cut. `"ids": []` goes back to the whole board, and the camera is back there by the end of the scene by itself. Only the picture moves: the strip's notes, big words and the cast stay. At most 3 zooms in a scene, 1.5 s apart or more, and zoom back out before a step names something the view has left. A zoom at `"@start"` opens the scene close, with a cut; in a scene that carries the picture on from the one before, cue it on a word instead.

**`drop`, `plug` and `snap`** (style 2 (opt-in): use only when the task asks for style 2). Moves whose cue is the word they land on: each starts a few frames before it, never before its scene. Up to 6 ids each. A `drop` or `plug` cued at `"@start"` of a later scene that draws a new picture is over before the picture is seen: cue it on a word.

- `{"at": "customer", "do": "drop", "ids": ["customer"]}`: the box falls into its place from above and squashes as it lands. It brings the box in, as a `show` does: declare it `"hidden": true` in a picture that is not built. A box already on the board cannot be dropped.
- `{"at": "db", "do": "plug", "ids": ["app>db"]}`: the arrow grows towards its second box (`"db>app"` grows the other way) with a plug at its head, which seats into the box with a small push and a spark. It brings the arrow and its boxes in; an arrow already there, such as a dashed one, is drawn again, solid. A scene that carries the picture on keeps it solid by restating the plug at `"@start"`.
- `{"at": "old", "do": "snap", "ids": ["app>db"]}`: the arrow strains, then breaks in its middle and its halves spring apart, lit red. It stays broken until a `clear`, which closes it, or a later `plug`, which grows the arrow in again over the break; the next scene draws it whole unless it restates the snap at `"@start"`. The arrow must be drawn already, and no message may cross it while it is broken.

**`"shake": true` on a `fail`, a `stamp`, a `send` or a `snap`** (style 2 (opt-in): use only when the task asks for style 2): the picture jolts for a moment as the box fails or the stamp comes down, as the message lands (at its last box, or at the box that is down on its way), or as the arrow breaks. For the one break that matters in a video, not for every one.

**A `set` that changes a box's `kind` to or from a hardware kind** draws the box again: the old symbol goes as the new one is drawn in, over 12 frames. It is how a picture zooms in (a data center becomes the chip inside it, a server its CPU) and back out. Any other change of kind is made at once, as in version 1. A box that is still coming in, or that the `set` itself brings in, is drawn in as its new kind. At `"@start"` of a carried scene the box is already the new kind.

**The hardware kinds** (`tower`, `router`, `datacenter`, `gpu`, `cpu`, `stopwatch`) are drawn as the things they are, and the first five run while they are highlighted, as while a message goes through them: a tower's waves pulse, a router's and a data center's lights chase, a GPU's tiny cores light in waves and a CPU's four cores in turn. So a `highlight` is how to make a chip compute on a word, with no message. A `mobile` shows what it is doing on its screen: a chat bubble with dots while it sends, a spinner while it waits for an answer, a tick in the bubble when an answer with an `ok` outcome reaches it.

```json
{
  "id": "trip",
  "role": "teach",
  "part": "trip",
  "visual": {
    "type": "diagram",
    "rows": [
      [
        "phone",
        "watch"
      ],
      [
        "tower"
      ],
      [
        "dc"
      ]
    ],
    "nodes": [
      {
        "id": "phone",
        "kind": "mobile",
        "label": "Phone"
      },
      {
        "id": "watch",
        "kind": "stopwatch",
        "label": "Clock",
        "sub": "0.00 s"
      },
      {
        "id": "tower",
        "kind": "tower",
        "label": "Cell Tower"
      },
      {
        "id": "dc",
        "kind": "datacenter",
        "label": "Data Center"
      }
    ],
    "edges": [
      {
        "from": "phone",
        "to": "tower",
        "medium": "radio"
      },
      {
        "from": "tower",
        "to": "dc",
        "medium": "fiber"
      }
    ],
    "steps": [
      {
        "at": "@start",
        "do": "show",
        "ids": [
          "phone",
          "watch"
        ]
      },
      {
        "at": "@start",
        "do": "count",
        "id": "watch",
        "from": 0,
        "to": 0,
        "decimals": 2,
        "unit": " s",
        "where": "sub",
        "turn": 2
      },
      {
        "at": "locks",
        "do": "stamp",
        "id": "phone",
        "stamp": "locked"
      },
      {
        "at": "radio",
        "do": "send",
        "path": [
          "phone",
          "tower"
        ],
        "label": "order 42?",
        "color": "amber",
        "lock": true
      },
      {
        "at": "light",
        "do": "send",
        "path": [
          "tower",
          "dc"
        ],
        "color": "amber",
        "lock": true
      },
      {
        "at": "arrives",
        "do": "count",
        "id": "watch",
        "from": 0,
        "to": 0.03,
        "decimals": 2,
        "unit": " s",
        "where": "sub",
        "turn": 2,
        "color": "amber"
      },
      {
        "at": "chips",
        "do": "set",
        "id": "dc",
        "kind": "gpu",
        "label": "Model"
      },
      {
        "at": "math",
        "do": "highlight",
        "ids": [
          "dc"
        ],
        "color": "violet"
      }
    ]
  },
  "narration": {
    "en": "Your phone {locks}locks the question, sends it {radio}as radio waves, then {light}as light in glass, and it {arrives}arrives in thirty milliseconds. Inside the building, {chips}chips {math}do the math."
  }
}
```

Keep it sparse. The layout lint warns when a version 2 diagram holds more than five boxes, one group frame and four small things written over them (badges, counts, notes, stored rows) at once. Split such a scene in two.

## 13. `code`: a panel of code

A panel with a title tab and a few short lines in a monospace face, and a strip for one note under it.

| Field | Meaning |
|---|---|
| `title` | What the listing is, at most 24 characters: a file name, a command, a format |
| `lines` | 1 to 8 lines of at most 34 characters, with their indentation. An empty string is a blank line |
| `steps` | See below |

| Step | Fields | On screen |
|---|---|---|
| `show` | `lines` | These lines are written in. Line numbers count from 1 |
| `mark` | `lines` | The highlighter band jumps to these lines and the others step back. An empty list takes it off |
| `note` | `text`, `color` | A short callout in the strip under the panel |

A line that no `show` names is never written. Show the outer lines first, then the lines inside as they are said, and move the `mark` to the line the voice is on.

```json
{
  "id": "share-config",
  "role": "teach",
  "part": "share",
  "visual": {
    "type": "code",
    "title": "nginx.conf",
    "lines": [
      "upstream app {",
      "  server app1:8080;",
      "  server app2:8080;",
      "}",
      "server {",
      "  proxy_pass http://app;",
      "}"
    ],
    "steps": [
      {
        "at": "conf",
        "do": "show",
        "lines": [
          1,
          4
        ]
      },
      {
        "at": "block",
        "do": "mark",
        "lines": [
          1
        ]
      },
      {
        "at": "a",
        "do": "show",
        "lines": [
          2
        ]
      },
      {
        "at": "b",
        "do": "show",
        "lines": [
          3
        ]
      },
      {
        "at": "pass",
        "do": "show",
        "lines": [
          5,
          7
        ]
      },
      {
        "at": "sends",
        "do": "show",
        "lines": [
          6
        ]
      },
      {
        "at": "sends",
        "do": "mark",
        "lines": [
          6
        ]
      },
      {
        "at": "turn",
        "do": "mark",
        "lines": [
          2,
          3
        ]
      },
      {
        "at": "rr",
        "do": "note",
        "text": "Round robin: take turns"
      }
    ]
  },
  "narration": {
    "en": "{conf}Here is the whole balancer config. {block}A block called app {a}lists copy one {b}and copy two. {pass}Then a single rule {sends}passes every request to that block. {turn}By default it just takes turns. {rr}That is round robin."
  }
}
```

## 14. `agenda` and `recap` cards: older storyboards only

The storyboards made before the template (the fixtures and the three videos of 13 December) name their parts on numbered cards: an `agenda` as their second scene, and a `recap` that ticks each card. A new video uses neither: a series refuses an `agenda` scene in a new narration and warns of the cards. This is how to read them.

**`agenda`.** One card for each part, in the order of `parts`. Each card comes in on its cue; a highlighter is then pulled over the titles.

| Field | Meaning |
|---|---|
| `cards[].part` | The part's id |
| `cards[].at` | When the card comes in |
| `cards[].tag` | Optional. One to three plain words under the title, at most 20 characters |
| `cards[].tagAt` | Optional. When the tag is written |
| `sweep` | Optional. When the highlighter is pulled over the titles; left out, straight after the last card |

```json
{
  "id": "agenda",
  "role": "agenda",
  "visual": {
    "type": "agenda",
    "cards": [
      {
        "part": "one",
        "at": "one",
        "tag": "under load"
      },
      {
        "part": "share",
        "at": "two",
        "tag": "between copies"
      },
      {
        "part": "health",
        "at": "three",
        "tag": "health checks",
        "tagAt": "sick"
      }
    ],
    "sweep": "all"
  },
  "narration": {
    "en": "{one}One server breaks under load. {two}A balancer shares it {three}between copies, and {sick}skips a sick one. {all}Watch each happen."
  }
}
```

**`recap`.** The same cards, all there as the scene starts. Each is ticked on its cue, and its takeaway is written on it.

| Field | Meaning |
|---|---|
| `cards[].part` | The part's id |
| `cards[].at` | When the card is ticked |
| `cards[].takeaway` | What to remember of the part, at most 30 characters |
| `cards[].takeawayAt` | Optional. When the takeaway is written, if not with the tick |

## 15. Commands

All of these are free except the one marked.

```bash
npm run yts -- validate --format short3 [topic...]              # content/shorts3 against the template
npm run yts -- stills <topic> --format short3 -l en -f 0,300    # frames -> out/<topic>/en/short3/stills
npm run yts -- stills <topic> --format short3 -l en --sheet     # contact sheets -> out/<topic>/en/short3/sheets
npm run yts -- stills <topic> --format short3 -l en -t blackboard --sheet   # the same on the dark board
npm run yts -- produce <topic> --format short3 --silent -l en   # preview without a voice
npm run yts -- produce <topic> --format short3 --cached -l en   # re-render with the recorded take
npm run yts -- produce <topic> --format short3 -l en            # SPENDS about 1,000 ElevenLabs credits
npm run yts -- verify <file.mp4> --format short3                # held to "frames" of the report.json beside it
npx tsx scripts/stills.ts <storyboard.json> en <frames> <outDir> [--sheet]   # any file of either version
```

- Plain `validate` checks only `content/storyboards`.
- `stills` prints each scene's frame range and step frames. With `--sheet` and no `-f` it draws a tile 12 frames after every cue.
- The request for a take is sent once and never again. If it fails with a timeout, 408 or 5xx, the take may be charged all the same: run `npm run yts -- credits` before producing again.
- `upload` and the publish job do not post a 3-minute Short yet: `upload` refuses one. A Short handed over by hand goes into `content/manual-posts.json` with its `spokenSha256` from the run's `report.json`.

## 16. Checklist

- [ ] `schemaVersion` is 2 and `format` is `"short3"`; the file is in `content/shorts3`.
- [ ] Scenes are in the template's order: hook, the teach scenes with one subscribe scene among them, why, recap, next, outro. No agenda.
- [ ] The hook is exactly one question of at most 16 words that opens with "Can", then the day line ("Day <N> of learning AI, from zero to hero.", N the lesson's day in words), then "Want to know how? Here's how."
- [ ] The question is literally true, concrete, free of acronyms (but AI) and of the video's `terms`, and the video answers it; in a series it asks back the `next` question of the episode before, with no "last time".
- [ ] The written hook line says the same question in 6 words or fewer.
- [ ] By 3 s both sides of the paradox are on the board; a step lands on "Want" and on "Here's".
- [ ] No spoken plan, part number, "first part", "in this video", "to recap", or list read out by number.
- [ ] The running example is anchored once, before any use, and travels the whole picture.
- [ ] Every new word has a gloss of three to six words and is listed in `terms`; no sentence over 16 words.
- [ ] Every `teach` scene names its part; parts are taught in order, each in one run, named like chapter labels.
- [ ] The subscribe line starts 0:40 to 1:05, right after the fix has been shown, and a re-hook question follows it.
- [ ] A `why` scene asks the hook back; the `recap` answers it in three or four sentences over the story's picture, with no numbers, and writes one short note for each sentence, 4 at most: the lines of its prescription.
- [ ] The next scene writes the open question as its note, in a few words, cued on the question's first word: the next case.
- [ ] The next scene is a cliffhanger of 55 to 70 characters that ends on a question mark; the outro is "Want to know? Watch the next video: <the next topic>. Subscribe to Doctor Punch so you don't miss it.", its topic at most 24 characters, the next lesson's title after the last video of a day.
- [ ] The ending is the standard one, with its tags: "[thoughtful] <the cliffhanger>. [pause] <the open question>? [long pause] [curious] Want to know? [pause] Watch the next video: <the next topic>. [warmly] Subscribe to Doctor Punch so you don't miss it.", heard for 13 s or more.
- [ ] About one delivery tag a scene, where the mood turns, and a [pause] before a reveal; never more than 3 in a scene, and none on screen.
- [ ] 2680 to 2710 spoken characters for 21 scenes, about 6 fewer for each scene more and more for each scene fewer; the outro is spoken for 4.5 s or more.
- [ ] Every scene has a step at `"@start"` or on its first words, and a step every 25 to 35 characters.
- [ ] Every box of a built diagram is named by a step; every line of a code panel by a `show`.
- [ ] Nothing the viewer must read is in the outro's picture.
- [ ] `validate --format short3 <topic>` prints no error and no warning.
- [ ] The contact sheets were looked at on the white board and on the dark one.
