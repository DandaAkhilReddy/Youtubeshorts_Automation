import React from 'react';
import {AbsoluteFill, Sequence} from 'remotion';
import type {RenderProps} from '../core/resolve';
import {Background} from './chrome/Background';
import {Captions} from './chrome/Captions';
import {END_CARD_DELAY, EndCard} from './chrome/EndCard';
import {Header} from './chrome/Header';
import {HOOK_FRAMES, Hook} from './chrome/Hook';
import './fonts.gen';
import {SceneVisual} from './scenes/SceneVisual';
import {COLOR_HEX, STAGE, STAGE_WITH_CAPTIONS} from './theme';

/**
 * The whole 59-second video. Rendered muted: the voice-over and music are mixed
 * to a sample-exact 59 s track separately and muxed in afterwards.
 */
export const Short: React.FC<RenderProps> = (props) => {
  const accent = COLOR_HEX[props.brand.accent];
  const stage = props.brand.burnCaptions ? STAGE_WITH_CAPTIONS : STAGE;
  const lastIndex = props.scenes.length - 1;
  // The strip under the stage is shared: the hook has it at the start, the end card from the last word on.
  const taken: Array<[number, number]> = [...(props.hook ? [[0, HOOK_FRAMES] as [number, number]] : []), [props.voiceEndFrame + END_CARD_DELAY, Infinity]];

  return (
    <AbsoluteFill>
      <Background accent={accent} />
      <Header seriesName={props.brand.seriesName} kicker={props.kicker} title={props.title} episode={props.episode} accent={accent} />
      {props.scenes.map((scene, index) => (
        <Sequence key={scene.id} name={scene.id} from={scene.from} durationInFrames={scene.durationInFrames}>
          <SceneVisual
            visual={scene.visual}
            stage={stage}
            durationInFrames={scene.durationInFrames}
            isFirst={index === 0}
            isLast={index === lastIndex}
            stripBusy={taken.map(([from, to]) => [from - scene.from, to - scene.from] as const)}
          />
        </Sequence>
      ))}
      {props.hook ? <Hook text={props.hook} accent={accent} stage={stage} /> : null}
      {props.captions.length > 0 ? <Captions pages={props.captions} language={props.language} accent={accent} /> : null}
      <EndCard from={props.voiceEndFrame} line={props.brand.endCard} handle={props.brand.handle} accent={accent} stage={stage} />
    </AbsoluteFill>
  );
};
