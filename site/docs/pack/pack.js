// Pack Builder: HUD++ and gameinfo.gi plus the options picked here, as one zip made in the browser.
// The data (#pack-data) is site/pack.toml with every pak's number, size and CRC-32, written by site/build.py. Each pak
// is served deflated once from /dl/pack/, so the zip is those pieces with headers around them: nothing is compressed
// here. gameinfo.gi is CompLock's with the picked options' lines (the same edit as build.py's gameinfo_with()).
// The selection is kept in localStorage; a pack's mods.txt links back to it (/?pack=soundcap,particles:reduced,...).
(() => {
  "use strict";
  const D = JSON.parse(document.getElementById("pack-data").textContent);
  const app = document.getElementById("pack-app");
  const OPT = new Map(D.option.map(o => [o.id, o]));
  const STORE = "complock-pack";
  const BASE_CHOICE = D.base.filter(b => b.choice);        // HUD++'s damage number versions: one is always picked
  // the field of view (gameinfo.gi's r_aspectratio, a slider in its row): stock ("0", the screen's own shape) or one of
  // from..to in steps of by, as gameinfo.gi writes them ("1.90")
  const FOV = (() => {
    const b = D.base.find(x => x.fov);
    if (!b) return null;
    const f = b.fov, values = ["0"];
    for (let i = 0; f.from + i * f.by <= f.to + 1e-9; i++) values.push((f.from + i * f.by).toFixed(2));
    return Object.assign({}, f, { values });
  })();

  // ---------- helpers
  function h(tag, attrs, ...kids) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v == null || v === false) continue;
      if (k === "class") el.className = v;
      else if (k === "text") el.textContent = v;
      else if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
      else el.setAttribute(k, v === true ? "" : v);
    }
    for (const k of kids.flat(Infinity)) if (k != null && k !== false) el.append(k);
    return el;
  }
  // an event for Google Analytics, where it's on the page (site/build.py)
  const track = (name, params) => { if (window.gtag) window.gtag("event", name, params); };
  const svg = (d, cls) => {
    const s = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    s.setAttribute("viewBox", "0 0 16 16"); s.setAttribute("aria-hidden", "true"); s.setAttribute("focusable", "false");
    if (cls) s.setAttribute("class", cls);
    for (const p of [].concat(d)) {
      const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
      path.setAttribute("d", p); s.append(path);
    }
    return s;
  };
  const ICON = {
    down: "M8 2.5v8.5M4 7.5l4 4 4-4M3 13.5h10",
    check: "M3.5 8.5l3 3 6-7", play: "M5 3.2v9.6L12.6 8z", app: "M2 3.5h12v9H2zM2 6.5h12",
  };
  // CompLock Updater, the Windows app that installs the pack: its source, and the zip of its newest release (built
  // there from a version tag, so this link never needs changing)
  const APP = "https://github.com/jcStani/CompLock-Updater";
  const size = n => {
    for (const [u, s] of [["MB", 1 << 20], ["KB", 1 << 10]]) if (n >= s) { const v = n / s; return (v < 10 ? v.toFixed(1) : v.toFixed(0)) + " " + u; }
    return n + " B";
  };
  const store = {
    get() { try { return JSON.parse(localStorage.getItem(STORE) || "null"); } catch { return null; } },
    set(v) { try { localStorage.setItem(STORE, JSON.stringify(v)); } catch { /* private mode: the address still holds it */ } },
  };
  // one tooltip for the page, fixed to the viewport so no card or list clips it: below its target, so the option's name
  // above stays readable (above it at the bottom of the screen), the arrow on the target's middle. ms > 0 hides it
  // again after that long (a tap has no hover to end).
  const tip = (() => {
    const el = h("div", { class: "pk-tip", "aria-hidden": "true", hidden: true });
    document.body.append(el);
    let owner = null, timer = 0;
    const hide = who => { if (who && who !== owner) return; el.hidden = true; owner = null; clearTimeout(timer); };
    const show = (target, text, ms) => {
      clearTimeout(timer);
      owner = target; el.textContent = text; el.hidden = false;
      const r = target.getBoundingClientRect(), w = el.offsetWidth, ht = el.offsetHeight;
      const bar = document.querySelector(".topbar"), roof = (bar ? bar.getBoundingClientRect().bottom : 0) + 8;
      const mid = r.left + r.width / 2, x = Math.max(8, Math.min(innerWidth - w - 8, mid - 22));
      const below = r.bottom + 10 + ht <= innerHeight - 8 || r.top - ht - 10 < roof;
      el.classList.toggle("below", below);
      el.style.left = x + "px";
      el.style.top = (below ? r.bottom + 10 : r.top - ht - 10) + "px";
      el.style.setProperty("--arrow", mid - x + "px");
      if (ms) timer = setTimeout(hide, ms);
    };
    addEventListener("scroll", () => hide(), { passive: true });
    addEventListener("resize", () => hide());
    document.addEventListener("keydown", e => { if (e.key === "Escape") hide(); });
    document.addEventListener("pointerdown", e => { if (owner && !owner.contains(e.target)) hide(); });
    return { show, hide };
  })();

  // ---------- selection: {option id: true | choice id}; an option with gameinfo_else (lines its pack gets while it
  // is off) is false when off, and on in a link or saved pack that doesn't name it (one from before it existed)
  let sel = {};
  const kept = {};                                         // the version an option had when it was turned off
  const defaultChoice = o => (o.choice || []).find(c => c.default) || (o.choice || [])[0];
  const isOn = id => sel[id] != null && sel[id] !== false;
  const included = o => !!(o.included && isOn(o.included));   // part of another option that's on: nothing to add
  const effOn = o => isOn(o.id) || included(o);

  function setOn(id, on) {
    const o = OPT.get(id);
    if (on) sel[id] = o.choice ? (sel[id] || kept[id] || defaultChoice(o).id) : true;   // back with the version it had
    else { if (o.choice) kept[id] = sel[id]; if (o.gameinfo_else) sel[id] = false; else delete sel[id]; }
    changed();
    if (on) lit(id);
  }
  // a version picked; of an option that is off too, which turns it on with that version
  function choose(id, cid) {
    const was = isOn(id);
    sel[id] = cid;
    changed();
    if (!was) lit(id);
  }
  // a band of green crosses the row of an option that was just turned on (the row's ::after: pack.css)
  function lit(id) {
    const row = app.querySelector('.pk-row[data-id="' + id + '"]');
    if (row && row.animate && !quiet()) row.animate([{ opacity: 1, transform: "translateX(-70%)" }, { opacity: 1, transform: "translateX(70%)" }],
      { duration: 800, easing: GLIDE, pseudoElement: "::after" });
  }
  // the field of view picked: sel.fov holds a value other than CompLock's (which adds no line to gameinfo.gi)
  const fovValue = () => (FOV && sel.fov) || (FOV && FOV.default);
  function setFov(v) {
    if (v === fovValue()) return;
    if (v === FOV.default) delete sel.fov; else sel.fov = v;
    changed();
  }
  // a base with versions keeps one picked: the default where the selection has none
  function withBase(s) {
    for (const b of BASE_CHOICE) if (!b.choice.some(c => c.id === s[b.id])) s[b.id] = defaultChoice(b).id;
    return s;
  }
  function encode() {
    return [...BASE_CHOICE.filter(b => sel[b.id] !== defaultChoice(b).id).map(b => b.id + ":" + sel[b.id]),
      ...D.option.filter(o => isOn(o.id) && !o.gameinfo_else).map(o => sel[o.id] === true ? o.id : o.id + ":" + sel[o.id]),
      ...D.option.filter(o => o.gameinfo_else && !isOn(o.id)).map(o => o.id + ":off"),
      ...(FOV && sel.fov ? ["fov:" + sel.fov] : [])].join(",");
  }
  function decode(text) {
    const out = {};
    for (const o of D.option) if (o.gameinfo_else) out[o.id] = true;
    for (const part of text.split(",")) {
      const [id, cid] = part.split(":");
      if (id === "fov") { if (FOV && FOV.values.includes(cid) && cid !== FOV.default) out.fov = cid; continue; }
      const o = OPT.get(id) || BASE_CHOICE.find(b => b.id === id);
      if (!o) continue;
      if (o.gameinfo_else) out[id] = cid !== "off" && cid !== "false";
      else if (o.choice) out[id] = (o.choice.find(c => c.id === cid) || defaultChoice(o)).id;
      else if (cid !== "off" && cid !== "false") out[id] = true;   // "ragdolls:off", from when that option was on unless named off
    }
    return withBase(out);
  }

  // ---------- what goes in the zip
  function resolve() {
    const files = [], lines = {}, off = {}, flags = [];
    const add = f => { if (!files.includes(f)) files.push(f); };
    for (const o of D.option) if (o.flag && isOn(o.id)) flags.push(o.flag);
    for (const b of BASE_CHOICE) {   // HUD++'s damage numbers: its build and gameinfo.gi lines
      const c = b.choice.find(x => x.id === sel[b.id]) || defaultChoice(b);
      if (c.flag) flags.push(c.flag);
      Object.assign(lines, c.gameinfo || {});
      Object.assign(off, c.gameinfo_off || {});
    }
    for (const b of D.base) {
      Object.assign(lines, b.gameinfo || {});   // gameinfo.gi lines every pack gets
      const key = flags.slice().sort().join("+");
      if (b.pak) add(key && b.variants && b.variants[key] ? b.variants[key] : b.pak);
      (b.paks || []).forEach(add);
    }
    if (FOV && sel.fov) lines[FOV.cvar] = sel.fov;   // replaces the line CompLock's gameinfo.gi has
    for (const o of D.option) {
      if (!isOn(o.id)) Object.assign(lines, o.gameinfo_else || {});   // an option that sets a line while it is off
      if (!isOn(o.id) || included(o)) continue;
      const c = o.choice && o.choice.find(x => x.id === sel[o.id]);
      for (const x of [o, c]) {
        if (!x) continue;
        if (x.pak) add(x.pak);
        (x.paks || []).forEach(add);
        Object.assign(lines, x.gameinfo || {});
        Object.assign(off, x.gameinfo_off || {});
      }
    }
    for (const k in lines) delete off[k];   // a line something in the pack sets stays on
    const paks = files.map(f => Object.assign({ file: f }, D.files[f])).sort((a, b) => a.num - b.num);
    const nums = paks.map(p => p.num);
    if (new Set(nums).size !== nums.length) throw new Error("two paks with the same number: " + paks.map(p => p.file).join(", "));
    const down = paks.reduce((n, p) => n + p.parts.reduce((m, q) => m + q.csize, 0), 0);
    return { paks, lines, off, down };
  }

  // the FPS gain over the game without mods, estimated from the numbers on the rows: HUD++ and gameinfo.gi (each over
  // the stock one), the damage numbers picked against the default ones, and every option that's on (each over HUD++ and
  // gameinfo.gi), multiplied together (a row's est_avg and est_low where it has them). Mods overlap, so the more changes
  // are on, the more the damage numbers' and options' part is raised towards est_scale's power: one change on is that
  // row's number, all of them (est_scale.n) the measured full pack
  const pct = v => { const m = /^([+\u2212-]?)(\d+(?:\.\d+)?)%$/.exec(String(v || "")); return m ? (m[1] && m[1] !== "+" ? -1 : 1) * m[2] / 100 : 0; };
  function estimate() {
    const base = { avg: 1, low: 1 }, more = { avg: 1, low: 1 };
    let count = 0;
    const n = (x, k) => pct(x["est_" + k] || x[k]);
    const times = (into, x, by) => {
      let changed = false;
      for (const k in into) { const f = (1 + n(x, k)) / (by ? 1 + n(by, k) : 1); into[k] *= f; changed = changed || f !== 1; }
      return changed;
    };
    for (const b of D.base) {
      times(base, b);
      if (b.choice && times(more, b.choice.find(c => c.id === sel[b.id]) || defaultChoice(b), defaultChoice(b))) count++;
    }
    for (const o of D.option) {
      if (!isOn(o.id) || included(o)) continue;
      const c = o.choice && o.choice.find(x => x.id === sel[o.id]);
      if (times(more, c && (c.avg || c.low) ? c : o)) count++;
    }
    const s = D.est_scale, t = s && s.n > 1 ? Math.min(1, Math.max(0, count - 1) / (s.n - 1)) : 0;
    const pow = k => (s ? 1 + (s[k] - 1) * t : 1);
    return { avg: base.avg * more.avg ** pow("avg") - 1, low: base.low * more.low ** pow("low") - 1 };
  }
  const signed = x => (x < 0 ? "\u2212" : "+") + (Math.abs(x) * 100).toFixed(1) + "%";

  // gameinfo.gi with these ConVars: a line the block has gets the value, a line it has commented out (Ragdolls off's
  // cl_disable_ragdolls) is uncommented with it, any other goes under the Pack Builder's heading.
  // off: lines the pack has commented out (a version's gameinfo_off): one the block sets is commented out in place,
  // the others go under the Pack Builder's heading as comments
  function gameinfo(text, convars, off = {}) {
    const m = /^(\t*)ConVars[ \t]*\r?\n\1\{[ \t]*\r?\n/m.exec(text);
    const start = m.index + m[0].length, end = text.indexOf("\n" + m[1] + "}", start);
    let block = text.slice(start, end);
    const add = [];
    const name = k => '"' + k.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + '"';
    for (const [k, v] of Object.entries(convars)) {
      const re = new RegExp('^(\\s*' + name(k) + '\\s+)"[^"\\r\\n]*"', "m");
      const out = new RegExp('^([ \\t]*)//[ \\t]*(' + name(k) + '\\s+)"[^"\\r\\n]*"', "m");   // a line the file has commented out
      if (re.test(block)) block = block.replace(re, (_, a) => a + '"' + v + '"');
      else if (out.test(block)) block = block.replace(out, (_, a, b) => a + b + '"' + v + '"');   // is uncommented in place
      else add.push(m[1] + '\t"' + k + '" "' + v + '"\n');
    }
    for (const [k, v] of Object.entries(off)) {
      if (k in convars) continue;
      const re = new RegExp('^([ \\t]*)(' + name(k) + '\\s+"[^"\\r\\n]*")', "m");
      if (re.test(block)) block = block.replace(re, (_, a, b) => a + "// " + b);
      else add.push(m[1] + '\t// "' + k + '" "' + v + '"\n');
    }
    const head = add.length ? m[1] + "\t// CompLock Pack Builder\n" + add.join("") + "\n" : "";
    return text.slice(0, start) + head + block + text.slice(end);
  }

  function shareUrl() { return location.origin + "/?pack=" + (encode() || "none") + "#build"; }

  function modsTxt(r) {
    const lines = ["CompLock pack, made with the Pack Builder. pak01 loads first, and a lower number wins when two paks",
      "change the same file. Delete these files to remove it, then verify the game files in Steam.", ""];
    for (const p of r.paks) lines.push(p.parts.map(q => q.name).join(" + ") + "  " + p.title + "  (" + p.file + ")");
    const gi = Object.entries(r.lines), out = Object.entries(r.off);
    lines.push("", "gameinfo.gi: CompLock's" + (gi.length + out.length ? ", with" : ""));
    for (const [k, v] of gi) lines.push('  "' + k + '" "' + v + '"');
    for (const [k, v] of out) lines.push('  // "' + k + '" "' + v + '"  (commented out)');
    lines.push("", "This pack in the Pack Builder: " + shareUrl(), "");
    return lines.join("\r\n");
  }

  // ---------- the zip
  const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
  function crc32(u8) { let c = 0xFFFFFFFF; for (let i = 0; i < u8.length; i++) c = CRC[(c ^ u8[i]) & 255] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; }
  // entries: {name, data (Blob or Uint8Array), crc, size, csize, method 0 stored | 8 deflated}
  function zipParts(entries, when) {
    const time = (when.getHours() << 11) | (when.getMinutes() << 5) | (when.getSeconds() >> 1);
    const date = ((when.getFullYear() - 1980) << 9) | ((when.getMonth() + 1) << 5) | when.getDate();
    const put = (dv, list) => list.forEach(([o, v, s]) => s === 4 ? dv.setUint32(o, v >>> 0, true) : dv.setUint16(o, v, true));
    const parts = [], dir = [];
    let off = 0;
    for (const e of entries) {
      const name = new TextEncoder().encode(e.name), m = e.method || 0;
      const lh = new DataView(new ArrayBuffer(30)), cd = new DataView(new ArrayBuffer(46));
      put(lh, [[0, 0x04034b50, 4], [4, 20, 2], [8, m, 2], [10, time, 2], [12, date, 2], [14, e.crc, 4], [18, e.csize, 4], [22, e.size, 4], [26, name.length, 2]]);
      put(cd, [[0, 0x02014b50, 4], [4, 20, 2], [6, 20, 2], [10, m, 2], [12, time, 2], [14, date, 2], [16, e.crc, 4], [20, e.csize, 4], [24, e.size, 4], [28, name.length, 2], [42, off, 4]]);
      parts.push(new Uint8Array(lh.buffer), name, e.data);
      dir.push(new Uint8Array(cd.buffer), name);
      off += 30 + name.length + e.csize;
    }
    const len = dir.reduce((n, p) => n + p.length, 0), end = new DataView(new ArrayBuffer(22));
    put(end, [[0, 0x06054b50, 4], [8, entries.length, 2], [10, entries.length, 2], [12, len, 4], [16, off, 4]]);
    return [...parts, ...dir, new Uint8Array(end.buffer)];
  }
  // a part's deflated data: one file, or pieces of one stream (url a list) for a pak too big for one file on the host
  async function fetchPart(url, csize, tick) {
    const chunks = [];
    let n = 0;
    for (const u of [].concat(url)) {
      const res = await fetch(u, { cache: "force-cache" });
      if (!res.ok) throw new Error(res.status + " for " + u);
      if (!res.body || !res.body.getReader) { const b = await res.blob(); tick(b.size); chunks.push(b); n += b.size; continue; }
      const reader = res.body.getReader();
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        chunks.push(value); n += value.length; tick(value.length);
      }
    }
    if (n !== csize) throw new Error("got " + n + " bytes of " + csize + " for " + url);
    return new Blob(chunks);
  }
  // the same as one stream for the installer: the first piece's response, then the other pieces fetched in turn
  function partStream(urls, first) {
    let i = 1, reader = first.body.getReader();
    return new ReadableStream({ async pull(ctl) {
      for (;;) {
        if (!reader) {
          if (i === urls.length) { ctl.close(); return; }
          const res = await fetch(urls[i], { cache: "force-cache" });
          if (!res.ok) throw new Error(res.status + " for " + urls[i]);
          reader = res.body.getReader(); i++;
        }
        const { done, value } = await reader.read();
        if (done) { reader = null; continue; }
        ctl.enqueue(value);
        return;
      }
    } });
  }
  let busy = false;
  const progress = new Set();   // views that show the download state: fn(state)
  async function build() {
    if (busy) return;
    busy = true;
    const r = resolve();
    let got = 0;
    const say = s => progress.forEach(f => f(s));
    say({ kind: "run", got: 0, total: r.down });
    try {
      const entries = [];
      for (const p of r.paks) {
        for (const q of p.parts) {
          const data = await fetchPart(q.url, q.csize, n => { got += n; say({ kind: "run", got, total: r.down }); });
          entries.push({ name: "game/citadel/addons/" + q.name, data, crc: q.crc, size: q.size, csize: q.csize, method: 8 });
        }
      }
      const enc = new TextEncoder();
      const text = [["game/citadel/gameinfo.gi", gameinfo(D.gameinfo, r.lines, r.off)], ["game/citadel/addons/mods.txt", modsTxt(r)]];
      for (const [name, t] of text) {
        const u8 = enc.encode(t);
        entries.unshift({ name, data: u8, crc: crc32(u8), size: u8.length, csize: u8.length, method: 0 });
      }
      const blob = new Blob(zipParts(entries, new Date()), { type: "application/zip" });
      const a = h("a", { href: URL.createObjectURL(blob), download: D.zip, hidden: true });
      document.body.append(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 60000);
      say({ kind: "done", total: blob.size });
      track("pack_download", { pack: encode() || "none", method: "zip" });
    } catch (e) {
      say({ kind: "error", message: String(e.message || e) });
    } finally {
      busy = false;
    }
  }

  // ---------- one row on its own: its paks (the version picked) in a small zip laid out like the pack's, or gameinfo.gi
  // as the pack would have it
  function ownFiles(x) {
    if (x.id === "gameinfo") return [];
    if (D.base.includes(x)) return resolve().paks.filter(p => [x.pak, ...(x.paks || []), ...Object.values(x.variants || {})].includes(p.file));
    const c = x.choice && (x.choice.find(y => y.id === sel[x.id]) || defaultChoice(x));
    return [x, c].filter(Boolean).flatMap(y => [...(y.pak ? [y.pak] : []), ...(y.paks || [])]).map(f => Object.assign({ file: f }, D.files[f]));
  }
  function ownButton(x) {
    const gi = x.id === "gameinfo";
    if (!gi && !ownFiles(x).length) return null;
    const label = () => "Download " + x.title + " on its own" + (gi ? "" : " (" + size(ownFiles(x).reduce((n, p) => n + p.parts.reduce((m, q) => m + q.csize, 0), 0)) + ")");
    const b = h("button", { type: "button", class: "pk-own", onclick: async () => {
      if (b.classList.contains("running")) return;
      b.classList.add("running"); b.classList.remove("bad");
      try {
        const entries = [];
        if (gi) {
          const own = resolve(), u8 = new TextEncoder().encode(gameinfo(D.gameinfo, own.lines, own.off));
          entries.push({ name: "game/citadel/gameinfo.gi", data: u8, crc: crc32(u8), size: u8.length, csize: u8.length, method: 0 });
        }
        for (const p of ownFiles(x)) for (const q of p.parts)
          entries.push({ name: "game/citadel/addons/" + q.name, data: await fetchPart(q.url, q.csize, () => {}), crc: q.crc, size: q.size, csize: q.csize, method: 8 });
        const a = h("a", { href: URL.createObjectURL(new Blob(zipParts(entries, new Date()), { type: "application/zip" })),
          download: D.zip.replace(/(-pack)?\.zip$/, "") + " " + x.title.replace(/[\\/:*?"<>|]/g, "") + ".zip", hidden: true });
        document.body.append(a); a.click(); a.remove();
        setTimeout(() => URL.revokeObjectURL(a.href), 60000);
        track("row_download", x.choice ? { row: x.id, version: sel[x.id] || defaultChoice(x).id } : { row: x.id });
      } catch (e) {
        b.classList.add("bad"); tip.show(b, "That didn't work: " + String(e.message || e) + ".", 4000);
      } finally {
        b.classList.remove("running");
      }
    } }, svg(ICON.down));
    b.addEventListener("pointerenter", e => { if (e.pointerType !== "touch") tip.show(b, label()); });
    b.addEventListener("pointerleave", () => tip.hide(b));
    b.addEventListener("focus", () => { if (b.matches(":focus-visible")) tip.show(b, label()); });
    b.addEventListener("blur", () => tip.hide(b));
    onSync(() => b.setAttribute("aria-label", label()));
    return b;
  }

  // ---------- views: every view registers what to update when the selection changes
  const syncs = [];
  const onSync = f => { syncs.push(f); f(); };
  function changed() {
    store.set({ sel });
    syncs.forEach(f => f());
  }

  function compare(o) {
    if (!o.before) return null;
    const v = h("div", { class: "ba-view ba-js", role: "slider", tabindex: "0", "aria-label": o.alt || o.title, "aria-valuemin": "0", "aria-valuemax": "100", "aria-valuenow": String(o.split || 50),
      style: "--ba:" + (o.split || 50) + (o.ratio ? ";aspect-ratio:" + o.ratio : "") },
      h("img", { src: o.before, alt: "", loading: "lazy", draggable: "false" }),
      h("img", { class: "ba-after", src: o.after, alt: "", loading: "lazy", draggable: "false" }),
      h("span", { class: "ba-tag before", "data-label": o.before_label || "Stock" }), h("span", { class: "ba-tag after", "data-label": o.after_label || o.title }), h("span", { class: "ba-line" }));
    let pos = o.split || 50, drag = false;   // split: where the line starts, in % from the left (on the subject)
    const set = p => { pos = Math.max(0, Math.min(100, p)); v.style.setProperty("--ba", pos); v.setAttribute("aria-valuenow", String(Math.round(pos))); };
    const at = e => { const r = v.getBoundingClientRect(); return (e.clientX - r.left) / r.width * 100; };
    const end = () => { drag = false; v.classList.remove("dragging"); };
    v.addEventListener("pointerdown", e => { if (e.button !== 0) return; drag = true; v.setPointerCapture(e.pointerId); v.classList.add("dragging"); set(at(e)); });
    v.addEventListener("pointermove", e => { if (drag) set(at(e)); });
    ["pointerup", "pointercancel", "lostpointercapture"].forEach(t => v.addEventListener(t, end));
    v.addEventListener("keydown", e => { const s = { ArrowLeft: -2, ArrowRight: 2, Home: -100, End: 100 }[e.key]; if (s !== undefined) { set(pos + s); e.preventDefault(); } });
    return h("figure", { class: "ba pk-ba" }, v);
  }
  function sounds(o) {
    if (!o.sounds) return null;
    return h("div", { class: "sounds" }, o.sounds.map(s => {
      let audio = null;
      const a = h("a", { class: "sound", href: s.src, role: "button", onclick: e => { e.preventDefault(); audio = audio || new Audio(s.src); audio.currentTime = 0; audio.play().catch(() => {}); } },
        svg(ICON.play), h("span", { text: s.label }));
      return a;
    }));
  }

  // the switch, the choices and the "included" state of one option, kept in step with the selection. While another
  // option that has this one built in is on (Particle Pruning and the caps), the switch stays on and locked: it can
  // still be focused, and hovering, focusing or pressing it shows why instead of turning it off. The versions can be
  // picked while the option is off (none is marked then): picking one turns it on.
  function control(o) {
    const id = "o-" + o.id;
    const parent = o.included && OPT.get(o.included).title;
    const why = parent && parent + " includes this, so it can't be turned off while " + parent + " is on.";
    const box = h("input", { type: "checkbox", id, class: "pk-switch-input", onchange: e => setOn(o.id, e.target.checked),
      onclick: e => { if (included(o)) { e.preventDefault(); tip.show(sw, why, e.pointerType === "touch" ? 3000 : 0); } } });
    const sw = h("label", { class: "pk-switch", for: id }, box, h("span", { class: "pk-switch-track", "aria-hidden": "true" }), h("span", { class: "sr", text: o.title }));
    if (parent) {
      sw.addEventListener("pointerenter", e => { if (e.pointerType !== "touch" && included(o)) tip.show(sw, why); });
      sw.addEventListener("pointerleave", e => { if (e.pointerType !== "touch") tip.hide(sw); });
      box.addEventListener("focus", () => { if (included(o) && box.matches(":focus-visible")) tip.show(sw, why); });
      box.addEventListener("blur", () => tip.hide(sw));
    }
    let choices = null;
    if (o.choice) {
      choices = h("div", { class: "pk-choices", role: "radiogroup", "aria-label": o.title + ": version" },
        o.choice.map(c => h("label", { class: "pk-choice" },
          h("input", { type: "radio", name: id + "-c", value: c.id, onchange: () => choose(o.id, c.id) }), choiceBody(c, o.choice_nums || ["avg", "low"]))));
    }
    const note = parent ? h("p", { class: "pk-included", id: id + "-why", text: "Built into " + parent + "." }) : null;
    const sync = row => () => {
      const inc = included(o), on = effOn(o);
      box.checked = on;
      sw.classList.toggle("locked", inc);
      for (const [k, v] of [["aria-disabled", "true"], ["aria-describedby", id + "-why"]]) inc ? box.setAttribute(k, v) : box.removeAttribute(k);
      if (!inc) tip.hide(sw);
      row.classList.toggle("on", on);
      if (note) note.hidden = !inc;
      if (choices) choices.querySelectorAll("input").forEach(r => { r.checked = sel[o.id] === r.value; });
    };
    return { sw, choices, note, sync };
  }

  // a version's card: its name, its clip, what it changes, a caution and its numbers where it has them
  // keys: which of its numbers a card shows (an option's versions avg and 1% low, HUD++'s damage numbers their lows)
  function choiceBody(c, keys) {
    return h("span", { class: "pk-choice-body" + (c.clip ? " has-clip" : "") }, h("b", { text: c.title }), c.clip && clip(c.clip),
      c.text && h("span", { text: c.text }), c.warn && h("em", { class: "pk-warn", text: c.warn }),
      choiceNums(c, keys));
  }
  // a looping clip ({webm, mp4, poster}, from the build), muted; the poster alone for reduced motion. wait: nothing
  // loads or plays until it is shown (a version's clip, behind "Preview")
  const still = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
  function video(c, label, wait) {
    const v = h("video", { loop: true, playsinline: true, preload: still() || wait ? "none" : "auto", poster: c.poster, "aria-hidden": label ? null : "true", "aria-label": label },
      h("source", { src: c.webm, type: "video/webm" }), h("source", { src: c.mp4, type: "video/mp4" }));
    v.muted = true;
    if (!still() && !wait) { v.autoplay = true; v.play().catch(() => {}); }
    return v;
  }
  const clip = c => h("span", { class: "pk-choice-clip" }, video(c, null, true));
  // a card's numbers: the damage number versions show their lows, option cards avg and 1% low
  function choiceNums(c, keys = ["low", "low01"]) {
    const label = { avg: " avg", low: " 1% low", low01: " 0.1% low" }, got = keys.filter(k => c[k]);
    return got.length ? h("span", { class: "pk-choice-nums" }, got.map(k => h("span", {}, num(c[k]), label[k])), c.vs && h("small", { text: c.vs })) : null;
  }
  // a change in green, no measurable change (±0%) muted, anything else (a loss, or a dash for none) in red
  const tone = v => (v.startsWith("+") ? null : v.startsWith("\u00b1") ? "zero" : "neg");
  const num = v => h("b", { class: tone(v), text: v });
  // a base's versions (HUD++'s damage numbers), under its row. With clips, a card at rest is its name and its first
  // number: "Preview" under the cards shows the clips and the other numbers, and the clips play only while shown
  function baseChoices(b) {
    const box = h("div", { class: "pk-choices", role: "radiogroup", "aria-label": b.choice_label || b.title },
      b.choice.map(c => h("label", { class: "pk-choice" },
        h("input", { type: "radio", name: "b-" + b.id + "-c", value: c.id, onchange: () => { sel[b.id] = c.id; changed(); } }), choiceBody(c, b.choice_nums || ["low", "low01"]))));
    onSync(() => box.querySelectorAll("input").forEach(r => { r.checked = sel[b.id] === r.value; }));
    const wrap = h("div", { class: "pk-row-choices" }, box);
    if (b.choice.some(c => c.clip)) {
      const label = h("span", { text: "Preview" });
      const btn = h("button", { type: "button", class: "pk-preview", "aria-expanded": "false", onclick: () => {
        const show = !wrap.classList.contains("clips");
        wrap.classList.toggle("clips", show);
        btn.setAttribute("aria-expanded", String(show));
        label.textContent = show ? "Hide preview" : "Preview";
        box.querySelectorAll("video").forEach(v => { if (!show) v.pause(); else if (!still()) v.play().catch(() => {}); });
      } }, svg("M5 3.2v9.6L12.6 8z"), label);
      wrap.classList.add("has-clips");
      wrap.append(btn);
    }
    return wrap;
  }

  // the paks in load order with download sizes, then gameinfo.gi with the settings the options add
  function fileList(r) {
    const n = Object.keys(r.lines).length;
    return h("ol", { class: "pk-files" },
      r.paks.map(p => h("li", {}, h("span", { text: p.title }), h("span", { class: "pk-files-size", text: size(p.parts.reduce((m, q) => m + q.csize, 0)) }))),
      h("li", {}, h("span", { text: "gameinfo.gi" }), n ? h("span", { class: "pk-files-size", text: "+" + n + (n > 1 ? " settings" : " setting") }) : null));
  }

  // the Windows app, on Windows: a link to its newest release on GitHub (never to a file name there: they have
  // changed), and under it what it is, how to start it and that Windows will ask about it
  function appButton() {
    if (!/Windows/.test(navigator.userAgent)) return null;
    return h("div", { class: "pk-getapp" },
      h("a", { class: "pk-copy", href: APP + "/releases/latest", rel: "noopener",
        onclick: () => track("app_download", { pack: encode() || "none" }) }, svg(ICON.app), h("span", { text: "Get the Windows app" })),
      h("p", {}, "Installs the pack and shows when a mod has an update. Download CompLock.exe from its newest release and run it. It isn't signed, so Windows asks before its first run. ",
        h("a", { href: APP, rel: "noopener", text: "Source" })));
  }
  // the download button (its progress while it runs), the app, and the status line under them
  function downloadButton() {
    const label = h("span", { text: "Download pack" }), meta = h("span", { class: "btn-meta" });
    const bar = h("span", { class: "pk-progress", "aria-hidden": "true" });
    const b = h("button", { type: "button", class: "btn btn-primary pk-dl", onclick: build }, svg(ICON.down), label, meta, bar);
    const status = h("p", { class: "pk-status", role: "status" });
    progress.add(s => {
      b.classList.toggle("running", s.kind === "run");
      if (s.kind === "run") {
        const pct = s.total ? s.got / s.total * 100 : 0;
        bar.style.width = pct.toFixed(1) + "%";
        label.textContent = "Downloading"; meta.textContent = size(s.got) + " / " + size(s.total);
        status.textContent = "";
      } else {
        bar.style.width = "0";
        label.textContent = "Download pack"; meta.textContent = "";
        status.textContent = s.kind === "done" ? "Saved " + D.zip + " (" + size(s.total) + "). Extract it into the Deadlock folder."
          : "That didn't work: " + s.message + ".";
        status.classList.toggle("bad", s.kind === "error");
      }
    });
    return [b, appButton(), status];
  }
  function installSteps() {
    return h("ol", { class: "pk-install" },
      h("li", {}, "In Steam, right-click Deadlock and pick ", h("b", { text: "Manage › Browse local files" }), "."),
      h("li", {}, "From an earlier CompLock install, delete the ", h("code", { text: "pakNN_dir.vpk" }), " files in ", h("code", { text: "game\\citadel\\addons" }), " and the ", h("code", { text: "optional-addons" }), " folder."),
      h("li", {}, "Extract the zip into that folder and let it replace the files, then start Deadlock."));
  }

  // ---------- the page: the options in rows by group, the receipt beside them (sizes are on the receipt, not the rows)
  // a row's numbers: the FPS changes it has (avg, 1% low, 0.1% low; with vs, what else was on or when, where that's
  // part of them), else its measured value
  function rowNums(x, vs) {
    const num = (v, label, cls) => h("span", { class: "pk-num" + (cls ? " " + cls : "") }, h("b", { class: cls ? null : tone(v), text: v }), h("small", { text: label }));
    return h("div", { class: "pk-row-nums" },
      x.avg || x.low || x.low01 ? [x.avg && num(x.avg, "avg"), x.low && num(x.low, "1% low"), x.low01 && num(x.low01, "0.1% low"),
        vs && x.vs && h("span", { class: "pk-num-vs", text: x.vs })]
        : x.stat ? num(x.stat, x.stat_label, "measured") : null);
  }
  // HUD screenshots laid out the way the HUD sits on screen (the main page's .shots grid)
  function shots(x) {
    return x.shot && h("div", { class: "shots pk-shots" }, x.shot.map(s => h("figure", { class: "shot " + s.area },
      s.clip ? video(s.clip, s.alt) : h("img", { src: s.src, alt: s.alt, width: s.w, height: s.h, loading: "lazy", decoding: "async" }),
      h("figcaption", {}, h("b", { text: s.title }), s.caption))));
  }
  // the sound cap, shown: one sound going round you, seen from above, twice: stock and capped. Drawn at 500 FPS and
  // 40 times slower, so single frames can be told apart. The sound leaves marks where it has been: a gold ring at
  // every server tick (64 a second: where the server says it is) and a dot at every update of it (its stack run
  // again: how loud it is in each ear). Stock, a dot on every frame, 8 between two rings; capped, a dot on the first
  // frame after its wait of 15 to 17 ms, about one between two rings and at a different place between them each
  // time. Both scenes run off one clock, and the meter of what you hear comes from where the sound is, so it is the
  // same in both. It runs only while it is on screen; with reduced motion it is one still.
  function soundStage(x) {
    if (x.diagram !== "soundstage") return null;
    const W = 280, H = 176, SLOW = 40, FRAME = 2, TICK = 1000 / 64, KEEP = 5.2 * TICK;   // game ms: a frame, a server tick, how long a mark stays
    const INK = { fg: "#e8ebf0", muted: "#98a2b2", gold: "#d9a441", ok: "#6cc489", faint: "rgb(255 255 255 / 0.1)", line: "rgb(255 255 255 / 0.2)", floor: "rgb(255 255 255 / 0.04)" };
    const MONO = "'IBM Plex Mono', ui-monospace, Consolas, monospace";
    // where the two of you are, r seconds of screen time into the scene: you drift a little, the sound goes round you
    const you = r => [140 + 10 * Math.sin(r * 0.31), 76 + 6 * Math.sin(r * 0.47 + 1)];
    const sound = r => [140 + 104 * Math.cos(r * 0.72), 74 + 50 * Math.sin(r * 0.72)];
    const at = ms => 2.2 + ms * SLOW / 1000;                 // game ms as seconds on screen
    let t = 0, frame = 0, tick = 0;                          // game ms: now, the next frame, the next server tick
    const ticks = [], scenes = ["stock", "cap"].map(kind => ({ kind, marks: [], wait: kind === "cap" ? Math.random() * 16 : 0 }));
    function run(ms) {
      t += ms;
      for (; frame <= t; frame += FRAME) for (const s of scenes) {
        if (frame < s.wait) continue;                        // capped and still waiting: this frame leaves the sound as it is
        s.marks.push([frame, ...sound(at(frame))]);
        if (s.kind === "cap") s.wait = frame + 15 + Math.random() * 2;
      }
      for (; tick <= t; tick += TICK) ticks.push([tick, ...sound(at(tick))]);
      for (const list of [ticks, ...scenes.map(s => s.marks)]) while (list.length && list[0][0] < t - KEEP) list.shift();
    }
    function draw(c, s) {
      const g = c.getContext("2d"), r = at(t), [ux, uy] = you(r), [x, y] = sound(r), d = Math.hypot(x - ux, y - uy) || 1, nx = (x - ux) / d, ny = (y - uy) / d;
      const dot = (px, py, rad) => { g.beginPath(); g.arc(px, py, rad, 0, 7); };
      const fresh = (ms, span) => Math.max(0, 1 - (t - ms) * SLOW / 1000 / span) ** 2;     // 1 as a mark is made, 0 a moment later
      const faded = ms => Math.min(1, (1 - (t - ms) / KEEP) * 1.7);
      g.setTransform(c.width / W, 0, 0, c.width / W, 0, 0);
      g.clearRect(0, 0, W, H);
      g.fillStyle = INK.floor;
      for (let gx = 28; gx < W; gx += 28) g.fillRect(gx, 0, 0.75, H);
      for (let gy = 20; gy < H; gy += 28) g.fillRect(0, gy, W, 0.75);
      g.lineWidth = 1; g.strokeStyle = INK.line;
      g.beginPath(); g.moveTo(ux + nx * 13, uy + ny * 13); g.lineTo(x - nx * 9, y - ny * 9); g.stroke();       // from you to the sound
      g.strokeStyle = INK.gold; g.lineWidth = 1.2;                                                               // where it was at each server tick
      for (const [ms, px, py] of ticks) { g.globalAlpha = faded(ms) * 0.9; dot(px, py, 3.4 + 3 * fresh(ms, 0.3)); g.stroke(); }
      g.fillStyle = s.kind === "cap" ? INK.ok : INK.muted;                                                       // where it was at each update
      for (const [ms, px, py] of s.marks) { g.globalAlpha = faded(ms); dot(px, py, 1.7 + 1.5 * fresh(ms, 0.2)); g.fill(); }
      g.globalAlpha = 1; g.fillStyle = g.strokeStyle = INK.gold; g.lineWidth = 1;                                // the sound, its waves towards you
      dot(x, y, 5.5); g.fill();
      const turn = Math.atan2(-ny, -nx);
      [[9.5, 0.75], [13, 0.38]].forEach(([rad, alpha]) => { g.globalAlpha = alpha; g.beginPath(); g.arc(x, y, rad, turn - 0.55, turn + 0.55); g.stroke(); });
      g.globalAlpha = 1; g.font = "600 8px " + MONO; g.textBaseline = "middle"; g.textAlign = "center";
      if ("letterSpacing" in g) g.letterSpacing = "0.6px";
      g.fillText("SOUND", Math.max(20, Math.min(W - 20, x + nx * 17)), Math.max(7, y + ny * 15));
      g.fillStyle = INK.fg;                                                                                      // you: head, nose, ears
      dot(ux, uy, 7.5); g.fill(); dot(ux - 8.2, uy, 2.4); g.fill(); dot(ux + 8.2, uy, 2.4); g.fill();
      g.beginPath(); g.moveTo(ux - 3, uy - 6.5); g.lineTo(ux, uy - 11); g.lineTo(ux + 3, uy - 6.5); g.fill();
      g.fillStyle = INK.muted; g.fillText("YOU", ux, uy + 19);
      // what you hear: louder when the sound is near, and in the ear on its side
      const loud = Math.max(0, 1 - d / 170) ** 1.3 * 1.4, mid = W / 2, by = H - 13, w = 72;
      g.fillText("WHAT YOU HEAR", mid, by - 9);
      [["L", -1], ["R", 1]].forEach(([name, side]) => {
        const level = Math.min(1, loud * (0.25 + 0.75 * Math.sqrt((1 + side * nx) / 2))), x0 = mid + side * 5;
        g.fillStyle = INK.faint; g.fillRect(side < 0 ? x0 - w : x0, by, w, 4);
        g.fillStyle = INK.fg; g.fillRect(side < 0 ? x0 - w * level : x0, by, w * level, 4);
        g.fillStyle = INK.muted; g.fillText(name, x0 + side * (w + 9), by + 2.5);
      });
    }
    const views = [];
    const scene = (kind, name, sub, count, label) => {
      const c = h("canvas", { class: "pk-sound-view", width: W, height: H, role: "img", "aria-label": label });
      views.push(c);
      return h("div", { class: "pk-sound-scene " + kind }, h("p", { class: "pk-sound-head" }, h("b", { text: name }), h("span", { text: sub })), c,
        h("p", { class: "pk-sound-says" }, "Recalculated ", h("b", { text: count }), " between server ticks."));
    };
    const fig = h("figure", { class: "pk-diagram pk-sound" },
      h("div", { class: "pk-sound-scenes" },
        scene("stock", "Stock", "every frame", "8 times",
          "Seen from above: a sound goes round you, and a meter shows how loud it is in your left and right ear. It leaves a ring where it was at each server update and a dot each time the game worked it out again: stock, 8 dots between two rings."),
        scene("cap", "Capped", "every 15 to 17 ms", "once",
          "The same scene, capped: about one dot between two rings, at a different place between them each time. The meter of what you hear is the same as in the stock scene.")),
      h("p", { class: "pk-sound-key" }, h("span", { class: "tick", text: "Server tick (64 Hz sound position)" }), h("span", { class: "upd", text: "Audio spatialization update" })),
      h("figcaption", {}, h("b", { text: "Same audio, 1/8th the CPU work." }), h("small", { text: "Drawn at 500 FPS, slowed down 40x." })));
    // the picture is as sharp as the screen (up to 2x), whatever width the scene has
    const paint = () => views.forEach((c, i) => {
      const w = Math.round(c.clientWidth * Math.min(2, devicePixelRatio || 1));
      if (!w) return;
      if (c.width !== w) { c.width = w; c.height = Math.round(w * H / W); }
      draw(c, scenes[i]);
    });
    let raf = 0, last = 0, seen = false;
    const step = now => {
      raf = 0;
      if (!seen) return;
      run(Math.min(100, now - last) / SLOW); last = now;     // screen ms to game ms
      paint();
      raf = requestAnimationFrame(step);
    };
    run(KEEP);                                               // its marks are already behind it when it is first seen
    new IntersectionObserver(entries => {
      seen = entries[entries.length - 1].isIntersecting;
      if (!seen) return;
      if (quiet()) paint();
      else if (!raf) { last = performance.now(); raf = requestAnimationFrame(step); }
    }).observe(fig);
    const still = () => { if (seen && quiet()) paint(); };   // the still again when its size or its type changes
    addEventListener("resize", still);
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(still);
    return fig;
  }
  // pictures side by side (each its own look, no before)
  function pics(x) {
    return x.pic && h("div", { class: "pk-pics" }, x.pic.map(p => h("figure", {},
      h("img", { src: p.src, alt: p.alt, width: p.w, height: p.h, loading: "lazy", decoding: "async" }), p.caption && h("figcaption", { text: p.caption }))));
  }
  // what a row opens to: how it works, what it changes, pictures, sounds and who made it (a row without any doesn't open,
  // and shows its byline under its text instead)
  // the gameinfo.gi lines an option sets: its ConVars as they are in the file, and for one with gameinfo_else the value
  // while it is off
  function cvars(x) {
    const on = Object.entries(x.gameinfo || {});
    if (!on.length || x.choice) return null;
    const off = x.gameinfo_else || {};
    return h("div", { class: "pk-cvars" }, h("p", { class: "pk-cvars-label", text: on.length > 1 ? "ConVars in gameinfo.gi" : "ConVar in gameinfo.gi" }),
      h("ul", {}, on.map(([k, v]) => h("li", {}, h("code", { text: '"' + k + '" "' + v + '"' }),
        k in off && h("span", { text: "off: " }), k in off && h("code", { text: '"' + off[k] + '"' })))));
  }
  function details(x) {
    const kids = [x.how && h("p", { class: "pk-how", text: x.how }), cvars(x), x.points && h("ul", { class: "pk-points" }, x.points.map(t => h("li", { text: t }))),
      shots(x), compare(x), ...(x.compare || []).map(compare), pics(x), soundStage(x), sounds(x), x.by && h("p", { class: "pk-row-foot" }, h("span", { text: x.by }))].filter(Boolean);
    return kids.length > (x.by ? 1 : 0) ? h("div", { class: "pk-row-more", id: "pk-more-" + x.id, hidden: true }, h("div", { class: "pk-row-more-in" }, kids)) : null;
  }
  // a row's title: a button (the accordion pattern) when the row opens, so keyboards and screen readers get it too.
  // After it, when the row was last updated (site/changelog.toml, through the build): a link to its entry on the
  // Changelog page, a green tag for the newest release
  const updated = x => x.updated && h("a", { class: "pk-upd" + (x.updated.new ? " new" : ""), href: x.updated.href,
    title: "Last updated " + x.updated.long + ": see what changed", text: "Updated " + x.updated.text });
  const rowTitle = (x, more) => h("h3", {}, more ? h("button", { type: "button", class: "pk-row-title", "aria-expanded": "false", "aria-controls": more.id, text: x.title }) : x.title, updated(x));

  // ---------- opening a row: a row with details opens and closes from anywhere on it except its controls (switch,
  // download, links, version cards), one row at a time. The row you click stays where it is while another closes above
  // it; its height and content glide open, then the page scrolls only as far as the details need, never past the row's
  // title. A row whose details have been scrolled past closes by itself without moving the page, and Escape closes the
  // open one. Reduced motion: no animation.
  const quiet = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
  const EASE_OPEN = "cubic-bezier(0.33, 1, 0.68, 1)", EASE_CLOSE = "cubic-bezier(0.4, 0, 0.2, 1)";
  const GLIDE = "cubic-bezier(0.16, 1, 0.3, 1)";   // quick off the mark, long settle: the receipt's lines, a row's band
  const glide = px => Math.round(Math.min(560, 260 + px * 0.25));   // taller details take a little longer
  const barBottom = () => { const t = document.querySelector(".topbar"); return t ? Math.max(0, t.getBoundingClientRect().bottom) : 0; };
  const opened = new Set();
  let settling = 0;   // until then the page is moving on its own (no row closes as scrolled past meanwhile)
  // open or close; returns how long it animates. instant: no animation and the row's height taken off the scroll
  // position (for a row above the view)
  function setOpen(row, open, instant) {
    const more = row.pkMore;
    if (!more || row.classList.contains("open") === open) return 0;
    const from = more.hidden ? 0 : more.getBoundingClientRect().height, before = row.offsetHeight, y = window.scrollY;
    for (const a of more.getAnimations({ subtree: true })) a.cancel();
    row.classList.toggle("open", open);
    row.pkToggle.setAttribute("aria-expanded", String(open));
    if (open) { opened.add(row); past.observe(more); } else { opened.delete(row); past.unobserve(more); }
    more.hidden = false;
    if (instant || quiet()) {
      more.hidden = !open;
      // set, not scrolled by: a shorter page near its end has already pulled the scroll position back
      if (instant) window.scrollTo({ top: y + row.offsetHeight - before, behavior: "instant" });
      return 0;
    }
    const to = open ? more.scrollHeight : 0, ms = open ? glide(to) : Math.round(glide(from) * 0.75);
    more.style.overflow = "hidden";
    const a = more.animate([{ height: from + "px" }, { height: to + "px" }], { duration: ms, easing: open ? EASE_OPEN : EASE_CLOSE, fill: "forwards" });
    const b = more.firstChild.animate(open ? [{ opacity: 0, transform: "translateY(-8px)" }, { opacity: 1, transform: "none" }] : [{ opacity: 1 }, { opacity: 0 }],
      { duration: open ? ms : Math.round(ms * 0.6), easing: open ? EASE_OPEN : EASE_CLOSE, fill: "forwards" });
    a.onfinish = () => { more.hidden = !open; more.style.overflow = ""; a.cancel(); b.cancel(); };
    return ms;
  }
  // a cubic-bezier easing as a function, so the page can move on the same curve as the details' WAAPI animation
  function bezier(x1, y1, x2, y2) {
    const cx = 3 * x1, bx = 3 * (x2 - x1) - cx, ax = 1 - cx - bx, cy = 3 * y1, by = 3 * (y2 - y1) - cy, ay = 1 - cy - by;
    const X = t => ((ax * t + bx) * t + cx) * t, dX = t => (3 * ax * t + 2 * bx) * t + cx, Y = t => ((ay * t + by) * t + cy) * t;
    return x => {
      if (x <= 0) return 0;
      if (x >= 1) return 1;
      let t = x;
      for (let i = 0; i < 8; i++) { const e = X(t) - x, d = dX(t); if (Math.abs(e) < 1e-5 || !d) break; t = Math.min(1, Math.max(0, t - e / d)); }
      return Y(t);
    };
  }
  const easePage = bezier(0.65, 0, 0.35, 1);   // the page eases in and out: it starts gently and settles
  // the page's part of a click, one loop per click: the clicked row's top stays where it was while rows above it close,
  // and the page moves with its opening details until they fit on screen below it, or, when they can't, until they
  // start just under the top bar. How far is worked out again every frame from the live layout, and for a moment after the opening it
  // still follows (a picture or clip that sizes itself late). Any scrolling of the user's own stops it at once.
  let motion = null;
  const INPUT = ["wheel", "touchstart", "keydown", "mousedown"];
  function move(row, top0, openMs, allMs) {
    if (motion) motion.stop();
    const pageMs = openMs ? openMs + 140 : 0, t0 = performance.now(), end = t0 + Math.max(allMs, pageMs) + (openMs ? 700 : 0);
    let moved = 0, stopped = false, lastY = null;
    const stop = () => { stopped = true; INPUT.forEach(t => removeEventListener(t, stop, true)); };
    motion = { stop };
    const far = () => {
      if (!row.classList.contains("open")) return 0;
      const more = row.pkMore, full = row.offsetHeight - more.offsetHeight + more.scrollHeight;   // the row once open
      const room = (window.visualViewport ? visualViewport.height : innerHeight) - 24;
      // what's above the details (title, and version cards like HUD++'s): the details may start just under the top bar,
      // with 72 px of that left in view, but the page never stops short of the title at the top
      const lead = more.getBoundingClientRect().top - row.getBoundingClientRect().top;
      return Math.max(0, Math.min(top0 + full - room, Math.max(top0 - barBottom() - 16, top0 + lead - barBottom() - 72)));
    };
    const step = now => {
      if (stopped) return;
      if (lastY !== null && Math.abs(scrollY - lastY) > 1) return stop();   // something else scrolled the page (a link)
      const p = pageMs ? (now - t0) / pageMs : 1, target = far();
      moved = quiet() ? target : p < 1 ? target * easePage(p) : moved + (target - moved) * 0.2;
      const d = row.getBoundingClientRect().top - (top0 - moved);
      if (Math.abs(d) > 0.5) window.scrollBy({ top: d, behavior: "instant" });   // not the page's smooth scrolling
      lastY = scrollY;
      if (now < end) requestAnimationFrame(step); else stop();
    };
    requestAnimationFrame(() => {   // input from here on is the user's own, not the click that started this
      INPUT.forEach(t => addEventListener(t, stop, { capture: true, passive: true }));
      step(performance.now());
    });
  }
  function toggleRow(row) {
    const open = !row.classList.contains("open"), top0 = row.getBoundingClientRect().top;
    let closing = 0;
    for (const r of [...opened]) if (r !== row) closing = Math.max(closing, setOpen(r, false));
    const ms = setOpen(row, open), all = Math.max(ms, closing);
    settling = performance.now() + all + 800;
    move(row, top0, open ? ms : 0, all);
  }
  // still scrolled past a moment later: close it, once the page has stopped moving by itself
  function closeIfPast(row) {
    if (!row.classList.contains("open") || row.pkMore.getBoundingClientRect().bottom > barBottom() + 1) return;
    if (performance.now() < settling) setTimeout(() => closeIfPast(row), 250);
    else setOpen(row, false, true);
  }
  const past = new IntersectionObserver(entries => {
    for (const e of entries) if (!e.isIntersecting && e.boundingClientRect.bottom <= barBottom() + 1) setTimeout(() => closeIfPast(e.target.closest(".pk-row")), 450);
  }, { rootMargin: -Math.round(barBottom()) + "px 0px 0px 0px" });
  document.addEventListener("keydown", e => {
    if (e.key !== "Escape" || !opened.size) return;
    const row = [...opened][0], inside = row.contains(document.activeElement);
    toggleRow(row);
    if (inside) row.pkToggle.focus({ preventScroll: true });
  });
  function openable(row, more) {
    if (!more) return row;
    row.classList.add("can-open");
    row.pkMore = more;
    row.pkToggle = row.querySelector(".pk-row-title");
    row.firstChild.addEventListener("click", e => {
      if (e.target.closest("input, a, label, select, .pk-row-tools, button:not(.pk-row-title)") || String(getSelection()).trim()) return;
      toggleRow(row);
    });
    return row;
  }

  function optionRow(o) {
    const c = control(o), more = details(o);
    const row = h("li", { class: "pk-row", "data-id": o.id },
      h("div", { class: "pk-row-main" },
        c.sw,
        h("div", { class: "pk-row-text" }, rowTitle(o, more), h("p", { class: "pk-text", text: o.text }),
          o.warn && h("p", { class: "pk-warn", text: o.warn }), o.link && h("p", { class: "pk-link" }, h("a", { href: o.link, text: o.link_text })),
          c.note, !more && o.by && h("p", { class: "pk-by", text: o.by })),
        rowNums(o, true),
        h("div", { class: "pk-row-tools" }, ownButton(o))),
      c.choices && h("div", { class: "pk-row-choices" }, c.choices),
      more);
    onSync(c.sync(row));
    return openable(row, more);
  }
  // a base's "toggles" group (cloth, ragdolls and health tick lines: they change gameinfo.gi) as smaller option rows inside its row,
  // instead of a group of their own
  function subRows(b) {
    return h("div", { class: "pk-sub" }, h("p", { class: "pk-choices-label", text: b.toggles_label }),
      h("ul", { class: "pk-rows pk-sub-rows", "aria-label": b.toggles_label }, D.option.filter(o => o.group === b.toggles).map(optionRow)));
  }
  // the field of view: the view at the value picked beside its slider. The picture is one frame at the widest value
  // (src_at); the game zooms the whole view out as the value goes up, so the view at any value is the frame's middle,
  // value / src_at of its width and height, scaled up to fill. A dashed outline shows what stock shows on a 16:9
  // screen. The number is the horizontal FOV with the game's camera FOV of 90 (set for 4:3: tan of half of it is 0.75 x
  // the value); the slider's stops are stock and from..to, and the names under it pick their stop.
  function fovPanel() {
    const f = FOV, last = f.values.length - 1, STOCK = 16 / 9;
    const ratio = v => +v || STOCK, deg = v => Math.round(2 * Math.atan(0.75 * ratio(v)) * 180 / Math.PI);
    const pos = i => "calc(10px + (100% - 20px) * " + i / last + ")";   // a stop's place on the track: under the thumb
    const view = h("div", { class: "pk-fov-view", role: "img", "aria-label": f.alt },
      h("img", { src: f.src, alt: "", width: 1920, height: 1080, loading: "lazy", decoding: "async", draggable: "false" }),
      h("span", { class: "pk-fov-stock", "aria-hidden": "true" }, h("span", { text: "Stock" })));
    const big = h("b"), delta = h("span", { class: "pk-fov-delta" }), code = h("code");
    const input = h("input", { type: "range", class: "pk-fov-range", min: "0", max: String(last), step: "1", "aria-label": "Field of view",
      oninput: e => setFov(f.values[+e.target.value]) });
    const dots = f.values.map((v, i) => h("span", { class: v === f.default ? "ours" : null, style: "left:" + pos(i) }));
    const mark = (v, text, cls) => h("button", { type: "button", class: "pk-fov-mark " + cls, style: "left:" + pos(f.values.indexOf(v)), text, onclick: () => setFov(v) });
    onSync(() => {
      const v = fovValue(), i = f.values.indexOf(v), d = deg(v) - deg("0");
      input.value = String(i);
      input.style.setProperty("--p", pos(i));
      input.setAttribute("aria-valuetext", deg(v) + " degrees, r_aspectratio " + v);
      view.style.setProperty("--s", f.src_at / ratio(v));
      view.style.setProperty("--w", ratio("0") / ratio(v) * 100 + "%");
      view.classList.toggle("stock", v === "0");
      dots.forEach((dot, k) => { dot.classList.toggle("in", k < i); dot.classList.toggle("at", k === i); });
      big.textContent = deg(v) + "\u00b0";
      delta.textContent = d ? "+" + d + "\u00b0 over stock" : "Stock";
      delta.classList.toggle("zero", !d);
      code.textContent = f.cvar + " " + v;
    });
    return h("div", { class: "pk-sub pk-fov" }, h("p", { class: "pk-choices-label", text: "Field of view" }),
      h("div", { class: "pk-fov-box" }, view,
        h("div", { class: "pk-fov-side" },
          h("p", { class: "pk-fov-read" }, big, delta, code),
          h("div", { class: "pk-fov-slider" }, input, h("span", { class: "pk-fov-dots", "aria-hidden": "true" }, dots),
            mark("0", "Stock", "start"), mark(f.default, "CompLock", "ours"), mark(f.values[last], "Widest", "end")))));
  }
  function baseRow(b) {
    const more = details(b);
    return openable(h("li", { class: "pk-row base", "data-id": b.id },
      h("div", { class: "pk-row-main" }, h("span", { class: "pk-lock-icon", title: "Always in the pack" }, svg(ICON.check)),
        h("div", { class: "pk-row-text" }, rowTitle(b, more), h("p", { class: "pk-text", text: b.text }),
          !more && b.by && h("p", { class: "pk-by", text: b.by })),
        rowNums(b),
        h("div", { class: "pk-row-tools" }, ownButton(b))),
      b.choice && baseChoices(b),
      b.fov && FOV && fovPanel(),
      b.toggles && subRows(b),
      more), more);
  }
  // a number that changes runs through figures and settles from the left, one figure after another (the first time
  // it is shown, and for reduced motion, it is just written)
  function settle(el, text) {
    if (el.pkText === text) return;
    const first = el.pkText === undefined;
    el.pkText = text;
    cancelAnimationFrame(el.pkFrame);
    if (first || quiet() || !el.isConnected) { el.textContent = text; return; }
    const t0 = performance.now();
    let last = 0;
    const step = now => {
      const p = Math.min(1, (now - t0) / 540);
      if (p === 1 || now - last >= 34) {                     // a new set of figures about thirty times a second
        last = now;
        el.textContent = p === 1 ? text : [...text].map((c, i) => /\d/.test(c) && p < (i + 1.5) / (text.length + 1) ? Math.floor(Math.random() * 10) : c).join("");
      }
      if (p < 1) el.pkFrame = requestAnimationFrame(step);
    };
    el.pkFrame = requestAnimationFrame(step);
  }
  function receipt() {
    const list = h("div", { class: "pk-receipt-list" }), down = h("b"), avg = h("b"), low = h("b");
    const est = h("div", { class: "pk-est" }, h("p", { class: "pk-est-head", text: "Estimated FPS gain" }),
      h("p", { class: "pk-est-nums" }, h("span", {}, avg, h("small", { text: "avg" })), h("span", {}, low, h("small", { text: "1% low" }))),
      h("p", { class: "pk-est-vs", text: "vs. vanilla" }));
    const card = h("div", { class: "pk-receipt-card" },
      h("p", { class: "pk-kicker", text: "Your pack" }),
      list, est, h("p", { class: "pk-receipt-total" }, h("span", { text: "Download" }), down), downloadButton(),
      h("details", { class: "pk-receipt-install" }, h("summary", {}, "How to install"), installSteps()));
    // When the pack changes, the card's lines glide to their new places from where they are on screen (from the middle
    // of a move too) and the card's height follows; a new line slides in, and one that left fades where it was.
    const moving = new Set();
    const play = (el, frames, more) => {
      const a = el.animate(frames, { duration: 400, easing: GLIDE, ...more });
      moving.add(a);
      a.onfinish = a.oncancel = () => moving.delete(a);
      return a;
    };
    const where = () => {
      const box = card.getBoundingClientRect(), at = new Map();
      for (const el of [...card.children, ...list.querySelectorAll("li")]) {
        if (el === list || el.classList.contains("pk-gone")) continue;
        const b = el.getBoundingClientRect();
        at.set(el.tagName === "LI" ? el.firstChild.textContent : el, { el, top: b.top - box.top, left: b.left - box.left, width: b.width });
      }
      return { height: box.height, at };
    };
    onSync(() => {
      const r = resolve(), e = estimate(), was = card.isConnected && card.animate && !quiet() ? where() : null;
      list.replaceChildren(fileList(r));
      settle(down, size(r.down)); settle(avg, signed(e.avg)); settle(low, signed(e.low));
      if (!was) return;
      for (const a of [...moving]) a.cancel();
      const now = where();
      if (Math.abs(was.height - now.height) > 0.5) play(card, [{ height: was.height + "px" }, { height: now.height + "px" }]);
      for (const [key, n] of now.at) {
        const w = was.at.get(key);
        if (!w) play(n.el, [{ opacity: 0, transform: "translateX(-10px)" }, { opacity: 1, transform: "none" }], { duration: 480, delay: 70, fill: "backwards" });
        else if (Math.abs(w.top - n.top) > 0.5) play(n.el, [{ transform: `translateY(${w.top - n.top}px)` }, { transform: "none" }]);
      }
      for (const [key, w] of was.at) {
        if (typeof key !== "string" || now.at.has(key)) continue;
        const gone = h("div", { class: "pk-gone", "aria-hidden": "true", style: `top:${w.top - card.clientTop}px;left:${w.left - card.clientLeft}px;width:${w.width}px` }, ...w.el.childNodes);
        card.append(gone);
        const a = play(gone, [{ opacity: 1, transform: "none" }, { opacity: 0, transform: "translateX(14px)" }], { duration: 150, easing: "ease-out", fill: "forwards" });
        a.onfinish = a.oncancel = () => { moving.delete(a); gone.remove(); };
      }
    });
    return h("aside", { class: "pk-receipt", "aria-label": "Your pack" }, card);
  }
  // the first heading goes above both columns, so the receipt's top lines up with the first panel's
  function page() {
    return [h("div", { class: "pk-section-head" }, h("h2", { id: "pk-base-h", text: "Always in the pack" })), h("div", { class: "pk-two" },
      h("div", { class: "pk-two-main" },
        h("section", { class: "pk-list-group", "aria-labelledby": "pk-base-h" },
          h("ul", { class: "pk-rows" }, D.base.map(baseRow))),
        D.group.filter(g => !D.base.some(b => b.toggles === g.id)).map(g => h("section", { class: "pk-list-group", id: "g-" + g.id },
          h("div", { class: "pk-section-head" }, h("h2", { text: g.title }), h("p", { text: g.text })),
          h("ul", { class: "pk-rows" }, D.option.filter(o => o.group === g.id).map(optionRow))))),
      receipt())];
  }

  // ---------- start: a pack link (?pack=, from a pack's mods.txt), then this browser's last pack, then HUD++,
  // gameinfo.gi and the options with on (their default versions)
  const saved = store.get();
  const link = new URLSearchParams(location.search).get("pack");
  if (link) {
    sel = decode(link === "none" ? "" : link);
    store.set({ sel });
    try { history.replaceState(null, "", location.pathname + location.hash); } catch { /* file:// */ }
  } else if (saved && saved.sel) sel = decode(Object.entries(saved.sel).map(([k, v]) => v === true ? k : k + ":" + v).join(","));
  else sel = withBase(Object.fromEntries(D.option.filter(o => o.on).map(o => [o.id, o.choice ? defaultChoice(o).id : true])));
  app.replaceChildren(...page());
  app.classList.add("ready");
})();
