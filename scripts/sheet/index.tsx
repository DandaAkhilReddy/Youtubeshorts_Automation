import React from 'react';
import {Composition, registerRoot} from 'remotion';
import {SymbolSheet, sheetSize, type SymbolSheetProps} from './SymbolSheet';

const fallback: SymbolSheetProps = {title: 'Symbols', columns: 1, cell: {w: 400, h: 300}, tiles: [{kind: 'user', label: 'You', w: 270, h: 212, scale: 1.08}]};

const Root: React.FC = () => (
  <Composition
    id="Symbols"
    component={SymbolSheet}
    width={1000}
    height={1000}
    fps={30}
    durationInFrames={600}
    defaultProps={fallback}
    calculateMetadata={({props}) => ({...sheetSize(props), durationInFrames: 600})}
  />
);

registerRoot(Root);
