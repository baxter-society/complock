import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  PRESETS,
  SHEET,
  STYLE_MARK,
  buildPak,
  cssC,
  cssText,
  readVpk,
  rules,
} from "./hpbars";
import { fromHash, same, toHash, validatePakName } from "./controls";

describe("hpbars CSS & VPK builder", () => {
  it("generates empty rules for Flat ({}) and expected rules for jcStani and custom presets", () => {
    expect(rules({})).toBe("");

    const jcstani = rules(PRESETS[0]?.o);
    expect(jcstani.startsWith(STYLE_MARK)).toBe(true);
    expect(jcstani).toContain(".player .UnitHealthbarContainer{width: 69px;height: 10.5px;");
    expect(jcstani).toContain("wash-color: #0084FF;");
    expect(jcstani).toContain("#AssassinateIndicator");
    expect(jcstani).toContain("#KillStreakIndicator{visibility: collapse;}");

    const glow = rules({ glow: 6, enemy: "#FF00AA", ally: "#00FFAA" });
    expect(glow).toContain("box-shadow: #FF00AAB0 0px 0px 6px 1.5px;");
    expect(glow).toContain("box-shadow: #00FFAAB0 0px 0px 6px 1.5px;");
  });

  it("round-trips styles through URL hash with clamping and invalid token rejection", () => {
    expect(toHash(PRESETS[0]?.o ?? {})).toBe("");
    expect(toHash({})).toBe("flat");

    const parsedDefault = fromHash("");
    expect(same(parsedDefault, PRESETS[0]?.o ?? {})).toBe(true);

    const parsedFlat = fromHash("#flat");
    expect(parsedFlat).toEqual({});

    const custom = { w: 72, h: 9.5, enemy: "#FF3B6B", ticks: "all" as const, hitNum: true };
    const hash = toHash(custom);
    const roundTripped = fromHash(`#${hash}`);
    expect(same(roundTripped, custom)).toBe(true);

    const clamped = fromHash("#w=999&h=1&enemy=nothex&ticks=invalid&numOutline=4");
    expect(clamped.w).toBe(84);
    expect(clamped.h).toBe(2.5);
    expect(clamped.enemy).toBeUndefined();
    expect(clamped.ticks).toBeUndefined();
    // numOutline=4 equals DEF.numOutline so default normalization omits it
    expect(clamped.numOutline).toBeUndefined();

    expect(validatePakName("pak05_dir.vpk")).toBe(true);
    expect(validatePakName("  PAK99_DIR.VPK ")).toBe(true);
    expect(validatePakName("hpbars.vpk")).toBe(false);
    expect(validatePakName("pak5_dir.vpk")).toBe(false);
  });

  it("compiles a valid css_c payload and patches the real mirrored hpbars.vpk", () => {
    const compiled = cssC(".player .UnitHealthbarContainer{width:60px;}");
    expect(cssText(compiled)).toBe(".player .UnitHealthbarContainer{width:60px;}");

    const basePakPath = resolve(__dirname, "../../../../site/dl/game/citadel/addons/hpbars.vpk");
    const baseBytes = new Uint8Array(readFileSync(basePakPath));
    const customStyle = PRESETS.find((p) => p.id === "neon")?.o ?? { glow: 5 };
    const out = buildPak(baseBytes, customStyle);

    const dv = new DataView(out.buffer, out.byteOffset, out.byteLength);
    expect(dv.getUint32(0, true)).toBe(0x55aa1234);
    expect(dv.getUint32(4, true)).toBe(1);

    const unpacked = readVpk(out);
    const baseUnpacked = readVpk(baseBytes);
    expect(unpacked[SHEET]).toBeDefined();
    if (baseUnpacked["addoninfo.txt"]) expect(unpacked["addoninfo.txt"]).toBeDefined();
    if (baseUnpacked["modinfo.json"]) expect(unpacked["modinfo.json"]).toBeDefined();

    const patchedCss = cssText(unpacked[SHEET]!);
    expect(patchedCss.endsWith(rules(customStyle))).toBe(true);
  });
});
