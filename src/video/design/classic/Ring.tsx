import React from 'react';
import {clamp01} from '../../kit/anim';
import {keySwell, mixHex} from '../../scenes/ring/state';
import {TYPE, hexToRgba, shadowColor, theme} from '../../theme';
import type {KeyLabelProps, TallyProps} from '../types';

/**
 * The label of a key on the ring as the first design draws it: a chip tinted with the key's colour and bordered in
 * it, which lights up, glows and swells for a moment when the key flashes.
 */
export const ClassicKeyLabel: React.FC<KeyLabelProps> = ({box, text, color, ringColor, energy, flash, appear, opacity, fontSize}) => (
  <div
    style={{
      position: 'absolute',
      left: box.cx - box.w / 2,
      top: box.cy - box.h / 2,
      width: box.w,
      height: box.h,
      boxSizing: 'border-box',
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: 14,
      background: mixHex(theme.chip, color, 0.14 + 0.1 * energy),
      border: `2.5px solid ${hexToRgba(energy > 0.02 ? ringColor : color, 0.8 + 0.2 * energy)}`,
      color,
      fontFamily: theme.fontMono,
      fontWeight: 700,
      fontSize,
      lineHeight: 1,
      whiteSpace: 'nowrap',
      boxShadow: `0 6px 18px ${shadowColor(0.5)}, 0 0 ${10 + 26 * energy}px ${hexToRgba(ringColor, (0.12 + 0.55 * energy) * theme.glow)}`,
      opacity,
      transform: `scale(${((0.6 + 0.4 * appear) * keySwell({flash, glow: 0})).toFixed(4)})`,
    }}
  >
    {text}
  </div>
);

/** "1 / 6 keys moved" in the middle of the ring: the count in the technical font, popping in. */
export const ClassicTally: React.FC<TallyProps> = ({box, moved, total, color, appear}) => (
  <div
    style={{
      position: 'absolute',
      left: box.cx,
      top: box.cy,
      transform: `translate(-50%, -50%) scale(${(0.8 + 0.2 * appear).toFixed(3)})`,
      opacity: clamp01(appear),
      display: 'flex',
      flexDirection: 'column',
      alignItems: 'center',
      gap: 6,
      whiteSpace: 'nowrap',
    }}
  >
    <div style={{fontFamily: theme.fontMono, fontWeight: 700, fontSize: 62, lineHeight: 1, color: theme.textDim}}>
      <span style={{color}}>{moved}</span>
      <span style={{fontSize: 42}}> / {total}</span>
    </div>
    <div style={{fontFamily: theme.fontLatin, fontWeight: 600, fontSize: TYPE.small + 2, lineHeight: 1.1, color: theme.textDim, letterSpacing: 0.4}}>
      {moved === 1 ? 'key moved' : 'keys moved'}
    </div>
  </div>
);
