import React, {useMemo} from 'react';
import {useCurrentFrame} from 'remotion';
import {HEIGHT, WIDTH} from '../../../core/constants';
import type {ResolvedDiagram} from '../../../core/resolve';
import {design} from '../../design';
import {clamp01} from '../../kit/anim';
import {chipBorder, chipEdge, chipFace, chipRadius} from '../../kit/chip';
import {pointOn, reverseCurve, route, type Curve} from '../../kit/geometry';
import {Callout, calloutMaxWidth, stripClear, type StripWindow} from '../../kit/Callout';
import {NodeCard} from '../../kit/NodeCard';
import {seedOf} from '../../kit/seed';
import {COLOR_HEX, TYPE, hexToRgba, theme, type Rect} from '../../theme';
import {MAX_DATA_ROWS, MESSAGE_DOT_RADIUS, edgeLabelBox, edgeLabelShown, layoutDiagram, messageLabelBox, messageLabelShown, noteBox} from './layout';
import {computeDiagramState, edgeKey} from './state';

export type DiagramSceneProps = {
  visual: ResolvedDiagram;
  stage: Rect;
  /** Start the opening pop-in early so the very first frame already shows the diagram. */
  entranceLead?: number;
  /** Length of the scene in frames when it is followed by another one: messages cued on its last words are hurried to land before it leaves. */
  sceneFrames?: number;
  /** When the strip under the stage is taken by the hook or the end card; notes drawn there give way. */
  stripBusy?: readonly StripWindow[];
};

/** Boxes, arrows and messages. Coordinates are absolute pixels of the 1080x1920 frame. */
export const DiagramScene: React.FC<DiagramSceneProps> = ({visual, stage, entranceLead = 0, sceneFrames, stripBusy}) => {
  const frame = useCurrentFrame();
  const layout = useMemo(() => layoutDiagram(visual, stage), [visual, stage]);

  const curves = useMemo(() => {
    const map = new Map<string, Curve>();
    for (const edge of visual.edges ?? []) {
      const a = layout.boxes[edge.from];
      const b = layout.boxes[edge.to];
      if (a && b) map.set(edgeKey(edge.from, edge.to), route(a, b, layout.routeStyle));
    }
    return map;
  }, [visual.edges, layout]);

  const state = computeDiagramState(visual, frame, {entranceLead, sceneFrames});
  const s = layout.scale;
  const drawing = design();
  const drop = theme.chips.drop;

  /** Curve a message travels along, in its direction of travel. */
  const travelCurve = (from: string, to: string): Curve | null => {
    const forward = curves.get(edgeKey(from, to));
    if (forward) return forward;
    const backward = curves.get(edgeKey(to, from));
    return backward ? reverseCurve(backward) : null;
  };

  return (
    <div style={{position: 'absolute', left: 0, top: 0, width: WIDTH, height: HEIGHT}}>
      {/* Group containers sit behind everything. */}
      {layout.groups.map((group) => {
        const g = state.groups.find((entry) => entry.id === group.id);
        if (!g || g.appear <= 0.01) return null;
        const color = g.glow > 0.05 ? g.glowColor : group.color ? COLOR_HEX[group.color] : COLOR_HEX.slate;
        return <drawing.GroupFrame key={group.id} box={group.box} label={group.label} color={color} glow={g.glow} dim={g.dim} appear={g.appear} seed={seedOf(group.id)} />;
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
              <g key={edge.key} opacity={edge.opacity * (1 - 0.75 * edge.dim)}>
                <drawing.Wire curve={curve} draw={edge.draw} lit={lit} color={color} dashed={edge.dashed ?? false} heads={edge.both ? 'both' : 'end'} seed={seedOf(edge.key)} />
              </g>
            );
          })}
        </g>
        {state.edges.map((edge) => {
          const curve = curves.get(edge.key);
          const shown = edgeLabelShown(edge.draw);
          if (!curve || !edge.label || shown <= 0 || edge.opacity <= 0.01) return null;
          const tag = edgeLabelBox(curve, edge.label);
          return (
            <g key={edge.key} opacity={edge.opacity * (1 - 0.75 * edge.dim) * shown}>
              {drop > 0 ? <rect x={tag.cx - tag.w / 2 + drop} y={tag.cy - tag.h / 2 + drop} width={tag.w} height={tag.h} rx={chipRadius(11)} fill={chipEdge(theme.text)} /> : null}
              <rect x={tag.cx - tag.w / 2} y={tag.cy - tag.h / 2} width={tag.w} height={tag.h} rx={chipRadius(11)} fill={theme.chip} stroke={theme.chips.borderColor ?? hexToRgba(theme.neutral, 0.35)} strokeWidth={chipBorder(1.5)} />
              <text x={tag.cx} y={tag.cy + 9} textAnchor="middle" fontFamily={theme.fontMono} fontWeight={500} fontSize={TYPE.small} fill={theme.textDim}>
                {edge.label}
              </text>
            </g>
          );
        })}

        {state.packets.map((packet) => {
          const curve = travelCurve(packet.from, packet.to);
          if (!curve) return null;
          return (
            <g key={packet.key} opacity={packet.opacity}>
              <drawing.Packet at={(back) => pointOn(curve, Math.max(0, packet.t - back))} r={MESSAGE_DOT_RADIUS} color={packet.color} />
            </g>
          );
        })}
      </svg>

      {/* Boxes sit above arrows so messages slide in underneath them. */}
      {state.nodes.map((node) => {
        const box = layout.boxes[node.id];
        if (!box) return null;
        return (
          <NodeCard
            key={node.id}
            box={box}
            scale={s}
            kind={node.kind}
            label={node.label}
            sub={node.sub}
            labelMax={layout.labelSize}
            color={node.color}
            appear={node.appear}
            failed={node.failed}
            shake={node.shake}
            glow={node.glow}
            glowColor={node.glowColor}
            dim={node.dim}
            pulse={node.pulse}
            changed={node.changed}
            badge={node.badge}
            rows={node.rows.slice(-(layout.dataRows[node.id] ?? MAX_DATA_ROWS))}
            mark={node.mark}
            markAt={layout.marks[node.id]}
          />
        );
      })}

      {/* Message labels ride above the boxes so a box can never hide what a message is. */}
      <svg width={WIDTH} height={HEIGHT} viewBox={`0 0 ${WIDTH} ${HEIGHT}`} style={{position: 'absolute', left: 0, top: 0, overflow: 'visible'}}>
        {state.packets.map((packet) => {
          if (!packet.label) return null;
          const curve = travelCurve(packet.from, packet.to);
          if (!curve) return null;
          const tag = messageLabelBox(curve, packet.t, packet.label, stage);
          const face = chipFace(packet.color);
          const shown = packet.opacity * messageLabelShown(curve, packet.t, packet.label, stage);
          return (
            <g key={packet.key} opacity={shown} transform={`translate(${tag.cx.toFixed(1)}, ${tag.cy.toFixed(1)})`}>
              {drop > 0 ? <rect x={-tag.w / 2 + drop} y={-tag.h / 2 + drop} width={tag.w} height={tag.h} rx={chipRadius(14)} fill={chipEdge(packet.color)} /> : null}
              <rect x={-tag.w / 2} y={-tag.h / 2} width={tag.w} height={tag.h} rx={chipRadius(14)} fill={face.fill} stroke={chipEdge(packet.color)} strokeWidth={chipBorder(2.5)} />
              <text x={0} y={10} textAnchor="middle" fontFamily={theme.fontMono} fontWeight={700} fontSize={TYPE.technical} fill={face.text}>
                {packet.label}
              </text>
            </g>
          );
        })}
      </svg>

      {state.notes.map((note) => {
        const anchor = note.near ? layout.boxes[note.near] : undefined;
        const place = noteBox(note.text, anchor, stage);
        // Only a note in the strip shares its place with the hook and the end card; one above a box does not.
        const appear = anchor ? note.appear : note.appear * stripClear(frame, stripBusy);
        return <Callout key={note.key} text={note.text} x={place.cx} y={place.cy} color={note.color} appear={appear} maxWidth={calloutMaxWidth(stage)} />;
      })}
    </div>
  );
};
