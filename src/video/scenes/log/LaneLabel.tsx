import React from 'react';
import type {NodeKind} from '../../../core/storyboard';
import {clamp01} from '../../kit/anim';
import type {Box} from '../../kit/geometry';
import {NodeCard} from '../../kit/NodeCard';
import {CARD, fitCardText} from '../../kit/card';
import {hexToRgba, theme} from '../../theme';

export type LaneLabelProps = {
  box: Box;
  scale: number;
  /** Null draws the block without an icon. */
  kind: NodeKind | null;
  label: string;
  /** Largest size for the label, shared by every lane of the scene. */
  labelMax: number;
  color: string;
  appear: number;
  failed: number;
  shake: number;
  glow: number;
  glowColor: string;
  pulse: number;
};

/**
 * The block at the left end of a lane. A lane with a kind is an ordinary
 * NodeCard, so it looks exactly like the same box in a diagram scene; a lane
 * without one gets the same panel with only its label.
 */
export const LaneLabel: React.FC<LaneLabelProps> = ({box, scale, kind, label, labelMax, color, appear, failed, shake, glow, glowColor, pulse}) => {
  if (kind !== null) {
    return (
      <NodeCard box={box} scale={scale} kind={kind} label={label} labelMax={labelMax} color={color} appear={appear} failed={failed} shake={shake} glow={glow} glowColor={glowColor} pulse={pulse} />
    );
  }
  if (appear <= 0.001) return null;

  // Same numbers as NodeCard, so the two kinds of block are indistinguishable apart from the icon.
  const energy = clamp01(glow + pulse);
  const down = failed > 0.5;
  const fitted = fitCardText(label, box.w, undefined, {labelMax}).label;
  // The block may sit on the very edge of the stage, so a cross cannot hang off a corner the way a badge
  // would. The whole block is crossed out instead, corner to corner, behind the label.
  const inset = Math.min(20, box.h * 0.2);
  return (
    <div
      style={{
        position: 'absolute',
        left: box.cx - box.w / 2,
        top: box.cy - box.h / 2,
        width: box.w,
        height: box.h,
        opacity: clamp01(appear),
        transform: `translateX(${(shake * 9).toFixed(2)}px) scale(${((0.55 + 0.45 * appear) * (1 + 0.05 * pulse + 0.035 * glow)).toFixed(4)})`,
      }}
    >
      <div
        style={{
          position: 'absolute',
          inset: 0,
          borderRadius: 28 * Math.max(scale, 0.75),
          background: `linear-gradient(165deg, ${theme.panelTop} 0%, ${theme.panel} 100%)`,
          border: `3.5px solid ${down ? hexToRgba(theme.fail, 0.9) : hexToRgba(color, 0.55 + 0.45 * energy)}`,
          boxShadow: [
            '0 14px 36px rgba(0, 0, 0, 0.55)',
            `0 0 ${18 + 46 * energy}px ${hexToRgba(down ? theme.fail : glowColor, 0.14 + 0.5 * energy)}`,
            'inset 0 1px 0 rgba(255, 255, 255, 0.06)',
          ].join(', '),
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          fontFamily: theme.fontLatin,
          fontWeight: 700,
          fontSize: fitted.fontSize,
          lineHeight: CARD.lineHeight,
          color: theme.text,
          textAlign: 'center',
          whiteSpace: 'nowrap',
        }}
      >
        {failed > 0.02 ? (
          <svg
            width={box.w}
            height={box.h}
            viewBox={`0 0 ${box.w} ${box.h}`}
            style={{position: 'absolute', left: -3.5, top: -3.5, opacity: 0.8 * failed, transform: `scale(${(0.5 + 0.5 * failed).toFixed(3)})`}}
          >
            <path
              d={`M ${inset} ${inset} L ${box.w - inset} ${box.h - inset} M ${box.w - inset} ${inset} L ${inset} ${box.h - inset}`}
              fill="none"
              stroke={theme.fail}
              strokeWidth={6}
              strokeLinecap="round"
            />
          </svg>
        ) : null}
        {/* The shadow keeps the letters apart from the strokes of the cross they stand on. */}
        <div style={{position: 'relative', textShadow: failed > 0.02 ? `0 0 4px ${theme.panel}, 0 0 8px ${theme.panel}, 0 0 12px ${theme.panel}` : undefined}}>
          {fitted.lines.map((line, index) => (
            <div key={index}>{line}</div>
          ))}
        </div>
      </div>
    </div>
  );
};
