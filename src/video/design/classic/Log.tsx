import React from 'react';
import {WIDTH} from '../../../core/constants';
import {clamp01} from '../../kit/anim';
import {StatusMark} from '../../kit/icons';
import {INDEX_LINE_HEIGHT} from '../../scenes/log/layout';
import type {EntryState, GhostState} from '../../scenes/log/state';
import {COLOR_HEX, hexToRgba, shadowColor, theme} from '../../theme';
import type {CommitMarkerProps, LaneNameProps, LogCellProps, LogMissProps, LogTapeProps, ReadPointerProps} from '../types';

/*
 * The log as the first design draws it: cells as tinted blocks that turn solid green once committed, red flashes,
 * a glowing commit line and chips for the commit marker and the readers' pointers.
 */

type Face = {border: string; background: string; text: string};
type Type = {size: number; tracking: number};

/** An entry that is written but not yet safe: tinted, outlined in its own colour. */
const pendingFace = (color: string): Face => ({
  border: color,
  background: `linear-gradient(165deg, ${hexToRgba(color, 0.34)} 0%, ${hexToRgba(color, 0.14)} 100%), ${theme.panel}`,
  text: theme.text,
});

/** A committed entry is a solid block, so it reads as different even when the entry was green to begin with. */
const committedFace = (): Face => ({
  border: theme.ok,
  background: `linear-gradient(165deg, ${theme.ok} 0%, ${hexToRgba(theme.ok, 0.7)} 100%), ${theme.bg}`,
  text: theme.onColor,
});

const doomedFace = (): Face => ({
  border: theme.fail,
  background: `linear-gradient(165deg, ${hexToRgba(theme.fail, 0.5)} 0%, ${hexToRgba(theme.fail, 0.24)} 100%), ${theme.panel}`,
  text: theme.text,
});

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
        boxShadow: `0 6px 16px ${shadowColor(0.45)}, 0 0 ${(10 + 34 * entry.flash).toFixed(1)}px ${hexToRgba(glowColor, (0.16 + 0.55 * entry.flash) * theme.glow)}`,
      }}
    >
      <Block face={pendingFace(entry.color)} radius={radius} type={type} opacity={1} text={entry.text} />
      <Block face={committedFace()} radius={radius} type={type} opacity={entry.committed} text={entry.text} />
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
    <Block face={committedFace()} radius={radius} type={type} opacity={ghost.committed} text={ghost.text} />
    <Block face={doomedFace()} radius={radius} type={type} opacity={ghost.red} text={ghost.text} />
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

/** A cell: its empty outline, what it holds or has just lost, a red flash when it turned an append away, and its number. */
export const ClassicLogCell: React.FC<LogCellProps> = ({box, radius, cell, type, warn, number}) => {
  const {w: width, h: height} = box;
  const {pointed} = number;
  return (
    <>
      <div style={{position: 'absolute', left: box.cx - width / 2, top: box.cy - height / 2, width, height}}>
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
          left: box.cx - width / 2,
          top: box.cy + height / 2 + number.offset,
          width,
          textAlign: 'center',
          fontFamily: theme.fontMono,
          fontWeight: pointed ? 700 : 500,
          fontSize: number.size,
          lineHeight: INDEX_LINE_HEIGHT,
          color: pointed ? number.color : theme.textDim,
          opacity: cell.appear * (pointed ? 1 : 0.8),
        }}
      >
        {cell.index}
      </div>
    </>
  );
};

/** The red flash and cross on a cell whose copy was lost. */
export const ClassicLogMiss: React.FC<LogMissProps> = ({box, radius, strength, opacity}) => {
  const mark = Math.round(Math.min(box.w, box.h) * 0.56);
  return (
    <div style={{position: 'absolute', left: box.cx - box.w / 2, top: box.cy - box.h / 2, width: box.w, height: box.h, opacity}}>
      <Alarm strength={strength} radius={radius} />
      <div style={{position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', opacity: clamp01(strength * 1.6), transform: `scale(${(0.6 + 0.4 * clamp01(strength * 1.6)).toFixed(3)})`}}>
        <StatusMark type="fail" size={mark} color={theme.fail} />
      </div>
    </div>
  );
};

/** A lane's tape: a faint panel behind its cells, which glows while the lane is highlighted. */
export const ClassicLogTape: React.FC<LogTapeProps> = ({rect, radius, color, glowColor, lit}) => (
  <div
    style={{
      position: 'absolute',
      left: rect.x,
      top: rect.y,
      width: rect.width,
      height: rect.height,
      borderRadius: radius,
      background: hexToRgba(theme.panel, 0.62),
      border: `2px solid ${lit > 0.02 ? hexToRgba(glowColor, 0.3 + 0.7 * lit) : hexToRgba(color, 0.24)}`,
      boxShadow: lit > 0.02 ? `0 0 ${(44 * lit).toFixed(1)}px ${hexToRgba(glowColor, 0.42 * lit)}, inset 0 0 ${(26 * lit).toFixed(1)}px ${hexToRgba(glowColor, 0.16 * lit)}` : undefined,
    }}
  />
);

/** The commit marker: a glowing green line and a green pill above it that swells as the marker arrives. */
export const ClassicCommitMarker: React.FC<CommitMarkerProps> = ({line, chip, text, fontSize, pulse, appear}) => (
  <div style={{position: 'absolute', inset: 0, opacity: appear}}>
    <div
      style={{
        position: 'absolute',
        left: line.x,
        top: line.y,
        width: line.width,
        height: line.height,
        borderRadius: 3,
        background: theme.ok,
        boxShadow: `0 0 ${(14 + 26 * pulse).toFixed(1)}px ${hexToRgba(theme.ok, 0.55 + 0.4 * pulse)}`,
      }}
    />
    <div
      style={{
        position: 'absolute',
        left: chip.x,
        top: chip.y,
        width: chip.width,
        height: chip.height,
        borderRadius: 999,
        background: theme.ok,
        color: theme.onColor,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        fontFamily: theme.fontMono,
        fontWeight: 700,
        fontSize,
        lineHeight: 1,
        boxShadow: `0 6px 18px ${hexToRgba(theme.ok, 0.4)}`,
        transform: `scale(${(1 + 0.08 * pulse).toFixed(3)})`,
      }}
    >
      {text}
    </div>
  </div>
);

/** A reader's pointer: a filled caret and a chip in its colour, growing from the caret's tip as it comes and pings. */
export const ClassicReadPointer: React.FC<ReadPointerProps> = ({tip, caret, chip, text, fontSize, color, appear, pulse, opacity}) => (
  <div
    style={{
      position: 'absolute',
      left: 0,
      top: tip.y,
      width: WIDTH,
      height: caret + chip.h,
      opacity,
      transform: `scale(${(0.6 + 0.4 * appear + 0.08 * pulse).toFixed(4)})`,
      transformOrigin: `${tip.x.toFixed(1)}px 0px`,
    }}
  >
    <svg width={caret * 2} height={caret} viewBox={`0 0 ${caret * 2} ${caret}`} style={{position: 'absolute', left: tip.x - caret, top: 0, display: 'block'}}>
      <path d={`M ${caret} 0 L ${caret * 2} ${caret} L 0 ${caret} Z`} fill={color} />
    </svg>
    <div
      style={{
        position: 'absolute',
        left: chip.cx - chip.w / 2,
        top: caret - 1,
        width: chip.w,
        height: chip.h,
        borderRadius: 10,
        background: color,
        color: theme.onColor,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        fontFamily: theme.fontMono,
        fontWeight: 700,
        fontSize,
        lineHeight: 1,
        boxShadow: `0 6px 16px ${hexToRgba(color, 0.25 + 0.3 * pulse)}`,
      }}
    >
      {text}
    </div>
  </div>
);

/**
 * The name on a lane's block without an icon. A lane that is down is crossed out, corner to corner, behind its
 * name: the block may sit on the very edge of the stage, so a cross cannot hang off a corner the way a badge would.
 * A soft halo keeps the letters apart from the strokes of the cross they stand on.
 */
export const ClassicLaneName: React.FC<LaneNameProps> = ({w, h, failed, children}) => {
  const inset = Math.min(20, h * 0.2);
  return (
    <>
      {failed > 0.02 ? (
        <svg
          width={w}
          height={h}
          viewBox={`0 0 ${w} ${h}`}
          style={{position: 'absolute', left: '50%', top: '50%', marginLeft: -w / 2, marginTop: -h / 2, opacity: 0.8 * failed, transform: `scale(${(0.5 + 0.5 * failed).toFixed(3)})`}}
        >
          <path d={`M ${inset} ${inset} L ${w - inset} ${h - inset} M ${w - inset} ${inset} L ${inset} ${h - inset}`} fill="none" stroke={theme.fail} strokeWidth={6} strokeLinecap="round" />
        </svg>
      ) : null}
      <div style={{position: 'relative', textShadow: failed > 0.02 ? `0 0 4px ${theme.panel}, 0 0 8px ${theme.panel}, 0 0 12px ${theme.panel}` : undefined}}>{children}</div>
    </>
  );
};
