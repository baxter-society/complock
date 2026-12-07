import { DEF, PRESETS, options, type HpBarOptions, type HpBarStyle } from "./hpbars";

export type PartId = "bar" | "colors" | "number" | "extras" | "critical";
export type MovePartId = "bar" | "number" | "icon" | "stamina" | "crit" | "assa";
export type ZonePart = "bar" | "empty" | "number" | "icon" | "stamina" | "crit" | "assa" | "all";
export type Side = "enemy" | "ally";

export interface PreviewState {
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

export interface RangeRow {
  type: "range";
  key: keyof HpBarOptions;
  label: string;
  min: number;
  max: number;
  step: number;
  unit?: string;
  when?: (s: HpBarOptions) => boolean;
}

export interface MoveRow {
  type: "move";
  part: MovePartId;
  label: string;
  when?: (s: HpBarOptions) => boolean;
}

export interface SegRow {
  type: "seg";
  key?: keyof HpBarOptions;
  state?: "max";
  label: string;
  options: ReadonlyArray<readonly [string | number, string]>;
  when?: (s: HpBarOptions) => boolean;
}

export interface ColorRow {
  type: "color";
  key: keyof HpBarOptions;
  label: string;
  when?: (s: HpBarOptions) => boolean;
}

export interface CheckRow {
  type: "check";
  key: keyof HpBarOptions;
  label: string;
  when?: (s: HpBarOptions) => boolean;
}

export interface NoteRow {
  type: "note";
  text: string;
}

export type ControlRowDef = RangeRow | MoveRow | SegRow | ColorRow | CheckRow | NoteRow;

export interface PartDef {
  id: PartId;
  title: string;
  note?: string;
  rows: readonly ControlRowDef[];
}

export const COLORS: readonly string[] = [
  "#FFFF00",
  "#FF9A2E",
  "#FF4545",
  "#FF3B6B",
  "#B48CFF",
  "#4D7CFF",
  "#3BE8FF",
  "#5BEF8F",
  "#FFFFFF",
  "#000000",
];

export const REST: PreviewState = {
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

export const LOW = 30;

const no =
  <K extends keyof HpBarOptions>(key: K, v: HpBarOptions[K]) =>
  (s: HpBarOptions) =>
    s[key] !== v;

export const PARTS: readonly PartDef[] = [
  {
    id: "bar",
    title: "Bar",
    rows: [
      { key: "w", type: "range", label: "Width", min: 36, max: 84, step: 0.5 },
      { key: "h", type: "range", label: "Height", min: 2.5, max: 14, step: 0.1 },
      { type: "move", part: "bar", label: "Move" },
      {
        key: "fill",
        type: "seg",
        label: "Fill",
        options: [
          ["flat", "Flat"],
          ["shaded", "Shaded"],
          ["gloss", "Gloss"],
        ],
      },
      { key: "outline", type: "range", label: "Outline", min: 0, max: 3, step: 0.25 },
      { key: "outlineColor", type: "color", label: "Outline color", when: (s) => s.outline > 0 },
      { key: "glow", type: "range", label: "Glow", min: 0, max: 10, step: 0.5 },
      {
        key: "ticks",
        type: "seg",
        label: "Health ticks",
        options: [
          ["off", "Off"],
          ["large", "Every 1000"],
          ["all", "250 and 1000"],
        ],
      },
      { key: "tickW", type: "range", label: "Tick width", min: 1, max: 3, step: 0.5, when: no("ticks", "off") },
      { key: "tickColor", type: "color", label: "Tick color", when: no("ticks", "off") },
      {
        state: "max",
        type: "seg",
        label: "Ticks shown at max health",
        options: [
          [1500, "1500"],
          [3000, "3000"],
          [6000, "6000"],
        ],
        when: no("ticks", "off"),
      },
    ],
  },
  {
    id: "colors",
    title: "Colors",
    note: "These will be overwritten if using custom UI color options in game.",
    rows: [
      { key: "enemy", type: "color", label: "Enemy" },
      { key: "ally", type: "color", label: "Ally" },
      { key: "low", type: "check", label: "Change color at low health" },
      { key: "lowColor", type: "color", label: "Low health", when: (s) => s.low },
      { key: "bg", type: "color", label: "Missing health" },
      { key: "bgAlpha", type: "range", label: "Missing health opacity", min: 0, max: 100, step: 5, unit: "%" },
    ],
  },
  {
    id: "number",
    title: "Number",
    rows: [
      {
        key: "num",
        type: "seg",
        label: "Position",
        options: [
          ["above", "Above"],
          ["inside", "Inside"],
          ["right", "Right"],
          ["off", "Off"],
        ],
      },
      { type: "move", part: "number", label: "Move", when: no("num", "off") },
      { key: "numSize", type: "range", label: "Size", min: 9, max: 24, step: 0.1, when: no("num", "off") },
      {
        key: "font",
        type: "seg",
        label: "Font",
        options: [
          ["numericOracle", "Oracle"],
          ["numericBlock", "Block"],
          ["numericSans", "Sans"],
          ["sansMono", "Mono"],
        ],
        when: no("num", "off"),
      },
      { key: "numColor", type: "color", label: "Color", when: no("num", "off") },
      { key: "numOutline", type: "range", label: "Outline", min: 0, max: 6, step: 0.5, unit: "", when: no("num", "off") },
      {
        key: "numOutlineColor",
        type: "color",
        label: "Outline color",
        when: (s) => s.num !== "off" && s.numOutline > 0,
      },
      { key: "numAlly", type: "check", label: "On allies too", when: no("num", "off") },
      { key: "hitNum", type: "check", label: "Change color while you hit", when: no("num", "off") },
      {
        key: "hitNumColor",
        type: "color",
        label: "Color while you hit",
        when: (s) => s.num !== "off" && s.hitNum,
      },
    ],
  },
  {
    id: "extras",
    title: "Stamina and icon",
    rows: [
      {
        key: "stamina",
        type: "seg",
        label: "Stamina",
        options: [
          ["dots", "Dots"],
          ["squares", "Squares"],
          ["bars", "Bars"],
          ["off", "Off"],
        ],
      },
      { key: "pip", type: "range", label: "Stamina size", min: 2.5, max: 8, step: 0.1, when: no("stamina", "off") },
      { type: "move", part: "stamina", label: "Move stamina", when: no("stamina", "off") },
      { key: "icon", type: "check", label: "Ultimate icon" },
      { type: "move", part: "icon", label: "Move icon", when: (s) => s.icon },
    ],
  },
  {
    id: "critical",
    title: "Labels",
    note: "Critical text: shows on enemies at low health when Critical health effects is on in the game's settings.",
    rows: [
      { key: "crit", type: "check", label: "Critical text" },
      { key: "critSize", type: "range", label: "Text size", min: 8, max: 20, step: 0.5, when: (s) => s.crit },
      { key: "critColor", type: "color", label: "Text color", when: (s) => s.crit },
      { key: "critGlow", type: "color", label: "Glow color", when: (s) => s.crit },
      { type: "move", part: "crit", label: "Move text", when: (s) => s.crit },
      {
        type: "note",
        text: "Assassinate text: the game's mark for Vindicta's Assassinate. These bars hide it unless it is switched on here.",
      },
      { key: "assa", type: "check", label: "Assassinate text" },
      { key: "assaSize", type: "range", label: "Text size", min: 6, max: 16, step: 0.5, when: (s) => s.assa },
      { key: "assaColor", type: "color", label: "Text color", when: (s) => s.assa },
      { key: "assaGlow", type: "color", label: "Glow color", when: (s) => s.assa },
      { type: "move", part: "assa", label: "Move text", when: (s) => s.assa },
      { type: "note", text: "On fire effect: the flame behind the bar of a hero on a kill streak." },
      { key: "fire", type: "check", label: "On fire effect" },
    ],
  },
];

export const MENU: Record<Exclude<ZonePart, "all">, PartId> = {
  bar: "bar",
  empty: "colors",
  number: "number",
  icon: "extras",
  stamina: "extras",
  crit: "critical",
  assa: "critical",
};

export const MOVE: Record<MovePartId, readonly [keyof HpBarOptions, keyof HpBarOptions]> = {
  bar: ["barX", "barY"],
  number: ["numX", "numY"],
  icon: ["iconX", "iconY"],
  stamina: ["staX", "staY"],
  crit: ["critX", "critY"],
  assa: ["assaX", "assaY"],
};

export const GRAB: Record<Exclude<ZonePart, "all">, MovePartId> = {
  bar: "bar",
  empty: "bar",
  number: "number",
  icon: "icon",
  stamina: "stamina",
  crit: "crit",
  assa: "assa",
};

export const NAMES: Record<Exclude<ZonePart, "all">, string> = {
  bar: "Bar",
  empty: "Missing health",
  number: "Number",
  icon: "Ultimate icon",
  stamina: "Stamina",
  crit: "Critical text",
  assa: "Assassinate text",
};

export const SWITCH: Partial<Record<PartId, readonly [keyof HpBarOptions, unknown, unknown]>> = {
  number: ["num", "off", "above"],
  extras: undefined,
};

export const PART_SWITCH: Partial<Record<Exclude<ZonePart, "all">, readonly [keyof HpBarOptions, unknown, unknown]>> = {
  number: ["num", "off", "above"],
  stamina: ["stamina", "off", "dots"],
  icon: ["icon", false, true],
  crit: ["crit", false, true],
};

const REACH: readonly [number, number] = [40, 30];
const REACHES: Partial<Record<MovePartId, readonly [number, number]>> = {
  crit: [60, 45],
  assa: [60, 45],
};

export function reach(part: MovePartId): readonly [number, number] {
  return REACHES[part] ?? REACH;
}

export const PART: Record<PartId, PartDef> = {
  bar: PARTS[0]!,
  colors: PARTS[1]!,
  number: PARTS[2]!,
  extras: PARTS[3]!,
  critical: PARTS[4]!,
};

export interface KeyMeta {
  min?: number;
  max?: number;
  step?: number;
  options?: ReadonlyArray<readonly [string | number, string]>;
}

export const BY_KEY: Partial<Record<keyof HpBarOptions, KeyMeta>> = {};

for (const p of PARTS) {
  for (const r of p.rows) {
    if ("key" in r && r.key) {
      BY_KEY[r.key] = {
        min: "min" in r ? r.min : undefined,
        max: "max" in r ? r.max : undefined,
        step: "step" in r ? r.step : undefined,
        options: "options" in r ? r.options : undefined,
      };
    }
    if (r.type === "move") {
      MOVE[r.part].forEach((k, idx) => {
        const lim = reach(r.part)[idx] ?? 40;
        BY_KEY[k] = { min: -lim, max: lim, step: 0.5 };
      });
    }
  }
}

export function clamp(v: number, a: number, b: number): number {
  return v < a ? a : v > b ? b : v;
}

export function eq(a: unknown, b: unknown): boolean {
  return String(a).toUpperCase() === String(b).toUpperCase();
}

export function same(a: HpBarStyle, b: HpBarStyle): boolean {
  const x = options(a);
  const y = options(b);
  for (const k of Object.keys(DEF) as Array<keyof HpBarOptions>) {
    if (!eq(x[k], y[k])) return false;
  }
  return true;
}

export function away(v: number, axis: 0 | 1): string {
  if (!v) return "0 px";
  const rounded = Math.round(Math.abs(v) * 10) / 10;
  return `${rounded} px ${axis ? (v < 0 ? "up" : "down") : v < 0 ? "left" : "right"}`;
}

export function moveText(s: HpBarOptions, part: MovePartId): string {
  const keys = MOVE[part];
  const x = Number(s[keys[0]]);
  const y = Number(s[keys[1]]);
  return [x ? away(x, 0) : "", y ? away(y, 1) : ""].filter(Boolean).join(", ") || "In place";
}

export function moved(s: HpBarOptions, part: MovePartId): boolean {
  const keys = MOVE[part];
  return Number(s[keys[0]]) !== 0 || Number(s[keys[1]]) !== 0;
}

export function isPartOff(s: HpBarOptions, part: PartId): boolean {
  const sw = SWITCH[part];
  return !!sw && s[sw[0]] === sw[1];
}

export const START_STYLE: HpBarStyle = PRESETS[0]?.o ?? {};

export function toHash(o: HpBarStyle): string {
  if (same(o, START_STYLE)) return "";
  const parts: string[] = [];
  for (const [k, v] of Object.entries(o)) {
    if (v !== undefined) parts.push(`${k}=${encodeURIComponent(String(v))}`);
  }
  return parts.join("&") || "flat";
}

export function fromHash(hashStr: string): HpBarStyle {
  const cleaned = hashStr.replace(/^#/, "");
  if (!cleaned) return { ...START_STYLE };
  const out: Record<string, unknown> = {};
  for (const pair of cleaned.split("&")) {
    const i = pair.indexOf("=");
    if (i <= 0) continue;
    const k = pair.slice(0, i) as keyof HpBarOptions;
    let v: string;
    try {
      v = decodeURIComponent(pair.slice(i + 1));
    } catch {
      continue;
    }
    const c = BY_KEY[k];
    if (!c || !Object.prototype.hasOwnProperty.call(DEF, k)) continue;
    const defVal = DEF[k];
    if (typeof defVal === "number") {
      if (v === "" || !Number.isFinite(Number(v))) continue;
      const num = Number(v);
      out[k] = c.min !== undefined && c.max !== undefined ? Math.min(c.max, Math.max(c.min, num)) : num;
    } else if (typeof defVal === "boolean") {
      out[k] = v === "true";
    } else if (typeof defVal === "string" && defVal.startsWith("#")) {
      if (/^#[0-9a-f]{6}$/i.test(v)) out[k] = v.toUpperCase();
    } else if (c.options?.some((op) => op[0] === v)) {
      out[k] = v;
    }
  }
  const typed = out as HpBarStyle;
  for (const k of Object.keys(typed) as Array<keyof HpBarOptions>) {
    if (eq(typed[k], DEF[k])) delete typed[k];
  }
  return typed;
}

export function validatePakName(raw: string): boolean {
  return /^pak\d{2}_dir\.vpk$/.test(raw.trim().toLowerCase());
}
