/** The contracts of the kit: what a film is (data), what the planner makes of it, and what a shot type and a screen are. */
import type {ReactNode} from 'react';
import type {Rect} from '../ui/time';
import type {LaidLine} from './lines';
import type {Music, PlannedMusic} from './music';
import type {Hush, RoomTone} from './sounds';
import type {Style, Zone} from './zones';

export type Lang = 'en' | 'te';

// ---------------------------------------------------------------- film.json (checked by schema.ts)

/** One action. Every other key is an argument of that action. In film.json `at` and `until` (and a shot's `at`) may be {"en": cue, "te": cue}. */
export type Do = {
  at: string;
  act: string;
  /** Frames after the cue, -12 to 20. */ after?: number;
  /** Cue at which it is finished. */ until?: string;
  [arg: string]: unknown;
};
export type Crop =
  | string
  | {
      /** Plate px held at the middle of the subject's place. */ focus?: [number, number];
      /** 1 = the photograph's width fills the screen. */ zoom?: number;
      /** Or: this box, whole. */ box?: [number, number, number, number];
      /** Or: this part of the screen. */ part?: string;
      /** Or: a named framing as it is above the presenter's head: the loop's last picture is the film's first. */ above?: string;
    };
export type ScreenData = {app: string; [field: string]: unknown};
export type Move = 'in' | 'out' | 'reveal' | 'truck' | 'hold';
export type FilmShot = {
  id?: string;
  at: string;
  /** Cut this many frames after the cue instead of 2 before it (1 to 30): into a pause, onto an echo. */
  after?: number;
  use: string;
  plate?: string;
  crop?: Crop;
  move?: Move;
  enter?: 'cut' | 'whip' | 'flash';
  screen?: ScreenData;
  screens?: Record<string, ScreenData>;
  print?: Record<string, string | string[]>;
  do?: Do[];
  about?: string;
  closer?: boolean;
  optional?: boolean;
  /** What must stay readable: a part of the screen, "screen", a box in plate px, or "none". */
  keep?: string | [number, number, number, number];
  [field: string]: unknown;
};
/** A cue, or one per language where the edges are not the same; a moment whose edges name one language only exists only there. */
export type Edge = string | Partial<Record<Lang, string>>;
export type PerLang<T> = T | Partial<Record<Lang, T>>;
/** The big line of an "alone" moment: its rows in every language, the word in yellow, and a short text after the voice. */
export type BigLine = Partial<Record<Lang, string[]>> & {yellow?: PerLang<string>; then?: PerLang<string>};
export type FilmMoment = {
  id: string;
  from: Edge;
  to: Edge;
  line?: string | Partial<Record<Lang, string>>;
  /** Without it: the presenter as a layer in front of the film. */ style?: Style;
  /** The photograph of the room behind them; without it the shot's own (alone) or the first with `behind`. */ room?: string;
  big?: BigLine;
  /** Alone: this much nearer, 1 to 1.3. */ near?: number;
  /** The layer: they do not slide down again (the film's last moment, for the loop). */ stay?: boolean;
};
export type FilmScene = {
  id: string;
  narration: Partial<Record<Lang, string>>;
  shots: FilmShot[];
  moments?: FilmMoment[];
};
export type CaptionRules = {
  /** Spoken words -> what is written. */ write?: Record<string, string>;
  /** Written word -> colour of its pill. */ tone?: Record<string, 'danger' | 'success'>;
  /** Written words that start a new line, always. */ breakBefore?: string[];
  /** Written words that stand on one card, "Your Name": looks "reel" and "split". The line shrinks for them if it has to. */ keep?: string[];
};
export type FilmData = {
  film: string;
  /** "news": 40 to 180 seconds, faster cuts. */ format?: 'news';
  /** "reel": look B, the usual one: the presenter below and the picture on the whole screen in turns. Without it: look A. "split" (not used): the presenter below from the first frame to the last. split.ts. */ form?:
    | 'split'
    | 'reel';
  /** "reel", 60: while the presenter is there the story has the upper 60 percent of the screen, they the lower 40 (zones.ts), and the pace is slow. Without it about half and half. */ upper?: 60;
  /** The daily films: the presenter on the screen for about this many percent of the time, most pictures real: share.ts. It changes no picture. */ share?: number;
  /** "reel", true: an older film, begun when wide and small pieces stood as strips over a soft copy of themselves, keeps every picture as it was. Never in a new film. */ strips?: boolean;
  /** true: no whole film but one piece that is joined to films later (the last seconds with another sentence): the rules about a film's length do not count. */ part?: boolean;
  title?: string;
  gold?: string;
  clock?: string;
  captions?: Partial<Record<Lang, CaptionRules>>;
  /** The bed under the voice: music.ts. */ music?: Music;
  scenes: FilmScene[];
};

// ---------------------------------------------------------------- words.json

export type Word = {
  i: number;
  scene: string;
  w: number;
  text: string;
  start: number;
  end: number;
  frame: number;
  /** As the recording's alignment gave its start, and how the real one was found. */ recorded?: number;
  how?: string;
};
export type WordsFile = {
  what?: string;
  estimated?: boolean;
  fps: number;
  frames: number;
  seconds: number;
  voice: string | null;
  /** Where a finished sentence was laid in: from raw frame `at` on, everything comes `by` frames later. */ moved?: {
    at: number;
    by: number;
  }[];
  /** The finished sentences laid in. */ lines?: LaidLine[];
  scenes: {id: string; firstWord: number; lastWord: number; [k: string]: unknown}[];
  words: Word[];
  [k: string]: unknown;
};

// ---------------------------------------------------------------- plan.json (written by plan.ts)

/** An action with its time: `at` (and `until`) are seconds on the shot's clock, `frame` is the film's. */
export type PlannedAct = {act: string; at: number; until?: number; frame: number; [arg: string]: unknown};
export type PlannedShot = {
  id: string;
  scene: string;
  /** Film frames: first, and first of the next shot. */
  from: number;
  to: number;
  /** The film frame at which this shot's clock is 0: its own cut, or for a closer shot the cut of the shot it goes on from. */
  zero: number;
  use: string;
  plate: string;
  crop: Crop;
  /** A closer shot: the framing it snaps from. */
  before?: Crop;
  move: Move;
  enter: 'cut' | 'closer' | 'whip' | 'flash';
  screens: Record<string, ScreenData>;
  print: Record<string, string[]>;
  /** Printed papers its shot type draws itself. */
  labels?: string[];
  acts: PlannedAct[];
  /** Wide film only: where its camera stands, set by the planner (settleWide, video/wide.ts) or by hand in the day file's `fix`. */
  view?: WideView;
  /** Wide film, a closer shot: the view it moves on from. */
  viewFrom?: WideView;
  /** Wide film: something crosses to a second machine; two photographs for up to three seconds (video/Crossing.tsx). */
  cross?: Cross;
  keep?: string | [number, number, number, number];
  about: string;
  words: string;
  /** Id of the presenter's moment it belongs to. */
  moment: string | null;
  /** Layout of that moment, when it is not the layer. */
  style?: Style;
  /** Fields of its shot type. */
  extra: Record<string, unknown>;
};
/** Stage px per plate px, plate point `focus` at stage point `at`; `tilt`: px the camera travels down a thing that is taller than its place. `crop`: the framing it was made for. */
export type WideView = {
  s: number;
  focus: [number, number];
  at: [number, number];
  tilt?: number;
  crop?: Crop;
  /** Made for a pane of a crossing, not for the whole frame. */ pane?: true;
};
/** `other`: the second machine, planned like any shot. `edge`: stage x of the cut between them. `opens`: the film frame on which the edge comes in. The message leaves `from` (a part of the first screen) at `at` and lands on `to` after `frames`; frames count from the film's beginning. */
export type Cross = {
  other: PlannedShot;
  /** The first machine's view in its pane; the other has it in its own `view`. */ view?: WideView;
  edge: number;
  opens: number;
  message: {
    at: number;
    frames: number;
    tone: 'cyan' | 'violet' | 'amber' | 'green';
    chip?: string;
    from?: string;
    to?: string;
    back?: boolean;
  };
};
export type PlannedMoment = {
  /** Wide film: where the presenter stands. */ side?: 'left' | 'right';
  /** Wide film: the last picture, with room for YouTube's end screen. */ end?: boolean;
  stay?: boolean;
  /** "upper": they come up from below, because the picture had the whole screen before. */ rise?: boolean;
  /** "upper": they go down again, because it has it afterwards. */ sink?: boolean;
  id: string;
  from: number;
  to: number;
  frames: number;
  seconds: number;
  shots: string[];
  says: string;
  line?: string;
  words: {text: string; start: number; end: number}[];
  style?: Style;
  /** Photograph behind the presenter. */ room?: string;
  near?: number;
  big?: PlannedBig;
};
export type BigWord = {text: string; frame: number; yellow?: boolean};
/** `size` in px. `hit`: the frame of the word that counts; the picture jumps a little there. */
export type PlannedBig = {rows: BigWord[][]; size: number; hit: number; then?: BigWord};
export type CardToken = {text: string; frame: number; width: number; tone?: 'danger' | 'success'};
export type Card = {
  from: number;
  to: number;
  text: string;
  size: number;
  /** The pill's reach over and under the baseline in em, where letters go further than English ones. */ pill?: {
    up: number;
    down: number;
  };
  tokens: CardToken[];
  /** Wide film: stage x of its middle, when it gives way to the presenter. */ mid?: number;
};
/** `until`: film frame a travelling sound runs to. `char`: the letter a key makes. */
export type Sound = {
  frame: number;
  sound: string;
  db: number;
  shot: string;
  why: string;
  until?: number;
  char?: string;
};
export type Plan = {
  /** "wide": 1920 x 1080. */ format?: string;
  /** "reel": look B; "split": not used; without it look A. */ form?: 'split' | 'reel';
  /** 60: the story has the upper 60 percent of the screen. */ upper?: 60;
  /** Only in a film with "share". */ share?: number;
  film: string;
  lang: Lang;
  estimated: boolean;
  fps: number;
  frames: number;
  gold: string;
  clock: string;
  voice: string | null;
  moved: {at: number; by: number}[];
  lines: LaidLine[];
  shots: PlannedShot[];
  moments: PlannedMoment[];
  cards: Card[];
  sounds: Sound[];
  rooms: RoomTone[];
  hushes: Hush[];
  /** Only in a film with music. */ music?: PlannedMusic;
  dropped: string[];
  notes: string[];
  problems: string[];
};

// ---------------------------------------------------------------- photographs (photos.json, written by kit.mjs photos)

export type Quad4 = [[number, number], [number, number], [number, number], [number, number]];
export type Layer = {file: string; box: Zone4};
type Zone4 = [number, number, number, number];
export type PlateData = {
  size: [number, number];
  photo: string;
  /** The photograph with its screens cut out. */
  fg: string | null;
  /** `soft`: the screen is out of focus: how unsharp its edges are, px of the photograph (sigma). Live text is drawn equally soft, by its own shadow. `bloom`: how much of the lit panel's glow lies on what is round it, under it and before it (1; a wall screen in daylight has hardly any, 0 where a hand stands before it). */
  screens: Record<
    string,
    {quad: Quad4; canvas: [number, number]; shade: Layer | null; glare: Layer | null; soft?: number; bloom?: number}
  >;
  points: Record<string, unknown>;
  paper: Record<string, Quad4>;
  pieces: Record<string, Layer>;
  /** Framings chosen by eye for the subject's place: scale (stage px per plate px), plate point `focus` at stage point `at`. */
  crops?: Record<string, {s: number; focus: [number, number]; at: [number, number]}>;
  /** The thing in a photograph without a screen, plate px [x, y, w, h]. */
  subject?: Zone4;
  /** Canvas px (1200 wide) at the top of the screen that are outside the photograph. */
  cut?: number;
  /** Wide film (render/wide.py): it stands whole, box `stand` in its px, in a room of the stage's own size. */
  wide?: {
    room: string;
    stand: Zone4;
    /** The box its picture fills, plate px. */ body: Zone4;
    /** Its foot is on a table. */ ground?: boolean;
  };
  /** Framings in which nothing has to stand inside the subject area (a wall of cables, names at the edge): `keep` is "none" there. */
  open?: string[];
  /** Type is drawn this much larger here, because the screen is small in the picture. */
  big?: number;
  [k: string]: unknown;
};
export type TallData = Record<
  string,
  {
    file: string;
    size: [number, number];
    dy: number;
    dx?: number;
    /** Wide film: exactly this box, plate px. */ at?: Zone4;
  }
>;
export type Photos = {plates: Record<string, PlateData>; tall: TallData};

// ---------------------------------------------------------------- the clock of a shot, as a builder sees it

export type Acts = {
  list: PlannedAct[];
  has(act: string): boolean;
  /** The nth (from 0) action of this name, or undefined. */
  get(act: string, n?: number): PlannedAct | undefined;
  /** When it happens (seconds on the shot's clock); Infinity when the shot has no such action. */
  at(act: string, n?: number): number;
  /** The same, but long past when the shot has no such action: what no action brings is there from the start. */
  when(act: string, n?: number): number;
};

export type TypedKind = 'key' | 'phone' | 'token';
export type ActSpec<D = any> = {
  /** For KIT.md and error messages, a few words. */
  does: string;
  /** Sound names with level, as "name@-22"; several with " + ". */
  sound?: string;
  /** Frames it needs before the shot may end (default 6). */
  frames?: number;
  /** It types or streams a text: length, letters' sounds and the end follow from it. */
  types?: (data: D, act: PlannedAct, all: Acts) => {text: string; kind: TypedKind} | null;
  /** Its arguments, for error messages: name -> what. A name ending in "!" is required. */
  args?: Record<string, string>;
  /** The argument that holds words which are spoken at that moment: the planner gives the action their times, `beats` [[start, end], ...], and their end as `until`. */
  says?: string;
};

/** A piece of software. `t` is the shot's clock: 0 at the cut, going on through a closer shot. */
export type ScreenProps<D> = {
  t: number;
  w: number;
  h: number;
  data: D;
  acts: Acts;
  /** Type this much larger. */ big: number;
  /** Canvas px at the top that nobody sees. */ cut: number;
};
export type ScreenDef<D = any> = {
  app: string;
  does: string;
  /** Field -> what it is, for KIT.md and for refusing unknown fields. A name ending in "!" is required. */
  fields: Record<string, string>;
  acts: Record<string, ActSpec<D>>;
  /** Problems of the data, in plain words. Runs in Node: no DOM, no frame. */
  check?: (data: D) => string[];
  /** After planning, with every action of the shot and its closer shots: what may not be meant (a note of the plan). */
  hints?: (data: D, acts: Acts) => string[];
  /** Places on the canvas, px of w x h: for crop "line", `keep`, lights that leave or land. */
  parts?: (p: Omit<ScreenProps<D>, 't'>) => Record<string, Rect>;
  /** Part a "line" crop shows when the author names none. */
  line?: (data: D, acts: Acts) => string;
  draw: (p: ScreenProps<D>) => ReactNode;
};

/** A shot type draws the whole stage for one shot. */
export type ShotProps = {
  t: number;
  /** The film's frame. */ f: number;
  shot: PlannedShot;
  acts: Acts;
  /** The shot's cut and end on its own clock. */ cut: number;
  end: number;
  zone: Zone;
};
export type ShotDef = {
  use: string;
  does: string;
  /** Its own fields beside the common ones, name -> what. */
  fields: Record<string, string>;
  /** Its own actions beside the screen's and the common ones (video/room.tsx). */
  acts: Record<string, ActSpec>;
  /** Crop when the author names none. */
  crop?: string;
  /** It writes its own screens from its fields (two laptops that talk): screen of the photograph -> its data. */
  fill?: (extra: Record<string, unknown>, plate: PlateData) => Record<string, ScreenData>;
  /** Something of its own that a crop can go to (a page): the names of its parts, and its framing (`s`: stage px per its own px). */
  parts?: (shot: PlannedShot) => string[];
  framing?: (shot: PlannedShot, crop: Crop, zone: Zone) => {s: number; focus: [number, number]; at: [number, number]};
  /** It needs a photograph with a screen, paper ... Returns problems in plain words. Runs in Node. */
  check?: (shot: PlannedShot, plate: PlateData) => string[];
  draw: (p: ShotProps) => ReactNode;
};
