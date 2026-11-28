import React, {useMemo} from 'react';
import {useCurrentFrame} from 'remotion';
import {HEIGHT, WIDTH} from '../../../core/constants';
import type {ResolvedRing} from '../../../core/resolve';
import {clamp01} from '../../kit/anim';
import {boxExit, onCircle} from '../../kit/geometry';
import {NodeCard} from '../../kit/NodeCard';
import {COLOR_HEX, TYPE, calloutCentre, hexToRgba, theme, type Rect} from '../../theme';
import {arcPath, calloutFontSize, layoutRing} from './layout';
import {computeRingState, mixHex} from './state';

export type RingSceneProps = {
  visual: ResolvedRing;
  stage: Rect;
  /** Start the opening animation this many frames early so frame 0 is not empty. */
  entranceLead?: number;
};

const WALKER_RADIUS = 13;
const KEY_DOT_RADIUS = 10;
/** How far from the ring line a key starts its drop. */
const DROP_DISTANCE = 46;
/** Pixels between the dots of a walker's trail. */
const TRAIL_SPACING = 15;
/** A note is kept this much narrower than the stage. */
const NOTE_MARGIN = 24;

/** A consistent-hashing ring: nodes on the ring, keys walking clockwise to their owner. */
export const RingScene: React.FC<RingSceneProps> = ({visual, stage, entranceLead = 0}) => {
  const frame = useCurrentFrame();
  const layout = useMemo(() => layoutRing(visual, stage), [visual, stage]);
  const state = computeRingState(visual, frame, {entranceLead});
  const {centre, radius} = layout;
  const circumference = 2 * Math.PI * radius;
  const callout = calloutCentre(stage);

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
          const head = onCircle(centre, radius, headAngle);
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
                  {[1, 2, 3, 4].map((n) => {
                    const back = Math.min(travelled, n * stepDegrees);
                    const p = onCircle(centre, radius, headAngle - back);
                    return <circle key={n} cx={p.x} cy={p.y} r={WALKER_RADIUS * (0.86 - n * 0.12)} fill={hexToRgba(walk.color, 0.4 - n * 0.07)} />;
                  })}
                  <circle cx={head.x} cy={head.y} r={WALKER_RADIUS * 2} fill={hexToRgba(walk.color, 0.24)} />
                  <circle cx={head.x} cy={head.y} r={WALKER_RADIUS} fill={walk.color} />
                  <circle cx={head.x} cy={head.y} r={WALKER_RADIUS * 0.45} fill="#FFFFFF" opacity={0.9} />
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
            scale={layout.cardScale}
            kind="server"
            label={node.label}
            color={node.color}
            appear={node.appear}
            failed={node.failed}
            shake={node.shake}
            glow={node.glow}
            glowColor={node.glowColor}
            pulse={node.pulse}
            badge={node.badge}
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
          <div
            key={key.id}
            style={{
              position: 'absolute',
              left: place.pill.cx + place.dropFrom.x * lift - place.pill.w / 2,
              top: place.pill.cy + place.dropFrom.y * lift - place.pill.h / 2,
              width: place.pill.w,
              height: place.pill.h,
              boxSizing: 'border-box',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              borderRadius: 14,
              background: mixHex(theme.bg, key.color, 0.14 + 0.1 * energy),
              border: `2.5px solid ${hexToRgba(energy > 0.02 ? ringColor : key.color, 0.8 + 0.2 * energy)}`,
              color: key.color,
              fontFamily: theme.fontMono,
              fontWeight: 700,
              fontSize: layout.keyFontSize,
              lineHeight: 1,
              whiteSpace: 'nowrap',
              boxShadow: `0 6px 18px rgba(0, 0, 0, 0.5), 0 0 ${10 + 26 * energy}px ${hexToRgba(ringColor, 0.12 + 0.55 * energy)}`,
              opacity: clamp01(key.appear) * (1 - 0.56 * key.dim),
              transform: `scale(${((0.6 + 0.4 * key.appear) * (1 + 0.1 * key.flash + 0.06 * key.glow)).toFixed(4)})`,
            }}
          >
            {key.label}
          </div>
        );
      })}

      {state.tally ? (
        <div
          style={{
            position: 'absolute',
            left: centre.x,
            top: centre.y,
            transform: `translate(-50%, -50%) scale(${(0.8 + 0.2 * state.tally.appear).toFixed(3)})`,
            opacity: clamp01(state.tally.appear),
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            gap: 6,
            whiteSpace: 'nowrap',
          }}
        >
          <div style={{fontFamily: theme.fontMono, fontWeight: 700, fontSize: 62, lineHeight: 1, color: theme.textDim}}>
            <span style={{color: state.tally.color}}>{state.tally.moved}</span>
            <span style={{fontSize: 42}}> / {state.tally.total}</span>
          </div>
          <div style={{fontFamily: theme.fontLatin, fontWeight: 600, fontSize: TYPE.small + 2, lineHeight: 1.1, color: theme.textDim, letterSpacing: 0.4}}>
            {state.tally.moved === 1 ? 'key moved' : 'keys moved'}
          </div>
        </div>
      ) : null}

      {state.notes.map((note) => (
        <div
          key={note.key}
          style={{
            position: 'absolute',
            left: callout.x,
            top: callout.y,
            transform: `translate(-50%, -50%) scale(${(0.8 + 0.2 * note.appear).toFixed(3)})`,
            opacity: clamp01(note.appear),
            padding: '10px 22px',
            borderRadius: 16,
            background: hexToRgba(theme.bg, 0.94),
            border: `2.5px solid ${note.color}`,
            color: note.color,
            fontFamily: theme.fontLatin,
            fontWeight: 700,
            fontSize: calloutFontSize(note.text, stage.width - NOTE_MARGIN),
            lineHeight: 1.15,
            // A note too wide even at its smallest size wraps onto a second line, which still fits the callout strip.
            width: 'max-content',
            maxWidth: stage.width - NOTE_MARGIN,
            boxSizing: 'border-box',
            textAlign: 'center',
            textWrap: 'balance',
            boxShadow: `0 10px 30px rgba(0, 0, 0, 0.5), 0 0 26px ${hexToRgba(note.color, 0.25)}`,
          }}
        >
          {note.text}
        </div>
      ))}
    </div>
  );
};
