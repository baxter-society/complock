// HP Bar Builder page: the stage fills the window, and the bar on it is the editor. Click the bar for its close-up,
// click a part (the number, the stamina pips, the fill...) for that part's settings; the styles sit in the dock.
// The style and the pak are hpbars.js, the bar's picture paint.js, the 3D stage viewer.js.
(function () {
  "use strict";

  var H = HpBars, D = H.DEF, P = HpPaint;
  var o = {};                                   // the style: only what differs from jcStani's
  var side = "enemy";
  var REST = { hp: 78, max: 3000, delta: 0, hit: false, low: false, ult: true, debuff: false, crit: false, streak: false };
  var st = Object.assign({}, REST);             // the state the bar is shown in
  var LOW = 30;                                 // health % under which the bar shows low health
  var basePak = null, viewer = null, editing = false, sel = null, hotZone = null, maxHealth = 3000;
  var COLORS = ["#FFFF00", "#FF9A2E", "#FF4545", "#FF3B6B", "#B48CFF", "#4D7CFF", "#3BE8FF", "#5BEF8F", "#FFFFFF", "#000000"];

  // the panel's menus and what each can set: together this is every option the pak has
  var no = function (key, v) { return function (s) { return s[key] !== v; }; };
  var PARTS = [
    { id: "bar", title: "Bar", rows: [
      { key: "w", type: "range", label: "Width", min: 36, max: 84, step: 0.5 },
      { key: "h", type: "range", label: "Height", min: 2.5, max: 14, step: 0.1 },
      { type: "move", part: "bar", label: "Move" },
      { key: "fill", type: "seg", label: "Fill", options: [["flat", "Flat"], ["shaded", "Shaded"], ["gloss", "Gloss"]] },
      { key: "outline", type: "range", label: "Outline", min: 0, max: 3, step: 0.25 },
      { key: "outlineColor", type: "color", label: "Outline color", when: function (s) { return s.outline > 0; } },
      { key: "glow", type: "range", label: "Glow", min: 0, max: 10, step: 0.5 },
      { key: "ticks", type: "seg", label: "Health ticks", options: [["off", "Off"], ["large", "Every 1000"], ["all", "250 and 1000"]] },
      { key: "tickW", type: "range", label: "Tick width", min: 1, max: 3, step: 0.5, when: no("ticks", "off") },
      { key: "tickColor", type: "color", label: "Tick color", when: no("ticks", "off") },
      { state: "max", type: "seg", label: "Ticks shown at max health", options: [[1500, "1500"], [3000, "3000"], [6000, "6000"]], when: no("ticks", "off") }
    ] },
    { id: "colors", title: "Colors", note: "These will be overwritten if using custom UI color options in game.", rows: [
      { key: "enemy", type: "color", label: "Enemy" },
      { key: "ally", type: "color", label: "Ally" },
      { key: "low", type: "check", label: "Change color at low health" },
      { key: "lowColor", type: "color", label: "Low health", when: function (s) { return s.low; } },
      { key: "bg", type: "color", label: "Missing health" },
      { key: "bgAlpha", type: "range", label: "Missing health opacity", min: 0, max: 100, step: 5, unit: "%" }
    ] },
    { id: "number", title: "Number", rows: [
      { key: "num", type: "seg", label: "Position", options: [["above", "Above"], ["inside", "Inside"], ["right", "Right"], ["off", "Off"]] },
      { type: "move", part: "number", label: "Move", when: no("num", "off") },
      { key: "numSize", type: "range", label: "Size", min: 9, max: 24, step: 0.1, when: no("num", "off") },
      { key: "font", type: "seg", label: "Font", options: [["numericOracle", "Oracle"], ["numericBlock", "Block"], ["numericSans", "Sans"], ["sansMono", "Mono"]], when: no("num", "off") },
      { key: "numColor", type: "color", label: "Color", when: no("num", "off") },
      { key: "numOutline", type: "range", label: "Outline", min: 0, max: 6, step: 0.5, unit: "", when: no("num", "off") },
      { key: "numOutlineColor", type: "color", label: "Outline color", when: function (s) { return s.num !== "off" && s.numOutline > 0; } },
      { key: "numAlly", type: "check", label: "On allies too", when: no("num", "off") },
      { key: "hitNum", type: "check", label: "Change color while you hit", when: no("num", "off") },
      { key: "hitNumColor", type: "color", label: "Color while you hit", when: function (s) { return s.num !== "off" && s.hitNum; } }
    ] },
    { id: "extras", title: "Stamina and icon", rows: [
      { key: "stamina", type: "seg", label: "Stamina", options: [["dots", "Dots"], ["squares", "Squares"], ["bars", "Bars"], ["off", "Off"]] },
      { key: "pip", type: "range", label: "Stamina size", min: 2.5, max: 8, step: 0.1, when: no("stamina", "off") },
      { type: "move", part: "stamina", label: "Move stamina", when: no("stamina", "off") },
      { key: "icon", type: "check", label: "Ultimate icon" },
      { type: "move", part: "icon", label: "Move icon", when: function (s) { return s.icon; } }
    ] },
    // the game's marks on a hero's bar: the critical text, the Assassinate text and the kill streak flame. While this
    // menu is open the bar is at critical health and on a kill streak, so all three show
    { id: "critical", title: "Labels", note: "Critical text: shows on enemies at low health when Critical health effects is on in the game's settings.", rows: [
      { key: "crit", type: "check", label: "Critical text" },
      { key: "critSize", type: "range", label: "Text size", min: 8, max: 20, step: 0.5, when: function (s) { return s.crit; } },
      { key: "critColor", type: "color", label: "Text color", when: function (s) { return s.crit; } },
      { key: "critGlow", type: "color", label: "Glow color", when: function (s) { return s.crit; } },
      { type: "move", part: "crit", label: "Move text", when: function (s) { return s.crit; } },
      // the Assassinate text is shown here with the critical text, so the two can be placed against each other
      { type: "note", text: "Assassinate text: the game's mark for Vindicta's Assassinate. These bars hide it unless it is switched on here." },
      { key: "assa", type: "check", label: "Assassinate text" },
      { key: "assaSize", type: "range", label: "Text size", min: 6, max: 16, step: 0.5, when: function (s) { return s.assa; } },
      { key: "assaColor", type: "color", label: "Text color", when: function (s) { return s.assa; } },
      { key: "assaGlow", type: "color", label: "Glow color", when: function (s) { return s.assa; } },
      { type: "move", part: "assa", label: "Move text", when: function (s) { return s.assa; } },
      { type: "note", text: "On fire effect: the flame behind the bar of a hero on a kill streak." },
      { key: "fire", type: "check", label: "On fire effect" }
    ] }
  ];
  // which menu a clicked part of the bar opens
  var MENU = { bar: "bar", empty: "colors", number: "number", icon: "extras", stamina: "extras", crit: "critical", assa: "critical" };
  // the parts that move, the options that hold the move (x right, y down, in the bar's pixels) and how far each goes.
  // The bar takes the rest along. GRAB: what dragging a part of the bar moves
  var MOVE = { bar: ["barX", "barY"], number: ["numX", "numY"], icon: ["iconX", "iconY"], stamina: ["staX", "staY"],
    crit: ["critX", "critY"], assa: ["assaX", "assaY"] };
  var GRAB = { bar: "bar", empty: "bar", number: "number", icon: "icon", stamina: "stamina", crit: "crit", assa: "assa" };
  var MID = P.W / 2;                            // the hero's middle in the bar's window
  var REACH = [40, 30];
  // the critical and Assassinate texts start over the bar, further from where they may be wanted
  var REACHES = { crit: [60, 45], assa: [60, 45] };
  function reach(part) { return REACHES[part] || REACH; }
  var PART = {}, BY_KEY = {};
  PARTS.forEach(function (p) {
    PART[p.id] = p;
    p.rows.forEach(function (r) {
      if (r.key) BY_KEY[r.key] = r;
      if (r.type === "move") MOVE[r.part].forEach(function (k, i) { BY_KEY[k] = { key: k, min: -reach(r.part)[i], max: reach(r.part)[i], step: 0.5 }; });
    });
  });
  // what turns a part off, and what turns it back on when its empty place is clicked
  var SWITCH = { number: ["num", "off", "above"], stamina: ["stamina", "off", "dots"], icon: ["icon", false, true],
    crit: ["crit", false, true] };

  function $(id) { return document.getElementById(id); }
  function el(tag, attrs) {
    var e = document.createElement(tag), k, i;
    for (k in attrs || {}) {
      if (k === "text") e.textContent = attrs[k];
      else e.setAttribute(k, attrs[k]);
    }
    for (i = 2; i < arguments.length; i++) if (arguments[i]) e.appendChild(arguments[i]);
    return e;
  }
  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
  function opt() { return H.options(o); }
  function eq(a, b) { return String(a).toUpperCase() === String(b).toUpperCase(); }
  function same(a, b) {
    var x = H.options(a), y = H.options(b), k;
    for (k in D) if (!eq(x[k], y[k])) return false;
    return true;
  }
  function set(key, v) { var x = {}; x[key] = v; setAll(x); }
  function setAll(vals) {
    for (var key in vals) { if (eq(vals[key], D[key])) delete o[key]; else o[key] = vals[key]; }
    update();
  }
  // a part moved to x, y (0, 0 is its place)
  function moveTo(part, x, y) {
    var k = MOVE[part], v = {}, R = reach(part);
    v[k[0]] = Math.round(clamp(x, -R[0], R[0]) * 100) / 100 || 0;
    v[k[1]] = Math.round(clamp(y, -R[1], R[1]) * 100) / 100 || 0;
    setAll(v);
  }
  function moved(part) { var s = opt(), k = MOVE[part]; return s[k[0]] !== 0 || s[k[1]] !== 0; }
  // how far a part has moved, one way: "3.5 px left", "2 px up"
  function away(v, axis) { return !v ? "0 px" : Math.round(Math.abs(v) * 10) / 10 + " px " + (axis ? (v < 0 ? "up" : "down") : (v < 0 ? "left" : "right")); }
  function moveText(part) {
    var s = opt(), x = s[MOVE[part][0]], y = s[MOVE[part][1]];
    return [x ? away(x, 0) : "", y ? away(y, 1) : ""].filter(Boolean).join(", ") || "In place";
  }
  function off(part) { var s = SWITCH[part]; return !!s && opt()[s[0]] === s[1]; }

  var app = $("content"), stage = $("stage"), hot = $("hot"), hotTag = $("hot-tag"), selbox = $("selbox");
  var inspector = $("inspector"), rowsEl = $("rows"), getpop = $("getpop"), stylesEl = $("styles"), partsEl = $("parts");
  var handleW = $("handle-w"), handleH = $("handle-h"), selboxes = [selbox];
  var ghost = $("ghost"), guideX = $("guide-x"), guideY = $("guide-y");
  // A first visit is shown the way in, each step until it has been done once: 1 the bar (the stage dims around it, a
  // ring pulses on it), 2 its parts in the close-up (each pulses in turn), 0 done.
  var spot = $("spot"), ring = $("ring"), zonesEl = $("zones"), coach = $("coach"), skip = $("skip"), ready = false, zoneBoxes = [];
  function seen(key) { try { return !!localStorage.getItem("hb-" + key); } catch (e) { return false; } }
  function mark(key) { try { localStorage.setItem("hb-" + key, "1"); } catch (e) { /* private window */ } }
  var tour = !seen("hint") ? 1 : !seen("parts") ? 2 : 0;
  function endTour() { tour = 0; mark("hint"); mark("parts"); place(); }
  function undim() { spot.classList.add("off"); }
  skip.onclick = endTour;
  function say2(title, sub) { $("coach-t").textContent = title; $("coach-s").textContent = sub; }

  // ---------- the bar on the stage ----------
  var bar = el("canvas"), barK = 4, barRect = [0, 0, 200, 210];
  var STEPS = [3, 4, 6, 8, 10, 12, 14, 16];
  function frameOf() { return viewer && viewer.webgl ? viewer.barFrame() : null; }
  // canvas pixels per pixel of the bar's window: what the stage shows it at, so it is sharp at any zoom
  function wantK() {
    var f = frameOf();
    if (!f) return 4;
    var k = f.s * Math.min(2, window.devicePixelRatio || 1) * 1.1, i = 0;
    while (i < STEPS.length - 1 && STEPS[i] < k) i++;
    return STEPS[i];
  }
  function paintBar(k) {
    var e = P.extent(o, side, st), s = opt(), pad = 6 + s.glow * 2.6;
    var x0 = Math.floor(e[0] - pad), y0 = Math.floor(e[1] - pad);
    barRect = [x0, y0, Math.ceil(e[2] + pad) - x0, Math.ceil(e[3] + pad) - y0];
    barK = k || barK;
    while (barK > 3 && barRect[2] * barK > 4096) barK--;
    bar.width = Math.ceil(barRect[2] * barK); bar.height = Math.ceil(barRect[3] * barK);
    var c = bar.getContext("2d");
    c.setTransform(barK, 0, 0, barK, -barRect[0] * barK, -barRect[1] * barK);
    st.low = st.low || st.hp < LOW;
    P.draw(c, o, side, st);
    if (viewer) viewer.setBar(bar, barRect);
  }

  // being hit: health drops, the damage chunk shows and drains
  var anim = 0, lastHit = 0, lastT = 0, loop = 0;
  function hit() {
    var dmg = 9;
    if (st.hp - dmg <= (loop ? 12 : 0)) { st.hp = loop ? REST.hp : 100; st.delta = 0; st.hit = false; st.low = false; paintBar(); return; }
    st.hp -= dmg; st.delta += dmg; st.hit = true;
    lastHit = performance.now();
    if (!anim) { lastT = 0; anim = requestAnimationFrame(play); }
  }
  function play(now) {
    var dt = lastT ? (now - lastT) / 1000 : 0, since = (now - lastHit) / 1000;
    lastT = now;
    if (since > 0.3) st.delta = Math.max(0, st.delta - dt * Math.max(12, st.delta * 3));
    st.hit = since < 0.9 || st.delta > 0;
    paintBar();
    anim = st.hit ? requestAnimationFrame(play) : 0;
  }
  // the state that shows what is being edited: under Colors the bar is hit down into low health and starts over, so
  // the damage, the missing health and the low health color all pass by; the number's hit color gets the same
  function preview() {
    clearInterval(loop); loop = 0;
    Object.assign(st, REST, { max: maxHealth });
    if (sel === "colors" || (sel === "number" && opt().hitNum)) loop = setInterval(hit, 1100);
    if (sel === "critical") Object.assign(st, { crit: true, hp: 18, low: true, streak: true });
    paintBar();
  }

  // ---------- the parts on the stage: what is under the pointer, what is selected ----------
  var NAMES = { bar: "Bar", empty: "Missing health", number: "Number", icon: "Ultimate icon", stamina: "Stamina",
    crit: "Critical text", assa: "Assassinate text" };
  function zones() { return P.zones(o, side, st); }
  function union(zs) {
    var x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
    zs.forEach(function (z) { x0 = Math.min(x0, z.x); y0 = Math.min(y0, z.y); x1 = Math.max(x1, z.x + z.w); y1 = Math.max(y1, z.y + z.h); });
    return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
  }
  function container() { return union(zones().filter(function (z) { return z.part === "bar" || z.part === "empty"; })); }
  function shown() { return union(zones().filter(function (z) { return !z.off; })); }
  // what the open menu is about, on the bar: the number, the stamina and the icon, or the bar itself
  function menuRects() {
    if (sel === "bar" || sel === "colors") return [container()];
    var mine = { number: ["number"], extras: ["stamina", "icon"], critical: ["crit", "assa"] }[sel] || [];
    return zones().filter(function (z) { return !z.off && mine.indexOf(z.part) >= 0; });
  }
  // what the close-up frames: every part, the ones that are off too, so nothing moves when one is switched
  // It is the same whatever the style: the room the largest bar needs (widest, tallest, biggest number over it and
  // stamina under it, the critical text where the game puts it), so the camera and the panel stay where they are
  // while settings change.
  var FRAME = (function () {
    var u = union(P.zones({ w: 84, h: 14, outline: 3, numSize: 24, pip: 8 }, "enemy", Object.assign({}, REST, { crit: true })));
    return [u.x - 6, u.y - 6, u.x + u.w + 20, u.y + u.h + 6];
  })();
  function closeUp() { return FRAME; }
  // where a part can be dragged: what the close-up frames, with some room over and under it
  var BOUNDS = [FRAME[0], FRAME[1] - 12, FRAME[2], FRAME[3] + 12];
  function zoneAt(w, f) {
    var tol = 6 / f.s, zs = zones();
    for (var i = 0; i < zs.length; i++) {
      var z = zs[i];
      if (w[0] >= z.x - tol && w[0] <= z.x + z.w + tol && w[1] >= z.y - tol && w[1] <= z.y + z.h + tol) return z;
    }
    return null;
  }
  function onBar(w, f) { var u = shown(), tol = 10 / f.s; return w[0] >= u.x - tol && w[0] <= u.x + u.w + tol && w[1] >= u.y - tol && w[1] <= u.y + u.h + tol; }

  function boxAt(node, r, f, pad) {
    node.style.transform = "translate(" + (f.x + r.x * f.s - pad) + "px," + (f.y + r.y * f.s - pad) + "px)";
    node.style.width = r.w * f.s + 2 * pad + "px"; node.style.height = r.h * f.s + 2 * pad + "px";
  }
  function at(node, x, y) { node.style.transform = "translate(" + x + "px," + y + "px)"; }

  // everything that follows the bar on the stage; the viewer calls it after each frame
  function place() {
    var f = frameOf(), moving = f && viewer.moving();
    var dragged = mv && mv.moved && f && !moving ? zoneOf(mv.part) : null;
    if (dragged) hotZone = dragged;
    hot.hidden = !f || !hotZone || moving;
    if (!hot.hidden) {
      boxAt(hot, hotZone, f, 4);
      hot.classList.toggle("off", !!hotZone.off);
      hotTag.textContent = dragged ? moveText(mv.part) : hotZone.part === "all" ? "Edit" : hotZone.off ? "Add " + NAMES[hotZone.part].toLowerCase()
        : NAMES[hotZone.part] + (editing && GRAB[hotZone.part] ? " · drag to move" : "");
    }
    // while a part is dragged: where it was, and the line of the bar it has caught on
    ghost.hidden = !dragged || !moved(mv.part);
    if (!ghost.hidden) boxAt(ghost, mv.home, f, 4);
    guideX.hidden = !dragged || mv.gx === null;
    guideY.hidden = !dragged || mv.gy === null;
    if (dragged && (mv.gx !== null || mv.gy !== null)) {
      var c0 = container(), u0 = union([c0, dragged]);
      if (mv.gx !== null) { at(guideX, f.x + mv.gx * f.s, f.y + (u0.y - 3) * f.s); guideX.style.height = (u0.h + 6) * f.s + "px"; }
      if (mv.gy !== null) { at(guideY, f.x + (u0.x - 3) * f.s, f.y + mv.gy * f.s); guideY.style.width = (u0.w + 6) * f.s + "px"; }
    }
    var mr = f && editing && sel && !moving ? menuRects() : [];
    while (selboxes.length < mr.length) { var sb = selbox.cloneNode(false); sb.removeAttribute("id"); selbox.parentNode.insertBefore(sb, selbox); selboxes.push(sb); }
    selboxes.forEach(function (sb, i) { sb.hidden = i >= mr.length; if (i < mr.length) boxAt(sb, mr[i], f, 4); });
    var handles = f && editing && sel === "bar" && !moving, c;
    handleW.hidden = handleH.hidden = !handles;
    if (handles) {
      c = container();
      at(handleW, f.x + (c.x + c.w) * f.s + 4, f.y + (c.y + c.h / 2) * f.s);
      at(handleH, f.x + (c.x + c.w / 2) * f.s, f.y + (c.y + c.h) * f.s + 4);
    }
    // the first visit's steps
    var step = !f || !ready || moving ? 0 : tour === 1 && !editing ? 1 : tour === 2 && editing && !sel ? 2 : 0, u = step ? shown() : null;
    spot.hidden = ring.hidden = step !== 1;
    zonesEl.hidden = step !== 2;
    coach.hidden = !step;
    skip.hidden = !step;
    if (step === 1) {
      boxAt(ring, u, f, 10);
      spot.style.setProperty("--x", f.x + (u.x + u.w / 2) * f.s + "px");
      spot.style.setProperty("--y", f.y + (u.y + u.h / 2) * f.s + "px");
      spot.style.setProperty("--r", Math.max(u.w, u.h) * f.s * 0.5 + 60 + "px");
      say2("Click the bar", "to pick a style and change its parts");
    } else if (step === 2) {
      var zs = zones();
      while (zoneBoxes.length < zs.length) { var zb = el("div", { class: "hb-zone" }); zb.style.setProperty("--i", zoneBoxes.length); zonesEl.appendChild(zb); zoneBoxes.push(zb); }
      zoneBoxes.forEach(function (zb, i) { zb.hidden = i >= zs.length; if (i < zs.length) boxAt(zb, zs[i], f, 4); });
      say2("Click any part", "Each one has its own settings");
    }
    if (step) {
      coach.style.visibility = hotZone && step === 2 ? "hidden" : "";
      at(coach, Math.round(f.x + (u.x + u.w / 2) * f.s - coach.offsetWidth / 2), Math.round(f.y + u.y * f.s - coach.offsetHeight - (step === 1 ? 30 : 22)));
    }
    if (!inspector.hidden) {
      var W = app.clientWidth, Ht = app.clientHeight;
      if (!f || W < 760) inspector.classList.add("sheet");
      else {
        inspector.classList.remove("sheet");
        var e = closeUp(), pw = inspector.offsetWidth, ph = inspector.offsetHeight;
        var x = f.x + e[2] * f.s + 40;
        if (x + pw > W - 14) x = f.x + e[0] * f.s - 40 - pw;
        if (x < 14) x = W - pw - 14;
        at(inspector, Math.round(x), Math.round(clamp(f.y + (e[1] + e[3]) / 2 * f.s - ph / 2, 76, Math.max(76, Ht - ph - 16))));
      }
    }
  }
  function frame() {
    var k = wantK();
    if (k !== barK && !viewer.moving()) paintBar(k);
    place();
  }

  function hover(e) {
    var f = frameOf();
    if (!e || !f || viewer.moving()) { hotZone = null; place(); return; }
    var w = viewer.toBar(e.clientX, e.clientY);
    if (editing) hotZone = zoneAt(w, f);
    else if (onBar(w, f)) { hotZone = shown(); hotZone.part = "all"; }
    else hotZone = null;
    viewer.canvas.style.cursor = hotZone ? (editing && GRAB[hotZone.part] && !hotZone.off ? "move" : "pointer") : !editing && viewer.onHero(e) ? "crosshair" : "";
    place();
  }
  function tap(e) {
    closeGet();
    undim();
    var f = frameOf(), w = viewer.toBar(e.clientX, e.clientY), z = zoneAt(w, f);
    if (editing) {
      if (z) { if (z.off) set(SWITCH[z.part][0], SWITCH[z.part][2]); select(MENU[z.part]); }
      else leave();
    }
    else if (onBar(w, f)) enter(null);
    else if (viewer.onHero(e)) hit();
    if (e.pointerType === "mouse") hover(e); else { hotZone = null; place(); }
  }

  // the bar's edges drag: width from its right end, height from its bottom
  function drag(handle, key, axis, gain) {
    var start = null;
    handle.addEventListener("pointerdown", function (e) {
      handle.setPointerCapture(e.pointerId);
      start = { p: axis === "x" ? e.clientX : e.clientY, v: opt()[key], s: frameOf().s };
      e.preventDefault();
    });
    handle.addEventListener("pointermove", function (e) {
      if (!start) return;
      var r = BY_KEY[key], v = start.v + ((axis === "x" ? e.clientX : e.clientY) - start.p) / start.s * gain;
      set(key, clamp(Math.round(v / r.step) * r.step, r.min, r.max));
    });
    function end() { start = null; }
    handle.addEventListener("pointerup", end);
    handle.addEventListener("pointercancel", end);
  }
  drag(handleW, "w", "x", 2);     // the bar grows from its middle: its end moves half as far
  drag(handleH, "h", "y", 1);

  // the parts drag in the close-up (the bar by its fill or its missing health); a press that doesn't move is a click
  var mv = null;
  function zoneOf(part, opts) {
    var zs = P.zones(opts || o, side, st);
    if (part === "bar") { var u = union(zs.filter(function (z) { return z.part === "bar" || z.part === "empty"; })); u.part = "bar"; return u; }
    return zs.filter(function (z) { return z.part === part; })[0];
  }
  function press(e) {
    var f = frameOf();
    if (!editing || !f || mv) return false;
    var z = zoneAt(viewer.toBar(e.clientX, e.clientY), f), part = z && GRAB[z.part];
    if (!part || z.off) return false;
    var k = MOVE[part], s = opt(), home = Object.assign({}, o);
    home[k[0]] = 0; home[k[1]] = 0;
    // box: what has to stay in the close-up's room, the bar with everything it takes along
    var hz = zoneOf(part, home), box = part === "bar" ? union(P.zones(home, side, st).filter(function (q) { return !q.off; })) : hz;
    mv = { part: part, x: e.clientX, y: e.clientY, s: f.s, v: [s[k[0]], s[k[1]]], home: hz, box: box, moved: false, gx: null, gy: null };
    return true;
  }
  // where a part dragged to x, y (h: its zone in its place) catches, per axis: its own place, its middle over the
  // hero's, or the bar's ends and middle lined up with its own (g: that line, for the guide). Elsewhere it goes in
  // half pixels. The bar catches only on its place and the hero's middle.
  function snap(part, h, x, y, tol) {
    var out = [{ v: Math.round(x * 2) / 2, g: null, d: tol }, { v: Math.round(y * 2) / 2, g: null, d: tol }];
    function near(a, want, at, g) { var d = Math.abs(at - want); if (d < out[a].d) out[a] = { v: at, g: g, d: d }; }
    near(0, x, 0, null); near(1, y, 0, null);
    near(0, x, MID - (h.x + h.w / 2), MID);
    if (part === "bar") return out;
    var c = container();
    [[c.x, h.x], [c.x + c.w / 2, h.x + h.w / 2], [c.x + c.w, h.x + h.w]].forEach(function (p) { near(0, x, p[0] - p[1], p[0]); });
    near(1, y, c.y + c.h / 2 - (h.y + h.h / 2), c.y + c.h / 2);
    return out;
  }
  function hold(e) {
    if (!mv) return;
    var dx = e.clientX - mv.x, dy = e.clientY - mv.y;
    if (!mv.moved) {
      if (Math.hypot(dx, dy) < 4) return;
      mv.moved = true;
      closeGet(); undim();
      if (tour) endTour();
      if (sel !== MENU[mv.part]) select(MENU[mv.part]);
    }
    // Alt drags without catching; the part stays in the room the close-up frames (one already past it can go back)
    var h = mv.box, sn = snap(mv.part, mv.home, mv.v[0] + dx / mv.s, mv.v[1] + dy / mv.s, e.altKey ? 0 : 7 / mv.s);
    var R = reach(mv.part);
    var x = clamp(sn[0].v, Math.max(-R[0], Math.min(0, BOUNDS[0] - h.x)), Math.min(R[0], Math.max(0, BOUNDS[2] - h.x - h.w)));
    var y = clamp(sn[1].v, Math.max(-R[1], Math.min(0, BOUNDS[1] - h.y)), Math.min(R[1], Math.max(0, BOUNDS[3] - h.y - h.h)));
    mv.gx = x === sn[0].v ? sn[0].g : null;
    mv.gy = y === sn[1].v ? sn[1].g : null;
    moveTo(mv.part, x, y);
  }
  function release(e) {
    var m = mv;
    mv = null;
    if (!m) return;
    if (!m.moved) { if (e.type === "pointerup") tap(e); return; }
    if (e.pointerType === "mouse") hover(e); else { hotZone = null; place(); }
  }

  // ---------- the close-up and a part's settings ----------
  var syncs = [];
  function sync() { syncs.forEach(function (f) { f(); }); }

  function control(r) {
    var row = el("div", { class: "hb-row" }), s = opt(), input, out;
    function get() { return r.state ? maxHealth : opt()[r.key]; }
    function put(v) {
      if (r.state) { maxHealth = v; preview(); sync(); }
      else if (r.key === "num") setAll({ num: v, numX: 0, numY: 0 });   // a new place for the number starts it there
      else { set(r.key, v); if (r.key === "hitNum") preview(); }
    }
    if (r.type === "note") return el("p", { class: "hb-note", text: r.text });   // a few words between the rows
    if (r.type === "check") {
      input = el("input", { type: "checkbox" });
      input.onchange = function () { put(input.checked); };
      syncs.push(function () { input.checked = !!get(); });
      row.appendChild(el("label", { class: "hb-toggle" }, el("span", { text: r.label }), input, el("i")));
    } else if (r.type === "move") {
      // left / right and down / up (the slider's right end is up), and back to the part's place
      var k = MOVE[r.part], home = el("button", { type: "button", class: "hb-reset", text: "Reset" });
      home.onclick = function () { moveTo(r.part, 0, 0); };
      row.classList.add("hb-move");
      row.appendChild(el("div", { class: "hb-label" }, el("span", { text: r.label }), home));
      [[0, "\u2194", "left or right", 1], [1, "\u2195", "down or up", -1]].forEach(function (a) {
        var key = k[a[0]], lim = reach(r.part)[a[0]], sign = a[3];
        var range = el("input", { type: "range", min: -lim, max: lim, step: 0.5, "aria-label": r.label + " " + a[2] }), o2 = el("output");
        range.oninput = function () { var s = opt(), v = [s[k[0]], s[k[1]]]; v[a[0]] = Number(range.value) * sign; moveTo(r.part, v[0], v[1]); };
        syncs.push(function () {
          var v = opt()[key], shown = v * sign;
          if (Math.abs(Number(range.value) - shown) >= 0.25) range.value = shown;
          range.style.setProperty("--p", (shown + lim) / (2 * lim) * 100 + "%");
          o2.textContent = away(v, a[0]);
        });
        row.appendChild(el("div", { class: "hb-axis" }, el("span", { "aria-hidden": "true", text: a[1] }), range, o2));
      });
      syncs.push(function () { home.hidden = !moved(r.part); });
    } else if (r.type === "seg") {
      var seg = el("div", { class: "hb-opts", role: "group", "aria-label": r.label }), btns = [];
      r.options.forEach(function (op) {
        var b = el("button", { type: "button", text: op[1] });
        b.onclick = function () { put(op[0]); };
        btns.push([op[0], b]); seg.appendChild(b);
      });
      syncs.push(function () { btns.forEach(function (x) { x[1].setAttribute("aria-pressed", eq(x[0], get()) ? "true" : "false"); }); });
      row.appendChild(el("div", { class: "hb-label" }, el("span", { text: r.label })));
      row.appendChild(seg);
    } else if (r.type === "color") {
      var sw = el("div", { class: "hb-swatches", role: "group", "aria-label": r.label }), items = [];
      COLORS.forEach(function (c) {
        var b = el("button", { type: "button", "aria-label": c, style: "--c:" + c });
        b.onclick = function () { put(c); };
        items.push([c, b]); sw.appendChild(b);
      });
      input = el("input", { type: "color", "aria-label": r.label + ": any color" });
      var custom = el("label", {}, input);
      input.oninput = function () { put(input.value.toUpperCase()); };
      sw.appendChild(custom);
      syncs.push(function () {
        var v = String(get()).toUpperCase(), listed = false;
        items.forEach(function (x) { var on = x[0] === v; listed = listed || on; x[1].setAttribute("aria-pressed", on ? "true" : "false"); });
        custom.classList.toggle("on", !listed); custom.style.setProperty("--c", v);
        if (document.activeElement !== input) input.value = v.toLowerCase();
      });
      row.appendChild(el("div", { class: "hb-label" }, el("span", { text: r.label })));
      row.appendChild(sw);
    } else {
      input = el("input", { type: "range", min: r.min, max: r.max, step: r.step, "aria-label": r.label });
      out = el("output");
      input.oninput = function () { put(Number(input.value)); };
      syncs.push(function () {
        var v = get();
        if (Math.abs(Number(input.value) - v) >= r.step / 2) input.value = v;
        input.style.setProperty("--p", (v - r.min) / (r.max - r.min) * 100 + "%");
        out.textContent = Math.round(v * 100) / 100 + (r.unit === undefined ? " px" : r.unit);
      });
      row.appendChild(el("div", { class: "hb-label" }, el("span", { text: r.label }), out));
      row.appendChild(input);
    }
    if (r.when) syncs.push(function () { row.hidden = !r.when(opt()); });
    return row;
  }

  function select(part) {
    sel = part;
    syncs = [];
    rowsEl.textContent = "";
    // the panel is there for as long as the bar is being edited: the styles until a part is picked
    inspector.hidden = !editing;
    $("inspector-h").textContent = part ? PART[part].title : "Styles";
    stylesEl.hidden = !!part; rowsEl.hidden = !part;
    if (part && PART[part].note) rowsEl.appendChild(el("p", { class: "hb-note", text: PART[part].note }));
    if (part) PART[part].rows.forEach(function (r) { rowsEl.appendChild(control(r)); });
    chips.forEach(function (c) { c[1].setAttribute("aria-pressed", c[0] === (part || "styles") ? "true" : "false"); });
    if (part && tour) endTour();
    preview();
    sync();
    place();
  }
  function enter(part) {
    editing = true;
    if (tour === 1) { tour = 2; mark("hint"); }
    if (viewer.edit) viewer.edit(true, closeUp());
    hotZone = null;
    select(part || null);
    thumbs();
  }
  function leave() {
    editing = false;
    select(null);
    if (viewer.edit) viewer.edit(false);
    hotZone = null;
    place();
  }
  $("inspector-x").onclick = leave;

  // the panel's menu: the styles, then every part of the bar
  var chips = [];
  [{ id: "styles", title: "Styles" }].concat(PARTS).forEach(function (p) {
    var b = el("button", { type: "button", class: "hb-chip", "aria-pressed": "false", text: p.title });
    b.onclick = function () { select(p.id === "styles" ? null : p.id); };
    chips.push([p.id, b]); partsEl.appendChild(b);
  });

  // ---------- the styles ----------
  var cards = [];
  H.PRESETS.forEach(function (pr, i) {
    var c = el("canvas"), b = el("button", { type: "button", class: "hb-style", "aria-pressed": "false" }, c, el("span", { text: pr.title }));
    b.onclick = function () { pick(i); };
    stylesEl.appendChild(b);
    cards.push({ preset: pr, button: b, canvas: c });
  });
  function current() { for (var i = 0; i < cards.length; i++) if (same(o, cards[i].preset.o)) return i; return -1; }
  function pick(i) {
    o = Object.assign({}, cards[i].preset.o);
    update();
  }
  function step(d) { var i = current(); pick(((i < 0 ? (d > 0 ? -1 : 0) : i) + d + cards.length) % cards.length); }
  function thumbs() {
    var dpr = Math.min(2, window.devicePixelRatio || 1);
    cards.forEach(function (card) {
      var c = card.canvas, w = 104, h = 42, e = P.extent(card.preset.o, "enemy");
      var z = Math.min(w / (e[2] - e[0] + 8), h / (e[3] - e[1] + 6), 1.5), x = c.getContext("2d");
      c.width = Math.round(w * dpr); c.height = Math.round(h * dpr);
      x.setTransform(z * dpr, 0, 0, z * dpr, (w / 2 - (e[0] + e[2]) / 2 * z) * dpr, (h / 2 - (e[1] + e[3]) / 2 * z) * dpr);
      P.draw(x, card.preset.o, "enemy", REST);
    });
  }

  // ---------- link ----------
  // The page opens on the first style, the bars in the site's pak (START). A link still holds what differs from
  // jcStani's first style, Flat, as it always has, so links made before open as they were made. The bare address is
  // START, and Flat itself, which has nothing to list, is "#flat"
  var START = H.PRESETS[0].o;
  function toHash() {
    if (same(o, START)) return "";
    var parts = [], k;
    for (k in o) parts.push(k + "=" + encodeURIComponent(o[k]));
    return parts.join("&") || "flat";
  }
  // a link can only hold what the controls can set
  function fromHash() {
    var out = {};
    if (!location.hash.replace(/^#/, "")) return Object.assign({}, START);
    location.hash.replace(/^#/, "").split("&").forEach(function (pair) {
      var i = pair.indexOf("="), k = pair.slice(0, i), v, c = BY_KEY[k];
      try { v = decodeURIComponent(pair.slice(i + 1)); } catch (e) { return; }
      if (!c || !Object.prototype.hasOwnProperty.call(D, k)) return;
      if (typeof D[k] === "number") {
        if (v === "" || !isFinite(Number(v))) return;
        out[k] = c && c.min !== undefined ? Math.min(c.max, Math.max(c.min, Number(v))) : Number(v);
      }
      else if (typeof D[k] === "boolean") out[k] = v === "true";
      else if (D[k].charAt(0) === "#") { if (/^#[0-9a-f]{6}$/i.test(v)) out[k] = v.toUpperCase(); }
      else if (c && c.options && c.options.some(function (op) { return op[0] === v; })) out[k] = v;
    });
    for (var key in out) if (eq(out[key], D[key])) delete out[key];
    return out;
  }
  function link() { return location.origin + location.pathname + location.search + (toHash() ? "#" + toHash() : ""); }
  var hashTimer = 0;
  function saveHash() {   // at most a few times a second: Safari refuses replaceState after 100 calls in 30 s
    clearTimeout(hashTimer);
    hashTimer = setTimeout(function () {
      try { history.replaceState(null, "", location.pathname + location.search + (toHash() ? "#" + toHash() : "")); } catch (e) { /* the link button builds its own */ }
    }, 250);
  }

  function update() {
    sync();
    paintBar();
    var cur = current();
    cards.forEach(function (c, i) { c.button.setAttribute("aria-pressed", i === cur ? "true" : "false"); });
    chips.forEach(function (c) { c[1].classList.toggle("off", off(c[0])); });
    var r = H.rules(o);
    $("rules").textContent = r ? r.replace(/\}/g, "}\n").replace(/\*\//, "*/\n") : "None: this style adds no rules.";
    saveHash();
    place();
  }

  Array.prototype.forEach.call(document.querySelectorAll("[data-side]"), function (b) {
    b.onclick = function () {
      side = b.dataset.side;
      Array.prototype.forEach.call(document.querySelectorAll("[data-side]"), function (x) { x.setAttribute("aria-pressed", x === b ? "true" : "false"); });
      paintBar(); place();
    };
  });

  // ---------- download ----------
  function say(text, kind) { var s = $("status"); s.textContent = text; s.className = "hb-status" + (kind ? " " + kind : ""); }
  function closeGet() { getpop.hidden = true; $("get").setAttribute("aria-expanded", "false"); }
  $("get").onclick = function () {
    getpop.hidden = !getpop.hidden;
    $("get").setAttribute("aria-expanded", getpop.hidden ? "false" : "true");
  };
  $("get-x").onclick = closeGet;
  function base() {
    if (basePak) return Promise.resolve(basePak);
    return fetch(H.BASE_PAK).then(function (r) {
      if (!r.ok) throw new Error("hpbars.vpk didn't load (" + r.status + ")");
      return r.arrayBuffer();
    }).then(function (b) { basePak = new Uint8Array(b); return basePak; });
  }
  $("build").onclick = function () {
    var name = $("pakname").value.trim().toLowerCase();
    if (!/^pak\d{2}_dir\.vpk$/.test(name)) { say('Use a name like pak05_dir.vpk: "pak", two digits, then "_dir.vpk".', "bad"); $("pakname").focus(); return; }
    say("Building...");
    base().then(function (pak) {
      var out = H.buildPak(pak, o), a = el("a", { download: name });
      a.href = URL.createObjectURL(new Blob([out], { type: "application/octet-stream" }));
      a.click();
      setTimeout(function () { URL.revokeObjectURL(a.href); }, 10000);
      say("Built " + name + ". Put it in your addons folder and restart Deadlock.", "ok");
      if (window.gtag) window.gtag("event", "hpbar_download");   // Google Analytics, where it's on the page
    }).catch(function (e) { say(e.message, "bad"); });
  };
  $("copy").onclick = function () {
    var url = link();
    navigator.clipboard.writeText(url).then(function () { say("Link copied.", "ok"); }, function () { say(url); });
  };

  // ---------- keys ----------
  document.addEventListener("keydown", function (e) {
    var typing = /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName) && e.target.type !== "range" && e.target.type !== "checkbox";
    if (e.key === "Escape") {
      if (tour) endTour(); else if (!getpop.hidden) closeGet(); else if (editing) leave();
      return;
    }
    if (typing || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.target.type === "range" && /^Arrow/.test(e.key)) return;
    if (e.key === "ArrowLeft") { step(-1); e.preventDefault(); }
    else if (e.key === "ArrowRight") { step(1); e.preventDefault(); }
    else if (e.key === "e" || e.key === "E") { if (editing) leave(); else enter(null); }
  });

  // ---------- start ----------
  var topbar = document.querySelector(".topbar");
  if (topbar) new ResizeObserver(function () { app.style.setProperty("--hb-top", topbar.offsetHeight + "px"); }).observe(topbar);
  o = fromHash();
  var m = /[?&]spot=(\d+)/.exec(location.search), scene = HpViewer.spot(HpScene, m ? Number(m[1]) - 1 : 0);
  viewer = HpViewer.create(stage, scene, {
    editShift: function () { return app.clientWidth < 760 ? 0.34 : 0.16; },
    onTap: tap, onHover: hover, onFrame: frame, onPress: press, onHold: hold, onRelease: release,
    onZoomIn: function () { if (!editing) enter(null); },
    onZoomOut: function () { if (editing) leave(); },
    onReady: function () { ready = true; place(); },
    onError: function (e) { tour = 0; place(); if (window.console) console.error(e); }
  });
  window.hbViewer = viewer;   // for the checks in tools/hpscene
  if (!viewer.webgl) enter(null);                   // no stage to click on: the panel is simply there
  stage.addEventListener("pointerdown", undim);     // the dimming goes as soon as the stage is touched
  if (viewer.canvas) {
    viewer.canvas.tabIndex = 0;
    viewer.canvas.setAttribute("role", "img");
    viewer.canvas.setAttribute("aria-label", "A hero in the hideout's practice range with the health bar over their head");
  }
  if (HpScene.digits) P.load(HpScene.dir + HpScene.digits.file, HpScene.digits);
  P.ready(function () { paintBar(); thumbs(); place(); });
  P.flameThen(function () { paintBar(); place(); });
  update();
  thumbs();
  new ResizeObserver(function () { thumbs(); place(); }).observe(app);
  window.addEventListener("hashchange", function () { o = fromHash(); update(); });
})();
