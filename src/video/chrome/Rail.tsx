import React from 'react';
import {clamp01} from '../kit/anim';
import {fitFontSize} from '../kit/text';
import {hexToRgba, theme} from '../theme';
import type {RailProps} from '../design/types';

/** The title, the chapters and the part line of the first design's rail, and the room a row takes. */
const TITLE_MOST = 76;
const CHAPTER_MOST = 42;
const PART_MOST = 32;
const ROW = 88;
const BADGE = 54;

/**
 * The first design's rail: the lesson's title in the label font with the progress line of its header under it, the
 * chapters as a list with their numbers on round badges (the one being taught filled with the leading colour, those
 * that are over with a tick), the part being taught in the leading colour, and the channel's marks in quiet text.
 */
export const Rail: React.FC<RailProps> = ({box, title, watermark, footer, chapters, state, accent}) => {
  const titleSize = Math.max(36, Math.floor(fitFontSize(title, box.width, TITLE_MOST, 'heavy')));
  const chapterSize = Math.min(CHAPTER_MOST, ...chapters.map((chapter) => fitFontSize(chapter.title, box.width - BADGE - 110, CHAPTER_MOST, 'latin')));
  const part = state.part ? chapters[state.part.chapter] : undefined;
  const partState = state.part?.state;
  const current = partState ? partState.lines.findIndex((line) => line.opacity > 0.5) : -1;
  const partText = part ? (current >= 0 ? part.sections[current]!.title : part.topic) : null;
  return (
    <div style={{position: 'absolute', left: box.x, top: box.y, width: box.width, height: box.height}}>
      {watermark ? <div style={{fontFamily: theme.fontMono, fontWeight: 500, fontSize: 24, color: theme.textDim, whiteSpace: 'nowrap'}}>{watermark}</div> : null}
      <div style={{marginTop: 24, fontFamily: theme.fontLatin, fontWeight: 800, fontSize: titleSize, lineHeight: 1.05, color: theme.text, whiteSpace: 'nowrap'}}>{title}</div>
      <div style={{marginTop: 18, height: 6, borderRadius: 3, background: hexToRgba(theme.neutral, 0.18)}}>
        <div style={{width: `${(state.progress * 100).toFixed(3)}%`, height: '100%', borderRadius: 3, background: accent}} />
      </div>
      <div style={{marginTop: 44}}>
        {chapters.map((chapter, index) => {
          const now = state.chapters[index]!;
          const on = clamp01(now.current);
          const ticked = Math.max(now.ticked, now.tick?.opacity ?? 0);
          return (
            <div key={chapter.number} style={{display: 'flex', alignItems: 'center', height: ROW, gap: 26}}>
              <div
                style={{
                  width: BADGE,
                  height: BADGE,
                  borderRadius: 999,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  fontFamily: theme.fontMono,
                  fontWeight: 700,
                  fontSize: 26,
                  color: on > 0.5 ? theme.onColor : theme.textDim,
                  background: hexToRgba(accent, on),
                  border: `3px solid ${on > 0.5 ? accent : hexToRgba(theme.neutral, 0.6)}`,
                }}
              >
                {chapter.number}
              </div>
              <div style={{flex: 1, fontFamily: theme.fontLatin, fontWeight: 700, fontSize: chapterSize, color: on > 0.5 || ticked > 0 ? theme.text : theme.textDim, whiteSpace: 'nowrap'}}>{chapter.title}</div>
              <svg width={44} height={44} viewBox="0 0 44 44" style={{opacity: clamp01(ticked)}}>
                <path d="M 8 23 L 18 33 L 36 11" fill="none" stroke={theme.ok} strokeWidth={6} strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </div>
          );
        })}
      </div>
      {partText ? (
        <div style={{marginTop: 30, opacity: clamp01(state.part!.opacity), fontFamily: theme.fontLatin, fontWeight: 700, fontSize: Math.min(PART_MOST, fitFontSize(partText, box.width, PART_MOST, 'latin')), color: accent, whiteSpace: 'nowrap'}}>
          {partText}
        </div>
      ) : null}
      {footer ? <div style={{position: 'absolute', left: 0, right: 0, bottom: 0, textAlign: 'center', fontFamily: theme.fontLatin, fontWeight: 600, fontSize: 26, color: theme.textDim, whiteSpace: 'nowrap'}}>{footer}</div> : null}
    </div>
  );
};
