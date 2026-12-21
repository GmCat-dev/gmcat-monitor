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
  { id: 'E:\\', name: 'Seagate (E:)', main: false, external: true, present: true, total: 8e12, free: 7.9e12, used: 0.1e12, pct: 1.2 },
  { id: 'F:\\', name: 'F: drive', main: false, external: false, present: false, total: 0, free: 0, used: 0, pct: 0 }];
await pg.evaluate(p => window.gmRender(p), sample('happy', 'gmcat', { drives: DRV }));
ok(await pg.evaluate(() => document.querySelectorAll('.drive').length) === 0, 'no drive cards while Show drives is off');
for (const theme of ['gmcat', 'plain']) {
  await pg.setViewport({ width: 300, height: 1000 });
  await pg.evaluate(p => window.gmRender(p), sample('happy', theme, { drives: DRV, settings: { ...base, theme, showDrives: true, drives: DRV.map(d => d.id) } }));
  await new Promise(r => setTimeout(r, 300));
  await pg.screenshot({ path: `${out}/panel-${theme}-drives.png` });
  const d = await pg.evaluate(() => [...document.querySelectorAll('.drive')].map(e => ({ n: e.querySelector('.name').textContent,
    v: e.querySelector('.val').textContent, sub: e.querySelector('.sub').textContent, away: e.classList.contains('away') })));
  ok(d.length === 3, `${theme}: 3 drive cards`);
  ok(d[0].n === 'Windows (C:)' && d[0].v === '77%' && /^111\.8 GB free of 476\.8 GB$/.test(d[0].sub), `${theme}: C card ${JSON.stringify(d[0])}`);
  ok(/^7\.2 TB free of 7\.3 TB$/.test(d[1].sub), `${theme}: external card ${d[1].sub}`);
  ok(d[2].away && d[2].v === '–' && d[2].sub === 'Not plugged in', `${theme}: unplugged card ${JSON.stringify(d[2])}`);
  ok(await pg.evaluate(() => { const c = document.querySelectorAll('.card[data-k]'), dr = document.querySelector('.drive');
    return dr.getBoundingClientRect().top > c[2].getBoundingClientRect().bottom; }), `${theme}: drives sit under Swap`);
}
await pg.evaluate(p => window.gmRender(p), sample('happy', 'gmcat', { drives: [DRV[0]], settings: { ...base, showDrives: true, drives: [DRV[0].id] } }));
ok(await pg.evaluate(() => document.querySelectorAll('.drive').length) === 1, 'unpicking drives removes their cards');
await pg.evaluate(p => window.gmRender(p), sample('happy', 'gmcat', { drives: [{ ...DRV[0], name: '<b>x</b>' }], settings: { ...base, showDrives: true } }));
ok(await pg.evaluate(() => document.querySelector('.drive .name').textContent) === '<b>x</b>', 'drive names shown as text, never as code');
await pg.setViewport({ width: 300, height: 720 });
// settings
const sp = await b.newPage(); sp.on('pageerror', e => errs.push(e.message));
await sp.setViewport({ width: 480, height: 760 });
for (const os of ['windows', 'macos']) {
  await sp.goto(base_url + '/settings.html?welcome=1');
  await sp.evaluate((p, os) => window.gmFill({ payload: p, autostart: true, os, version: '0.1.0' }), sample('happy', 'gmcat'), os);
  await sp.screenshot({ path: `${out}/settings-${os}.png`, fullPage: true });
  const s = await sp.evaluate(() => ({ win: !document.querySelector('.win-only').hidden, mac: !document.querySelector('.mac-only').hidden,
    welcome: !document.getElementById('welcome').hidden, where: document.getElementById('where').textContent, theme: document.getElementById('theme').value }));
  ok(s.welcome && s.theme === 'gmcat', `${os} welcome + theme`);
  ok(os === 'windows' ? (s.win && !s.mac && /tray/.test(s.where)) : (s.mac && !s.win && /menu bar/.test(s.where)), `${os} rows ${JSON.stringify(s)}`);
}
// lock switch + "Put back on the side" (only active once the panel was dragged)
await sp.evaluate(p => window.gmFill({ payload: p, autostart: true, os: 'windows', version: '0.2.3' }), sample('happy', 'gmcat'));
ok(await sp.evaluate(() => document.getElementById('putBack').disabled && !document.getElementById('locked').checked), 'put back off when not moved; unlocked by default');
await sp.evaluate(p => window.gmFill({ payload: p, autostart: true, os: 'windows', version: '0.2.3' }),
  sample('happy', 'gmcat', { settings: { ...sample('happy', 'gmcat').settings, pos: [200, 120], locked: true } }));
ok(await sp.evaluate(() => !document.getElementById('putBack').disabled && document.getElementById('locked').checked), 'put back on after a drag; lock shows');
await sp.click('#putBack');
ok(await sp.evaluate(() => document.getElementById('putBack').disabled), 'put back clicked');
await sp.screenshot({ path: `${out}/settings-drag.png`, fullPage: true });
// drive switch + picker dialog
await sp.evaluate(() => { window.gmTestDrives = [
  { id: 'C:\\', name: 'Windows (C:)', main: true, external: false, present: true, total: 512e9, free: 120e9 },
  { id: 'E:\\', name: 'Seagate (E:)', main: false, external: true, present: true, total: 8e12, free: 7.9e12 }]; });
await sp.evaluate(p => window.gmFill({ payload: p, autostart: true, os: 'windows', version: '0.2.5' }), sample('happy', 'gmcat'));
await sp.evaluate(() => window.gmLoadDrives());
ok(await sp.evaluate(() => !document.getElementById('showDrives').checked && document.getElementById('pickDrives').disabled), 'drives off by default; picker button waits for the switch');
await sp.click('#showDrives');
ok(await sp.evaluate(() => !document.getElementById('pickDrives').disabled), 'switch on enables Choose drives');
await sp.click('#pickDrives');
await sp.waitForSelector('.drive-item');
const items = await sp.evaluate(() => [...document.querySelectorAll('.drive-item')].map(e => ({ t: e.textContent, on: e.querySelector('input').checked })));
ok(items.length === 2 && items[0].on && !items[1].on, 'picker: main drive ticked to start ' + JSON.stringify(items));
ok(/Plugged in/.test(items[1].t) && /Main/.test(items[0].t), 'picker tags Main + Plugged in');
await sp.screenshot({ path: `${out}/settings-drives-dialog.png`, fullPage: true });
await sp.click('.drive-item:nth-child(2) input');
ok(await sp.evaluate(() => document.getElementById('drivesPicked').textContent) === 'Windows (C:), Seagate (E:)', 'ticking adds the drive');
await sp.click('.drive-item:nth-child(1) input'); await sp.click('.drive-item:nth-child(2) input');
ok(await sp.evaluate(() => document.querySelector('.drive-item:nth-child(2) input').checked), 'last drive cannot be unticked');
ok(await sp.evaluate(() => document.getElementById('saved').textContent) === 'Keep at least one drive ticked', 'says why');
await sp.keyboard.press('Escape');
ok(await sp.evaluate(() => document.getElementById('drivesDlg').hidden), 'Escape closes the picker');
await sp.screenshot({ path: `${out}/settings-drives.png`, fullPage: true });
ok(errs.length === 0, 'page errors: ' + errs.join(' | '));
await b.close(); srv.close();
console.log(`${pass}/${pass + fail} passed`);
process.exit(fail ? 1 : 0);
