// Benchmarks page: the numbers behind each mark on hover and keyboard focus (data-tip), a crosshair readout on the
// frame-time trace (data-series), and sorting for the "All numbers" tables (table.sortable). Nothing is animated.
(function () {
  var tip = document.createElement("div");
  tip.className = "tip";
  tip.setAttribute("role", "tooltip");
  tip.hidden = true;
  document.body.appendChild(tip);
  var shown = null;

  function fill(d, owner) {
    var title = document.createElement("div");
    title.className = "tip-title";
    title.textContent = d.title;
    tip.replaceChildren(title);
    d.rows.forEach(function (r) {
      var row = document.createElement("div"), v = document.createElement("b"), k = document.createElement("span");
      row.className = "tip-row";
      if (r[2]) { var sw = document.createElement("i"); sw.style.background = r[2]; row.appendChild(sw); }
      v.textContent = r[0];
      k.textContent = r[1];
      row.append(v, k);
      tip.appendChild(row);
    });
    tip.hidden = false;
    shown = owner;
  }
  // next to the point, flipped to the other side near an edge, and always inside the window
  function place(x, y) {
    var w = tip.offsetWidth, h = tip.offsetHeight, m = 12, W = document.documentElement.clientWidth, H = innerHeight;
    var left = x + 16 + w + m > W ? x - 16 - w : x + 16;
    var top = y + 16 + h + m > H ? y - 16 - h : y + 16;
    tip.style.left = Math.max(m, Math.min(left, W - w - m)) + "px";
    tip.style.top = Math.max(m, Math.min(top, H - h - m)) + "px";
  }
  function hide() {
    tip.hidden = true;
    shown = null;
    document.querySelectorAll(".trace.hover").forEach(function (t) { t.classList.remove("hover"); });
  }

  // frame-time trace: snap to the nearest bin, mark each series there and list them all
  function traceAt(chart, e) {
    var plot = chart.querySelector(".plot"), r = plot.getBoundingClientRect();
    if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) return false;
    var d = chart._series || (chart._series = JSON.parse(chart.getAttribute("data-series")));
    var n = d.series[0][1].length, i = Math.min(n - 1, Math.floor((e.clientX - r.left) / r.width * n));
    var x = ((i + 0.5) / n * 100) + "%", css = getComputedStyle(chart);
    chart.querySelector(".cross").style.left = x;
    chart.querySelectorAll(".pt").forEach(function (pt, j) {
      var s = d.series[j];
      if (!s) return;
      pt.style.left = x;
      pt.style.top = ((d.ymax - s[1][i]) / d.ymax * 100) + "%";
    });
    chart.classList.add("hover");
    var colours = [css.getPropertyValue("--muted"), css.getPropertyValue("--accent")];
    fill({ title: ((i + 0.5) * d.dt).toFixed(1) + " s", rows: d.series.map(function (s, j) {
      return [s[1][i].toFixed(2) + " ms", s[0] + ", " + (1000 / s[1][i]).toFixed(0) + " FPS", colours[j]];
    }) }, chart);
    place(e.clientX, e.clientY);
    return true;
  }

  document.addEventListener("pointermove", function (e) {
    var chart = e.target.closest && e.target.closest(".trace");
    if (chart && traceAt(chart, e)) return;
    document.querySelectorAll(".trace.hover").forEach(function (t) { t.classList.remove("hover"); });
    var el = e.target.closest && e.target.closest("[data-tip]");
    if (!el) { if (shown) hide(); return; }
    if (el !== shown) fill(JSON.parse(el.getAttribute("data-tip")), el);
    place(e.clientX, e.clientY);
  });
  document.addEventListener("pointerdown", function (e) {
    var chart = e.target.closest && e.target.closest(".trace");
    if (chart && traceAt(chart, e)) return;
    var el = e.target.closest && e.target.closest("[data-tip]");
    if (el && e.pointerType !== "mouse") { fill(JSON.parse(el.getAttribute("data-tip")), el); place(e.clientX, e.clientY); return; }
    if (e.pointerType !== "mouse") hide();
  });
  document.addEventListener("pointerleave", hide);
  document.addEventListener("focusin", function (e) {
    var el = e.target.closest && e.target.closest("[data-tip]");
    if (!el) return;
    fill(JSON.parse(el.getAttribute("data-tip")), el);
    var r = el.getBoundingClientRect();
    place(r.left + Math.min(r.width, 280) - 16, r.bottom - 8);
  });
  document.addEventListener("focusout", hide);
  document.addEventListener("keydown", function (e) { if (e.key === "Escape" && shown) hide(); });
  addEventListener("scroll", function () { if (shown && document.activeElement !== shown) hide(); }, { passive: true });

  // sortable tables: a heading is a button; numbers sort biggest first, text A to Z; a second press turns it round.
  // Only the first body sorts: the groups under it ("Together") stay where they are.
  document.querySelectorAll("table.sortable").forEach(function (table) {
    var ths = table.tHead.rows[0].cells, body = table.tBodies[0];
    Array.prototype.forEach.call(ths, function (th, col) {
      if (!th.textContent) return;
      var b = document.createElement("button");
      b.type = "button";
      b.className = "sort";
      b.textContent = th.textContent;
      th.replaceChildren(b);
      b.addEventListener("click", function () {
        var num = th.classList.contains("num"), was = th.getAttribute("aria-sort");
        var dir = was ? (was === "descending" ? "ascending" : "descending") : (num ? "descending" : "ascending");
        Array.prototype.forEach.call(ths, function (h) { h.removeAttribute("aria-sort"); });
        th.setAttribute("aria-sort", dir);
        var rows = Array.prototype.slice.call(body.rows);
        var key = function (tr) {
          var c = tr.cells[col];
          if (!c) return num ? -Infinity : "";
          return num ? (c.hasAttribute("data-v") ? parseFloat(c.getAttribute("data-v")) : -Infinity) : c.textContent.trim().toLowerCase();
        };
        rows.sort(function (a, b) {
          var x = key(a), y = key(b), o = x < y ? -1 : x > y ? 1 : 0;
          return dir === "ascending" ? o : -o;
        });
        body.append.apply(body, rows);
      });
    });
  });
})();
