// GmCat Monitor desktop panel: draws what the app sends every update.
(function () {
  "use strict";
  var ACCENT = { sleepy: "#8f93b8", happy: "#b8bde8", busy: "#7fb6ff", stressed: "#f2c14e", overload: "#ef5b5b", swapping: "#8fdc5a" };
  var HISTORY = 90;
  var panel = document.getElementById("panel"), cat = document.getElementById("cat"), line = document.getElementById("line");
  var shownCat = "art/happy.png", movable = false;
  function level(p) { return p < 60 ? [95, 209, 104] : p < 80 ? [242, 193, 78] : p < 92 ? [240, 138, 75] : [239, 91, 91]; }
  function rgb(c, a) { return "rgba(" + c[0] + "," + c[1] + "," + c[2] + "," + (a == null ? 1 : a) + ")"; }
  function gb(b) { return (b / 1073741824).toFixed(1); }
  function size(b) { return b >= 1000 * 1073741824 ? (b / 1099511627776).toFixed(1) + " TB" : b >= 1073741824 ? gb(b) + " GB" : Math.round(b / 1048576) + " MB"; }
  function esc(t) { return String(t).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }

  // one card per picked drive, under Swap: name, % used, a fill bar, free space
  var drivesBox = document.getElementById("drives");
  function bar(cv, pct, themed) {
    var dpr = window.devicePixelRatio || 1, w = cv.clientWidth, h = cv.clientHeight;
    if (cv.width !== Math.round(w * dpr)) { cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr); }
    var g = cv.getContext("2d"); g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, w, h);
    var c = level(pct);
    if (themed) {
      // chunky pixel blocks, GmCat style
      var n = 20, gap = 2, bw = (w - gap * (n - 1)) / n, on = pct > 0 ? Math.max(1, Math.round(n * pct / 100)) : 0;
      for (var i = 0; i < n; i++) { g.fillStyle = i < on ? rgb(c, 0.9) : "rgba(255,255,255,.10)"; g.fillRect(Math.round(i * (bw + gap)), 0, Math.max(1, Math.round(bw)), h); }
    } else {
      var r = h / 2;
      g.fillStyle = "rgba(255,255,255,.12)"; round(g, 0, 0, w, h, r); g.fill();
      if (pct > 0) { g.fillStyle = rgb(c, 0.95); round(g, 0, 0, Math.max(h, w * pct / 100), h, r); g.fill(); }
    }
  }
  function round(g, x, y, w, h, r) { g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); }
  function drives(list, themed) {
    list = list || [];
    var key = list.map(function (d) { return d.id + "|" + d.name; }).join("\n");
    if (drivesBox.getAttribute("data-key") !== key) {
      drivesBox.setAttribute("data-key", key);
      drivesBox.innerHTML = list.map(function (d) {
        return '<div class="card drive"><div class="top"><span class="name">' + esc(d.name) + '</span><span class="val">–</span></div>' +
          '<canvas class="bar"></canvas><p class="sub"><span class="free"></span><span class="io"></span></p></div>';
      }).join("");
    }
    var cards = drivesBox.querySelectorAll(".drive");
    list.forEach(function (d, i) {
      var el = cards[i], v = el.querySelector(".val");
      el.classList.toggle("away", !d.present);
      v.textContent = d.present ? Math.round(d.pct) + "%" : "–";
      v.style.color = d.present ? rgb(level(d.pct)) : "";
      el.querySelector(".free").textContent = d.present
        ? size(d.free) + " free of " + size(d.total)
        : "Not plugged in";
      // reading or writing right now (copying files, the system checking the drive...)
      var io = el.querySelector(".io");
      io.textContent = !d.present ? "" : d.busy ? "In use" : "Not in use";
      io.classList.toggle("busy", !!(d.present && d.busy));
      bar(el.querySelector("canvas"), d.present ? d.pct : 0, themed);
    });
  }

  // temperature: quiet while normal, coloured when hot
  function heat(el, c, f) {
    el.textContent = c == null ? "" : Math.round(f ? c * 1.8 + 32 : c) + (f ? "°F" : "°C");
    el.style.color = c == null || c < 75 ? "" : rgb(level(c < 85 ? 70 : c < 95 ? 85 : 95));
  }
  // one card per graphics card, under Swap: temperature, % busy, graph, name, its own memory
  var gpusBox = document.getElementById("gpus");
  function gpus(list, themed, f) {
    list = list || [];
    var key = list.map(function (g) { return g.id; }).join("\n");
    if (gpusBox.getAttribute("data-key") !== key) {
      gpusBox.setAttribute("data-key", key);
      gpusBox.innerHTML = list.map(function () {
        return '<div class="card gpu"><div class="top"><span class="name">Graphics</span><span class="temp"></span><span class="gval">–</span></div><canvas></canvas><p class="sub model"></p><p class="sub more"></p></div>';
      }).join("");
    }
    var cards = gpusBox.querySelectorAll(".gpu");
    list.forEach(function (g, i) {
      var el = cards[i], v = el.querySelector(".gval"), more = [];
      el.classList.toggle("away", !!g.asleep);
      v.textContent = g.usage == null ? "–" : Math.round(g.usage) + "%";
      v.style.color = g.usage == null ? "" : rgb(level(g.usage));
      heat(el.querySelector(".temp"), g.asleep ? null : g.temp, f);
      el.querySelector(".model").textContent = g.name;
      if (g.memUsed != null) more.push(g.memTotal ? gb(g.memUsed) + " of " + gb(g.memTotal) + " GB" : size(g.memUsed));
      if (g.power != null) more.push(Math.round(g.power) + " W");
      el.querySelector(".more").textContent = g.asleep ? "Asleep to save power" : more.join(" · ");
      graph(el.querySelector("canvas"), g.hist, themed);
    });
  }

  function graph(cv, data, themed) {
    var dpr = window.devicePixelRatio || 1, w = cv.clientWidth, h = cv.clientHeight;
    if (cv.width !== Math.round(w * dpr)) { cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr); }
    var g = cv.getContext("2d"); g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, w, h);
    g.strokeStyle = "rgba(255,255,255,.08)"; g.lineWidth = 1; g.beginPath();
    [0.5, 0.8].forEach(function (p) { var y = Math.round(h - h * p) + 0.5; g.moveTo(0, y); g.lineTo(w, y); }); g.stroke();
    if (!data || data.length < 2) return;
    var step = w / (HISTORY - 1);
    if (themed) {
      var bw = Math.max(2, Math.floor(step * 2));
      for (var i = data.length - 1, x = w - bw; i >= 0 && x > -bw; i -= 2, x -= bw + 1) {
        var bh = Math.max(1, Math.round(h * data[i] / 100));
        g.fillStyle = rgb(level(data[i]), 0.85); g.fillRect(x, h - bh, bw, bh);
      }
    } else {
      var x0 = w - (data.length - 1) * step, c = level(data[data.length - 1]);
      g.beginPath(); g.moveTo(x0, h);
      data.forEach(function (v, i) { g.lineTo(x0 + i * step, h - h * v / 100); });
      g.lineTo(w, h); g.closePath(); g.fillStyle = rgb(c, 0.25); g.fill();
      g.beginPath(); data.forEach(function (v, i) { (i ? g.lineTo : g.moveTo).call(g, x0 + i * step, h - h * v / 100); });
      g.strokeStyle = rgb(c, 0.95); g.lineWidth = 1.6; g.stroke();
    }
  }

  function setMood(m, friend) {
    var src = "art/" + (friend === "sage" || friend === "biscuit" ? friend + "/" : "") + m + ".png";
    if (src === shownCat) return;
    shownCat = src;
    cat.style.opacity = 0;
    setTimeout(function () { cat.src = src; cat.style.opacity = 1; }, 160);
  }

  function render(p) {
    var s = p.settings, themed = s.theme === "gmcat";
    movable = !s.locked && !s.pinToWallpaper;
    panel.className = "panel " + (themed ? "gmcat" : "plain") + (movable ? " movable" : "");
    panel.style.setProperty("--k", s.scale);
    panel.style.setProperty("--accent", ACCENT[p.mood] || ACCENT.happy);
    panel.hidden = false;
    setMood(p.mood, s.friend);
    line.textContent = themed ? p.line : "System · " + p.word;
    var cards = { cpu: [p.cpu, p.cores + " cores" + (p.load != null ? " · load " + p.load.toFixed(2) : ""), p.histCpu],
                  mem: [p.mem, gb(p.memUsed) + " of " + gb(p.memTotal) + " GB used", p.histMem],
                  swap: [p.swap, p.swapTotal ? gb(p.swapUsed) + " of " + gb(p.swapTotal) + " GB used" + (p.swapRate > 0.05 ? " · " + p.swapRate.toFixed(1) + " MB/s" : "") : "No swap set up", p.histSwap] };
    document.querySelectorAll(".card[data-k]").forEach(function (el) {
      var c = cards[el.getAttribute("data-k")], v = el.querySelector(".val");
      v.textContent = (el.getAttribute("data-k") === "swap" && !p.swapTotal) ? "–" : Math.round(c[0]) + "%";
      v.style.color = rgb(level(c[0]));
      el.querySelector(".sub").textContent = c[1];
      graph(el.querySelector("canvas"), c[2], themed);
    });
    heat(document.querySelector(".card[data-k=cpu] .temp"), p.cpuTemp, s.fahrenheit);
    gpus(s.showGpu ? p.gpus : [], themed, s.fahrenheit);
    drives(s.showDrives ? p.drives : [], themed);
  }
  window.gmRender = render; // used by the browser test page

  var T = window.__TAURI__;
  // press anywhere on the panel and drag to move it; the app remembers where it lands
  document.addEventListener("mousedown", function (ev) {
    if (ev.button !== 0 || !movable) return;
    ev.preventDefault();
    window.gmDragAsked = (window.gmDragAsked || 0) + 1; // read by the browser test
    if (T) T.core.invoke("start_drag");
  });
  if (T) {
    T.core.invoke("get_state").then(function (st) { render(st.payload); });
    T.event.listen("stats", function (ev) { render(ev.payload); });
  }
})();
