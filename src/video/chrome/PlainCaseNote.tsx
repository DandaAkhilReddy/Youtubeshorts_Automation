import React from 'react';
import {clamp01, easeIn} from '../kit/anim';
import type {Box} from '../kit/geometry';
import {COLOR_HEX, cardFill, shadowColor, theme} from '../theme';
import type {CaseNoteProps} from '../design/types';

/** A text faded in from the left as it is written: a clip widening over it, in the look's label font. */
const Written: React.FC<{text: string; x: number; cy: number; width: number; size: number; shown: number; color: string; italic?: boolean}> = ({text, x, cy, width, size, shown, color, italic}) => {
  if (shown <= 0.001) return null;
  const pad = 0.2 * size;
  const top = cy - 0.75 * size;
  return (
    <svg x={x - pad} y={top} width={(width + 2 * pad) * clamp01(shown)} height={1.5 * size} overflow="hidden">
      <text x={pad} y={0.75 * size + 0.32 * size} fontFamily={theme.fontLatin} fontWeight={800} fontStyle={italic ? 'italic' : undefined} fontSize={size} fill={color} style={{whiteSpace: 'pre'}}>
        {text}
      </text>
    </svg>
  );
};

/** A tick in the look's colour of success, drawn in two strokes. */
const PlainTick: React.FC<{box: Box; shown: number}> = ({box, shown}) => {
  if (shown <= 0.001) return null;
  const x0 = box.cx - box.w / 2;
  const y0 = box.cy - box.h / 2;
  const points = `${x0 + 0.1 * box.w},${y0 + 0.52 * box.h} ${x0 + 0.38 * box.w},${y0 + 0.84 * box.h} ${x0 + 0.9 * box.w},${y0 + 0.12 * box.h}`;
  const length = 1.6 * box.w;
  return <polyline points={points} fill="none" stroke={theme.ok} strokeWidth={Math.max(3.5, 0.12 * box.w)} strokeLinecap="round" strokeLinejoin="round" strokeDasharray={`${(length * clamp01(shown)).toFixed(1)} ${length.toFixed(1)}`} />;
};

/**
 * The case note of the first design: a card of the look's panels at the top of the stage, its question written in
 * the label font (its key words in the colour the video leads with), the stamp of a next case in the look's colour of
 * failure, and the prescription in that leading colour. A question written whole is on the card from the start, and a
 * line in the leading colour is drawn under each word as the voice says it. It fades in and out where it stands.
 */
export const PlainCaseNote: React.FC<CaseNoteProps> = ({layout, state, accent}) => {
  const {paper, question, stamp, rx} = layout;
  const height = state.height;
  const opacity = clamp01(state.landed) * (1 - easeIn(clamp01(state.gone)));
  if (opacity <= 0.001) return null;
  const words = question.lines.flatMap((line) => line.words.map((word) => ({...word, cy: line.cy})));
  return (
    <div data-case-note style={{position: 'absolute', left: paper.x, top: paper.y, width: paper.width, height, opacity: Number(opacity.toFixed(4))}}>
      <div style={{position: 'absolute', inset: 0, background: cardFill(), borderRadius: theme.card.radius, border: `${theme.chips.border}px solid ${accent}`, boxShadow: `0 10px 30px ${shadowColor(0.45)}`}} />
      <svg width={paper.width} height={height} viewBox={`${paper.x} ${paper.y} ${paper.width} ${height}`} style={{position: 'absolute', left: 0, top: 0}}>
        {stamp ? (
          <g opacity={Number(clamp01(state.stamp).toFixed(4))}>
            <rect x={stamp.box.cx - stamp.box.w / 2 + 1} y={stamp.box.cy - stamp.box.h / 2 + 1} width={stamp.box.w - 2} height={stamp.box.h - 2} rx={stamp.box.h / 3} fill="none" stroke={theme.fail} strokeWidth={2} />
            <text x={stamp.box.cx} y={stamp.box.cy + 0.36 * stamp.size} textAnchor="middle" fontFamily={theme.fontMono} fontWeight={700} fontSize={stamp.size} fill={theme.fail}>
              {stamp.text}
            </text>
          </g>
        ) : null}
        {state.marks
          ? words.map((word) => {
              const shown = clamp01(state.marks![word.index] ?? 0);
              const y = word.cy + 0.5 * question.size;
              return shown > 0.001 ? <line key={`mark-${word.index}`} data-note-highlight="true" x1={word.x} y1={y} x2={word.x + word.width * shown} y2={y} stroke={accent} strokeWidth={0.1 * question.size} strokeLinecap="round" /> : null;
            })
          : null}
        {words.map((word) => (
          <Written key={word.index} text={word.text} x={word.x} cy={word.cy} width={word.width} size={question.size} shown={state.words[word.index] ?? 0} color={word.key ? accent : theme.text} />
        ))}
        {question.tick ? <PlainTick box={question.tick} shown={state.tick} /> : null}
        {rx && state.grown > 0.001 ? (
          <g>
            <line x1={rx.rule.x0} y1={rx.rule.y} x2={rx.rule.x0 + (rx.rule.x1 - rx.rule.x0) * clamp01(state.rule)} y2={rx.rule.y} stroke={theme.textDim} strokeWidth={2} />
            <Written text="Rx" x={rx.mark.box.cx - rx.mark.box.w / 2} cy={rx.mark.box.cy} width={rx.mark.box.w} size={rx.mark.size} shown={state.mark} color={accent} />
            {rx.lines.map((line, index) => (
              <g key={index}>
                <PlainTick box={line.tick} shown={state.lines[index]?.tick ?? 0} />
                <Written text={line.text} x={line.x} cy={line.cy} width={line.width} size={rx.size} shown={state.lines[index]?.text ?? 0} color={line.color ? COLOR_HEX[line.color] : theme.text} />
              </g>
            ))}
            {rx.signature ? <Written text={rx.signature.text} x={rx.signature.box.cx - rx.signature.box.w / 2} cy={rx.signature.box.cy} width={rx.signature.box.w} size={rx.signature.size} shown={state.signature} color={accent} italic /> : null}
          </g>
        ) : null}
      </svg>
    </div>
  );
};
