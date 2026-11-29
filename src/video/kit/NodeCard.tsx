import React from 'react';
import type {NodeKind} from '../../core/storyboard';
import {TYPE, borderStrength, cardFill, hexToRgba, shadowColor, theme} from '../theme';
import {clamp01} from './anim';
import {entrance} from './entrance';
import type {Box} from './geometry';
import {KindIcon, StatusMark} from './icons';
import {BADGE, CARD, MARK, fitCardText, cardIconSize} from './card';

export type NodeCardProps = {
  box: Box;
  /** Size of the icon relative to a full-size card. Text sizes are fitted to the box instead. */
  scale: number;
  kind: NodeKind;
  label: string;
  sub?: string;
  /** Largest size for the label; a layout passes the same value to every card it draws together. */
  labelMax?: number;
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
  /** Centre of the mark, measured from the card's top left corner. Defaults to just outside the bottom left corner. */
  markAt?: {x: number; y: number};
};

/** Size of the rows of data under a card. */
export const ROW_SIZE = TYPE.small;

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
  labelMax,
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
  markAt,
}) => {
  if (appear <= 0.001) return null;

  const ring = glowColor ?? color;
  const energy = clamp01(glow + pulse + changed);
  const down = failed > 0.5;
  const borderColor = down ? hexToRgba(theme.fail, 0.9) : hexToRgba(color, borderStrength(energy));
  const {label: fitted, subSize, height: textHeight} = fitCardText(label, box.w, sub, {labelMax, height: box.h});
  const iconSize = cardIconSize(box.h, textHeight, scale);
  const coming = entrance(appear);
  const transformScale = coming.scale * (1 + 0.05 * pulse + 0.035 * glow + 0.06 * changed);
  const faded = 1 - 0.72 * dim;

  return (
    <div
      style={{
        position: 'absolute',
        left: box.cx - box.w / 2,
        top: box.cy - box.h / 2,
        width: box.w,
        height: box.h,
        opacity: coming.opacity,
        transform: `translate(${(shake * 9).toFixed(2)}px, ${coming.rise.toFixed(2)}px) scale(${transformScale.toFixed(4)})`,
      }}
    >
      <div
        style={{
          position: 'absolute',
          inset: 0,
          opacity: faded,
          clipPath: coming.clip,
          borderRadius: theme.card.radius * Math.max(scale, 0.75),
          background: cardFill(),
          border: `${theme.card.border}px solid ${borderColor}`,
          boxShadow: [
            `0 14px 36px ${shadowColor(0.55)}`,
            `0 0 ${18 + 46 * energy}px ${hexToRgba(down ? theme.fail : ring, (0.14 + 0.5 * energy) * theme.glow)}`,
            `inset 0 1px 0 ${theme.cardSheen}`,
          ].join(', '),
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          gap: 4,
        }}
      >
        {iconSize > 0 ? (
          <div style={{opacity: 1 - 0.65 * failed, filter: down ? 'grayscale(1)' : undefined}}>
            <KindIcon kind={kind} size={iconSize} color={color} strokeWidth={3} />
          </div>
        ) : null}
        <div
          style={{
            fontFamily: theme.fontLatin,
            fontWeight: 700,
            fontSize: fitted.fontSize,
            lineHeight: CARD.lineHeight,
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
          <div style={{fontFamily: theme.fontMono, fontWeight: 500, fontSize: subSize, lineHeight: CARD.subLineHeight, color: theme.textDim, whiteSpace: 'nowrap'}}>
            {sub}
          </div>
        ) : null}
      </div>

      {failed > 0.02 && iconSize > 0 ? (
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

      {badge && badge.appear > 0.01 ? (
        <div
          style={{
            position: 'absolute',
            right: -BADGE.overhangX,
            top: -BADGE.overhangY,
            padding: `${BADGE.padY}px ${BADGE.padX}px`,
            borderRadius: 999,
            background: badge.color,
            color: theme.onColor,
            fontFamily: theme.fontMono,
            fontWeight: 700,
            fontSize: BADGE.fontSize,
            lineHeight: BADGE.lineHeight,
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
        <div style={{position: 'absolute', left: 0, right: 0, top: box.h + 8, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 4, opacity: faded}}>
          {rows.map((row, index) => (
            <div
              key={index}
              style={{
                padding: '2px 12px',
                borderRadius: 10,
                background: hexToRgba(theme.chip, 0.94),
                border: `2px solid ${hexToRgba(color, 0.6)}`,
                color: theme.text,
                fontFamily: theme.fontMono,
                fontWeight: 500,
                fontSize: ROW_SIZE,
                lineHeight: 1.25,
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

      {/* Drawn last: for the second it is up, a mark may cover the end of a row of data, never the other way round. */}
      {mark && mark.strength > 0.02 ? (
        <div
          style={{
            position: 'absolute',
            left: (markAt?.x ?? -MARK.out) - MARK.size / 2,
            top: (markAt?.y ?? box.h + MARK.out) - MARK.size / 2,
            width: MARK.size,
            height: MARK.size,
            borderRadius: '50%',
            background: theme.chip,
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
    </div>
  );
};
