import React, {useMemo} from 'react';
import {useCurrentFrame} from 'remotion';
import {HEIGHT, WIDTH} from '../../../core/constants';
import type {ResolvedLog} from '../../../core/resolve';
import {clamp01, lerp} from '../../kit/anim';
import {arrowHead} from '../../kit/geometry';
import {StatusMark} from '../../kit/icons';
import {fitFontSize, textWidth} from '../../kit/text';
import {COLOR_HEX, TYPE, calloutCentre, hexToRgba, theme, type Rect} from '../../theme';
import {LaneLabel} from './LaneLabel';
import {COMMIT_LABEL, INDEX_LINE_HEIGHT, MARKER_HALF, POINTER_LABEL, boundaryX, cellCentre, copyRun, layoutLog, type LogLayout} from './layout';
import {computeLogState, type CellState, type EntryState, type GhostState} from './state';

export type LogSceneProps = {
  visual: ResolvedLog;
  stage: Rect;
  /** Start the opening animation this many frames early so frame 0 is not empty. */
  entranceLead?: number;
};

/** How much a lane that is down fades into the background. */
const DOWN_FADE = 0.64;
const POINTER_COLOR = COLOR_HEX.amber;

const clampTo = (value: number, min: number, max: number): number => Math.min(Math.max(value, min), Math.max(min, max));

type Face = {border: string; background: string; text: string};
type Type = {size: number; tracking: number};

/** An entry that is written but not yet safe: tinted, outlined in its own colour. */
const pendingFace = (color: string): Face => ({
  border: color,
  background: `linear-gradient(165deg, ${hexToRgba(color, 0.34)} 0%, ${hexToRgba(color, 0.14)} 100%), ${theme.panel}`,
  text: theme.text,
});

/** A committed entry is a solid block, so it reads as different even when the entry was green to begin with. */
const committedFace: Face = {
  border: theme.ok,
  background: `linear-gradient(165deg, ${theme.ok} 0%, ${hexToRgba(theme.ok, 0.7)} 100%), ${theme.bg}`,
  text: theme.bg,
};

const doomedFace: Face = {
  border: theme.fail,
  background: `linear-gradient(165deg, ${hexToRgba(theme.fail, 0.5)} 0%, ${hexToRgba(theme.fail, 0.24)} 100%), ${theme.panel}`,
  text: theme.text,
};

const Block: React.FC<{face: Face; radius: number; type: Type; opacity: number; text: string}> = ({face, radius, type, opacity, text}) =>
  opacity <= 0.004 ? null : (
    <div
      style={{
        position: 'absolute',
        inset: 0,
        opacity,
        borderRadius: radius,
        border: `3px solid ${face.border}`,
        background: face.background,
        color: face.text,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        fontFamily: theme.fontMono,
        fontWeight: 700,
        fontSize: type.size,
        letterSpacing: type.tracking,
        lineHeight: 1,
        whiteSpace: 'nowrap',
      }}
    >
      {text}
    </div>
  );

const Entry: React.FC<{entry: EntryState; radius: number; type: Type}> = ({entry, radius, type}) => {
  const glowColor = entry.committed > 0.5 ? theme.ok : entry.color;
  return (
    <div
      style={{
        position: 'absolute',
        inset: 0,
        borderRadius: radius,
        opacity: clamp01(entry.appear * 1.6),
        transform: `scale(${(0.5 + 0.5 * entry.appear).toFixed(4)})`,
        boxShadow: `0 6px 16px rgba(0, 0, 0, 0.45), 0 0 ${(10 + 34 * entry.flash).toFixed(1)}px ${hexToRgba(glowColor, 0.16 + 0.55 * entry.flash)}`,
      }}
    >
      <Block face={pendingFace(entry.color)} radius={radius} type={type} opacity={1} text={entry.text} />
      <Block face={committedFace} radius={radius} type={type} opacity={entry.committed} text={entry.text} />
    </div>
  );
};

const Ghost: React.FC<{ghost: GhostState; radius: number; type: Type}> = ({ghost, radius, type}) => (
  <div
    style={{
      position: 'absolute',
      inset: 0,
      borderRadius: radius,
      opacity: 1 - ghost.vanish,
      transform: `translateX(${(ghost.shake * 7).toFixed(2)}px) scale(${(1 - 0.4 * ghost.vanish).toFixed(4)})`,
      boxShadow: `0 0 ${(26 * ghost.red).toFixed(1)}px ${hexToRgba(theme.fail, 0.5 * ghost.red)}`,
    }}
  >
    <Block face={pendingFace(ghost.color)} radius={radius} type={type} opacity={1} text={ghost.text} />
    <Block face={committedFace} radius={radius} type={type} opacity={ghost.committed} text={ghost.text} />
    <Block face={doomedFace} radius={radius} type={type} opacity={ghost.red} text={ghost.text} />
  </div>
);

/** Red flash over a cell that turned something away. */
const Alarm: React.FC<{strength: number; radius: number}> = ({strength, radius}) => (
  <div
    style={{
      position: 'absolute',
      inset: -3,
      borderRadius: radius + 3,
      border: `4px solid ${hexToRgba(theme.fail, strength)}`,
      background: hexToRgba(theme.fail, 0.3 * strength),
      boxShadow: `0 0 ${(26 * strength).toFixed(1)}px ${hexToRgba(theme.fail, 0.6 * strength)}`,
    }}
  />
);

const Cell: React.FC<{cell: CellState; layout: LogLayout; lane: number; warn: number; pointed: boolean}> = ({cell, layout, lane, warn, pointed}) => {
  const {width, height, radius} = layout.cell;
  const centre = cellCentre(layout, lane, cell.index - 1);
  const type = {size: layout.entryFont, tracking: layout.entryTracking};
  return (
    <>
      <div style={{position: 'absolute', left: centre.x - width / 2, top: centre.y - height / 2, width, height}}>
        <div
          style={{
            position: 'absolute',
            inset: 0,
            borderRadius: radius,
            border: `2px solid ${hexToRgba(COLOR_HEX.slate, 0.3)}`,
            background: hexToRgba(COLOR_HEX.slate, 0.05),
            opacity: cell.appear,
          }}
        />
        {cell.ghost ? <Ghost ghost={cell.ghost} radius={radius} type={type} /> : null}
        {cell.entry ? <Entry entry={cell.entry} radius={radius} type={type} /> : null}
        {/* A refused append flashes over whatever the cell holds: a full lane's last cell is never empty. */}
        {warn > 0.02 ? <Alarm strength={warn} radius={radius} /> : null}
      </div>
      <div
        style={{
          position: 'absolute',
          left: centre.x - width / 2,
          top: centre.y + height / 2 + layout.index.offset,
          width,
          textAlign: 'center',
          fontFamily: theme.fontMono,
          fontWeight: pointed ? 700 : 500,
          fontSize: layout.index.font,
          lineHeight: INDEX_LINE_HEIGHT,
          color: pointed ? POINTER_COLOR : theme.textDim,
          opacity: cell.appear * (pointed ? 1 : 0.8),
        }}
      >
        {cell.index}
      </div>
    </>
  );
};

/** Lanes of cells that fill, copy to each other and commit. Coordinates are absolute pixels of the 1080x1920 frame. */
export const LogScene: React.FC<LogSceneProps> = ({visual, stage, entranceLead = 0}) => {
  const frame = useCurrentFrame();
  const layout = useMemo(() => layoutLog(visual, stage), [visual, stage]);
  const state = computeLogState(visual, frame, {entranceLead});

  const {cell} = layout;
  const stageRight = stage.x + stage.width;
  const tracksWidth = layout.capacity * cell.pitch - cell.gap + 2 * layout.trackPad;
  const r = layout.packetRadius;

  return (
    <div style={{position: 'absolute', left: 0, top: 0, width: WIDTH, height: HEIGHT}}>
      {/* The path of each copy, lit while the copy is on it. Drawn under the lanes so it never strikes through an entry of a lane in between. */}
      <svg width={WIDTH} height={HEIGHT} viewBox={`0 0 ${WIDTH} ${HEIGHT}`} style={{position: 'absolute', left: 0, top: 0, overflow: 'visible'}}>
        {state.links.map((link) => {
          const {x, down, pieces} = copyRun(layout, link.from, link.to, link.slot);
          const sign = down ? 1 : -1;
          return (
            <g key={link.key} opacity={link.strength}>
              {pieces.map(({start, tip}, i) => {
                const length = (tip - start) * sign;
                if (length < 4) return null;
                // Only the last piece ends at the target; the others run on behind the lane they reach.
                const head = i === pieces.length - 1 ? Math.min(15, length) : 0;
                return (
                  <React.Fragment key={i}>
                    <line x1={x} y1={start} x2={x} y2={tip} stroke={hexToRgba(link.color, 0.16)} strokeWidth={12} strokeLinecap="round" />
                    <line x1={x} y1={start} x2={x} y2={tip - sign * head * 0.66} stroke={hexToRgba(link.color, 0.7)} strokeWidth={3} strokeLinecap="round" />
                    {head > 0 ? <path d={arrowHead({x, y: tip}, down ? 90 : -90, head)} fill={link.color} /> : null}
                  </React.Fragment>
                );
              })}
            </g>
          );
        })}
      </svg>

      {/* Each lane's tape and cells. A lane that is down fades as a whole. */}
      {state.lanes.map((lane, index) => {
        const y = layout.rowY[index];
        if (y === undefined || lane.appear <= 0.001) return null;
        const lit = lane.glow;
        const pointedSlot = lane.pointer && lane.pointer.appear > 0.5 ? Math.round(lane.pointer.slot) : -1;
        return (
          <div key={index} style={{position: 'absolute', inset: 0, opacity: clamp01(lane.appear) * (1 - DOWN_FADE * lane.failed)}}>
            <div
              style={{
                position: 'absolute',
                left: cell.left - layout.trackPad,
                top: y - cell.height / 2 - layout.trackPad,
                width: tracksWidth,
                height: cell.height + 2 * layout.trackPad,
                borderRadius: cell.radius + layout.trackPad,
                background: hexToRgba(theme.panel, 0.62),
                border: `2px solid ${lit > 0.02 ? hexToRgba(lane.glowColor, 0.3 + 0.7 * lit) : hexToRgba(lane.color, 0.24)}`,
                boxShadow: lit > 0.02 ? `0 0 ${(44 * lit).toFixed(1)}px ${hexToRgba(lane.glowColor, 0.42 * lit)}, inset 0 0 ${(26 * lit).toFixed(1)}px ${hexToRgba(lane.glowColor, 0.16 * lit)}` : undefined,
              }}
            />
            {lane.cells.map((c) => (
              <Cell key={c.index} cell={c} layout={layout} lane={index} warn={c.index === layout.capacity ? lane.overflow : 0} pointed={c.index - 1 === pointedSlot} />
            ))}
          </div>
        );
      })}

      {/* A copy that found its target down leaves a cross on the cell it was meant for. At full strength: the lane itself is dimmed. */}
      {state.lanes.map((lane, index) =>
        lane.cells.map((c) => {
          if (c.miss <= 0.02) return null;
          const centre = cellCentre(layout, index, c.index - 1);
          const mark = Math.round(Math.min(cell.width, cell.height) * 0.56);
          return (
            <div key={`${index}-${c.index}`} style={{position: 'absolute', left: centre.x - cell.width / 2, top: centre.y - cell.height / 2, width: cell.width, height: cell.height, opacity: clamp01(lane.appear)}}>
              <Alarm strength={c.miss} radius={cell.radius} />
              <div style={{position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', opacity: clamp01(c.miss * 1.6), transform: `scale(${(0.6 + 0.4 * clamp01(c.miss * 1.6)).toFixed(3)})`}}>
                <StatusMark type="fail" size={mark} color={theme.fail} />
              </div>
            </div>
          );
        }),
      )}

      {/* Commit marker: one line through every lane. */}
      {state.commit && state.commit.appear > 0.01
        ? (() => {
            const commit = state.commit;
            const x = boundaryX(layout, commit.position);
            const chip = layout.commit;
            const chipX = clampTo(x, cell.left - layout.trackPad + chip.chipWidth / 2, stageRight - chip.chipWidth / 2);
            return (
              <div style={{position: 'absolute', inset: 0, opacity: commit.appear}}>
                <div
                  style={{
                    position: 'absolute',
                    left: x - MARKER_HALF,
                    top: chip.top,
                    width: 2 * MARKER_HALF,
                    height: chip.bottom - chip.top,
                    borderRadius: 3,
                    background: theme.ok,
                    boxShadow: `0 0 ${(14 + 26 * commit.pulse).toFixed(1)}px ${hexToRgba(theme.ok, 0.55 + 0.4 * commit.pulse)}`,
                  }}
                />
                <div
                  style={{
                    position: 'absolute',
                    left: chipX - chip.chipWidth / 2,
                    top: chip.top - 4 - chip.chipHeight,
                    width: chip.chipWidth,
                    height: chip.chipHeight,
                    borderRadius: 999,
                    background: theme.ok,
                    color: theme.bg,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    fontFamily: theme.fontMono,
                    fontWeight: 700,
                    fontSize: chip.font,
                    lineHeight: 1,
                    boxShadow: `0 6px 18px ${hexToRgba(theme.ok, 0.4)}`,
                    transform: `scale(${(1 + 0.08 * commit.pulse).toFixed(3)})`,
                  }}
                >
                  {COMMIT_LABEL}
                </div>
              </div>
            );
          })()
        : null}

      {/* Read pointers sit over the commit line so the line never cuts through their label. */}
      {state.lanes.map((lane, index) => {
        const pointer = lane.pointer;
        if (!pointer || pointer.appear <= 0.01) return null;
        const p = layout.pointer;
        const centre = cellCentre(layout, index, pointer.slot);
        const top = centre.y + cell.height / 2 + p.offset;
        const chipX = clampTo(centre.x, stage.x + p.chipWidth / 2, stageRight - p.chipWidth / 2);
        return (
          <div
            key={index}
            style={{
              position: 'absolute',
              left: 0,
              top,
              width: WIDTH,
              height: p.caret + p.chipHeight,
              opacity: clamp01(pointer.appear) * clamp01(lane.appear) * (1 - DOWN_FADE * lane.failed),
              transform: `scale(${(0.6 + 0.4 * pointer.appear + 0.08 * pointer.pulse).toFixed(4)})`,
              transformOrigin: `${centre.x.toFixed(1)}px 0px`,
            }}
          >
            <svg width={p.caret * 2} height={p.caret} viewBox={`0 0 ${p.caret * 2} ${p.caret}`} style={{position: 'absolute', left: centre.x - p.caret, top: 0, display: 'block'}}>
              <path d={`M ${p.caret} 0 L ${p.caret * 2} ${p.caret} L 0 ${p.caret} Z`} fill={POINTER_COLOR} />
            </svg>
            <div
              style={{
                position: 'absolute',
                left: chipX - p.chipWidth / 2,
                top: p.caret - 1,
                width: p.chipWidth,
                height: p.chipHeight,
                borderRadius: 10,
                background: POINTER_COLOR,
                color: theme.bg,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                fontFamily: theme.fontMono,
                fontWeight: 700,
                fontSize: p.font,
                lineHeight: 1,
                boxShadow: `0 6px 16px ${hexToRgba(POINTER_COLOR, 0.25 + 0.3 * pointer.pulse)}`,
              }}
            >
              {POINTER_LABEL}
            </div>
          </div>
        );
      })}

      {state.lanes.map((lane, index) => {
        const box = layout.cards[index];
        if (!box) return null;
        return (
          <LaneLabel
            key={index}
            box={box}
            scale={layout.scale}
            kind={lane.kind}
            label={lane.label}
            color={lane.color}
            appear={lane.appear}
            failed={lane.failed}
            shake={lane.shake}
            glow={lane.glow}
            glowColor={lane.glowColor}
            pulse={lane.pulse}
          />
        );
      })}

      {/* Copies in flight ride above everything, so a lane in between never hides them. */}
      <svg width={WIDTH} height={HEIGHT} viewBox={`0 0 ${WIDTH} ${HEIGHT}`} style={{position: 'absolute', left: 0, top: 0, overflow: 'visible'}}>
        {state.packets.map((packet) => {
          // Leaves from the edge of its source cell so the entry stays readable, and lands in the middle of the target.
          const from = {x: cellCentre(layout, packet.from, packet.slot).x, y: copyRun(layout, packet.from, packet.to, packet.slot).edge};
          const to = cellCentre(layout, packet.to, packet.slot);
          const at = (t: number): number => lerp(from.y, to.y, clamp01(t));
          const y = at(packet.t);
          return (
            <g key={packet.key} opacity={packet.opacity}>
              {[0.05, 0.1, 0.15, 0.2, 0.26].map((back, i) => (
                <circle key={i} cx={from.x} cy={at(packet.t - back)} r={r * (0.8 - i * 0.12)} fill={hexToRgba(packet.color, 0.34 - i * 0.06)} />
              ))}
              <circle cx={from.x} cy={y} r={r * 2} fill={hexToRgba(packet.color, 0.22)} />
              <circle cx={from.x} cy={y} r={r} fill={packet.color} />
              <circle cx={from.x} cy={y} r={r * 0.45} fill="#FFFFFF" opacity={0.9} />
            </g>
          );
        })}
      </svg>

      {state.notes.map((note) => {
        const strip = calloutCentre(stage);
        // The longest note the schema allows is a little wider than the stage at full size.
        const size = Math.min(TYPE.callout, fitFontSize(note.text, stage.width - 56, TYPE.callout));
        const half = textWidth(note.text, size) / 2 + 28;
        return (
          <div
            key={note.key}
            style={{
              position: 'absolute',
              left: clampTo(strip.x, stage.x + half, stageRight - half),
              top: strip.y,
              transform: `translate(-50%, -50%) scale(${(0.8 + 0.2 * note.appear).toFixed(3)})`,
              opacity: clamp01(note.appear),
              padding: '10px 22px',
              borderRadius: 16,
              background: hexToRgba(theme.bg, 0.94),
              border: `2.5px solid ${note.color}`,
              color: note.color,
              fontFamily: theme.fontLatin,
              fontWeight: 700,
              fontSize: size,
              lineHeight: 1.15,
              whiteSpace: 'nowrap',
              boxShadow: `0 10px 30px rgba(0, 0, 0, 0.5), 0 0 26px ${hexToRgba(note.color, 0.25)}`,
            }}
          >
            {note.text}
          </div>
        );
      })}
    </div>
  );
};
