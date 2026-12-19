import React from 'react';
import type {NodeKind} from '../../../core/storyboard';
import {design} from '../../design';
import {clamp01} from '../../kit/anim';
import type {Box} from '../../kit/geometry';
import {NodeCard, cardText, labelFace, labelSetting, type TextPlace} from '../../kit/NodeCard';
import {CARD, cardSwell, fitCardText} from '../../kit/card';
import {seedOf} from '../../kit/seed';
import type {Fitted} from '../../kit/text';
import {theme} from '../../theme';

export type LaneLabelProps = {
  box: Box;
  /** The lane's id: what a design draws this block from, so it keeps its drawing whatever its label. */
  id?: string;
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
  /** The frame of the whole video the block is drawn at (`CardShellProps.clock`). */
  clock?: number;
};

/**
 * How the block of a lane without an icon, `w` x `h`, sets its name: fitted as the log layout measured it, in the
 * look's label face, its lines centred in the block. `place` is where they stand and the boxes their ink reaches
 * (`cardText`, as NodeCard works them out for a card): what the design's shell is handed as `text`.
 */
export function laneText(w: number, h: number, label: string, labelMax: number): {fitted: Fitted; setting: ReturnType<typeof labelSetting>; place: TextPlace} {
  const fitted = fitCardText(label, w, undefined, {labelMax}).label;
  const setting = labelSetting(fitted.lines, fitted.fontSize);
  const place = cardText({w, h, icon: 0, lines: fitted.lines, fitted: fitted.fontSize, drawn: setting.fontSize, face: labelFace(setting.fontFamily), subSize: 0});
  return {fitted, setting, place};
}

/**
 * The block at the left end of a lane. A lane with a kind is an ordinary
 * NodeCard, so it looks exactly like the same box in a diagram scene; a lane
 * without one gets the same panel with only its label.
 */
export const LaneLabel: React.FC<LaneLabelProps> = ({box, id, scale, kind, label, labelMax, color, appear, failed, shake, glow, glowColor, pulse, clock}) => {
  if (kind !== null) {
    return (
      <NodeCard box={box} id={id} scale={scale} kind={kind} label={label} labelMax={labelMax} color={color} appear={appear} failed={failed} shake={shake} glow={glow} glowColor={glowColor} pulse={pulse} {...(clock !== undefined ? {clock} : {})} />
    );
  }
  if (appear <= 0.001) return null;

  // Same numbers and the same shell as NodeCard, so the two kinds of block are indistinguishable apart from the icon.
  const drawing = design();
  const energy = clamp01(glow + pulse);
  const coming = drawing.entrance(appear);
  const ink = drawing.cardInk({color, failed, energy});
  // The label alone, centred in the block.
  const {fitted, setting, place} = laneText(box.w, box.h, label, labelMax);
  return (
    <div
      style={{
        position: 'absolute',
        left: box.cx - box.w / 2,
        top: box.cy - box.h / 2,
        width: box.w,
        height: box.h,
        opacity: coming.opacity,
        transform: `translate(${(shake * 9).toFixed(2)}px, ${coming.rise.toFixed(2)}px)${coming.rotate ? ` rotate(${coming.rotate.toFixed(2)}deg)` : ''} scale(${(coming.scale * cardSwell({glow, pulse})).toFixed(4)})`,
      }}
    >
      <drawing.CardShell
        w={box.w}
        h={box.h}
        scale={scale}
        color={color}
        glowColor={glowColor}
        glow={glow}
        pulse={pulse}
        changed={0}
        energy={energy}
        failed={failed}
        dim={0}
        appear={appear}
        clip={coming.clip}
        seed={seedOf(id ?? label)}
        text={place}
      >
        <div
          style={{
            position: 'absolute',
            inset: 0,
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            ...setting,
            lineHeight: setting.fontSize === fitted.fontSize ? CARD.lineHeight : `${(fitted.fontSize * CARD.lineHeight).toFixed(2)}px`,
            // A lane that is down is crossed out, so its name keeps its colour and stays readable.
            color: failed > 0.5 ? theme.text : ink.label,
            textAlign: 'center',
            whiteSpace: 'nowrap',
          }}
        >
          {/* A lane that is down is crossed out behind its name, as the design does it. */}
          <drawing.LaneName w={box.w} h={box.h} failed={failed} seed={seedOf(`${id ?? label} name`)}>
            {fitted.lines.map((line, index) => (
              <div key={index}>{line}</div>
            ))}
          </drawing.LaneName>
        </div>
      </drawing.CardShell>
    </div>
  );
};
