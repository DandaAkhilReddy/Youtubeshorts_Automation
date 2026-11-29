import React, {useMemo} from 'react';
import {useCurrentFrame} from 'remotion';
import {HEIGHT, WIDTH} from '../../../core/constants';
import type {ResolvedDiagram} from '../../../core/resolve';
import {clamp01} from '../../kit/anim';
import {angleOn, arrowHead, pointOn, reverseCurve, route, type Curve} from '../../kit/geometry';
import {Callout, calloutMaxWidth, calloutWidth, stripClear, type StripWindow} from '../../kit/Callout';
import {NodeCard} from '../../kit/NodeCard';
import {COLOR_HEX, TYPE, calloutCentre, hexToRgba, theme, type Rect} from '../../theme';
import {textWidth} from '../../kit/text';
import {MAX_DATA_ROWS, MESSAGE_LABEL_HALF, layoutDiagram, messageLabelY} from './layout';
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

const PACKET_RADIUS = 13;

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
        return (
          <div
            key={group.id}
            style={{
              position: 'absolute',
              left: group.box.cx - group.box.w / 2,
              top: group.box.cy - group.box.h / 2,
              width: group.box.w,
              height: group.box.h,
              borderRadius: 30,
              border: `3px dashed ${hexToRgba(color, 0.5 + 0.4 * g.glow)}`,
              background: hexToRgba(color, 0.05 + 0.06 * g.glow),
              opacity: g.appear * (1 - 0.7 * g.dim),
            }}
          >
            <div
              style={{
                position: 'absolute',
                left: 22,
                top: 10,
                fontFamily: theme.fontMono,
                fontWeight: 700,
                fontSize: TYPE.small,
                letterSpacing: 1.5,
                textTransform: 'uppercase',
                color: hexToRgba(color, 0.95),
                whiteSpace: 'nowrap',
              }}
            >
              {group.label}
            </div>
          </div>
        );
      })}

      {/* Arrows and travelling messages. */}
      <svg width={WIDTH} height={HEIGHT} viewBox={`0 0 ${WIDTH} ${HEIGHT}`} style={{position: 'absolute', left: 0, top: 0, overflow: 'visible'}}>
        {state.edges.map((edge) => {
          const curve = curves.get(edge.key);
          if (!curve || edge.draw <= 0.001 || edge.opacity <= 0.01) return null;
          const lit = clamp01(edge.active + edge.glow);
          const color = edge.glow > edge.active ? edge.glowColor : edge.activeColor;
          const opacity = edge.opacity * (1 - 0.75 * edge.dim);
          const mid = pointOn(curve, 0.5);
          return (
            <g key={edge.key} opacity={opacity}>
              {lit > 0.02 ? (
                <path d={curve.d} fill="none" stroke={hexToRgba(color, 0.35 * lit)} strokeWidth={14} strokeLinecap="round" strokeDasharray={`${curve.length} ${curve.length}`} strokeDashoffset={curve.length * (1 - edge.draw)} />
              ) : null}
              <path
                d={curve.d}
                fill="none"
                stroke={lit > 0.02 ? hexToRgba(color, 0.55 + 0.45 * lit) : theme.line}
                strokeWidth={3.5}
                strokeLinecap="round"
                strokeDasharray={edge.dashed ? '4 14' : `${curve.length} ${curve.length}`}
                strokeDashoffset={edge.dashed ? 0 : curve.length * (1 - edge.draw)}
                opacity={edge.dashed ? edge.draw : 1}
              />
              {edge.draw > 0.9 ? (
                <path d={arrowHead(curve.p1, angleOn(curve, 1))} fill={lit > 0.02 ? color : hexToRgba('#94A3B8', 0.9)} opacity={(edge.draw - 0.9) * 10} />
              ) : null}
              {edge.both && edge.draw > 0.9 ? (
                <path d={arrowHead(curve.p0, angleOn(curve, 0) + 180)} fill={lit > 0.02 ? color : hexToRgba('#94A3B8', 0.9)} opacity={(edge.draw - 0.9) * 10} />
              ) : null}
              {edge.label && edge.draw > 0.6 ? (
                <g opacity={clamp01((edge.draw - 0.6) * 2.5)}>
                  <rect x={mid.x - (textWidth(edge.label, TYPE.small, 'mono') + 24) / 2} y={mid.y - 21} width={textWidth(edge.label, TYPE.small, 'mono') + 24} height={42} rx={11} fill={theme.bg} stroke={hexToRgba('#94A3B8', 0.35)} strokeWidth={1.5} />
                  <text x={mid.x} y={mid.y + 9} textAnchor="middle" fontFamily={theme.fontMono} fontWeight={500} fontSize={TYPE.small} fill={theme.textDim}>
                    {edge.label}
                  </text>
                </g>
              ) : null}
            </g>
          );
        })}

        {state.packets.map((packet) => {
          const curve = travelCurve(packet.from, packet.to);
          if (!curve) return null;
          const head = pointOn(curve, packet.t);
          const trail = [0.05, 0.1, 0.15, 0.2, 0.26].map((back) => pointOn(curve, Math.max(0, packet.t - back)));
          return (
            <g key={packet.key} opacity={packet.opacity}>
              {trail.map((p, index) => (
                <circle key={index} cx={p.x} cy={p.y} r={PACKET_RADIUS * (0.8 - index * 0.12)} fill={hexToRgba(packet.color, 0.34 - index * 0.06)} />
              ))}
              <circle cx={head.x} cy={head.y} r={PACKET_RADIUS * 2} fill={hexToRgba(packet.color, 0.22)} />
              <circle cx={head.x} cy={head.y} r={PACKET_RADIUS} fill={packet.color} />
              <circle cx={head.x} cy={head.y} r={PACKET_RADIUS * 0.45} fill="#FFFFFF" opacity={0.9} />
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
          const head = pointOn(curve, packet.t);
          const labelWidth = textWidth(packet.label, TYPE.technical, 'mono') + 28;
          // Keep the label on the side of the path that has more room, and inside the stage.
          const side = head.x > stage.x + stage.width / 2 ? -1 : 1;
          const x = Math.min(Math.max(head.x + side * (labelWidth / 2 + 28), stage.x + labelWidth / 2), stage.x + stage.width - labelWidth / 2);
          const y = messageLabelY(curve, head.y);
          return (
            <g key={packet.key} opacity={packet.opacity} transform={`translate(${x.toFixed(1)}, ${y.toFixed(1)})`}>
              <rect x={-labelWidth / 2} y={-MESSAGE_LABEL_HALF} width={labelWidth} height={2 * MESSAGE_LABEL_HALF} rx={14} fill={theme.bg} stroke={packet.color} strokeWidth={2.5} />
              <text x={0} y={10} textAnchor="middle" fontFamily={theme.fontMono} fontWeight={700} fontSize={TYPE.technical} fill={packet.color}>
                {packet.label}
              </text>
            </g>
          );
        })}
      </svg>

      {state.notes.map((note) => {
        const anchor = note.near ? layout.boxes[note.near] : undefined;
        const maxWidth = calloutMaxWidth(stage);
        const half = calloutWidth(note.text, maxWidth) / 2;
        const strip = calloutCentre(stage);
        // A note about one box sits above it, pulled in from the sides of the stage; any other goes in the strip below.
        const x = anchor ? Math.min(Math.max(anchor.cx, stage.x + half), stage.x + stage.width - half) : strip.x;
        const y = anchor ? anchor.cy - anchor.h / 2 - 52 : strip.y;
        // Only a note in the strip shares its place with the hook and the end card; one above a box does not.
        const appear = anchor ? note.appear : note.appear * stripClear(frame, stripBusy);
        return <Callout key={note.key} text={note.text} x={x} y={y} color={note.color} appear={appear} maxWidth={maxWidth} />;
      })}
    </div>
  );
};
