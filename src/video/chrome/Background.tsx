import React from 'react';
import {theme} from '../theme';
import {BlueprintBackground} from './backgrounds/Blueprint';
import {MidnightBackground} from './backgrounds/Midnight';
import {PaperBackground} from './backgrounds/Paper';
import {SunsetBackground} from './backgrounds/Sunset';
import {TerminalBackground} from './backgrounds/Terminal';

/** The backdrop of the template in use. Every one is built from gradients only, so none of them slows a render down. */
export const Background: React.FC<{accent: string}> = ({accent}) => {
  switch (theme.id) {
    case 'blueprint':
      return <BlueprintBackground accent={accent} />;
    case 'paper':
      return <PaperBackground accent={accent} />;
    case 'sunset':
      return <SunsetBackground accent={accent} />;
    case 'terminal':
      return <TerminalBackground accent={accent} />;
    case 'midnight':
      return <MidnightBackground accent={accent} />;
  }
};
