// Browser test for the desktop panel + settings screens (no Tauri needed): feeds sample numbers, checks the page
// reacts, saves screenshots to tests/out/. Run: node tests/ui_test.mjs   (needs puppeteer)
import { createRequire } from 'module';
import { fileURLToPath } from 'url';
import path from 'path';
import fs from 'fs';
const require = createRequire(import.meta.url);
const puppeteer = require(process.env.PUPPETEER_PATH || 'puppeteer');
const here = path.dirname(fileURLToPath(import.meta.url));
const ui = path.resolve(here, '../ui');
const out = path.join(here, 'out'); fs.mkdirSync(out, { recursive: true });
let pass = 0, fail = 0;
const ok = (c, msg) => { if (c) pass++; else { fail++; console.log('FAIL', msg); } };
const hist = n => Array.from({ length: 90 }, (_, i) => Math.max(0, Math.min(100, n + 20 * Math.sin(i / 7))));
const sample = (mood, theme, extra = {}) => ({
  cpu: 34, cpuAvg: 30, mem: 65, memUsed: 4.6e9, memTotal: 7.6e9, swap: 68, swapUsed: 2.9e9, swapTotal: 4.29e9,
  swapRate: 0.4, swapRateAvg: 0.3, cores: 8, load: 1.33, histCpu: hist(30), histMem: hist(65), histSwap: hist(68), top: [],
  mood, line: { happy: 'Purring along.', overload: 'On fire! Too much going on.', sleepy: 'Napping. All quiet.' }[mood] || 'Working hard.',
  word: 'Normal', settings: { theme, showDesktop: true, side: 'right', scale: 1, refreshSeconds: 2, trayNumbers: true, pinToWallpaper: false, welcomed: true },
  ...extra });
// pages are served over a tiny local web server, so the browser may also run on another machine
// (GM_BROWSER_LAUNCHER = a module with launch(puppeteer, opts), e.g. one that starts the browser elsewhere)
import http from 'http';
const srv = http.createServer((q, r) => {
  const f = path.join(ui, decodeURIComponent(q.url.split('?')[0]));
  if (!f.startsWith(ui) || !fs.existsSync(f)) { r.writeHead(404); return r.end(); }
  const type = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png' }[path.extname(f)] || 'application/octet-stream';
  r.writeHead(200, { 'content-type': type }); fs.createReadStream(f).pipe(r);
});
await new Promise(r => srv.listen(0, '127.0.0.1', r));
const base_url = `http://127.0.0.1:${srv.address().port}`;
const opts = { headless: 'new', args: ['--no-sandbox'] };
const b = process.env.GM_BROWSER_LAUNCHER ? await require(process.env.GM_BROWSER_LAUNCHER).launch(puppeteer, opts) : await puppeteer.launch(opts);
const errs = [];
const pg = await b.newPage(); pg.on('pageerror', e => errs.push(e.message));
await pg.setViewport({ width: 300, height: 720 });
await pg.goto(base_url + '/panel.html');
for (const [mood, theme] of [['happy', 'gmcat'], ['overload', 'gmcat'], ['sleepy', 'gmcat'], ['happy', 'plain']]) {
  await pg.evaluate(p => window.gmRender(p), sample(mood, theme));
  await new Promise(r => setTimeout(r, 450));
  await pg.evaluate(() => document.body.style.background = '#6b2a5a'); // stand-in wallpaper for the screenshot
  await pg.screenshot({ path: `${out}/panel-${theme}-${mood}.png` });
  const st = await pg.evaluate(() => ({ cls: document.getElementById('panel').className, src: document.getElementById('cat').getAttribute('src'),
    line: document.getElementById('line').textContent, vals: [...document.querySelectorAll('.val')].map(v => v.textContent) }));
  ok(st.cls.includes(theme), `${mood}/${theme} class ${st.cls}`);
  ok(theme !== 'gmcat' || st.src === `art/${mood}.png`, `${mood} art ${st.src}`);
  ok(JSON.stringify(st.vals) === '["34%","65%","68%"]', `values ${st.vals}`);
  ok(theme === 'gmcat' ? st.line.length > 5 : st.line.startsWith('System ·'), `line ${st.line}`);
}
// Sage: her own pictures for every mood, and back to GmCat
for (const [friend, dir] of [['sage', 'art/sage/'], ['biscuit', 'art/biscuit/'], ['gmcat', 'art/'], [undefined, 'art/']]) for (const mood of ['sleepy', 'happy', 'busy', 'stressed', 'overload', 'swapping']) {
  await pg.evaluate(p => window.gmRender(p), sample(mood, 'gmcat', { settings: { ...sample(mood, 'gmcat').settings, friend } }));
  await new Promise(r => setTimeout(r, 450));
  const c = await pg.evaluate(() => { const i = document.getElementById('cat'); return [i.getAttribute('src'), i.naturalWidth]; });
  ok(c[0] === dir + mood + '.png' && c[1] > 0, `${friend} ${mood}: ${c}`);
  if (friend && friend !== 'gmcat') await pg.screenshot({ path: `${out}/panel-${friend}-${mood}.png` });
}
await pg.evaluate(p => window.gmRender(p), sample('happy', 'gmcat', { swapTotal: 0, swap: 0 }));
ok(await pg.evaluate(() => document.querySelectorAll('.val')[2].textContent) === '–', 'no swap shows a dash');
await pg.evaluate(p => window.gmRender(p), sample('happy', 'gmcat', { settings: { ...sample('happy', 'gmcat').settings, scale: 0.7 } }));
ok(await pg.evaluate(() => document.getElementById('panel').getBoundingClientRect().width) < 200, 'scale 0.7 shrinks the panel');
// dragging: pressing the panel asks the app to move it, unless locked or pinned
const press = async () => { await pg.mouse.move(150, 300); await pg.mouse.down(); await pg.mouse.up(); return pg.evaluate(() => window.gmDragAsked || 0); };
const base = sample('happy', 'gmcat').settings;
await pg.evaluate(p => window.gmRender(p), sample('happy', 'gmcat'));
let n0 = await pg.evaluate(() => window.gmDragAsked || 0);
ok(await press() === n0 + 1, 'press on the panel starts a drag');
ok(await pg.evaluate(() => getComputedStyle(document.getElementById('panel')).cursor) === 'grab', 'grab hand on the panel');
await pg.evaluate(p => window.gmRender(p), sample('happy', 'gmcat', { settings: { ...base, locked: true } }));
n0 = await pg.evaluate(() => window.gmDragAsked || 0);
ok(await press() === n0, 'locked panel does not drag');
await pg.evaluate(p => window.gmRender(p), sample('happy', 'gmcat', { settings: { ...base, pinToWallpaper: true } }));
ok(await press() === n0, 'pinned panel does not drag');
// drive cards under Swap (only when "Show drives" is on)
const DRV = [
  { id: 'C:\\', name: 'Windows (C:)', main: true, external: false, present: true, total: 512e9, free: 120e9, used: 392e9, pct: 76.6 },
  { id: 'E:\\', name: 'Seagate (E:)', main: false, external: true, present: true, total: 8e12, free: 7.9e12, used: 0.1e12, pct: 1.2, busy: true },
  { id: 'F:\\', name: 'F: drive', main: false, external: false, present: false, total: 0, free: 0, used: 0, pct: 0 }];
await pg.evaluate(p => window.gmRender(p), sample('happy', 'gmcat', { drives: DRV }));
ok(await pg.evaluate(() => document.querySelectorAll('.drive').length) === 0, 'no drive cards while Show drives is off');
for (const theme of ['gmcat', 'plain']) {
  await pg.setViewport({ width: 300, height: 1000 });
  await pg.evaluate(p => window.gmRender(p), sample('happy', theme, { drives: DRV, settings: { ...base, theme, showDrives: true, drives: DRV.map(d => d.id) } }));
  await new Promise(r => setTimeout(r, 300));
  await pg.screenshot({ path: `${out}/panel-${theme}-drives.png` });
  const d = await pg.evaluate(() => [...document.querySelectorAll('.drive')].map(e => ({ n: e.querySelector('.name').textContent,
    v: e.querySelector('.val').textContent, sub: e.querySelector('.free').textContent, io: e.querySelector('.io').textContent,
    oneLine: [...e.querySelectorAll('.sub span')].every(x => x.getBoundingClientRect().right <= e.getBoundingClientRect().right - 4) &&
      (!e.querySelector('.io').textContent || e.querySelector('.io').getBoundingClientRect().top >= e.querySelector('.free').getBoundingClientRect().bottom - 1), away: e.classList.contains('away') })));
  ok(d.length === 3, `${theme}: 3 drive cards`);
  ok(d[0].n === 'Windows (C:)' && d[0].v === '77%' && /^111\.8 GB free of 476\.8 GB$/.test(d[0].sub), `${theme}: C card ${JSON.stringify(d[0])}`);
  ok(/^7\.2 TB free of 7\.3 TB$/.test(d[1].sub), `${theme}: external card ${d[1].sub}`);
  ok(d[2].away && d[2].v === '–' && d[2].sub === 'Not plugged in', `${theme}: unplugged card ${JSON.stringify(d[2])}`);
  ok(d[0].io === 'Not in use' && d[1].io === 'In use' && d[2].io === '', `${theme}: In use / Not in use ${d.map(x => x.io)}`);
  ok(d.every(x => x.oneLine), `${theme}: In use sits under the free space, inside the card`);
  ok(await pg.evaluate(() => { const c = document.querySelectorAll('.card[data-k]'), dr = document.querySelector('.drive');
    return dr.getBoundingClientRect().top > c[2].getBoundingClientRect().bottom; }), `${theme}: drives sit under Swap`);
}
await pg.evaluate(p => window.gmRender(p), sample('happy', 'gmcat', { drives: [DRV[0]], settings: { ...base, showDrives: true, drives: [DRV[0].id] } }));
ok(await pg.evaluate(() => document.querySelectorAll('.drive').length) === 1, 'unpicking drives removes their cards');
await pg.evaluate(p => window.gmRender(p), sample('happy', 'gmcat', { drives: [{ ...DRV[0], name: '<b>x</b>' }], settings: { ...base, showDrives: true } }));
ok(await pg.evaluate(() => document.querySelector('.drive .name').textContent) === '<b>x</b>', 'drive names shown as text, never as code');
// temperatures + graphics cards
const GPU = [
  { id: 'a#0', name: 'RTX 3070 Ti Laptop', asleep: false, usage: 99, temp: 76, memUsed: 2.1e9, memTotal: 8.59e9, power: 124.9, fan: null, hist: hist(75) },
  { id: 'b#0', name: '<i>Intel UHD Graphics 770</i>', asleep: true, usage: null, temp: null, memUsed: null, memTotal: null, power: null, fan: null, hist: [0, 0] }];
await pg.evaluate(p => window.gmRender(p), sample('happy', 'gmcat', { gpus: GPU }));
ok(await pg.evaluate(() => document.querySelectorAll('.gpu').length === 0 && document.querySelector('.temp').textContent === ''), 'no graphics cards while the switch is off, no temperature when unknown');
for (const theme of ['gmcat', 'plain']) {
  await pg.setViewport({ width: 300, height: 1150 });
  await pg.evaluate(p => window.gmRender(p), sample('happy', theme, { cpu: 100, cpuTemp: 91, gpus: GPU, drives: [DRV[0]], settings: { ...base, theme, showGpu: true, showDrives: true, drives: [DRV[0].id] } }));
  await new Promise(r => setTimeout(r, 300));
  await pg.screenshot({ path: `${out}/panel-${theme}-gpu.png` });
  const g = await pg.evaluate(() => [...document.querySelectorAll('.gpu')].map(e => ({ t: e.querySelector('.temp').textContent, v: e.querySelector('.gval').textContent, m: e.querySelector('.model').textContent, more: e.querySelector('.more').textContent, h: e.getBoundingClientRect().height,
    fits: [...e.querySelectorAll('.top span, .sub')].every(x => x.scrollWidth <= x.clientWidth + 1 || getComputedStyle(x).display === 'inline') && e.querySelector('.gval').getBoundingClientRect().right <= e.getBoundingClientRect().right })));
  ok(g.length === 2 && g[0].t === '76°C' && g[0].v === '99%' && g[0].more === '2.0 of 8.0 GB · 125 W', `${theme}: card ${JSON.stringify(g[0])}`);
  ok(g[1].v === '–' && g[1].more === 'Asleep to save power' && g[1].m.startsWith('<i>'), `${theme}: sleeping card ${JSON.stringify(g[1])}`);
  ok(g[0].fits && g[0].h <= 138, `${theme}: fits the panel, height ${g[0].h}`);
  const c = await pg.evaluate(() => { const e = document.querySelector('.card[data-k=cpu]'), n = e.querySelector('.name').getBoundingClientRect(), t = e.querySelector('.temp').getBoundingClientRect(), v = e.querySelector('.val').getBoundingClientRect(); return { t: e.querySelector('.temp').textContent, order: n.right <= t.left && t.right <= v.left }; });
  ok(c.t === '91°C' && c.order, `${theme}: processor temperature between name and % ${JSON.stringify(c)}`);
  ok(await pg.evaluate(() => { const y = s => document.querySelector(s).getBoundingClientRect().top; return y('[data-k=swap]') < y('.gpu') && y('.gpu') < y('.drive'); }), `${theme}: Swap, graphics, drives`);
}
await pg.evaluate(p => window.gmRender(p), sample('happy', 'gmcat', { cpuTemp: 62.4, gpus: [GPU[0]], settings: { ...base, showGpu: true, fahrenheit: true } }));
ok(await pg.evaluate(() => [...document.querySelectorAll('.temp')].map(e => e.textContent).join()) === '144°F,169°F', 'Fahrenheit');
await pg.setViewport({ width: 300, height: 720 });
// settings
const sp = await b.newPage(); sp.on('pageerror', e => errs.push(e.message));
await sp.setViewport({ width: 480, height: 760 });
const fillS = async (extra = {}, os = 'windows', ver = '0.2.5') => sp.evaluate((p, os, ver) => window.gmFill({ payload: p, autostart: true, os, version: ver }),
  sample('happy', 'gmcat', { settings: { ...sample('happy', 'gmcat').settings, ...extra } }), os, ver);
for (const os of ['windows', 'macos']) {
  await sp.goto(base_url + '/settings.html?welcome=1');
  await fillS({}, os);
  await sp.screenshot({ path: `${out}/settings-${os}.png`, fullPage: true });
  const s = await sp.evaluate(() => ({ win: !document.querySelector('.win-only').hidden, mac: !document.querySelector('.mac-only').hidden,
    welcome: !document.getElementById('welcome').hidden, where: document.getElementById('where').textContent,
    theme: document.querySelector('input[name=theme]:checked').value, ver: document.getElementById('ver').textContent }));
  ok(s.welcome && s.theme === 'gmcat' && s.ver === 'Version 0.2.5', `${os} welcome + theme + version`);
  ok(os === 'windows' ? (s.win && !s.mac && /tray/.test(s.where)) : (s.mac && !s.win && /menu bar/.test(s.where)), `${os} rows ${JSON.stringify(s)}`);
}
await sp.goto(base_url + '/settings.html');
await fillS();
ok(await sp.evaluate(() => [...document.querySelectorAll('.group-title')].map(e => e.textContent).join('|')) === 'Look|Desktop panel|Graphics and heat|Drives|General|Updates', 'six groups in order');
// dependent rows dim when their switch is off
await fillS({ showDesktop: false });
ok(await sp.evaluate(() => [...document.querySelectorAll('[data-needs=showDesktop]')].every(e => e.classList.contains('off'))), 'panel rows dim when the panel is off');
await fillS();
ok(await sp.evaluate(() => document.getElementById('putBack').disabled && !document.querySelector('[data-key=locked]').checked), 'put back off when not moved; unlocked by default');
await fillS({ pos: [200, 120], locked: true });
ok(await sp.evaluate(() => !document.getElementById('putBack').disabled && document.querySelector('[data-key=locked]').checked), 'put back on after a drag; lock shows');
// the Cat row: picks a cat, shows her at the top, dims in the plain style
await fillS({ friend: 'sage' });
ok(await sp.evaluate(() => document.querySelector('input[name=friend]:checked').value === 'sage' && document.getElementById('logo').getAttribute('src') === 'art/sage/happy.png'), 'Sage picked and shown at the top');
await sp.screenshot({ path: `${out}/settings-sage.png` });
await sp.click('input[name=friend][value=biscuit]');
ok(await sp.evaluate(() => document.getElementById('logo').getAttribute('src') === 'art/biscuit/happy.png' && document.documentElement.scrollWidth <= innerWidth), 'Biscuit picked; the row fits');
await sp.screenshot({ path: `${out}/settings-biscuit.png` });
await sp.click('input[name=friend][value=gmcat]');
ok(await sp.evaluate(() => document.getElementById('logo').getAttribute('src') === 'art/happy.png'), 'tapping GmCat brings her back');
await fillS({ theme: 'plain' });
ok(await sp.evaluate(() => document.getElementById('catRow').classList.contains('off') && document.querySelector('input[name=friend]').disabled), 'no cat choice in the plain style');
await fillS({ pos: [200, 120], locked: true });
await sp.click('#putBack');
ok(await sp.evaluate(() => document.getElementById('putBack').disabled), 'put back clicked');
await sp.click('input[name=theme][value=plain]');
ok(await sp.evaluate(() => document.getElementById('saved').textContent) === 'Saved ✓', 'style switch saves');
// graphics and heat
ok(await sp.evaluate(() => !document.querySelector('[data-key=showGpu]').checked && document.querySelector('input[name=unit]:checked').value === 'c'), 'graphics off and °C to start');
await sp.evaluate(() => { window.gmTestGpus = []; return window.gmLoadGpus(); });
ok(/No graphics card here/.test(await sp.evaluate(() => document.getElementById('gpuList').textContent)), 'says when there is no card');
await sp.evaluate(() => { window.gmTestGpus = [{ id: 'a#0', name: 'RTX 4070' }]; return window.gmLoadGpus(); });
ok(await sp.evaluate(() => document.getElementById('gpuList').textContent) === '', 'one card needs no list');
await sp.evaluate(() => { window.gmTestGpus = [{ id: 'a#0', name: 'RTX 4070' }, { id: 'b#0', name: 'Intel UHD Graphics' }]; return window.gmLoadGpus(); });
await sp.click('[data-key=showGpu]'); await sp.click('[data-gpu="1"]');
ok(await sp.evaluate(() => !document.querySelector('[data-gpu="1"]').checked && document.querySelector('[data-gpu="0"]').checked), 'a second card can be switched off');
await sp.click('input[name=unit][value=f]');
ok(await sp.evaluate(() => document.getElementById('saved').textContent) === 'Saved ✓', 'unit saves');
await sp.screenshot({ path: `${out}/settings-gpu.png`, fullPage: true });
// drive switch + picker dialog
await sp.evaluate(() => { window.gmTestDrives = [
  { id: 'C:\\', name: 'Windows (C:)', main: true, external: false, present: true, total: 512e9, free: 120e9 },
  { id: 'E:\\', name: 'Seagate (E:)', main: false, external: true, present: true, total: 8e12, free: 7.9e12 }]; });
await fillS();
await sp.evaluate(() => window.gmLoadDrives());
ok(await sp.evaluate(() => !document.querySelector('[data-key=showDrives]').checked && document.getElementById('pickDrives').disabled), 'drives off by default; picker waits for the switch');
await sp.click('[data-key=showDrives]');
ok(await sp.evaluate(() => !document.getElementById('pickDrives').disabled), 'switch on enables Which drives');
await sp.click('#pickDrives');
await sp.waitForSelector('.drive-item');
const items = await sp.evaluate(() => [...document.querySelectorAll('.drive-item')].map(e => ({ t: e.textContent, on: e.querySelector('input').checked })));
ok(items.length === 2 && items[0].on && !items[1].on, 'picker: main drive ticked to start ' + JSON.stringify(items));
ok(/Plugged in/.test(items[1].t) && /Main/.test(items[0].t), 'picker tags Main + Plugged in');
await sp.screenshot({ path: `${out}/settings-drives-dialog.png` });
await sp.click('.drive-item:nth-child(2) input');
ok(await sp.evaluate(() => document.getElementById('drivesPicked').textContent) === 'Windows (C:), Seagate (E:)', 'ticking adds the drive');
await sp.click('.drive-item:nth-child(1) input'); await sp.click('.drive-item:nth-child(2) input');
ok(await sp.evaluate(() => document.querySelector('.drive-item:nth-child(2) input').checked), 'last drive cannot be unticked');
ok(await sp.evaluate(() => document.getElementById('saved').textContent) === 'Keep at least one drive ticked', 'says why');
await sp.keyboard.press('Escape');
ok(await sp.evaluate(() => document.getElementById('drivesDlg').hidden), 'Escape closes the picker');
// updates: nothing happens until the button is pressed
await sp.evaluate(() => { window.gmChecks = 0; window.gmTestUpdate = { check: () => { window.gmChecks++; return Promise.resolve(window.gmNext); }, install: () => window.gmInstall() }; });
const st = () => sp.evaluate(() => ({ state: document.getElementById('update').dataset.state, title: document.getElementById('updTitle').textContent,
  sub: document.getElementById('updSub').textContent, found: !document.getElementById('found').hidden,
  install: !document.getElementById('installBtn').hidden, dl: !document.getElementById('downloadBtn').hidden, skip: !document.getElementById('skipBtn').hidden,
  installText: document.getElementById('installBtn').textContent, checks: window.gmChecks }));
let u = await st();
ok(u.state === 'idle' && u.title === 'Version 0.2.5' && u.checks === 0, 'no check until pressed ' + JSON.stringify(u));
await sp.evaluate(() => { window.gmNext = { current: '0.2.5', available: false }; });
await sp.click('#checkBtn');
await new Promise(r => setTimeout(r, 300));
u = await st();
ok(u.state === 'checking' && u.checks === 1, 'pressing shows the checking animation');
ok(await sp.evaluate(() => getComputedStyle(document.querySelector('.ring')).animationName) === 'spin', 'ring spins while checking');
await sp.screenshot({ path: `${out}/settings-updates-checking.png`, clip: await sp.evaluate(() => { const r = document.getElementById('g-updates').getBoundingClientRect(); return { x: 0, y: r.top + scrollY - 10, width: 480, height: 200 }; }) });
await new Promise(r => setTimeout(r, 1200));
u = await st();
ok(u.state === 'uptodate' && u.title === "You're up to date", 'up to date ' + JSON.stringify(u));
await sp.evaluate(() => { window.gmNext = { current: '0.2.5', available: true, version: '0.2.6', notes: 'Drive space.\nCheck for updates.', canInstall: true }; });
await sp.click('#checkBtn'); await new Promise(r => setTimeout(r, 1500));
u = await st();
ok(!(await sp.evaluate(() => document.getElementById('checkBtn').classList.contains('primary'))), 'one main button: Check again goes quiet');
ok(u.state === 'found' && u.found && u.install && u.skip && !u.dl && u.title === 'Version 0.2.6 is ready', 'update found: Install / Skip / Not now ' + JSON.stringify(u));
await sp.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
await sp.screenshot({ path: `${out}/settings-updates-found.png` });
await sp.click('#skipBtn');
u = await st();
ok(!u.found && /Skipped 0\.2\.6/.test(u.sub), 'skip hides it');
await sp.evaluate(() => { window.gmNext = { current: '0.2.5', available: true, version: '0.2.6', skipped: true, canInstall: true }; });
await sp.click('#checkBtn'); await new Promise(r => setTimeout(r, 1500));
u = await st();
ok(u.found && !u.skip && u.installText === 'Install anyway' && /skip/.test(u.sub), 'a skipped version can still be installed ' + JSON.stringify(u));
await sp.click('#laterBtn');
ok(!(await st()).found, 'Not now closes it');
await sp.evaluate(() => { window.gmNext = { current: '0.2.5', available: true, version: '0.2.6', canInstall: false }; });
await sp.click('#checkBtn'); await new Promise(r => setTimeout(r, 1500));
u = await st();
ok(!u.install && u.dl, 'a copy that cannot update itself offers the download page');
await sp.evaluate(() => { window.gmNext = { current: '0.2.5', available: true, version: '0.2.6', canInstall: true };
  window.gmInstall = () => new Promise(r => { window.gmDone = r; }); });
await sp.click('#checkBtn'); await new Promise(r => setTimeout(r, 1500));
await sp.click('#installBtn');
await sp.evaluate(() => window.gmProgress({ done: 4e6, total: 1e7 }));
u = await st();
ok(u.sub === 'Downloading… 40%' && await sp.evaluate(() => document.querySelector('#dlBar span').style.width) === '40%', 'download progress shows');
await sp.screenshot({ path: `${out}/settings-updates-downloading.png` });
await sp.evaluate(() => window.gmDone());
await new Promise(r => setTimeout(r, 100));
ok((await st()).title === 'Installing…', 'then installing + restart');
await sp.evaluate(() => { window.gmNext = { current: '0.2.5', error: "Couldn't reach GitHub. Check your internet and try again." }; });
await sp.evaluate(() => { document.getElementById('checkBtn').disabled = false; });
await sp.click('#checkBtn'); await new Promise(r => setTimeout(r, 1500));
u = await st();
ok(u.state === 'error' && /internet/.test(u.sub), 'offline shows a plain message');
// whole window, light and dark
await sp.goto(base_url + '/settings.html');
await sp.evaluate(() => { window.gmTestDrives = [{ id: 'C:\\', name: 'Windows (C:)', main: true, present: true, total: 512e9, free: 120e9 },
  { id: 'E:\\', name: 'Seagate (E:)', external: true, present: true, total: 8e12, free: 7.9e12 }]; });
await sp.evaluate(() => window.gmLoadDrives());
await fillS({ showDrives: true, drives: ['C:\\', 'E:\\'] });
await sp.screenshot({ path: `${out}/settings-light.png`, fullPage: true });
await sp.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: 'dark' }]);
await sp.screenshot({ path: `${out}/settings-dark.png`, fullPage: true });
await sp.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: 'light' }]);
ok(errs.length === 0, 'page errors: ' + errs.join(' | '));
await b.close(); srv.close();
console.log(`${pass}/${pass + fail} passed`);
process.exit(fail ? 1 : 0);
