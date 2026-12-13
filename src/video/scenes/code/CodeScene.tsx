import React, {useMemo} from 'react';
import {useCurrentFrame} from 'remotion';
import {HEIGHT, WIDTH} from '../../../core/constants';
import type {ResolvedCode} from '../../../core/resolve';
import {design} from '../../design';
import {Callout, calloutMaxWidth, stripClear, type StripWindow} from '../../kit/Callout';
import {seedOf} from '../../kit/seed';
import {theme, type Rect} from '../../theme';
import {noteBox} from '../diagram/layout';
import {bandBox, layoutCode} from './layout';
import {computeCodeState} from './state';

export type CodeSceneProps = {
  visual: ResolvedCode;
  stage: Rect;
  /** Start the opening early so the very first frame already shows the panel. */
  entranceLead?: number;
  /** When the strip under the stage is taken by the hook, a subscribe animation or the end card; notes give way. */
  stripBusy?: readonly StripWindow[];
  /** The colour the video leads with: the tab of the panel is in it. */
  accent: string;
};

/** A panel of code that is written in as it is explained. Coordinates are absolute pixels of the frame. */
export const CodeScene: React.FC<CodeSceneProps> = ({visual, stage, entranceLead = 0, stripBusy, accent}) => {
  const frame = useCurrentFrame();
  const layout = useMemo(() => layoutCode(visual, stage), [visual, stage]);
  const state = computeCodeState(visual, frame, {entranceLead, tempo: theme.tempo});
  const {CodePanel, CodeBand, CodeLine} = design();
  const seed = seedOf(`code ${visual.title}`);

  return (
    <div style={{position: 'absolute', left: 0, top: 0, width: WIDTH, height: HEIGHT}}>
      <CodePanel box={layout.panel} tab={layout.tab} title={visual.title} titleSize={layout.titleSize} draw={state.panel} {...(state.whole ? {fade: state.panel} : {})} accent={accent} seed={seed} />
      {/* The band is under the listing, as a highlighter's ink is under what it marks. */}
      {state.band ? <CodeBand box={bandBox(layout, state.band.from, state.band.to)} pull={state.band.pull} shown={state.band.shown * state.panel} seed={seed + 7} /> : null}
      {visual.lines.map((line, index) =>
        line.trim() === '' || state.lines[index]! <= 0.001 ? null : (
          <CodeLine key={index} box={layout.rows[index]!} x={layout.textX} text={line} size={layout.fontSize} shown={state.lines[index]!} {...(state.whole ? {whole: {strength: state.whole.others[index]!}} : {})} seed={seed + 31 * (index + 1)} />
        ),
      )}
      {state.notes.map((note) => (
        <Callout key={note.key} text={note.text} box={noteBox(note.text, undefined, stage)} color={note.color} appear={note.appear * stripClear(frame, stripBusy)} maxWidth={calloutMaxWidth(stage)} />
      ))}
    </div>
  );
};
