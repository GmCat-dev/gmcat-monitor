'use strict';
/* "Close" and "Start with computer" for the top-bar version.
 * Close turns the extension off. Two small launcher files bring it back:
 *  - ~/.local/share/applications/gmcat-monitor-topbar.desktop  (always): "GmCat Monitor" in your apps opens it again
 *  - ~/.config/autostart/gmcat-monitor-topbar.desktop          (only while Start with computer is on): opens it at login
 * Used by extension.js and prefs.js (the settings window works even while the monitor is closed). */
const { Gio, GLib } = imports.gi;
const ExtensionUtils = imports.misc.extensionUtils;
const Me = ExtensionUtils.getCurrentExtension();

const FILE = 'gmcat-monitor-topbar.desktop';

function entry(autostart) {
    return '[Desktop Entry]\nType=Application\nName=GmCat Monitor\n' +
        'Comment=Show GmCat Monitor in the top bar\n' +
        `Exec=gnome-extensions enable ${Me.uuid}\n` +
        `Icon=${Me.path}/art/happy.png\nTerminal=false\nCategories=System;Monitor;\n` +
        (autostart ? 'NoDisplay=true\nX-GNOME-Autostart-enabled=true\n' : '');
}

function put(dir, text) {
    try {
        GLib.mkdir_with_parents(dir, 0o755);
        const f = Gio.File.new_for_path(`${dir}/${FILE}`);
        try {
            const [ok, old] = f.load_contents(null);
            if (ok && imports.byteArray.toString(old) === text) return;
        } catch (e) { /* not there yet */ }
        f.replace_contents(imports.byteArray.fromString(text), null, false, Gio.FileCreateFlags.REPLACE_DESTINATION, null);
    } catch (e) { logError(e, 'GmCat Monitor: could not write launcher'); }
}

function remove(dir) {
    try { Gio.File.new_for_path(`${dir}/${FILE}`).delete(null); } catch (e) { /* already gone */ }
}

/* Make the files match the setting. */
function sync(startWithComputer) {
    put(`${GLib.get_user_data_dir()}/applications`, entry(false));
    const auto = `${GLib.get_user_config_dir()}/autostart`;
    if (startWithComputer) put(auto, entry(true)); else remove(auto);
}

/* True while GNOME Shell itself has only just started (a login), so "Start with computer: off" can step aside. */
function shellJustStarted() {
    try {
        const [, stat] = GLib.file_get_contents('/proc/self/stat');
        const s = imports.byteArray.toString(stat);
        const startTicks = Number(s.slice(s.lastIndexOf(')') + 2).split(' ')[19]);
        const [, up] = GLib.file_get_contents('/proc/uptime');
        const uptime = parseFloat(imports.byteArray.toString(up));
        return uptime - startTicks / 100 < 120;   // USER_HZ is 100 on Linux
    } catch (e) {
        return false;
    }
}
