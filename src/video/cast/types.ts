/**
 * The API between the cast's engine and the designs that draw it.
 *
 * The engine owns time: where each figure stands, when it walks, points, nods and blinks, what its face shows and
 * what its mouth says, worked out from the board's plan (src/video/scenes/board.ts), the narration's word timings
 * and the frame, with every anticipation, overshoot and follow-through already in the numbers. A design owns
 * geometry: it resolves the reaches it is handed with its own bone lengths, turns the figures to the facing it is
 * handed, maps the expression weights onto its face, and draws. It never moves, resizes or retimes anything: a hand
 * goes where it is sent (clamped to its reach) and a figure stands where it is put. This is the repository's "a
 * design draws, the layout places".
 *
 * Conventions: px of the 1080x1920 frame, y down; degrees, clockwise positive (SVG `rotate`). `facing` runs from -1
 * (profile, facing screen-left) through 0 (the viewer) to 1 (profile, facing screen-right). Sides 'L' and 'R' are
 * screen sides at facing 0, and stay with the same limb as a figure turns. A head's `nod` is positive down.
 */
import type React from 'react';
import type {CastDesignId} from '../../core/brand';
import type {SceneRole} from '../../core/storyboard';
import type {Box, Point} from '../kit/geometry';
import type {Rect} from '../theme';
import type {Viseme} from './lipsync';

export type Side = 'L' | 'R';

/**
 * The faces the doctor makes, as weights: neutral is what the weights leave. None of them closes the eyes, lowers
 * the upper lid or bares teeth. `joy` is held to 0.6 and `content` to 0.4 (and the two together to 0.6), because
 * both close the eyes from below near full weight.
 */
export type Expression = 'happy' | 'joy' | 'proud' | 'surprised' | 'curious' | 'worried' | 'content' | 'cool';

/** The mouths: the five the lip sync draws, and a closed smile for a happy silence. Never teeth. */
export type MouthShape = 'closed' | 'half' | 'open' | 'oo' | 'ee' | 'smile';

/** The doctor's hands. A design that draws fewer maps the others onto its nearest. */
export type HandShape = 'rest' | 'point' | 'open' | 'wave' | 'thumbsUp' | 'grip' | 'fist' | 'pinch';

/** The whole cast at one video frame. */
export type CastState = {
  frame: number;
  /** Where the cast may draw (`CAST_LANE`), and the line its feet and the plush's seat rest on (`CAST_FLOOR`). */
  lane: Rect;
  floor: number;
  /**
   * The line the plush sits on and the lane's subscribe button stands on: the floor, or in a video with burned-in
   * captions the top of their band, which the doctor stands behind (`CAST_SHELF`). A state without it is the floor's.
   */
  shelf?: number;
  /** The highest any part of the figures may reach: clear of the strip above the lane by `CEILING_GAP`. */
  ceiling: number;
  /**
   * Drawing order. 'plush-behind' holds from the first frame until the hug: the plush, then the doctor, with a held
   * plush arm between his body and his near arm. 'hug' is the hug's interleaving: his near arm round the plush, its
   * near arm round his back.
   */
  order: 'plush-behind' | 'hug';
  doctor: DoctorState;
  plush: PlushState;
  /**
   * A prop of the moment. 'subscribe': the small subscribe as a button standing in the lane, which the doctor walks to
   * and taps (the video draws it with its own subscribe piece, in `box`, `frame` frames into a window of
   * `durationInFrames`, without the piece's own hand, its bell at the end of the button away from him; `tap` is the
   * point of its near end a finger presses, `press` the frame of the window it is pressed on). 'cable': the knotted
   * cable of the opening gag, in the plush's lap (off by default).
   */
  prop: {kind: 'subscribe'; box: Box; frame: number; durationInFrames: number; bell: 'left' | 'right'; tap: Point; press: number; aside?: true} | {kind: 'cable'; knot: number; at: Point} | null;
  /**
   * The scene the frame is in: its role in the video (the hook, the recap, the outro and so on; null for a scene
   * without one), how many frames into it, and its length. A design that brings a figure on only at some moments reads
   * them here.
   */
  scene: {role: SceneRole | null; frame: number; durationInFrames: number} | null;
};

export type DoctorState = {
  /** The pelvis, the rig's root, in px; and px per rig unit (the engine sets it so he stands 300 px tall). */
  at: Point;
  scale: number;
  facing: number;
  /**
   * The head relative to the body: turn -1..1, nod in degrees (+ down), tilt in degrees (+ clockwise). The face's turn
   * from the viewer is `facing + head.turn`: a design draws the face at that sum, never adds the facing twice. While he
   * speaks the engine keeps that sum within `SPEAKING_YAW` (acting.ts), so the mouth is always seen.
   */
  head: {turn: number; nod: number; tilt: number};
  /** Torso pitch (+ forward) and side bend, in degrees; the breath (0..1, the chest's rise); shoulder lift in px (+ up). */
  lean: number;
  bend: number;
  breath: number;
  shoulders: number;
  arms: Record<Side, ArmState>;
  legs: Record<Side, LegState>;
  /** Secondary motion: coat swing (degrees) and lift (0..1), crown tufts and fur lag (-1..1), ear flick (0..1), stub tail (degrees). */
  follow: {coatSwing: number; coatLift: number; tufts: number; fur: number; ears: number; tail: number};
  /** 0: the pixel shades up on his crown; 1: down on his eyes. Kept up by default. */
  shades: number;
  /**
   * Both hands up (0 down, 1 up, a little over 1 as they overshoot), when he asks the viewer to subscribe. A design
   * that draws arms raises both; one that draws them from its own reaches may leave it.
   */
  handsUp?: number;
  /**
   * Each arm's point, for a design that lifts a whole arm toward what is pointed at: how far (0..1, a little over as
   * it overshoots), eased in and out over about ten frames, and the point it aims at.
   */
  lift?: Record<Side, {amount: number; aim: Point | null}>;
  face: FaceState;
};

export type ArmState = {
  /** Where the hand's working point goes, in px: the fingertip of a point, the palm of a grip, a tap or a hold. Null: the rest pose. */
  target: Point | null;
  /**
   * How far each joint has turned from the rest pose toward the reach that puts the hand on `target` (0 rest, 1 there;
   * a little above 1 overshoots; a little below 0 is the wind-up, the hand drawn back). Sampled a frame apart, so a
   * strike breaks joint by joint and its arc comes from the joints' rotations.
   */
  unroll: {upper: number; fore: number; hand: number};
  shape: HandShape;
  /** Which way the elbow bends when the target can be reached either way. */
  elbow: 'down' | 'out';
  /** In front of the body or behind it. Switched only while the arm is clear of the body. */
  z: 'front' | 'back';
  /** Contact squash of the hand, 0..1 (a tap landing, a grip closing). */
  squash: number;
  /**
   * For a pointing hand, the point its index finger aims at (the centre of the box it names): the design turns the
   * hand so the finger lies on the line from the fingertip to it. Null for every other hand. A 'point' is drawn as an
   * index finger out and the other fingers curled, the thumb tucked over them: never an L, never horns.
   */
  aim: Point | null;
};

export type LegState = {
  /** The point on the floor under the ankle (above it while the foot swings), in px. A planted sole never moves. */
  sole: Point;
  /** The foot's pitch in degrees (+ toes up): the roll onto the toe, the heel strike. */
  pitch: number;
  planted: boolean;
};

export type FaceState = {
  /** How much of each expression shows, each 0..1, together at most 1. */
  expression: Partial<Record<Expression, number>>;
  /** Where the pupils look inside the head, -1..1 each way; (0, 0) is the viewer. The eyes get there before the head turns. */
  eyes: {x: number; y: number};
  /** 0 open, 1 shut. Only a blink closes the lids, for 4 to 6 frames. */
  blink: number;
  /** From the lip sync while a word is said; closed, or a closed smile, otherwise. `viseme` is the sound the shape
   *  stands for (lips pressed for m, b and p; lower lip to the teeth for f and v), for a design that draws them apart. */
  mouth: {shape: MouthShape; open: number; viseme?: Viseme};
  /** The accents of speech: a brow lift (0..1), a small head bob (px, + down), the inner brows drawn together (0..1). */
  accent: {brow: number; bob: number; knit: number};
};

export type PlushState = {
  /** The seat, on the floor, in px; and px per rig unit (sized so it sits about 305 px tall). */
  at: Point;
  scale: number;
  /** Whole-body rotation and lean in degrees; squash 0..1 (a bounce); facing -1..1. */
  rot: number;
  lean: number;
  squash: number;
  facing: number;
  head: {turn: number; nod: number; tilt: number};
  arms: Record<Side, PlushArmState>;
  /** The legs' swing from the sitting pose, in degrees. */
  legs: Record<Side, {swing: number}>;
  /** Embroidered eyes look a little; they are always open. The mouth: a calm smile, a small round "o", a glad wide smile (no teeth). */
  face: {look: {x: number; y: number}; eyes: 'open'; mouth: 'smile' | 'o' | 'glad'};
  /** Fur lag (-1..1), cap tilt (degrees). */
  follow: {fur: number; cap: number};
};

export type PlushArmState = {
  /**
   * 'held': its mitt is in the doctor's hand. 'free': it hangs and swings. 'posed': sent toward `target` (a clap, a
   * shrug, a cheer, a wave). 'hug': round the doctor's back, toward `target` (only the mitt shows at his far side).
   */
  mode: 'free' | 'held' | 'posed' | 'hug';
  /** For 'held', the doctor's palm; for 'posed' and 'hug', where the mitt goes. */
  target: Point | null;
  /** A free arm's swing from hanging, in degrees. */
  swing: number;
  /** In front of the doctor, behind him, or hidden behind his back in the hug. */
  z: 'front' | 'back' | 'hidden';
};

/** What a design tells the engine about its figures, in rig units at scale 1, facing the viewer. Offsets from the pelvis (the seat for the plush), y down. */
export type CastRig = {
  doctor: {
    /** Soles to crown fluff, standing; pelvis above the soles. */
    height: number;
    hip: number;
    /** The widest the figure is, its coat included. */
    width: number;
    shoulder: Record<Side, Point>;
    eyes: Point;
    /** The head as a circle, from the pelvis: the engine keeps every hand clear of it. */
    head: Point & {r: number};
    arm: {upper: number; fore: number; hand: number};
    leg: {thigh: number; shin: number; ankle: number};
    /** How far apart the soles stand, at rest. */
    stance: number;
    /**
     * How far from his pelvis, sideways, the lane's subscribe button is pressed (its near end). Left out: where his
     * finger reaches, a little out from his shoulder. A design whose plush presses it (`tapper`) sets it to leave the
     * plush room between him and the button. Such a plush comes on for the press and is not sitting beside him: so
     * where it is set, the larger button of style 2, which he presses alone (`aside`), may stand where the plush's
     * seat is, and the design keeps the plush away from it. Where it is left out the plush keeps its seat, and that
     * button stands clear of it like any other.
     */
    tapReach?: number;
  };
  plush: {
    /** Seat to cap top, sitting. */
    seated: number;
    width: number;
    shoulder: Record<Side, Point>;
    eyes: Point;
    arm: {upper: number; fore: number; mitt: number};
  };
};

export type CastDesign = {
  id: CastDesignId;
  rig: CastRig;
  /** Draws both figures from the state, in frame coordinates, inside `state.lane`. SVG content, without the `<svg>` element. */
  Cast: React.FC<{state: CastState}>;
  /** The box the ink of a state reaches, from the rig's own geometry and each part's margin: no browser. The tests hold it inside the lane. */
  reach: (state: CastState) => Box;
  /** The box the doctor's ink reaches, and the plush's, apart: the tests hold them clear of every box on the board. */
  reachOf: (state: CastState) => {doctor: Box; plush: Box};
  /**
   * The opening of the doctor's mouth as it is drawn for a state, in px of the frame (no height when it is closed).
   * The tests hold an opening of 0.3 to at least 8 px and one of 0.5 to at least 16 px at the size the engine draws
   * him, so that speech reads on a phone.
   */
  mouthOf: (state: CastState) => {w: number; h: number};
  /**
   * How the design is drawn: 'svg' (the default) as SVG content inside the lane's `<svg>`; 'html' as HTML elements
   * placed in frame coordinates, for a design drawn from pictures (Remotion's `<Img>`, which a render waits for).
   */
  layer?: 'svg' | 'html';
  /**
   * Who presses the lane's subscribe button: the doctor's finger (the default), or the plush, for a design whose
   * doctor cannot reach it (a bust). Its reach then touches the button's `tap` at the press.
   */
  tapper?: 'doctor' | 'plush';
};
