'use strict';
/* GmCat Monitor Settings (GNOME). Grouped like the Windows/Mac app: Look, Desktop panel, Drives, General, Updates.
 * Works with GTK 3 (GNOME 3.36) and GTK 4 (GNOME 42). Only goes online when "Check for updates" is pressed. */
const { Gtk, Gio, GLib, GdkPixbuf } = imports.gi;
const ExtensionUtils = imports.misc.extensionUtils;
const Me = ExtensionUtils.getCurrentExtension();
const Launchers = Me.imports.launchers;
const Drives = Me.imports.drives;
const Updates = Me.imports.updates;
const Sensors = Me.imports.sensors;
const GTK4 = Gtk.get_major_version() >= 4;   // GNOME 40+ settings windows use GTK 4
const put = (box, w) => GTK4 ? box.append(w) : box.add(w);
const child = (bin, w) => GTK4 ? bin.set_child(w) : bin.add(w);

function init() {}

function myVersion() { return Me.metadata['version-name'] || String(Me.metadata.version || ''); }

/* The version installed on disk. After an update it is newer than the running one (Me.metadata comes from
 * the desktop, which keeps the old version until the next login), so checks compare against this. */
function installedVersion() {
    try {
        const [ok, b] = GLib.file_get_contents(GLib.build_filenamev([Me.path, 'metadata.json']));
        if (ok) { const m = JSON.parse(imports.byteArray.toString(b)); return m['version-name'] || String(m.version || ''); }
    } catch (e) { /* fall back to the running version */ }
    return myVersion();
}

function label(text, opts = {}) {
    return new Gtk.Label(Object.assign({ label: text, xalign: 0, hexpand: true, visible: true, wrap: true }, opts));
}

function cat(size) {
    if (GTK4) { const i = Gtk.Image.new_from_file(`${Me.path}/art/happy.png`); i.set_pixel_size(size); return i; }
    return new Gtk.Image({ pixbuf: GdkPixbuf.Pixbuf.new_from_file_at_scale(`${Me.path}/art/happy.png`, size, size, true), visible: true });
}

/* A titled group of rows (the Apple-style grouped list). Returns add(rowWidget). */
function group(page, title, note) {
    put(page, label(`<b>${title.toUpperCase()}</b>`, { use_markup: true, margin_top: 14, margin_start: 4 }));
    const frame = new Gtk.Frame({ visible: true });
    const list = new Gtk.ListBox({ selection_mode: Gtk.SelectionMode.NONE, visible: true });
    child(frame, list);
    put(page, frame);
    if (note) put(page, label(`<small>${GLib.markup_escape_text(note, -1)}</small>`, { use_markup: true, margin_start: 4 }));
    return w => {
        const row = new Gtk.ListBoxRow({ activatable: false, visible: true });
        child(row, w);
        if (GTK4) list.append(row); else list.add(row);
        return row;
    };
}

/* One row: text (+ small second line) on the left, a control on the right. */
function row(text, small, control) {
    const box = new Gtk.Box({ spacing: 14, margin_top: 8, margin_bottom: 8, margin_start: 12, margin_end: 12, visible: true });
    const left = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL, hexpand: true, valign: Gtk.Align.CENTER, visible: true });
    put(left, label(text));
    let smallLabel = null;
    if (small !== null && small !== undefined) { smallLabel = label(`<small>${GLib.markup_escape_text(small, -1)}</small>`, { use_markup: true, opacity: 0.75 }); put(left, smallLabel); }
    put(box, left);
    if (control) { control.valign = Gtk.Align.CENTER; put(box, control); }
    box._small = smallLabel;
    return box;
}

function buildPrefsWidget() {
    const s = ExtensionUtils.getSettings();
    const page = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL, spacing: 6, margin_top: 20, margin_bottom: 20, margin_start: 22, margin_end: 22, visible: true });

    const hb = new Gtk.Box({ spacing: 14, visible: true });
    put(hb, cat(52));
    put(hb, label(`<b><big>GmCat Monitor</big></b>\nVersion ${GLib.markup_escape_text(installedVersion(), -1)}`, { use_markup: true }));
    put(page, hb);

    const sw = key => { const w = new Gtk.Switch({ visible: true }); s.bind(key, w, 'active', Gio.SettingsBindFlags.DEFAULT); return w; };
    const combo = (key, items) => {
        const w = new Gtk.ComboBoxText({ visible: true });
        for (const [id, name] of items) w.append(id, name);
        s.bind(key, w, 'active-id', Gio.SettingsBindFlags.DEFAULT);
        return w;
    };
    // a row that only matters when its switch is on: greyed out while it's off
    const needs = (r, key) => { s.bind(key, r, 'sensitive', Gio.SettingsBindFlags.GET); return r; };

    // Look
    let add = group(page, 'Look', 'The GmCat style shows a pixel cat whose mood follows your computer.');
    add(row('Style', null, combo('theme', [['gmcat', 'GmCat'], ['plain', 'Plain']])));
    const who = add(row('Cat', null, combo('friend', [['gmcat', 'GmCat'], ['sage', 'Sage'], ['biscuit', 'Biscuit']])));
    const catOn = () => { who.sensitive = s.get_string('theme') === 'gmcat'; }; // the plain style has no cat
    s.connect('changed::theme', catOn); catOn();

    // Desktop panel
    add = group(page, 'Desktop panel');
    add(row('Show in the top bar', null, sw('show-panel')));
    needs(add(row('Numbers in the top bar', null, sw('panel-numbers'))), 'show-panel');
    add(row('Show on the desktop', null, sw('show-desktop')));
    needs(add(row('Side', null, combo('desktop-side', [['left', 'Left'], ['right', 'Right']]))), 'show-desktop');
    // picking a side puts a dragged panel back on that side
    s.connect('changed::desktop-side', () => { s.set_int('desktop-x', -1); s.set_int('desktop-y', -1); });
    const adj = new Gtk.Adjustment({ lower: 0.7, upper: 1.6, step_increment: 0.05 });
    s.bind('desktop-scale', adj, 'value', Gio.SettingsBindFlags.DEFAULT);
    needs(add(row('Size', null, new Gtk.Scale({ adjustment: adj, digits: 2, draw_value: false, width_request: 170, visible: true }))), 'show-desktop');
    needs(add(row('Lock in place', 'Off: drag the panel anywhere.', sw('desktop-locked'))), 'show-desktop');
    const back = new Gtk.Button({ label: 'Put back on the side', visible: true });
    back.connect('clicked', () => { s.set_int('desktop-x', -1); s.set_int('desktop-y', -1); });
    const moved = () => { back.sensitive = s.get_int('desktop-x') >= 0; };
    s.connect('changed::desktop-x', moved); moved();
    needs(add(row('Moved it?', null, back)), 'show-desktop');

    // Graphics and heat
    add = group(page, 'Graphics and heat');
    const found = Sensors.cards();
    add(row('Show graphics card', found.length ? 'How busy and warm it is, under Swap.' : 'No graphics card here shares its numbers.', sw('show-gpu')));
    if (found.length > 1) {
        for (const g of found) {
            const w = new Gtk.Switch({ visible: true, active: !s.get_strv('gpus-off').includes(g.id) });
            w.connect('notify::active', () => { const off = s.get_strv('gpus-off').filter(x => x !== g.id); if (!w.active) off.push(g.id); s.set_strv('gpus-off', off); });
            needs(add(row(g.name, null, w)), 'show-gpu');
        }
    }
    const unit = new Gtk.ComboBoxText({ visible: true });
    unit.append('c', '°C'); unit.append('f', '°F');
    unit.active_id = s.get_boolean('fahrenheit') ? 'f' : 'c';
    unit.connect('changed', () => s.set_boolean('fahrenheit', unit.active_id === 'f'));
    add(row('Temperatures in', null, unit));

    // Drives
    add = group(page, 'Drives');
    add(row('Show drives', 'Used and free space, under Swap.', sw('show-drives')));
    const pick = new Gtk.Button({ label: 'Choose…', visible: true });
    const drivesRow = row('Which drives', '', pick);
    const names = () => {
        const ids = s.get_strv('drives'), all = Drives.list();
        return ids.length ? ids.map(id => (all.find(d => d.id === id) || { name: id }).name).join(', ') : 'Main drive';
    };
    const showNames = () => { drivesRow._small.label = `<small>${GLib.markup_escape_text(names(), -1)}</small>`; };
    showNames();
    s.connect('changed::drives', showNames);
    pick.connect('clicked', () => pickDrives(s, GTK4 ? page.get_root() : page.get_toplevel()));
    needs(add(drivesRow), 'show-drives');

    // General
    add = group(page, 'General');
    add(row('Start with computer', null, sw('start-with-computer')));
    // the settings window also works while the monitor is closed, so keep the login file in step from here too
    s.connect('changed::start-with-computer', () => Launchers.sync(s.get_boolean('start-with-computer')));
    const sadj = new Gtk.Adjustment({ lower: 1, upper: 10, step_increment: 1 });
    s.bind('refresh-seconds', sadj, 'value', Gio.SettingsBindFlags.DEFAULT);
    add(row('Update the numbers every', 'Seconds.', new Gtk.SpinButton({ adjustment: sadj, visible: true })));

    // Updates
    add = group(page, 'Updates');
    updatesSection(s, add);

    put(page, label('<small>Free and open source. Collects nothing. Only goes online when you check for updates.</small>',
        { use_markup: true, justify: Gtk.Justification.CENTER, xalign: 0.5, margin_top: 14, opacity: 0.75 }));

    // GNOME 42 puts this inside its own scrolling page; a second scroller here stays 560 px tall when the window grows
    if (GTK4) return page;
    const scroll = new Gtk.ScrolledWindow({ hscrollbar_policy: Gtk.PolicyType.NEVER, min_content_height: 560, min_content_width: 460, visible: true });
    child(scroll, page);
    return scroll;
}

/* Check for updates: a spinner while checking, then Install / Skip / Not now. */
function updatesSection(s, add) {
    let current = installedVersion();
    const running = myVersion();
    const waiting = () => Updates.newer(current, running);   // installed, starts at the next login
    const box = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL, spacing: 10, margin_top: 12, margin_bottom: 12, margin_start: 12, margin_end: 12, visible: true });
    const top = new Gtk.Box({ spacing: 12, visible: true });
    const spin = new Gtk.Spinner({ visible: true, width_request: 22 });
    put(top, cat(40));
    const textBox = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL, hexpand: true, valign: Gtk.Align.CENTER, visible: true });
    const title = label(`<b>Version ${current}</b>`, { use_markup: true });
    const sub = label(waiting() ? `<small>Installed. It starts the next time you log in (running ${running} now).</small>`
        : '<small>Checks only when you press the button.</small>', { use_markup: true, opacity: 0.8 });
    put(textBox, title); put(textBox, sub);
    put(top, textBox);
    put(top, spin);
    const checkBtn = new Gtk.Button({ label: 'Check for updates', valign: Gtk.Align.CENTER, visible: true });
    checkBtn.get_style_context().add_class('suggested-action');
    put(top, checkBtn);
    put(box, top);

    const found = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL, spacing: 8, visible: false });
    const notes = label('', { visible: true });
    const bar = new Gtk.ProgressBar({ visible: false });
    const acts = new Gtk.Box({ spacing: 8, visible: true });
    const installBtn = new Gtk.Button({ label: 'Install update', visible: true });
    installBtn.get_style_context().add_class('suggested-action');
    const skipBtn = new Gtk.Button({ label: 'Skip this version', visible: true });
    const laterBtn = new Gtk.Button({ label: 'Not now', visible: true });
    put(acts, installBtn); put(acts, skipBtn); put(acts, laterBtn);
    put(found, notes); put(found, bar); put(found, acts);
    put(box, found);
    add(box);

    const say = (t, small) => { title.label = `<b>${GLib.markup_escape_text(t, -1)}</b>`; sub.label = `<small>${GLib.markup_escape_text(small, -1)}</small>`; };
    let info = null, pulse = 0;
    const busy = on => {
        checkBtn.sensitive = !on;
        if (on) spin.start(); else spin.stop();
    };
    // one main button at a time: while an update waits, Install is the main one
    const mainCheck = on => { const c = checkBtn.get_style_context(); if (on) c.add_class('suggested-action'); else c.remove_class('suggested-action'); };

    checkBtn.connect('clicked', () => {
        found.visible = false;
        mainCheck(true);
        busy(true);
        say('Checking…', 'Looking for a newer GmCat Monitor.');
        const started = GLib.get_monotonic_time();
        Updates.check(current, r => {
            // let the spinner play a moment, so a fast answer doesn't just flash
            const wait = Math.max(0, Math.round(1200 - (GLib.get_monotonic_time() - started) / 1000));
            GLib.timeout_add(GLib.PRIORITY_DEFAULT, wait, () => {
                busy(false);
                checkBtn.label = 'Check again';
                if (r.error) { say("Couldn't check", r.error); return GLib.SOURCE_REMOVE; }
                if (!r.available) {
                    say("You're up to date", waiting() ? `Version ${current} is installed. It starts the next time you log in.` : `Version ${current} is the newest.`);
                    return GLib.SOURCE_REMOVE;
                }
                info = r;
                const skipped = s.get_string('skip-version') === r.version;
                say(skipped ? `Version ${r.version} is out` : `Version ${r.version} is ready`,
                    skipped ? `You chose to skip this one. You have ${current}.` : `You have ${current}.`);
                notes.label = r.notes || '';
                notes.visible = !!r.notes;
                installBtn.label = skipped ? 'Install anyway' : 'Install update';
                skipBtn.visible = !skipped;
                [installBtn, skipBtn, laterBtn].forEach(b => { b.sensitive = true; });
                bar.visible = false;
                found.visible = true;
                mainCheck(false);
                return GLib.SOURCE_REMOVE;
            });
        });
    });
    laterBtn.connect('clicked', () => { found.visible = false; mainCheck(true); say(`Version ${current}`, 'Not now. Press Check for updates any time.'); });
    skipBtn.connect('clicked', () => {
        s.set_string('skip-version', info.version);
        found.visible = false;
        mainCheck(true);
        say(`Version ${current}`, `Skipped ${info.version}. You keep the version you have.`);
    });
    installBtn.connect('clicked', () => {
        [installBtn, skipBtn, laterBtn].forEach(b => { b.sensitive = false; });
        busy(true);
        bar.visible = true;
        pulse = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 120, () => { bar.pulse(); return GLib.SOURCE_CONTINUE; });
        say(`Downloading ${info.version}…`, 'This takes a few seconds.');
        Updates.install(info, err => {
            if (pulse) GLib.source_remove(pulse);
            pulse = 0;
            busy(false);
            bar.visible = false;
            if (err) {
                [installBtn, skipBtn, laterBtn].forEach(b => { b.sensitive = true; });
                say('Update not installed', err);
                return;
            }
            found.visible = false;
            mainCheck(true);
            current = info.version;
            say(`Version ${info.version} is installed`, 'It starts the next time you log in.');
        });
    });
}

/* The drive list: tick the drives to show. Plugged-in drives appear here once plugged in;
 * a picked drive that is unplugged right now stays in the list so it can be unticked. */
function pickDrives(s, parent) {
    const dlg = new Gtk.Dialog({ title: 'Which drives?', modal: true, transient_for: parent, use_header_bar: 1, default_width: 420 });
    dlg.add_button('Done', Gtk.ResponseType.CLOSE);
    const area = dlg.get_content_area();
    const box = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL, spacing: 10, margin_top: 16, margin_bottom: 16, margin_start: 18, margin_end: 18, visible: true });
    put(area, box);
    put(box, new Gtk.Label({ label: 'Tick the drives to show.\nPlug in a drive and it appears here.', xalign: 0, visible: true }));
    const listBox = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL, spacing: 6, visible: true });
    put(box, listBox);
    const note = new Gtk.Label({ label: '', xalign: 0, visible: true });
    put(box, note);
    const again = new Gtk.Button({ label: 'Look again', halign: Gtk.Align.START, visible: true });
    put(box, again);

    function fill() {
        let c;
        while ((c = listBox.get_first_child ? listBox.get_first_child() : listBox.get_children()[0])) listBox.remove(c);
        const all = Drives.list();
        const saved = s.get_strv('drives');
        const main = all.filter(d => d.main)[0] || all[0];
        const ticked = saved.length ? saved : (main ? [main.id] : []);
        const rows = all.slice();
        for (const id of saved) if (!rows.some(d => d.id === id)) rows.push({ id, name: id, gone: true });
        if (!rows.length) put(listBox, new Gtk.Label({ label: 'No drives found.', xalign: 0, visible: true }));
        const boxes = [];
        for (const d of rows) {
            const sz = d.gone ? null : Drives.sizeNow(d.id);
            const tags = (d.main ? ' · main' : '') + (d.external ? ' · plugged in' : '');
            const info = d.gone ? 'Not plugged in' : sz ? `${Drives.sizeText(sz.free)} free of ${Drives.sizeText(sz.total)}` : 'Size unknown';
            const cb = new Gtk.CheckButton({ visible: true, active: ticked.includes(d.id) });
            const lbl = new Gtk.Label({ use_markup: true, xalign: 0, visible: true,
                label: `<b>${GLib.markup_escape_text(d.name, -1)}</b>${GLib.markup_escape_text(tags, -1)}\n<small>${GLib.markup_escape_text(info + (d.id !== d.name ? ' · ' + d.id : ''), -1)}</small>` });
            boxes.push([cb, d.id]);
            cb.connect('toggled', () => {
                const picked = boxes.filter(([b]) => b.active).map(([, id]) => id);
                if (!picked.length) { cb.active = true; note.label = 'Keep at least one drive ticked.'; return; }
                note.label = '';
                s.set_strv('drives', picked);
            });
            if (GTK4) {   // a GTK 4 tick box can only hold a widget from 4.8 on (Ubuntu 22.04 has 4.6): text goes beside it
                const line = new Gtk.Box({ spacing: 8 });
                const tap = new Gtk.GestureClick();
                tap.connect('released', () => { cb.active = !cb.active; });
                lbl.add_controller(tap);
                line.append(cb); line.append(lbl);
                put(listBox, line);
            } else { cb.add(lbl); put(listBox, cb); }
        }
    }
    fill();
    again.connect('clicked', fill);
    dlg.connect('response', () => dlg.destroy());
    if (GTK4) dlg.present(); else dlg.show_all();
}
