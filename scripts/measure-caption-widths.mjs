// Measures how wide Chrome sets words of narration in the faces burned-in captions use, and writes them to
// tests/fixtures/measured/caption-widths.json. tests/scenes/captions.test.ts holds the widths that captions are fitted
// with (src/video/kit/scripts.ts, src/video/kit/text.ts) to these, so that a caption is never wider than
// it was measured to be.
//
//   node scripts/measure-caption-widths.mjs
//
// Run it again after changing a caption face, its weight, or the fonts (`npm run fonts`). It renders nothing
// and costs nothing: one page in the headless browser the renderer uses, which reads the font files directly.
import {execFileSync} from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const fontsDir = path.join(root, 'node_modules', '@fontsource');
const browser = process.env.YTS_BROWSER_EXECUTABLE || '/opt/pw-browsers/chromium_headless_shell';
if (!fs.existsSync(browser)) throw new Error(`No headless browser at ${browser}; set YTS_BROWSER_EXECUTABLE`);

// Technical words and hard clusters the storyboards may not have yet: conjuncts, stacked and triple
// conjuncts, reph, rakar, the ra-u ligatures, vattus, words joined with a zero-width non-joiner, and English terms
// with a Hindi or Telugu ending, whose English part the handwriting draws.
const EXTRA = {
  devanagari:
    'स्टोर प्रोसेस ट्रैफ़िक द्वारा स्थिति ज़्यादा क्लाइंट सिस्टम इस्तेमाल अच्छा बच्चे पत्र श्री क्षमता ज्ञान उद्देश्य महत्वपूर्ण प्रश्न स्पष्ट रुकता रूप करूँगा हृदय ह्रास ब्राउज़र डेटाबेस ट्रांज़ैक्शन प्रॉक्सी रिक्वेस्ट शार्डिंग रेप्लिकेशन कंसिस्टेंसी विश्वसनीय अर्थात कर्म धर्म सर्वर पूर्ण ऑर्डर ट्रिगर स्क्रीन स्ट्रीम राष्ट्र उत्पन्न सत्यापन चिह्न ब्रह्म द्ध शुद्ध विद्या उद्यम हुआ रुपये गुरु मज़बूत ज़रूरी ज़रूरत शुरू बारूद दरअसल ढूँढना ठीक ड्राइवर फ़्रेमवर्क क्यू डिस्ट्रिब्यूटेड इन्फ्रास्ट्रक्चर आर्किटेक्चर कॉन्फ़िगरेशन स्केलेबिलिटी ऑप्टिमाइज़ लेटेंसी थ्रूपुट पार्टिशन इंडेक्स कैशिंग API-कि server‌में cache-का कैसे?',
  telugu:
    'ప్రతి స్టోర్ ట్రాఫిక్ క్లయింట్ సిస్టమ్ ద్వారా స్థితి క్షణం జ్ఞానం ముఖ్యమైన ప్రశ్న స్పష్టంగా రిక్వెస్ట్ డేటాబేస్ ట్రాన్సాక్షన్ ప్రాక్సీ శార్డింగ్ రెప్లికేషన్ కన్సిస్టెన్సీ అర్థం కార్యక్రమం సర్వర్ ఉన్నాయి చెప్పాలంటే వస్తుంది అవుతుంది ఎక్కువ తక్కువ మళ్ళీ ఇద్దరు మొత్తం సమస్య వ్యవస్థ శ్రీ స్త్రీ రిక్వెస్ట్‌లు సర్వర్‌కి కాష్‌లో డిస్ట్రిబ్యూటెడ్ ఇన్‌ఫ్రాస్ట్రక్చర్ ఆర్కిటెక్చర్ కాన్ఫిగరేషన్ లేటెన్సీ త్రూపుట్ పార్టిషన్ ఇండెక్స్ కాషింగ్ క్యూ గుర్తుంచుకోండి అర్ధం నిర్ణయం ప్రయత్నం విశ్వసనీయ స్క్రీన్ స్ట్రీమ్ రాష్ట్రం దృష్టి కృష్ణ హృదయం ఋషి న్యూస్ మ్యాప్ బ్యాంక్ డ్రైవర్ ఫ్రేమ్‌వర్క్ API-కి server‌లో request‌లు cache‌లో',
  shantell: 'Throughput WebSocket p99 latency, idempotency-key OAuth2 "quoted" (parens) don\'t 1,000,000 req/s 10x MCP-server',
};

/**
 * The faces captions set words in, as the whiteboard design does (wordFace in src/video/design/sketch/captions.ts):
 * [family stack, weight]. What an Indic face does not draw, such as the English of "server‌లో", is drawn by the
 * handwriting that comes next, and what the handwriting lacks by the label font.
 */
const FACES = {
  devanagari: ['"Anek Devanagari", "Shantell Sans", "Anek Latin", sans-serif', 600],
  telugu: ['"Anek Telugu", "Shantell Sans", "Anek Latin", sans-serif', 600],
  shantell: ['"Shantell Sans", "Anek Latin", sans-serif', 700],
};

/** The face of a word, by the first Indic letter in it. */
const faceOf = (word) => {
  for (const char of word) {
    const code = char.codePointAt(0);
    if (code >= 0x0900 && code <= 0x097f) return 'devanagari';
    if (code >= 0x0c00 && code <= 0x0c7f) return 'telugu';
  }
  return 'shantell';
};

// Every word of narration in the repository, written as a caption writes it: cue markers out, the punctuation
// that ends a clause dropped.
const words = {devanagari: new Set(), telugu: new Set(), shantell: new Set()};
const storyboardFiles = [
  ...fs.readdirSync(path.join(root, 'content', 'storyboards')).map((name) => path.join(root, 'content', 'storyboards', name)),
  ...fs.readdirSync(path.join(root, 'tests', 'fixtures')).map((name) => path.join(root, 'tests', 'fixtures', name)),
  path.join(root, 'tests', 'llm', 'written-from-guide.json'),
].filter((file) => file.endsWith('.json'));
for (const file of storyboardFiles) {
  const storyboard = JSON.parse(fs.readFileSync(file, 'utf8'));
  for (const scene of storyboard.scenes ?? []) {
    for (const text of Object.values(scene.narration ?? {})) {
      for (const raw of String(text).replace(/\{[a-z][a-z0-9_-]{0,23}\}/g, ' ').split(/\s+/u)) {
        const word = raw.replace(/[.,;:।]+$/u, '');
        if (word) words[faceOf(word)].add(word);
      }
    }
  }
}
for (const [face, list] of Object.entries(EXTRA)) for (const word of list.split(/\s+/u)) if (word) words[face].add(word);

// The same font files and ranges as src/video/fonts.gen.ts.
const fontFace = (family, pkg, subset, weight) => {
  const range = JSON.parse(fs.readFileSync(path.join(fontsDir, pkg, 'unicode.json'), 'utf8'))[subset];
  const url = `file://${path.join(fontsDir, pkg, 'files', `${pkg}-${subset}-${weight}-normal.woff2`)}`;
  return `@font-face{font-family:"${family}";font-weight:${weight};src:url("${url}") format("woff2");unicode-range:${range};}`;
};
const faces = [
  ...[500, 700, 800].flatMap((weight) => ['latin', 'latin-ext'].map((subset) => fontFace('Anek Latin', 'anek-latin', subset, weight))),
  fontFace('Anek Devanagari', 'anek-devanagari', 'devanagari', 600),
  fontFace('Anek Telugu', 'anek-telugu', 'telugu', 600),
  fontFace('Shantell Sans', 'shantell-sans', 'latin', 700),
];
const lists = Object.fromEntries(Object.entries(words).map(([face, set]) => [face, [...set].sort()]));
const page = `<!doctype html><meta charset="utf-8"><style>${faces.join('')} span{position:absolute;white-space:nowrap;font-size:100px}</style>
<pre id="out">pending</pre><script>
const lists = ${JSON.stringify(lists)};
const faces = ${JSON.stringify(FACES)};
(async () => {
  const result = {};
  for (const [face, [family, weight]] of Object.entries(faces)) {
    await Promise.all(lists[face].map((word) => document.fonts.load(weight + ' 100px ' + family, word)));
    result[face] = {};
    for (const word of lists[face]) {
      const span = document.createElement('span');
      span.style.fontFamily = family;
      span.style.fontWeight = weight;
      span.textContent = word;
      document.body.appendChild(span);
      result[face][word] = Math.round(span.getBoundingClientRect().width * 100) / 10;
      span.remove();
    }
  }
  result.loaded = [...document.fonts].filter((font) => font.status === 'loaded').length;
  document.getElementById('out').textContent = JSON.stringify(result);
})().catch((error) => (document.getElementById('out').textContent = 'ERROR ' + error));
</script>`;

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yts-measure-'));
try {
  const file = path.join(dir, 'measure.html');
  fs.writeFileSync(file, page);
  const dom = execFileSync(browser, ['--headless', '--no-sandbox', '--allow-file-access-from-files', '--virtual-time-budget=30000', '--dump-dom', `file://${file}`], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
    maxBuffer: 64 * 1024 * 1024,
  });
  const text = /<pre id="out">([\s\S]*?)<\/pre>/.exec(dom)?.[1]?.replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
  if (!text || !text.startsWith('{')) throw new Error(`The page did not measure anything: ${text?.slice(0, 200)}`);
  const measured = JSON.parse(text);
  if (measured.loaded < 4) throw new Error(`Only ${measured.loaded} font faces loaded`);
  const fixture = {
    about:
      'Widths in thousandths of an em of words as Chrome sets them in the faces burned-in captions use (scripts/measure-caption-widths.mjs): the narration of every storyboard and a list of technical words.',
    faces: Object.fromEntries(Object.entries(FACES).map(([face, [family, weight]]) => [face, `${family} ${weight}`])),
    devanagari: measured.devanagari,
    telugu: measured.telugu,
    shantell: measured.shantell,
  };
  const out = path.join(root, 'tests', 'fixtures', 'measured', 'caption-widths.json');
  fs.mkdirSync(path.dirname(out), {recursive: true});
  fs.writeFileSync(out, `${JSON.stringify(fixture, null, 1)}\n`);
  console.log(`Wrote ${path.relative(root, out)}: ${Object.entries(lists).map(([face, list]) => `${list.length} ${face}`).join(', ')} words`);
} finally {
  fs.rmSync(dir, {recursive: true, force: true});
}
