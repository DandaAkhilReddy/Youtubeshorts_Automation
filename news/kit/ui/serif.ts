/** IBM Plex Serif Bold (SIL Open Font License, serif/LICENSE-ibm-plex-serif.txt): the big line of an "alone" moment. */
import {loadFont} from '@remotion/fonts';
import serif700 from './serif/ibm-plex-serif-latin-700-normal.woff2';

export const SERIF = 'UiSerif';
export const serifLoaded: Promise<unknown> = loadFont({
  family: SERIF,
  url: serif700,
  weight: '700',
  style: 'normal',
  format: 'woff2',
});
