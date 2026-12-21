'use strict';
const { Gtk, Gio, GLib, GdkPixbuf } = imports.gi;
const ExtensionUtils = imports.misc.extensionUtils;
const Me = ExtensionUtils.getCurrentExtension();
const Launchers = Me.imports.launchers;
const Drives = Me.imports.drives;
const GTK4 = Gtk.get_major_version() >= 4;   // GNOME 40+ settings windows use GTK 4
const put = (box, w) => GTK4 ? box.append(w) : box.add(w);

function init() {}

function buildPrefsWidget() {
    const s = ExtensionUtils.getSettings();
    const grid = new Gtk.Grid({ margin_top: 24, margin_bottom: 24, margin_start: 24, margin_end: 24, row_spacing: 14, column_spacing: 24, visible: true });
    let row = 0;

    const hb = new Gtk.Box({ spacing: 14, visible: true });
    let img;
    if (GTK4) { img = Gtk.Image.new_from_file(`${Me.path}/art/happy.png`); img.set_pixel_size(64); }
    else img = new Gtk.Image({ pixbuf: GdkPixbuf.Pixbuf.new_from_file_at_scale(`${Me.path}/art/happy.png`, 64, 64, true), visible: true });
    put(hb, img);
    const t = new Gtk.Label({ use_markup: true, xalign: 0, visible: true,
        label: '<b><big>GmCat Monitor</big></b>\nProcessor, memory and swap at a glance.' });
    put(hb, t);
    grid.attach(hb, 0, row++, 2, 1);

    function label(text) {
        return new Gtk.Label({ label: text, xalign: 0, hexpand: true, visible: true });
    }
    function addSwitch(text, key) {
        const w = new Gtk.Switch({ halign: Gtk.Align.END, visible: true });
        s.bind(key, w, 'active', Gio.SettingsBindFlags.DEFAULT);
        grid.attach(label(text), 0, row, 1, 1); grid.attach(w, 1, row++, 1, 1);
    }
    function addCombo(text, key, items) {
        const w = new Gtk.ComboBoxText({ halign: Gtk.Align.END, visible: true });
        for (const [id, name] of items) w.append(id, name);
        s.bind(key, w, 'active-id', Gio.SettingsBindFlags.DEFAULT);
        grid.attach(label(text), 0, row, 1, 1); grid.attach(w, 1, row++, 1, 1);
    }

    addCombo('Look', 'theme', [['gmcat', 'GmCat (mood cat)'], ['plain', 'Plain']]);
    addSwitch('Show in the top bar', 'show-panel');
    addSwitch('Numbers in the top bar', 'panel-numbers');
    addSwitch('Show on the desktop', 'show-desktop');
    addCombo('Desktop side', 'desktop-side', [['right', 'Right'], ['left', 'Left']]);
    // picking a side puts a dragged panel back on that side
    s.connect('changed::desktop-side', () => { s.set_int('desktop-x', -1); s.set_int('desktop-y', -1); });
    addSwitch('Lock desktop panel in place', 'desktop-locked');
    const back = new Gtk.Button({ label: 'Put back on the side', halign: Gtk.Align.END, visible: true });
    back.connect('clicked', () => { s.set_int('desktop-x', -1); s.set_int('desktop-y', -1); });
    grid.attach(label('Moved the desktop panel? (drag it anywhere)'), 0, row, 1, 1); grid.attach(back, 1, row++, 1, 1);
    addSwitch('Start with computer', 'start-with-computer');
    // the settings window also works while the monitor is closed, so keep the login file in step from here too
    s.connect('changed::start-with-computer', () => Launchers.sync(s.get_boolean('start-with-computer')));

    const adj = new Gtk.Adjustment({ lower: 0.7, upper: 1.6, step_increment: 0.05 });
    s.bind('desktop-scale', adj, 'value', Gio.SettingsBindFlags.DEFAULT);
    const sc = new Gtk.Scale({ adjustment: adj, digits: 2, width_request: 200, halign: Gtk.Align.END, visible: true });
    grid.attach(label('Desktop panel size'), 0, row, 1, 1); grid.attach(sc, 1, row++, 1, 1);

    // drives: a switch, then a button that opens the list of drives to tick
    addSwitch('Show drives on the desktop (used and free space, under Swap)', 'show-drives');
    const pick = new Gtk.Button({ label: 'Choose drives…', halign: Gtk.Align.END, visible: true });
    s.bind('show-drives', pick, 'sensitive', Gio.SettingsBindFlags.GET);
    const pickedLabel = label('');
    const names = () => {
        const ids = s.get_strv('drives'), all = Drives.list();
        if (!s.get_boolean('show-drives')) return 'Which drives (turn on “Show drives” first)';
        if (!ids.length) return 'Which drives: Main drive';
        return 'Which drives: ' + ids.map(id => (all.find(d => d.id === id) || { name: id }).name).join(', ');
    };
    const showNames = () => { pickedLabel.label = names(); };
    pickedLabel.wrap = true;
    showNames();
    s.connect('changed::drives', showNames);
    s.connect('changed::show-drives', showNames);
    pick.connect('clicked', () => pickDrives(s, GTK4 ? grid.get_root() : grid.get_toplevel()));
    grid.attach(pickedLabel, 0, row, 1, 1); grid.attach(pick, 1, row++, 1, 1);

    const sadj = new Gtk.Adjustment({ lower: 1, upper: 10, step_increment: 1 });
    s.bind('refresh-seconds', sadj, 'value', Gio.SettingsBindFlags.DEFAULT);
    const sp = new Gtk.SpinButton({ adjustment: sadj, halign: Gtk.Align.END, visible: true });
    grid.attach(label('Update every (seconds)'), 0, row, 1, 1); grid.attach(sp, 1, row++, 1, 1);

    return grid;
}

/* The drive list: tick the drives to show. Plugged-in drives appear here once plugged in;
 * a picked drive that is unplugged right now stays in the list so it can be unticked. */
function pickDrives(s, parent) {
    const dlg = new Gtk.Dialog({ title: 'Which drives?', modal: true, transient_for: parent, use_header_bar: 1, default_width: 420 });
    dlg.add_button('Done', Gtk.ResponseType.CLOSE);
    const area = dlg.get_content_area();
    const box = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL, spacing: 10, margin_top: 16, margin_bottom: 16, margin_start: 18, margin_end: 18, visible: true });
    put(area, box);
    put(box, new Gtk.Label({ label: 'Tick the drives to show on the desktop.\nPlug in a USB drive and it shows up here.', xalign: 0, visible: true }));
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
        const ticked = saved.length ? saved : (all.filter(d => d.main)[0] || all[0] ? [(all.filter(d => d.main)[0] || all[0]).id] : []);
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
            if (GTK4) cb.set_child(lbl); else cb.add(lbl);
            boxes.push([cb, d.id]);
            cb.connect('toggled', () => {
                const picked = boxes.filter(([b]) => b.active).map(([, id]) => id);
                if (!picked.length) { cb.active = true; note.label = 'Keep at least one drive ticked.'; return; }
                note.label = '';
                s.set_strv('drives', picked);
            });
            put(listBox, cb);
        }
    }
    fill();
    again.connect('clicked', fill);
    dlg.connect('response', () => dlg.destroy());
    if (GTK4) dlg.present(); else dlg.show_all();
}
