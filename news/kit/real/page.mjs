// A clean picture of a real page, with the place of every word on it, so that the marker finds the words by itself:
//   nice node news/kit/real/page.mjs <address> <folder> [--pick <css>] [--drop <css>] [--from <css>] [--to <css>] [--high 700] [--margin 24] [--wide 700] [--zoom 3] [--dark]
// --pick: only this element (an article, a post); --from and --to: from the top of one element to the foot of another; --high: only so much
// from the top (page px); --drop: menus and buttons that go away (what floats over the page goes by itself). It takes nothing away from what the page says. No login, no cookies: a page that asks for them is left alone.
// Writes page.png, words.json ({"size", "words": [{"t", "b": [x, y, w, h]}]}, px of the picture) and credit.json to fill in.
import {spawn} from 'node:child_process';
import {existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join, resolve} from 'node:path';
import {browserPath} from '../render/browser.mjs';

const opt = {};
const words = [];
for (let a = process.argv.slice(2), i = 0; i < a.length; i++)
  a[i] === '--dark' ? (opt.dark = true) : a[i].startsWith('--') ? (opt[a[i].slice(2)] = a[++i]) : words.push(a[i]);
const [url, out] = words;
if (!/^https?:\/\//.test(url ?? '') || !out) {
  console.error(
    'page.mjs <https://...> <folder> [--pick css] [--drop css] [--from css] [--to css] [--high 700] [--margin 24] [--wide 700] [--zoom 3] [--dark]',
  );
  process.exit(1);
}
const browser = await browserPath();
const [wide, zoom] = [Number(opt.wide ?? 700), Number(opt.zoom ?? 3)];

const home = mkdtempSync(join(tmpdir(), 'page-'));
const proxy = process.env.HTTPS_PROXY ?? process.env.https_proxy;
const chrome = spawn(
  browser,
  [
    '--headless',
    '--no-sandbox',
    '--disable-gpu',
    '--hide-scrollbars',
    `--user-data-dir=${home}`,
    '--remote-debugging-port=0',
    `--window-size=${wide},1400`,
    ...(proxy ? [`--proxy-server=${proxy}`] : []),
    'about:blank',
  ],
  {stdio: ['ignore', 'ignore', 'pipe']},
);
const end = (code, text) => {
  if (text) console.error(text);
  chrome.kill('SIGKILL');
  setTimeout(() => {
    rmSync(home, {recursive: true, force: true});
    process.exit(code);
  }, 200);
};
const at = await new Promise((done, no) => {
  let s = '';
  chrome.stderr.on('data', (d) => {
    s += d;
    const m = s.match(/ws:\/\/\S+/);
    if (m) done(m[0]);
  });
  chrome.on('exit', () => no(new Error(`the browser did not start: ${s.slice(-300)}`)));
});
const tabs = await (await fetch(`http://${new URL(at).host}/json`)).json();
const ws = new WebSocket(tabs.find((t) => t.type === 'page').webSocketDebuggerUrl);
await new Promise((r) => {
  ws.onopen = r;
});
let n = 0;
const wait = new Map();
const heard = {};
ws.onmessage = ({data}) => {
  const m = JSON.parse(data);
  if (m.id) {
    const [ok, no] = wait.get(m.id);
    wait.delete(m.id);
    m.error ? no(new Error(m.error.message)) : ok(m.result);
  } else heard[m.method]?.(m.params);
};
const send = (method, params = {}) =>
  new Promise((ok, no) => {
    wait.set(++n, [ok, no]);
    ws.send(JSON.stringify({id: n, method, params}));
  });
const run = async (f, ...args) => {
  const r = await send('Runtime.evaluate', {
    expression: `(${f})(...${JSON.stringify(args)})`,
    returnByValue: true,
    awaitPromise: true,
  });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
  return r.result.value;
};

try {
  await send('Page.enable');
  await send('Network.enable');
  await send('Network.setUserAgentOverride', {userAgent: 'ClaudeCode/1.0 (automated client)'}); // it says what it is
  await send('Emulation.setDeviceMetricsOverride', {width: wide, height: 1400, deviceScaleFactor: zoom, mobile: false});
  if (opt.dark) await send('Emulation.setEmulatedMedia', {features: [{name: 'prefers-color-scheme', value: 'dark'}]});
  let status = 0;
  heard['Network.responseReceived'] = (p) => {
    if (p.type === 'Document' && !status) status = p.response.status;
  };
  const loaded = new Promise((r) => {
    heard['Page.loadEventFired'] = r;
    setTimeout(r, 45000);
  });
  const went = await send('Page.navigate', {url});
  if (went.errorText) throw new Error(`the page did not come: ${went.errorText}`);
  await loaded;
  if (status >= 400) throw new Error(`the page answers ${status}`);
  await new Promise((r) => setTimeout(r, 2500));
  const got = await run((o) => {
    for (const e of o.drop ? document.querySelectorAll(o.drop) : [])
      e.style.setProperty('display', 'none', 'important');
    window.scrollTo(0, 0);
    // what floats over the page (a question about cookies, a bar of buttons) is not the page
    const mine = o.pick && document.querySelector(o.pick);
    for (const e of document.querySelectorAll('body *'))
      if (['fixed', 'sticky'].includes(getComputedStyle(e).position) && !(mine && e.contains(mine)))
        e.style.setProperty('display', 'none', 'important');
    const one = (css, what) => {
      const e = document.querySelector(css);
      if (!e) throw new Error(`nothing on the page is "${css}" (${what})`);
      return e;
    };
    const root = o.pick ? one(o.pick, '--pick') : document.body;
    const r = root.getBoundingClientRect();
    const [top, foot] = [
      o.from ? one(o.from, '--from').getBoundingClientRect().top : r.top,
      o.to ? one(o.to, '--to').getBoundingClientRect().bottom : r.bottom,
    ];
    const m = Number(o.margin ?? 0);
    const [x0, y0, x1] = [Math.max(0, r.left - m), Math.max(0, top - m), Math.min(innerWidth, r.right + m)];
    const box = {x: x0, y: y0, w: x1 - x0, h: Math.min(foot + m - y0, Number(o.high ?? 1e9))};
    const list = [];
    const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let t = walk.nextNode(); t; t = walk.nextNode())
      for (const m of t.textContent.matchAll(/\S+/g)) {
        const range = document.createRange();
        range.setStart(t, m.index);
        range.setEnd(t, m.index + m[0].length);
        const b = range.getBoundingClientRect();
        if (
          b.width < 1 ||
          b.height < 1 ||
          b.top < box.y - 1 ||
          b.bottom > box.y + box.h + 1 ||
          getComputedStyle(t.parentElement).visibility === 'hidden'
        )
          continue;
        list.push({t: m[0], b: [b.left - box.x, b.top - box.y, b.width, b.height]});
      }
    return {box, list, title: document.title};
  }, opt);
  const {box} = got;
  if (box.w * box.h < 5000) throw new Error('what was picked is nearly empty');
  if (box.h * zoom > 9000)
    throw new Error(`the piece is ${Math.round(box.h)} px high: pick a smaller one (--pick, --from, --to)`);
  const shot = await send('Page.captureScreenshot', {
    format: 'png',
    captureBeyondViewport: true,
    clip: {x: box.x, y: box.y, width: box.w, height: box.h, scale: 1},
  });
  mkdirSync(out, {recursive: true});
  // the same bytes are not written again: their date would make finished pictures old
  const put = (name, data) => {
    const [to, now] = [join(out, name), Buffer.from(data)];
    if (!existsSync(to) || !readFileSync(to).equals(now)) writeFileSync(to, now);
  };
  put('page.png', Buffer.from(shot.data, 'base64'));
  put(
    'words.json',
    `${JSON.stringify({size: [Math.round(box.w * zoom), Math.round(box.h * zoom)], words: got.list.map(({t, b}) => ({t, b: b.map((v) => Math.round(v * zoom))}))})}\n`,
  );
  if (!existsSync(join(out, 'credit.json')))
    writeFileSync(
      join(out, 'credit.json'),
      `${JSON.stringify({what: got.title.trim(), url, author: '', date: '', license: '', credit: ''}, null, 1)}\n`,
    );
  console.log(
    `${join(out, 'page.png')}: ${Math.round(box.w * zoom)} x ${Math.round(box.h * zoom)} px, ${got.list.length} words. Look at it, then fill in credit.json`,
  );
  end(0);
} catch (e) {
  end(1, `page: ${e.message.split('\n')[0]}`);
}
