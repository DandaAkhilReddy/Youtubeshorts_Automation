/** The picture of an "alone" moment: the room of `plate`, out of focus. video/Layouts.tsx draws it with the presenter in it; here is only what lies under it. */
import type {ShotDef} from '../core/types';
import {Stage} from '../video/Stage';

export const presenter: ShotDef = {
  use: 'presenter',
  does: 'the presenter alone in a blurred room, for a moment with "style": "alone"; `plate` is the room',
  fields: {},
  acts: {},
  check: (shot) => (Object.keys(shot.screens).length ? ['the presenter alone has no screen'] : []),
  draw: () => <Stage>{null}</Stage>,
};
