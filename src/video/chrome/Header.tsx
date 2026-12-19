import React from 'react';
import {useCurrentFrame} from 'remotion';
import {TOTAL_FRAMES} from '../../core/constants';
import type {Language} from '../../core/languages';
import {clamp01, easeOut, ramp, settle} from '../kit/anim';
import {HEADER, HEADER_MARK_ROW, hexToRgba, theme} from '../theme';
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
  /**
   * How far the header has left (chrome/headerExit.ts, `headerPresence`): 0, or left out, is the whole header; 1 is
   * the channel's mark alone, right-aligned in `HEADER_MARK_ROW`. Between, the rest fades and rises by the look's
   * `header.rise` while the mark goes up. A video that draws the cast hands it over once its hook is over.
   */
  leaving?: number;
};

/** The part of the way out over which the title and its lines fade: they are gone before the mark is halfway up. */
export const HEADER_FADE_UNTIL = 0.6;
/** The part of the way out after which the mark starts to go up: by then the title is all but faded. */
export const HEADER_MARK_FROM = 0.4;

/**
 * How far the header's title and lines are risen, and how strong they are, when it has left `leaving` of the way, and
 * how far the mark has gone up (0 in its place, 1 in `HEADER_MARK_ROW`). The title fades over the first part of the
 * way and the mark goes up over the last, so the mark never crosses a long title while it is still to be seen.
 */
export const headerLeft = (leaving: number): {rise: number; opacity: number; mark: number} => ({
  rise: -(theme.tempo.board?.header.rise ?? 0) * leaving,
  opacity: 1 - clamp01(leaving / HEADER_FADE_UNTIL),
  mark: clamp01((leaving - HEADER_MARK_FROM) / (1 - HEADER_MARK_FROM)),
});

/**
 * Series label, concept title and a progress line. The title opens large and
 * settles into place during the first second, so the very first frames say what
 * the video is about without a separate title card.
 */
export const Header: React.FC<HeaderProps> = ({seriesName, kicker, title, episode, accent, watermark = null, totalFrames = TOTAL_FRAMES, leaving = 0}) => {
  const frame = useCurrentFrame();
  const intro = settle(frame, 2);
  // Long titles shrink so they always fit on one line, and open only as large as the header has room for.
  const {fontSize, peak} = fitTitle(title);
  const titleScale = peak - (peak - 1) * intro;
  const progress = frame / (totalFrames - 1);
  const sweep = easeOut(ramp(frame, 4, 26));
  const label = seriesLabel(seriesName, kicker);
  const labelFit = fitSeriesLabel(label, episode);
  const left = headerLeft(leaving);
  // The mark goes from under the progress line up to the middle of the row the label had (`HEADER_MARK_ROW`).
  const markTop = HEADER.height + 8 + (HEADER_MARK_ROW.y - HEADER.y + (HEADER_MARK_ROW.height - 26) / 2 - (HEADER.height + 8)) * left.mark;

  // Everything but the mark: as it always was, and once the header leaves, fading and rising as one.
  const body = (
    <>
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
    </>
  );

  return (
    <div style={{position: 'absolute', left: HEADER.x, top: HEADER.y, width: HEADER.width, height: HEADER.height}}>
      {leaving <= 0 ? (
        body
      ) : left.opacity > 0.001 ? (
        <div style={{position: 'absolute', inset: 0, opacity: Number(left.opacity.toFixed(4)), transform: `translateY(${left.rise.toFixed(2)}px)`}}>{body}</div>
      ) : null}
      {watermark ? (
        // The channel's mark sits just under the progress line, at its right end: above the stage, clear of the badge.
        <div style={{position: 'absolute', right: 0, top: Number(markTop.toFixed(2)), fontFamily: theme.fontMono, fontWeight: 500, fontSize: 22, color: theme.textDim, whiteSpace: 'nowrap'}}>
          {watermark}
        </div>
      ) : null}
    </div>
  );
};
