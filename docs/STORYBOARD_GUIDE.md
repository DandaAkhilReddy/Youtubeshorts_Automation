# Storyboard guide

How to write a storyboard for a 59-second system design Short. A storyboard is one JSON file. The pipeline turns it into the same animated diagram with a voice-over in each of 3 languages (English, Hindi, Telugu), one video per language.

This file is generated from `src/llm/guide.ts`. Do not edit it by hand: change the source and run `npm run guide`. The script writer model reads exactly this text.

## 1. What a storyboard is

A storyboard has two halves.

- **The picture**, written once and shared by every language: a list of scenes, and for each scene a visual (boxes, arrows, a sequence, a hash ring or a log) plus the steps that animate it. Every word drawn on screen is English.
- **The voice**, written once per language: what is said during each scene. The narration carries cue markers such as `{lb}`. A step with `"at": "lb"` fires at the moment the word after `{lb}` is spoken, in whichever language is playing. That is how one animation stays in sync with three voices.

The video is vertical and exactly 59 seconds long. On screen there is a header with the concept name, the diagram, a hook line for the first 2.5 seconds and an end card after the last word. Nothing on screen explains: the voice does that. If the diagram is not moving, nothing is.

The file lives at `content/storyboards/<topicId>.json`.

| Field | What it is |
|---|---|
| `schemaVersion` | Always `1`. |
| `topicId` | The topic's id from `content/curriculum.json`, unchanged. |
| `title` | The concept name shown in the header, in English (text, up to 28 characters). |
| `kicker` | Optional small label above the title: the area of system design (text, up to 24 characters). |
| `hook` | The stake line shown large under the opening picture for the first 2.5 seconds, in English, the same in every language (text, up to 34 characters, at most 6 words). The schema lets you leave it out; always write one. See section 2. |
| `persona` | Optional: who narrates each language, as the id of a narrator persona from `config/channel.json`, per language (`{"en": "roast", "hi": "roast"}`). A language it leaves out is narrated by the channel's default narrator, in the teacher tone. The pipeline sets it when it writes a narration. Writing a storyboard yourself, ask who narrates before you write (section 10), set this field to the answer and write each narration in its narrator's tone. |
| `scenes` | 2 to 8 scenes, played in order. Four or five is right for most topics. |
| `youtube` | Title, description, tags and hashtags, one block per language. See section 12. |

Each scene has three fields:

| Field | What it is |
|---|---|
| `id` | An id: lowercase letters, digits, `-` or `_`, starting with a letter, at most 24 characters. Unique in the storyboard. |
| `visual` | One of the four visual types (sections 4 to 8). |
| `narration` | The spoken text per language, with cue markers: `en` always, plus `hi` and `te`. Up to 900 characters per scene and language. |

**Every scene declares its whole picture.** No state carries over from the scene before: not a highlight, not a badge, not a failed node. To change the picture, declare a different one: the old one fades out and the new one builds itself.

**To continue a picture, declare it again unchanged:** the same nodes with the same ids, in the same rows, with the same groups. When the boxes land in the same places at the same sizes, the new scene takes over without a cut. The boxes stand still, and only what differs between the two scenes dissolves. In such a scene:

- State to keep is set again at `"@start"`: a badge, a highlight, a `fail`, a `hide`, a changed second line, the entries of a log, the keys of a ring. It is in place on the scene's first frame, with no animation, wherever it is listed among the steps.
- Messages, pulses and notes cued at `"@start"` still play as the scene begins. A `clear` listed after one of them there waits for it, and so does whatever is listed after that `clear`.
- The start of such a scene is movement only when the picture changes there: state the scene before ended with goes out because it is not set again, state it did not have comes in, or, in a sequence, the messages of the scene before are cleared. A scene that opens just as the one before ended shows nothing new, and the rule of a step every few seconds runs straight across it.
- A box that arrives in a later scene is declared from the first scene on, with `hidden`, so the layout does not move when it appears.
- Anything that changes where the boxes are, or how large their text is, makes it a new picture, which fades out and builds itself again: a box more or less; stored rows under the last row (room is kept for them); a longer label or log entry, when that makes all of them smaller.
- A sequence is a new picture when its number of messages moves the actor cards or changes their size. The same actors with as many messages as the scene before always carry on, their cards never get larger as messages are added, and from four messages on the conversation starts at the top of the stage. Unless captions are drawn into the video, which makes the stage shorter, one message and two are centred on it, each at a height of its own, and these counts are always one picture: three and four messages with two or three actors, four to seven with four actors, and six and seven with any number. Where else the cards give up size depends on the number of actors and on their labels, how long they are and whether one takes two lines, so for a scene that does not carry on, the validator says with how many messages it would.
- A ring is a new picture when a seventh key makes every key label smaller, and when the label of a key lands in another place. Key labels make room for one another and for the "new" badge of a node that joins, so declare a node that joined in the scene before `hidden` again and `add` it at `"@start"`: just declared, it has no badge, and a label beside it may move.
- A log is a new picture when one of the two scenes has `read` steps and the other has none, and the same for `commit`: room is kept under the lanes for the pointer, and above them for the marker, only in a scene that uses it.

## 2. The 59 seconds

The voice starts 0.3 seconds in and should finish around second 54. The end card, which asks for the follow, holds for the rest. Do not spend narration on "like and subscribe".

| Beat | Seconds of narration | English characters | Hindi characters | Telugu characters | Its job |
|---|---|---|---|---|---|
| Hook | 0 to 3 | about 45 | about 40 | about 40 | One short line with the stake or the question. Something is already moving. |
| Problem | 3 to 10 | about 120 | about 110 | about 110 | Show the naive setup breaking. The viewer should feel why the concept exists. |
| Mechanism | 10 to 32 | about 340 | about 315 | about 315 | How it works, in two or three steps. One new element or one new movement per step. |
| Failure or edge case | 32 to 45 | about 205 | about 190 | about 190 | Break something on screen and show the mechanism coping, or show the trade-off it costs. |
| Takeaway | 45 to 54 | about 145 | about 135 | about 135 | The rule to remember and when to reach for it, said once. |

Hook and problem usually share the first scene. The mechanism takes one or two scenes, the failure or edge case one, the takeaway one.

**The hook.** A viewer decides in about two seconds whether to swipe away, and three things have to work together in that time:

- **The picture.** The first scene's boxes are all there on the very first frame, which is the picture a feed shows before the video plays. There is no intro and no title card.
- **The `hook` line.** A stake line of at most 6 words, shown large in the strip under the diagram from the first frame and gone after 2.5 seconds: "1 server. 1 million users.", "Two buyers. One last ticket." It is read, not spoken, so digits are fine here and nowhere else. It states the stake of the first scene; it is not the title again and not a full sentence. If it uses a number, the number is plainly an illustration (section 11).
- **The voice.** Start on the stake or the question, with no greeting and no "in this video". Put a cue marker on one of the first four or five words so that something moves within the first 2 seconds.

Good openings name a concrete situation: one server and a traffic spike, two people buying the last ticket, a database that has just lost its primary. Weak openings define the term ("Load balancing is a technique that...").

**Keep it moving.** Every sentence should make something visibly happen: a box appears, a message travels, a node fails, a badge changes. Aim for a step every two to four seconds, and never let more than 5 seconds of narration pass with nothing new on screen. If a sentence has nothing to show, cut the sentence or find what it should show. Write the picture first and the words second: decide what the viewer sees in each scene, then say what they are looking at.

**One idea per scene.** A scene that explains two things explains neither in ten seconds.

**Make each video its own.** The same skeleton every day (same boxes, same four scenes, same title pattern) reads as mass-produced, and YouTube limits channels that look that way. Pick the visual type and the angle that fit this topic: a real failure mode, a trade-off, a surprising consequence.

## 3. Cue markers

A cue marker is an id in curly braces, written immediately before the word that should trigger a step:

```
"The {lb}load balancer {fan}spreads the requests across three servers."
```

Markers are never spoken. Rules:

- The id follows the same rules as every other id: lowercase letters, digits, `-` or `_`, starting with a letter, at most 24 characters.
- A marker may appear only once in a scene's narration. The same id can be reused in another scene; cues belong to their scene.
- Several steps can share one cue. They fire together.
- Every cue that a step uses must be in that scene's narration **in every language**. Every marker in the narration should be used by at least one step.
- **Every language's narration of a scene has the same markers in the same order as the English.** The steps are one list shared by all languages, and their order is part of the story: the box appears, then the message is sent, then the highlight is cleared.
- Put the marker before the word that names what the step shows. Technical terms stay English in every language, so the marker usually sits before the same word everywhere: `{health}health checks` in English, Hindi and Telugu alike. When Hindi and Telugu word order moves a verb to the end of the sentence, keep the marker on the noun, or rephrase so the order of markers holds. A marker on that verb would also fire later than in English, often by a second or two, and in every language a step has to come at least every 5 seconds.
- Do not put a marker inside a word, and use curly braces for nothing else.

Besides a cue id, `at` accepts three anchors that do not depend on a word: `"@start"` (the scene begins), `"@end"` (its narration ends) and a percentage such as `"@40%"` (that far through the scene's narration). Use them for motion that belongs to no particular word: a follow-up message while a sentence finishes, traffic that keeps flowing. Prefer cue ids for everything the narration names, because a percentage lands on different words in different languages.

A step at `"@end"`, or on a marker that comes after the last word of the narration, belongs to the moment the next scene takes over. In every scene but the last it is brought forward so that it still gets a little under a second on screen, and the validator warns about it. Cue anything the viewer has to take in on a word.

## 4. Choosing the visual

| Type | Use it when the idea is | Typical topics |
|---|---|---|
| `diagram` | Things and what flows between them: boxes, arrows, messages. The default. | Load balancing, caching, queues, sharding, replication, API gateways, rate limiting, CDNs, an MCP host calling tools. |
| `sequence` | Who says what to whom, in order. The order is the lesson. | Handshakes, two-phase commit, OAuth, a tool call round trip, retries with idempotency keys. |
| `ring` | Keys and nodes on a hash ring. | Consistent hashing, virtual nodes, rebalancing when a node joins or leaves. |
| `log` | Append-only logs side by side. | Leader and follower replication, Kafka partitions and offsets, write-ahead logs, Raft's log. |

A storyboard can mix types. A topic's `visuals` list in the curriculum says which ones suit it. Do not force a ring or a log onto a topic that is really boxes and arrows.

Colours: `cyan`, `violet`, `amber`, `green`, `red`, `pink`, `blue`, `slate`. Every kind of box has a sensible default colour, so leave `color` out unless the colour means something: green for healthy or accepted, red for failed or rejected, amber for a warning or something to watch. Keep a colour's meaning the same through the whole video.

## 5. `diagram`: boxes, arrows and messages

| Field | What it is |
|---|---|
| `type` | `"diagram"` |
| `layout` | Optional. `"rows"` (the default) stacks tiers top to bottom. `"circle"` puts every node on a ring: peers in a cluster, gossip, quorums. |
| `rows` | The node ids arranged top to bottom, each row left to right: 1 to 4 rows of 1 to 4 ids each. Every node appears exactly once. |
| `nodes` | 1 to 14 boxes. Each: `id` (an id), `kind` (a kind), `label` (text, up to 14 characters), `sub`? (text, up to 16 characters), `color`? (a colour), `hidden`? (`true` or `false`). |
| `edges` | Optional. Up to 20 arrows. Each: `from` (an id), `to` (an id), `label`? (text, up to 12 characters), `dashed`? (`true` or `false`), `both`? (`true` or `false`), `hidden`? (`true` or `false`). |
| `groups` | Optional. Up to 4 labelled dashed containers drawn around some nodes: a region, a cluster, an MCP host. Each: `id` (an id), `label` (text, up to 18 characters), `members` (a list of 1 to 8 ids), `color`? (a colour), `hidden`? (`true` or `false`). |
| `steps` | Optional, but a diagram without steps does not move. Up to 18 steps. |

A node's `kind` says what the box is, and picks its default colour: `user`, `client`, `mobile`, `server`, `service`, `database`, `cache`, `queue`, `loadbalancer`, `gateway`, `cdn`, `storage`, `worker`, `broker`, `lock`, `clock`, `cloud`, `dns`, `llm`, `agent`, `mcp`, `tool`, `file`, `key`, `tower`, `router`, `datacenter`, `gpu`, `cpu`, `stopwatch`, `box`. On the whiteboard, the channel's look, a box is drawn as the thing it is, in the place and at the size the layout gives it, its label written across it: `user` a person who acts out its messages (it talks as it sends, waits with an hourglass for an answer, looks up when a message reaches it, cheers at a tick, frets when it is down), `client` a laptop, `mobile` a phone, `server` a rack, `service` a hexagon, `database` a drum with a lid, `cache` a memory module, `queue` stacked envelopes, `loadbalancer` a pair of scales, `gateway` an arch a message passes through, `cdn` a globe, `storage` a folder, `worker` a cog, `broker` a hub, `lock` a padlock, `clock` an alarm clock, `cloud` a cloud, `dns` a signpost, `llm` a chip with a sparkle, `agent` a robot, `mcp` a USB-C plug, `tool` a toolbox, `file` a page, `key` a tag with a key, `tower` a cell tower (a lattice mast on its cabinet, its label on the cabinet), `router` a network router (a puck with arrows over a row of port lights), `datacenter` a data center (a low building with racks of blinking lights in its window and fans on its roof), `gpu` an AI chip (a grid of tiny cores), `cpu` a processor (four big cores), `stopwatch` a stopwatch (in a 3-minute Short a `count` written on its second line turns its hand; otherwise the hand rests at twelve, whatever the second line says), and only `box` a plain box (other looks draw every kind as a box with its icon). A tower, a router, a data center and the two chips run while they are highlighted, as when a message goes through them: the tower's waves pulse, the lights chase, the cores light in waves. So pick the kind for what the thing is, never for its picture: a client of an MCP host is a `service`, not a `gateway`, which reads as a doorway. Use `box` only when nothing else fits. `label` is its name; `sub` is an optional second line for a role, an address or a version. Keep `sub` to a word or two: about 9 characters fit when four boxes share the row and about 13 otherwise. A label or second line too long for its box is reported as an error, with the length that does fit. A node, edge or group with `"hidden": true` starts invisible and keeps its place in the layout until a `show` step brings it in.

Node ids and group ids are unique within the scene, and no group may reuse a node's id. Steps refer to nodes and groups by id, and to an arrow as `"from>to"` (either direction names the same arrow). Cue ids are separate: a cue may have the same name as a node.

With `"layout": "circle"`, `rows` is still required and still lists every node once. The nodes are placed around the ring clockwise from the top, in the order they appear in `rows`; where one row ends and the next begins makes no difference. Arrows are straight lines across the ring.

| `do` | Fields besides `at` and `do` | What the viewer sees |
|---|---|---|
| `show` | `ids` (a list of 1 to 8 ids or edges) | Hidden nodes, groups or edges pop in. Showing a node also draws the arrows that touch it, unless an arrow is itself `hidden`. A hidden node or arrow that a message is about to use appears by itself just before the message sets off, so `show` is for things that come in without one. |
| `hide` | `ids` (a list of 1 to 8 ids or edges) | They fade out. |
| `send` | `path` (a list of 2 to 6 ids), `label`? (text, up to 14 characters), `color`? (a colour), `count`? (a whole number, 1 to 8), `outcome`? (`"ok"` or `"fail"`), `wait`? (`true` or `false`) | A glowing dot travels node to node along the arrows in `path`, about half a second per arrow, and each node it reaches pings. `count` sends a burst; `label` rides on the first dot; `outcome` stamps a tick or a cross on the last node. A dot that reaches a failed node dies there with a cross. Every hop needs an edge (either direction). The node that sends it then waits for an answer until a message reaches it, however many scenes later: on the whiteboard a person holds an hourglass all that time, and comes back into the picture still holding it. For a message that asks for nothing back (a reply, a "yes"), or whose answer goes somewhere else (into the chat), write `"wait": false`: its sender does not wait. |
| `broadcast` | `from` (an id), `to` (a list of 2 to 6 ids), `label`? (text, up to 14 characters), `color`? (a colour), `outcome`? (`"ok"` or `"fail"`), `wait`? (`true` or `false`) | Dots leave one node for several others at the same moment: fan-out, replication, heartbeats, health checks. Each target needs an edge to `from`. `wait` is as on `send`. |
| `highlight` | `ids` (a list of 1 to 8 ids or edges), `color`? (a colour) | A steady glow around nodes, groups or arrows. It stays until `clear`. |
| `pulse` | `ids` (a list of 1 to 8 ids or edges) | One quick ping: "look here". |
| `dim` | `ids` (a list of 1 to 10 ids or edges) | Fades things into the background until `clear`, so what is left stands out. |
| `clear` | none | Removes every highlight, dim and note. Use it when the story moves on. |
| `fail` | `ids` (a list of 1 to 6 ids) | The node goes down: it shakes and turns red. Messages sent to it from now on are lost. |
| `recover` | `ids` (a list of 1 to 6 ids) | The node comes back up. |
| `badge` | `id` (an id), `text` (text, up to 12 characters), `color`? (a colour) | A small chip on the corner of a node: a role, a count, a status. Empty text removes it. |
| `set` | `id` (an id), `label`? (text, up to 14 characters), `sub`? (text, up to 16 characters), `kind`? (a kind), `color`? (a colour) | The node changes its label, second line, kind or colour with a flash: a follower becomes the leader. |
| `store` | `id` (an id), `text` (text, up to 16 characters) | A row of data drops under the node: a record in a database, an entry in a cache, a job in a queue. The newest three stay visible under a node in the bottom row, the newest one or two under a node with a row below it, where they lie over the arrows to that row: a row hides the head of an arrow that points up into the node (or both ways), and where the rows are close, as in a diagram of four rows, a second row hides the head of the arrow down to the node beneath. In three rows a second row can hide that head too, for a moment whenever the node swells, as it does each time a message lands on it: there, keep to one row under a node that messages land on. The validator reports a hidden arrowhead, also one hidden only while the node swells. |
| `note` | `text` (text, up to 36 characters), `near`? (an id), `color`? (a colour) | A short callout. With `near` it sits just above that node; without, in the strip under the diagram. It stays about three seconds, and a new note replaces the old one. |

### Layout rules that keep a diagram neat

- **Rows follow the flow, top to bottom.** Whoever starts the request is in the top row (users, clients), the entry point is below (load balancer, gateway), then the services, then the data (databases, caches, queues). A request should travel down the screen and a reply back up.
- **At most 4 boxes in a row and 4 rows.** The frame is a phone screen. Three rows of one to three boxes reads best; nine or ten boxes is the practical ceiling for a scene. If the idea needs more, it is two scenes.
- **Connect neighbouring rows.** An arrow between adjacent rows is a clean line. An arrow that skips a row, or joins two distant boxes of the same row, runs across other boxes. Reorder the rows or the boxes within a row until the arrows do not cross.
- **One arrow per pair of nodes.** Messages can travel along it in either direction. Set `both` when the arrowheads should show that. Use `dashed` for a link that is optional, asynchronous or not there yet.
- **Labels are short English names**, at most 14 characters, in Title Case: "Load Balancer", "Orders DB", "Cache". No sentences, no abbreviations a beginner would not know. The same thing keeps the same id and label in every scene.
- **Edge labels and message labels are one or two words:** "HTTPS", "req 1", "ack", "health?". An arrow's label is drawn on the middle of the arrow: on an arrow between two boxes of one row it hides the arrowhead when it is longer than four characters, and in a row of three or four boxes there is no room for one. The validator says how long a label may be.
- **Label a message or its arrow, not both.** A message label travels along the arrow and would pass over the arrow's own label.
- **A message label needs room beside its arrow.** It rides beside its dot, on one side for the whole way, usually the side towards the middle of the stage; near the edge of the stage it shows once its dot has moved far enough for it to fit. Between two neighbouring rows that is free space; between two boxes of the same row, or across a circle, it is on top of a box, so send that message without a label or say it with a note. The validator plays every diagram scene the way it is drawn, in every language the storyboard has, and reports whatever a label is drawn over: a box, a badge that is already up, a stored row, a tick or a cross, another label, the title of a group, a note.
- **An arrow must not run behind a box or through the title of a group.** The validator reports both.
- **Badges are one short word.** A badge hangs off the top right corner of its box. On a box that an arrow enters from above, a long badge covers the arrowhead, more so when the box pulses as a message lands: about eight characters fit in a row of one or two boxes, seven in a row of three, four in a row of four, and the validator says how many. A long badge also covers the start of an arrow that leaves its box upwards. Use the box's second line for anything longer.
- **Plain characters only.** Everything drawn on screen (labels, second lines, badges, notes, stored rows, the title, the hook) uses Latin letters, digits and common punctuation. No arrows, check marks, emoji or other symbols, and no Hindi or Telugu script: the video's fonts cannot draw them, and the validator rejects them.
- **One label size per scene.** All the boxes of a scene share the size of the label with the least room, so one long name in a crowded row makes every label small. Shorten that name, or move its box to a row with fewer boxes. A name too long for one line at that size is broken onto two; next to names that could be broken too and are not, such as "Schema Check" beside "Value Check", its box looks unlike theirs, and the validator says how short to make it.
- **Few notes.** A note is a caption of a few words for the one thing the picture cannot show ("Single point of failure", "Round robin"). One per scene is plenty, 2 is the limit. Never put a sentence on screen: the voice explains, the picture shows.
- **Keep notes out of the hook's and the end card's way.** A note without `near` appears in the strip under the diagram. The hook line occupies that strip for the first 2.5 seconds of the video, and the end card takes it over when the last word has been spoken. So do not fire such a note in the first three seconds of the first scene or in the last three seconds of the last scene. In a diagram, `near` draws the note just above that node instead, over whatever is drawn there: an arrowhead, an arrow label, a badge, the title of a group, the rows stored under the box above, or the header when the node is in the top row of a full diagram. Use it only for a node with free space above it; the validator reports anything a note covers.
- **Group members sit next to each other** in the rows. A group is drawn as one box around all of its members, so anything placed between them looks like a member too.
- **Two groups need room between them.** A frame is drawn a little outside its members, so two groups side by side in a row of three or four boxes, or one above the other in a diagram of four rows, run into each other. Side by side, put a box that is in neither group between them in their row, or give the row fewer boxes; one above the other, put a row of boxes that are in neither group between them, or use fewer rows. The validator reports frames that meet.
- **Leave out what the story does not use.** Every box should be touched by at least one step or carry a message.

## 6. `sequence`: who says what to whom

The actors stand side by side at the top, each with a lifeline running down. Every message draws an arrow from one lifeline to another, each lower than the one before, with its label.

| Field | What it is |
|---|---|
| `type` | `"sequence"` |
| `actors` | 2 to 4 actors, left to right. Each: `id` (an id), `kind` (a kind), `label` (text, up to 12 characters), `color`? (a colour). |
| `messages` | 1 to 9 messages, in the order they happen. Each: `at` (a cue), `from` (an id), `to` (an id), `label` (text, up to 20 characters), `kind`? (`"call"`, `"reply"`, `"async"` or `"fail"`). |

A message's `kind` sets how the arrow is drawn: `call` (the default) is a solid arrow, `reply` a dashed arrow back, `async` an open arrowhead for fire-and-forget, and `fail` a message that does not get through. Set `to` equal to `from` for something an actor does on its own ("validate", "write to disk"): it is drawn as a loop on that lifeline.

Order the actors so that most arrows join neighbours: client on the left, then what it talks to, then what that talks to. Give every message its own cue so that the arrows appear one at a time as they are named. There are no other steps in a sequence; the messages are the animation.

All the actors' labels are drawn at one size, the size of the one with the least room, so prefer short names when there are four actors. An actor of kind `lock` is red by default, and in a sequence a red arrow reads as a message that failed: give a lock a `color`.

## 7. `ring`: a hash ring

Positions are degrees clockwise from the top of the ring, 0 to 359. A key belongs to the first node at or after its position, going clockwise.

| Field | What it is |
|---|---|
| `type` | `"ring"` |
| `nodes` | 2 to 8 nodes. Each: `id` (an id), `label` (text, up to 8 characters), `pos` (a number, 0 to 359), `color`? (a colour), `hidden`? (`true` or `false`). A node with `"hidden": true` is absent until an `add` step. |
| `keys` | Optional. Up to 10 keys. Each: `id` (an id), `label` (text, up to 8 characters), `pos` (a number, 0 to 359). Keys are invisible until a `place` step. |
| `steps` | Optional. Up to 14 steps. |

| `do` | Fields besides `at` and `do` | What the viewer sees |
|---|---|---|
| `place` | `keys` (a list of 1 to 8 ids) | Keys drop onto the ring at their positions. A dot walks clockwise from each key to the node that owns it, and the key takes that node's colour. |
| `add` | `node` (an id) | A hidden node joins the ring. Only the keys in its arc walk to it, and a readout counts how many keys moved. |
| `remove` | `node` (an id) | The node gets a red cross and leaves. Only its keys walk on to the next node. |
| `highlight` | `ids` (a list of 1 to 8 ids), `color`? (a colour) | A glow on nodes or keys until `clear`. |
| `arc` | `from` (a number, 0 to 359), `to` (a number, 0 to 359), `color`? (a colour) | Lights up the stretch of ring from `from` to `to` degrees, clockwise. |
| `clear` | none | Removes highlights, arcs and notes. |
| `note` | `text` (text, up to 36 characters), `color`? (a colour) | A short callout in the strip under the ring. It stays about three seconds. |

Node ids and key ids are unique within the scene, and a key may not reuse a node's id. At least one node must be visible from the start, and no two nodes may share a position. Keep nodes at least 40 degrees apart and keys at least 15 degrees from each other and from any node, so the labels do not collide. The node boxes shrink as the ring fills up and all their labels are drawn at one size, the size of the one with the least room, so prefer short names on a ring of seven or eight nodes. Choose positions so that the point is visible: when a node joins, a few keys should move and most should stay.

## 8. `log`: append-only logs side by side

Each lane is a row of numbered cells that fills from the left.

| Field | What it is |
|---|---|
| `type` | `"log"` |
| `lanes` | 1 to 4 lanes, top to bottom. Each: `id` (an id), `label` (text, up to 12 characters), `kind`? (a kind), `color`? (a colour). |
| `capacity` | Optional cells per lane (a whole number, 4 to 8). Six when left out. |
| `steps` | Optional. Up to 16 steps. |

| `do` | Fields besides `at` and `do` | What the viewer sees |
|---|---|---|
| `append` | `lane` (an id), `text` (text, up to 5 characters), `color`? (a colour) | A new entry lands in the next free cell of a lane. A lane that is already full flashes and drops it. |
| `replicate` | `from` (an id), `to` (a list of 1 to 3 ids) | Every entry the source has and a target lacks flies across to the same cell of that target. Copies sent to a failed lane are lost with a red flash, and a failed lane sends nothing. |
| `commit` | `index` (a whole number, 1 to 8) | A commit marker slides to this position (counting from 1), and the entries before it turn green in every lane. |
| `read` | `lane` (an id), `index` (a whole number, 1 to 8) | A reader's offset pointer appears under this position of the lane, or slides there from where it was. |
| `truncate` | `lane` (an id), `count` (a whole number, 1 to 8) | The last `count` entries of the lane are dropped. |
| `fail` | `lane` (an id) | The lane goes down: it shakes and turns red. |
| `recover` | `lane` (an id) | The lane comes back. It has missed what was replicated while it was down, until the next `replicate`. |
| `highlight` | `lanes` (a list of 1 to 4 ids), `color`? (a colour) | A glow on whole lanes until `clear`. |
| `clear` | none | Removes highlights and notes. |
| `note` | `text` (text, up to 36 characters), `color`? (a colour) | A short callout in the strip under the lanes. It stays about three seconds. |

Entry text is tiny: "x=1", "A", "42". With a capacity of 7 or 8 the cells are narrow, so keep every entry to 3 or 4 characters there. Put the leader in the top lane. All the lane labels are drawn at one size, and a block grows with its name only as far as the cells leave it room, so a long name makes every lane label small. Positions in `commit` and `read` count from 1 and cannot go past the capacity, and a lane holds no more entries than the capacity.

Every lane starts empty, in every scene. To open a scene on logs that already hold entries, add the `append`, `replicate` and `commit` steps that build them with `"at": "@start"`; steps that share a moment run in the order they are listed, except `fail` and `recover`, which hold for their whole moment: the copies a `replicate` sends to a lane that fails at the same moment are lost, whichever of the two is listed first. To show a follower lagging, replicate to the other lanes and leave it out. To show one missing writes, `fail` it before the `replicate`. To open on a follower that holds entries and is down, `append` them to it directly and `fail` it.

## 9. Pacing and length

The video is exactly 59 seconds. The voice starts at 0.3 s and must leave at least 1.5 s at the end, so at most 57.2 seconds of speech fit. Aim for 54. Under 46 seconds the video feels empty.

Length is judged in characters of spoken text: cue markers do not count, spaces do. The speaking rates below are estimates that the pipeline uses until a real voice take exists. The last column is the same target in words, which are easier to count while writing; the character count is what is checked.

| Language | Characters per second | Aim for (54 s) | Not less than (46 s) | Not more than (57.2 s) | Aim for, in words |
|---|---|---|---|---|---|
| English (`en`) | 15.8 | 831 | 704 | 881 | about 150 |
| Hindi (`hi`) | 14.5 | 762 | 646 | 809 | about 145 |
| Telugu (`te`) | 14.5 | 762 | 646 | 809 | about 115 |

The table is for a storyboard with 5 scenes. Each scene break adds a short pause, so fewer scenes leave room for a few more characters. The validator does the exact sum and reports the estimate in seconds, at the pace of the voice that reads the narration: a voice measured faster or slower than the rate here has its own pace in `config/channel.json`, and a request for its narration gives the budget at that pace. Writing by hand, `npm run yts -- personas --topic <topicId>` and the MCP tool `narrators` say each narrator's pace: multiply the table's numbers by it.

- Count before you finish. A script that runs long is the most common reason a storyboard is sent back. A first draft tends to run long: write to the word count, then cut.
- Hindi and Telugu get fewer characters than English. A natural Hindi or Telugu version of an English narration comes out about as long as the English, which is too long: say the same facts in fewer words.
- A take that runs slightly long is sped up by at most 7 percent. Past that, the narration is rewritten shorter, so writing to the budget the first time saves a round.
- Never pad to reach the target. A tight 50 seconds beats a padded 54.
- Spread the length the way the beat table in section 2 does. No scene should be much shorter than six seconds of speech, or its picture has no time to play.
- Short sentences. One breath each. The voice is a text-to-speech model: commas and full stops are its only pauses.

## 10. Language and style

- **English (`en`).** Clear, energetic, conversational English for developers. Short sentences. Second person. No filler, no "in this video".
- **Hindi (`hi`).** Conversational, code-mixed Hindi the way Indian developers actually talk. Write Hindi in Devanagari script and keep technical terms in English, in Latin script (load balancer, server, cache, request, database). Never translate a technical term into a formal Hindi word. Friendly "aap"/"hum" register, short sentences.
- **Telugu (`te`).** Conversational, code-mixed Telugu the way Telugu developers actually talk. Write Telugu in Telugu script and keep technical terms in English, in Latin script (load balancer, server, cache, request, database). Never translate a technical term into a formal Telugu word. Friendly spoken register (మనం / మీరు), short sentences.

For every language:

- **Write for the ear.** Second person, present tense, active verbs. No "in this video", no "let's dive in", no "basically".
- **Numbers are written as words, never digits**, because a voice model reads digits unpredictably: "three servers", "ninety nine percent", "HTTP two". In Hindi and Telugu, a number that is part of a technical name stays an English word in Latin script ("server two"); a plain count can be a Hindi or Telugu word.
- **No symbols the voice would stumble on:** no %, /, &, =, arrows, brackets or emoji in narration. Write "percent", "or", "and".
- **Technical terms are English, in Latin script, in every language**, spelled exactly as on the diagram: load balancer, server, cache, request, database, leader, replica. The viewer is reading "Load Balancer" on screen while hearing it.
- **Hindi and Telugu are written natively, not translated.** Start from what the scene shows and say it the way a developer would say it to a colleague in that language. A sentence-by-sentence translation of the English sounds like one. The meaning, the facts and the cue markers must match the English; the phrasing should not.
- **Hindi and Telugu narration is in its own script** (हिन्दी, తెలుగు), with only the English technical terms in Latin letters. Do not write Hindi or Telugu in Latin letters in the narration.
- Everything on screen (labels, notes, badges, the header title) is English in all three videos.

### Tone: who is talking

Every narration is spoken by a narrator, and every narrator speaks in one tone. The request for a narration names its narrator and that narrator's tone; a narration written without such a request is for the channel's default narrator, in the teacher tone. The tone changes the words and the attitude. It never changes the picture, the cue markers, the facts, the order of the key points or the length budget.

**Teacher.** A clear, energetic teacher who makes the idea click: friendly, direct and encouraging.

It does this:

- Starts from a concrete situation and builds the idea one step at a time, at the pace of the picture.
- Names the concept once it has been shown ("this is called round robin") and states its cost plainly.
- Ends on the rule to remember, said simply.

It never does this:

- Hypes or oversells: no "insane", no "mind-blowing".
- Talks down to the viewer: no "obviously", no "as everyone knows".

**Roast.** A blunt senior engineer who has been paged at three in the morning by every mistake in this video, and roasts the bad decision before explaining the fix.

It does this:

- Roasts decisions, never people: the single server, the missing health check, the retry loop without backoff, the shortcut the viewer is about to take.
- Dry, deadpan one-liners in short, punchy sentences. A consequence may be exaggerated for a laugh only when it is plainly a joke ("your pager becomes a lifestyle"), never as a claim.
- Jabs go where the picture earns them, at most two in a scene: one that sets up a point, and one that closes the scene on the fix. Between them the real mechanism is said straight: the roast is the setup and the explanation is the payoff.
- Each jab is short and lands on something the picture shows, a box failing or a message lost, or plays while a new picture builds itself. The picture never stands still for a joke.
- Ends on the fix, said plainly, so the viewer leaves knowing what to do.

It never does this:

- Calls anyone a name. No "idiot", "stupid", "noob" or "clown", aimed at the viewer or at anyone else.
- Mocks a group of people or anyone's identity: no jokes about juniors or freshers, managers, a country, a city, a language, an accent, a gender, an age, a religion or anyone's background.
- Mocks a real company, product, team or person, by name or by an obvious hint.
- Swears, even mildly or with letters masked, or uses a slur.
- Says something false as sarcasm. A voice-over cannot be heard winking, so every sentence must be true as spoken: make the joke with true words.
- Lets a joke replace a step of the explanation, or push the narration over its length budget.

In every tone:

- The explanation is complete and accurate: every key point, in order, within the same length budget. A tone changes how things are said, never what is true.
- The picture, the cue markers and the steps are the same in every tone. Only the words change.
- No profanity, no slurs, no sexual or violent content, nothing hateful, in any language, spelled out or masked.
- Never insult or mock the viewer, a person, a group of people, a company, a product or a team.
- Hindi and Telugu follow these rules in their own code-mixed speech: the attitude in natural sentences of that language, the technical terms in English, the same speaking rate and budget as any other narration in that language.

The narrator of each language is recorded in the storyboard's `persona` field, and that narrator's voice reads the narration, so each narration is written for the narrator its request names. The languages of one storyboard can have different narrators: the Hindi video can be a roast while the English one is taught. Section 13 shows one scene in both tones.

Who narrates is the channel's choice, never the writer's: a rotation in `config/channel.json` picks the narrator of each language of a topic from the day its video is published. A request from the pipeline has already asked, and names the narrator. Writing a storyboard yourself, ask before you write: `npm run yts -- personas --topic <topicId> --day <YYYY-MM-DD>`, with the day the video is published (today when left out), or the MCP tool `narrators`. Set `persona` to the field it gives, leave `persona` out when it gives none, and write each narration in its narrator's tone. A language the storyboard already has keeps the narrator it records.

## 11. Accuracy

The audience is developers, and one wrong claim costs the channel its credibility.

- **Say the true thing simply.** Simplify by leaving details out, never by saying something false. "The balancer stops sending traffic to a server that fails its health checks" is simple and true. "A load balancer guarantees zero downtime" is simple and false.
- **No invented facts.** No statistics, dates, version numbers, benchmark figures or quotes unless they are in the topic's key points. If a number is only an illustration, make that obvious: "say a thousand requests a second".
- **No claims about how a named company's system works.** A familiar situation is a fine setting (a flash sale, a cricket final, a ticket rush at ten in the morning). "This is how Netflix does it" is a claim you cannot check.
- **The part that breaks or attacks has no brand.** A real product may appear as a neutral example ("a host, like Claude Desktop or VS Code"). The server that is buggy, slow, hostile or leaking is always generic: a Search server, a Payments service, Server 2.
- **Use the standard name** for the concept and its parts, and say what it is called: "this is called round robin".
- **Every mechanism has a cost. Say it** when it matters: a cache can serve stale data, replication lags, a queue hides a slow consumer until it is full.
- **The picture must be as true as the words.** A message goes only where a real one would go. A node that the narration says is down has had a `fail` step.
- Cover the topic's key points, in their order. Do not add a second concept because there is time left.

## 12. YouTube title, description and tags

One block per language, in `youtube.en`, `youtube.hi` and `youtube.te`: `title` (text, up to 95 characters), `description` (text, up to 2000 characters), `tags` (a list of up to 15 pieces of text, up to 30 characters each), `hashtags` (a list of up to 5 hashtags).

- **Title.** Lead with the stake or the surprise, then the concept name: "One server crashed and nobody noticed | Load Balancing". Keep it under 70 characters so the Shorts feed does not cut it off; the hard limit here is 95. No emoji, no words in capitals except acronyms, and nothing the video does not deliver.
- **Hindi and Telugu titles** are written the way viewers search: the opening phrase in everyday Hindi or Telugu in Latin letters or in English, the concept name in English, and the language named at the end ("... | Load Balancing in Hindi", "... | Load Balancing in Telugu"). This is the one place where Hindi or Telugu is written in Latin letters.
- **Do not repeat a title pattern** from video to video. "X explained in 59 seconds" every day looks mass-produced. Each title states what is specific to this video.
- **Description.** Two or three sentences that say what this video shows, in the video's language and in the same style as the narration, then a blank line and one line about the series. It must be written for this video; do not reuse one from another topic. At most 2000 characters and 5000 bytes.
- **Tags.** Five to ten: the concept, its common spellings and its area, plus "system design hindi" or "system design telugu" on those channels. At most 15 tags of 30 characters each. Tags matter little; do not stuff them.
- **Hashtags.** Exactly 3, each starting with `#` and without spaces: `#systemdesign`, one for the concept, and one for the audience (`#backend` or `#softwareengineering` in English, `#hindi`, `#telugu`). The pipeline appends them to the description; do not write them into the description yourself.
- The characters `<` and `>` are not allowed in a title or a description. YouTube rejects the upload.

## 13. A worked scene

This is the third scene of a storyboard about load balancing. It shows the mechanics; do not copy its structure into other topics.

```json
{
  "id": "failure",
  "visual": {
    "type": "diagram",
    "rows": [["users"], ["lb"], ["s1", "s2", "s3"]],
    "nodes": [
      {"id": "users", "kind": "user", "label": "Users"},
      {"id": "lb", "kind": "loadbalancer", "label": "Load Balancer"},
      {"id": "s1", "kind": "server", "label": "Server 1"},
      {"id": "s2", "kind": "server", "label": "Server 2"},
      {"id": "s3", "kind": "server", "label": "Server 3"}
    ],
    "edges": [
      {"from": "users", "to": "lb"},
      {"from": "lb", "to": "s1"},
      {"from": "lb", "to": "s2"},
      {"from": "lb", "to": "s3"}
    ],
    "steps": [
      {"at": "crash", "do": "fail", "ids": ["s2"]},
      {
        "at": "health",
        "do": "broadcast",
        "from": "lb",
        "to": ["s1", "s2", "s3"],
        "label": "health?",
        "color": "amber",
        "outcome": "ok"
      },
      {"at": "stops", "do": "dim", "ids": ["s2", "lb>s2"]},
      {"at": "stops", "do": "badge", "id": "s2", "text": "out", "color": "red"},
      {"at": "others", "do": "send", "path": ["users", "lb", "s1"], "count": 2, "outcome": "ok"},
      {"at": "others", "do": "highlight", "ids": ["s1", "s3"], "color": "green"},
      {"at": "@88%", "do": "send", "path": ["users", "lb", "s3"], "count": 2, "outcome": "ok"}
    ]
  },
  "narration": {
    "en": "Now suppose server two {crash}crashes. The load balancer keeps sending small {health}health checks to every server. Server two does not answer, so the balancer {stops}stops sending it traffic. Requests flow to the {others}healthy servers, and your users never notice.",
    "hi": "अब मान लीजिए server two {crash}crash हो गया। Load balancer हर server को छोटे-छोटे {health}health checks भेजता रहता है। Server two जवाब नहीं देता, तो {stops}balancer उसे traffic भेजना बंद कर देता है। Requests {others}healthy servers पर चली जाती हैं, और users को पता भी नहीं चलता।",
    "te": "ఇప్పుడు server two {crash}crash అయిందనుకోండి. Load balancer ప్రతి server కి చిన్న {health}health checks పంపుతూనే ఉంటుంది. Server two reply ఇవ్వదు, కాబట్టి {stops}balancer దానికి traffic పంపడం ఆపేస్తుంది. Requests {others}healthy servers కి వెళ్తాయి, users కి తేడా కూడా తెలియదు."
  }
}
```

What to notice:

- Five boxes in three rows, and every arrow joins neighbouring rows.
- Four cues and seven steps in about fifteen seconds. Two pairs of steps share a cue, and one extra message is anchored at `"@88%"` so traffic keeps flowing while the last sentence ends.
- Every sentence shows something: the crash, the health checks, the server being taken out, traffic moving to the healthy servers.
- The health-check message sent to the failed server dies there with a cross. The renderer does that on its own because `s2` has had a `fail` step.
- The three narrations carry the same four markers in the same order, each before the same English term, and none is a word-for-word translation of another.
- "server two" is written in words, in Latin script, in all three.

The YouTube block for that storyboard:

```json
{
  "en": {
    "title": "One server crashed and nobody noticed | Load Balancing",
    "description": "Why one server is never enough, how a load balancer spreads requests with round robin, and how health checks route around a crashed server.\n\nOne system design concept a day, explained with animated diagrams.",
    "tags": [
      "load balancing",
      "load balancer",
      "system design",
      "distributed systems",
      "round robin",
      "health checks",
      "high availability"
    ],
    "hashtags": ["#systemdesign", "#loadbalancing", "#backend"]
  },
  "hi": {
    "title": "Server crash hua, phir bhi site chalti rahi | Load Balancing in Hindi",
    "description": "एक server क्यों काफ़ी नहीं होता, load balancer round robin से requests कैसे बाँटता है, और health checks crashed server को कैसे हटा देते हैं।\n\nहर दिन एक system design concept, animated diagrams के साथ।",
    "tags": [
      "load balancing",
      "load balancer",
      "system design hindi",
      "system design in hindi",
      "round robin",
      "health checks"
    ],
    "hashtags": ["#systemdesign", "#loadbalancing", "#hindi"]
  },
  "te": {
    "title": "Server crash ayina users ki teliyadu | Load Balancing in Telugu",
    "description": "ఒక్క server ఎందుకు సరిపోదు, load balancer round robin తో requests ని ఎలా పంచుతుంది, health checks crash అయిన server ని ఎలా తప్పిస్తాయి.\n\nప్రతి రోజు ఒక system design concept, animated diagrams తో.",
    "tags": [
      "load balancing",
      "load balancer",
      "system design telugu",
      "system design in telugu",
      "round robin",
      "health checks"
    ],
    "hashtags": ["#systemdesign", "#loadbalancing", "#telugu"]
  }
}
```

The same scene in the roast tone. The visual and its steps are exactly the ones above; only the narration is new:

```json
{
  "en": "Servers crash. Pretending they won't is the real bug. Server two {crash}crashed. The balancer sends {health}health checks, hears nothing, and {stops}stops sending it traffic. Requests flow to the {others}healthy servers, and users never notice. Skip the health checks, and they will.",
  "hi": "Servers crash होते हैं। नहीं होंगे, ये मानना ही असली bug है। {crash}Server two crash हो गया। Balancer {health}health checks भेजता है, जवाब नहीं आता, तो उसका traffic {stops}बंद कर देता है। Requests {others}healthy servers पर जाती हैं, users को पता भी नहीं चलता। Health checks हटाइए, फिर पता चलेगा।",
  "te": "Servers crash అవుతాయి. అవ్వవు అనుకోవడమే అసలు bug. Server two {crash}crash అయింది. Balancer {health}health checks పంపుతుంది, reply రాదు, కాబట్టి దానికి traffic {stops}ఆపేస్తుంది. Requests {others}healthy servers కి వెళ్తాయి, users కి తేడా కూడా తెలియదు. Health checks తీసేయండి, అప్పుడు తెలుస్తుంది."
}
```

- Two jabs, the most one scene has: the first sets up the crash (designing as if servers never crash), the last closes the scene on the fix (leaving out the health checks). Both are at decisions, neither is aimed at the viewer or at anyone else, and both are true as spoken.
- The first is said while the new picture builds itself and the second while the last requests travel, so the screen is never still for a joke.
- Between them the mechanism is said straight: the crash, the health checks, the traffic taken away, the requests that go on to the healthy servers, the users who never notice.
- The same four markers in the same order, before the same English terms, and each narration is within a tenth of its teacher version's length.

## 14. Checklist

Structure

- [ ] `schemaVersion` is 1, and `topicId`, `title` and `kicker` match the topic.
- [ ] There is a `hook` of at most 6 words that states the stake.
- [ ] 2 to 8 scenes, each with a unique id, one idea and its own complete picture.
- [ ] Hook, problem, mechanism, failure or edge case, takeaway, in that order, covering the topic's key points.

Picture

- [ ] The visual type fits the idea.
- [ ] At most 4 boxes in a row and 4 rows; rows follow the flow from top to bottom; arrows do not cross.
- [ ] Every label is short English, and the same thing has the same id and label in every scene.
- [ ] Every `send` and `broadcast` travels along declared edges; every id in a step exists in that scene.
- [ ] At most 2 notes in a scene, a few words each, and none under the diagram during the hook or the end card.

Motion

- [ ] Something moves within the first 2 seconds.
- [ ] Every sentence makes something happen; no 5 seconds pass without a step.
- [ ] Every cue used by a step is in the narration, and every marker in the narration is used.

Words

- [ ] The narration fits the budget in section 9 for every language.
- [ ] No digits and no symbols in narration.
- [ ] Technical terms are English in Latin script and match the labels on screen.
- [ ] Hindi and Telugu narration is natural speech in its own script, with the same cue markers in the same order as the English.
- [ ] Each narration is in its narrator's tone: the one its request names, or, writing by hand, the one you asked for and recorded in `persona` (section 10). A roast jabs at decisions, never at people, and never swears.
- [ ] Nothing is invented: no made-up numbers, no claims about named companies, nothing false for the sake of simplicity.

YouTube

- [ ] Each language has a title that leads with the stake, a description written for this video, five to ten tags and exactly 3 hashtags.

Check a finished storyboard with `npm run yts -- validate <topicId>`. It reports schema errors, ids that do not resolve, missing cues, narration that does not fit, words no tone allows and narrators the config cannot voice.
