import React, {useMemo} from 'react';
import {useCurrentFrame} from 'remotion';
import {HEIGHT, WIDTH} from '../../../core/constants';
import type {ResolvedAgenda, ResolvedRecap} from '../../../core/resolve';
import {design} from '../../design';
import {seedOf} from '../../kit/seed';
import {theme, type Rect} from '../../theme';
import {layoutCards} from './layout';
import {computeCardsState} from './state';

export type CardsSceneProps = {
  visual: ResolvedAgenda | ResolvedRecap;
  stage: Rect;
  /** Start the opening early so the very first frame already shows the cards of a recap. */
  entranceLead?: number;
  /** The colour the video leads with: the rings of the numbers are drawn in it. */
  accent: string;
};

/** The parts of the video on cards: the agenda that draws them in, and the recap that ticks them off. */
export const CardsScene: React.FC<CardsSceneProps> = ({visual, stage, entranceLead = 0, accent}) => {
  const frame = useCurrentFrame();
  const layout = useMemo(() => layoutCards(visual, stage), [visual, stage]);
  const state = computeCardsState(visual, frame, {entranceLead, tempo: theme.tempo});
  const {PartCard} = design();
  const titles = layout.cards.map((card) => card.title.text);
  const seconds = layout.cards.flatMap((card) => (card.second ? [card.second.text] : []));

  return (
    <div style={{position: 'absolute', left: 0, top: 0, width: WIDTH, height: HEIGHT}}>
      {layout.cards.map((card, index) => {
        const s = state[index]!;
        if (s.draw <= 0.001) return null;
        return (
          <PartCard
            key={card.number}
            box={card.box}
            ring={card.ring}
            tick={card.tick}
            number={card.number}
            title={{...card.title, size: layout.titleSize}}
            second={card.second ? {...card.second, size: layout.secondSize} : null}
            alike={{titles, seconds}}
            draw={s.draw}
            write={s.write}
            secondShown={s.second}
            sweep={s.sweep}
            ticked={s.tick}
            strength={s.strength}
            {...(s.whole ? {whole: s.whole} : {})}
            accent={accent}
            seed={seedOf(`${visual.type} ${card.number} ${card.title.text}`)}
          />
        );
      })}
    </div>
  );
};
