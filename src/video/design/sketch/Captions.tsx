import React from 'react';
import {useCurrentFrame} from 'remotion';
import {seedOf} from '../../kit/seed';
import {hexToRgba, theme} from '../../theme';
import type {CaptionsProps} from '../types';
import {captionStates, layoutCaptions, pageWritten, type CaptionLayout, type CaptionWordState, type PlacedWord} from './captionLayout';
import {boilOf, handHighlight} from './hand';
/** Words still to be said are written in this share of the ink: lighter, and still easy to read ahead. */
const NEXT_INK = 0.5;

/**
 * Burned-in captions on the whiteboard: the narration written in ink under the diagram, a page at a time, with no
 * panel, band or box behind it, also with the cast (where the words are written on the band the doctor stands
 * behind, `backing`, and nothing is laid on it). Each letter is ringed in the look's `captionInk`, the board's own
 * colour, so that a word reads over a marker line or the doctor's coat as on the bare board. The word being said is
 * marked the way a presenter marks a word, with a highlighter pulled across it, and the mark moves on to the next
 * word as it is said; words already said are in full ink and the ones still to come a little lighter. English is
 * written in the board's handwriting; in Hindi and Telugu each word is written in a face that can draw it, so the
 * English terms of a code-mixed line keep the handwriting.
 *
 * Where each word goes and how large is worked out in captionLayout.ts from the font widths; the browser only sets the
 * words in their faces, and the highlighter stretches to the word it is behind.
 */
export const SketchCaptions: React.FC<CaptionsProps> = ({pages, box}) => {
  const frame = useCurrentFrame();
  const page = pages.find((p) => frame >= p.from && frame < p.to);
  const layout = page
    ? layoutCaptions(
        page.words.map((word) => word.text),
        box,
      )
    : null;
  if (!page || !layout || layout.lines.length === 0) return null;
  const states = captionStates(page, frame);
  const written = pageWritten(page, frame);
  const boil = boilOf(frame);
  const halo = captionHalo();
  return (
    <>
      <div
        style={{
          position: 'absolute',
          left: box.x,
          top: box.y,
          width: box.width,
          height: box.height,
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        {layout.lines.map((line, row) => (
          <div
            key={row}
            style={{
              display: 'flex',
              columnGap: layout.gap,
              height: layout.pitch,
              // Written onto the board from left to right as the page comes up.
              clipPath: written >= 0.999 ? undefined : `inset(-40px ${((1 - written) * 100).toFixed(2)}% -40px -40px)`,
            }}
          >
            {line.words.map((word) => (
              <Word
                key={word.index}
                word={word}
                state={states[word.index]!}
                layout={layout}
                seed={seedOf(`${page.from} ${word.index} ${word.text}`)}
                boil={boil}
                halo={halo}
              />
            ))}
          </div>
        ))}
      </div>
    </>
  );
};

/**
 * The ring round every letter of a caption (`captionInk` of the look): eight crisp copies of the letter in the halo's
 * colour, `width` px out all round, and a soft glow under them. Text shadows: no CSS blur on a large element.
 */
export function captionHalo(): string {
  const ink = theme.captionInk;
  const colour = hexToRgba(ink.halo, ink.alpha);
  const ring = Array.from({length: 8}, (_, i) => {
    const angle = (i * Math.PI) / 4;
    return `${(Math.cos(angle) * ink.width).toFixed(2)}px ${(Math.sin(angle) * ink.width).toFixed(2)}px 0 ${colour}`;
  });
  return [...ring, `0 0 ${ink.soft}px ${colour}`].join(', ');
}

const Word: React.FC<{
  word: PlacedWord;
  state: CaptionWordState;
  layout: CaptionLayout;
  seed: number;
  boil: number;
  halo: string;
}> = ({word, state, layout, seed, boil, halo}) => {
  const marked = state.drawn > 0.01 && state.strength > 0.01;
  // The stroke is drawn for the width the word was measured at and stretched to the width it is set at, which
  // is the same or a little less (see src/video/kit/scripts.ts).
  const across = word.width + 2 * layout.reach;
  return (
    <span
      style={{
        position: 'relative',
        display: 'block',
        height: layout.pitch,
        // The box is set in the label font, so that every word stands on the same baseline whatever face it is in.
        fontFamily: theme.fontLatin,
        fontWeight: 700,
        fontSize: layout.fontSize,
        lineHeight: `${layout.pitch}px`,
        whiteSpace: 'nowrap',
      }}
    >
      {/* The ring round its letters, under the highlighter: the same word set the same way, in no ink of its own. */}
      <span
        aria-hidden
        data-caption-halo="true"
        style={{position: 'absolute', left: 0, top: 0, right: 0, height: layout.pitch, color: 'transparent', textShadow: halo}}
      >
        <span style={{fontFamily: word.face.family, fontWeight: word.face.weight, lineHeight: 0}}>{word.text}</span>
      </span>
      {marked ? (
        <svg
          viewBox={`0 0 ${across.toFixed(1)} ${layout.band.height.toFixed(1)}`}
          preserveAspectRatio="none"
          style={{
            position: 'absolute',
            left: -layout.reach,
            top: layout.band.top,
            width: `calc(100% + ${(2 * layout.reach).toFixed(1)}px)`,
            height: layout.band.height,
            overflow: 'visible',
            // A little of the board shows through it, as it does through real highlighter ink (`highlighter` of the look).
            opacity: theme.highlighter.strength * state.strength,
            clipPath: state.drawn >= 0.999 ? undefined : `inset(-10px ${((1 - state.drawn) * 100).toFixed(2)}% -10px -10px)`,
          }}
        >
          <path
            d={handHighlight(across, layout.band.height, {
              seed,
              boil,
              slant: layout.band.height * 0.32,
              bow: 1.8,
              jitter: 1.3,
            })}
            fill={theme.highlighter.color}
          />
        </svg>
      ) : null}
      <span
        style={{
          position: 'relative',
          fontFamily: word.face.family,
          fontWeight: word.face.weight,
          // The words of other faces must not move the baseline the box set.
          lineHeight: 0,
          color: state.ink === 'next' ? hexToRgba(theme.text, NEXT_INK) : theme.text,
        }}
      >
        {word.text}
      </span>
    </span>
  );
};
