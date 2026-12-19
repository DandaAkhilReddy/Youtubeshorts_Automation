import React from 'react';
import {AbsoluteFill, Freeze} from 'remotion';
import {shapeOf} from '../core/format';
import type {RenderProps} from '../core/resolve';
import {Short} from './Short';
import {applyTemplate, theme} from './theme';

/**
 * A contact sheet: frames of one video side by side in one picture, each with what it shows written under it. It is
 * how a long storyboard is looked at: a tile for every cue costs a twelfth of the pictures one frame each would.
 *
 * Every tile is the video itself (`Short`), held at the tile's frame and drawn small, so a tile shows exactly what
 * that frame of the video shows. Nothing here is part of a video: a sheet is a picture for whoever checks one.
 */
export type SheetTile = {
  /** The frame of the video the tile shows. */
  frame: number;
  /** What is written under it besides the frame number: the scene, and the cue it was taken for. */
  label: string;
};

export type SheetProps = {
  /** The video the frames are of, as it is rendered. */
  video: RenderProps;
  /** The tiles, in reading order. A sheet holds `columns` times `rows` of them; more are not drawn. */
  tiles: SheetTile[];
  columns: number;
  rows: number;
};

/** How a sheet is laid out, in px: how wide a tile is, the strip under it for its label, and the room around tiles. */
export const SHEET = {tileWidth: 360, label: 34, gap: 10, margin: 10, type: 17} as const;

/** The size of a sheet, and of the tiles on it, for a video of some shape. */
export function sheetLayout(sheet: Pick<SheetProps, 'video' | 'columns' | 'rows'>): {width: number; height: number; scale: number; tile: {width: number; height: number}} {
  const video = shapeOf(sheet.video);
  const scale = SHEET.tileWidth / video.width;
  const tile = {width: SHEET.tileWidth, height: Math.round(video.height * scale)};
  return {
    width: 2 * SHEET.margin + sheet.columns * tile.width + (sheet.columns - 1) * SHEET.gap,
    height: 2 * SHEET.margin + sheet.rows * (tile.height + SHEET.label) + (sheet.rows - 1) * SHEET.gap,
    scale,
    tile,
  };
}

/** Where tile `index` goes on a sheet: its left and top, in px. */
export function tilePlace(index: number, sheet: Pick<SheetProps, 'video' | 'columns' | 'rows'>): {left: number; top: number} {
  const {tile} = sheetLayout(sheet);
  return {
    left: SHEET.margin + (index % sheet.columns) * (tile.width + SHEET.gap),
    top: SHEET.margin + Math.floor(index / sheet.columns) * (tile.height + SHEET.label + SHEET.gap),
  };
}

export const Sheet: React.FC<SheetProps> = ({video, tiles, columns, rows}) => {
  // The sheet is in the colours of the video's template: its ground, and its text for the labels.
  applyTemplate(video.brand.template, video.format);
  const shape = shapeOf(video);
  const {scale, tile} = sheetLayout({video, columns, rows});
  return (
    <AbsoluteFill style={{backgroundColor: theme.bgSoft}}>
      {tiles.slice(0, columns * rows).map((entry, index) => {
        const {left, top} = tilePlace(index, {video, columns, rows});
        return (
          <div key={`${index}-${entry.frame}`} data-tile={entry.frame} style={{position: 'absolute', left, top, width: tile.width, height: tile.height + SHEET.label}}>
            <div style={{position: 'absolute', left: 0, top: 0, width: tile.width, height: tile.height, overflow: 'hidden', backgroundColor: theme.bg}}>
              <div style={{position: 'absolute', left: 0, top: 0, width: shape.width, height: shape.height, transform: `scale(${scale})`, transformOrigin: '0 0'}}>
                <Freeze frame={entry.frame}>
                  <Short {...video} />
                </Freeze>
              </div>
            </div>
            <div
              style={{
                position: 'absolute',
                left: 0,
                top: tile.height,
                width: tile.width,
                height: SHEET.label,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 8,
                fontFamily: theme.fontMono,
                fontSize: SHEET.type,
                color: theme.text,
                whiteSpace: 'nowrap',
              }}
            >
              <span style={{overflow: 'hidden', textOverflow: 'ellipsis'}}>{entry.label}</span>
              <span style={{color: theme.textDim}}>{entry.frame}</span>
            </div>
          </div>
        );
      })}
    </AbsoluteFill>
  );
};
