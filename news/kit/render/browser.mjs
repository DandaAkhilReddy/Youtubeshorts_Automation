// The browser that draws: the one of the settings or of this computer, else Remotion's own headless Chrome (fetched once, about 150 MB).
import {ensureBrowser} from '@remotion/renderer';
import {config} from './config.mjs';

export async function browserPath() {
  if (config.browser) return config.browser;
  const status = await ensureBrowser({chromeMode: 'headless-shell', logLevel: 'error'});
  if (!status.path) throw new Error('no browser to draw with: npm run news -- setup');
  return status.path;
}
