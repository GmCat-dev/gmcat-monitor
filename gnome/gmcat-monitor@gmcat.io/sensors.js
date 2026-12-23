'use strict';
/* Heat and graphics cards for GmCat Monitor. Reads the kernel's own files. For NVIDIA cards it asks nvidia-smi (comes with the
 * NVIDIA driver) in the background, so a slow answer never freezes the desktop. A sleeping laptop card is never woken up. */
const { Gio, GLib } = imports.gi;
const ByteArray = imports.byteArray;

function text(p) { try { const [ok, b] = GLib.file_get_contents(p); return ok ? ByteArray.toString(b).trim() : null; } catch (e) { return null; } }
function num(p) { const t = text(p); return t === null || t === '' || isNaN(Number(t)) ? null : Number(t); }
function dir(p) {
    const out = [];
    try {
        const en = Gio.File.new_for_path(p).enumerate_children('standard::name', Gio.FileQueryInfoFlags.NONE, null);
        let i; while ((i = en.next_file(null)) !== null) out.push(i.get_name());
        en.close(null);
    } catch (e) { /* not there */ }
    return out.sort();
}
function degrees(c, fahrenheit) { return c === null || c === undefined ? '' : fahrenheit ? `${Math.round(c * 1.8 + 32)}°F` : `${Math.round(c)}°C`; }

/* ---------- processor ---------- */
function rank(chip, label) {
    if (chip === 'k10temp' || chip === 'zenpower') return label === 'Tdie' ? 0 : label === 'Tctl' || !label ? 1 : 3;
    if (chip === 'coretemp') return /^Package/.test(label || '') ? 0 : 2;
    if (/^(cpu|soc)[_-]thermal$/.test(chip || '')) return 4;
    return null;
}
var CpuHeat = class {
    read() {
        if (!this._file && (!this._looked || GLib.get_monotonic_time() - this._looked > 60e6)) {
            this._looked = GLib.get_monotonic_time();
            let best = 99;
            for (const h of dir('/sys/class/hwmon')) {
                const chip = text(`/sys/class/hwmon/${h}/name`);
                if (rank(chip, '') === null) continue;
                for (let i = 1; i <= 16; i++) {
                    const f = `/sys/class/hwmon/${h}/temp${i}`;
                    if (!GLib.file_test(`${f}_input`, GLib.FileTest.EXISTS)) continue;
                    const r = rank(chip, text(`${f}_label`));
                    if (r < best) { best = r; this._file = `${f}_input`; }
                }
            }
        }
        const v = this._file ? num(this._file) : null;
        if (v === null) this._file = null;
        return v !== null && v > 0 && v < 130000 ? v / 1000 : null;
    }
};

/* ---------- graphics cards ---------- */
function shortName(n) {
    n = (n || '').replace(/\((R|TM)\)/gi, '').replace(/^\s*NVIDIA /, '').replace(/^GeForce /, '').replace(/^AMD /, '').replace(/ GPU\s*$/, '').replace(/\s+/g, ' ').trim();
    return n || 'Graphics card';
}
let _ids = null;
function pciName(vendor, device) {
    if (_ids === null) _ids = text('/usr/share/misc/pci.ids') || text('/usr/share/hwdata/pci.ids') || '';
    let mine = false;
    for (const l of _ids.split('\n')) {
        if (!l || l[0] === '#') continue;
        if (l[0] !== '\t') { if (mine) break; mine = l.startsWith(vendor); continue; }
        if (mine && l[1] !== '\t' && l.slice(1).startsWith(device)) { const m = l.match(/\[(.+)\]/); if (m) return m[1]; break; }
    }
    return ({ '1002': 'AMD graphics', '8086': 'Intel graphics' })[vendor] || 'Graphics card';
}
const _names = {};
/* Every card: [{ id, name, nvidia, asleep, usage, temp, memUsed, memTotal, power, fan }]. NVIDIA numbers come later (Watcher). */
function cards() {
    const out = [];
    for (const id of dir('/sys/bus/pci/devices')) {
        const d = `/sys/bus/pci/devices/${id}`;
        if (!(text(`${d}/class`) || '').startsWith('0x03')) continue;
        const vendor = (text(`${d}/vendor`) || '').slice(2);
        const g = { id, asleep: text(`${d}/power/runtime_status`) === 'suspended', nvidia: vendor === '10de', usage: null, temp: null, memUsed: null, memTotal: null, power: null, fan: null };
        if (g.nvidia) {
            const info = text(`/proc/driver/nvidia/gpus/${id}/information`);
            if (info === null) continue;                               // no NVIDIA driver running
            g.name = shortName((info.match(/^Model:\s*(.+)$/m) || [])[1]);
        } else {
            if (!GLib.file_test(`${d}/drm`, GLib.FileTest.EXISTS)) continue;
            g.name = _names[id] = _names[id] || pciName(vendor, (text(`${d}/device`) || '').slice(2));
            if (!g.asleep) {
                g.usage = num(`${d}/gpu_busy_percent`);
                g.memTotal = num(`${d}/mem_info_vram_total`) || null;
                if (g.memTotal) g.memUsed = num(`${d}/mem_info_vram_used`);
                for (const h of dir(`${d}/hwmon`)) {
                    const t = num(`${d}/hwmon/${h}/temp1_input`), w = num(`${d}/hwmon/${h}/power1_average`) || num(`${d}/hwmon/${h}/power1_input`);
                    const f = num(`${d}/hwmon/${h}/pwm1`), max = num(`${d}/hwmon/${h}/pwm1_max`);
                    if (t > 0 && t < 150000) g.temp = t / 1000;
                    if (w > 0) g.power = w / 1e6;
                    if (f !== null && max) g.fan = Math.round(100 * f / max);
                }
                if (g.usage === null && g.temp === null && g.memTotal === null) continue;   // nothing to show
            }
        }
        out.push(g);
    }
    return out;
}
function parseSmi(t) {
    const out = {};
    for (const l of (t || '').split('\n')) {
        const f = l.split(',').map(x => x.trim());
        if (f.length < 7) continue;
        const n = i => f[i] === '' || isNaN(Number(f[i])) ? null : Number(f[i]);
        const mib = i => n(i) === null ? null : n(i) * 1048576;
        out[f[0].toLowerCase().replace(/^0000(?=[0-9a-f]{4}:)/, '')] = { usage: n(1), temp: n(2), memUsed: mib(3), memTotal: mib(4), power: n(5), fan: n(6) };
    }
    return out;
}
/* "2.0 of 8.0 GB · 125 W" */
function moreText(g) {
    if (g.asleep) return 'Asleep to save power';
    const gb = b => (b / 1073741824).toFixed(1), v = [];
    if (g.memUsed !== null) v.push(g.memTotal ? `${gb(g.memUsed)} of ${gb(g.memTotal)} GB` : `${gb(g.memUsed)} GB`);
    if (g.power !== null) v.push(`${Math.round(g.power)} W`);
    return v.join(' · ');
}

var Watcher = class {
    constructor(changed) { this.cards = []; this._changed = changed; this._hist = {}; this._smi = {}; }
    update(off, keep) {
        const list = cards().filter(g => !off.includes(g.id));
        if (list.some(g => g.nvidia && !g.asleep)) this._ask(list.filter(g => g.nvidia && !g.asleep).map(g => g.id));
        for (const g of list) {
            if (g.nvidia && !g.asleep) Object.assign(g, this._smi[g.id] || {});
            const h = this._hist[g.id] = this._hist[g.id] || [];
            if (g.asleep || g.usage !== null) { h.push(g.usage || 0); if (h.length > keep) h.shift(); }
            g.hist = h;
        }
        this.cards = list;
        this._changed();
    }
    _ask(ids) {
        if (this._busy || this._gone) return;                          // still waiting for the last answer
        try {
            const p = Gio.Subprocess.new(['nvidia-smi', `--id=${ids.join(',')}`, '--query-gpu=pci.bus_id,utilization.gpu,temperature.gpu,memory.used,memory.total,power.draw,fan.speed', '--format=csv,noheader,nounits'],
                Gio.SubprocessFlags.STDOUT_PIPE | Gio.SubprocessFlags.STDERR_SILENCE);
            this._busy = p;
            p.communicate_utf8_async(null, null, (q, res) => {
                this._busy = null;
                try { const [, out] = q.communicate_utf8_finish(res); this._smi = q.get_successful() ? parseSmi(out) : {}; } catch (e) { this._smi = {}; }
            });
        } catch (e) { this._gone = true; }                             // nvidia-smi is not installed
    }
    stop() { this._changed = () => {}; if (this._busy) { try { this._busy.force_exit(); } catch (e) { /* already done */ } } }
};
