import React, {useMemo} from 'react';
import {useCurrentFrame} from 'remotion';
import {HEIGHT, WIDTH} from '../../../core/constants';
import type {ResolvedLog} from '../../../core/resolve';
import {clamp01, lerp} from '../../kit/anim';
import {arrowHead} from '../../kit/geometry';
import {design} from '../../design';
import {Callout, calloutMaxWidth, stripClear, type StripWindow} from '../../kit/Callout';
import {seedOf} from '../../kit/seed';
import {COLOR_HEX, hexToRgba, type Rect} from '../../theme';
import {alikeTexts} from '../alike';
import {noteBox} from '../diagram/layout';
import {LaneLabel} from './LaneLabel';
import {COMMIT_LABEL, MARKER_HALF, POINTER_LABEL, boundaryX, cellCentre, copyRun, layoutLog} from './layout';
import {computeLogState} from './state';

export type LogSceneProps = {
  visual: ResolvedLog;
  stage: Rect;
  /** Start the opening animation this many frames early so frame 0 is not empty. */
  entranceLead?: number;
  /** When the strip under the stage is taken by the hook or the end card; notes drawn there give way. */
  stripBusy?: readonly StripWindow[];
  /** The entries set alike with this scene's: those of every scene that draws its picture (see alike.ts). Its own when left out. */
  alike?: readonly string[];
  /**
   * The frame of the whole video at which this scene's frame 0 is drawn (scenes/acting.ts): its boxes move of
   * themselves by the video's clock. 0 when left out.
   */
  origin?: number;
};

/** How much a lane that is down fades into the background. */
const DOWN_FADE = 0.64;
/** Colour of a reader's pointer. Read while drawing: it follows the template. */
const pointerColor = (): string => COLOR_HEX.amber;

const clampTo = (value: number, min: number, max: number): number => Math.min(Math.max(value, min), Math.max(min, max));

/** Lanes of cells that fill, copy to each other and commit. Coordinates are absolute pixels of the 1080x1920 frame. */
export const LogScene: React.FC<LogSceneProps> = ({visual, stage, entranceLead = 0, stripBusy, alike, origin = 0}) => {
  const frame = useCurrentFrame();
  const layout = useMemo(() => layoutLog(visual, stage), [visual, stage]);
  const state = computeLogState(visual, frame, {entranceLead});

  const {cell} = layout;
  const stageRight = stage.x + stage.width;
  const tracksWidth = layout.capacity * cell.pitch - cell.gap + 2 * layout.trackPad;
  const r = layout.packetRadius;
  const type = {size: layout.entryFont, tracking: layout.entryTracking};
  // Every entry the picture writes, for a design that sets them all alike.
  const texts = useMemo(() => alike ?? alikeTexts(visual), [alike, visual]);
  const drawing = design();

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
        const pointedSlot = lane.pointer && lane.pointer.appear > 0.5 ? Math.round(lane.pointer.slot) : -1;
        return (
          <div key={index} style={{position: 'absolute', inset: 0, opacity: clamp01(lane.appear) * (1 - DOWN_FADE * lane.failed)}}>
            <drawing.LogTape
              rect={{x: cell.left - layout.trackPad, y: y - cell.height / 2 - layout.trackPad, width: tracksWidth, height: cell.height + 2 * layout.trackPad}}
              pad={layout.trackPad}
              radius={cell.radius + layout.trackPad}
              color={lane.color}
              glowColor={lane.glowColor}
              lit={lane.glow}
              seed={seedOf(`tape ${lane.id}`)}
            />
            {lane.cells.map((c) => {
              const centre = cellCentre(layout, index, c.index - 1);
              const pointed = c.index - 1 === pointedSlot;
              return (
                <drawing.LogCell
                  key={c.index}
                  box={{cx: centre.x, cy: centre.y, w: cell.width, h: cell.height}}
                  radius={cell.radius}
                  cell={c}
                  type={type}
                  texts={texts}
                  warn={c.index === layout.capacity ? lane.overflow : 0}
                  number={{size: layout.index.font, offset: layout.index.offset, pointed, color: pointerColor()}}
                  seed={seedOf(`cell ${lane.id} ${c.index}`)}
                />
              );
            })}
          </div>
        );
      })}

      {/* A copy that found its target down leaves a cross on the cell it was meant for. At full strength: the lane itself is dimmed. */}
      {state.lanes.map((lane, index) =>
        lane.cells.map((c) => {
          if (c.miss <= 0.02) return null;
          const centre = cellCentre(layout, index, c.index - 1);
          return (
            <drawing.LogMiss
              key={`${index}-${c.index}`}
              box={{cx: centre.x, cy: centre.y, w: cell.width, h: cell.height}}
              radius={cell.radius}
              strength={c.miss}
              opacity={clamp01(lane.appear)}
              seed={seedOf(`miss ${lane.id} ${c.index}`)}
            />
          );
        }),
      )}

      {/* Commit marker: one line through every lane, its label just above the first lane. */}
      {state.commit && state.commit.appear > 0.01
        ? (() => {
            const commit = state.commit;
            const x = boundaryX(layout, commit.position);
            const chip = layout.commit;
            const chipX = clampTo(x, cell.left - layout.trackPad + chip.chipWidth / 2, stageRight - chip.chipWidth / 2);
            return (
              <drawing.CommitMarker
                line={{x: x - MARKER_HALF, y: chip.top, width: 2 * MARKER_HALF, height: chip.bottom - chip.top}}
                chip={{x: chipX - chip.chipWidth / 2, y: chip.top - 4 - chip.chipHeight, width: chip.chipWidth, height: chip.chipHeight}}
                text={COMMIT_LABEL}
                fontSize={chip.font}
                pulse={commit.pulse}
                appear={commit.appear}
                seed={seedOf('commit')}
              />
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
          <drawing.ReadPointer
            key={index}
            tip={{x: centre.x, y: top}}
            caret={p.caret}
            chip={{cx: chipX, w: p.chipWidth, h: p.chipHeight}}
            text={POINTER_LABEL}
            fontSize={p.font}
            color={pointerColor()}
            appear={pointer.appear}
            pulse={pointer.pulse}
            opacity={clamp01(pointer.appear) * clamp01(lane.appear) * (1 - DOWN_FADE * lane.failed)}
            seed={seedOf(`read ${lane.id}`)}
          />
        );
      })}

      {state.lanes.map((lane, index) => {
        const box = layout.cards[index];
        if (!box) return null;
        return (
          <LaneLabel
            key={index}
            box={box}
            id={lane.id}
            scale={layout.scale}
            kind={lane.kind}
            label={lane.label}
            labelMax={layout.labelSize}
            color={lane.color}
            appear={lane.appear}
            failed={lane.failed}
            shake={lane.shake}
            glow={lane.glow}
            glowColor={lane.glowColor}
            pulse={lane.pulse}
            clock={origin + frame}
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
          const Packet = drawing.Packet;
          return (
            <g key={packet.key} opacity={packet.opacity}>
              <Packet at={(back) => ({x: from.x, y: at(packet.t - back)})} r={r} color={packet.color} />
            </g>
          );
        })}
      </svg>

      {state.notes.map((note) => (
        <Callout key={note.key} text={note.text} box={noteBox(note.text, undefined, stage)} color={note.color} appear={note.appear * stripClear(frame, stripBusy)} maxWidth={calloutMaxWidth(stage)} />
      ))}
    </div>
  );
};
