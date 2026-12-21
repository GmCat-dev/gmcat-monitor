'use strict';
/* "Check for updates" for the GNOME version of GmCat Monitor. Runs only in the Settings window and only when
 * the person presses the button. Asks GitHub for the newest release; to install, downloads the GNOME zip,
 * checks it against the release's SHA256SUMS.txt, and installs it with the gnome-extensions tool.
 * The new version starts the next time the person logs in. */

const { Gio, GLib } = imports.gi;
const ByteArray = imports.byteArray;

const REPO = 'GmCat-dev/gmcat-monitor';
const UA = 'GmCat-Monitor-GNOME';

let Soup = null, SOUP3 = false;
function soup() {
    if (Soup) return Soup;
    try { imports.gi.versions.Soup = '3.0'; Soup = imports.gi.Soup; SOUP3 = true; }
    catch (e) { imports.gi.versions.Soup = '2.4'; Soup = imports.gi.Soup; SOUP3 = false; }
    return Soup;
}
let _session = null;
function session() {
    const S = soup();
    if (!_session) { _session = SOUP3 ? new S.Session({ user_agent: UA, timeout: 30 }) : new S.Session({ user_agent: UA, timeout: 30 }); }
    return _session;
}

/* GET a URL; cb(error, GLib.Bytes) */
function get(url, cb) {
    const S = soup();
    const msg = S.Message.new('GET', url);
    if (SOUP3) {
        session().send_and_read_async(msg, GLib.PRIORITY_DEFAULT, null, (s, res) => {
            try {
                const bytes = s.send_and_read_finish(res);
                if (msg.get_status() !== 200) return cb(new Error(`HTTP ${msg.get_status()}`));
                cb(null, bytes);
            } catch (e) { cb(e); }
        });
    } else {
        session().queue_message(msg, (_s, m) => {
            if (m.status_code !== 200) return cb(new Error(`HTTP ${m.status_code}`));
            cb(null, m.response_body.flatten().get_as_bytes());
        });
    }
}

function text(bytes) { return ByteArray.toString(ByteArray.fromGBytes ? ByteArray.fromGBytes(bytes) : bytes.get_data()); }

/* 0.2.10 > 0.2.9 */
function newer(a, b) {
    const pa = String(a).split('.').map(Number), pb = String(b).split('.').map(Number);
    for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
        const x = pa[i] || 0, y = pb[i] || 0;
        if (x !== y) return x > y;
    }
    return false;
}

function friendly(e) {
    const m = String(e && e.message || e).toLowerCase();
    if (/resolv|connect|network|timed out|timeout|http 0|cannot/.test(m)) return "Couldn't reach GitHub. Check your internet and try again.";
    return "Couldn't check for updates right now. Try again in a bit.";
}

/* cb({ available, version, notes, zip, sums } | { error }) */
function check(current, cb) {
    get(`https://api.github.com/repos/${REPO}/releases/latest`, (err, bytes) => {
        if (err) return cb({ error: friendly(err) });
        try {
            const r = JSON.parse(text(bytes));
            const version = String(r.tag_name || '').replace(/^v/, '');
            const zip = (r.assets || []).find(a => /^gmcat-monitor-gnome-.*\.zip$/.test(a.name));
            const sums = (r.assets || []).find(a => a.name === 'SHA256SUMS.txt');
            if (!version || !zip || !sums || !newer(version, current)) return cb({ available: false });
            const notes = (r.body || '').split('\n').filter(l => l.trim() && !/^(Built by|Check a file|Install help)/.test(l)).join('\n');
            cb({ available: true, version, notes, zip: { name: zip.name, url: zip.browser_download_url }, sums: sums.browser_download_url });
        } catch (e) { cb({ error: friendly(e) }); }
    });
}

/* Download, check the fingerprint, install. cb(errorText or null) */
function install(found, cb) {
    get(found.sums, (err, sumsBytes) => {
        if (err) return cb(friendly(err));
        const line = text(sumsBytes).split('\n').find(l => l.trim().endsWith(found.zip.name));
        const want = line ? line.trim().split(/\s+/)[0].toLowerCase() : '';
        if (!want) return cb("The update's fingerprint list is missing, so it was not installed.");
        get(found.zip.url, (err2, zipBytes) => {
            if (err2) return cb(friendly(err2));
            const got = GLib.compute_checksum_for_bytes(GLib.ChecksumType.SHA256, zipBytes);
            if (got !== want) return cb("The download didn't match its fingerprint, so it was not installed.");
            const path = GLib.build_filenamev([GLib.get_tmp_dir(), `gmcat-monitor-update-${GLib.get_real_time()}.zip`]);
            try {
                GLib.file_set_contents(path, ByteArray.fromGBytes ? ByteArray.fromGBytes(zipBytes) : zipBytes.get_data());
                const p = Gio.Subprocess.new(['gnome-extensions', 'install', '--force', path], Gio.SubprocessFlags.STDERR_PIPE);
                p.communicate_utf8_async(null, null, (proc, res) => {
                    let errText = '';
                    try { [, , errText] = proc.communicate_utf8_finish(res); } catch (e) { errText = e.message; }
                    try { Gio.File.new_for_path(path).delete(null); } catch (e) { /* already gone */ }
                    cb(proc.get_exit_status() === 0 ? null : `Couldn't install the update. ${(errText || '').trim().slice(0, 120)}`);
                });
            } catch (e) { cb(`Couldn't install the update. ${e.message}`); }
        });
    });
}
