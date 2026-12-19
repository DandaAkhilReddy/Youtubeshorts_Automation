import React from 'react';
import {fitFontSize} from '../kit/text';
import {FOOTER, theme} from '../theme';
import type {FooterProps} from '../design/types';

/** The largest the first design writes the footer. */
const SIZE = 26;

/** The first design's footer: the channel's second mark in small quiet text, centred in the footer line. */
export const Footer: React.FC<FooterProps> = ({text}) => {
  const fontSize = fitFontSize(text, FOOTER.width, SIZE, 'latin');
  return (
    <div
      style={{
        position: 'absolute',
        left: FOOTER.x,
        top: FOOTER.y,
        width: FOOTER.width,
        height: FOOTER.height,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        fontFamily: theme.fontLatin,
        fontWeight: 600,
        fontSize,
        color: theme.textDim,
        whiteSpace: 'nowrap',
      }}
    >
      {text}
    </div>
  );
};
