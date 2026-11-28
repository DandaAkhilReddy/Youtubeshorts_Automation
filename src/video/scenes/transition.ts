/**
 * How long a scene takes to fade in and out. Kept apart from the component that
 * applies the fade so that a scene's pure state code can read it: a scene that
 * knows when it starts to leave can make sure its last move is over by then.
 */
export const ENTER_FRAMES = 10;
export const EXIT_FRAMES = 8;
