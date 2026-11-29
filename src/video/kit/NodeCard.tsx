import React from 'react';
import type {NodeKind} from '../../core/storyboard';
import {design} from '../design';
import {dataRowBox} from '../scenes/diagram/layout';
import {theme} from '../theme';
import {clamp01} from './anim';
import type {Box} from './geometry';
import {StatusMark} from './icons';
import {CARD, MARK, badgeBox, cardIconSize, cardSwell, fitCardText, markSize} from './card';
import {seedOf} from './seed';
import {canDraw, textWidth} from './text';

export {ROW_SIZE} from './card';

export type NodeCardProps = {
  box: Box;
  /**
   * A name that stays with this box: its node, actor or lane id. A design that draws every box a little
   * differently draws it from this, so a box whose label changes keeps its outline. Without it, the label is used.
   */
  id?: string;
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
  /** Every row the box stores in the scene, shown yet or not: a design sets them all alike. Defaults to the rows shown. */
  storedTexts?: readonly string[];
  mark?: {type: 'ok' | 'fail'; strength: number} | null;
  /** Centre of the mark, measured from the card's top left corner. Defaults to just outside the bottom left corner. */
  markAt?: {x: number; y: number};
};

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

/** Space between the icon, the label and the second line of a card. */
const GAP = 4;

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
  id,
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
  storedTexts,
  mark = null,
  markAt,
}) => {
  if (appear <= 0.001) return null;

  const drawing = design();
  const energy = clamp01(glow + pulse + changed);
  const down = failed > 0.5;
  const seed = seedOf(id ?? label);
  const ink = drawing.cardInk({color, failed, energy});
  const {label: fitted, subSize, height: textHeight} = fitCardText(label, box.w, sub, {labelMax, height: box.h});
  const iconSize = cardIconSize(box.h, textHeight, scale);
  const coming = drawing.entrance(appear);
  const transformScale = coming.scale * cardSwell({glow, pulse, changed});
  const faded = 1 - 0.72 * dim;
  const setting = labelSetting(fitted.lines, fitted.fontSize);
  // The icon, the label and the second line stand in a column, centred in the box, `GAP` apart.
  const column = textHeight + (iconSize > 0 ? iconSize + GAP : 0) + (sub ? GAP : 0);
  const text = {top: (box.h - column) / 2, bottom: (box.h + column) / 2};
  // What hangs off the card is drawn in the card's own coordinates, where the layout measured it.
  const left = box.cx - box.w / 2;
  const top = box.cy - box.h / 2;
  const local = (b: Box): Box => ({...b, cx: b.cx - left, cy: b.cy - top});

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
        text={text}
      >
        <div style={{position: 'absolute', inset: 0, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: GAP}}>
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
        <drawing.Badge box={local(badgeBox(badge.text, box))} text={badge.text} color={badge.color} appear={badge.appear} dim={dim} seed={seedOf(`${id ?? label} ${badge.text}`)} />
      ) : null}

      {rows.length > 0 ? (
        <drawing.DataRows
          rows={rows.map((row, index) => ({...row, box: local(dataRowBox(box, row.text, index))}))}
          texts={storedTexts ?? rows.map((row) => row.text)}
          color={color}
          card={{w: box.w, h: box.h}}
          dim={dim}
          seed={seed}
        />
      ) : null}

      {/* Drawn last: for the second it is up, a mark may cover the end of a row of data, never the other way round. */}
      {mark && mark.strength > 0.02 ? (
        <drawing.Mark
          type={mark.type}
          strength={mark.strength}
          box={{cx: markAt?.x ?? -MARK.out, cy: markAt?.y ?? box.h + MARK.out, w: markSize(mark.strength), h: markSize(mark.strength)}}
          seed={seedOf(`${id ?? label} ${mark.type}`)}
        />
      ) : null}
    </div>
  );
};
