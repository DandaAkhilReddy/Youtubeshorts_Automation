import React, {useMemo} from 'react';
import {AbsoluteFill, Sequence} from 'remotion';
import type {RenderProps} from '../core/resolve';
import {Captions} from './chrome/Captions';
import {END_CARD_DELAY} from './chrome/EndCard';
import {HOOK_FRAMES} from './chrome/Hook';
import {design} from './design';
import './fonts.gen';
import {SceneVisual} from './scenes/SceneVisual';
import {alikeTextsOverRuns} from './scenes/alike';
import {samePicture} from './scenes/carry';
import {CARRY_FRAMES} from './scenes/transition';
import {STAGE, STAGE_WITH_CAPTIONS, accentColor, applyTemplate} from './theme';

/**
 * The whole 59-second video. Rendered muted: the voice-over and music are mixed
 * to a sample-exact 59 s track separately and muxed in afterwards.
 */
export const Short: React.FC<RenderProps> = (props) => {
  // First thing: everything below, and everything the scenes draw, reads the colours and motion of this template.
  applyTemplate(props.brand.template);
  // The design of that template draws the backdrop, the header, the hook and the end card; the scenes ask it for the rest.
  const {Defs, Backdrop, Header, Hook, EndCard} = design();
  const accent = accentColor(props.brand.accent);
  const stage = props.brand.burnCaptions ? STAGE_WITH_CAPTIONS : STAGE;
  const lastIndex = props.scenes.length - 1;
  // A scene that draws the same picture as the one before it continues it instead of replacing it.
  const carried = useMemo(() => props.scenes.map((scene, index) => index > 0 && samePicture(props.scenes[index - 1]!.visual, scene.visual, stage)), [props.scenes, stage]);
  // A picture carried on is one picture: its entries or keys are set alike over every scene that draws it.
  const alike = useMemo(() => alikeTextsOverRuns(props.scenes.map((scene) => scene.visual), carried), [props.scenes, carried]);
  // The strip under the stage is shared: the hook has it at the start, the end card from the last word on.
  const taken: Array<[number, number]> = [...(props.hook ? [[0, HOOK_FRAMES] as [number, number]] : []), [props.voiceEndFrame + END_CARD_DELAY, Infinity]];

  return (
    <AbsoluteFill>
      <Backdrop accent={accent} />
      {Defs ? (
        <svg width={0} height={0} style={{position: 'absolute'}}>
          <defs>
            <Defs />
          </defs>
        </svg>
      ) : null}
      <Header seriesName={props.brand.seriesName} kicker={props.kicker} title={props.title} episode={props.episode} accent={accent} watermark={props.brand.watermark} language={props.language} />
      {/* The scenes are one layer of their own, so that a scene dissolving into the next blends with that scene and nothing else. */}
      <AbsoluteFill style={{isolation: 'isolate'}}>
        {props.scenes.map((scene, index) => (
          // A scene that is continued stays on while the next one dissolves in over it.
          <Sequence key={scene.id} name={scene.id} from={scene.from} durationInFrames={scene.durationInFrames + (carried[index + 1] ? CARRY_FRAMES : 0)}>
            <SceneVisual
              visual={scene.visual}
              stage={stage}
              durationInFrames={scene.durationInFrames}
              isFirst={index === 0}
              isLast={index === lastIndex}
              stripBusy={taken.map(([from, to]) => [from - scene.from, to - scene.from] as const)}
              carried={carried[index] ?? false}
              continues={carried[index + 1] ?? false}
              alike={alike[index]}
            />
          </Sequence>
        ))}
      </AbsoluteFill>
      {props.hook ? <Hook text={props.hook} accent={accent} stage={stage} /> : null}
      {props.captions.length > 0 ? <Captions pages={props.captions} language={props.language} accent={accent} /> : null}
      <EndCard from={props.voiceEndFrame} line={props.brand.endCard} handle={props.brand.handle} accent={accent} stage={stage} />
    </AbsoluteFill>
  );
};
