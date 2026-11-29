import React from 'react';
import type {NodeKind} from '../../core/storyboard';
import {design} from '../design';
import {TYPE, hexToRgba, theme} from '../theme';
import {clamp01} from './anim';
import {chipBorder, chipDrop, chipEdge, chipRadius} from './chip';
import type {Box} from './geometry';
import {StatusMark} from './icons';
import {BADGE, CARD, MARK, cardIconSize, cardSwell, fitCardText, markShown, markSize} from './card';
import {seedOf} from './seed';
import {canDraw, textWidth} from './text';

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
 * How a label that was fitted in the label font is set in the look's own label
 * face: at the largest size at which no line is wider than it was fitted to be,
 * so it still fits its box. A label the face cannot draw whole stays in the
 * label font.
 */
export function labelSetting(lines: readonly string[], fontSize: number): {fontFamily: string; fontWeight: number; fontSize: number} {
  const face = theme.labelFace;
  if (!face || !lines.every((line) => canDraw(line, face.metrics))) return {fontFamily: theme.fontLatin, fontWeight: 700, fontSize};
  const room = Math.min(face.max, ...lines.map((line) => textWidth(line, 1, 'latin') / Math.max(0.001, textWidth(line, 1, face.metrics))));
  return {fontFamily: face.family, fontWeight: face.weight, fontSize: fontSize * room};
}

/**
 * One box in a diagram: icon, label, optional second line, with every state a
 * storyboard can put it in (highlighted, dimmed, failed, badged, holding data).
 * Used by every scene type so boxes look the same everywhere.
 *
 * What is in the box and how large it is set is decided here, the same in every
 * design. The design of the look in use draws the box itself.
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

  const drawing = design();
  const energy = clamp01(glow + pulse + changed);
  const down = failed > 0.5;
  const seed = seedOf(label);
  const ink = drawing.cardInk({color, failed, energy});
  const {label: fitted, subSize, height: textHeight} = fitCardText(label, box.w, sub, {labelMax, height: box.h});
  const iconSize = cardIconSize(box.h, textHeight, scale);
  const coming = drawing.entrance(appear);
  const transformScale = coming.scale * cardSwell({glow, pulse, changed});
  const faded = 1 - 0.72 * dim;
  const setting = labelSetting(fitted.lines, fitted.fontSize);
  const drop = chipDrop();

  return (
    <div
      style={{
        position: 'absolute',
        left: box.cx - box.w / 2,
        top: box.cy - box.h / 2,
        width: box.w,
        height: box.h,
        opacity: coming.opacity,
        transform: `translate(${(shake * 9).toFixed(2)}px, ${coming.rise.toFixed(2)}px)${coming.rotate ? ` rotate(${coming.rotate.toFixed(2)}deg)` : ''} scale(${transformScale.toFixed(4)})`,
      }}
    >
      <drawing.CardShell
        w={box.w}
        h={box.h}
        scale={scale}
        color={color}
        glowColor={glowColor ?? color}
        glow={glow}
        pulse={pulse}
        changed={changed}
        energy={energy}
        failed={failed}
        dim={dim}
        appear={appear}
        clip={coming.clip}
        seed={seed}
      >
        <div style={{position: 'absolute', inset: 0, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 4}}>
          {iconSize > 0 ? (
            <div style={{opacity: 1 - 0.65 * failed, filter: down ? 'grayscale(1)' : undefined}}>
              <drawing.CardIcon kind={kind} size={iconSize} color={ink.icon} boxColor={color} seed={seed} />
            </div>
          ) : null}
          <div
            style={{
              ...setting,
              // The line keeps the height it was fitted with, whatever face and size the label is drawn in.
              lineHeight: setting.fontSize === fitted.fontSize ? CARD.lineHeight : `${(fitted.fontSize * CARD.lineHeight).toFixed(2)}px`,
              color: ink.label,
              textAlign: 'center',
              whiteSpace: 'nowrap',
            }}
          >
            {fitted.lines.map((line, index) => (
              <div key={index}>{line}</div>
            ))}
          </div>
          {sub ? (
            <div style={{fontFamily: theme.fontMono, fontWeight: 500, fontSize: subSize, lineHeight: CARD.subLineHeight, color: ink.sub, whiteSpace: 'nowrap'}}>
              {sub}
            </div>
          ) : null}
        </div>
      </drawing.CardShell>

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
            borderRadius: 999 * Math.min(1, theme.chips.round),
            background: badge.color,
            color: theme.onColor,
            fontFamily: theme.fontMono,
            fontWeight: 700,
            fontSize: BADGE.fontSize,
            lineHeight: BADGE.lineHeight,
            whiteSpace: 'nowrap',
            // An outline is drawn outside the badge, so that it stays the size the layout measured.
            outline: theme.chips.borderColor ? `${chipBorder(2.5)}px solid ${theme.chips.borderColor}` : undefined,
            boxShadow: drop ?? `0 6px 18px ${hexToRgba(badge.color, 0.45)}`,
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
                borderRadius: chipRadius(10),
                background: hexToRgba(theme.chip, 0.94),
                border: `${chipBorder(2)}px solid ${theme.chips.borderColor ?? hexToRgba(color, 0.6)}`,
                boxShadow: drop ?? undefined,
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
            border: `3.5px solid ${chipEdge(mark.type === 'ok' ? theme.ok : theme.fail)}`,
            boxShadow: drop ?? undefined,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            opacity: markShown(mark.strength),
            transform: `scale(${(markSize(mark.strength) / MARK.size).toFixed(3)})`,
          }}
        >
          <StatusMark type={mark.type} size={34} color={mark.type === 'ok' ? theme.ok : theme.fail} />
        </div>
      ) : null}
    </div>
  );
};
