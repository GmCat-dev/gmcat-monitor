'use strict';
/* GmCat Monitor: CPU, memory and swap in the top bar and on the desktop.
 * GmCat look: a mood cat that follows how busy the computer is. Plain look: no cat.
 * Reads /proc only (no extra programs). GNOME Shell 3.36. */

const { GObject, St, Clutter, Gio, GLib } = imports.gi;
const ByteArray = imports.byteArray;
const Main = imports.ui.main;
const PanelMenu = imports.ui.panelMenu;
const PopupMenu = imports.ui.popupMenu;
const Util = imports.misc.util;
const ModalDialog = imports.ui.modalDialog;
const ExtensionUtils = imports.misc.extensionUtils;
const Me = ExtensionUtils.getCurrentExtension();
const Launchers = Me.imports.launchers;
const Drives = Me.imports.drives;
const Sensors = Me.imports.sensors;

const HISTORY = 90;           // samples kept for the desktop graphs
const MOOD_LINES = {
    sleepy:   ['Napping. All quiet.',            'Idle'],
    happy:    ['Purring along.',                 'Normal'],
    busy:     ['Working hard.',                  'Busy'],
    stressed: ['Getting sweaty…',                'Heavy'],
    overload: ['On fire! Too much going on.',    'Overloaded'],
    swapping: ['Swap is making me queasy.',      'Swapping a lot'],
};
// the friends' own lines; a missing one is shared with GmCat
const FRIEND_LINES = { gmcat: {}, sage: { // the night side of GmCat
    sleepy: 'GN. All quiet.', happy: 'Calm as moonlight.', busy: 'Working the night shift.', stressed: 'Long night. Getting sweaty…',
}, biscuit: { // the reporter of the GM Gazette
    sleepy: 'Slow news day. Napping.', happy: 'Good news: all is calm.', busy: 'Busy day in the newsroom.', stressed: 'Extra! Getting sweaty…',
    overload: "Front page: I'm on fire!", swapping: 'Swap story: I feel queasy.',
} };
let _friend = 'gmcat';        // who the mood cat is: gmcat, sage or biscuit (Settings > Cat)
const moodLine = mood => FRIEND_LINES[_friend][mood] || MOOD_LINES[mood][0];
const MOOD_ACCENT = {
    sleepy: '#8f93b8', happy: '#b8bde8', busy: '#7fb6ff',
    stressed: '#f2c14e', overload: '#ef5b5b', swapping: '#8fdc5a',
};

function readText(path) {
    const [ok, bytes] = GLib.file_get_contents(path);
    return ok ? ByteArray.toString(bytes) : '';
}

function levelColor(pct) {
    if (pct < 60) return [0.37, 0.82, 0.41];
    if (pct < 80) return [0.95, 0.76, 0.31];
    if (pct < 92) return [0.94, 0.54, 0.29];
    return [0.94, 0.36, 0.36];
}

function gb(bytes) { return (bytes / 1073741824).toFixed(1); }

/* ---------- reading the numbers ---------- */
class Stats {
    constructor() {
        this._prevCpu = null;
        this._prevSwap = null;
        this.cpu = 0; this.cpuAvg = 0; this.mem = 0; this.swap = 0;
        this.memUsed = 0; this.memTotal = 0; this.swapUsed = 0; this.swapTotal = 0;
        this.swapRate = 0; this.load = [0, 0, 0];
        this.cores = GLib.get_num_processors();
        this.hist = { cpu: [], mem: [], swap: [] };
        this._heat = new Sensors.CpuHeat();
        this.cpuTemp = null;
    }

    update() {
        const now = GLib.get_monotonic_time() / 1e6;
        const f = readText('/proc/stat').split('\n')[0].trim().split(/\s+/).slice(1, 9).map(Number);
        const idle = f[3] + (f[4] || 0);
        const total = f.reduce((a, b) => a + b, 0);
        if (this._prevCpu) {
            const dt = total - this._prevCpu.total, di = idle - this._prevCpu.idle;
            this.cpu = dt > 0 ? Math.max(0, Math.min(100, 100 * (dt - di) / dt)) : 0;
        }
        this._prevCpu = { total, idle };

        const mi = {};
        for (const l of readText('/proc/meminfo').split('\n')) {
            const m = l.match(/^(\w+):\s+(\d+)/);
            if (m) mi[m[1]] = Number(m[2]) * 1024;
        }
        this.memTotal = mi.MemTotal;
        this.memAvail = mi.MemAvailable;
        this.memUsed = mi.MemTotal - mi.MemAvailable;
        this.mem = 100 * this.memUsed / this.memTotal;
        this.swapTotal = mi.SwapTotal || 0;
        this.swapUsed = this.swapTotal - (mi.SwapFree || 0);
        this.swap = this.swapTotal ? 100 * this.swapUsed / this.swapTotal : 0;

        // swap traffic (pages moved in + out per second) -> MB/s
        const vm = readText('/proc/vmstat');
        const pin = Number((vm.match(/^pswpin (\d+)/m) || [0, 0])[1]);
        const pout = Number((vm.match(/^pswpout (\d+)/m) || [0, 0])[1]);
        if (this._prevSwap) {
            const sec = Math.max(0.5, now - this._prevSwap.t);
            this.swapRate = ((pin + pout) - this._prevSwap.pages) * 4096 / 1048576 / sec;
        }
        this._prevSwap = { pages: pin + pout, t: now };
        this._swapRates = (this._swapRates || []).concat([this.swapRate]).slice(-3);
        this.swapRateAvg = this._swapRates.reduce((a, b) => a + b, 0) / this._swapRates.length;

        this.cpuTemp = this._heat.read();
        this.load = readText('/proc/loadavg').split(' ').slice(0, 3).map(Number);

        for (const [k, v] of [['cpu', this.cpu], ['mem', this.mem], ['swap', this.swap]]) {
            const h = this.hist[k];
            h.push(v);
            if (h.length > HISTORY) h.shift();
        }
        const last = this.hist.cpu.slice(-3);
        this.cpuAvg = last.reduce((a, b) => a + b, 0) / last.length;
    }
}

/* The cat changes mood only after the new mood holds for 2 updates (no flicker). */
class MoodKeeper {
    constructor() { this.mood = 'happy'; this._cand = null; this._count = 0; this._quietSince = null; }

    judge(s) {
        const c = s.cpuAvg, m = s.mem;
        const now = GLib.get_monotonic_time() / 1e6;
        if (c < 6 && m < 75) { if (this._quietSince === null) this._quietSince = now; }
        else this._quietSince = null;
        let want;
        // queasy only when swap is really busy (data moving), or memory AND swap are both nearly full
        if (s.swapRateAvg > 1.0 || (s.swap >= 80 && m >= 88)) want = 'swapping';
        else if (c >= 90 || m >= 96) want = 'overload';
        else if (c >= 65 || m >= 90) want = 'stressed';
        else if (c >= 30 || m >= 82) want = 'busy';
        else if (this._quietSince !== null && now - this._quietSince >= 30) want = 'sleepy';
        else want = 'happy';
        if (want === this.mood) { this._cand = null; return this.mood; }
        if (want === this._cand) this._count++;
        else { this._cand = want; this._count = 1; }
        if (this._count >= 2) { this.mood = want; this._cand = null; }
        return this.mood;
    }
}

const _icons = {};
function moodIcon(mood) {
    const file = _friend === 'gmcat' ? mood : `${_friend}/${mood}`;
    if (!_icons[file])
        _icons[file] = Gio.FileIcon.new(Gio.File.new_for_path(`${Me.path}/art/${file}.png`));
    return _icons[file];
}

const _shown = new WeakMap();
function setMoodIcon(icon, mood) {
    if (_shown.get(icon) === mood) return;
    const first = !_shown.has(icon);
    _shown.set(icon, mood);
    if (first) { icon.gicon = moodIcon(mood); return; }
    icon.remove_all_transitions();
    icon.ease({
        opacity: 0, duration: 140, mode: Clutter.AnimationMode.EASE_OUT_QUAD,
        onComplete: () => {
            icon.gicon = moodIcon(mood);
            icon.ease({ opacity: 255, duration: 220, mode: Clutter.AnimationMode.EASE_OUT_QUAD });
        },
    });
}

/* Apps using the most memory (grouped by program name). Read only when the menu opens. */
function topApps(n) {
    const sums = {};
    let en;
    try {
        en = Gio.File.new_for_path('/proc').enumerate_children('standard::name', Gio.FileQueryInfoFlags.NONE, null);
    } catch (e) { return []; }
    let info;
    while ((info = en.next_file(null)) !== null) {
        const pid = info.get_name();
        if (!/^\d+$/.test(pid)) continue;
        try {
            const st = readText(`/proc/${pid}/status`);
            const name = (st.match(/^Name:\s+(.+)$/m) || [])[1];
            const rss = (st.match(/^VmRSS:\s+(\d+)/m) || [])[1];
            if (name && rss) { const k = prettyName(name); sums[k] = (sums[k] || 0) + Number(rss) * 1024; }
        } catch (e) { /* process ended */ }
    }
    en.close(null);
    return Object.entries(sums).sort((a, b) => b[1] - a[1]).slice(0, n);
}

function prettyName(n) {
    const map = { 'brave': 'Brave', 'chrome': 'Chrome', 'gnome-shell': 'Desktop (GNOME)', 'Xorg': 'Display (Xorg)',
        'node': 'Node', 'node-MainThread': 'Node', 'claude.exe': 'Claude Code', 'python3': 'Python', 'firefox': 'Firefox', 'code': 'VS Code', 'claude': 'Claude Code' };
    return map[n] || n;
}


/* ---------- Clear swap: in-shell dialog with safety checks ---------- */
function sizeText(b) { return b >= 1073741824 ? `${gb(b)} GB` : `${Math.max(0, Math.round(b / 1048576))} MB`; }

/* What clearing would mean right now. Clearing moves everything in swap back into memory,
 * so it needs that much free memory plus a safety cushion. */
function swapCheck(s) {
    const cushion = Math.max(1073741824, 0.10 * s.memTotal);
    const spare = s.memAvail - s.swapUsed;
    let state;
    if (!s.swapTotal) state = 'none';
    else if (s.swapUsed < 50 * 1048576) state = 'empty';
    else if (spare < cushion) state = 'unsafe';
    else state = 'safe';
    const mins = s.swapUsed / (30 * 1048576) / 60;   // swapoff reads scattered pages: ~30 MB/s
    const time = mins < 1 ? 'under a minute' : `about ${Math.ceil(mins)} minute${Math.ceil(mins) > 1 ? 's' : ''}`;
    return { state, cushion, spare, time };
}

const ClearSwapDialog = GObject.registerClass(
class GmCatClearSwapDialog extends ModalDialog.ModalDialog {
    _init(ext, onClear) {
        super._init({ styleClass: 'gmm-swap-dialog' });
        this._ext = ext; this._onClear = onClear;
        const box = new St.BoxLayout({ vertical: true, style_class: 'gmm-swap-box' });
        const label = (cls, text = '') => {
            const l = new St.Label({ style_class: cls, text });
            l.clutter_text.line_wrap = true;
            l.clutter_text.ellipsize = 0;
            box.add_child(l);
            return l;
        };
        label('gmm-swap-title', 'Clear swap?');
        this._numbers = label('gmm-swap-numbers');
        this._verdict = label('gmm-swap-verdict');
        label('gmm-swap-head', 'Good to know');
        this._notes = label('gmm-swap-notes');
        label('gmm-swap-head', 'Using the most memory');
        this._apps = label('gmm-swap-notes');
        this.contentLayout.add_child(box);

        this.addButton({ label: 'Cancel', action: () => this.close(), key: Clutter.KEY_Escape, default: true });
        this._clearBtn = this.addButton({ label: 'Clear swap', action: () => this._clear() });
        this._fill();
        this._timer = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, 2, () => { this._fill(); return GLib.SOURCE_CONTINUE; });
        this.connect('destroy', () => { if (this._timer) GLib.source_remove(this._timer); this._timer = 0; });
    }

    _fill() {
        const s = this._ext.stats;
        if (!s) return;
        const c = swapCheck(s);
        this._check = c;
        this._numbers.text = s.swapTotal
            ? `Swap in use: ${sizeText(s.swapUsed)} of ${gb(s.swapTotal)} GB (${Math.round(s.swap)}%)\n` +
              `Free memory: ${sizeText(s.memAvail)} of ${gb(s.memTotal)} GB`
            : 'This computer has no swap set up.';
        const v = {
            none: ['Nothing to clear.', 'gmm-swap-ok'],
            empty: ['Swap is already almost empty. Nothing to clear.', 'gmm-swap-ok'],
            unsafe: [`Not safe right now. Clearing moves all ${sizeText(s.swapUsed)} back into memory, ` +
                `but only ${sizeText(s.memAvail)} is free and it needs ${sizeText(c.cushion)} to spare. ` +
                'Doing it now could freeze the computer or make apps close by themselves. ' +
                'Close a few apps first (biggest below), then try again.', 'gmm-swap-bad'],
            safe: [`Safe to clear. ${sizeText(s.swapUsed)} moves back into memory and ` +
                `${sizeText(c.spare)} stays free.`, 'gmm-swap-ok'],
        }[c.state];
        this._verdict.text = v[0];
        this._verdict.style_class = `gmm-swap-verdict ${v[1]}`;
        const moving = s.swapRateAvg > 0.05 ? `moving ${s.swapRateAvg.toFixed(1)} MB/s right now` : 'quiet right now';
        this._notes.text = [
            `• A full swap is not harmful by itself. It only slows the computer when data keeps moving in and out (swap is ${moving}).`,
            `• Clearing takes ${c.time}. The computer may feel slow meanwhile, so don't start big jobs.`,
            '• Nothing is lost: what is in swap goes back into memory.',
            '• Swap fills up again if the same apps stay open. Closing apps you no longer need is the lasting fix.',
            '• Your computer will ask for your password.',
        ].join('\n');
        this._apps.text = topApps(4).map(([n, b]) => `${n}  ${sizeText(b)}`).join('\n');
        const ok = c.state === 'safe' && !this._ext.clearing;
        this._clearBtn.reactive = ok;
        this._clearBtn.can_focus = ok;
        this._clearBtn.opacity = ok ? 255 : 110;
    }

    _clear() {
        this._fill();                      // check again at the moment of the click
        if (this._check.state !== 'safe' || this._ext.clearing) return;
        this.close();
        this._onClear();
    }
});

/* ---------- top bar ---------- */
const Indicator = GObject.registerClass(
class GmCatMonitorIndicator extends PanelMenu.Button {
    _init(ext) {
        super._init(0.0, 'GmCat Monitor');
        this._ext = ext;
        const themed = ext.settings.get_string('theme') === 'gmcat';
        const box = new St.BoxLayout({ style_class: 'gmm-panel-box' });
        if (themed) {
            this._cat = new St.Icon({ style_class: 'gmm-panel-cat', icon_size: 22, y_align: Clutter.ActorAlign.CENTER });
            box.add_child(this._cat);
        }
        this._bars = new St.DrawingArea({ style_class: 'gmm-panel-bars', width: 23, height: 16, y_align: Clutter.ActorAlign.CENTER });
        this._bars.connect('repaint', a => this._paintBars(a));
        box.add_child(this._bars);
        if (ext.settings.get_boolean('panel-numbers')) {
            this._label = new St.Label({ style_class: 'gmm-panel-label', y_align: Clutter.ActorAlign.CENTER, text: '…' });
            box.add_child(this._label);
        }
        this.add_child(box);
        this._buildMenu(themed);
    }

    _paintBars(area) {
        const cr = area.get_context();
        const [w, h] = area.get_surface_size();
        const s = this._ext.stats;
        const vals = [s.cpu, s.mem, s.swap];
        const bw = 5, gap = 3;
        vals.forEach((v, i) => {
            const x = i * (bw + gap);
            cr.setSourceRGBA(1, 1, 1, 0.18);
            cr.rectangle(x, 0, bw, h); cr.fill();
            const [r, g, b] = levelColor(v);
            cr.setSourceRGBA(r, g, b, 1);
            const bh = Math.max(1, Math.round(h * v / 100));
            cr.rectangle(x, h - bh, bw, bh); cr.fill();
        });
        cr.$dispose();
    }

    _buildMenu(themed) {
        const head = new PopupMenu.PopupBaseMenuItem({ reactive: false, can_focus: false });
        const hb = new St.BoxLayout({ style_class: 'gmm-menu-head' });
        if (themed) {
            this._menuCat = new St.Icon({ icon_size: 56, style_class: 'gmm-menu-cat' });
            hb.add_child(this._menuCat);
        }
        const tb = new St.BoxLayout({ vertical: true, y_align: Clutter.ActorAlign.CENTER });
        this._moodLabel = new St.Label({ style_class: 'gmm-menu-mood' });
        this._moodSub = new St.Label({ style_class: 'gmm-menu-sub', opacity: 170 });
        tb.add_child(this._moodLabel); tb.add_child(this._moodSub);
        hb.add_child(tb);
        head.add_child(hb);
        this.menu.addMenuItem(head);

        this._rows = {};
        for (const [k, name] of [['cpu', 'Processor'], ['mem', 'Memory'], ['swap', 'Swap'], ['gpu', 'Graphics']]) {
            const it = new PopupMenu.PopupBaseMenuItem({ reactive: false, can_focus: false });
            const n = new St.Label({ text: name, style_class: 'gmm-menu-name' });
            const v = new St.Label({ style_class: 'gmm-menu-value', x_expand: true, x_align: Clutter.ActorAlign.END });
            it.add_child(n); it.add_child(v);
            this.menu.addMenuItem(it);
            this._rows[k] = v;
            if (k === 'gpu') this._gpuItem = it;
        }

        this.menu.addMenuItem(new PopupMenu.PopupSeparatorMenuItem('Using the most memory'));
        this._apps = [];
        for (let i = 0; i < 5; i++) {
            const it = new PopupMenu.PopupBaseMenuItem({ reactive: false, can_focus: false });
            const n = new St.Label({ style_class: 'gmm-menu-app' });
            const v = new St.Label({ style_class: 'gmm-menu-app-v', x_expand: true, x_align: Clutter.ActorAlign.END });
            it.add_child(n); it.add_child(v);
            this.menu.addMenuItem(it);
            this._apps.push([n, v]);
        }

        this.menu.addMenuItem(new PopupMenu.PopupSeparatorMenuItem());
        const st = this._ext.settings;
        const look = new PopupMenu.PopupSwitchMenuItem('GmCat look (mood cat)', st.get_string('theme') === 'gmcat');
        look.connect('toggled', (_i, on) => st.set_string('theme', on ? 'gmcat' : 'plain'));
        this.menu.addMenuItem(look);
        const desk = new PopupMenu.PopupSwitchMenuItem('Show on the desktop', st.get_boolean('show-desktop'));
        desk.connect('toggled', (_i, on) => st.set_boolean('show-desktop', on));
        this.menu.addMenuItem(desk);
        this._swapItem = new PopupMenu.PopupMenuItem('Clear swap…');
        this._swapItem.connect('activate', () => this._ext.openClearSwap());
        this.menu.addMenuItem(this._swapItem);
        const prefs = new PopupMenu.PopupMenuItem('Settings…');
        prefs.connect('activate', () => Util.spawn(['gnome-extensions', 'prefs', Me.uuid]));
        this.menu.addMenuItem(prefs);
        this.menu.addMenuItem(new PopupMenu.PopupSeparatorMenuItem());
        const close = new PopupMenu.PopupMenuItem('Close GmCat Monitor');
        close.connect('activate', () => this._ext.closeMonitor());
        this.menu.addMenuItem(close);

        this.menu.connect('open-state-changed', (_m, open) => { if (open) { this._fillApps(); this.refresh(); } });
    }

    _fillApps() {
        const list = topApps(5);
        this._apps.forEach(([n, v], i) => {
            const e = list[i];
            n.text = e ? e[0] : '';
            v.text = e ? (e[1] >= 1073741824 ? `${gb(e[1])} GB` : `${Math.round(e[1] / 1048576)} MB`) : '';
        });
    }

    refresh() {
        const s = this._ext.stats, mood = this._ext.mood.mood;
        if (this._cat) setMoodIcon(this._cat, mood);
        this._bars.queue_repaint();
        if (this._label)
            this._label.text = `CPU ${Math.round(s.cpu)}%  Mem ${Math.round(s.mem)}%  Swap ${Math.round(s.swap)}%`;
        if (this.menu.isOpen) {
            this._swapItem.label.text = this._ext.clearing ? 'Clearing swap…' : 'Clear swap…';
            this._swapItem.setSensitive(!this._ext.clearing && s.swapTotal > 0);
            if (this._menuCat) setMoodIcon(this._menuCat, mood);
            const themed = !!this._menuCat;
            this._moodLabel.text = themed ? moodLine(mood) : `Status: ${MOOD_LINES[mood][1]}`;
            this._moodSub.text = `${s.cores} cores · load ${s.load.map(x => x.toFixed(2)).join(' ')}`;
            const f = this._ext.settings.get_boolean('fahrenheit');
            this._rows.cpu.text = `${Math.round(s.cpu)}%` + (s.cpuTemp !== null ? ` · ${Sensors.degrees(s.cpuTemp, f)}` : '');
            const gs = this._ext.settings.get_boolean('show-gpu') ? this._ext.gpus.cards : [];
            this._gpuItem.visible = gs.length > 0;
            this._rows.gpu.text = gs.map(g => (gs.length > 1 ? `${g.name}: ` : '') + (g.asleep ? 'asleep' :
                [g.usage === null ? '' : `${Math.round(g.usage)}%`, Sensors.degrees(g.temp, f), Sensors.moreText(g), g.fan === null ? '' : `fan ${g.fan}%`].filter(Boolean).join(' · '))).join('\n');
            this._rows.mem.text = `${gb(s.memUsed)} of ${gb(s.memTotal)} GB · ${Math.round(s.mem)}%`;
            this._rows.swap.text = s.swapTotal
                ? `${gb(s.swapUsed)} of ${gb(s.swapTotal)} GB · ${Math.round(s.swap)}%` +
                  (s.swapRate > 0.05 ? ` · moving ${s.swapRate.toFixed(1)} MB/s` : '')
                : 'none set up';
        }
    }
});

/* ---------- desktop panel (sits on the wallpaper, under windows) ---------- */
const DesktopPanel = GObject.registerClass(
class GmCatMonitorDesktop extends St.BoxLayout {
    _init(ext) {
        const themed = ext.settings.get_string('theme') === 'gmcat';
        const k = ext.settings.get_double('desktop-scale');
        super._init({ vertical: true, reactive: !ext.settings.get_boolean('desktop-locked'), track_hover: false, style_class: `gmm-desk ${themed ? 'gmm-gmcat' : 'gmm-plain'}` });
        this._ext = ext; this._k = k; this._themed = themed;
        const px = v => Math.round(v * k);
        this.width = px(290);
        this.set_style(`padding: ${px(14)}px ${px(16)}px; spacing: ${px(10)}px;`);

        const head = new St.BoxLayout({ vertical: !themed ? false : true, style: `spacing: ${px(6)}px;` });
        if (themed) {
            this._cat = new St.Icon({ icon_size: px(128), x_align: Clutter.ActorAlign.CENTER, style_class: 'gmm-desk-cat' });
            head.add_child(this._cat);
        }
        this._line = new St.Label({ style_class: 'gmm-desk-line', x_align: themed ? Clutter.ActorAlign.CENTER : Clutter.ActorAlign.START,
            style: `font-size: ${px(themed ? 17 : 16)}px;` });
        head.add_child(this._line);
        this.add_child(head);

        this._cards = {};
        for (const [key, name] of [['cpu', 'Processor'], ['mem', 'Memory'], ['swap', 'Swap']]) {
            const card = new St.BoxLayout({ vertical: true, style_class: 'gmm-card', style: `padding: ${px(8)}px ${px(10)}px; spacing: ${px(3)}px;` });
            const top = new St.BoxLayout();
            const n = new St.Label({ text: name, style_class: 'gmm-card-name', style: `font-size: ${px(15)}px;`, y_align: Clutter.ActorAlign.END });
            const v = new St.Label({ style_class: 'gmm-card-value', style: `font-size: ${px(26)}px;`, x_expand: true, x_align: Clutter.ActorAlign.END });
            const t = this._tempLabel(px);
            top.add_child(n); top.add_child(t); top.add_child(v);
            v.x_expand = false;
            const sub = new St.Label({ style_class: 'gmm-card-sub', style: `font-size: ${px(13)}px;` });
            const graph = new St.DrawingArea({ height: px(44), x_expand: true });
            graph.connect('repaint', a => this._paintGraph(a, this._ext.stats.hist[key]));
            card.add_child(top); card.add_child(graph); card.add_child(sub);
            this.add_child(card);
            this._cards[key] = { v, t, sub, graph };
        }
        // one card per graphics card under Swap, when "Show graphics card" is on
        this._gpuBox = new St.BoxLayout({ vertical: true, style: `spacing: ${px(10)}px;` });
        this.add_child(this._gpuBox);
        this._gpuKey = '';
        this._gpus = [];
        // drive cards (used and free space) under that, when "Show drives" is on
        this._px = px;
        this._driveBox = new St.BoxLayout({ vertical: true, style: `spacing: ${px(10)}px;` });
        this.add_child(this._driveBox);
        this._driveKey = '';
        this._drives = [];
        this.refreshGpus();
        this.refreshDrives();
    }

    /* the small temperature between a card's name and its % (it also keeps the % on the right) */
    _tempLabel(px) {
        return new St.Label({ style_class: 'gmm-card-temp', style: `font-size: ${px(14)}px; padding: 0 ${px(9)}px ${px(3)}px 0;`, x_expand: true, x_align: Clutter.ActorAlign.END, y_align: Clutter.ActorAlign.END });
    }
    _showTemp(label, c) {
        label.text = Sensors.degrees(c, this._ext.settings.get_boolean('fahrenheit'));
        const hot = c !== null && c >= 75 ? levelColor(c < 85 ? 70 : c < 95 ? 85 : 95) : null;    // quiet while normal, coloured when hot
        label.set_style(label.get_style().replace(/ ?color:[^;]*;/, '') + (hot ? ` color: rgb(${hot.map(x => Math.round(x * 255)).join(',')});` : ''));
    }

    refreshGpus() {
        const ext = this._ext, px = this._px;
        const list = ext.settings.get_boolean('show-gpu') ? ext.gpus.cards : [];
        const key = list.map(g => g.id).join('\n');
        if (key !== this._gpuKey) {
            this._gpuKey = key;
            this._gpuBox.destroy_all_children();
            this._gpus = list.map(() => {
                const card = new St.BoxLayout({ vertical: true, style_class: 'gmm-card', style: `padding: ${px(8)}px ${px(10)}px; spacing: ${px(3)}px;` });
                const top = new St.BoxLayout();
                const n = new St.Label({ text: 'Graphics', style_class: 'gmm-card-name', style: `font-size: ${px(15)}px;`, y_align: Clutter.ActorAlign.END });
                const t = this._tempLabel(px);
                const v = new St.Label({ style_class: 'gmm-card-value', style: `font-size: ${px(26)}px;`, x_align: Clutter.ActorAlign.END });
                top.add_child(n); top.add_child(t); top.add_child(v);
                const graph = new St.DrawingArea({ height: px(44), x_expand: true });
                const model = new St.Label({ style_class: 'gmm-card-sub', style: `font-size: ${px(13)}px;` });
                model.clutter_text.ellipsize = 3;
                const more = new St.Label({ style_class: 'gmm-card-sub', style: `font-size: ${px(13)}px;` });
                const it = { card, t, v, graph, model, more, hist: [] };
                graph.connect('repaint', a => this._paintGraph(a, it.hist));
                for (const c of [top, graph, model, more]) card.add_child(c);
                this._gpuBox.add_child(card);
                return it;
            });
        }
        list.forEach((g, i) => {
            const it = this._gpus[i];
            it.hist = g.hist || [];
            it.card.opacity = g.asleep ? 150 : 255;
            it.v.text = g.usage === null ? '–' : `${Math.round(g.usage)}%`;
            const [r, gr, b] = levelColor(g.usage || 0);
            it.v.set_style(`font-size: ${px(26)}px;` + (g.usage === null ? '' : `color: rgb(${Math.round(r * 255)},${Math.round(gr * 255)},${Math.round(b * 255)});`));
            this._showTemp(it.t, g.asleep ? null : g.temp);
            it.model.text = g.name;
            it.more.text = Sensors.moreText(g);
            it.more.visible = it.more.text !== '';
            it.graph.queue_repaint();
        });
        this._gpuBox.visible = list.length > 0;
    }

    refreshDrives() {
        const ext = this._ext, px = this._px;
        const list = ext.settings.get_boolean('show-drives') ? ext.drives.cards : [];
        const key = list.map(d => `${d.id}|${d.name}`).join('\n');
        if (key !== this._driveKey) {
            this._driveKey = key;
            this._driveBox.destroy_all_children();
            this._drives = list.map(() => {
                const card = new St.BoxLayout({ vertical: true, style_class: 'gmm-card', style: `padding: ${px(8)}px ${px(10)}px; spacing: ${px(3)}px;` });
                const top = new St.BoxLayout();
                const n = new St.Label({ style_class: 'gmm-card-name', style: `font-size: ${px(15)}px;`, y_align: Clutter.ActorAlign.END });
                n.clutter_text.ellipsize = 3; // Pango.EllipsizeMode.END
                const v = new St.Label({ style_class: 'gmm-card-value', style: `font-size: ${px(26)}px;`, x_expand: true, x_align: Clutter.ActorAlign.END });
                top.add_child(n); top.add_child(v);
                const bar = new St.DrawingArea({ height: px(14), x_expand: true, style: `margin: ${px(4)}px 0 ${px(2)}px 0;` });
                const sub = new St.Label({ style_class: 'gmm-card-sub', style: `font-size: ${px(13)}px;` });
                // "In use" while the drive reads or writes (copying files, the system checking it...)
                const io = new St.Label({ style_class: 'gmm-card-sub', style: `font-size: ${px(12)}px;` });
                const it = { card, n, v, bar, sub, io, pct: 0 };
                bar.connect('repaint', a => this._paintBar(a, it.pct));
                card.add_child(top); card.add_child(bar); card.add_child(sub); card.add_child(io);
                this._driveBox.add_child(card);
                return it;
            });
        }
        list.forEach((d, i) => {
            const it = this._drives[i];
            it.n.text = d.name;
            it.pct = d.present ? d.pct : 0;
            it.card.opacity = d.present ? 255 : 150;
            it.v.text = d.present ? `${Math.round(d.pct)}%` : '–';
            const [r, g, b] = levelColor(d.pct || 0);
            it.v.set_style(`font-size: ${px(26)}px;` + (d.present ? `color: rgb(${Math.round(r * 255)},${Math.round(g * 255)},${Math.round(b * 255)});` : ''));
            it.sub.text = d.present ? `${Drives.sizeText(d.free)} free of ${Drives.sizeText(d.total)}` : 'Not plugged in';
            it.io.visible = !!d.present;
            it.io.text = d.busy ? '■ In use' : '□ Not in use';
            it.io.set_style(`font-size: ${px(12)}px;` + (d.busy ? `color: ${MOOD_ACCENT[this._ext.mood ? this._ext.mood.mood : 'happy'] || '#b8bde8'}; font-weight: bold;` : 'color: rgba(255,255,255,0.45);'));
            it.bar.queue_repaint();
        });
        this._driveBox.visible = list.length > 0;
    }

    _paintBar(area, pct) {
        const cr = area.get_context();
        const [w, h] = area.get_surface_size();
        const [r, g, b] = levelColor(pct);
        if (this._themed) {
            // chunky pixel blocks, GmCat style
            const n = 20, gap = 2, bw = (w - gap * (n - 1)) / n, on = pct > 0 ? Math.max(1, Math.round(n * pct / 100)) : 0;
            for (let i = 0; i < n; i++) {
                if (i < on) cr.setSourceRGBA(r, g, b, 0.9); else cr.setSourceRGBA(1, 1, 1, 0.10);
                cr.rectangle(Math.round(i * (bw + gap)), 0, Math.max(1, Math.round(bw)), h); cr.fill();
            }
        } else {
            const rad = h / 2;
            const pill = (x, wd) => {
                cr.newPath();
                cr.arc(x + rad, rad, rad, Math.PI / 2, 3 * Math.PI / 2);
                cr.arc(x + wd - rad, rad, rad, -Math.PI / 2, Math.PI / 2);
                cr.closePath();
            };
            cr.setSourceRGBA(1, 1, 1, 0.12); pill(0, w); cr.fill();
            if (pct > 0) { cr.setSourceRGBA(r, g, b, 0.95); pill(0, Math.max(h, w * pct / 100)); cr.fill(); }
        }
        cr.$dispose();
    }

    _paintGraph(area, data) {
        const cr = area.get_context();
        const [w, h] = area.get_surface_size();
        // grid lines at 50% and 80%
        cr.setSourceRGBA(1, 1, 1, 0.08);
        cr.setLineWidth(1);
        for (const p of [0.5, 0.8]) { cr.moveTo(0, Math.round(h - h * p) + 0.5); cr.lineTo(w, Math.round(h - h * p) + 0.5); }
        cr.stroke();
        if (data.length > 1) {
            const step = w / (HISTORY - 1);
            const x0 = w - (data.length - 1) * step;
            const cur = data[data.length - 1];
            const [r, g, b] = levelColor(cur);
            if (this._themed) {
                // chunky pixel columns, GmCat style
                const bw = Math.max(2, Math.floor(step * 2));
                for (let i = data.length - 1, x = w - bw; i >= 0 && x > -bw; i -= 2, x -= bw + 1) {
                    const [cr2, cg2, cb2] = levelColor(data[i]);
                    const bh = Math.max(1, Math.round(h * data[i] / 100));
                    cr.setSourceRGBA(cr2, cg2, cb2, 0.85);
                    cr.rectangle(x, h - bh, bw, bh); cr.fill();
                }
            } else {
                cr.moveTo(x0, h);
                data.forEach((v, i) => cr.lineTo(x0 + i * step, h - h * v / 100));
                cr.lineTo(w, h); cr.closePath();
                cr.setSourceRGBA(r, g, b, 0.25); cr.fillPreserve();
                cr.newPath();
                data.forEach((v, i) => (i ? cr.lineTo : cr.moveTo).call(cr, x0 + i * step, h - h * v / 100));
                cr.setSourceRGBA(r, g, b, 0.95); cr.setLineWidth(1.6); cr.stroke();
            }
        }
        cr.$dispose();
    }

    refresh() {
        const s = this._ext.stats, mood = this._ext.mood.mood;
        if (this._cat) setMoodIcon(this._cat, mood);
        this._line.text = this._themed ? moodLine(mood) : `System · ${MOOD_LINES[mood][1]}`;
        if (this._themed) this.set_style(this.get_style().replace(/border-color:[^;]*;/, '') + `border-color: ${MOOD_ACCENT[mood]};`);
        const c = this._cards;
        c.cpu.v.text = `${Math.round(s.cpu)}%`;
        c.cpu.sub.text = `${s.cores} cores · load ${s.load[0].toFixed(2)}`;
        this._showTemp(c.cpu.t, s.cpuTemp);
        c.mem.v.text = `${Math.round(s.mem)}%`;
        c.mem.sub.text = `${gb(s.memUsed)} of ${gb(s.memTotal)} GB used`;
        c.swap.v.text = s.swapTotal ? `${Math.round(s.swap)}%` : '–';
        c.swap.sub.text = s.swapTotal
            ? `${gb(s.swapUsed)} of ${gb(s.swapTotal)} GB used` + (s.swapRate > 0.05 ? ` · ${s.swapRate.toFixed(1)} MB/s` : '')
            : 'No swap set up';
        for (const key in c) {
            const pct = key === 'cpu' ? s.cpu : key === 'mem' ? s.mem : s.swap;
            const [r, g, b] = levelColor(pct);
            c[key].v.set_style(c[key].v.get_style().replace(/color:[^;]*;/, '') +
                `color: rgb(${Math.round(r * 255)},${Math.round(g * 255)},${Math.round(b * 255)});`);
            c[key].graph.queue_repaint();
        }
    }
});

/* ---------- the extension ---------- */
class Extension {
    enable() {
        this.settings = ExtensionUtils.getSettings();
        // only the first start in this GNOME session counts as "at login" (not unlocking, not opening it from your apps)
        const atLogin = !this._startedOnce && Launchers.shellJustStarted();
        this._startedOnce = true;
        Launchers.sync(this.settings.get_boolean('start-with-computer'));
        if (atLogin && !this.settings.get_boolean('start-with-computer')) {
            // "Start with computer" is off: step aside at login. "GmCat Monitor" in your apps opens it again.
            this._dormant = true;
            this._offId = GLib.idle_add(GLib.PRIORITY_DEFAULT, () => {
                this._offId = 0;
                Main.extensionManager.disableExtension(Me.uuid);
                return GLib.SOURCE_REMOVE;
            });
            return;
        }
        this._dormant = false;
        this.stats = new Stats();
        this.mood = new MoodKeeper();
        this.drives = new Drives.Watcher(() => { if (this._desk) this._desk.refreshDrives(); });
        this.gpus = new Sensors.Watcher(() => { if (this._desk) this._desk.refreshGpus(); });
        this.stats.update();
        this._updateGpus();
        this._build();
        this._updateDrives(true);
        this._settingsId = this.settings.connect('changed', (_s, key) => {
            if (key === 'start-with-computer') Launchers.sync(this.settings.get_boolean(key));
            else if (key === 'refresh-seconds') this._startTimer();
            else if (key === 'desktop-x' || key === 'desktop-y') { if (!this._dragging) this._place(); }
            else if (key === 'desktop-locked') { if (this._desk) this._desk.reactive = !this.settings.get_boolean(key); }
            else if (key === 'show-gpu' || key === 'gpus-off' || key === 'fahrenheit') {
                this._updateGpus();
                if (this._indicator) this._indicator.refresh();
                if (this._desk) this._desk.refresh();
            } else {
                this._build();
                if (key === 'show-drives' || key === 'drives') this._updateDrives(true);
            }
        });
        this._monId = Main.layoutManager.connect('monitors-changed', () => this._place());
        this._waId = global.display.connect('workareas-changed', () => this._place());
        this._startTimer();
    }

    disable() {
        if (this._offId) { GLib.source_remove(this._offId); this._offId = 0; }
        if (this._closeId) { GLib.source_remove(this._closeId); this._closeId = 0; }
        if (this._dormant) { this._dormant = false; this.settings = null; return; }
        if (this._timer) { GLib.source_remove(this._timer); this._timer = 0; }
        if (this._settingsId) this.settings.disconnect(this._settingsId);
        if (this._monId) Main.layoutManager.disconnect(this._monId);
        if (this._waId) global.display.disconnect(this._waId);
        this._settingsId = this._monId = this._waId = 0;
        if (this._swapDialog) { this._swapDialog.destroy(); this._swapDialog = null; }
        this._teardown();
        this.settings = null; this.stats = null; this.mood = null; this.drives = null;
        if (this.gpus) { this.gpus.stop(); this.gpus = null; }
    }

    /* "Close GmCat Monitor": turn the whole monitor off (top bar + desktop) until it's opened again. */
    closeMonitor() {
        const auto = this.settings.get_boolean('start-with-computer');
        this._closeId = GLib.idle_add(GLib.PRIORITY_DEFAULT, () => {
            this._closeId = 0;
            Main.notify('GmCat Monitor closed',
                'Open it again any time: search for "GmCat Monitor" in your apps.' +
                (auto ? ' It also starts again when you log in.' : ''));
            Main.extensionManager.disableExtension(Me.uuid);
            return GLib.SOURCE_REMOVE;
        });
    }

    openClearSwap() {
        if (this._swapDialog) return;
        this._swapDialog = new ClearSwapDialog(this, () => this._runClearSwap());
        this._swapDialog.connect('destroy', () => { this._swapDialog = null; });
        this._swapDialog.open();
    }

    /* swapoff -a moves everything back into memory, swapon -a turns swap back on.
     * pkexec shows the system password box. */
    _runClearSwap() {
        if (this.clearing) return;
        let proc;
        try {
            proc = Gio.Subprocess.new(['pkexec', '/bin/sh', '-c', '/usr/sbin/swapoff -a && /usr/sbin/swapon -a'],
                Gio.SubprocessFlags.STDERR_PIPE);
        } catch (e) {
            Main.notify('GmCat Monitor', `Could not start clearing swap: ${e.message}`);
            return;
        }
        this.clearing = true;
        Main.notify('GmCat Monitor', 'Clearing swap… The computer may feel slow for a bit.');
        proc.communicate_utf8_async(null, null, (p, res) => {
            let err = '';
            try { [, , err] = p.communicate_utf8_finish(res); } catch (e) { err = e.message; }
            this.clearing = false;
            const code = p.get_if_exited() ? p.get_exit_status() : -1;
            let msg;
            if (code === 0) msg = 'Swap cleared. 🐾';
            else if (code === 126 || code === 127) msg = 'Swap not cleared: the password step was cancelled.';
            else msg = `Swap not cleared (code ${code}). ${(err || '').trim().slice(0, 160)}`;
            // swapoff may have stopped partway: make sure swap is on again
            if (code !== 0 && code !== 126 && code !== 127 && this.stats && this.stats.swapTotal === 0)
                msg += ' Swap may be off now; restart the computer to turn it back on.';
            Main.notify('GmCat Monitor', msg);
        });
    }

    _updateGpus() {
        if (!this.gpus) return;
        if (this.settings.get_boolean('show-gpu')) this.gpus.update(this.settings.get_strv('gpus-off'), HISTORY);
        else if (this._desk) this._desk.refreshGpus();                // switched off: nothing is read, the card goes away
    }

    _updateDrives(force) {
        if (this.drives && this._desk && this.settings.get_boolean('show-drives'))
            this.drives.update(this.settings.get_strv('drives'), force);
    }

    _startTimer() {
        if (this._timer) GLib.source_remove(this._timer);
        this._timer = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, this.settings.get_int('refresh-seconds'), () => {
            this._tick();
            return GLib.SOURCE_CONTINUE;
        });
    }

    _tick() {
        try {
            this.stats.update();
            if (this.settings.get_boolean('show-gpu')) this._updateGpus();
            this.mood.judge(this.stats);
            if (this._indicator) this._indicator.refresh();
            if (this._desk) this._desk.refresh();
            this._updateDrives(false);
        } catch (e) {
            logError(e, 'GmCat Monitor');
        }
    }

    /* Drag the desktop panel anywhere: press on it, move, let go. The spot is remembered.
     * The panel only takes clicks inside its own box; the rest of the desktop is untouched. */
    _dragStart(ev) {
        if (!this._desk || ev.get_button() !== 1 || this.settings.get_boolean('desktop-locked')) return Clutter.EVENT_PROPAGATE;
        const [sx, sy] = ev.get_coords();
        this._dragOff = [sx - this._desk.x, sy - this._desk.y];
        this._dragging = true;
        this._dragEv = global.stage.connect('captured-event', (_s, e) => {
            const t = e.type();
            if (t === Clutter.EventType.MOTION) {
                const [x, y] = e.get_coords();
                this._desk.set_position(Math.round(x - this._dragOff[0]), Math.round(y - this._dragOff[1]));
                return Clutter.EVENT_STOP;
            }
            if (t === Clutter.EventType.BUTTON_RELEASE) { this._dragEnd(); return Clutter.EVENT_STOP; }
            return Clutter.EVENT_PROPAGATE;
        });
        return Clutter.EVENT_STOP;
    }

    _dragEnd() {
        if (this._dragEv) { global.stage.disconnect(this._dragEv); this._dragEv = 0; }
        if (!this._dragging) return;
        const d = this._desk;
        if (d) {
            const [x, y] = this._clampToScreen(d.x, d.y);
            d.set_position(x, y);
            this.settings.set_int('desktop-x', x);
            this.settings.set_int('desktop-y', y);
        }
        this._dragging = false;
    }

    /* keep at least part of the panel on a screen, so it can always be grabbed again */
    _clampToScreen(x, y) {
        const d = this._desk;
        const keep = 80;
        const mons = Main.layoutManager.monitors;
        let best = null, bestDist = Infinity;
        for (let i = 0; i < mons.length; i++) {
            const wa = Main.layoutManager.getWorkAreaForMonitor(i);
            const cx = Math.min(Math.max(x, wa.x - d.width + keep), wa.x + wa.width - keep);
            const cy = Math.min(Math.max(y, wa.y), wa.y + wa.height - keep);
            const dist = Math.abs(cx - x) + Math.abs(cy - y);
            if (dist < bestDist) { bestDist = dist; best = [Math.round(cx), Math.round(cy)]; }
        }
        return best || [x, y];
    }

    _teardown() {
        this._dragEnd();
        if (this._indicator) { this._indicator.destroy(); this._indicator = null; }
        if (this._desk) { this._desk.destroy(); this._desk = null; }
    }

    _build() {
        _friend = this.settings.get_string('friend');
        this._teardown();
        if (this.settings.get_boolean('show-panel')) {
            this._indicator = new Indicator(this);
            Main.panel.addToStatusArea('gmcat-monitor', this._indicator, 0, 'right');
            this._indicator.refresh();
        }
        if (this.settings.get_boolean('show-desktop')) {
            this._desk = new DesktopPanel(this);
            Main.layoutManager._backgroundGroup.add_child(this._desk);
            this._desk.connect('notify::height', () => this._place());
            this._desk.connect('button-press-event', (_a, ev) => this._dragStart(ev));
            this._desk.refresh();
            this._place();
        }
    }

    _place() {
        const d = this._desk;
        if (!d) return;
        const group = Main.layoutManager._backgroundGroup;
        group.set_child_above_sibling(d, null);          // keep above the wallpaper after it changes
        const mon = Main.layoutManager.primaryIndex;
        const wa = Main.layoutManager.getWorkAreaForMonitor(mon);
        const k = this.settings.get_double('desktop-scale');
        const dx = this.settings.get_int('desktop-x'), dy = this.settings.get_int('desktop-y');
        if (dx >= 0 && dy >= 0) {                         // dragged somewhere: stay there
            const [x, y] = this._clampToScreen(dx, dy);
            d.set_position(x, y);
            return;
        }
        const margin = Math.round(28 * k);
        const [, natH] = d.get_preferred_height(d.width);
        const x = this.settings.get_string('desktop-side') === 'left'
            ? wa.x + margin : wa.x + wa.width - d.width - margin;
        const y = wa.y + Math.max(margin, Math.round((wa.height - natH) / 2));
        d.set_position(Math.round(x), Math.round(y));
    }
}

function init() {
    return new Extension();
}
