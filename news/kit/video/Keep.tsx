/**
 * An invisible mark on the thing the words are about. `kit.mjs check` measures every mark where the browser really
 * put it (camera, perspective and motion included) against the subject area, the frame and the caption on screen.
 */
import type {Quad} from '../ui/screen';
import {onQuad} from '../ui/screen';

export const Keep = ({id, quad}: {id: string; /** In the px of whatever it is placed in. */ quad: Quad}) => (
  <div
    data-keep={id}
    style={{
      position: 'absolute',
      left: 0,
      top: 0,
      width: 64,
      height: 64,
      transformOrigin: '0 0',
      transform: onQuad(64, 64, quad).css,
      pointerEvents: 'none',
      visibility: 'hidden',
    }}
  />
);
