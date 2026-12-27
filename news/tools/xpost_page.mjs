// xpost_page.mjs: opens the official page of one post for websites (platform.twitter.com/embed) in a browser and writes what
// it shows into a JSON file, with a clean picture of the post. xpost.py calls it: node xpost_page.mjs <id> <out.json> [<card.png>]
// Needs Playwright without a browser (playwright-core, Apache-2.0, https://playwright.dev): "npm install" brings it; one that is installed
// for the whole computer is found too. The browser is the one that draws the films. $XPOST_BROWSER: another Chrome.
import {execFileSync} from 'node:child_process';
import fs from 'node:fs';
import {createRequire} from 'node:module';
import path from 'node:path';

const find = () => {
  const here = createRequire(import.meta.url);
  for (const from of [
    here,
    () => createRequire(path.join(execFileSync('npm', ['root', '-g'], {encoding: 'utf8'}).trim(), 'x.js')),
  ]) {
    const need = from === here ? here : from();
    for (const name of ['playwright', 'playwright-core']) {
      try {
        return need(name).chromium;
      } catch {
        // the next place
      }
    }
  }
  console.error('NO PLAYWRIGHT');
  process.exit(9);
};
const chromium = find();
const [id, out, pic] = process.argv.slice(2);
const browser = process.env.XPOST_BROWSER || (await (await import('../kit/render/browser.mjs')).browserPath());
const b = await chromium.launch({
  executablePath: browser,
  args: process.getuid?.() === 0 ? ['--no-sandbox'] : [],
  ...(process.env.HTTPS_PROXY ? {proxy: {server: process.env.HTTPS_PROXY}} : {}),
});
const res = {status: 0, data: null, body: '', card: null, error: ''};
try {
  const c = await b.newContext({
    viewport: {width: 560, height: 2600},
    deviceScaleFactor: 3,
    timezoneId: 'UTC',
    locale: 'en-US',
  });
  const p = await c.newPage();
  let got;
  const wait = new Promise((r) => {
    got = r;
  });
  p.on('response', async (r) => {
    if (!/\/tweet-result\?/.test(r.url())) return;
    res.status = r.status();
    try {
      res.body = await r.text();
      res.data = JSON.parse(res.body);
    } catch {}
    res.body = res.body.slice(0, 300);
    got();
  });
  await p.goto(`https://platform.twitter.com/embed/Tweet.html?dnt=true&id=${id}&theme=light`, {timeout: 40000});
  await Promise.race([wait, p.waitForTimeout(25000)]);
  if (pic && res.data?.id_str) {
    await p.waitForSelector('article time', {timeout: 20000});
    await p.evaluate(() => document.fonts.ready);
    // every picture has to be there; one that does not come in 15 s is told
    res.lack = await p
      .waitForFunction(
        () => {
          const a = [...document.querySelectorAll('article img')];
          return (
            a.every((i) => i.complete && i.naturalWidth) &&
            [...document.querySelectorAll('[data-testid=videoComponent]')].every(
              (v) => v.querySelector('video[poster], img') || /background-image/.test(v.innerHTML),
            )
          );
        },
        null,
        {timeout: 15000},
      )
      .then(
        () => false,
        () => true,
      );
    await p.waitForTimeout(1500);
    res.card = await p.evaluate(() => {
      const top = document.querySelector('article'),
        all = (s) => [...top.querySelectorAll(s)];
      const times = all('time'),
        time = times[times.length - 1];
      // up from x to the largest part that does not hold the date: the whole row of buttons goes, the date stays
      const row = (x) => {
        while (x.parentElement && x.parentElement !== top && !x.parentElement.contains(time)) x = x.parentElement;
        return x;
      };
      const gone = new Set();
      for (const x of all('a[href*="/intent/like"], a[href*="/intent/tweet"]')) gone.add(row(x));
      for (const x of all('a, [role=button]'))
        if (/^(Read (\d|more|the full)|Copy link to post$|Explore what)/i.test(x.innerText.trim())) gone.add(row(x));
      for (const x of all('a[href*="help.x.com"], a[aria-label*="Ads info"]')) gone.add(x);
      for (const x of all('a, [role=button]')) if (/^Watch on (X|Twitter)$/i.test(x.innerText.trim())) gone.add(x);
      for (const x of all('a[href*="/intent/follow"]')) {
        let q = x;
        while (q && !q.previousElementSibling) q = q.parentElement;
        const dot = q?.previousElementSibling;
        if (dot?.innerText.trim() === '\u00b7') gone.add(dot);
        gone.add(x);
      }
      for (const x of gone) if (!x.contains(time)) x.style.setProperty('display', 'none', 'important');
      const o = top.getBoundingClientRect(),
        k = 3,
        box = (r) => [r.x - o.x, r.y - o.y, r.width, r.height].map((v) => Math.round(v * k));
      const words = [],
        walk = document.createTreeWalker(top, NodeFilter.SHOW_TEXT);
      for (let n; (n = walk.nextNode()); )
        for (const m of n.data.matchAll(/\S+/g)) {
          const r = document.createRange();
          r.setStart(n, m.index);
          r.setEnd(n, m.index + m[0].length);
          const q = r.getClientRects()[0];
          if (q && q.width > 1 && q.height > 1 && getComputedStyle(n.parentElement).visibility !== 'hidden')
            words.push({t: m[0], b: box(q)});
        }
      const texts = all('[data-testid=tweetText]'),
        t = texts.length && !(times.length > 1) ? box(texts[0].getBoundingClientRect()) : null;
      return {words, textTo: t ? t[1] + t[3] : null, seen: top.innerText.slice(0, 3000)};
    });
    await p.locator('article').first().screenshot({path: pic});
  } else if (!res.data?.id_str) res.seen = (await p.evaluate(() => document.body.innerText)).slice(0, 400);
} catch (e) {
  res.error = String(e.message).split('\n')[0].slice(0, 200);
}
fs.writeFileSync(out, JSON.stringify(res));
await b.close();
