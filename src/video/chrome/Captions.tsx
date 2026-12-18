import React from 'react';
import {useCurrentFrame} from 'remotion';
import {LANGUAGE_INFO} from '../../core/languages';
import {clamp01, pop} from '../kit/anim';
import {hexToRgba, theme} from '../theme';
import type {CaptionsProps} from '../design/types';

/**
 * Optional word-by-word subtitles in the spoken language. Off unless the brand
 * sets `burnCaptions`; the default is to leave the diagram clear and publish a
 * real caption track instead.
 */
export const Captions: React.FC<CaptionsProps> = ({pages, language, accent, box: CAPTIONS, backing}) => {
  const frame = useCurrentFrame();
  const page = pages.find((p) => frame >= p.from && frame < p.to);
  const desk = backing ? (
    <div
      style={{
        position: 'absolute',
        left: backing.x,
        top: backing.y,
        width: backing.width,
        height: backing.height,
        boxSizing: 'border-box',
        borderRadius: theme.captionDesk.radius,
        border: `2px solid ${theme.captionDesk.edge}`,
        background: hexToRgba(theme.captionDesk.fill, theme.captionDesk.opacity),
        boxShadow: `0 -6px 18px rgba(${theme.captionDesk.shadowRgb}, ${theme.captionDesk.shadow})`,
      }}
    />
  ) : null;
  if (!page) return desk;
  const appear = pop(frame, page.from);
  return (
    <>
      {desk}
      <div
        style={{
          position: 'absolute',
          left: CAPTIONS.x,
          top: CAPTIONS.y,
          width: CAPTIONS.width,
          height: CAPTIONS.height,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <div
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            justifyContent: 'center',
            columnGap: 18,
            padding: '10px 26px',
            borderRadius: 22,
            background: hexToRgba(theme.chip, 0.82),
            transform: `scale(${(0.92 + 0.08 * clamp01(appear)).toFixed(3)})`,
            fontFamily: LANGUAGE_INFO[language].fontFamily,
            fontWeight: 800,
            fontSize: 62,
            lineHeight: 1.25,
          }}
        >
          {page.words.map((word, index) => {
            const active = frame >= word.from && frame < word.to;
            const spoken = frame >= word.to;
            return (
              <span
                key={index}
                style={{
                  color: active ? accent : spoken ? theme.text : hexToRgba(theme.text, 0.55),
                }}
              >
                {word.text.replace(/[.,;:।]+$/u, '')}
              </span>
            );
          })}
        </div>
      </div>
    </>
  );
};
