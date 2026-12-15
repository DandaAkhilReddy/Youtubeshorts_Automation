import React, {useMemo} from 'react';
import {useCurrentFrame} from 'remotion';
import {HEIGHT, WIDTH} from '../../../core/constants';
import type {ResolvedRing} from '../../../core/resolve';
import {clamp01} from '../../kit/anim';
import {boxExit, onCircle} from '../../kit/geometry';
import {Callout, calloutMaxWidth, stripClear, type StripWindow} from '../../kit/Callout';
import {design} from '../../design';
import {NodeCard} from '../../kit/NodeCard';
import {seedOf} from '../../kit/seed';
import {COLOR_HEX, hexToRgba, theme, type Rect} from '../../theme';
import {alikeTexts} from '../alike';
import {noteBox} from '../diagram/layout';
import {HUB, arcPath, layoutRing} from './layout';
import {computeRingState} from './state';

export type RingSceneProps = {
  visual: ResolvedRing;
  stage: Rect;
  /** Start the opening animation this many frames early so frame 0 is not empty. */
  entranceLead?: number;
  /** When the strip under the stage is taken by the hook or the end card; notes drawn there give way. */
  stripBusy?: readonly StripWindow[];
  /** The key labels set alike with this scene's: those of every scene that draws its picture (see alike.ts). Its own when left out. */
  alike?: readonly string[];
  /**
   * The frame of the whole video at which this scene's frame 0 is drawn (scenes/acting.ts): its boxes move of
   * themselves by the video's clock. 0 when left out.
   */
  origin?: number;
};

const WALKER_RADIUS = 13;
const KEY_DOT_RADIUS = 10;
/** How far from the ring line a key starts its drop. */
const DROP_DISTANCE = 46;
/** Pixels between the dots of a walker's trail. */
const TRAIL_SPACING = 15;
/** A note is kept this much narrower than the stage. */

/** A consistent-hashing ring: nodes on the ring, keys walking clockwise to their owner. */
export const RingScene: React.FC<RingSceneProps> = ({visual, stage, entranceLead = 0, stripBusy, alike, origin = 0}) => {
  const frame = useCurrentFrame();
  const layout = useMemo(() => layoutRing(visual, stage), [visual, stage]);
  const state = computeRingState(visual, frame, {entranceLead});
  const {centre, radius} = layout;
  const circumference = 2 * Math.PI * radius;

  const ticks = useMemo(() => {
    let d = '';
    for (let degrees = 0; degrees < 360; degrees += 10) {
      const long = degrees % 90 === 0;
      const a = onCircle(centre, radius - 12, degrees);
      const b = onCircle(centre, radius - (long ? 30 : 20), degrees);
      d += `M ${a.x.toFixed(1)} ${a.y.toFixed(1)} L ${b.x.toFixed(1)} ${b.y.toFixed(1)} `;
    }
    return d;
  }, [centre, radius]);

  const drawing = design();
  const Packet = drawing.Packet;
  // Every key label of the picture, for a design that sets them all alike.
  const keyTexts = useMemo(() => alike ?? alikeTexts(visual), [alike, visual]);
  return (
    <div style={{position: 'absolute', left: 0, top: 0, width: WIDTH, height: HEIGHT}}>
      <svg width={WIDTH} height={HEIGHT} viewBox={`0 0 ${WIDTH} ${HEIGHT}`} style={{position: 'absolute', left: 0, top: 0, overflow: 'visible'}}>
        <path d={ticks} stroke={hexToRgba(COLOR_HEX.slate, 0.26)} strokeWidth={2.5} strokeLinecap="round" opacity={state.ringDraw} />
        <path
          d={arcPath(centre, radius, 0, 360)}
          fill="none"
          stroke={theme.line}
          strokeWidth={3.5}
          strokeDasharray={`${circumference} ${circumference}`}
          strokeDashoffset={circumference * (1 - state.ringDraw)}
        />

        {/* Each stretch of the ring carries the colour of the node that owns it. */}
        {state.ownedArcs.map((arc) => {
          if (arc.opacity <= 0.01) return null;
          // The new owner's colour sweeps clockwise over the stretch and the old one gives way ahead of it.
          const swept = arc.span * arc.sweep;
          const layers: Array<{color: string; from: number; span: number; id: string}> = [];
          if (arc.prevColor && arc.sweep < 1) layers.push({color: arc.prevColor, from: arc.from + swept, span: arc.span - swept, id: 'prev'});
          if (arc.color && arc.sweep > 0) layers.push({color: arc.color, from: arc.from, span: swept, id: 'now'});
          return (
            <g key={arc.key} opacity={arc.opacity}>
              {layers.map((layer) => {
                const shown = layout.arcOf(layer.from, layer.span);
                const d = arcPath(centre, radius, shown.from, shown.span);
                return (
                  <g key={layer.id}>
                    <path d={d} fill="none" stroke={hexToRgba(layer.color, layer.id === 'now' ? 0.2 : 0.14)} strokeWidth={20} />
                    <path d={d} fill="none" stroke={hexToRgba(layer.color, layer.id === 'now' ? 0.78 : 0.5)} strokeWidth={4} />
                  </g>
                );
              })}
            </g>
          );
        })}

        {state.litArcs.map((arc) => {
          const shown = layout.arcOf(arc.from, arc.span * arc.draw);
          if (shown.span <= 0.05) return null;
          const end = onCircle(centre, radius, shown.from + shown.span);
          const start = onCircle(centre, radius, shown.from);
          const d = arcPath(centre, radius, shown.from, shown.span);
          return (
            <g key={arc.key} opacity={arc.opacity}>
              <path d={d} fill="none" stroke={hexToRgba(arc.color, 0.22)} strokeWidth={46} />
              <path d={d} fill="none" stroke={arc.color} strokeWidth={10} strokeLinecap="round" />
              {/* A closed ring has no ends to mark. */}
              {arc.span < 359.9 ? (
                <>
                  <circle cx={start.x} cy={start.y} r={9} fill={theme.bg} stroke={arc.color} strokeWidth={4} />
                  <circle cx={end.x} cy={end.y} r={9} fill={arc.color} />
                </>
              ) : null}
            </g>
          );
        })}

        {/* Dots walking from a key's marker to its owner; they slip under the edge of the node card. */}
        {state.walks.map((walk) => {
          const path = layout.walkOf(walk.keyId, walk.to, walk.span);
          const from = path.from;
          const travelled = path.span * walk.t;
          const headAngle = from + travelled;
          const stepDegrees = (TRAIL_SPACING / circumference) * 360;
          return (
            <g key={walk.key}>
              {travelled > 0.05 ? (
                <>
                  <path d={arcPath(centre, radius, from, travelled)} fill="none" stroke={hexToRgba(walk.color, 0.3 * walk.trace)} strokeWidth={18} strokeLinecap="round" />
                  <path d={arcPath(centre, radius, from, travelled)} fill="none" stroke={hexToRgba(walk.color, 0.95 * walk.trace)} strokeWidth={5} strokeLinecap="round" />
                </>
              ) : null}
              {walk.head > 0.01 ? (
                <g opacity={walk.head}>
                  {/* The tail follows the ring: a twentieth of the way back is one step of the tail. */}
                  <Packet at={(back) => onCircle(centre, radius, headAngle - Math.min(travelled, (back / 0.05) * stepDegrees))} r={WALKER_RADIUS} color={walk.color} halo={0.24} />
                </g>
              ) : null}
            </g>
          );
        })}
      </svg>

      {state.nodes.map((node) => {
        const box = layout.nodes[node.id];
        if (!box) return null;
        return (
          <NodeCard
            key={node.id}
            box={box}
            id={node.id}
            scale={layout.cardScale}
            kind="server"
            label={node.label}
            labelMax={layout.labelSize}
            color={node.color}
            appear={node.appear}
            failed={node.failed}
            shake={node.shake}
            glow={node.glow}
            glowColor={node.glowColor}
            pulse={node.pulse}
            badge={node.badge}
            clock={origin + frame}
          />
        );
      })}

      {/* Key markers sit above the cards so a key next to a node is never hidden by it. */}
      <svg width={WIDTH} height={HEIGHT} viewBox={`0 0 ${WIDTH} ${HEIGHT}`} style={{position: 'absolute', left: 0, top: 0, overflow: 'visible'}}>
        {state.keys.map((key) => {
          const place = layout.keys[key.id];
          if (!place || key.appear <= 0.01) return null;
          const lift = (1 - key.seat) * DROP_DISTANCE;
          const dot = {x: place.dot.x + place.dropFrom.x * lift, y: place.dot.y + place.dropFrom.y * lift};
          const pill = {...place.pill, cx: place.pill.cx + place.dropFrom.x * lift, cy: place.pill.cy + place.dropFrom.y * lift};
          const anchor = boxExit(pill, dot);
          const energy = clamp01(key.flash + key.glow);
          const haloColor = key.glow > key.flash ? key.glowColor : key.color;
          return (
            <g key={key.id} opacity={clamp01(key.appear) * (1 - 0.56 * key.dim)}>
              <line x1={dot.x} y1={dot.y} x2={anchor.x} y2={anchor.y} stroke={hexToRgba(key.color, 0.7)} strokeWidth={2.5} strokeLinecap="round" />
              {energy > 0.02 ? <circle cx={dot.x} cy={dot.y} r={KEY_DOT_RADIUS + 6 + 16 * energy} fill={hexToRgba(haloColor, 0.34 * energy)} /> : null}
              <circle cx={dot.x} cy={dot.y} r={KEY_DOT_RADIUS * (0.6 + 0.4 * key.appear)} fill={key.color} stroke={theme.bg} strokeWidth={3.5} />
            </g>
          );
        })}
      </svg>

      {state.keys.map((key) => {
        const place = layout.keys[key.id];
        if (!place || key.appear <= 0.01) return null;
        const lift = (1 - key.seat) * DROP_DISTANCE;
        const energy = clamp01(key.flash + key.glow);
        const ringColor = key.glow > key.flash ? key.glowColor : key.color;
        return (
          <drawing.KeyLabel
            key={key.id}
            box={{...place.pill, cx: place.pill.cx + place.dropFrom.x * lift, cy: place.pill.cy + place.dropFrom.y * lift}}
            text={key.label}
            texts={keyTexts}
            color={key.color}
            ringColor={ringColor}
            energy={energy}
            flash={key.flash}
            appear={key.appear}
            opacity={clamp01(key.appear) * (1 - 0.56 * key.dim)}
            fontSize={layout.keyFontSize}
            seed={seedOf(`key ${key.id}`)}
          />
        );
      })}

      {/* The count of keys that moved, in the middle of the ring, which the layout keeps free for it. */}
      {state.tally ? (
        <drawing.Tally box={{cx: centre.x, cy: centre.y, ...HUB}} moved={state.tally.moved} total={state.tally.total} color={state.tally.color} appear={state.tally.appear} seed={seedOf(state.tally.key)} />
      ) : null}

      {state.notes.map((note) => (
        <Callout key={note.key} text={note.text} box={noteBox(note.text, undefined, stage)} color={note.color} appear={note.appear * stripClear(frame, stripBusy)} maxWidth={calloutMaxWidth(stage)} />
      ))}
    </div>
  );
};
