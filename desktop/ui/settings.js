// GmCat Monitor settings window. Every change saves straight away.
(function () {
  "use strict";
  var T = window.__TAURI__;
  var ids = ["theme", "showDesktop", "side", "scale", "refreshSeconds", "trayNumbers", "pinToWallpaper", "locked", "showDrives"];
  var cur = null, savedTimer = 0;
  function $(id) { return document.getElementById(id); }
  function say(t) { $("saved").textContent = t; clearTimeout(savedTimer); savedTimer = setTimeout(function () { $("saved").textContent = ""; }, 1500); }
  function controls(set) {
    cur = set;
    ids.forEach(function (k) { var el = $(k); if (el.type === "checkbox") el.checked = !!cur[k]; else el.value = String(cur[k]); });
    $("scaleV").textContent = Math.round(cur.scale * 100) + "%";
    $("putBack").disabled = !cur.pos;
    $("pickDrives").disabled = !cur.showDrives;
    pickedText();
  }

  // ---- drive picker (an in-page dialog, never the browser's own boxes)
  var known = [];   // the drives the app last listed
  function size(b) { return b >= 1000 * 1073741824 ? (b / 1099511627776).toFixed(1) + " TB" : (b / 1073741824).toFixed(0) + " GB"; }
  function esc(t) { return String(t).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }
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
    $("drivesPicked").textContent = !cur.showDrives ? "Turn on “Show drives” first" : ids.length ? ids.map(nameOf).join(", ") : "Main drive";
  }
  function listDrives() {
    if (T) return T.core.invoke("list_drives");
    return Promise.resolve(window.gmTestDrives || []); // browser test page
  }
  function drawList() {
    var ids = chosen();
    // a picked drive that is unplugged right now stays in the list, so it can be unticked
    var rows = known.slice();
    ((cur && cur.drives) || []).forEach(function (id) { if (!rows.some(function (d) { return d.id === id; })) rows.push({ id: id, name: id, present: false }); });
    $("driveList").innerHTML = rows.length ? rows.map(function (d, i) {
      var info = d.present === false ? "Not plugged in" : size(d.free) + " free of " + size(d.total);
      return '<label class="drive-item' + (d.present === false ? " away" : "") + '"><input type="checkbox" data-i="' + i + '"' + (ids.indexOf(d.id) >= 0 ? " checked" : "") + '>' +
        '<span><b>' + esc(d.name) + (d.main ? '<span class="tag">Main</span>' : '') + (d.external ? '<span class="tag">Plugged in</span>' : '') + '</b><small>' + esc(info) +
        (d.id !== d.name ? " · " + esc(d.id) : "") + '</small></span></label>';
    }).join("") : '<p class="drive-empty">No drives found.</p>';
    $("driveList").querySelectorAll("input").forEach(function (box) {
      box.addEventListener("change", function () {
        var picked = [];
        $("driveList").querySelectorAll("input").forEach(function (b) { if (b.checked) picked.push(rows[+b.getAttribute("data-i")].id); });
        if (!picked.length) { box.checked = true; say("Keep at least one drive ticked"); return; }
        cur = Object.assign({}, cur, { drives: picked });
        pickedText();
        if (T) T.core.invoke("save_settings", { settings: cur }).then(function () { say("Saved ✓"); });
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
  function fill(st) {
    controls(st.payload.settings);
    $("autostart").checked = !!st.autostart;
    document.querySelectorAll(".mac-only").forEach(function (e) { e.hidden = st.os !== "macos"; });
    document.querySelectorAll(".win-only").forEach(function (e) { e.hidden = st.os !== "windows"; });
    $("ver").textContent = "Version " + st.version;
    if (/welcome=1/.test(location.search)) {
      $("welcome").hidden = false;
      $("where").textContent = st.os === "windows"
        ? "Look for my face in the tray, bottom right. If you can't see me, click the little ^ arrow and drag me onto the taskbar so I stay in view."
        : st.os === "macos" ? "Look for my face in the menu bar, top right." : "Look for my face in your tray or top bar.";
    }
  }
  function save() {
    var next = Object.assign({}, cur);
    ids.forEach(function (k) {
      var el = $(k);
      next[k] = el.type === "checkbox" ? el.checked : (k === "scale" ? parseFloat(el.value) : k === "refreshSeconds" ? parseInt(el.value, 10) : el.value);
    });
    cur = next;
    $("scaleV").textContent = Math.round(cur.scale * 100) + "%";
    $("pickDrives").disabled = !cur.showDrives;
    pickedText();
    if (T) T.core.invoke("save_settings", { settings: next }).then(function () { say("Saved ✓"); });
  }
  $("putBack").addEventListener("click", function () {
    cur = Object.assign({}, cur, { pos: null });
    $("putBack").disabled = true;
    if (T) T.core.invoke("save_settings", { settings: cur }).then(function () { say("Back on the " + cur.side + " side ✓"); });
  });
  ids.forEach(function (k) { $(k).addEventListener(k === "scale" ? "input" : "change", save); });
  $("autostart").addEventListener("change", function () {
    if (T) T.core.invoke("set_autostart", { on: $("autostart").checked }).then(function (on) { $("autostart").checked = on; say(on ? "I'll start with your computer ✓" : "I won't start by myself ✓"); });
  });
  document.addEventListener("click", function (ev) {
    var a = ev.target.closest("[data-url]"); if (!a) return; ev.preventDefault();
    if (T && T.opener) T.opener.openUrl(a.getAttribute("data-url"));
  });
  window.gmFill = fill; // used by the browser test page
  window.gmLoadDrives = loadDrives;
  if (T) {
    T.core.invoke("get_state").then(fill);
    loadDrives();
    // keep in step when the tray menu changes a setting
    T.event.listen("stats", function (ev) { if (cur && JSON.stringify(ev.payload.settings) !== JSON.stringify(cur)) controls(ev.payload.settings); });
  }
})();
