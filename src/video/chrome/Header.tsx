import React from 'react';
import {useCurrentFrame} from 'remotion';
import {TOTAL_FRAMES} from '../../core/constants';
import {easeOut, ramp, settle} from '../kit/anim';
import {HEADER, hexToRgba, theme} from '../theme';

export type HeaderProps = {
  seriesName: string;
  kicker: string | null;
  title: string;
  episode: number | null;
  accent: string;
};

/**
 * Series label, concept title and a progress line. The title opens large and
 * settles into place during the first second, so the very first frames say what
 * the video is about without a separate title card.
 */
export const Header: React.FC<HeaderProps> = ({seriesName, kicker, title, episode, accent}) => {
  const frame = useCurrentFrame();
  const intro = settle(frame, 2);
  const titleScale = 1.16 - 0.16 * intro;
  const progress = frame / (TOTAL_FRAMES - 1);
  const sweep = easeOut(ramp(frame, 4, 26));
  // Long titles shrink so they always fit on one line.
  const fontSize = Math.min(92, Math.floor((HEADER.width - 12) / Math.max(8, title.length) / 0.5));

  return (
    <div style={{position: 'absolute', left: HEADER.x, top: HEADER.y, width: HEADER.width, height: HEADER.height}}>
      <div style={{display: 'flex', alignItems: 'center', justifyContent: 'space-between', height: 44}}>
        <div
          style={{
            fontFamily: theme.fontMono,
            fontWeight: 700,
            fontSize: 27,
            letterSpacing: 3,
            color: accent,
            whiteSpace: 'nowrap',
          }}
        >
          {kicker ? `${seriesName}  /  ${kicker.toUpperCase()}` : seriesName}
        </div>
        {episode !== null ? (
          <div
            style={{
              fontFamily: theme.fontMono,
              fontWeight: 700,
              fontSize: 25,
              color: theme.bg,
              background: accent,
              borderRadius: 999,
              padding: '5px 16px',
            }}
          >
            #{String(episode).padStart(3, '0')}
          </div>
        ) : null}
      </div>

      <div
        style={{
          marginTop: 14,
          fontFamily: theme.fontLatin,
          fontWeight: 800,
          fontSize,
          lineHeight: 1.05,
          color: theme.text,
          whiteSpace: 'nowrap',
          transform: `scale(${titleScale.toFixed(4)})`,
          transformOrigin: '0% 60%',
          textShadow: `0 0 ${Math.round(46 * (1 - intro))}px ${hexToRgba(accent, 0.75)}`,
        }}
      >
        {title}
      </div>

      <div style={{position: 'absolute', left: 0, right: 0, bottom: 0, height: 6, borderRadius: 3, background: hexToRgba('#94A3B8', 0.18)}}>
        <div
          style={{
            width: `${(progress * sweep * 100).toFixed(3)}%`,
            height: '100%',
            borderRadius: 3,
            background: `linear-gradient(90deg, ${hexToRgba(accent, 0.55)}, ${accent})`,
            boxShadow: `0 0 14px ${hexToRgba(accent, 0.7)}`,
          }}
        />
      </div>
    </div>
  );
};
