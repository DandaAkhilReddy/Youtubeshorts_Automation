import React, {useMemo} from 'react';
import {useCurrentFrame} from 'remotion';
import {isBigWord} from '../../../core/build';
import {HEIGHT, WIDTH} from '../../../core/constants';
import type {ResolvedDiagram} from '../../../core/resolve';
import {design} from '../../design';
import {clamp01, lerp} from '../../kit/anim';
import {angleOn, around2, paramAtShare, pointOn, reverseCurve, type Box, type Curve, type Point} from '../../kit/geometry';
import {Callout, SpeechBubble, calloutMaxWidth, stripClear, type StripWindow} from '../../kit/Callout';
import {markSize} from '../../kit/card';
import {NodeCard} from '../../kit/NodeCard';
import {seedOf} from '../../kit/seed';
import {COLOR_HEX, theme, type Rect, dimTo} from '../../theme';
import {alikeRows} from '../alike';
import {turning, type HandedBox} from '../handover';
import {cameraAlpha, cameraAt, cameraPlan, reachOf, type CameraBounds, type Shot} from './camera';
import {MoveWire} from './MoveWire';
import {DROP, planMoves} from './moves';
import {MAX_DATA_ROWS, bigWordPlace, bubbleTail, edgeLabelBox, edgeLabelFade, edgeLabelShown, headRadius, hopLengths, layoutDiagram, messageLabelBox, messageLabelShown, nearNoteBox, curveBetween} from './layout';
import {computeDiagramState, edgeKey, type Hop, type NodeState, type NoteState} from './state';

export type DiagramSceneProps = {
  visual: ResolvedDiagram;
  stage: Rect;
  /** Start the opening pop-in early so the very first frame already shows the diagram. */
  entranceLead?: number;
  /** Length of the scene in frames when it is followed by another one: messages cued on its last words are hurried to land before it leaves. */
  sceneFrames?: number;
  /** When the strip under the stage is taken by the hook or the end card; notes drawn there give way. */
  stripBusy?: readonly StripWindow[];
  /**
   * The rows each box stores, by the id of the box, that are set alike with this scene's: those of every scene that
   * draws its picture (see alike.ts). Its own when left out.
   */
  alike?: Readonly<Record<string, readonly string[]>>;
  /**
   * The frame of the whole video at which this scene's frame 0 is drawn (scenes/acting.ts): its boxes move of
   * themselves by the video's clock. 0 when left out.
   */
  origin?: number;
  /** The messages of the scenes next to this one that draw its picture, in this scene's frames (scenes/acting.ts). */
  around?: readonly Hop[];
  /**
   * What the scene asks of the camera of style 2 (camera.ts), in the frames of `visual`. Left out: from the first
   * frame, back at the whole picture by the last frame of a scene that ends, as `sceneFrames` says.
   */
  camera?: CameraBounds;
  /** Style 2: boxes the scene after has taken over (scenes/handover.ts), which this one no longer draws. */
  skip?: readonly string[];
  /**
   * Style 2: draw only these boxes, each on its way from how the scene before had it to how it stands here, `t` of the
   * way (scenes/handover.ts). Everything else of the picture is drawn under it, dissolving in.
   */
  glide?: {from: Readonly<Record<string, HandedBox>>; t: number};
};

/** The way from one box to another, as a unit vector; null when there is no other. */
const wayTo = (from: Box, to: Box | undefined): Point | null => {
  if (!to) return null;
  const length = Math.hypot(to.cx - from.cx, to.cy - from.cy);
  return length > 0 ? {x: (to.cx - from.cx) / length, y: (to.cy - from.cy) / length} : null;
};

/** What is left of the picture's strength under a big word. */
const UNDER_BIG_WORD = 0.25;

/** The view of a picture whose camera is not zoomed in. */
const UNZOOMED = {scale: 1, x: 0, y: 0};

/** The point, or unit vector, `t` of the way from one to another; where only one is there, the nearer end's. */
const mixPoints = <T extends Point | null | undefined>(from: T, to: T, t: number): T | Point => (from && to ? {x: lerp(from.x, to.x, t), y: lerp(from.y, to.y, t)} : t < 0.5 ? from : to);

/** How a card is set as it is drawn: in its place in this picture, or on its way there from another (`glide`). */
type CardSetting = {
  box: Box;
  /** The size of its icon, and the most its label is set at (`DiagramLayout.scale` and `labelSize`). */
  scale: number;
  labelMax: number;
  /** The most rows of data shown under it, and the rows it sets them alike with. */
  dataRows: number;
  storedTexts: readonly string[] | undefined;
  /** Where its mark stands, from its top left corner. */
  markAt: Point | undefined;
  /** The way to the box it looks at. */
  toward: Point | null;
  opacity: number;
};

/** A layer over the whole frame, its children placed in frame px. */
const LAYER: React.CSSProperties = {position: 'absolute', left: 0, top: 0, width: WIDTH, height: HEIGHT};

/**
 * How the camera's window cuts the picture: clipped to its polygon of px of the frame, fading in from its top and foot
 * where it cuts something off there.
 */
const windowStyle = ({clip, soft}: Shot): React.CSSProperties => {
  if (!clip) return {};
  const clipPath = `polygon(${clip.map(([x, y]) => `${x.toFixed(1)}px ${y.toFixed(1)}px`).join(', ')})`;
  if (soft.top < 0.5 && soft.bottom < 0.5) return {clipPath};
  const top = Math.min(...clip.map(([, y]) => y));
  const foot = Math.max(...clip.map(([, y]) => y));
  const mask = `linear-gradient(to bottom, transparent ${top.toFixed(1)}px, black ${(top + soft.top).toFixed(1)}px, black ${(foot - soft.bottom).toFixed(1)}px, transparent ${foot.toFixed(1)}px)`;
  return {clipPath, maskImage: mask, WebkitMaskImage: mask};
};

/** Boxes, arrows and messages. Coordinates are absolute pixels of the 1080x1920 frame. */
export const DiagramScene: React.FC<DiagramSceneProps> = ({visual, stage, entranceLead = 0, sceneFrames, stripBusy, alike, origin = 0, around, camera, skip, glide}) => {
  const frame = useCurrentFrame();
  const layout = useMemo(() => layoutDiagram(visual, stage), [visual, stage]);

  const curves = useMemo(() => {
    const map = new Map<string, Curve>();
    for (const edge of visual.edges ?? []) {
      const curve = curveBetween(layout, edge.from, edge.to);
      if (curve) map.set(edgeKey(edge.from, edge.to), curve);
    }
    return map;
  }, [visual.edges, layout]);

  // Every row each box stores in the picture, so that a design can set them all alike from the first one on.
  const stored = useMemo(() => alike ?? alikeRows(visual), [alike, visual]);

  // A message that keeps one speed takes as long as its arrow is.
  const hopLength = useMemo(() => hopLengths(visual, layout), [visual, layout]);
  // The drops of the picture, for how far each falls.
  const drops = useMemo(() => planMoves(visual.steps, () => null).drops, [visual.steps]);
  const timing = {entranceLead, sceneFrames, tempo: theme.tempo, hopLength, origin, ...(around ? {around} : {})};
  const state = computeDiagramState(visual, frame, timing);
  const s = layout.scale;
  const drawing = design();

  /** How far a box a plug seats into is pushed: along the way the line comes into it. */
  const pushed = ({edge, end, px}: NonNullable<NodeState['push']>): Point | undefined => {
    const curve = curves.get(edge);
    if (!curve) return undefined;
    const a = ((end === 'to' ? angleOn(curve, 1) : angleOn(curve, 0) + 180) * Math.PI) / 180;
    return {x: Math.cos(a) * px, y: Math.sin(a) * px};
  };

  /** Curve a message travels along, in its direction of travel. */
  const travelCurve = (from: string, to: string): Curve | null => {
    const forward = curves.get(edgeKey(from, to));
    if (forward) return forward;
    const backward = curves.get(edgeKey(to, from));
    return backward ? reverseCurve(backward) : null;
  };

  const plan = cameraPlan(visual, layout, stage, camera ?? {from: 0, end: sceneFrames === undefined ? Infinity : sceneFrames - 1}, timing);
  const shot = plan ? cameraAt(plan, frame) : null;
  // A zoomed view never slices a box or an arrow at its edge: what it would cut is faded out (camera.ts).
  const inView = (box: Box): number => (plan ? cameraAlpha(plan, frame, box) : 1);
  const viewed = new Map(
    state.nodes.map((node) => {
      const box = layout.boxes[node.id];
      if (!box) return [node.id, 1] as const;
      return [node.id, inView(reachOf(node, box, layout.marks[node.id]))] as const;
    }),
  );
  /** How much of an arrow, and of what goes along it, shows: as much as the lesser of the two boxes it joins. */
  const between = (from: string, to: string): number => Math.min(viewed.get(from) ?? 1, viewed.get(to) ?? 1);

  // The labels of the arrows. A message that travels as a dot or a ring goes over them and leaves them readable; one
  // that travels as a solid numbered badge (a look that fills its pictures) goes under them, as under a box, so that
  // it never hides a word of one.
  const labelsUnder = theme.fills === null;
  const edgeLabels = state.edges.map((edge) => {
    const curve = curves.get(edge.key);
    // On a board the label of a line fades in as the line starts, over the frames measured (`BoardMotion.line`).
    const line = theme.tempo.board?.line;
    const shown = line ? edgeLabelFade(edge.draw, theme.tempo.draw, line) : edgeLabelShown(edge.draw);
    if (!curve || !edge.label || shown <= 0 || edge.opacity <= 0.01) return null;
    // A label on an arrow that snaps goes as it breaks apart under it.
    const whole = edge.broken ? 1 - clamp01(edge.broken.gap) : 1;
    return (
      <g key={edge.key} opacity={edge.opacity * dimTo(edge.dim, 0.75) * shown * whole * between(edge.from, edge.to)}>
        <drawing.ArrowLabel box={edgeLabelBox(curve, edge.label)} text={edge.label} seed={seedOf(`${edge.key} ${edge.label}`)} />
      </g>
    );
  });

  // Big words are written over the picture, which dims under them, and the camera of style 2 moves the picture alone:
  // the strip's notes stand as they are. A scene with neither is drawn as it always was.
  const bigs = visual.steps.some(isBigWord);
  const notes = bigs ? state.notes.filter((note) => !note.big) : state.notes;
  const dim = bigs ? Math.max(0, ...state.notes.map((note) => (note.big ? note.appear : 0))) : 0;
  const split = bigs || shot !== null;

  const drawNote = (note: NoteState): React.ReactNode => {
    const anchor = note.near ? layout.boxes[note.near] : undefined;
    const place = nearNoteBox(note, anchor, stage);
    // Only a note in the strip shares its place with the hook and the end card; one above a box does not.
    const appear = anchor ? note.appear * inView(around2(anchor, place)) : note.appear * stripClear(frame, stripBusy);
    if (note.bubble && anchor) {
      return <SpeechBubble key={note.key} words={note.bubble.words} box={place} tail={bubbleTail(place, anchor)} color={note.color} appear={appear} maxWidth={calloutMaxWidth(stage)} />;
    }
    return <Callout key={note.key} text={note.text} box={place} color={note.color} appear={appear} maxWidth={calloutMaxWidth(stage)} />;
  };

  /**
   * How much of its fall a dropped box takes: none of it into a box above its place that stands there as the fall
   * starts or as it lands, so that the two never collide. It is taken from those two frames, so that the fall holds its
   * course while other boxes come and go.
   */
  const fallRoom = (id: string): number => {
    const box = layout.boxes[id];
    // The drop it is falling in: one that has started and has not landed. Once down, it has no fall left to shorten.
    const falling = drops.find((drop) => drop.id === id && frame >= drop.start && frame < drop.land);
    if (!box || !falling) return 1;
    // `appear` is how far in a box is with how much of it still shows. One taken off before the fall is out of the way;
    // one that goes as this box comes down is not, or the box would fall through it.
    const there = new Set(
      [falling.start, falling.land].flatMap((at) => computeDiagramState(visual, at, timing).nodes.flatMap((other) => (other.appear < 0.3 ? [] : [other.id]))),
    );
    const gaps = [...there].flatMap((other) => {
      const above = layout.boxes[other];
      if (!above || other === id || above.cy >= box.cy || Math.abs(above.cx - box.cx) >= (above.w + box.w) / 2 - 4) return [];
      return [box.cy - box.h / 2 - (above.cy + above.h / 2)];
    });
    return gaps.length === 0 ? 1 : clamp01((Math.min(...gaps) - 6) / DROP.height);
  };

  /** How a box of this picture is set in its place. */
  const settingOf = (node: NodeState, box: Box): CardSetting => ({
    box,
    scale: s,
    labelMax: layout.labelSize,
    dataRows: layout.dataRows[node.id] ?? MAX_DATA_ROWS,
    storedTexts: stored[node.id],
    markAt: layout.marks[node.id],
    toward: wayTo(box, node.activity.toward ? layout.boxes[node.activity.toward] : undefined),
    opacity: (viewed.get(node.id) ?? 1) * (node.going?.fade ?? 1),
  });

  const card = (node: NodeState, setting?: CardSetting): React.ReactNode => {
    const box = layout.boxes[node.id];
    if (!box) return null;
    const at = setting ?? settingOf(node, box);
    return (
      <NodeCard
        key={node.id}
        box={at.box}
        id={node.id}
        scale={at.scale}
        kind={node.kind}
        label={node.label}
        sub={node.sub}
        labelMax={at.labelMax}
        color={node.color}
        appear={node.going?.appear ?? node.appear}
        failed={node.failed}
        shake={node.shake}
        glow={node.glow}
        glowColor={node.glowColor}
        dim={node.dim}
        pulse={node.pulse}
        {...(node.ping ? {ping: node.ping} : {})}
        changed={node.changed}
        badge={node.badge}
        rows={node.rows.slice(-at.dataRows)}
        storedTexts={at.storedTexts}
        mark={node.mark}
        markAt={at.markAt}
        activity={{...node.activity, toward: at.toward}}
        clock={origin + frame}
        {...(node.reading ? {reading: true} : {})}
        {...(node.dial ? {dial: node.dial} : {})}
        {...(node.was ? {was: node.was} : {})}
        {...(node.drop ? {drop: {...node.drop, lift: node.drop.lift * fallRoom(node.id)}} : {})}
        {...(node.push ? {push: pushed(node.push)} : {})}
        {...(node.art ? {art: node.art} : {})}
        {...(node.port ? {port: node.port} : {})}
        {...(at.opacity < 1 ? {opacity: at.opacity} : {})}
      />
    );
  };

  /** A box as it is drawn: one that is coming out of another is on its way from there, growing into its own place. */
  const placed = (node: NodeState): React.ReactNode => {
    const from = node.emerge ? layout.boxes[node.emerge.from] : undefined;
    const box = layout.boxes[node.id];
    if (!node.emerge || !from || !box) return card(node);
    const {t} = node.emerge;
    const scale = 0.35 + 0.65 * t;
    const [x, y] = [(from.cx - box.cx) * (1 - t), (from.cy - box.cy) * (1 - t)];
    return (
      <div key={node.id} data-emerge={node.id} style={{...LAYER, opacity: Number(clamp01(0.2 + 2 * t).toFixed(4)), transform: `translate(${x.toFixed(2)}px, ${y.toFixed(2)}px) scale(${scale.toFixed(4)})`, transformOrigin: `${box.cx}px ${box.cy}px`}}>
        {card(node)}
      </div>
    );
  };
  // A box on its way out of another is drawn over it.
  const nodesInOrder = state.nodes.some((node) => node.emerge) ? [...state.nodes.filter((node) => !node.emerge), ...state.nodes.filter((node) => node.emerge)] : state.nodes;

  if (glide) {
    // Each box handed over, solid, on its way from where the scene before left it to its place here: set, and viewed,
    // as that picture had it at the start of the way, and as this one does at its end.
    const t = clamp01(glide.t);
    const here = shot ?? UNZOOMED;
    return (
      <div style={LAYER}>
        {state.nodes.map((node) => {
          const from = glide.from[node.id];
          const to = layout.boxes[node.id];
          if (!from || !to) return null;
          const own = settingOf(node, to);
          const there = from.view ?? UNZOOMED;
          const [scale, x, y] = [lerp(there.scale, here.scale, t), lerp(there.x, here.x, t), lerp(there.y, here.y, t)];
          const view = scale === 1 && x === 0 && y === 0 ? {} : {transform: `translate(${x.toFixed(2)}px, ${y.toFixed(2)}px) scale(${scale.toFixed(5)})`, transformOrigin: '0 0'};
          // The picture it leaves was dimmed if a big word stood over it, and this one may be.
          const veil = Number((1 - (1 - UNDER_BIG_WORD) * lerp(from.big ?? 0, dim, t)).toFixed(4));
          // A mark only the old picture had keeps its place by the box as it goes, one only this one has takes its own,
          // and otherwise the mark's place moves from the one to the other.
          const markAt = from.mark && !node.mark ? from.markAt : node.mark && !from.mark ? own.markAt : mixPoints(from.markAt, own.markAt, t);
          return (
            <div key={node.id} data-glide={node.id} style={{...LAYER, ...(veil < 1 ? {opacity: veil} : {}), ...view}}>
              {card(turning(node, from, t), {
                box: {cx: lerp(from.box.cx, to.cx, t), cy: lerp(from.box.cy, to.cy, t), w: lerp(from.box.w, to.w, t), h: lerp(from.box.h, to.h, t)},
                scale: lerp(from.cardScale, own.scale, t),
                labelMax: lerp(from.labelSize, own.labelMax, t),
                dataRows: t < 0.5 ? from.dataRows : own.dataRows,
                storedTexts: t < 0.5 ? from.storedTexts : own.storedTexts,
                markAt,
                toward: mixPoints(wayTo(from.box, node.activity.toward ? from.places[node.activity.toward] : undefined), own.toward, t),
                opacity: lerp(1, viewed.get(node.id) ?? 1, t) * (node.going?.fade ?? 1),
              })}
            </div>
          );
        })}
      </div>
    );
  }

  const picture = (
    <>
      {/* Group containers sit behind everything. */}
      {layout.groups.map((group) => {
        const g = state.groups.find((entry) => entry.id === group.id);
        if (!g || g.appear <= 0.01) return null;
        const color = g.glow > 0.05 ? g.glowColor : group.color ? COLOR_HEX[group.color] : COLOR_HEX.slate;
        const frameOf = <drawing.GroupFrame key={group.id} box={group.box} label={group.label} color={color} glow={g.glow} dim={g.dim} appear={g.appear} seed={seedOf(group.id)} />;
        const shown = inView(group.box);
        return shown < 1 ? (
          <div key={group.id} style={{...LAYER, opacity: shown}}>
            {frameOf}
          </div>
        ) : (
          frameOf
        );
      })}

      {/* Arrows and travelling messages. */}
      <svg width={WIDTH} height={HEIGHT} viewBox={`0 0 ${WIDTH} ${HEIGHT}`} style={{position: 'absolute', left: 0, top: 0, overflow: 'visible'}}>
        {/* The lines are one group, which a design can give a filter of its own; text is kept out of it. */}
        <g {...drawing.lineLayer()}>
          {state.edges.map((edge) => {
            const curve = curves.get(edge.key);
            if (!curve || edge.draw <= 0.001 || edge.opacity <= 0.01) return null;
            const lit = clamp01(edge.active + edge.glow);
            const color = edge.glow > edge.active ? edge.glowColor : edge.activeColor;
            return (
              <g key={edge.key} opacity={edge.opacity * dimTo(edge.dim, 0.75) * between(edge.from, edge.to)}>
                {edge.plug || edge.broken ? (
                  <MoveWire curve={curve} edge={edge} lit={lit} color={color} frame={frame} />
                ) : (
                  <drawing.Wire curve={curve} draw={edge.draw} lit={lit} color={color} dashed={edge.dashed ?? false} heads={edge.both ? 'both' : 'end'} seed={seedOf(edge.key)} {...(edge.medium ? {medium: edge.medium} : {})} />
                )}
              </g>
            );
          })}
        </g>
        {labelsUnder ? edgeLabels : null}

        {state.packets.map((packet) => {
          const curve = travelCurve(packet.from, packet.to);
          if (!curve) return null;
          return (
            <g key={packet.key} opacity={packet.opacity * between(packet.from, packet.to)}>
              <drawing.Packet
                at={(back) => pointOn(curve, Math.max(0, packet.t - back))}
                r={headRadius(packet)}
                color={packet.color}
                {...(packet.medium ? {medium: packet.medium, hop: {from: pointOn(curve, 0), elapsed: packet.elapsed ?? 0}} : {})}
                {...(packet.lock ? {lock: true} : {})}
                {...(packet.cargo ? {cargo: packet.cargo} : {})}
                {...(packet.step ? {step: packet.step} : {})}
              />
            </g>
          );
        })}
        {labelsUnder ? null : edgeLabels}
      </svg>

      {/* Boxes sit above arrows so messages slide in underneath them. */}
      {nodesInOrder.map((node) => (skip?.includes(node.id) ? null : placed(node)))}

      {/* Message labels ride above the boxes so a box can never hide what a message is. */}
      <svg width={WIDTH} height={HEIGHT} viewBox={`0 0 ${WIDTH} ${HEIGHT}`} style={{position: 'absolute', left: 0, top: 0, overflow: 'visible'}}>
        {state.edges.map((edge) => {
          // A spark flies over the boxes it is struck beside.
          const curve = edge.spark ? curves.get(edge.key) : undefined;
          if (!edge.spark || !curve || edge.opacity <= 0.01) return null;
          const spark = <drawing.Spark key={`spark ${edge.key}`} at={pointOn(curve, paramAtShare(curve, edge.spark.at))} t={edge.spark.t} color={edge.spark.color} seed={seedOf(edge.key)} />;
          const shown = between(edge.from, edge.to);
          return shown < 1 ? (
            <g key={`spark ${edge.key}`} opacity={shown}>
              {spark}
            </g>
          ) : (
            spark
          );
        })}
        {state.packets.map((packet) => {
          if (!packet.label) return null;
          const curve = travelCurve(packet.from, packet.to);
          if (!curve) return null;
          const tag = messageLabelBox(curve, packet.t, packet.label, stage, headRadius(packet));
          const shown = packet.opacity * messageLabelShown(curve, packet.t, packet.label, stage, headRadius(packet)) * between(packet.from, packet.to);
          return <drawing.MessageLabel key={packet.key} box={tag} text={packet.label} color={packet.color} opacity={shown} seed={seedOf(packet.key)} />;
        })}
      </svg>

      {/* Where a message was stopped on its way (`blocked`), it is crossed out. */}
      {(state.crosses ?? []).map((cross) => {
        const curve = travelCurve(cross.from, cross.to);
        if (!curve) return null;
        const at = pointOn(curve, 0.5);
        const size = 1.3 * markSize(cross.strength);
        return <drawing.Mark key={`cross ${cross.key}`} type="fail" strength={cross.strength} box={{cx: at.x, cy: at.y, w: size, h: size}} seed={seedOf(cross.key)} />;
      })}

      {(split ? notes.filter((note) => note.near) : notes).map(drawNote)}
    </>
  );

  if (!split) return <div style={LAYER}>{picture}</div>;
  // The camera clips the picture where it stands and moves it inside; the strip's notes and big words are drawn over.
  const framed = shot ? (
    <div data-camera={shot.scale.toFixed(3)} style={{...LAYER, ...windowStyle(shot)}}>
      <div style={{...LAYER, transform: `translate(${shot.x.toFixed(2)}px, ${shot.y.toFixed(2)}px) scale(${shot.scale.toFixed(5)})`, transformOrigin: '0 0'}}>{picture}</div>
    </div>
  ) : (
    picture
  );
  return (
    <div style={LAYER}>
      {bigs ? (
        <div data-picture="true" style={{...LAYER, opacity: Number((1 - (1 - UNDER_BIG_WORD) * dim).toFixed(4))}}>
          {framed}
        </div>
      ) : (
        framed
      )}
      {notes.filter((note) => !note.near).map(drawNote)}
      {bigs
        ? state.notes
            .filter((note) => note.big)
            .map((note) => {
              const place = bigWordPlace(note.text, stage);
              return <drawing.BigWord key={note.key} box={place.box} text={note.text} size={place.size} color={note.color} scale={note.big!.scale} opacity={note.appear} seed={seedOf(`big ${note.text}`)} />;
            })
        : null}
    </div>
  );
};
