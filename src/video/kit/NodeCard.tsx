import React from 'react';
import type {NodeKind} from '../../core/storyboard';
import {hexToRgba, theme} from '../theme';
import {clamp01} from './anim';
import type {Box} from './geometry';
import {KindIcon, StatusMark} from './icons';
import {fitFontSize, fitLabel} from './text';

export type NodeCardProps = {
  box: Box;
  /** Size of the icon relative to a full-size card. Text sizes are fitted to the box instead. */
  scale: number;
  kind: NodeKind;
  label: string;
  sub?: string;
  color: string;
  /** 0 = absent, 1 = fully in (may overshoot a little while popping). */
  appear: number;
  failed?: number;
  shake?: number;
  glow?: number;
  glowColor?: string;
  dim?: number;
  pulse?: number;
  changed?: number;
  badge?: {text: string; color: string; appear: number} | null;
  rows?: Array<{text: string; appear: number}>;
  mark?: {type: 'ok' | 'fail'; strength: number} | null;
};

/** Text on a diagram has to be readable on a phone held at arm's length. */
const LABEL_MAX = 42;
const LABEL_MIN = 30;
const SUB_MAX = 27;
const SUB_MIN = 21;
const BADGE_SIZE = 26;
const ROW_SIZE = 24;
/** Horizontal room the border and padding take out of a card. */
const INSET = 26;
/** Vertical room the border, padding and gaps take out of a card. */
const CHROME = 34;
const ICON_MAX = 86;
const ICON_MIN = 40;
const LINE_HEIGHT = 1.08;

type CardText = {label: ReturnType<typeof fitLabel>; subSize: number; height: number};

/** How a card of this width lays out its label and optional second line. */
function fitCardText(label: string, width: number, sub?: string): CardText {
  const inner = width - INSET;
  const fitted = fitLabel(label, inner, LABEL_MAX, LABEL_MIN);
  const subSize = sub ? Math.max(SUB_MIN, fitFontSize(sub, inner, SUB_MAX, 'mono')) : 0;
  return {label: fitted, subSize, height: fitted.lines.length * fitted.fontSize * LINE_HEIGHT + (sub ? subSize * 1.2 : 0)};
}

/**
 * The smallest height at which a card of this width shows its text and a
 * full-size icon. Layouts that place cards themselves use it so a wrapped label
 * never squeezes the icon.
 */
export function cardMinHeight(label: string, width: number, scale: number, sub?: string): number {
  return Math.ceil(fitCardText(label, width, sub).height + Math.max(ICON_MIN, ICON_MAX * scale) + CHROME);
}

/**
 * One box in a diagram: icon, label, optional second line, with every state a
 * storyboard can put it in (highlighted, dimmed, failed, badged, holding data).
 * Used by every scene type so boxes look the same everywhere.
 */
export const NodeCard: React.FC<NodeCardProps> = ({
  box,
  scale,
  kind,
  label,
  sub,
  color,
  appear,
  failed = 0,
  shake = 0,
  glow = 0,
  glowColor,
  dim = 0,
  pulse = 0,
  changed = 0,
  badge = null,
  rows = [],
  mark = null,
}) => {
  if (appear <= 0.001) return null;

  const ring = glowColor ?? color;
  const energy = clamp01(glow + pulse + changed);
  const down = failed > 0.5;
  const borderColor = down ? hexToRgba(theme.fail, 0.9) : hexToRgba(color, 0.55 + 0.45 * energy);
  const {label: fitted, subSize, height: textHeight} = fitCardText(label, box.w, sub);
  // The icon gives way when the text needs the room.
  const iconSize = Math.round(Math.max(ICON_MIN, Math.min(ICON_MAX * scale, box.h - textHeight - CHROME)));
  const transformScale = (0.55 + 0.45 * appear) * (1 + 0.05 * pulse + 0.035 * glow + 0.06 * changed);
  const faded = 1 - 0.72 * dim;

  return (
    <div
      style={{
        position: 'absolute',
        left: box.cx - box.w / 2,
        top: box.cy - box.h / 2,
        width: box.w,
        height: box.h,
        opacity: clamp01(appear),
        transform: `translateX(${(shake * 9).toFixed(2)}px) scale(${transformScale.toFixed(4)})`,
      }}
    >
      <div
        style={{
          position: 'absolute',
          inset: 0,
          opacity: faded,
          borderRadius: 28 * Math.max(scale, 0.75),
          background: `linear-gradient(165deg, ${theme.panelTop} 0%, ${theme.panel} 100%)`,
          border: `3.5px solid ${borderColor}`,
          boxShadow: [
            '0 14px 36px rgba(0, 0, 0, 0.55)',
            `0 0 ${18 + 46 * energy}px ${hexToRgba(down ? theme.fail : ring, 0.14 + 0.5 * energy)}`,
            'inset 0 1px 0 rgba(255, 255, 255, 0.06)',
          ].join(', '),
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          gap: 4,
        }}
      >
        <div style={{opacity: 1 - 0.65 * failed, filter: down ? 'grayscale(1)' : undefined}}>
          <KindIcon kind={kind} size={iconSize} color={color} strokeWidth={3} />
        </div>
        <div
          style={{
            fontFamily: theme.fontLatin,
            fontWeight: 700,
            fontSize: fitted.fontSize,
            lineHeight: LINE_HEIGHT,
            color: down ? hexToRgba(theme.fail, 0.92) : theme.text,
            textAlign: 'center',
            whiteSpace: 'nowrap',
          }}
        >
          {fitted.lines.map((line, index) => (
            <div key={index}>{line}</div>
          ))}
        </div>
        {sub ? (
          <div style={{fontFamily: theme.fontMono, fontWeight: 500, fontSize: subSize, lineHeight: 1.2, color: theme.textDim, whiteSpace: 'nowrap'}}>
            {sub}
          </div>
        ) : null}
      </div>

      {failed > 0.02 ? (
        <div
          style={{
            position: 'absolute',
            left: '50%',
            top: 12 + iconSize / 2,
            transform: `translate(-50%, -50%) scale(${(0.5 + 0.5 * failed).toFixed(3)})`,
            opacity: failed * faded,
          }}
        >
          <StatusMark type="fail" size={Math.round(iconSize * 1.15)} color={theme.fail} />
        </div>
      ) : null}

      {mark && mark.strength > 0.02 ? (
        <div
          style={{
            position: 'absolute',
            left: '50%',
            bottom: -30,
            width: 60,
            height: 60,
            marginLeft: -30,
            borderRadius: '50%',
            background: theme.bg,
            border: `3.5px solid ${mark.type === 'ok' ? theme.ok : theme.fail}`,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            opacity: clamp01(mark.strength * 1.6),
            transform: `scale(${(0.6 + 0.5 * clamp01(mark.strength * 1.6)).toFixed(3)})`,
          }}
        >
          <StatusMark type={mark.type} size={34} color={mark.type === 'ok' ? theme.ok : theme.fail} />
        </div>
      ) : null}

      {badge && badge.appear > 0.01 ? (
        <div
          style={{
            position: 'absolute',
            right: -12,
            top: -22,
            padding: '4px 14px',
            borderRadius: 999,
            background: badge.color,
            color: '#07101F',
            fontFamily: theme.fontMono,
            fontWeight: 700,
            fontSize: BADGE_SIZE,
            lineHeight: 1.2,
            whiteSpace: 'nowrap',
            boxShadow: `0 6px 18px ${hexToRgba(badge.color, 0.45)}`,
            // A badge stays legible even when its node is dimmed: it is usually why the node was dimmed.
            opacity: 0.55 + 0.45 * faded,
            transform: `scale(${badge.appear.toFixed(3)})`,
            transformOrigin: '80% 80%',
          }}
        >
          {badge.text}
        </div>
      ) : null}

      {rows.length > 0 ? (
        <div style={{position: 'absolute', left: 0, right: 0, top: box.h + 8, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 5, opacity: faded}}>
          {rows.map((row, index) => (
            <div
              key={index}
              style={{
                padding: '2px 12px',
                borderRadius: 10,
                background: hexToRgba(theme.bg, 0.94),
                border: `2px solid ${hexToRgba(color, 0.6)}`,
                color: theme.text,
                fontFamily: theme.fontMono,
                fontWeight: 500,
                fontSize: ROW_SIZE,
                lineHeight: 1.3,
                whiteSpace: 'nowrap',
                opacity: clamp01(row.appear),
                transform: `scale(${(0.7 + 0.3 * row.appear).toFixed(3)})`,
              }}
            >
              {row.text}
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
};
