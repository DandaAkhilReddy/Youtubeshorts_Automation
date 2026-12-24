import React from 'react';
import {ArtIcon, KindIcon} from '../../kit/icons';
import {borderStrength, cardFill, hexToRgba, shadowColor, theme} from '../../theme';
import type {CardIconProps, CardInk, CardShellProps} from '../types';

/**
 * The box of the first design: a rounded panel with a border in the box's own
 * colour, a soft shadow under it and a glow that grows with whatever is
 * happening to it.
 */
export const ClassicShell: React.FC<CardShellProps> = ({scale, color, glowColor, energy, failed, dim, clip, children}) => {
  const down = failed > 0.5;
  return (
    <div
      style={{
        position: 'absolute',
        inset: 0,
        opacity: 1 - 0.72 * dim,
        clipPath: clip,
        borderRadius: theme.card.radius * Math.max(scale, 0.75),
        background: cardFill(),
        border: `${theme.card.border}px solid ${down ? hexToRgba(theme.fail, 0.9) : hexToRgba(color, borderStrength(energy))}`,
        boxShadow: [
          `0 14px 36px ${shadowColor(0.55)}`,
          `0 0 ${18 + 46 * energy}px ${hexToRgba(down ? theme.fail : glowColor, (0.14 + 0.5 * energy) * theme.glow)}`,
          `inset 0 1px 0 ${theme.cardSheen}`,
        ].join(', '),
      }}
    >
      {children}
    </div>
  );
};

export const ClassicIcon: React.FC<CardIconProps> = ({kind, art, size, color}) =>
  art ? <ArtIcon art={art} size={size} color={color} strokeWidth={3} /> : <KindIcon kind={kind} size={size} color={color} strokeWidth={3} />;

/** Light text on the panel, the icon in the box's colour; the label of a box that is down turns red. */
export const classicInk = ({color, failed}: {color: string; failed: number; energy: number}): CardInk => ({
  label: failed > 0.5 ? hexToRgba(theme.fail, 0.92) : theme.text,
  sub: theme.textDim,
  icon: color,
});
