// CVAR Index: search (with its syntax, see the Syntax popover), four filters (Category, Set via, Flags, Properties: tick
// a value to include it, press its "not" to exclude it; ticked values in one filter are any-of), sort, and rows that
// open to show how to set the cvar. The data is inlined in the page; rows render 200 at a time as the table scrolls.
// The view lives in the URL (?q=&names=1&cat=&xcat=&set=&xset=&flag=&xflag=&prop=&xprop=&sort=), #name opens a cvar.
(function () {
  "use strict";
  var D = JSON.parse(document.getElementById("cvar-data").textContent);
  var PAGE = 200;
  // the rows after the first 200 are in the page as plain HTML until here (static_rest in site_cvars.py): from now on
  // they are drawn as the table scrolls
  var rest = document.getElementById("idx-rest");
  if (rest) rest.remove();
  var CONSOLE_H = [0, 1, 5, 6, 7, 9], GAMEINFO_H = [0, 3, 4, 5];   // HOW entries the console / gameinfo.gi can set
  var PROPS = [
    ["locked", "Locked online", "Can't be changed in online matches"],
    ["range", "Has a min or max", ""],
    ["gameinfo", "Set by Valve's gameinfo.gi", "To a value other than its default"],
    ["nodesc", "No description", ""]
  ];
  var COPY_SVG = '<svg viewBox="0 0 16 16" aria-hidden="true" focusable="false"><rect x="5.5" y="5.5" width="8" height="8" rx="1.5"/><path d="M10.5 3.5v-.5A1.5 1.5 0 0 0 9 1.5H3A1.5 1.5 0 0 0 1.5 3v6A1.5 1.5 0 0 0 3 10.5h.5"/></svg>';

  function slugify(s) { return s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, ""); }
  function fmt(n) { return n.toLocaleString("en-US"); }
  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined) e.textContent = text;
    return e;
  }

  var setMask = {};
  D.sets.forEach(function (s, i) { s[3].forEach(function (h) { setMask[h] = (setMask[h] || 0) | (1 << i); }); });
  var rows = D.rows.map(function (r, i) {
    var x = { i: i, n: r[0], v: r[1], d: r[2], c: r[3], f: r[4], lo: r[5], hi: r[6], gi: r[7], h: r[8], k: r[9],
              ln: r[0].toLowerCase(), ld: r[2].toLowerCase() };
    x.sm = setMask[x.h] || 0;
    x.pm = (x.k ? 1 : 0) | (x.lo || x.hi ? 2 : 0) | (x.gi ? 4 : 0) | (x.d ? 0 : 8);
    return x;
  });
  var byName = {};
  rows.forEach(function (r) { byName[r.n] = r; });

  var FACETS = [
    { key: "cat", label: "Category", get: function (r) { return 1 << r.c; },
      vals: D.cats.map(function (c) { return { slug: slugify(c), label: c, note: "" }; }) },
    { key: "set", label: "Set via", get: function (r) { return r.sm; },
      vals: D.sets.map(function (s) { return { slug: s[0], label: s[1], note: s[2] }; }) },
    { key: "flag", label: "Flags", get: function (r) { return r.f; },
      vals: D.flags.map(function (f) { return { slug: f[0], label: f[0], note: f[1], mono: true }; }) },
    { key: "prop", label: "Properties", get: function (r) { return r.pm; },
      vals: PROPS.map(function (p) { return { slug: p[0], label: p[1], note: p[2] }; }) }
  ];
  FACETS.forEach(function (F) { F.inc = 0; F.exc = 0; });

  var q = document.getElementById("q"), names = document.getElementById("names"), sort = document.getElementById("sort");
  var list = document.getElementById("list"), count = document.getElementById("count"), chips = document.getElementById("chips");
  var empty = document.getElementById("idx-empty"), more = document.getElementById("idx-more"), reset = document.getElementById("reset");
  var idx = document.getElementById("idx"), tb = document.getElementById("tb");
  var matches = [], shown = 0, hidden = 0, open = new Set(), HL = [], catCount = [];

  // ---- search: words, -exclusions, "phrases", ^prefix, suffix$, wild*cards, /regex/
  function parse(text) {
    var toks = [], re = /(-?)(?:"([^"]*)"?|\/((?:\\.|[^\/])+)\/|(\S+))/g, m;
    while ((m = re.exec(text))) {
      var neg = m[1] === "-", t;
      if (m[2] !== undefined) {
        if (!m[2].trim()) continue;
        t = { k: "word", s: m[2].toLowerCase() };
      } else if (m[3] !== undefined) {
        try { t = { k: "re", re: new RegExp(m[3], "i") }; }
        catch (err) { return { error: "Invalid regular expression /" + m[3] + "/" }; }
      } else {
        var w = m[4].toLowerCase();
        if (w === "-" || w === "^" || w === "$") continue;
        if (/[*?]/.test(w)) {
          var g = w.replace(/^\^|\$$/g, "").replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*").replace(/\?/g, ".");
          t = { k: "glob", re: new RegExp("^" + g + "$", "i") };
        } else if (w.charAt(0) === "^" && w.slice(-1) === "$") t = { k: "exact", s: w.slice(1, -1) };
        else if (w.charAt(0) === "^") t = { k: "pre", s: w.slice(1) };
        else if (w.slice(-1) === "$") t = { k: "suf", s: w.slice(0, -1) };
        else t = { k: "word", s: w };
      }
      t.neg = neg;
      toks.push(t);
    }
    return { toks: toks };
  }

  function hit(t, r, nameOnly) {
    switch (t.k) {
      case "word": return r.ln.indexOf(t.s) >= 0 || (!nameOnly && r.ld.indexOf(t.s) >= 0);
      case "pre": return r.ln.lastIndexOf(t.s, 0) === 0;
      case "suf": return r.ln.length >= t.s.length && r.ln.indexOf(t.s, r.ln.length - t.s.length) >= 0;
      case "exact": return r.ln === t.s;
      case "glob": return t.re.test(r.n);
      case "re": return t.re.test(r.n) || (!nameOnly && t.re.test(r.d));
    }
    return false;
  }

  // null: no match. Lower is better: an exact name (-1), then names starting with the words, containing them after an
  // underscore, containing them, then descriptions.
  function score(r, toks, whole, nameOnly) {
    if (r.ln === whole) return -1;
    var s = 0;
    for (var i = 0; i < toks.length; i++) {
      var t = toks[i], h = hit(t, r, nameOnly);
      if (h === t.neg) return null;
      if (!t.neg && t.k === "word") {
        var at = r.ln.indexOf(t.s);
        s += at === 0 ? 0 : at > 0 ? (r.ln.charAt(at - 1) === "_" ? 1 : 2) : 4;
      }
    }
    return s;
  }

  // a bit per facet the row is filtered out by
  function fails(r) {
    var m = 0;
    for (var j = 0; j < FACETS.length; j++) {
      var F = FACETS[j], v = F.get(r);
      if ((F.inc && !(v & F.inc)) || (v & F.exc)) m |= 1 << j;
    }
    return m;
  }

  function tally(cnt, v) {
    while (v) {
      var b = v & -v;
      cnt[31 - Math.clz32(b)]++;
      v ^= b;
    }
  }

  function byName_(a, b) { return a.r.i - b.r.i; }   // rows come sorted by name

  function apply() {
    var text = q.value.trim(), whole = text.toLowerCase(), P = parse(text), toks = P.toks || [];
    var nameOnly = names.checked;
    q.classList.toggle("bad", !!P.error);
    HL = toks.filter(function (t) { return !t.neg && t.k !== "glob" && t.k !== "re" && t.s; });
    var cnt = FACETS.map(function (F) { return F.vals.map(function () { return 0; }); });
    matches = [];
    hidden = 0;
    if (!P.error) {
      for (var i = 0; i < rows.length; i++) {
        var r = rows[i], s = toks.length ? score(r, toks, whole, nameOnly) : 0;
        if (s === null) continue;
        var fm = fails(r);
        if (!fm) for (var j = 0; j < FACETS.length; j++) tally(cnt[j], FACETS[j].get(r));
        else if (!(fm & (fm - 1))) tally(cnt[31 - Math.clz32(fm)], FACETS[31 - Math.clz32(fm)].get(r));
        // an exact name always shows, whatever the filters
        if (fm && s !== -1) { hidden++; continue; }
        matches.push({ r: r, s: s });
      }
    }
    var by = sort.value;
    if (by === "best" && toks.length) matches.sort(function (a, b) { return a.s - b.s || byName_(a, b); });
    else if (by === "za") matches.reverse();
    else if (by === "cat") matches.sort(function (a, b) { return a.r.c - b.r.c || byName_(a, b); });
    catCount = D.cats.map(function () { return 0; });
    matches.forEach(function (m) { catCount[m.r.c]++; });

    FACETS.forEach(function (F, j) {
      F.vals.forEach(function (v, i) {
        v.n.textContent = fmt(cnt[j][i]);
        v.li.classList.toggle("zero", !cnt[j][i]);
      });
    });

    list.textContent = "";
    shown = 0;
    renderMore();
    count.textContent = "";
    if (P.error) {
      count.append(el("span", "err", P.error));
    } else {
      count.append(el("b", "", fmt(matches.length)), " of " + fmt(rows.length));
      if (toks.length && hidden) {
        // a search that also matches cvars the filters hide says so, one click away
        var all = el("button", "", fmt(hidden) + " more without filters");
        all.type = "button";
        all.addEventListener("click", clearFilters);
        count.append(" · ", all);
      }
    }
    empty.hidden = matches.length > 0 || !!P.error;
    reset.dataset.all = toks.length && hidden ? "1" : "";
    reset.textContent = reset.dataset.all ? "Show " + fmt(hidden) + " without filters" : "Clear search and filters";
    writeURL();
  }

  // ---- rows
  function quote(v) { return v === "" || /[\s"]/.test(v) ? '"' + v.replace(/"/g, '\\"') + '"' : v; }
  function rangeText(r) {
    return r.lo && r.hi ? "[" + r.lo + ", " + r.hi + "]" : r.lo ? "≥ " + r.lo : "≤ " + r.hi;
  }

  // text with the search's words marked; names get a break opportunity after each underscore
  function marked(text, isName) {
    var lower = text.toLowerCase(), rs = [];
    HL.forEach(function (t) {
      if (t.k === "pre" || t.k === "suf" || t.k === "exact") {
        if (!isName) return;
        if (t.k === "pre" && lower.lastIndexOf(t.s, 0) === 0) rs.push([0, t.s.length]);
        if (t.k === "suf" && lower.slice(-t.s.length) === t.s) rs.push([lower.length - t.s.length, lower.length]);
        if (t.k === "exact" && lower === t.s) rs.push([0, lower.length]);
        return;
      }
      if (!isName && names.checked) return;
      for (var at = lower.indexOf(t.s); at >= 0; at = lower.indexOf(t.s, at + t.s.length)) rs.push([at, at + t.s.length]);
    });
    rs.sort(function (a, b) { return a[0] - b[0]; });
    var frag = document.createDocumentFragment(), pos = 0;
    function put(s, mark) {
      if (!s) return;
      var into = mark ? frag.appendChild(document.createElement("mark")) : frag;
      if (!isName) { into.append(s); return; }
      s.split("_").forEach(function (part, i, all) {
        into.append(part + (i < all.length - 1 ? "_" : ""));
        if (i < all.length - 1) into.appendChild(document.createElement("wbr"));
      });
    }
    rs.forEach(function (x) {
      if (x[1] <= pos) return;
      put(text.slice(pos, Math.max(pos, x[0])), false);
      put(text.slice(Math.max(pos, x[0]), x[1]), true);
      pos = x[1];
    });
    put(text.slice(pos), false);
    return frag;
  }

  function copyBtn(text, label, cls) {
    var b = el("button", cls || "x-copy");
    b.type = "button";
    b.dataset.copy = text;
    b.title = label;
    b.setAttribute("aria-label", label);
    b.innerHTML = COPY_SVG;
    return b;
  }

  function rowEl(r) {
    var tr = el("tr", "cv" + (open.has(r.n) ? " open" : ""));
    tr.dataset.i = r.i;
    var name = el("td", "c-name"), nm = el("button", "nm");
    nm.type = "button";
    nm.setAttribute("aria-expanded", open.has(r.n) ? "true" : "false");
    nm.appendChild(marked(r.n, true));
    name.append(nm, copyBtn(r.n, "Copy " + r.n, "cp"));

    var def = el("td", "c-def");
    def.appendChild(el("code", "", r.v === "" ? '""' : r.v));
    if (r.gi) {
      var gi = el("span", "gi", "gi ");
      gi.title = "Valve's gameinfo.gi sets " + r.gi;
      gi.appendChild(el("code", "", r.gi));
      def.appendChild(gi);
    }
    if (r.lo || r.hi) def.appendChild(el("span", "rg", rangeText(r)));

    var flags = el("td", "c-flags");
    D.flags.forEach(function (f, i) {
      if (!(r.f & (1 << i))) return;
      var s = el("span", "fl f-" + f[0]);
      f[0].split("_").forEach(function (part, i, all) {
        s.append(part + (i < all.length - 1 ? "_" : ""));
        if (i < all.length - 1) s.appendChild(document.createElement("wbr"));
      });
      if (f[1]) s.title = f[1];
      flags.append(s, " ");
    });

    var desc = el("td", "c-desc");
    if (r.d) desc.appendChild(marked(r.d, false));
    else desc.appendChild(el("span", "na", "n/a"));
    tr.append(name, def, flags, desc);
    return tr;
  }

  function detailEl(r) {
    var tr = el("tr", "cv-x"), td = el("td"), dl = el("dl", "xd");
    td.colSpan = 4;
    function item(k) {
      var dd = el("dd");
      for (var i = 1; i < arguments.length; i++) if (arguments[i] !== null) dd.append(arguments[i]);
      dl.append(el("dt", "", k), dd);
      return dd;
    }
    function line(text) {
      var w = el("span", "x-line");
      w.append(el("code", "", text), copyBtn(text, "Copy " + text));
      return w;
    }
    var plain = r.v.charAt(0) !== "[";   // vector defaults get no ready-made line
    if (plain && CONSOLE_H.indexOf(r.h) >= 0) item("Console", line(r.n + " " + quote(r.v)));
    if (plain && GAMEINFO_H.indexOf(r.h) >= 0) item("gameinfo.gi", line('"' + r.n + '" "' + r.v.replace(/"/g, '\\"') + '"'), el("span", "x-note", "in ConVars"));
    if (r.h >= 0) item("Set via", el("b", "", D.how[r.h][0]), el("span", "x-note", D.how[r.h][1]));
    else item("Set via", el("span", "na", "n/a"));
    item("Default", el("code", "", r.v === "" ? '""' : r.v));
    if (r.gi) item("Valve gameinfo.gi", el("code", "", r.gi));
    if (r.lo || r.hi) item("Range", el("code", "", rangeText(r)));
    var fl = D.flags.filter(function (f, i) { return r.f & (1 << i); });
    var fdd = item("Flags");
    if (!fl.length) fdd.appendChild(el("span", "na", "none"));
    fl.forEach(function (f) {
      var s = el("span", "x-flag");
      s.append(el("code", "fl f-" + f[0], f[0]), f[1] ? el("span", "x-note", f[1]) : "");
      fdd.appendChild(s);
    });
    if (r.k) item("Online", "Locked: can't be changed in online matches");
    item("Category", D.cats[r.c]);
    var a = el("a", "", "#" + r.n);
    a.href = "#" + encodeURIComponent(r.n);
    item("Link", a, copyBtn(location.origin + location.pathname + "#" + encodeURIComponent(r.n), "Copy link"));
    td.appendChild(dl);
    tr.appendChild(td);
    return tr;
  }

  function groupEl(c) {
    var tr = el("tr", "grp"), th = el("th", "", D.cats[c] + " ");
    th.colSpan = 4;
    th.scope = "colgroup";
    th.appendChild(el("small", "", fmt(catCount[c])));
    tr.appendChild(th);
    return tr;
  }

  function renderMore() {
    var end = Math.min(shown + PAGE, matches.length), frag = document.createDocumentFragment();
    for (var i = shown; i < end; i++) {
      var r = matches[i].r;
      if (sort.value === "cat" && (i === 0 || matches[i - 1].r.c !== r.c)) frag.appendChild(groupEl(r.c));
      frag.appendChild(rowEl(r));
      if (open.has(r.n)) frag.appendChild(detailEl(r));
    }
    list.appendChild(frag);
    shown = end;
  }

  if ("IntersectionObserver" in window) {
    new IntersectionObserver(function (es) {
      if (es[0].isIntersecting && shown < matches.length) renderMore();
    }, { rootMargin: "1600px 0px" }).observe(more);
  } else {
    PAGE = Infinity;
  }

  function setHash(name) {
    history.replaceState(null, "", location.pathname + location.search + (name ? "#" + encodeURIComponent(name) : ""));
  }

  function toggle(tr) {
    var r = rows[+tr.dataset.i], next = tr.nextElementSibling, nm = tr.querySelector(".nm");
    if (open.has(r.n)) {
      open.delete(r.n);
      if (next && next.classList.contains("cv-x")) next.remove();
      if (decodeURIComponent(location.hash.slice(1)) === r.n) setHash("");
    } else {
      open.add(r.n);
      tr.after(detailEl(r));
      setHash(r.n);
    }
    tr.classList.toggle("open", open.has(r.n));
    nm.setAttribute("aria-expanded", open.has(r.n) ? "true" : "false");
  }

  // ---- copying
  function copy(text, done) {
    if (navigator.clipboard && window.isSecureContext) {
      navigator.clipboard.writeText(text).then(done, function () {});
      return;
    }
    var ta = document.createElement("textarea");
    ta.value = text;
    ta.style.position = "fixed";
    ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.select();
    try { if (document.execCommand("copy")) done(); } catch (err) { /* nothing to copy with */ }
    ta.remove();
  }
  function flash(b, text) {
    b.classList.add("copied");
    var old = b.dataset.label;
    if (text) {
      if (old === undefined) b.dataset.label = old = b.textContent;
      b.textContent = text;
    }
    clearTimeout(b._t);
    b._t = setTimeout(function () {
      b.classList.remove("copied");
      if (text) b.textContent = old;
    }, 1200);
  }

  list.addEventListener("click", function (e) {
    var c = e.target.closest("[data-copy]");
    if (c) { copy(c.dataset.copy, function () { flash(c); }); return; }
    if (e.target.closest("a, .cv-x, .grp")) return;
    var tr = e.target.closest("tr.cv");
    if (!tr) return;
    // selecting text in a row doesn't open it
    if (!e.target.closest(".nm") && String(window.getSelection()).length) return;
    toggle(tr);
  });
  list.addEventListener("keydown", function (e) {
    if (!e.target.classList.contains("nm") || (e.key !== "ArrowDown" && e.key !== "ArrowUp")) return;
    var tr = e.target.closest("tr");
    do tr = e.key === "ArrowDown" ? tr.nextElementSibling : tr.previousElementSibling;
    while (tr && !tr.classList.contains("cv"));
    if (tr) {
      e.preventDefault();
      tr.querySelector(".nm").focus();
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      q.focus();
    }
  });
  q.addEventListener("keydown", function (e) {
    var first = list.querySelector(".nm");
    if (e.key === "ArrowDown" && first) { e.preventDefault(); first.focus(); }
  });

  document.getElementById("copy-names").addEventListener("click", function () {
    var b = this;
    copy(matches.map(function (m) { return m.r.n; }).join("\n"), function () { flash(b, "Copied " + fmt(matches.length)); });
  });
  document.getElementById("csv").addEventListener("click", function () {
    function cell(s) { s = String(s); return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; }
    var out = [["name", "default", "valve_gameinfo", "min", "max", "flags", "set_via", "locked_online", "category", "description"].join(",")];
    matches.forEach(function (m) {
      var r = m.r;
      out.push([r.n, r.v, r.gi, r.lo, r.hi,
                D.flags.filter(function (f, i) { return r.f & (1 << i); }).map(function (f) { return f[0]; }).join(" "),
                r.h >= 0 ? D.how[r.h][0] : "", r.k ? 1 : 0, D.cats[r.c], r.d].map(cell).join(","));
    });
    var a = el("a");
    a.href = URL.createObjectURL(new Blob(["﻿" + out.join("\r\n") + "\r\n"], { type: "text/csv;charset=utf-8" }));
    a.download = "deadlock-cvars-" + D.build + ".csv";
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 1000);
  });

  // ---- popovers (Syntax and the four filters): one open at a time; Escape or a click outside closes it
  var openPop = null;
  function pop(btn, panel, show) {
    if (show && openPop && openPop[0] !== btn) pop(openPop[0], openPop[1], false);
    panel.hidden = !show;
    btn.setAttribute("aria-expanded", show ? "true" : "false");
    openPop = show ? [btn, panel] : null;
  }
  function popup(btn, panel) {
    btn.addEventListener("click", function () { pop(btn, panel, panel.hidden); });
  }
  document.addEventListener("click", function (e) {
    if (openPop && !openPop[1].contains(e.target) && !openPop[0].contains(e.target)) pop(openPop[0], openPop[1], false);
  });
  popup(document.getElementById("help-btn"), document.getElementById("help"));

  // ---- filters
  var facetsEl = document.getElementById("facets");
  FACETS.forEach(function (F) {
    var wrap = el("div", "pop fx"), btn = el("button", "tb-btn fx-btn"), panel = el("div", "pop-panel fx-panel");
    btn.type = "button";
    btn.setAttribute("aria-expanded", "false");
    btn.setAttribute("aria-controls", "fx-" + F.key);
    F.badge = el("b", "fx-n");
    btn.append(F.label, F.badge);
    F.btn = btn;
    panel.id = "fx-" + F.key;
    panel.hidden = true;
    panel.setAttribute("role", "group");
    panel.setAttribute("aria-label", F.label);
    var top = el("div", "fx-top"), clear = el("button", "", "Clear");
    clear.type = "button";
    clear.addEventListener("click", function () { F.inc = F.exc = 0; sync(); apply(); });
    top.append(el("span", "", "Ticked: any of · not: none of"), clear);
    var ul = el("ul", "fx-list");
    F.vals.forEach(function (v, i) {
      var bit = 1 << i, li = el("li", "fx-v"), lab = el("label"), cb = el("input"), txt = el("span", "fx-l");
      cb.type = "checkbox";
      txt.appendChild(el(v.mono ? "code" : "span", "", v.label));
      if (v.note) txt.appendChild(el("small", "fx-note", v.note));
      v.n = el("small", "fx-c");
      lab.append(cb, txt, v.n);
      var x = el("button", "fx-x", "not");
      x.type = "button";
      x.title = "Leave these out";
      x.setAttribute("aria-label", "Exclude " + v.label);
      li.append(lab, x);
      ul.appendChild(li);
      v.cb = cb; v.x = x; v.li = li;
      cb.addEventListener("change", function () {
        if (cb.checked) { F.inc |= bit; F.exc &= ~bit; } else F.inc &= ~bit;
        sync();
        apply();
      });
      x.addEventListener("click", function () {
        if (F.exc & bit) F.exc &= ~bit; else { F.exc |= bit; F.inc &= ~bit; }
        sync();
        apply();
      });
    });
    panel.append(top, ul);
    wrap.append(btn, panel);
    facetsEl.appendChild(wrap);
    popup(btn, panel);
  });

  function sync() {
    chips.textContent = "";
    var any = false;
    FACETS.forEach(function (F) {
      var n = 0, first = true;
      F.vals.forEach(function (v, i) {
        var inc = !!(F.inc & (1 << i)), exc = !!(F.exc & (1 << i));
        v.cb.checked = inc;
        v.x.setAttribute("aria-pressed", exc ? "true" : "false");
        v.li.classList.toggle("on", inc);
        v.li.classList.toggle("off", exc);
        n += inc || exc ? 1 : 0;
      });
      F.badge.textContent = n ? String(n) : "";
      F.btn.classList.toggle("active", n > 0);
      [false, true].forEach(function (neg) {
        F.vals.forEach(function (v, i) {
          if (!((neg ? F.exc : F.inc) & (1 << i))) return;
          if (!neg && !first) chips.appendChild(el("span", "or", "or"));
          if (!neg) first = false;
          var c = el("button", "chip" + (neg ? " not" : ""));
          c.type = "button";
          c.setAttribute("aria-label", "Remove filter " + F.label + (neg ? " is not " : " is ") + v.label);
          c.append(el("span", "chip-k", F.label), el("span", "chip-op", neg ? "≠" : "="),
                   el(v.mono ? "code" : "span", "chip-v", v.label), el("span", "chip-x", "×"));
          c.addEventListener("click", function () {
            if (neg) F.exc &= ~(1 << i); else F.inc &= ~(1 << i);
            sync();
            apply();
          });
          chips.appendChild(c);
          any = true;
        });
      });
    });
    if (any) {
      var all = el("button", "chip-clear", "Clear filters");
      all.type = "button";
      all.addEventListener("click", clearFilters);
      chips.appendChild(all);
    }
    chips.hidden = !any;
  }

  function clearFilters() {
    FACETS.forEach(function (F) { F.inc = F.exc = 0; });
    sync();
    apply();
  }

  // ---- the URL
  function maskOf(F, s) {
    var m = 0;
    (s || "").split(",").forEach(function (slug) {
      F.vals.forEach(function (v, i) { if (v.slug === slug) m |= 1 << i; });
    });
    return m;
  }
  function slugsOf(F, m) {
    return F.vals.filter(function (v, i) { return m & (1 << i); }).map(function (v) { return v.slug; }).join(",");
  }
  function readURL() {
    var p = new URLSearchParams(location.search);
    q.value = p.get("q") || "";
    names.checked = p.get("names") === "1";
    sort.value = ["best", "az", "za", "cat"].indexOf(p.get("sort")) >= 0 ? p.get("sort") : "best";
    FACETS.forEach(function (F) { F.inc = maskOf(F, p.get(F.key)); F.exc = maskOf(F, p.get("x" + F.key)); });
  }
  function writeURL() {
    var p = new URLSearchParams();
    if (q.value.trim()) p.set("q", q.value.trim());
    if (names.checked) p.set("names", "1");
    FACETS.forEach(function (F) {
      if (F.inc) p.set(F.key, slugsOf(F, F.inc));
      if (F.exc) p.set("x" + F.key, slugsOf(F, F.exc));
    });
    if (sort.value !== "best") p.set("sort", sort.value);
    var s = p.toString().replace(/%2C/g, ",");
    history.replaceState(null, "", location.pathname + (s ? "?" + s : "") + location.hash);
  }

  var timer = 0;
  q.addEventListener("input", function () { clearTimeout(timer); timer = setTimeout(apply, 80); });
  names.addEventListener("change", apply);
  sort.addEventListener("change", apply);
  reset.addEventListener("click", function () {
    if (reset.dataset.all) return clearFilters();
    q.value = "";
    names.checked = false;
    sort.value = "best";
    clearFilters();
    q.focus();
  });
  document.addEventListener("keydown", function (e) {
    if (e.key === "Escape" && openPop) {
      var b = openPop[0];
      pop(b, openPop[1], false);
      b.focus();
      return;
    }
    if (e.key === "/" && !e.ctrlKey && !e.metaKey && !e.altKey && !/^(INPUT|SELECT|TEXTAREA)$/.test(document.activeElement.tagName)) {
      e.preventDefault();
      q.focus();
      q.select();
    }
  });

  // the column headings stay under the toolbar, which stays under the site's top bar
  if ("ResizeObserver" in window) {
    new ResizeObserver(function () { idx.style.setProperty("--tb-h", tb.offsetHeight + "px"); }).observe(tb);
  }

  // #name opens that cvar: in the current view if it's in it, otherwise searched by name
  function openHash() {
    var r = byName[decodeURIComponent(location.hash.slice(1))];
    if (!r) return false;
    open.add(r.n);
    apply();
    var at = matches.findIndex(function (m) { return m.r === r; });
    if (at < 0) {
      q.value = r.n;
      apply();
      at = matches.findIndex(function (m) { return m.r === r; });
    }
    while (shown <= at) renderMore();
    var tr = list.querySelector('tr.cv[data-i="' + r.i + '"]');
    if (tr) {
      list.querySelectorAll("tr.hl").forEach(function (x) { x.classList.remove("hl"); });
      tr.classList.add("hl");
      tr.scrollIntoView({ block: "center" });
    }
    return true;
  }
  window.addEventListener("hashchange", openHash);

  readURL();
  sync();
  if (!openHash()) apply();
})();
