import React, {useContext} from 'react';

/**
 * Whether the scene being drawn is drawn over a photo (src/core/photo.ts). The board sets it round each scene that has
 * one (`ShortBoard` in src/video/Short.tsx); a design's pieces read it while drawing and then set themselves off from
 * the photo as the look's `overlay` says: a box on a card, a line with a halo. Everything else is drawn as on the
 * board, in the same places: only how a piece is drawn changes, never where.
 */
export const OnPhoto = React.createContext(false);

/** True while drawing a scene over a photo. A piece drawn outside any scene (the header, the captions) is never on one. */
export const useOnPhoto = (): boolean => useContext(OnPhoto);
