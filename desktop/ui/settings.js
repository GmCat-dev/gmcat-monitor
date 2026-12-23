// GmCat Monitor Settings. Every change saves straight away.
// Grouped the Apple way: Look, Desktop panel, Drives, General, Updates. The app only goes online
// when the person presses "Check for updates".
(function () {
  "use strict";
  var T = window.__TAURI__;
  var cur = null, os = "", version = "", toastTimer = 0;
  function $(id) { return document.getElementById(id); }
  function all(sel) { return Array.prototype.slice.call(document.querySelectorAll(sel)); }
  function say(t) { $("saved").textContent = t; clearTimeout(toastTimer); toastTimer = setTimeout(function () { $("saved").textContent = ""; }, 1800); }
  function esc(t) { return String(t).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }
  function send(next, msg) {
    cur = next;
    deps();
    if (T) return T.core.invoke("save_settings", { settings: next }).then(function () { if (msg !== false) say(msg || "Saved ✓"); });
    if (msg !== false) say(msg || "Saved ✓");
    return Promise.resolve();
  }

  // ---- show the settings
  function controls(set) {
    cur = set;
    all("[data-key]").forEach(function (el) { el.checked = !!cur[el.getAttribute("data-key")]; });
    all("input[name=theme]").forEach(function (r) { r.checked = r.value === cur.theme; });
    all("input[name=friend]").forEach(function (r) { r.checked = r.value === (cur.friend || "gmcat"); });
    all("input[name=side]").forEach(function (r) { r.checked = r.value === cur.side; });
    all("input[name=unit]").forEach(function (r) { r.checked = (r.value === "f") === !!cur.fahrenheit; });
    drawGpus();
    $("scale").value = String(cur.scale);
    $("refreshSeconds").value = String(cur.refreshSeconds);
    deps();
  }
  // rows that only matter when their switch is on look dimmed and can't be used
  function deps() {
    if (!cur) return;
    $("scaleV").textContent = Math.round(cur.scale * 100) + "%";
    all(".dep").forEach(function (el) {
      var on = !!cur[el.getAttribute("data-needs")];
      el.classList.toggle("off", !on);
      if (el.tagName === "BUTTON") el.disabled = !on;
    });
    $("putBack").disabled = !cur.pos;
    $("catRow").classList.toggle("off", cur.theme !== "gmcat"); // the plain style has no cat
    all("input[name=friend]").forEach(function (r) { r.disabled = cur.theme !== "gmcat"; });
    $("logo").src = $("updCat").src = "art/" + (cur.friend === "sage" || cur.friend === "biscuit" ? cur.friend + "/" : "") + "happy.png";
    pickedText();
  }
  function fill(st) {
    os = st.os; version = st.version;
    controls(st.payload.settings);
    $("autostart").checked = !!st.autostart;
    all(".mac-only").forEach(function (e) { e.hidden = os !== "macos"; });
    all(".win-only").forEach(function (e) { e.hidden = os !== "windows"; });
    $("ver").textContent = "Version " + version;
    if ($("update").getAttribute("data-state") === "idle") $("updTitle").textContent = "Version " + version;
    if (/welcome=1/.test(location.search)) {
      $("welcome").hidden = false;
      $("where").textContent = os === "windows"
        ? "Look for my face in the tray, bottom right. If you can't see me, click the little ^ arrow and drag me onto the taskbar so I stay in view."
        : os === "macos" ? "Look for my face in the menu bar, top right." : "Look for my face in your tray or top bar.";
    }
  }

  // ---- change the settings
  all("[data-key]").forEach(function (el) {
    el.addEventListener("change", function () { var n = Object.assign({}, cur); n[el.getAttribute("data-key")] = el.checked; send(n); });
  });
  all("input[name=theme]").forEach(function (r) { r.addEventListener("change", function () { send(Object.assign({}, cur, { theme: r.value })); }); });
  all("input[name=friend]").forEach(function (r) { r.addEventListener("change", function () { send(Object.assign({}, cur, { friend: r.value })); }); });
  all("input[name=side]").forEach(function (r) { r.addEventListener("change", function () { send(Object.assign({}, cur, { side: r.value, pos: null })); }); });
  all("input[name=unit]").forEach(function (r) { r.addEventListener("change", function () { send(Object.assign({}, cur, { fahrenheit: r.value === "f" })); }); });
  $("scale").addEventListener("input", function () { send(Object.assign({}, cur, { scale: parseFloat($("scale").value) }), false); });
  $("scale").addEventListener("change", function () { say("Saved ✓"); });
  $("refreshSeconds").addEventListener("change", function () { send(Object.assign({}, cur, { refreshSeconds: parseInt($("refreshSeconds").value, 10) })); });
  $("putBack").addEventListener("click", function () {
    send(Object.assign({}, cur, { pos: null }), "Back on the " + cur.side + " side ✓");
  });
  $("autostart").addEventListener("change", function () {
    if (T) T.core.invoke("set_autostart", { on: $("autostart").checked }).then(function (on) { $("autostart").checked = on; say(on ? "I'll start with your computer ✓" : "I won't start by myself ✓"); });
  });

  // ---- graphics cards: a switch per card, only when there is more than one
  var cards = null;
  function drawGpus() {
    if (!cards || !cur) return;
    var off = cur.gpusOff || [];
    $("gpuList").innerHTML = !cards.length ? '<div class="row"><span class="label muted">No graphics card here shares its numbers.</span></div>'
      : cards.length < 2 ? "" : cards.map(function (g, i) {
        return '<label class="row dep' + (cur.showGpu ? "" : " off") + '" data-needs="showGpu"><span class="label">' + esc(g.name) + '</span><input type="checkbox" class="sw" data-gpu="' + i + '"' + (off.indexOf(g.id) < 0 ? " checked" : "") + '></label>';
      }).join("");
    all("[data-gpu]").forEach(function (box) {
      box.addEventListener("change", function () {
        var id = cards[+box.getAttribute("data-gpu")].id, next = (cur.gpusOff || []).filter(function (x) { return x !== id; });
        if (!box.checked) next.push(id);
        send(Object.assign({}, cur, { gpusOff: next }));
      });
    });
  }
  function loadGpus() { return (T ? T.core.invoke("list_gpus") : Promise.resolve(window.gmTestGpus || [])).then(function (l) { cards = l || []; drawGpus(); }); }

  // ---- drive picker (an in-page dialog, never the browser's own boxes)
  var known = [];
  function size(b) { return b >= 1000 * 1073741824 ? (b / 1099511627776).toFixed(1) + " TB" : (b / 1073741824).toFixed(0) + " GB"; }
  function chosen() {
    var ids = (cur && cur.drives) || [];
    if (ids.length) return ids;
    var m = known.filter(function (d) { return d.main; })[0] || known[0];
    return m ? [m.id] : [];
  }
  function nameOf(id) { var d = known.filter(function (k) { return k.id === id; })[0]; return d ? d.name : id; }
  function pickedText() {
    if (!cur) return;
    var ids = cur.drives || [];
    $("drivesPicked").textContent = ids.length ? ids.map(nameOf).join(", ") : "Main drive";
  }
  function listDrives() { return T ? T.core.invoke("list_drives") : Promise.resolve(window.gmTestDrives || []); }
  function drawList() {
    var ids = chosen();
    var rows = known.slice();   // a picked drive that is unplugged right now stays, so it can be unticked
    ((cur && cur.drives) || []).forEach(function (id) { if (!rows.some(function (d) { return d.id === id; })) rows.push({ id: id, name: id, present: false }); });
    $("driveList").innerHTML = rows.length ? rows.map(function (d, i) {
      var info = d.present === false ? "Not plugged in" : size(d.free) + " free of " + size(d.total);
      return '<label class="drive-item' + (d.present === false ? " away" : "") + '"><input type="checkbox" data-i="' + i + '"' + (ids.indexOf(d.id) >= 0 ? " checked" : "") + '>' +
        '<span><b>' + esc(d.name) + (d.main ? '<span class="tag">Main</span>' : '') + (d.external ? '<span class="tag">Plugged in</span>' : '') + '</b><small>' + esc(info) +
        (d.id !== d.name ? " · " + esc(d.id) : "") + '</small></span></label>';
    }).join("") : '<p class="drive-empty">No drives found.</p>';
    all("#driveList input").forEach(function (box) {
      box.addEventListener("change", function () {
        var picked = [];
        all("#driveList input").forEach(function (b) { if (b.checked) picked.push(rows[+b.getAttribute("data-i")].id); });
        if (!picked.length) { box.checked = true; say("Keep at least one drive ticked"); return; }
        send(Object.assign({}, cur, { drives: picked }));
      });
    });
  }
  function loadDrives() { return listDrives().then(function (list) { known = list || []; pickedText(); }); }
  function openPicker() {
    $("drivesDlg").hidden = false;
    $("driveList").innerHTML = '<p class="drive-empty">Looking…</p>';
    loadDrives().then(function () { drawList(); $("drivesDone").focus(); });
  }
  function closePicker() { $("drivesDlg").hidden = true; $("pickDrives").focus(); }
  $("pickDrives").addEventListener("click", openPicker);
  $("drivesDone").addEventListener("click", closePicker);
  $("drivesRefresh").addEventListener("click", function () { loadDrives().then(drawList); });
  $("drivesDlg").addEventListener("click", function (ev) { if (ev.target === $("drivesDlg")) closePicker(); });
  document.addEventListener("keydown", function (ev) { if (ev.key === "Escape" && !$("drivesDlg").hidden) closePicker(); });

  // ---- updates: only when the button is pressed
  var found = null;
  function upd(state, title, sub) {
    $("update").setAttribute("data-state", state);
    $("checkBtn").classList.toggle("primary", state !== "found");   // one main button at a time: Install wins
    $("updTitle").textContent = title;
    $("updSub").textContent = sub;
  }
  function wait(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
  function checkCall() { return T ? T.core.invoke("check_update") : (window.gmTestUpdate ? window.gmTestUpdate.check() : Promise.resolve({ current: version, available: false })); }
  function installCall() { return T ? T.core.invoke("install_update") : (window.gmTestUpdate ? window.gmTestUpdate.install() : Promise.resolve()); }
  function check() {
    $("checkBtn").disabled = true;
    $("found").hidden = true;
    upd("checking", "Checking…", "Looking for a newer GmCat Monitor.");
    // the little hop plays at least a moment, so a fast answer doesn't just flash
    Promise.all([checkCall(), wait(1200)]).then(function (r) {
      var u = r[0];
      $("checkBtn").disabled = false;
      $("checkBtn").textContent = "Check again";
      if (u.error) { upd("error", "Couldn't check", u.error); return; }
      if (!u.available) { upd("uptodate", "You're up to date", "Version " + (u.current || version) + " is the newest."); return; }
      found = u;
      upd("found", u.skipped ? "Version " + u.version + " is out" : "Version " + u.version + " is ready",
        u.skipped ? "You chose to skip this one. You have " + (u.current || version) + "." : "You have " + (u.current || version) + ".");
      $("foundNotes").textContent = u.notes || "";
      $("foundNotes").hidden = !u.notes;
      $("installBtn").hidden = !u.canInstall;
      $("installBtn").textContent = u.skipped ? "Install anyway" : "Install update";
      $("downloadBtn").hidden = !!u.canInstall;
      $("skipBtn").hidden = !!u.skipped;
      $("dlBar").hidden = true;
      all(".found-actions .btn").forEach(function (b) { b.disabled = false; });
      $("found").hidden = false;
    }, function () {
      $("checkBtn").disabled = false;
      upd("error", "Couldn't check", "Couldn't check for updates right now. Try again in a bit.");
    });
  }
  $("checkBtn").addEventListener("click", check);
  $("laterBtn").addEventListener("click", function () {
    $("found").hidden = true;
    upd("idle", "Version " + version, "Not now. Press Check for updates any time.");
  });
  $("skipBtn").addEventListener("click", function () {
    var v = found && found.version;
    send(Object.assign({}, cur, { skipVersion: v }), false);
    $("found").hidden = true;
    upd("idle", "Version " + version, "Skipped " + v + ". You keep the version you have.");
  });
  $("downloadBtn").addEventListener("click", function () { if (T && T.opener) T.opener.openUrl("https://apps.gmcat.io/monitor/"); });
  $("installBtn").addEventListener("click", function () {
    all(".found-actions .btn").forEach(function (b) { b.disabled = true; });
    $("checkBtn").disabled = true;
    $("dlBar").hidden = false;
    upd("checking", "Downloading " + found.version + "…", "GmCat Monitor restarts by itself when it's done.");
    installCall().then(function () {
      upd("checking", "Installing…", "GmCat Monitor is restarting.");
    }, function (e) {
      $("checkBtn").disabled = false;
      all(".found-actions .btn").forEach(function (b) { b.disabled = false; });
      $("dlBar").hidden = true;
      upd("error", "Update not installed", String(e || "Something went wrong. Try again in a bit."));
    });
  });
  function progress(p) {
    var pct = p.total ? Math.min(100, Math.round(100 * p.done / p.total)) : 0;
    $("dlBar").firstElementChild.style.width = pct + "%";
    if (p.total) $("updSub").textContent = "Downloading… " + pct + "%";
  }

  document.addEventListener("click", function (ev) {
    var a = ev.target.closest("[data-url]"); if (!a) return; ev.preventDefault();
    if (T && T.opener) T.opener.openUrl(a.getAttribute("data-url"));
  });
  // browser test page hooks
  window.gmFill = fill;
  window.gmLoadDrives = loadDrives;
  window.gmLoadGpus = loadGpus;
  window.gmProgress = progress;
  if (T) {
    T.core.invoke("get_state").then(fill);
    loadDrives();
    loadGpus();
    T.event.listen("update-progress", function (ev) { progress(ev.payload); });
    // keep in step when the tray menu changes a setting
    T.event.listen("stats", function (ev) { if (cur && JSON.stringify(ev.payload.settings) !== JSON.stringify(cur)) controls(ev.payload.settings); });
  }
})();
