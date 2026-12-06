// HP Bar Builder: one bar painted on a 2D canvas, in the bar's own pixels, from the numbers the rules are written from
// (HpBars.layout). The style cards and the 3D viewer both show this. The window is the game's world panel for a unit:
// 200 by 210 (citadel_unit_status_width / _height), #UnitStatus 100 wide in its middle, 65 from the top.
var HpPaint = (function () {
  "use strict";

  var H = HpBars;
  var W = 200, WH = 210, UX = 50;
  var OFFBLACK = "#10130D";                      // citadel_base_styles: what an empty stamina pip is washed with
  var PIPS = 3;                                   // stamina pips shown (most heroes start with three)
  // the game's ultimate icon (panorama/images/hud/icons/icon_ultimate_blk.vsvg): a black disc, a white eye washed in
  // the bar color. 18 by 18.
  var ULT_DISC = "M9 18C13.97 18 18 13.97 18 9C18 4.03 13.97 0 9 0C4.03 0 0 4.03 0 9C0 13.97 4.03 18 9 18Z";
  var ULT_EYE = "M9 13C13.42 13 16 9 16 9C16 9 13.42 5 9 5C4.58 5 2 9 2 9C2 9 4.58 13 9 13ZM9 12C10.66 12 12 10.66 12 9"
    + "C12 7.34 10.66 6 9 6C7.34 6 6 7.34 6 9C6 10.66 7.34 12 9 12Z";
  var disc = null, eye = null;
  var sheet = null, sheetImg = null, waiting = [];
  var scratchA = null, scratchB = null;          // the number's glyphs and its shadow, reused
  // the kill streak flame (#KillStreakIndicator): the game's own picture (panorama/images/hud/healthbar/on_fire1_png,
  // 51 by 76) in the window where the game's stylesheet puts it: a 32 by 45 box at 44, 48 that the picture covers,
  // centered, behind everything else. It stays there when the bar moves, as in the game
  var FIRE = [44, 48, 32, 45], fire = null, fireUp = false, fireThen = null;
  var FIRE_PNG = "data:image/png;base64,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";
  function flame(ctx) {
    if (!fire) {
      fire = new Image();
      fire.onload = function () { fireUp = true; if (fireThen) fireThen(); };
      fire.src = FIRE_PNG;
    }
    if (!fireUp) return;
    var k = Math.max(FIRE[2] / fire.width, FIRE[3] / fire.height), w = fire.width * k, h = fire.height * k;
    ctx.save();
    ctx.beginPath(); ctx.rect(FIRE[0], FIRE[1], FIRE[2], FIRE[3]); ctx.clip();
    ctx.drawImage(fire, FIRE[0] + (FIRE[2] - w) / 2, FIRE[1] + (FIRE[3] - h) / 2, w, h);
    ctx.restore();
  }

  // the digit sheet (tools/hpscene/digits.py): until it loads, numbers are drawn with the page's font
  function load(url, meta) {
    var img = new Image();
    img.decoding = "async";
    img.onload = function () { sheet = meta; sheetImg = img; waiting.splice(0).forEach(function (f) { f(); }); };
    img.src = url;
  }
  function ready(f) { if (sheet) f(); else waiting.push(f); }

  function rgb(hex) { var n = parseInt(hex.slice(1, 7), 16); return [n >> 16, (n >> 8) & 255, n & 255]; }
  function css(c, b, a) {   // a color at a brightness, as the game's wash-color multiplies it
    var v = rgb(c);
    return "rgba(" + Math.round(v[0] * b) + "," + Math.round(v[1] * b) + "," + Math.round(v[2] * b) + "," + (a === undefined ? 1 : a) + ")";
  }
  function fill(ctx, s, color, x, y, w, h) {
    var f = H.FILLS[s.fill];
    if (!f) ctx.fillStyle = css(color, 1);
    else {
      var g = ctx.createLinearGradient(0, y, 0, y + h);
      f.forEach(function (st) { g.addColorStop(st[0], css(color, st[1])); });
      ctx.fillStyle = g;
    }
    ctx.fillRect(x, y, w, h);
  }

  function scale(ctx) { var m = ctx.getTransform(); return Math.hypot(m.a, m.b) || 1; }

  function scratch(c, w, h) {
    if (!c) c = document.createElement("canvas");
    if (c.width < w || c.height < h) { c.width = Math.max(c.width, w); c.height = Math.max(c.height, h); }
    return c;
  }

  function textWidth(f, text, size) {
    var w = 0;
    for (var i = 0; i < text.length; i++) w += f.adv[text.charCodeAt(i) - 48] * size;
    return w;
  }

  // glyphs from the sheet with Panorama's text-shadow under them (a blurred copy whose alpha is multiplied by the
  // strength). box: where they go in the window [left, top, width, height]; paint(a) draws them into a context whose
  // units are window px from the box's corner; sh: [strength, blur, color] or null
  function inked(ctx, box, paint, color, sh) {
    var sc = scale(ctx), blur = sh ? sh[1] : 0, pad = 3 + blur * 2;   // window px around the glyphs for the shadow
    var w = Math.ceil((box[2] + 2 * pad) * sc), h = Math.ceil((box[3] + 2 * pad) * sc);
    scratchA = scratch(scratchA, w, h); scratchB = scratch(scratchB, w, h);
    var a = scratchA.getContext("2d"), b = scratchB.getContext("2d");
    a.setTransform(1, 0, 0, 1, 0, 0); a.globalCompositeOperation = "source-over"; a.clearRect(0, 0, w, h);
    a.setTransform(sc, 0, 0, sc, pad * sc, pad * sc);
    paint(a);
    a.setTransform(1, 0, 0, 1, 0, 0);
    var ox = box[0] - pad, oy = box[1] - pad;
    if (sh && sh[0] > 0) {
      // drawn off the canvas so only its shadow lands; shadow offsets and blur are in device pixels
      b.setTransform(1, 0, 0, 1, 0, 0); b.clearRect(0, 0, w, h);
      b.globalCompositeOperation = "lighter";
      b.shadowColor = "#fff"; b.shadowBlur = blur * sc; b.shadowOffsetX = w + 50; b.shadowOffsetY = 0;
      for (var n = sh[0]; n > 0; n--) { b.globalAlpha = Math.min(1, n); b.drawImage(scratchA, 0, 0, w, h, -w - 50, 0, w, h); }
      b.shadowColor = "transparent"; b.shadowBlur = 0; b.shadowOffsetX = 0; b.globalAlpha = 1;
      b.globalCompositeOperation = "source-in"; b.fillStyle = sh[2]; b.fillRect(0, 0, w, h);
      b.globalCompositeOperation = "source-over";
      ctx.drawImage(scratchB, 0, 0, w, h, ox, oy, w / sc, h / sc);
    }
    a.globalCompositeOperation = "source-in"; a.fillStyle = color; a.fillRect(0, 0, w, h);
    a.globalCompositeOperation = "source-over";
    ctx.drawImage(scratchA, 0, 0, w, h, ox, oy, w / sc, h / sc);
  }

  // the HP number: digits from the sheet, its text-shadow (x y blur strength color) at blur 1
  function number(ctx, s, text, x, baseline, color) {
    if (!sheet) {
      ctx.font = "700 " + s.numSize + "px 'IBM Plex Sans', system-ui, sans-serif";
      ctx.textBaseline = "alphabetic";
      ctx.textAlign = s.num === "right" ? "left" : "center";
      if (s.numOutline > 0) { ctx.lineWidth = s.numOutline * 0.35; ctx.strokeStyle = s.numOutlineColor; ctx.lineJoin = "round"; ctx.strokeText(text, x, baseline); }
      ctx.fillStyle = color;
      ctx.fillText(text, x, baseline);
      return;
    }
    var f = sheet.fonts[s.font] || sheet.fonts.numericOracle, size = s.numSize, k = size / sheet.size;
    var tw = textWidth(f, text, size), left = s.num === "right" ? x : x - tw / 2;
    inked(ctx, [left - sheet.pad * k, baseline - f.base * k, tw + sheet.pad * 2 * k, f.h * k], function (a) {
      a.scale(k, k);
      var pen = 0;
      for (var i = 0; i < text.length; i++) {
        var d = text.charCodeAt(i) - 48, cw = Math.round(f.adv[d] * sheet.size) + 2 * sheet.pad;
        a.drawImage(sheetImg, f.x[d], f.y, cw, f.h, pen, 0, cw, f.h);
        pen += f.adv[d] * sheet.size;
      }
    }, color, s.numOutline > 0 ? [s.numOutline, 1, s.numOutlineColor] : null);
  }

  // the critical text: the word's capitals centered on x, their middle on mid, the game's glow (strength 5) around
  function critical(ctx, s, C) {
    // the game draws the word heavier than the font's outlines and its glow (strength 5) nearly solid
    var x = C.x, mid = C.mid, em = s.critSize * C.fit, sh = [6, 2.6, s.critGlow];
    if (!sheet || !sheet.word) {
      ctx.font = "800 " + em + "px 'IBM Plex Sans', system-ui, sans-serif";
      ctx.textAlign = "center"; ctx.textBaseline = "middle";
      ctx.lineWidth = 3; ctx.lineJoin = "round"; ctx.strokeStyle = s.critGlow; ctx.strokeText("CRITICAL", x, mid);
      ctx.fillStyle = s.critColor; ctx.fillText("CRITICAL", x, mid);
      return;
    }
    var wd = sheet.word, k = em / sheet.size, ink = wd.ink;
    var cap = ink[2] * em, left = x - (ink[1] - ink[0]) * em / 2 - sheet.pad * k, top = mid - cap / 2 - (wd.base - sheet.pad) * k + cap;
    var bold = 0.03 * sheet.size;   // sheet px: the cell drawn a little to each side
    inked(ctx, [left, top, wd.w * k, wd.h * k], function (a) {
      a.scale(k, k);
      [[-bold, 0], [bold, 0], [0, -bold], [0, bold], [0, 0]].forEach(function (d) { a.drawImage(sheetImg, wd.x, wd.y, wd.w, wd.h, d[0], d[1], wd.w, wd.h); });
    }, s.critColor, sh);
  }

  // the Assassinate text: the sheet has no picture of that word, so it is a stand-in in the page's heaviest font,
  // drawn as wide and as tall as the game's would be (HpBars.ASSA) with the game's glow (strength 4) around.
  // Its place and size are worked out from the stylesheet, not measured in game.
  function assaBox(s, L) {
    var em = s.assaSize * L.assa.fit, w = H.ASSA.w * em, cap = H.ASSA.cap * em;
    return [L.assa.x - w / 2, L.assa.mid - cap / 2, L.assa.x + w / 2, L.assa.mid + cap / 2];
  }
  function assassinate(ctx, s, L) {
    var b = assaBox(s, L), w = b[2] - b[0], cap = b[3] - b[1];
    inked(ctx, [b[0], b[1], w, cap], function (a) {
      a.font = "800 100px 'IBM Plex Sans', system-ui, sans-serif";
      a.textAlign = "left"; a.textBaseline = "alphabetic";
      var m = a.measureText("ASSASSINATE"), tw = m.width || 1, th = m.actualBoundingBoxAscent || 72;
      a.save();
      a.scale(w / tw, cap / th);
      a.fillStyle = "#fff";
      a.fillText("ASSASSINATE", 0, th);
      a.restore();
    }, s.assaColor, [5, 2.2, s.assaGlow]);
  }


  function debuff(ctx, cx, cy) {   // a stand-in status effect: a dark disc with a red mark
    ctx.fillStyle = "#20232b";
    ctx.beginPath(); ctx.arc(cx, cy, 12, 0, 2 * Math.PI); ctx.fill();
    ctx.fillStyle = "#d6424a";
    ctx.beginPath(); ctx.arc(cx, cy, 9, 0, 2 * Math.PI); ctx.fill();
    ctx.fillStyle = "#f2f2f2";
    ctx.beginPath(); ctx.moveTo(cx - 5, cy - 2); ctx.lineTo(cx + 5, cy - 2); ctx.lineTo(cx, cy + 4); ctx.closePath(); ctx.fill();
  }

  // the state a bar is drawn in: hp and delta in % of max health, hit = the local player is damaging it
  // crit: at critical health with the game's critical health effects on; streak: on a kill streak
  var STILL = { hp: 78, max: 3000, delta: 0, hit: false, low: false, ult: true, debuff: false, crit: false, streak: false };

  // one bar in the window's pixels (0..200, 0..210) under the canvas's current transform
  function draw(ctx, opts, side, st) {
    st = st || STILL;
    var s = H.options(opts), L = H.layout(s), t = L.t;
    var enemy = side === "enemy", base = enemy ? s.enemy : s.ally, color = s.low && st.low ? s.lowColor : base;
    var dx = L.dx, dy = L.dy, left = UX + H.BAR_X + dx - s.w / 2, top = H.TOP + H.BAR_Y + dy, hp = Math.max(0, Math.min(100, st.hp));

    if (s.fire && st.streak) flame(ctx);   // under the rest: z-index -1
    if (st.debuff) debuff(ctx, UX + 53.035 + dx, L.status + 20 + dy);

    // the container: outline color behind the fill, glow around it
    if (s.glow > 0) {
      var sp = s.glow / 4, sc = scale(ctx), far = (W + 100) * sc;
      ctx.save();
      ctx.shadowColor = css(base, 1, 0xB0 / 255); ctx.shadowBlur = s.glow * sc; ctx.shadowOffsetX = far;
      ctx.fillStyle = "#000";
      ctx.fillRect(left - t - sp - far / sc, top - t - sp, s.w + 2 * t + 2 * sp, s.h + 2 * t + 2 * sp);
      ctx.restore();
    }
    if (t > 0) { ctx.fillStyle = s.outlineColor; ctx.fillRect(left - t, top - t, s.w + 2 * t, s.h + 2 * t); }
    ctx.fillStyle = css(s.bg, 1, s.bgAlpha / 100);
    ctx.fillRect(left, top, s.w, s.h);
    if (hp > 0) fill(ctx, s, color, left, top, s.w * hp / 100, s.h);
    var delta = Math.min(st.delta || 0, 100 - hp);
    if (delta > 0 && ((enemy && st.hit) || s.deltaAll)) fill(ctx, s, s.deltaColor, left + s.w * hp / 100, top, s.w * delta / 100, s.h);
    if (s.ticks !== "off") {
      ctx.fillStyle = s.tickColor;
      for (var v = 250; v < st.max; v += 250) {
        var large = v % 1000 === 0;
        if (!large && s.ticks !== "all") continue;
        ctx.fillRect(left + s.w * v / st.max, large ? top : top + s.h / 2, s.tickW, large ? s.h : s.h / 2);
      }
    }

    if (s.num !== "off" && (enemy || s.numAlly)) {
      var f = sheet ? sheet.fonts[s.font] || sheet.fonts.numericOracle : { boxBase: 0.965 };
      var x = (s.num === "right" ? UX + L.numLeft : UX + (L.numLeft + 100) / 2) + dx + s.numX;
      number(ctx, s, String(Math.round(st.max * hp / 100)), x, H.TOP + L.numTop + f.boxBase * s.numSize + dy + s.numY,
        s.hitNum && st.hit && enemy ? s.hitNumColor : s.numColor);
    }

    if (s.icon && st.ult) {
      if (!disc) { disc = new Path2D(ULT_DISC); eye = new Path2D(ULT_EYE); }
      var d = 20 * 0.76;   // .unit_info_panel: 20 by 20 at pre-transform-scale2d 0.76
      ctx.save();
      ctx.translate(UX + (100 - L.iconRight) / 2 - d / 2 + dx + s.iconX, H.TOP + L.iconTop + 10 - d / 2 + dy + s.iconY);
      ctx.scale(d / 18, d / 18);
      ctx.fillStyle = "#000"; ctx.fill(disc);
      ctx.fillStyle = css(base, 1); ctx.fill(eye, "evenodd");
      ctx.restore();
    }

    if (s.stamina !== "off") {
      var px = left - t + s.staX, py = L.stamina + dy + s.staY;
      for (var i = 0; i < PIPS; i++) {
        ctx.fillStyle = i === 0 ? css(base, 1) : OFFBLACK;
        if (s.stamina === "dots") { ctx.beginPath(); ctx.ellipse(px + L.pipW / 2, py + L.pipH / 2, L.pipW / 2, L.pipH / 2, 0, 0, 2 * Math.PI); ctx.fill(); }
        else ctx.fillRect(px, py, L.pipW, L.pipH);
        px += L.pipW + 1.89;
      }
    }

    if (s.crit && st.crit && enemy) critical(ctx, s, L.crit);   // over the rest: a later panel
    // shown with the critical state here, so both texts can be placed against each other (in the game it has its
    // own state, health_assassinate)
    if (s.assa && st.crit && enemy) assassinate(ctx, s, L);
  }

  // the critical text's capitals in the window [x0, y0, x1, y1] (enemies only: the game shows it on nothing else)
  function critBox(s, L) {
    var em = s.critSize * L.crit.fit, ink = sheet && sheet.word ? sheet.word.ink : [0.011, 4.806, 0.675];
    var w = (ink[1] - ink[0]) * em, cap = ink[2] * em;
    return [L.crit.x - w / 2, L.crit.mid - cap / 2, L.crit.x + w / 2, L.crit.mid + cap / 2];
  }

  // what a bar covers in the window (without the debuff), for framing it: [x0, y0, x1, y1]
  function extent(opts, side, st) {
    st = st || STILL;
    var s = H.options(opts), L = H.layout(s), t = L.t, enemy = side === "enemy", dx = L.dx, dy = L.dy;
    var left = UX + H.BAR_X + dx - s.w / 2, top = H.TOP + H.BAR_Y + dy;
    var x0 = left - t, x1 = left + s.w + t, y0 = top - t, y1 = top + s.h + t;
    if (s.icon) {
      var ix = UX + (100 - L.iconRight) / 2 + dx + s.iconX, iy = H.TOP + L.iconTop + 10 + dy + s.iconY;
      x0 = Math.min(x0, ix - 7.6); x1 = Math.max(x1, ix + 7.6); y0 = Math.min(y0, iy - 7.6); y1 = Math.max(y1, iy + 7.6);
    }
    if (s.num !== "off" && (enemy || s.numAlly)) {
      var f = sheet ? sheet.fonts[s.font] || sheet.fonts.numericOracle : null, wd = f ? textWidth(f, "2340", s.numSize) : 2.2 * s.numSize;
      var cx = (s.num === "right" ? UX + L.numLeft + wd / 2 : UX + (L.numLeft + 100) / 2) + dx + s.numX;
      var b = H.TOP + L.numTop + (f ? f.boxBase : 0.965) * s.numSize + dy + s.numY;
      x0 = Math.min(x0, cx - wd / 2 - 1); x1 = Math.max(x1, cx + wd / 2 + 1); y0 = Math.min(y0, b - 0.72 * s.numSize - 1); y1 = Math.max(y1, b + 1);
    }
    if (s.stamina !== "off") {
      var sx = left - t + s.staX, sy = L.stamina + dy + s.staY;
      x0 = Math.min(x0, sx); x1 = Math.max(x1, sx + PIPS * (L.pipW + 1.89)); y0 = Math.min(y0, sy); y1 = Math.max(y1, sy + L.pipH);
    }
    if (s.crit && st.crit && enemy) { var cb = critBox(s, L); x0 = Math.min(x0, cb[0] - 4); x1 = Math.max(x1, cb[2] + 4); y0 = Math.min(y0, cb[1] - 4); y1 = Math.max(y1, cb[3] + 4); }
    if (s.fire && st.streak) { x0 = Math.min(x0, FIRE[0]); x1 = Math.max(x1, FIRE[0] + FIRE[2]); y0 = Math.min(y0, FIRE[1]); y1 = Math.max(y1, FIRE[1] + FIRE[3]); }
    if (s.assa && st.crit && enemy) { var ab = assaBox(s, L); x0 = Math.min(x0, ab[0] - 4); x1 = Math.max(x1, ab[2] + 4); y0 = Math.min(y0, ab[1] - 4); y1 = Math.max(y1, ab[3] + 4); }
    return [x0, y0, x1, y1];
  }

  // the parts of a bar as rectangles of the window, topmost first: [{part, x, y, w, h, off}]. A part that is switched
  // off keeps the place it would have (off: true), so it can be clicked back on.
  function zones(opts, side, st) {
    st = st || STILL;
    var s = H.options(opts), enemy = side === "enemy", out = [];
    var on = H.options(Object.assign({}, opts, { num: s.num === "off" ? "above" : s.num, icon: true, stamina: s.stamina === "off" ? "dots" : s.stamina }));
    // the bar's move is the style's own: a switched-off icon centers the bar
    var L = H.layout(on), G = H.layout(s), dx = G.dx, dy = G.dy, t = L.t;
    var left = UX + H.BAR_X + dx - s.w / 2, top = H.TOP + H.BAR_Y + dy, hp = Math.max(0, Math.min(100, st.hp));
    var f = sheet ? sheet.fonts[s.font] || sheet.fonts.numericOracle : null, text = String(Math.round(st.max * hp / 100));
    var wd = f ? textWidth(f, text, s.numSize) : 0.58 * text.length * s.numSize;
    var cx = (on.num === "right" ? UX + L.numLeft + wd / 2 : UX + (L.numLeft + 100) / 2) + dx + s.numX;
    var base = H.TOP + L.numTop + (f ? f.boxBase : 0.965) * s.numSize + dy + s.numY;
    // the critical text only while the bar shows that state
    if (st.crit && enemy) { var cb = critBox(s, G); out.push({ part: "crit", x: cb[0] - 2.5, y: cb[1] - 2.5, w: cb[2] - cb[0] + 5, h: cb[3] - cb[1] + 5, off: !s.crit }); }
    // the Assassinate text only while it is on: its own place is on the bar, where an empty spot to click it back
    // on would be in the bar's way
    if (st.crit && enemy && s.assa) { var ab = assaBox(s, G); out.push({ part: "assa", x: ab[0] - 2.5, y: ab[1] - 2.5, w: ab[2] - ab[0] + 5, h: ab[3] - ab[1] + 5 }); }
    out.push({ part: "number", x: cx - wd / 2 - 1.5, y: base - 0.74 * s.numSize - 1, w: wd + 3, h: 0.78 * s.numSize + 2, off: s.num === "off" || !(enemy || s.numAlly) });
    out.push({ part: "icon", x: UX + (100 - L.iconRight) / 2 - 8.6 + dx + s.iconX, y: H.TOP + L.iconTop + 1.4 + dy + s.iconY, w: 17.2, h: 17.2, off: !s.icon });
    out.push({ part: "stamina", x: left - t - 1 + s.staX, y: L.stamina - 1.5 + dy + s.staY, w: PIPS * (L.pipW + 1.89) + 0.2, h: L.pipH + 3, off: s.stamina === "off" });
    var fw = s.w * hp / 100;
    if (hp < 100) out.push({ part: "empty", x: left + fw, y: top - t, w: s.w - fw + t, h: s.h + 2 * t });
    out.push({ part: "bar", x: left - t, y: top - t, w: fw + t + (hp < 100 ? 0 : t), h: s.h + 2 * t });
    return out;
  }

  // then(f): f runs once the flame's picture is there, for whoever painted a bar before that
  return { W: W, H: WH, STILL: STILL, load: load, ready: ready, draw: draw, extent: extent, zones: zones,
    flameThen: function (f) { fireThen = f; } };
})();
