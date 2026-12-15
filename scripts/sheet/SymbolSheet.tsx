import React from 'react';
import {AbsoluteFill} from 'remotion';
import type {NodeKind} from '../../src/core/storyboard';
import {design} from '../../src/video/design';
import {IDLE, type Activity} from '../../src/video/design/types';
import {NodeCard} from '../../src/video/kit/NodeCard';
import type {Dial, MarkType, Redraw} from '../../src/video/scenes/diagram/state';
import {COLOR_HEX, KIND_COLOR, applyTemplate, theme} from '../../src/video/theme';
import '../../src/video/fonts.gen';

/** One box of the sheet: what it is, how large, and what is happening to it. */
export type SheetTile = {
  kind: NodeKind;
  label: string;
  sub?: string;
  w: number;
  h: number;
  scale: number;
  caption?: string;
  glow?: number;
  pulse?: number;
  ping?: {scale: number; strength: number};
  changed?: number;
  failed?: number;
  dim?: number;
  badge?: string;
  rows?: string[];
  mark?: MarkType;
  /** For an open padlock: how far its shackle has swung open, 0 to 1. */
  open?: number;
  /** A mark that is held as a stamp is, at full strength; a message's is drawn as it fades. */
  held?: boolean;
  activity?: Partial<Activity>;
  /** The dial of a stopwatch (`NodeState.dial`); its second line is then its reading. */
  dial?: Partial<Dial>;
  /** Drawn again as another kind: what it was (`NodeState.was`), in the colour of its kind unless given one. */
  was?: Omit<Redraw, 'color' | 'sub'> & Partial<Pick<Redraw, 'color' | 'sub'>>;
  /** The frame of the video's clock the box is drawn at, when it is not the sheet's. */
  clock?: number;
};

export type SymbolSheetProps = {title: string; columns: number; cell: {w: number; h: number}; tiles: SheetTile[]};

export const sheetSize = (props: SymbolSheetProps): {width: number; height: number} => ({
  width: props.columns * props.cell.w + 40,
  height: Math.ceil(props.tiles.length / props.columns) * props.cell.h + 110,
});

/** Boxes of every kind the whiteboard draws, side by side, each in the state it is asked for: a sheet to review symbols on. */
export const SymbolSheet: React.FC<SymbolSheetProps> = (props) => {
  applyTemplate('sketch', 'short3');
  const {Backdrop} = design();
  const {width, height} = sheetSize(props);
  return (
    <AbsoluteFill style={{background: theme.bg}}>
      <Backdrop accent={COLOR_HEX.blue} frame={{width, height}} />
      <div style={{position: 'absolute', left: 30, top: 24, fontFamily: '"Shantell Sans"', fontWeight: 700, fontSize: 40, color: theme.text}}>{props.title}</div>
      {props.tiles.map((tile, index) => {
        const col = index % props.columns;
        const row = Math.floor(index / props.columns);
        const cx = 20 + col * props.cell.w + props.cell.w / 2;
        const cy = 96 + row * props.cell.h + (props.cell.h - 40) / 2;
        const color = COLOR_HEX[KIND_COLOR[tile.kind]];
        return (
          <React.Fragment key={index}>
            <NodeCard
              box={{cx, cy, w: tile.w, h: tile.h}}
              id={`${tile.kind}-${index}`}
              scale={tile.scale}
              kind={tile.kind}
              label={tile.label}
              sub={tile.sub}
              color={color}
              appear={1}
              glow={tile.glow ?? 0}
              glowColor={tile.glow ? COLOR_HEX.amber : color}
              pulse={tile.pulse ?? 0}
              {...(tile.ping ? {ping: tile.ping} : {})}
              changed={tile.changed ?? 0}
              failed={tile.failed ?? 0}
              dim={tile.dim ?? 0}
              badge={tile.badge ? {text: tile.badge, color: COLOR_HEX.amber, appear: 1, pop: {scale: 1, opacity: 1}} : null}
              rows={(tile.rows ?? []).map((text) => ({text, appear: 1}))}
              mark={tile.mark ? {type: tile.mark, strength: tile.held ? 1 : 0.6, ...(tile.held ? {held: true as const} : {}), ...(tile.open !== undefined ? {open: tile.open} : {})} : null}
              activity={{...IDLE, ...tile.activity}}
              {...(tile.dial ? {dial: {reading: 0, from: 0, run: 0, turn: 1, color: COLOR_HEX.violet, press: 0, ...tile.dial}, reading: true} : {})}
              {...(tile.was ? {was: {sub: undefined, color: COLOR_HEX[KIND_COLOR[tile.was.kind]], ...tile.was}} : {})}
              {...(tile.clock !== undefined ? {clock: tile.clock} : {})}
            />
            {tile.caption ? (
              <div style={{position: 'absolute', left: cx - props.cell.w / 2, width: props.cell.w, top: 96 + row * props.cell.h + props.cell.h - 46, textAlign: 'center', fontFamily: '"JetBrains Mono"', fontSize: 20, color: theme.textDim}}>{tile.caption}</div>
            ) : null}
          </React.Fragment>
        );
      })}
    </AbsoluteFill>
  );
};
