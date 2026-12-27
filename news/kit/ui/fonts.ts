/** Anek Latin (app, captions) and JetBrains Mono (terminals), bundled from node_modules. Loaded on import. */
import {loadFont} from '@remotion/fonts';
import anek500 from '@fontsource/anek-latin/files/anek-latin-latin-500-normal.woff2';
import anek600 from '@fontsource/anek-latin/files/anek-latin-latin-600-normal.woff2';
import anek700 from '@fontsource/anek-latin/files/anek-latin-latin-700-normal.woff2';
import anek800 from '@fontsource/anek-latin/files/anek-latin-latin-800-normal.woff2';
import telugu500 from '@fontsource/anek-telugu/files/anek-telugu-telugu-500-normal.woff2';
import telugu600 from '@fontsource/anek-telugu/files/anek-telugu-telugu-600-normal.woff2';
import telugu800 from '@fontsource/anek-telugu/files/anek-telugu-telugu-800-normal.woff2';
import mono500 from '@fontsource/jetbrains-mono/files/jetbrains-mono-latin-500-normal.woff2';
import mono700 from '@fontsource/jetbrains-mono/files/jetbrains-mono-latin-700-normal.woff2';

export const SANS = 'UiAnek';
/** Telugu words of the captions; they fall through to it, after SANS. */
export const TELUGU = 'UiAnekTelugu';
/** Any text that may hold Telugu words, such as the channel's name. */
export const BOTH = `${SANS}, ${TELUGU}`;
export const MONO = 'UiMono';

export const uiFontsLoaded: Promise<unknown> = Promise.all(
  (
    [
      [SANS, anek500, '500'],
      [SANS, anek600, '600'],
      [SANS, anek700, '700'],
      [SANS, anek800, '800'],
      [TELUGU, telugu500, '500'],
      [TELUGU, telugu600, '600'],
      [TELUGU, telugu800, '800'],
      [MONO, mono500, '500'],
      [MONO, mono700, '700'],
    ] as const
  ).map(([family, url, weight]) => loadFont({family, url, weight, style: 'normal', format: 'woff2'})),
);
