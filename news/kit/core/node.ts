/** What the commands (Node) read of the kit. render/lib.mjs bundles this file; a shot type or a screen that does not compile is left out and named. */
import {ROOM_ACTS} from '../video/room';
import {SCREENS} from '../screens';
import {SHOTS} from '../shots';

export {captionCards} from './captions';
export {planFilm, RULES} from './plan';
export {kinds, sameness, unmarked, unseen} from './checks';
export {cueFrames, estimateWords, filmOf, pickWords, takeList, takeWords} from './words';
export {layLines, linesOf} from './lines';
export {SOUND_NAMES} from './sounds';
export {shaken} from './shake';
export * from './zones';
export {doubtsOf, isEnd, seenIn, settleWide, sideOf, textsIn, viewOf} from '../video/wide';
export {setPhotos} from '../video/plates';
export {pictureOf} from '../shots/clip';
export {partsOf, lineOf} from '../video/ScreenShot';
export {actsOf} from './acts';
export {slide} from '../video/Host';
export {crossDay} from './crossing';
export const REGISTRY = {shots: SHOTS, screens: SCREENS, room: ROOM_ACTS};
export {chapterList, clockOf, joinDay, LENGTH, newDay, subtitles, tableOf} from './day';
export {between, eyeOf, flight, glide, kmBetween, onward, project, trail} from '../shots/map-eye';
export {sheetsFor} from '../shots/map-globe';
export {shareBox} from '../shots/sharing';
export {CALM, fillsAbove, high, piecesOfClip, REEL, SPLIT} from './split';
export {kindOf, plainCards, REAL, realShare, SHARE} from './share';
