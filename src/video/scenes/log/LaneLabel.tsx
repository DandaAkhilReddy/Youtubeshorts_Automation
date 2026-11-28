import React from 'react';
import type {NodeKind} from '../../../core/storyboard';
import {clamp01} from '../../kit/anim';
import type {Box} from '../../kit/geometry';
import {StatusMark} from '../../kit/icons';
import {NodeCard} from '../../kit/NodeCard';
import {fitLabel} from '../../kit/text';
import {hexToRgba, theme} from '../../theme';

export type LaneLabelProps = {
  box: Box;
  scale: number;
  /** Null draws the block without an icon. */
  kind: NodeKind | null;
  label: string;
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
export const LaneLabel: React.FC<LaneLabelProps> = ({box, scale, kind, label, color, appear, failed, shake, glow, glowColor, pulse}) => {
  if (kind !== null) {
    return (
      <NodeCard box={box} scale={scale} kind={kind} label={label} color={color} appear={appear} failed={failed} shake={shake} glow={glow} glowColor={glowColor} pulse={pulse} />
    );
  }
  if (appear <= 0.001) return null;

  // Same numbers as NodeCard, so the two kinds of block are indistinguishable apart from the icon.
  const energy = clamp01(glow + pulse);
  const down = failed > 0.5;
  const fitted = fitLabel(label, box.w - 26, 42, 30);
  const markSize = 52;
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
          lineHeight: 1.08,
          color: down ? hexToRgba(theme.fail, 0.92) : theme.text,
          textAlign: 'center',
          whiteSpace: 'nowrap',
        }}
      >
        {fitted.lines.map((line, index) => (
          <div key={index}>{line}</div>
        ))}
      </div>

      {/* With no icon to cross out, the cross sits on the corner so the label stays readable. */}
      {failed > 0.02 ? (
        <div
          style={{
            position: 'absolute',
            left: -markSize * 0.3,
            top: -markSize * 0.3,
            width: markSize,
            height: markSize,
            borderRadius: '50%',
            background: theme.bg,
            border: `3.5px solid ${theme.fail}`,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            opacity: failed,
            transform: `scale(${(0.5 + 0.5 * failed).toFixed(3)})`,
          }}
        >
          <StatusMark type="fail" size={30} color={theme.fail} />
        </div>
      ) : null}
    </div>
  );
};
