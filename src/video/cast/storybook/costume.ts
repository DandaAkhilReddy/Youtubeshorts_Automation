/**
 * What the doctor wears, in one place. He is drawn as the animal he is, so the doctor's touch is light: a small
 * stethoscope round his neck, and nothing else (no coat, no glasses, no chain). Set `stethoscope` to false here to
 * draw him without it everywhere; a sheet can pass its own costume to `castMarkup` to show both.
 */
export type Costume = {stethoscope: boolean};

export const COSTUME: Costume = {stethoscope: true};
