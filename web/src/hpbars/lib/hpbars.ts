import { withBase } from "../../lib/baseUrl";

export type HpBarFill = "flat" | "shaded" | "gloss";
export type HpBarNumPos = "above" | "inside" | "right" | "off";
export type HpBarFont = "numericOracle" | "numericBlock" | "numericSans" | "sansMono";
export type HpBarTicks = "off" | "large" | "all";
export type HpBarStamina = "dots" | "squares" | "bars" | "off";

export interface HpBarOptions {
  w: number;
  h: number;
  enemy: string;
  ally: string;
  fill: HpBarFill;
  bg: string;
  bgAlpha: number;
  outline: number;
  outlineColor: string;
  glow: number;
  num: HpBarNumPos;
  numSize: number;
  numAlly: boolean;
  numColor: string;
  numOutline: number;
  numOutlineColor: string;
  font: HpBarFont;
  hitNum: boolean;
  hitNumColor: string;
  low: boolean;
  lowColor: string;
  deltaColor: string;
  deltaAll: boolean;
  ticks: HpBarTicks;
  tickW: number;
  tickColor: string;
  stamina: HpBarStamina;
  pip: number;
  icon: boolean;
  crit: boolean;
  critSize: number;
  critColor: string;
  critGlow: string;
  assa: boolean;
  assaSize: number;
  assaColor: string;
  assaGlow: string;
  fire: boolean;
  barX: number;
  barY: number;
  numX: number;
  numY: number;
  iconX: number;
  iconY: number;
  staX: number;
  staY: number;
  critX: number;
  critY: number;
  assaX: number;
  assaY: number;
}

export type HpBarStyle = Partial<HpBarOptions>;

export interface HpBarPreset {
  id: string;
  title: string;
  o: HpBarStyle;
}

export interface HpBarLayout {
  t: number;
  dx: number;
  dy: number;
  numTop: number;
  numLeft: number;
  status: number;
  stamina: number;
  iconTop: number;
  iconRight: number;
  pipW: number;
  pipH: number;
  crit: { x: number; mid: number; k: number; fit: number };
  assa: { x: number; mid: number; k: number; fit: number };
}

export interface VpkInputFile {
  path: string;
  data: Uint8Array;
}

export const BASE_PAK = withBase("/hpbars/base.vpk");
export const SHEET = "panorama/styles/unit_status_v2.vcss_c";
export const STYLE_MARK = "/* ---- HP Bar Builder style ---- */";

// RED2 resource header block matching compiled Source 2 Panorama stylesheets
const RED2 =
  "BTNWS3wWEnTpBphGr/LmPrWQN+cBAAAAAAAAQI8CAAABAAAAAAAAACkAAAAHAAcAtQMAALwDAAAAAAAAAAAAAAAAAAAAAAAAlAIAAJgCAAAhAQAAJAEAAAAAAAAAAAAANgAAAAAAAAApAAAABwAAAAcAAAAJAAAA8P//h21fSW5wdXREZXBlbmRlbmNpZXMAbV9SZWxhdGl2ZUZpbGVuYW1lAHBhbm9yYW1hL3N0eWxlcy9jbGVhbl90b3BiYXIudmNzcwBtX1NlYXJjaFBhdGgAY2l0YWRlbF9hZGRvbnMvY2xlYW5fbWluaW1hcABtX25GaWxlQ1JDAG1fYk9wdGlvbmFsAG1fYkZpbGVFeGlzdHMAbV9iSXNHYW1lRmlsZQBwYW5vcmFtYS9zdHlsZXMvY2xlYW5fdG9wYmFyLmNzcwBtX0FkZGl0aW9uYWxJbnB1dERlcGVuZGVuY2llcwBtX0FyZ3VtZW50RGVwZW5kZW5jaWVzAG1fUGFyYW1ldGVyTmFtZQBfX19PdmVycmlkZUlucHV0RGF0YV9fXwBtX1BhcmFtZXRlclR5cGUAQmluYXJ5QmxvYkFyZwBtX25GaW5nZXJwcmludABtX25GaW5nZXJwcmludERlZmF1bHQAbV9TcGVjaWFsRGVwZW5kZW5jaWVzAG1fU3RyaW5nAFBhbm9yYW1hIFByZXByb2Nlc3NvciBQcmVzZW5jZS9WZXJzaW9uAG1fQ29tcGlsZXJJZGVudGlmaWVyAENvbXBpbGVQYW5vcmFtYQBtX25Vc2VyRGF0YQBQYW5vcmFtYSBTdHlsZSBDb21waWxlciBWZXJzaW9uAG1fQWRkaXRpb25hbFJlbGF0ZWRGaWxlcwBtX0NoaWxkUmVzb3VyY2VMaXN0AG1fV2Vha1JlZmVyZW5jZUxpc3QAbV9TZWFyY2hhYmxlVXNlckRhdGEASXNDaGlsZFJlc291cmNlAG1fU3ViYXNzZXRSZWZlcmVuY2VzAG1fU3ViYXNzZXREZWZpbml0aW9ucwAAIAAAAPD/EwoAAAAGAAAABgAAAAQAAAAEAAAABAAAAAEAAAAAAAAAAgAAAAEAAAACAAAAAwAAAAQAAAAFAAAABgAAAAcAAAAIAAAAAQAAAAkAAAADAAAABAAAAAUAAAA0pe5xBgAAAAcAAAAIAAAACgAAAAAAAAALAAAAAQAAAAwAAAANAAAADgAAAA8AAAAQAAAAEQAAABIAAAACAAAAEwAAABQAAAAVAAAAFgAAABAAAAAXAAAAEwAAABgAAAAVAAAAFgAAABAAAAAJAAAAFwAAABkAAAAAAAAAGgAAAAAAAAAbAAAAAAAAABwAAAAdAAAAHgAAAB8AAAAJCAkGBg8NDg4JBgYMDg0OCAgJBgYPDwgJBgYPDwkGBgwPCAgICQ8BAQDd7v8=";

export const TOP = 65;
export const BAR_Y = 27.77;
export const BAR_X = 56.5;
const NUM_LINE = 1.2027;
const NUM_TOP = 0.265;
const NUM_MID = 0.61;

export const CRIT = {
  x: 79.7,
  top: 80,
  mid: 11.7,
  size: 12,
  fit: [
    [8, 0.94],
    [12, 0.97],
    [16, 0.962],
    [20, 0.97],
  ] as ReadonlyArray<readonly [number, number]>,
};

export const ASSA = {
  x: 79.7,
  top: 86,
  mid: 9.8,
  size: 8,
  w: 6.5,
  cap: 0.675,
};

function measured(table: ReadonlyArray<readonly [number, number]>, v: number): number {
  const first = table[0];
  if (!first) return 1;
  if (v <= first[0]) return first[1];
  for (let i = 1; i < table.length; i++) {
    const prev = table[i - 1];
    const curr = table[i];
    if (prev && curr && v <= curr[0]) {
      return prev[1] + ((curr[1] - prev[1]) * (v - prev[0])) / (curr[0] - prev[0]);
    }
  }
  const last = table[table.length - 1];
  return last ? last[1] : 1;
}

export const DEF: HpBarOptions = {
  w: 54.18,
  h: 6.3,
  enemy: "#FFFF00",
  ally: "#FFFFFF",
  fill: "flat",
  bg: "#000000",
  bgAlpha: 100,
  outline: 0,
  outlineColor: "#000000",
  glow: 0,
  num: "above",
  numSize: 16.38,
  numAlly: false,
  numColor: "#FFFFFF",
  numOutline: 4,
  numOutlineColor: "#000000",
  font: "numericOracle",
  hitNum: false,
  hitNumColor: "#FFD23F",
  low: false,
  lowColor: "#FF3030",
  deltaColor: "#E62020",
  deltaAll: false,
  ticks: "off",
  tickW: 1,
  tickColor: "#000000",
  stamina: "dots",
  pip: 5.04,
  icon: true,
  crit: true,
  critSize: 12,
  critColor: "#FFFFFF",
  critGlow: "#FF410D",
  assa: false,
  assaSize: 8,
  assaColor: "#FFFFFF",
  assaGlow: "#10130D",
  fire: true,
  barX: 0,
  barY: 0,
  numX: 0,
  numY: 0,
  iconX: 0,
  iconY: 0,
  staX: 0,
  staY: 0,
  critX: 0,
  critY: 0,
  assaX: 0,
  assaY: 0,
};

export const FILLS: Record<HpBarFill, ReadonlyArray<readonly [number, number]> | null> = {
  flat: null,
  shaded: [
    [0, 1],
    [1, 0.58],
  ],
  gloss: [
    [0, 0.82],
    [0.42, 1],
    [0.5, 0.72],
    [1, 0.56],
  ],
};

export const PRESETS: readonly HpBarPreset[] = [
  {
    id: "jcstani",
    title: "jcStani's",
    o: {
      w: 65,
      h: 6.5,
      outline: 2,
      bg: "#6B6B6B",
      ally: "#0084FF",
      icon: false,
      numSize: 15,
      font: "numericBlock",
      numX: -8.95,
      numY: 3.5,
      barX: -5.5,
      barY: 1.5,
      ticks: "large",
      tickW: 2,
      critSize: 9,
      critX: 40.5,
      critY: 14.5,
      assa: true,
      assaSize: 7,
      assaX: 55.5,
      assaY: -11.5,
      fire: false,
      stamina: "squares",
      pip: 4.7,
      staX: 1,
    },
  },
  { id: "flat", title: "Flat", o: {} },
  { id: "ticks", title: "Ticks", o: { ticks: "all" } },
  { id: "slim", title: "Slim", o: { h: 3.78, numSize: 13.86, pip: 3.78 } },
  {
    id: "bold",
    title: "Bold",
    o: { w: 66.15, h: 9.45, numSize: 20.16, ticks: "large", stamina: "squares" },
  },
  {
    id: "block",
    title: "Block",
    o: { w: 60.48, h: 12.6, num: "inside", numSize: 13.86, ticks: "large", stamina: "bars" },
  },
  {
    id: "outline",
    title: "Outline",
    o: { h: 7.56, outline: 1.26, fill: "shaded", ticks: "large", stamina: "squares" },
  },
  {
    id: "classic",
    title: "Classic",
    o: {
      w: 60.48,
      h: 8.19,
      enemy: "#FF4545",
      ally: "#5BEF8F",
      fill: "gloss",
      outline: 1.26,
      ticks: "all",
      low: true,
      lowColor: "#FF9A2E",
      hitNum: true,
    },
  },
  {
    id: "neon",
    title: "Neon",
    o: {
      h: 5.04,
      enemy: "#FF3B6B",
      ally: "#3BE8FF",
      glow: 5,
      bgAlpha: 55,
      numColor: "#FFFFFF",
      numOutline: 3,
      numOutlineColor: "#1B0B2E",
      font: "numericBlock",
      numSize: 17.64,
      stamina: "bars",
    },
  },
  {
    id: "minimal",
    title: "Minimal",
    o: {
      w: 47.88,
      h: 3.78,
      num: "right",
      numSize: 11.34,
      numOutline: 3,
      stamina: "off",
      icon: false,
      bgAlpha: 70,
    },
  },
];

const CRC = (() => {
  const t = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[i] = c >>> 0;
  }
  return t;
})();

export function crc32(u8: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < u8.length; i++) {
    c = (CRC[(c ^ (u8[i] ?? 0)) & 255] ?? 0) ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function concat(parts: readonly Uint8Array[]): Uint8Array {
  let n = 0;
  let o = 0;
  for (const p of parts) n += p.length;
  const out = new Uint8Array(n);
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}

function b64(s: string): Uint8Array {
  const b = atob(s);
  const out = new Uint8Array(b.length);
  for (let i = 0; i < b.length; i++) out[i] = b.charCodeAt(i);
  return out;
}

function view(u8: Uint8Array): DataView {
  return new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
}

export function readVpk(u8: Uint8Array): Record<string, Uint8Array> {
  const dv = view(u8);
  const dec = new TextDecoder();
  const out: Record<string, Uint8Array> = {};
  if (dv.getUint32(0, true) !== 0x55aa1234) throw new Error("not a VPK");
  const version = dv.getUint32(4, true);
  const header = version === 2 ? 28 : 12;
  const dataStart = header + dv.getUint32(8, true);
  let p = header;

  function str(): string {
    const eStart = p;
    while (p < u8.length && u8[p] !== 0) p++;
    const s = dec.decode(u8.subarray(eStart, p));
    p++;
    return s;
  }

  for (let ext = str(); ext; ext = str()) {
    for (let dir = str(); dir; dir = str()) {
      for (let name = str(); name; name = str()) {
        const preload = dv.getUint16(p + 4, true);
        const archive = dv.getUint16(p + 6, true);
        const off = dv.getUint32(p + 8, true);
        const len = dv.getUint32(p + 12, true);
        p += 18;
        if (archive !== 0x7fff) throw new Error("VPK split into chunks");
        const path = (dir === " " ? "" : `${dir}/`) + `${name}.${ext}`;
        out[path] = concat([
          u8.subarray(p, p + preload),
          u8.subarray(dataStart + off, dataStart + off + len),
        ]);
        p += preload;
      }
    }
  }
  return out;
}

export function buildVpk(files: readonly VpkInputFile[]): Uint8Array {
  const enc = new TextEncoder();
  const groups: Record<string, Record<string, Array<{ name: string; data: Uint8Array }>>> = {};
  const tree: Uint8Array[] = [];
  const blobs: Uint8Array[] = [];
  let offset = 0;

  for (const f of files) {
    const slash = f.path.lastIndexOf("/");
    const dot = f.path.lastIndexOf(".");
    const ext = f.path.slice(dot + 1);
    const dir = slash < 0 ? " " : f.path.slice(0, slash);
    const name = f.path.slice(slash + 1, dot);
    const extGroup = (groups[ext] ??= {});
    const dirGroup = (extGroup[dir] ??= []);
    dirGroup.push({ name, data: f.data });
  }

  function pushStr(s: string) {
    tree.push(enc.encode(s), new Uint8Array(1));
  }

  for (const ext of Object.keys(groups).sort()) {
    pushStr(ext);
    const dirs = groups[ext] ?? {};
    for (const dir of Object.keys(dirs).sort()) {
      pushStr(dir);
      const entries = (dirs[dir] ?? []).slice().sort((a, b) => (a.name < b.name ? -1 : 1));
      for (const f of entries) {
        pushStr(f.name);
        const e = new DataView(new ArrayBuffer(18));
        e.setUint32(0, crc32(f.data), true);
        e.setUint16(4, 0, true);
        e.setUint16(6, 0x7fff, true);
        e.setUint32(8, offset, true);
        e.setUint32(12, f.data.length, true);
        e.setUint16(16, 0xffff, true);
        tree.push(new Uint8Array(e.buffer));
        blobs.push(f.data);
        offset += f.data.length;
      }
      tree.push(new Uint8Array(1));
    }
    tree.push(new Uint8Array(1));
  }
  tree.push(new Uint8Array(1));

  const t = concat(tree);
  const h = new DataView(new ArrayBuffer(12));
  h.setUint32(0, 0x55aa1234, true);
  h.setUint32(4, 1, true);
  h.setUint32(8, t.length, true);
  return concat([new Uint8Array(h.buffer), t, ...blobs]);
}

function blocks(u8: Uint8Array): Array<{ type: string; data: Uint8Array }> {
  const dv = view(u8);
  const base = 8 + dv.getUint32(8, true);
  const n = dv.getUint32(12, true);
  const out: Array<{ type: string; data: Uint8Array }> = [];
  for (let i = 0; i < n; i++) {
    const o = base + i * 12;
    const start = o + 4 + dv.getUint32(o + 4, true);
    out.push({
      type: String.fromCharCode(u8[o] ?? 0, u8[o + 1] ?? 0, u8[o + 2] ?? 0, u8[o + 3] ?? 0),
      data: u8.subarray(start, start + dv.getUint32(o + 8, true)),
    });
  }
  return out;
}

export function cssText(u8: Uint8Array): string {
  const dataBlock = blocks(u8).find((b) => b.type === "DATA");
  if (!dataBlock) throw new Error("Missing DATA block in compiled stylesheet");
  const d = dataBlock.data;
  const n = view(d).getUint16(4, true);
  let o = 6;
  for (let i = 0; i < n; i++) {
    while (o < d.length && d[o] !== 0) o++;
    o += 9;
  }
  return new TextDecoder().decode(d.subarray(o));
}

export function cssC(text: string): Uint8Array {
  const body = new TextEncoder().encode(text);
  const data = new Uint8Array(6 + body.length);
  view(data).setUint32(0, crc32(body), true);
  data.set(body, 6);
  const list: Array<readonly [string, Uint8Array]> = [
    ["RED2", b64(RED2)],
    ["DATA", data],
  ];
  const table = 16;
  let pos = table + 12 * list.length;
  const at: number[] = [];
  for (const [, buf] of list) {
    pos = Math.ceil(pos / 16) * 16;
    at.push(pos);
    pos += buf.length;
  }
  const out = new Uint8Array(pos);
  const dv = view(out);
  dv.setUint32(0, pos, true);
  dv.setUint16(4, 12, true);
  dv.setUint16(6, 3, true);
  dv.setUint32(8, 8, true);
  dv.setUint32(12, list.length, true);
  list.forEach(([tag, buf], i) => {
    const e = table + 12 * i;
    const offset = at[i] ?? 0;
    for (let k = 0; k < 4; k++) out[e + k] = tag.charCodeAt(k);
    dv.setUint32(e + 4, offset - (e + 4), true);
    dv.setUint32(e + 8, buf.length, true);
    out.set(buf, offset);
  });
  return out;
}

export function options(o?: HpBarStyle | null): HpBarOptions {
  const s = { ...DEF };
  if (!o) return s;
  (Object.keys(DEF) as Array<keyof HpBarOptions>).forEach((k) => {
    const val = o[k];
    if (val !== undefined) {
      (s as Record<keyof HpBarOptions, HpBarOptions[keyof HpBarOptions]>)[k] = val;
    }
  });
  return s;
}

function px(v: number): string {
  return `${Math.round(v * 100) / 100}px`;
}

function hex2(v: number): string {
  const h = Math.max(0, Math.min(255, Math.round(v)))
    .toString(16)
    .toUpperCase();
  return h.length < 2 ? `0${h}` : h;
}

function alpha(color: string, pct: number): string {
  return pct >= 100 ? color : color + hex2(pct * 2.55);
}

function grey(b: number): string {
  const h = hex2(b * 255);
  return `#${h}${h}${h}`;
}

function moveCss(x: number, y: number): string {
  if (!x && !y) return "";
  const parts = [x ? `translateX(${px(x)})` : "", y ? `translateY(${px(y)})` : ""]
    .join(" ")
    .trim();
  return `transform: ${parts};`;
}

export function layout(s: HpBarOptions): HpBarLayout {
  const t = s.outline;
  const numTop =
    s.num === "above" ? BAR_Y - t - NUM_LINE * s.numSize : BAR_Y + s.h / 2 - NUM_MID * s.numSize;
  const digits = numTop + NUM_TOP * s.numSize;
  let under = s.num === "above" ? digits : BAR_Y - t;
  if (s.num !== "off" && s.numY) under = Math.min(BAR_Y - t, digits + s.numY);
  const dx = Math.round((s.barX + (s.icon ? 0 : 50 - BAR_X)) * 100) / 100;
  const dy = s.barY;

  return {
    t,
    dx,
    dy,
    numTop,
    numLeft: s.num === "right" ? BAR_X + s.w / 2 + t + 3 : s.num === "inside" ? 2 * (BAR_X - 50) : 6.07,
    status: 39.81 + under - (BAR_Y - NUM_LINE * DEF.numSize + NUM_TOP * DEF.numSize),
    stamina: TOP + BAR_Y + s.h + t + 2.52,
    iconTop: BAR_Y + s.h / 2 - 9.37,
    iconRight: s.w + 2 * t + 5.9,
    pipW: s.stamina === "bars" ? s.pip * 2.4 : s.pip,
    pipH: s.stamina === "bars" ? s.pip * 0.6 : s.pip,
    crit: {
      x: CRIT.x + dx + s.critX,
      mid: CRIT.top + CRIT.mid + dy + s.critY,
      k: s.critSize / CRIT.size,
      fit: measured(CRIT.fit, s.critSize),
    },
    assa: {
      x: ASSA.x + dx + s.assaX,
      mid: ASSA.top + ASSA.mid + dy + s.assaY,
      k: s.assaSize / ASSA.size,
      fit: measured(CRIT.fit, s.assaSize),
    },
  };
}

export function rules(o?: HpBarStyle | null): string {
  const s = options(o);
  const L = layout(s);
  const t = s.outline;
  const out: string[] = [];

  function rule(sel: string, body: string) {
    out.push(`${sel}{${body}}`);
  }

  function side(cls: string, x: string): string {
    return `.player.${cls} ${x},.player .${cls} ${x},.${cls} .player ${x}`;
  }

  function isDefault<K extends keyof HpBarOptions>(k: K): boolean {
    return String(s[k]).toUpperCase() === String(DEF[k]).toUpperCase();
  }

  const size = !isDefault("w") || !isDefault("h");
  const box = size || t > 0;
  const V = "#UnitHealthbarValue";

  if (box) {
    rule(
      ".player .UnitHealthbarContainer",
      `width: ${px(s.w + 2 * t)};height: ${px(s.h + 2 * t)};` +
        (t > 0 ? `margin-top: ${px(BAR_Y - t)};background-color: ${s.outlineColor};` : ""),
    );
  }
  if (t > 0) {
    rule(
      side("health_critical", ".ShowCriticalState .UnitHealthbarContainer"),
      `background-color: ${s.outlineColor};`,
    );
  }
  if (s.glow > 0) {
    const sides: ReadonlyArray<readonly [string, string]> = [
      ["enemy", s.enemy],
      ["friend", s.ally],
    ];
    for (const [cls, color] of sides) {
      rule(
        side(cls, ".UnitHealthbarContainer"),
        `box-shadow: ${color}B0 0px 0px ${px(s.glow)} ${px(s.glow / 4)};`,
      );
    }
  }
  if (box || !isDefault("bg") || !isDefault("bgAlpha")) {
    rule(
      ".player #UnitHealthbarInner",
      (box ? `width: ${px(s.w)};height: ${px(s.h)};` : "") +
        (t > 0 ? `margin-top: ${px(t)};margin-left: ${px(t)};` : "") +
        (!isDefault("bg") || !isDefault("bgAlpha")
          ? `background-color: ${alpha(s.bg, s.bgAlpha)};`
          : ""),
    );
  }
  const fillStops = FILLS[s.fill];
  if (fillStops) {
    const first = fillStops[0];
    const last = fillStops[fillStops.length - 1];
    if (first && last) {
      const stops = fillStops
        .slice(1, -1)
        .map((p) => `, color-stop( ${p[0]}, ${grey(p[1])} )`)
        .join("");
      rule(
        ".player #unit_healthbar_lagging,.player #unit_healthbar_delta,.player #unit_healthbar_healing,.player #unit_healthbar_deferred",
        `background-color: gradient( linear, 0% 0%, 0% 100%, from( ${grey(first[1])} ), to( ${grey(last[1])} )${stops} );`,
      );
    }
  }

  if (!s.icon) {
    rule(".player .unit_info_panel", "visibility: collapse;");
  } else if (box || s.iconX || s.iconY) {
    rule(
      ".player .unit_info_panel",
      (box ? `margin: ${px(L.iconTop)} ${px(L.iconRight)} 0px 0px;` : "") +
        moveCss(s.iconX, s.iconY),
    );
  }

  const sideColors: ReadonlyArray<readonly [string, "enemy" | "ally"]> = [
    ["enemy", "enemy"],
    ["friend", "ally"],
  ];
  for (const [cls, key] of sideColors) {
    if (isDefault(key)) continue;
    rule(side(cls, "#unit_healthbar_lagging"), `wash-color: ${s[key]};`);
    rule(side(cls, "#unit_ult_ready_icon"), `wash-color: ${s[key]};`);
    rule(side(cls, "#StaminaContainer"), `wash-color: ${s[key]};`);
  }
  if (s.low) rule(side("health_critical", "#unit_healthbar_lagging"), `wash-color: ${s.lowColor};`);
  if (!isDefault("deltaColor")) {
    rule(
      `.player #unit_healthbar_delta,${side("enemy", "#unit_healthbar_delta")},${side("friend", "#unit_healthbar_delta")}`,
      `wash-color: ${s.deltaColor};`,
    );
  }
  if (s.deltaAll) rule(".player #unit_healthbar_delta", "opacity: 1;");

  if (s.num === "off") {
    rule(`.player ${V}`, "visibility: collapse;");
  } else {
    let n = "";
    if (!isDefault("num") || !isDefault("numSize") || (t > 0 && s.num === "above")) {
      n += `font-size: ${px(s.numSize)};margin: ${px(L.numTop)} 0px 0px ${px(L.numLeft)};`;
    }
    if (s.num === "right") n += "horizontal-align: left;text-align: left;";
    if (!isDefault("font")) n += `font-family: ${s.font};`;
    if (!isDefault("numOutline") || !isDefault("numOutlineColor")) {
      n +=
        s.numOutline > 0
          ? `text-shadow: 0px 0px 1px ${s.numOutline.toFixed(1)} ${s.numOutlineColor};`
          : "text-shadow: none;";
    }
    n += moveCss(s.numX, s.numY);
    if (n) rule(`.player ${V}`, n);
    if (!isDefault("numColor")) {
      rule(`.player ${V},${side("enemy", V)}`, `color: ${s.numColor};`);
    }
    if (s.numAlly) rule(side("friend", V), "visibility: visible;");
    if (s.hitNum) rule(side("active_damage_by_local_player", V), `color: ${s.hitNumColor};`);
  }

  if (L.dx || L.dy) rule(".player #InfoHealthContainer", moveCss(L.dx, L.dy));
  if (Math.abs(L.status - 39.81) > 0.004 || L.dx || L.dy) {
    rule(
      ".player #StatusEffects",
      (Math.abs(L.status - 39.81) > 0.004 ? `margin-top: ${px(L.status)};` : "") +
        moveCss(L.dx, L.dy),
    );
  }

  if (s.ticks !== "off") {
    const line = `width: ${px(s.tickW)};background-color: ${s.tickColor};opacity: 1;`;
    rule(
      ".player #UnitHealthbarLines",
      `visibility: visible;width: ${px(s.w)};height: ${px(s.h)};margin-top: ${px(t)};margin-left: ${px(t)};` +
        'opacity-mask: url("s2r://panorama/images/masks/no_mask_png.vtex");opacity: 1;',
    );
    rule(
      ".player #UnitHealthbarLines .line_large.line_large",
      `${line}height: 100%;vertical-align: top;`,
    );
    rule(
      ".player #UnitHealthbarLines .line_small.line_small",
      s.ticks === "all" ? `${line}height: 50%;vertical-align: bottom;` : "visibility: collapse;",
    );
  }

  if (!s.crit) {
    rule(side("health_critical", ".ShowCriticalState #CriticalIndicator"), "visibility: collapse;");
  } else {
    const k = L.crit.k;
    const cx = L.dx + s.critX + 5 * (k - 1);
    const cy = L.dy + s.critY - CRIT.mid * (k - 1);
    if (Math.abs(cx) > 0.004 || Math.abs(cy) > 0.004) {
      rule(
        ".player #CriticalIndicator",
        moveCss(Math.round(cx * 100) / 100, Math.round(cy * 100) / 100),
      );
    }
    let lab = "";
    if (k !== 1) {
      lab += `font-size: ${px(s.critSize)};padding: ${px(6 * k)} ${px(8 * k)};margin-right: ${px(10 * k)};max-width: ${px(76 * k)};`;
    }
    if (!isDefault("critColor")) lab += `color: ${s.critColor};`;
    if (!isDefault("critGlow")) lab += `text-shadow: 0px 0px 5.0 ${s.critGlow};`;
    if (lab) rule(".player #CriticalIndicator Label", lab);
  }

  if (s.assa) {
    const ak = L.assa.k;
    const ax = Math.round((L.dx + s.assaX + 5 * (ak - 1)) * 100) / 100;
    const ay = Math.round((L.dy + s.assaY - ASSA.mid * (ak - 1)) * 100) / 100;
    rule(
      side("health_assassinate", "#AssassinateIndicator"),
      "visibility: visible;" +
        (ax || ay
          ? `margin-top: ${px(ASSA.top + ay)};margin-left: ${px(ax)};margin-right: ${px(30 - ax)};`
          : ""),
    );
    let al = "";
    if (ak !== 1) {
      al += `font-size: ${px(s.assaSize)};padding: ${px(6 * ak)} ${px(8 * ak)};margin-left: ${px(2 * ak)};margin-right: ${px(12 * ak)};max-width: ${px(76 * ak)};`;
    }
    if (!isDefault("assaColor")) al += `color: ${s.assaColor};`;
    if (!isDefault("assaGlow")) al += `text-shadow: 0px 0px 4.0 ${s.assaGlow};`;
    if (al) rule(".player #AssassinateIndicator Label", al);
  }

  if (!s.fire) rule(side("has_killstreak", "#KillStreakIndicator"), "visibility: collapse;");

  if (s.stamina === "off") {
    rule(".player #StaminaContainer", "visibility: collapse;");
  } else {
    const sx = L.dx + s.staX;
    const sy = L.dy + s.staY;
    if (box || !isDefault("pip") || s.stamina === "bars" || sx || sy) {
      rule(
        ".player #StaminaContainer",
        (box || !isDefault("pip") || s.stamina === "bars"
          ? `margin-top: ${px(L.stamina)};width: ${px(s.w + 2 * t)};height: ${px(L.pipH)};`
          : "") + moveCss(sx, sy),
      );
    }
    if (!isDefault("stamina") || !isDefault("pip")) {
      rule(
        ".player .StaminaPip .StaminaPipIcon",
        `width: ${px(L.pipW)};height: ${px(L.pipH)};border-radius: ${s.stamina === "dots" ? "50%" : "0px"};`,
      );
    }
  }

  return out.length ? STYLE_MARK + out.join("") : "";
}

export function buildPak(basePak: Uint8Array, o?: HpBarStyle | null): Uint8Array {
  const base = readVpk(basePak);
  const sheet = base[SHEET];
  if (!sheet) throw new Error(`hpbars.vpk has no ${SHEET}`);
  const prefix = cssText(sheet).split(STYLE_MARK)[0] ?? "";
  const files: VpkInputFile[] = [{ path: SHEET, data: cssC(prefix + rules(o)) }];
  for (const name of ["addoninfo.txt", "modinfo.json"]) {
    const extra = base[name];
    if (extra) files.push({ path: name, data: extra });
  }
  return buildVpk(files);
}
