import React from 'react';
import {useCurrentFrame} from 'remotion';
import {TOTAL_FRAMES} from '../../core/constants';
import type {Language} from '../../core/languages';
import {easeOut, ramp, settle} from '../kit/anim';
import {HEADER, hexToRgba, theme} from '../theme';
import {HEADER_TEXT, badgeText, fitSeriesLabel, fitTitle, seriesLabel} from './headerLayout';
import type {HeaderSection} from './sections';

export type HeaderProps = {
  seriesName: string;
  kicker: string | null;
  title: string;
  episode: number | null;
  accent: string;
  /** The channel's mark, written small in the header of every video; null for none. */
  watermark?: string | null;
  /** The language the video is spoken in, for a design that names it on the board; null for none. */
  language?: Language | null;
  /** The length of the video in frames, which the progress line runs over: a 59-second Short's unless given. */
  totalFrames?: number;
  /**
   * The parts of a video that has them (a 3-minute Short), each with what the header says while it is taught and
   * the frames it is taught in. A design that names the part being taught draws them; none, or an empty list, and
   * the header is that of a video without parts.
   */
  sections?: readonly HeaderSection[];
};

/**
 * Series label, concept title and a progress line. The title opens large and
 * settles into place during the first second, so the very first frames say what
 * the video is about without a separate title card.
 */
export const Header: React.FC<HeaderProps> = ({seriesName, kicker, title, episode, accent, watermark = null, totalFrames = TOTAL_FRAMES}) => {
  const frame = useCurrentFrame();
  const intro = settle(frame, 2);
  // Long titles shrink so they always fit on one line, and open only as large as the header has room for.
  const {fontSize, peak} = fitTitle(title);
  const titleScale = peak - (peak - 1) * intro;
  const progress = frame / (totalFrames - 1);
  const sweep = easeOut(ramp(frame, 4, 26));
  const label = seriesLabel(seriesName, kicker);
  const labelFit = fitSeriesLabel(label, episode);

  return (
    <div style={{position: 'absolute', left: HEADER.x, top: HEADER.y, width: HEADER.width, height: HEADER.height}}>
      <div style={{display: 'flex', alignItems: 'center', justifyContent: 'space-between', height: 44}}>
        <div
          style={{
            fontFamily: theme.fontMono,
            fontWeight: 700,
            fontSize: labelFit.fontSize,
            letterSpacing: labelFit.letterSpacing,
            color: accent,
            whiteSpace: 'pre',
          }}
        >
          {label}
        </div>
        {episode !== null ? (
          <div
            style={{
              fontFamily: theme.fontMono,
              fontWeight: 700,
              fontSize: HEADER_TEXT.BADGE_FONT,
              color: theme.onColor,
              background: accent,
              borderRadius: 999,
              padding: `5px ${HEADER_TEXT.BADGE_PAD_X}px`,
              whiteSpace: 'nowrap',
            }}
          >
            {badgeText(episode)}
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
          textShadow: `0 0 ${Math.round(46 * (1 - intro))}px ${hexToRgba(accent, 0.75 * theme.glow)}`,
        }}
      >
        {title}
      </div>

      <div style={{position: 'absolute', left: 0, right: 0, bottom: 0, height: 6, borderRadius: 3, background: hexToRgba(theme.neutral, 0.18)}}>
        <div
          style={{
            width: `${(progress * sweep * 100).toFixed(3)}%`,
            height: '100%',
            borderRadius: 3,
            background: `linear-gradient(90deg, ${hexToRgba(accent, 0.55)}, ${accent})`,
            boxShadow: `0 0 14px ${hexToRgba(accent, 0.7 * theme.glow)}`,
          }}
        />
      </div>
      {watermark ? (
        // The channel's mark sits just under the progress line, at its right end: above the stage, clear of the badge.
        <div style={{position: 'absolute', right: 0, top: HEADER.height + 8, fontFamily: theme.fontMono, fontWeight: 500, fontSize: 22, color: theme.textDim, whiteSpace: 'nowrap'}}>
          {watermark}
        </div>
      ) : null}
    </div>
  );
};
