import { ASSA, BAR_X, BAR_Y, FILLS, TOP, layout, options, type HpBarOptions, type HpBarStyle } from "./hpbars";
import type { DigitSheetMeta } from "./scene";

export const W = 200;
export const H = 210;
const UX = 50;
const OFFBLACK = "#10130D";
const PIPS = 3;

const ULT_DISC =
  "M9 18C13.97 18 18 13.97 18 9C18 4.03 13.97 0 9 0C4.03 0 0 4.03 0 9C0 13.97 4.03 18 9 18Z";
const ULT_EYE =
  "M9 13C13.42 13 16 9 16 9C16 9 13.42 5 9 5C4.58 5 2 9 2 9C2 9 4.58 13 9 13ZM9 12C10.66 12 12 10.66 12 9C12 7.34 10.66 6 9 6C7.34 6 6 7.34 6 9C6 10.66 7.34 12 9 12Z";

const FIRE: readonly [number, number, number, number] = [44, 48, 32, 45];
const FIRE_PNG =
  "data:image/png;base64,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";

export interface PaintBarState {
  hp: number;
  max: number;
  delta: number;
  hit: boolean;
  low: boolean;
  ult: boolean;
  debuff: boolean;
  crit: boolean;
  streak: boolean;
}

export interface BarZone {
  part: "bar" | "empty" | "number" | "icon" | "stamina" | "crit" | "assa" | "all";
  x: number;
  y: number;
  w: number;
  h: number;
  off?: boolean;
}

export const STILL: PaintBarState = {
  hp: 78,
  max: 3000,
  delta: 0,
  hit: false,
  low: false,
  ult: true,
  debuff: false,
  crit: false,
  streak: false,
};

let disc: Path2D | null = null;
let eye: Path2D | null = null;
let sheet: DigitSheetMeta | null = null;
let sheetImg: HTMLImageElement | null = null;
const waiting: Array<() => void> = [];
let scratchA: HTMLCanvasElement | null = null;
let scratchB: HTMLCanvasElement | null = null;
let fire: HTMLImageElement | null = null;
let fireUp = false;
let fireThen: (() => void) | null = null;

function flame(ctx: CanvasRenderingContext2D) {
  if (!fire) {
    fire = new Image();
    fire.onload = () => {
      fireUp = true;
      fireThen?.();
    };
    fire.src = FIRE_PNG;
  }
  if (!fireUp) return;
  const k = Math.max(FIRE[2] / fire.width, FIRE[3] / fire.height);
  const w = fire.width * k;
  const h = fire.height * k;
  ctx.save();
  ctx.beginPath();
  ctx.rect(FIRE[0], FIRE[1], FIRE[2], FIRE[3]);
  ctx.clip();
  ctx.drawImage(fire, FIRE[0] + (FIRE[2] - w) / 2, FIRE[1] + (FIRE[3] - h) / 2, w, h);
  ctx.restore();
}

export function loadDigits(url: string, meta: DigitSheetMeta) {
  if (sheet && sheetImg) return;
  const img = new Image();
  img.decoding = "async";
  img.onload = () => {
    sheet = meta;
    sheetImg = img;
    for (const cb of waiting.splice(0)) cb();
  };
  img.src = url;
}

export function onDigitsReady(f: () => void) {
  if (sheet) f();
  else waiting.push(f);
}

export function onFlameReady(f: () => void) {
  fireThen = f;
}

function rgb(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1, 7), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function css(c: string, b: number, a = 1): string {
  const [r, g, bl] = rgb(c);
  return `rgba(${Math.round(r * b)},${Math.round(g * b)},${Math.round(bl * b)},${a})`;
}

function fillRect(
  ctx: CanvasRenderingContext2D,
  s: HpBarOptions,
  color: string,
  x: number,
  y: number,
  w: number,
  h: number,
) {
  const f = FILLS[s.fill];
  if (!f) {
    ctx.fillStyle = css(color, 1);
  } else {
    const g = ctx.createLinearGradient(0, y, 0, y + h);
    for (const st of f) g.addColorStop(st[0], css(color, st[1]));
    ctx.fillStyle = g;
  }
  ctx.fillRect(x, y, w, h);
}

function ctxScale(ctx: CanvasRenderingContext2D): number {
  const m = ctx.getTransform();
  return Math.hypot(m.a, m.b) || 1;
}

function getScratch(c: HTMLCanvasElement | null, w: number, h: number): HTMLCanvasElement {
  const canvas = c ?? document.createElement("canvas");
  if (canvas.width < w || canvas.height < h) {
    canvas.width = Math.max(canvas.width, w);
    canvas.height = Math.max(canvas.height, h);
  }
  return canvas;
}

function textWidth(f: { adv: number[] }, text: string, size: number): number {
  let w = 0;
  for (let i = 0; i < text.length; i++) {
    w += (f.adv[text.charCodeAt(i) - 48] ?? 0.5) * size;
  }
  return w;
}

function inked(
  ctx: CanvasRenderingContext2D,
  box: readonly [number, number, number, number],
  paint: (a: CanvasRenderingContext2D) => void,
  color: string,
  sh: readonly [number, number, string] | null,
) {
  const sc = ctxScale(ctx);
  const blur = sh ? sh[1] : 0;
  const pad = 3 + blur * 2;
  const w = Math.max(1, Math.ceil((box[2] + 2 * pad) * sc));
  const h = Math.max(1, Math.ceil((box[3] + 2 * pad) * sc));
  scratchA = getScratch(scratchA, w, h);
  scratchB = getScratch(scratchB, w, h);
  const a = scratchA.getContext("2d");
  const b = scratchB.getContext("2d");
  if (!a || !b) return;

  a.setTransform(1, 0, 0, 1, 0, 0);
  a.globalCompositeOperation = "source-over";
  a.clearRect(0, 0, w, h);
  a.setTransform(sc, 0, 0, sc, pad * sc, pad * sc);
  paint(a);
  a.setTransform(1, 0, 0, 1, 0, 0);

  const ox = box[0] - pad;
  const oy = box[1] - pad;
  if (sh && sh[0] > 0) {
    b.setTransform(1, 0, 0, 1, 0, 0);
    b.clearRect(0, 0, w, h);
    b.globalCompositeOperation = "lighter";
    b.shadowColor = "#fff";
    b.shadowBlur = blur * sc;
    b.shadowOffsetX = w + 50;
    b.shadowOffsetY = 0;
    for (let n = sh[0]; n > 0; n--) {
      b.globalAlpha = Math.min(1, n);
      b.drawImage(scratchA, 0, 0, w, h, -w - 50, 0, w, h);
    }
    b.shadowColor = "transparent";
    b.shadowBlur = 0;
    b.shadowOffsetX = 0;
    b.globalAlpha = 1;
    b.globalCompositeOperation = "source-in";
    b.fillStyle = sh[2];
    b.fillRect(0, 0, w, h);
    b.globalCompositeOperation = "source-over";
    ctx.drawImage(scratchB, 0, 0, w, h, ox, oy, w / sc, h / sc);
  }
  a.globalCompositeOperation = "source-in";
  a.fillStyle = color;
  a.fillRect(0, 0, w, h);
  a.globalCompositeOperation = "source-over";
  ctx.drawImage(scratchA, 0, 0, w, h, ox, oy, w / sc, h / sc);
}

function drawNumber(
  ctx: CanvasRenderingContext2D,
  s: HpBarOptions,
  text: string,
  x: number,
  baseline: number,
  color: string,
) {
  if (!sheet || !sheetImg) {
    ctx.font = `700 ${s.numSize}px 'IBM Plex Sans', system-ui, sans-serif`;
    ctx.textBaseline = "alphabetic";
    ctx.textAlign = s.num === "right" ? "left" : "center";
    if (s.numOutline > 0) {
      ctx.lineWidth = s.numOutline * 0.35;
      ctx.strokeStyle = s.numOutlineColor;
      ctx.lineJoin = "round";
      ctx.strokeText(text, x, baseline);
    }
    ctx.fillStyle = color;
    ctx.fillText(text, x, baseline);
    return;
  }

  const f = sheet.fonts[s.font] ?? sheet.fonts.numericOracle;
  if (!f) return;
  const size = s.numSize;
  const k = size / sheet.size;
  const tw = textWidth(f, text, size);
  const left = s.num === "right" ? x : x - tw / 2;
  const meta = sheet;
  const img = sheetImg;

  inked(
    ctx,
    [left - meta.pad * k, baseline - f.base * k, tw + meta.pad * 2 * k, f.h * k],
    (a) => {
      a.scale(k, k);
      let pen = 0;
      for (let i = 0; i < text.length; i++) {
        const d = text.charCodeAt(i) - 48;
        const adv = f.adv[d] ?? 0.5;
        const gx = f.x[d] ?? 0;
        const cw = Math.round(adv * meta.size) + 2 * meta.pad;
        a.drawImage(img, gx, f.y, cw, f.h, pen, 0, cw, f.h);
        pen += adv * meta.size;
      }
    },
    color,
    s.numOutline > 0 ? [s.numOutline, 1, s.numOutlineColor] : null,
  );
}

function drawCritical(
  ctx: CanvasRenderingContext2D,
  s: HpBarOptions,
  C: { x: number; mid: number; fit: number },
) {
  const x = C.x;
  const mid = C.mid;
  const em = s.critSize * C.fit;
  const sh: readonly [number, number, string] = [6, 2.6, s.critGlow];
  if (!sheet || !sheet.word || !sheetImg) {
    ctx.font = `800 ${em}px 'IBM Plex Sans', system-ui, sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.lineWidth = 3;
    ctx.lineJoin = "round";
    ctx.strokeStyle = s.critGlow;
    ctx.strokeText("CRITICAL", x, mid);
    ctx.fillStyle = s.critColor;
    ctx.fillText("CRITICAL", x, mid);
    return;
  }

  const meta = sheet;
  const img = sheetImg;
  const wd = sheet.word;
  const k = em / meta.size;
  const ink = wd.ink;
  const cap = ink[2] * em;
  const left = x - ((ink[1] - ink[0]) * em) / 2 - meta.pad * k;
  const top = mid - cap / 2 - (wd.base - meta.pad) * k + cap;
  const bold = 0.03 * meta.size;

  inked(
    ctx,
    [left, top, wd.w * k, wd.h * k],
    (a) => {
      a.scale(k, k);
      const offsets: ReadonlyArray<readonly [number, number]> = [
        [-bold, 0],
        [bold, 0],
        [0, -bold],
        [0, bold],
        [0, 0],
      ];
      for (const [ox, oy] of offsets) {
        a.drawImage(img, wd.x, wd.y, wd.w, wd.h, ox, oy, wd.w, wd.h);
      }
    },
    s.critColor,
    sh,
  );
}

function assaBox(s: HpBarOptions, L: ReturnType<typeof layout>): [number, number, number, number] {
  const em = s.assaSize * L.assa.fit;
  const w = ASSA.w * em;
  const cap = ASSA.cap * em;
  return [L.assa.x - w / 2, L.assa.mid - cap / 2, L.assa.x + w / 2, L.assa.mid + cap / 2];
}

function drawAssassinate(
  ctx: CanvasRenderingContext2D,
  s: HpBarOptions,
  L: ReturnType<typeof layout>,
) {
  const b = assaBox(s, L);
  const w = b[2] - b[0];
  const cap = b[3] - b[1];
  inked(
    ctx,
    [b[0], b[1], w, cap],
    (a) => {
      a.font = "800 100px 'IBM Plex Sans', system-ui, sans-serif";
      a.textAlign = "left";
      a.textBaseline = "alphabetic";
      const m = a.measureText("ASSASSINATE");
      const tw = m.width || 1;
      const th = m.actualBoundingBoxAscent || 72;
      a.save();
      a.scale(w / tw, cap / th);
      a.fillStyle = "#fff";
      a.fillText("ASSASSINATE", 0, th);
      a.restore();
    },
    s.assaColor,
    [5, 2.2, s.assaGlow],
  );
}

function debuff(ctx: CanvasRenderingContext2D, cx: number, cy: number) {
  ctx.fillStyle = "#20232b";
  ctx.beginPath();
  ctx.arc(cx, cy, 12, 0, 2 * Math.PI);
  ctx.fill();
  ctx.fillStyle = "#d6424a";
  ctx.beginPath();
  ctx.arc(cx, cy, 9, 0, 2 * Math.PI);
  ctx.fill();
  ctx.fillStyle = "#f2f2f2";
  ctx.beginPath();
  ctx.moveTo(cx - 5, cy - 2);
  ctx.lineTo(cx + 5, cy - 2);
  ctx.lineTo(cx, cy + 4);
  ctx.closePath();
  ctx.fill();
}

export function drawBar(
  ctx: CanvasRenderingContext2D,
  opts: HpBarStyle | null | undefined,
  side: "enemy" | "ally",
  st: PaintBarState = STILL,
) {
  const s = options(opts);
  const L = layout(s);
  const t = L.t;
  const enemy = side === "enemy";
  const base = enemy ? s.enemy : s.ally;
  const color = s.low && st.low ? s.lowColor : base;
  const dx = L.dx;
  const dy = L.dy;
  const left = UX + BAR_X + dx - s.w / 2;
  const top = TOP + BAR_Y + dy;
  const hp = Math.max(0, Math.min(100, st.hp));

  if (s.fire && st.streak) flame(ctx);
  if (st.debuff) debuff(ctx, UX + 53.035 + dx, L.status + 20 + dy);

  if (s.glow > 0) {
    const sp = s.glow / 4;
    const sc = ctxScale(ctx);
    const far = (W + 100) * sc;
    ctx.save();
    ctx.shadowColor = css(base, 1, 0xb0 / 255);
    ctx.shadowBlur = s.glow * sc;
    ctx.shadowOffsetX = far;
    ctx.fillStyle = "#000";
    ctx.fillRect(left - t - sp - far / sc, top - t - sp, s.w + 2 * t + 2 * sp, s.h + 2 * t + 2 * sp);
    ctx.restore();
  }

  if (t > 0) {
    ctx.fillStyle = s.outlineColor;
    ctx.fillRect(left - t, top - t, s.w + 2 * t, s.h + 2 * t);
  }
  ctx.fillStyle = css(s.bg, 1, s.bgAlpha / 100);
  ctx.fillRect(left, top, s.w, s.h);
  if (hp > 0) fillRect(ctx, s, color, left, top, (s.w * hp) / 100, s.h);

  const delta = Math.min(st.delta || 0, 100 - hp);
  if (delta > 0 && ((enemy && st.hit) || s.deltaAll)) {
    fillRect(ctx, s, s.deltaColor, left + (s.w * hp) / 100, top, (s.w * delta) / 100, s.h);
  }

  if (s.ticks !== "off") {
    ctx.fillStyle = s.tickColor;
    for (let v = 250; v < st.max; v += 250) {
      const large = v % 1000 === 0;
      if (!large && s.ticks !== "all") continue;
      ctx.fillRect(left + (s.w * v) / st.max, large ? top : top + s.h / 2, s.tickW, large ? s.h : s.h / 2);
    }
  }

  if (s.num !== "off" && (enemy || s.numAlly)) {
    const f = sheet ? sheet.fonts[s.font] ?? sheet.fonts.numericOracle : { boxBase: 0.965 };
    const boxBase = f?.boxBase ?? 0.965;
    const x = (s.num === "right" ? UX + L.numLeft : UX + (L.numLeft + 100) / 2) + dx + s.numX;
    drawNumber(
      ctx,
      s,
      String(Math.round((st.max * hp) / 100)),
      x,
      TOP + L.numTop + boxBase * s.numSize + dy + s.numY,
      s.hitNum && st.hit && enemy ? s.hitNumColor : s.numColor,
    );
  }

  if (s.icon && st.ult) {
    if (!disc) {
      disc = new Path2D(ULT_DISC);
      eye = new Path2D(ULT_EYE);
    }
    const d = 20 * 0.76;
    ctx.save();
    ctx.translate(UX + (100 - L.iconRight) / 2 - d / 2 + dx + s.iconX, TOP + L.iconTop + 10 - d / 2 + dy + s.iconY);
    ctx.scale(d / 18, d / 18);
    ctx.fillStyle = "#000";
    ctx.fill(disc);
    ctx.fillStyle = css(base, 1);
    if (eye) ctx.fill(eye, "evenodd");
    ctx.restore();
  }

  if (s.stamina !== "off") {
    let px = left - t + s.staX;
    const py = L.stamina + dy + s.staY;
    for (let i = 0; i < PIPS; i++) {
      ctx.fillStyle = i === 0 ? css(base, 1) : OFFBLACK;
      if (s.stamina === "dots") {
        ctx.beginPath();
        ctx.ellipse(px + L.pipW / 2, py + L.pipH / 2, L.pipW / 2, L.pipH / 2, 0, 0, 2 * Math.PI);
        ctx.fill();
      } else {
        ctx.fillRect(px, py, L.pipW, L.pipH);
      }
      px += L.pipW + 1.89;
    }
  }

  if (s.crit && st.crit && enemy) drawCritical(ctx, s, L.crit);
  if (s.assa && st.crit && enemy) drawAssassinate(ctx, s, L);
}

function critBox(s: HpBarOptions, L: ReturnType<typeof layout>): [number, number, number, number] {
  const em = s.critSize * L.crit.fit;
  const ink = sheet?.word ? sheet.word.ink : ([0.011, 4.806, 0.675] as const);
  const w = (ink[1] - ink[0]) * em;
  const cap = ink[2] * em;
  return [L.crit.x - w / 2, L.crit.mid - cap / 2, L.crit.x + w / 2, L.crit.mid + cap / 2];
}

export function barExtent(
  opts: HpBarStyle | null | undefined,
  side: "enemy" | "ally",
  st: PaintBarState = STILL,
): [number, number, number, number] {
  const s = options(opts);
  const L = layout(s);
  const t = L.t;
  const enemy = side === "enemy";
  const dx = L.dx;
  const dy = L.dy;
  const left = UX + BAR_X + dx - s.w / 2;
  const top = TOP + BAR_Y + dy;

  let x0 = left - t;
  let x1 = left + s.w + t;
  let y0 = top - t;
  let y1 = top + s.h + t;

  if (s.icon) {
    const ix = UX + (100 - L.iconRight) / 2 + dx + s.iconX;
    const iy = TOP + L.iconTop + 10 + dy + s.iconY;
    x0 = Math.min(x0, ix - 7.6);
    x1 = Math.max(x1, ix + 7.6);
    y0 = Math.min(y0, iy - 7.6);
    y1 = Math.max(y1, iy + 7.6);
  }
  if (s.num !== "off" && (enemy || s.numAlly)) {
    const f = sheet ? sheet.fonts[s.font] ?? sheet.fonts.numericOracle : null;
    const wd = f ? textWidth(f, "2340", s.numSize) : 2.2 * s.numSize;
    const cx = (s.num === "right" ? UX + L.numLeft + wd / 2 : UX + (L.numLeft + 100) / 2) + dx + s.numX;
    const b = TOP + L.numTop + (f ? f.boxBase : 0.965) * s.numSize + dy + s.numY;
    x0 = Math.min(x0, cx - wd / 2 - 1);
    x1 = Math.max(x1, cx + wd / 2 + 1);
    y0 = Math.min(y0, b - 0.72 * s.numSize - 1);
    y1 = Math.max(y1, b + 1);
  }
  if (s.stamina !== "off") {
    const sx = left - t + s.staX;
    const sy = L.stamina + dy + s.staY;
    x0 = Math.min(x0, sx);
    x1 = Math.max(x1, sx + PIPS * (L.pipW + 1.89));
    y0 = Math.min(y0, sy);
    y1 = Math.max(y1, sy + L.pipH);
  }
  if (s.crit && st.crit && enemy) {
    const cb = critBox(s, L);
    x0 = Math.min(x0, cb[0] - 4);
    x1 = Math.max(x1, cb[2] + 4);
    y0 = Math.min(y0, cb[1] - 4);
    y1 = Math.max(y1, cb[3] + 4);
  }
  if (s.fire && st.streak) {
    x0 = Math.min(x0, FIRE[0]);
    x1 = Math.max(x1, FIRE[0] + FIRE[2]);
    y0 = Math.min(y0, FIRE[1]);
    y1 = Math.max(y1, FIRE[1] + FIRE[3]);
  }
  if (s.assa && st.crit && enemy) {
    const ab = assaBox(s, L);
    x0 = Math.min(x0, ab[0] - 4);
    x1 = Math.max(x1, ab[2] + 4);
    y0 = Math.min(y0, ab[1] - 4);
    y1 = Math.max(y1, ab[3] + 4);
  }
  return [x0, y0, x1, y1];
}

export function barZones(
  opts: HpBarStyle | null | undefined,
  side: "enemy" | "ally",
  st: PaintBarState = STILL,
): BarZone[] {
  const s = options(opts);
  const enemy = side === "enemy";
  const out: BarZone[] = [];
  const on = options({
    ...opts,
    num: s.num === "off" ? "above" : s.num,
    icon: true,
    stamina: s.stamina === "off" ? "dots" : s.stamina,
  });
  const L = layout(on);
  const G = layout(s);
  const dx = G.dx;
  const dy = G.dy;
  const t = L.t;
  const left = UX + BAR_X + dx - s.w / 2;
  const top = TOP + BAR_Y + dy;
  const hp = Math.max(0, Math.min(100, st.hp));
  const f = sheet ? sheet.fonts[s.font] ?? sheet.fonts.numericOracle : null;
  const text = String(Math.round((st.max * hp) / 100));
  const wd = f ? textWidth(f, text, s.numSize) : 0.58 * text.length * s.numSize;
  const cx = (on.num === "right" ? UX + L.numLeft + wd / 2 : UX + (L.numLeft + 100) / 2) + dx + s.numX;
  const base = TOP + L.numTop + (f ? f.boxBase : 0.965) * s.numSize + dy + s.numY;

  if (st.crit && enemy) {
    const cb = critBox(s, G);
    out.push({
      part: "crit",
      x: cb[0] - 2.5,
      y: cb[1] - 2.5,
      w: cb[2] - cb[0] + 5,
      h: cb[3] - cb[1] + 5,
      off: !s.crit,
    });
  }
  if (st.crit && enemy && s.assa) {
    const ab = assaBox(s, G);
    out.push({
      part: "assa",
      x: ab[0] - 2.5,
      y: ab[1] - 2.5,
      w: ab[2] - ab[0] + 5,
      h: ab[3] - ab[1] + 5,
    });
  }
  out.push({
    part: "number",
    x: cx - wd / 2 - 1.5,
    y: base - 0.74 * s.numSize - 1,
    w: wd + 3,
    h: 0.78 * s.numSize + 2,
    off: s.num === "off" || !(enemy || s.numAlly),
  });
  out.push({
    part: "icon",
    x: UX + (100 - L.iconRight) / 2 - 8.6 + dx + s.iconX,
    y: TOP + L.iconTop + 1.4 + dy + s.iconY,
    w: 17.2,
    h: 17.2,
    off: !s.icon,
  });
  out.push({
    part: "stamina",
    x: left - t - 1 + s.staX,
    y: L.stamina - 1.5 + dy + s.staY,
    w: PIPS * (L.pipW + 1.89) + 0.2,
    h: L.pipH + 3,
    off: s.stamina === "off",
  });
  const fw = (s.w * hp) / 100;
  if (hp < 100) {
    out.push({
      part: "empty",
      x: left + fw,
      y: top - t,
      w: s.w - fw + t,
      h: s.h + 2 * t,
    });
  }
  out.push({
    part: "bar",
    x: left - t,
    y: top - t,
    w: fw + t + (hp < 100 ? 0 : t),
    h: s.h + 2 * t,
  });
  return out;
}
