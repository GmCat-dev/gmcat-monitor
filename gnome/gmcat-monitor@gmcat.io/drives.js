'use strict';
/* Drives for GmCat Monitor: which drives can be shown (inside ones and plugged-in ones)
 * and how full they are. Used by the desktop panel and by Settings. Reads /proc/self/mounts
 * and the system's own size numbers; no extra programs. */

const { Gio, GLib } = imports.gi;
const ByteArray = imports.byteArray;

// file systems people store files on (network drives are left out: a slow network must never freeze the desktop)
const REAL_FS = new Set(['ext2', 'ext3', 'ext4', 'btrfs', 'xfs', 'f2fs', 'jfs', 'reiserfs', 'zfs', 'bcachefs', 'nilfs2',
    'vfat', 'exfat', 'ntfs', 'ntfs3', 'fuseblk', 'hfsplus', 'apfs']);
const SKIP = /^\/(boot|snap|var\/snap|var\/lib\/snapd|run\/user|proc|sys|dev)(\/|$)/;

function unescape(s) { return s.replace(/\\([0-7]{3})/g, (_, o) => String.fromCharCode(parseInt(o, 8))); }

function niceName(mount) {
    if (mount === '/') return 'Main drive';
    if (mount === '/home') return 'Home';
    const parts = mount.split('/').filter(Boolean);
    return parts.length ? parts[parts.length - 1] : mount;
}

/* Plugged in (USB, card reader...): mounted where the desktop puts plugged-in drives,
 * marked removable, or connected through USB. */
function isExternal(dev, mount) {
    if (/^\/(media|run\/media)\//.test(mount)) return true;
    const m = dev.match(/^\/dev\/([^/]+)$/);
    if (!m) return false;
    try {
        const info = Gio.File.new_for_path(`/sys/class/block/${m[1]}`).query_info('standard::symlink-target', Gio.FileQueryInfoFlags.NOFOLLOW_SYMLINKS, null);
        const target = info.get_symlink_target() || '';
        if (target.includes('/usb')) return true;
        const disk = (target.match(/\/block\/([^/]+)/) || [])[1];
        if (disk) {
            const [ok, b] = GLib.file_get_contents(`/sys/block/${disk}/removable`);
            if (ok && ByteArray.toString(b).trim() === '1') return true;
        }
    } catch (e) { /* not a plain disk */ }
    return false;
}

/* Every drive that can be picked, main drive first: [{ id, name, external, main, dev }]. */
function list() {
    let text = '';
    try { const [ok, b] = GLib.file_get_contents('/proc/self/mounts'); if (ok) text = ByteArray.toString(b); } catch (e) { return []; }
    const out = [], devs = new Set();
    for (const line of text.split('\n')) {
        const [dev0, mnt0, fs] = line.split(' ');
        if (!dev0 || !REAL_FS.has(fs)) continue;
        const dev = unescape(dev0), mount = unescape(mnt0);
        if (SKIP.test(mount) || devs.has(dev)) continue;  // same drive mounted twice: list it once
        devs.add(dev);
        out.push({ id: mount, name: niceName(mount), external: isExternal(dev, mount), main: mount === '/', dev });
    }
    out.sort((a, b) => (b.main - a.main) || (a.external - b.external) || a.id.localeCompare(b.id));
    return out;
}

/* Used / free / total for one drive. Never blocks the desktop: the answer comes back later. */
function sizeAsync(mount, cb) {
    Gio.File.new_for_path(mount).query_filesystem_info_async('filesystem::size,filesystem::free', GLib.PRIORITY_DEFAULT, null, (f, res) => {
        try {
            const info = f.query_filesystem_info_finish(res);
            const total = info.get_attribute_uint64('filesystem::size');
            const free = Math.min(total, info.get_attribute_uint64('filesystem::free'));
            cb(total > 0 ? { total, free, used: total - free, pct: 100 * (total - free) / total } : null);
        } catch (e) { cb(null); }
    });
}

/* Same, waiting for the answer (Settings window only, never inside the desktop itself). */
function sizeNow(mount) {
    try {
        const info = Gio.File.new_for_path(mount).query_filesystem_info('filesystem::size,filesystem::free', null);
        const total = info.get_attribute_uint64('filesystem::size');
        const free = Math.min(total, info.get_attribute_uint64('filesystem::free'));
        return { total, free, used: total - free, pct: total ? 100 * (total - free) / total : 0 };
    } catch (e) { return null; }
}

function sizeText(b) {
    if (b >= 1000 * 1073741824) return `${(b / 1099511627776).toFixed(1)} TB`;
    if (b >= 1073741824) return `${(b / 1073741824).toFixed(1)} GB`;
    return `${Math.round(b / 1048576)} MB`;
}

/* Bytes read + written so far for each block device, from the system's own counters
 * (/proc/diskstats: reading it never wakes a sleeping drive). { sdb1: 123456, dm-0: ... } */
function ioTotals() {
    const out = {};
    try {
        const [ok, b] = GLib.file_get_contents('/proc/diskstats');
        if (!ok) return out;
        for (const line of ByteArray.toString(b).split('\n')) {
            const f = line.trim().split(/\s+/);
            if (f.length >= 10) out[f[2]] = (Number(f[5]) + Number(f[9])) * 512;
        }
    } catch (e) { /* no counters: every drive shows "Not in use" */ }
    return out;
}

/* /dev/sdb1 -> sdb1, /dev/mapper/x -> dm-0 (the name the counters use). */
function ioName(dev) {
    let real = dev;
    try {
        const t = Gio.File.new_for_path(dev).query_info('standard::symlink-target', Gio.FileQueryInfoFlags.NOFOLLOW_SYMLINKS, null).get_symlink_target();
        if (t) real = t;
    } catch (e) { /* not a link */ }
    return real.split('/').pop();
}

const IO_HOLD = 4;   // stay "In use" this many seconds after the last read or write, so the word doesn't flicker

/* The picked drives with their numbers, read again every 10 seconds (asking a sleeping
 * USB drive too often wakes it). A picked drive that is unplugged keeps its card: "Not plugged in". */
var Watcher = class {
    constructor(onChange) { this._onChange = onChange; this._last = 0; this._busy = false; this.cards = []; this._known = {}; this._io = {}; this._active = {}; }

    /* Marks each card busy (read or wrote in the last few seconds). Cheap: runs every update.
     * The first reading of a drive only sets the starting point. Returns true when a card changed. */
    checkIo() {
        const totals = ioTotals(), now = GLib.get_monotonic_time() / 1e6;
        let changed = false;
        for (const c of this.cards) {
            if (!c.present || !c.dev) continue;
            const name = c.ioName || (c.ioName = ioName(c.dev));
            const t = totals[name];
            if (t === undefined) continue;
            if (this._io[name] !== undefined && this._io[name] !== t) this._active[name] = now;
            this._io[name] = t;
            const busy = this._active[name] !== undefined && now - this._active[name] < IO_HOLD;
            if (busy !== !!c.busy) { c.busy = busy; changed = true; }
        }
        return changed;
    }

    picked(ids) {
        const all = list();
        for (const d of all) this._known[d.id] = d.name;
        const want = ids.length ? ids : (all.filter(d => d.main)[0] || all[0] ? [(all.filter(d => d.main)[0] || all[0]).id] : []);
        return { all, want };
    }

    update(ids, force) {
        const now = GLib.get_monotonic_time() / 1e6;
        if (this.checkIo()) this._onChange();
        if (this._busy) { if (force) this._again = ids; return; }   // a new pick while reading: read again right after
        if (!force && now - this._last < 10) return;
        this._last = now;
        const { all, want } = this.picked(ids);
        const cards = all.filter(d => want.includes(d.id)).map(d => Object.assign({ present: true }, d))
            .concat(want.filter(id => !all.some(d => d.id === id)).map(id => ({ id, name: this._known[id] || niceName(id), present: false })));
        let left = cards.filter(c => c.present).length;
        const done = () => {
            this._busy = false; this.cards = cards; this.checkIo(); this._onChange();
            if (this._again) { const again = this._again; this._again = null; this.update(again, true); }
        };
        if (!left) { done(); return; }
        this._busy = true;
        for (const c of cards.filter(x => x.present)) {
            sizeAsync(c.id, r => {
                if (r) Object.assign(c, r); else c.present = false;
                if (--left === 0) done();
            });
        }
    }
};
