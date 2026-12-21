#!/usr/bin/env node
/**
 * Verify byte-for-byte parity between files produced by this repository
 * (HP Bar Builder, Hitsound Builder, extracted assets, data/, and staged _site/)
 * and the original deadlockconfig.com files.
 */

import crypto from "node:crypto";
import { once } from "node:events";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import vm from "node:vm";
import zlib from "node:zlib";

export const LIVE_ORIGIN = "https://deadlockconfig.com";
const USER_AGENT = "baxter-society-shiv-mirror/1.0";
export const PINNED_PUBLIC_KEY_B64 = "H39tHmpMMh5GnB4Kg0EgEs2BAKlSdC2yOrdskMBzTsU=";
const ED25519_SPKI_PREFIX = Buffer.from("302a300506032b6570032100", "hex");
const PACK_FEED_PATH = "/docs/pack/pack-data.json";
const PACK_SIG_PATH = "/docs/pack/pack-data.json.sig";
const PACK_PUBKEY_PATH = "/docs/pack/public-key.txt";
const RATE = 44100;
const VALID_GROUPS = ["hpbars", "hitsound", "data", "paks", "enhanced", "site"];
const LARGE_PIECE_BYTES = 20 * 1024 * 1024;
const VPK_MAGIC_U32 = 0x55aa1234;
const EXPECTED_HUD_ENHANCED_PATHS = [
  "panorama/scripts/clean_minimap.vjs_c",
  "panorama/scripts/hudpp_menu.vjs_c",
  "panorama/scripts/hudpp_settings.vjs_c",
  "panorama/styles/clean_minimap.vcss_c",
  "panorama/styles/hud_minimap.vcss_c",
  "panorama/styles/hudpp_oldbars.vcss_c",
  "panorama/styles/hudpp_rate.vcss_c",
  "panorama/styles/unit_status_icons.vcss_c",
];

const PACK_DATA_RE = /<script\b[^>]*\bid=["']pack-data["'][^>]*>([\s\S]*?)<\/script>/i;
const HITSOUND_SCRIPT_RE =
  /<script\b[^>]*\bsrc=["'](https:\/\/cdnjs\.cloudflare\.com\/ajax\/libs\/lamejs\/[^"']+)["'][^>]*>\s*<\/script>\s*<script>([\s\S]*?)<\/script>/i;
const CF_EMAIL_ANCHOR_RE =
  /<a\b[^>]*\bhref=["']\/cdn-cgi\/l\/email-protection#([0-9a-fA-F]+)["'][^>]*>[\s\S]*?<\/a>/gi;
const CF_EMAIL_SPAN_RE =
  /<span\b[^>]*\bdata-cfemail=["']([0-9a-fA-F]+)["'][^>]*>[\s\S]*?<\/span>/gi;
const CF_EMAIL_SCRIPT_RE =
  /<script\b[^>]*\bsrc=["']\/cdn-cgi\/scripts\/[^"']*["'][^>]*>\s*<\/script>/gi;
const CF_BEACON_SCRIPT_RE =
  /<script\b[^>]*\bsrc=["']https?:\/\/static\.cloudflareinsights\.com\/[^"']*["'][^>]*>\s*<\/script>\s*/gi;

const tsModuleCache = new Map();

export function toBuf(u8) {
  if (Buffer.isBuffer(u8)) return u8;
  return Buffer.from(u8.buffer, u8.byteOffset, u8.byteLength);
}

export function sha256(data) {
  return crypto.createHash("sha256").update(toBuf(data)).digest("hex");
}

export function verifyPackSignature(packBuf, sigText, pubKeyB64 = PINNED_PUBLIC_KEY_B64) {
  const pubRaw = Buffer.from(String(pubKeyB64).trim(), "base64");
  const sigRaw = Buffer.from(String(sigText).trim(), "base64");
  if (pubRaw.length !== 32 || sigRaw.length !== 64) {
    return false;
  }
  try {
    const spki = Buffer.concat([ED25519_SPKI_PREFIX, pubRaw]);
    const keyObj = crypto.createPublicKey({ key: spki, format: "der", type: "spki" });
    return crypto.verify(null, toBuf(packBuf), keyObj, sigRaw);
  } catch {
    return false;
  }
}

export function firstDiffOffset(a, b) {
  const bufA = toBuf(a);
  const bufB = toBuf(b);
  const minLen = Math.min(bufA.length, bufB.length);
  for (let i = 0; i < minLen; i += 1) {
    if (bufA[i] !== bufB[i]) return i;
  }
  return bufA.length === bufB.length ? null : minLen;
}

function deepEqual(a, b) {
  if (Object.is(a, b)) return true;
  if (typeof a !== typeof b || a === null || b === null) return false;
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
    for (let i = 0; i < a.length; i += 1) {
      if (!deepEqual(a[i], b[i])) return false;
    }
    return true;
  }
  if (typeof a === "object") {
    const keysA = Object.keys(a).sort();
    const keysB = Object.keys(b).sort();
    if (!deepEqual(keysA, keysB)) return false;
    for (const k of keysA) {
      if (!deepEqual(a[k], b[k])) return false;
    }
    return true;
  }
  return false;
}

function slugifyPresetName(name) {
  return String(name)
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

function htmlEscape(str, quote = false) {
  let out = str.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  if (quote) out = out.replace(/"/g, "&quot;").replace(/'/g, "&#x27;");
  return out;
}

function decodeCfEmail(hexStr) {
  const key = Number.parseInt(hexStr.slice(0, 2), 16);
  const bytes = [];
  for (let i = 2; i < hexStr.length; i += 2) {
    bytes.push(Number.parseInt(hexStr.slice(i, i + 2), 16) ^ key);
  }
  return Buffer.from(bytes).toString("utf8");
}

function normalizeHtml(htmlText) {
  return htmlText
    .replace(CF_EMAIL_ANCHOR_RE, (_, hex) => {
      const email = htmlEscape(decodeCfEmail(hex), true);
      return `<a href="mailto:${email}">${email}</a>`;
    })
    .replace(CF_EMAIL_SPAN_RE, (_, hex) => htmlEscape(decodeCfEmail(hex), false))
    .replace(CF_EMAIL_SCRIPT_RE, "")
    .replace(CF_BEACON_SCRIPT_RE, "");
}

function requireWebDep(repoDir, relPath) {
  const fullPath = path.join(repoDir, "web", "node_modules", relPath);
  if (!fs.existsSync(fullPath)) {
    throw new Error(
      `Missing web dependency at ${fullPath}. Run "cd web && npm ci" before running parity checks.`,
    );
  }
  return fullPath;
}

async function loadEsbuild(repoDir) {
  const esbuildPath = requireWebDep(repoDir, "esbuild/lib/main.js");
  const mod = await import(pathToFileURL(esbuildPath).href);
  return mod.default ?? mod;
}

async function loadLocalLamejs(repoDir) {
  const lamePath = requireWebDep(repoDir, "@breezystack/lamejs/dist/lamejs.js");
  return import(pathToFileURL(lamePath).href);
}

export async function loadTsModule(repoDir, absPath) {
  const key = `${path.resolve(repoDir)}::${path.resolve(absPath)}`;
  if (tsModuleCache.has(key)) return tsModuleCache.get(key);
  const esbuild = await loadEsbuild(repoDir);
  const result = await esbuild.build({
    entryPoints: [absPath],
    bundle: true,
    format: "esm",
    platform: "node",
    write: false,
    define: {
      "import.meta.env.BASE_URL": '"/"',
    },
  });
  const code = result.outputFiles[0].text;
  const dataUrl = `data:text/javascript;base64,${Buffer.from(code, "utf8").toString("base64")}`;
  const mod = await import(dataUrl);
  tsModuleCache.set(key, mod);
  return mod;
}

async function fetchText(url) {
  const resp = await fetch(url, {
    headers: { "User-Agent": USER_AGENT },
  });
  if (!resp.ok) {
    throw new Error(`HTTP ${resp.status} fetching ${url}`);
  }
  return resp.text();
}

async function fetchBytes(url) {
  const resp = await fetch(url, {
    headers: { "User-Agent": USER_AGENT },
  });
  if (!resp.ok) {
    throw new Error(`HTTP ${resp.status} fetching ${url}`);
  }
  return Buffer.from(await resp.arrayBuffer());
}

/**
 * Parse VPK v1 or v2 (single-archive or embedded-preload) into entries map.
 */
export function readVpk(rawBytes) {
  const buf = toBuf(rawBytes);
  if (buf.length < 12) throw new Error("VPK buffer too short");
  const magic = buf.readUInt32LE(0);
  if (magic !== 0x55aa1234) {
    throw new Error(`Invalid VPK magic: 0x${magic.toString(16)}`);
  }
  const version = buf.readUInt32LE(4);
  if (version !== 1 && version !== 2) {
    throw new Error(`Unsupported VPK version: ${version}`);
  }
  const headerSize = version === 2 ? 28 : 12;
  if (buf.length < headerSize) throw new Error("Truncated VPK header");
  const treeSize = buf.readUInt32LE(8);
  const dataStart = headerSize + treeSize;
  let pos = headerSize;

  function readStr() {
    const end = buf.indexOf(0, pos);
    if (end < 0) throw new Error("Unterminated VPK directory string");
    const s = buf.toString("utf8", pos, end);
    pos = end + 1;
    return s;
  }

  const entries = new Map();
  while (true) {
    const ext = readStr();
    if (!ext) break;
    while (true) {
      const dir = readStr();
      if (!dir) break;
      while (true) {
        const name = readStr();
        if (!name) break;
        if (pos + 18 > buf.length) throw new Error("Truncated VPK entry");
        const crc = buf.readUInt32LE(pos);
        const preload = buf.readUInt16LE(pos + 4);
        const archive = buf.readUInt16LE(pos + 6);
        const offset = buf.readUInt32LE(pos + 8);
        const size = buf.readUInt32LE(pos + 12);
        const terminator = buf.readUInt16LE(pos + 16);
        pos += 18;
        if (terminator !== 0xffff) {
          throw new Error(`Unexpected VPK entry terminator 0x${terminator.toString(16)}`);
        }
        if (archive !== 0x7fff && size > 0) {
          throw new Error(`VPK entry ${dir}/${name}.${ext} references external archive ${archive}`);
        }
        const preloadBytes = buf.subarray(pos, pos + preload);
        pos += preload;
        const bodyBytes = size > 0 ? buf.subarray(dataStart + offset, dataStart + offset + size) : Buffer.alloc(0);
        const data = preload > 0 ? Buffer.concat([preloadBytes, bodyBytes]) : Buffer.from(bodyBytes);
        const entryPath = (dir === " " ? "" : `${dir}/`) + `${name}.${ext}`;
        entries.set(entryPath, { crc, size: data.length, data });
      }
    }
  }
  return { version, entries };
}

/**
 * Decode compiled Panorama `.vcss_c` DATA block stylesheet text.
 */
export function extractVcssText(rawBytes) {
  const buf = toBuf(rawBytes);
  const blockTableBase = 8 + buf.readUInt32LE(8);
  const blockCount = buf.readUInt32LE(12);
  for (let i = 0; i < blockCount; i += 1) {
    const o = blockTableBase + i * 12;
    const tag = buf.toString("ascii", o, o + 4);
    if (tag !== "DATA") continue;
    const start = o + 4 + buf.readUInt32LE(o + 4);
    const len = buf.readUInt32LE(o + 8);
    const d = buf.subarray(start, start + len);
    const depCount = d.readUInt16LE(4);
    let cursor = 6;
    for (let k = 0; k < depCount; k += 1) {
      while (cursor < d.length && d[cursor] !== 0) cursor += 1;
      cursor += 9;
    }
    return d.subarray(cursor).toString("utf8");
  }
  throw new Error("Missing DATA block in compiled .vcss_c resource");
}

function firstTextDiff(origText, ourText) {
  const minLen = Math.min(origText.length, ourText.length);
  for (let i = 0; i < minLen; i += 1) {
    if (origText[i] !== ourText[i]) {
      return {
        index: i,
        origSnippet: origText.slice(Math.max(0, i - 30), i + 60),
        ourSnippet: ourText.slice(Math.max(0, i - 30), i + 60),
      };
    }
  }
  if (origText.length === ourText.length) return null;
  return {
    index: minLen,
    origSnippet: origText.slice(Math.max(0, minLen - 30), minLen + 60),
    ourSnippet: ourText.slice(Math.max(0, minLen - 30), minLen + 60),
  };
}

/**
 * Compare two VPK archives entry-by-entry and byte-by-byte.
 */
export function diffVpk(origBytes, ourBytes) {
  const origBuf = toBuf(origBytes);
  const ourBuf = toBuf(ourBytes);
  const firstDiffByte = firstDiffOffset(origBuf, ourBuf);
  const identical = firstDiffByte === null;

  const result = {
    identical,
    origSize: origBuf.length,
    ourSize: ourBuf.length,
    origSha256: sha256(origBuf),
    ourSha256: sha256(ourBuf),
    firstDiffByte,
    missingInOurs: [],
    extraInOurs: [],
    modifiedEntries: [],
  };
  if (identical) return result;

  const origVpk = readVpk(origBuf);
  const ourVpk = readVpk(ourBuf);

  for (const key of origVpk.entries.keys()) {
    if (!ourVpk.entries.has(key)) result.missingInOurs.push(key);
  }
  for (const key of ourVpk.entries.keys()) {
    if (!origVpk.entries.has(key)) result.extraInOurs.push(key);
  }
  for (const [entryPath, origEntry] of origVpk.entries.entries()) {
    const ourEntry = ourVpk.entries.get(entryPath);
    if (!ourEntry) continue;
    const entryDiff = firstDiffOffset(origEntry.data, ourEntry.data);
    if (entryDiff !== null) {
      const mod = {
        path: entryPath,
        origSize: origEntry.size,
        ourSize: ourEntry.size,
        origSha256: sha256(origEntry.data),
        ourSha256: sha256(ourEntry.data),
        firstDiffByte: entryDiff,
      };
      if (entryPath.endsWith(".vcss_c")) {
        try {
          const cssDiff = firstTextDiff(extractVcssText(origEntry.data), extractVcssText(ourEntry.data));
          if (cssDiff) mod.cssDiff = cssDiff;
        } catch {
          // Ignore CSS decode failure when reporting raw binary diff
        }
      }
      result.modifiedEntries.push(mod);
    }
  }
  return result;
}

function makeCheck(name, ok, detail = "", diagnostics = undefined) {
  const item = { name, ok };
  if (detail) item.detail = detail;
  if (diagnostics !== undefined) item.diagnostics = diagnostics;
  return item;
}

function summarizeGroup(name, checks, meta = {}) {
  const passed = checks.filter((c) => c.ok).length;
  const failed = checks.length - passed;
  return {
    name,
    ok: failed === 0,
    passed,
    failed,
    total: checks.length,
    ...meta,
    checks,
  };
}

/**
 * Check HP Bar Builder parity against original deadlockconfig.com /docs/hpbars/.
 */
export async function checkHpBars({ repoDir, live = false }) {
  const checks = [];
  const hpbarsJsSrc = live
    ? await fetchText(`${LIVE_ORIGIN}/docs/hpbars/hpbars.js`)
    : fs.readFileSync(path.join(repoDir, "site/docs/hpbars/hpbars.js"), "utf8");
  const basePakBytes = live
    ? await fetchBytes(`${LIVE_ORIGIN}/dl/game/citadel/addons/hpbars.vpk`)
    : fs.readFileSync(path.join(repoDir, "site/dl/game/citadel/addons/hpbars.vpk"));
  const sceneJsSrc = live
    ? await fetchText(`${LIVE_ORIGIN}/docs/hpbars/scene.js`)
    : fs.readFileSync(path.join(repoDir, "site/docs/hpbars/scene.js"), "utf8");

  const hpModule = { exports: {} };
  const hpSandbox = vm.createContext({
    module: hpModule,
    exports: hpModule.exports,
    atob,
    btoa,
    TextEncoder,
    TextDecoder,
    Uint8Array,
    Uint32Array,
    ArrayBuffer,
    DataView,
    Math,
    Array,
    Object,
    String,
    Number,
    Error,
  });
  vm.runInContext(hpbarsJsSrc, hpSandbox);
  const origHp = hpModule.exports;
  const ourHp = await loadTsModule(repoDir, path.join(repoDir, "web/src/hpbars/lib/hpbars.ts"));

  checks.push(
    makeCheck(
      "DEF defaults match",
      deepEqual(origHp.DEF, ourHp.DEF),
      deepEqual(origHp.DEF, ourHp.DEF) ? "" : "DEF options object differs",
    ),
  );
  checks.push(
    makeCheck(
      "PRESETS definitions match",
      deepEqual(origHp.PRESETS, ourHp.PRESETS),
      deepEqual(origHp.PRESETS, ourHp.PRESETS) ? "" : "PRESETS array differs",
    ),
  );

  // Scene JSON parity (ignoring intentional dir rewrite "scene/" -> "/hpbars/scene/")
  const sceneCtx = vm.createContext({});
  vm.runInContext(sceneJsSrc, sceneCtx);
  const ourScene = JSON.parse(
    fs.readFileSync(path.join(repoDir, "web/src/hpbars/lib/scene.json"), "utf8"),
  );
  const origSceneNormalized = { ...sceneCtx.HpScene, dir: "/hpbars/scene/" };
  const sceneMatches =
    sceneCtx.HpScene?.dir === "scene/" &&
    ourScene.dir === "/hpbars/scene/" &&
    deepEqual(origSceneNormalized, ourScene);
  checks.push(
    makeCheck(
      "scene.json matches HpScene (with dir=/hpbars/scene/)",
      sceneMatches,
      sceneMatches ? "" : "scene.json differs from original HpScene",
    ),
  );

  const testCases = [
    ...origHp.PRESETS.map((p) => ({ label: `preset:${p.id}`, style: p.o })),
    {
      label: "custom:all-off",
      style: { icon: false, num: "off", crit: false, assa: false, fire: false, stamina: "off" },
    },
    {
      label: "custom:inside-shaded-glow",
      style: {
        w: 72,
        h: 10.5,
        fill: "shaded",
        outline: 2.5,
        outlineColor: "#112233",
        glow: 6,
        enemy: "#FF00AA",
        ally: "#00FFAA",
        bg: "#101010",
        bgAlpha: 45,
        num: "inside",
        numSize: 13,
        numAlly: true,
        numOutline: 0,
        deltaColor: "#00EEFF",
        deltaAll: true,
        ticks: "all",
        tickW: 2,
        tickColor: "#FFFFFF",
      },
    },
    {
      label: "custom:right-gloss-assa-crit",
      style: {
        fill: "gloss",
        num: "right",
        numColor: "#AAFF00",
        numOutline: 2.5,
        numOutlineColor: "#220011",
        font: "sansMono",
        hitNum: true,
        hitNumColor: "#FFEE00",
        low: true,
        lowColor: "#FF1144",
        crit: true,
        critSize: 18,
        critColor: "#00FFFF",
        critGlow: "#0033FF",
        assa: true,
        assaSize: 11,
        assaColor: "#FF8800",
        assaGlow: "#441100",
      },
    },
    {
      label: "custom:offsets-and-stamina",
      style: {
        stamina: "bars",
        pip: 6.2,
        barX: -3.5,
        barY: 2.25,
        numX: 4.1,
        numY: -2.5,
        iconX: -1.5,
        iconY: 1.5,
        staX: 2,
        staY: -1,
        critX: 12,
        critY: -6,
        assaX: -8,
        assaY: 4,
      },
    },
  ];

  const baseU8 = new Uint8Array(basePakBytes);
  for (const tc of testCases) {
    const origOut = toBuf(origHp.buildPak(baseU8, tc.style));
    const ourOut = toBuf(ourHp.buildPak(baseU8, tc.style));
    const diff = diffVpk(origOut, ourOut);
    checks.push(
      makeCheck(
        `buildPak(${tc.label})`,
        diff.identical,
        diff.identical
          ? `${origOut.length} bytes (${diff.origSha256.slice(0, 12)})`
          : `mismatch: orig=${diff.origSize}B (${diff.origSha256.slice(0, 12)}), ours=${diff.ourSize}B (${diff.ourSha256.slice(0, 12)}), firstDiffByte=${diff.firstDiffByte}`,
        diff.identical ? undefined : diff,
      ),
    );
  }

  return summarizeGroup("hpbars", checks);
}

function makeMonoWav16(samplesInt16, rate = RATE) {
  const buf = Buffer.alloc(44 + samplesInt16.length * 2);
  buf.write("RIFF", 0, "ascii");
  buf.writeUInt32LE(36 + samplesInt16.length * 2, 4);
  buf.write("WAVE", 8, "ascii");
  buf.write("fmt ", 12, "ascii");
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(rate, 24);
  buf.writeUInt32LE(rate * 2, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write("data", 36, "ascii");
  buf.writeUInt32LE(samplesInt16.length * 2, 40);
  for (let i = 0; i < samplesInt16.length; i += 1) {
    buf.writeInt16LE(samplesInt16[i], 44 + i * 2);
  }
  return buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
}

function diagnoseHitsoundMismatch({
  origHs,
  ourVpk,
  ourTpl,
  bodySamples,
  bodySet,
  headSamples,
  headSet,
  origPak,
  ourPak,
}) {
  const stages = {};
  const cmp = (label, a, b) => {
    const bufA = toBuf(a);
    const bufB = toBuf(b);
    const diff = firstDiffOffset(bufA, bufB);
    stages[label] = {
      identical: diff === null,
      origSize: bufA.length,
      ourSize: bufB.length,
      firstDiffByte: diff,
      origSha256: sha256(bufA).slice(0, 16),
      ourSha256: sha256(bufB).slice(0, 16),
    };
  };

  const origBodyRawMp3 = origHs.HS.encodeMp3(bodySamples);
  const ourBodyRawMp3 = ourVpk.encodeMp3(bodySamples);
  cmp("body.encodeMp3", origBodyRawMp3, ourBodyRawMp3);

  const origHeadRawMp3 = origHs.HS.encodeMp3(headSamples);
  const ourHeadRawMp3 = ourVpk.encodeMp3(headSamples);
  cmp("head.encodeMp3", origHeadRawMp3, ourHeadRawMp3);

  const origBodyScan = origHs.HS.scanMp3(origBodyRawMp3);
  const ourBodyScan = ourVpk.scanMp3(ourBodyRawMp3);
  const origHeadScan = origHs.HS.scanMp3(origHeadRawMp3);
  const ourHeadScan = ourVpk.scanMp3(ourHeadRawMp3);

  const origBodyInfo = origHs.HS.withInfoTag(origBodyScan, bodySamples.length);
  const ourBodyInfo = ourVpk.withInfoTag(ourBodyScan, bodySamples.length);
  cmp("body.withInfoTag", origBodyInfo.audio, ourBodyInfo.audio);

  const origHeadInfo = origHs.HS.withInfoTag(origHeadScan, headSamples.length);
  const ourHeadInfo = ourVpk.withInfoTag(ourHeadScan, headSamples.length);
  cmp("head.withInfoTag", origHeadInfo.audio, ourHeadInfo.audio);

  cmp("body.buildVsnd", origPak.body.vsnd, ourVpk.buildVsnd(ourBodyInfo, ourTpl.vsnd));
  cmp("head.buildVsnd", origPak.head.vsnd, ourVpk.buildVsnd(ourHeadInfo, ourTpl.vsnd));

  const origEv = origHs.HS.buildEvents(
    { ...bodySet, duration: origPak.body.duration },
    { ...headSet, duration: origPak.head.duration },
  );
  const ourEv = ourVpk.buildEvents(
    { ...bodySet, duration: ourPak.bodyDuration },
    { ...headSet, duration: ourPak.headDuration },
    ourTpl.events,
  );
  cmp("buildEvents", origEv, ourEv);

  return {
    stages,
    vpkDiff: diffVpk(origPak.vpk, ourPak.vpk),
  };
}

/**
 * Check Hitsound Builder & extracted hitsound assets parity against deadlockconfig.com /docs/hitsound/.
 */
export async function checkHitsound({ repoDir, live = false }) {
  const checks = [];
  const hsHtml = live
    ? await fetchText(`${LIVE_ORIGIN}/docs/hitsound/`)
    : fs.readFileSync(path.join(repoDir, "site/docs/hitsound/index.html"), "utf8");

  const scriptMatch = hsHtml.match(HITSOUND_SCRIPT_RE);
  if (!scriptMatch) {
    throw new Error("Could not locate lamejs script tag + inline hitsound script in hitsound/index.html");
  }
  const lameCdnUrl = scriptMatch[1];
  const fullScript = scriptMatch[2];
  const cutIdx = fullScript.indexOf("const lib = [");
  if (cutIdx < 0) {
    throw new Error("Could not locate 'const lib = [' boundary in hitsound inline script");
  }
  const coreScript = fullScript.slice(0, cutIdx);

  const localLame = await loadLocalLamejs(repoDir);
  let origLame = localLame;

  if (live) {
    const lameCode = await fetchText(lameCdnUrl);
    const lameCtx = vm.createContext({
      window: {},
      self: {},
      Uint8Array,
      Int8Array,
      Int16Array,
      Int32Array,
      Float32Array,
      Float64Array,
      ArrayBuffer,
      DataView,
      Math,
      Array,
      Object,
      Error,
      Number,
      String,
      console,
    });
    lameCtx.globalThis = lameCtx;
    vm.runInContext(lameCode, lameCtx);
    origLame = lameCtx.lamejs;

    // Sanity check: upstream lamejs 1.2.1 vs local @breezystack/lamejs 1.2.7
    const testPcm = new Int16Array(4410);
    for (let i = 0; i < testPcm.length; i += 1) {
      testPcm[i] = Math.trunc(Math.sin(i * 0.2) * 20000);
    }
    const encWith = (Lame) => {
      const enc = new Lame.Mp3Encoder(1, RATE, 128);
      const chunks = [];
      for (let i = 0; i < testPcm.length; i += 1152) {
        const out = enc.encodeBuffer(testPcm.subarray(i, i + 1152));
        if (out.length) chunks.push(toBuf(out));
      }
      const tail = enc.flush();
      if (tail.length) chunks.push(toBuf(tail));
      return Buffer.concat(chunks);
    };
    const cdnMp3 = encWith(origLame);
    const npmMp3 = encWith(localLame);
    const lameDiff = firstDiffOffset(cdnMp3, npmMp3);
    checks.push(
      makeCheck(
        `lamejs CDN (${lameCdnUrl}) matches local @breezystack/lamejs`,
        lameDiff === null,
        lameDiff === null
          ? `${cdnMp3.length} bytes`
          : `diverges at byte ${lameDiff}`,
      ),
    );
  }

  const hsCtx = vm.createContext({
    window: {},
    lamejs: origLame,
    atob,
    btoa,
    TextEncoder,
    TextDecoder,
    Uint8Array,
    Int16Array,
    Float32Array,
    Uint32Array,
    ArrayBuffer,
    DataView,
    Map,
    Math,
    Date,
    Error,
    Number,
    String,
    Array,
    Object,
  });
  vm.runInContext(
    `${coreScript}
window._TPL = TPL;
window._BUNDLED = BUNDLED;
window._synth = synth;
window._soundStart = soundStart;
window._parseWav = parseWav;
window._toMono44k = toMono44k;`,
    hsCtx,
  );
  const origHs = hsCtx.window;

  const ourAudio = await loadTsModule(repoDir, path.join(repoDir, "web/src/lib/audio.ts"));
  const ourVpk = await loadTsModule(repoDir, path.join(repoDir, "web/src/lib/vpk.ts"));
  const ourTpl = JSON.parse(
    fs.readFileSync(path.join(repoDir, "data/hitsound/templates.json"), "utf8"),
  );
  const ourPresetsManifest = JSON.parse(
    fs.readFileSync(path.join(repoDir, "data/hitsound/presets.json"), "utf8"),
  );

  // 1. templates.json parity
  const tplMatch = deepEqual(origHs._TPL, ourTpl);
  checks.push(
    makeCheck(
      "data/hitsound/templates.json matches TPL",
      tplMatch,
      tplMatch ? "" : "templates.json differs from original TPL",
    ),
  );

  // 2. presets.json + presets/*.pcm parity
  const bundled = origHs._BUNDLED;
  const presetsDir = path.join(repoDir, "data/hitsound/presets");
  const expectedManifest = [];
  let presetsOk = Array.isArray(ourPresetsManifest) && bundled.length === ourPresetsManifest.length;
  let presetErr = "";

  for (let i = 0; i < bundled.length; i += 1) {
    const item = bundled[i];
    const slug = slugifyPresetName(item.name);
    const origPcm = Buffer.from(item.pcm16, "base64");
    const pcmPath = path.join(presetsDir, `${slug}.pcm`);
    if (!fs.existsSync(pcmPath)) {
      presetsOk = false;
      presetErr = `Missing ${pcmPath}`;
      break;
    }
    const ourPcm = fs.readFileSync(pcmPath);
    const diff = firstDiffOffset(origPcm, ourPcm);
    if (diff !== null) {
      presetsOk = false;
      presetErr = `PCM mismatch for ${slug}.pcm at byte ${diff}`;
      break;
    }
    expectedManifest.push({
      id: slug,
      name: String(item.name),
      file: `/hitsound/presets/${slug}.pcm`,
      bytes: origPcm.length,
      durationMs: Math.round((origPcm.length / 2 / RATE) * 1000),
      sha256: sha256(origPcm),
    });
  }
  if (presetsOk && !deepEqual(expectedManifest, ourPresetsManifest)) {
    presetsOk = false;
    presetErr = "data/hitsound/presets.json metadata differs from BUNDLED";
  }
  checks.push(
    makeCheck(
      `data/hitsound/presets.json & ${bundled.length} *.pcm files match BUNDLED`,
      presetsOk,
      presetsOk ? `${bundled.length} presets verified` : presetErr,
    ),
  );

  // 3. Audio synthesis & processing functions parity
  for (const kind of ["tick", "ping"]) {
    const a = origHs._synth(kind);
    const b = ourAudio.synth(kind);
    const diff = firstDiffOffset(new Uint8Array(a.buffer), new Uint8Array(b.buffer));
    checks.push(
      makeCheck(
        `synth("${kind}") Float32Array matches`,
        diff === null,
        diff === null ? `${a.length} samples` : `differs at byte ${diff}`,
      ),
    );
    const startA = origHs._soundStart(a);
    const startB = ourAudio.soundStart(b);
    checks.push(
      makeCheck(
        `soundStart(${kind}) matches`,
        startA === startB,
        `orig=${startA}, ours=${startB}`,
      ),
    );

    const endMs = (a.length / RATE) * 1000;
    const startMs = (startA / RATE) * 1000;
    const trimA = origHs.HS.processSamples(a, { startMs, endMs });
    const trimB = ourAudio.processSamples(b, startMs, endMs);
    const trimDiff = firstDiffOffset(new Uint8Array(trimA.buffer), new Uint8Array(trimB.buffer));
    checks.push(
      makeCheck(
        `processSamples(${kind}, default trim) matches`,
        trimDiff === null,
        trimDiff === null ? `${trimA.length} samples` : `differs at byte ${trimDiff}`,
      ),
    );

    const midA = origHs.HS.processSamples(a, { startMs: 5, endMs: 45 });
    const midB = ourAudio.processSamples(b, 5, 45);
    const midDiff = firstDiffOffset(new Uint8Array(midA.buffer), new Uint8Array(midB.buffer));
    checks.push(
      makeCheck(
        `processSamples(${kind}, mid-cut 5..45ms) matches`,
        midDiff === null,
        midDiff === null ? `${midA.length} samples` : `differs at byte ${midDiff}`,
      ),
    );
  }

  // Synthetic 16-bit mono WAV parseWav parity
  const wavPcm = new Int16Array(600);
  for (let i = 0; i < wavPcm.length; i += 1) {
    wavPcm[i] = Math.trunc(Math.sin(i * 0.15) * 18000);
  }
  const wavBuf = makeMonoWav16(wavPcm, RATE);
  const origWav = origHs._parseWav(wavBuf);
  const ourWav = ourAudio.parseWav(wavBuf);
  const wavDiff =
    origWav && ourWav
      ? firstDiffOffset(new Uint8Array(origWav.channels[0].buffer), new Uint8Array(ourWav.channels[0].buffer))
      : 0;
  checks.push(
    makeCheck(
      "parseWav (16-bit mono PCM) matches",
      wavDiff === null && origWav?.rate === ourWav?.rate,
      wavDiff === null ? `${wavPcm.length} samples @ ${RATE}Hz` : `differs at byte ${wavDiff}`,
    ),
  );

  // 4. buildPak parity test cases
  const tickRawOrig = origHs._synth("tick");
  const pingRawOrig = origHs._synth("ping");
  const tickRawOurs = ourAudio.synth("tick");
  const pingRawOurs = ourAudio.synth("ping");

  const trimDefaultOrig = (raw) =>
    origHs.HS.processSamples(raw, {
      startMs: (origHs._soundStart(raw) / RATE) * 1000,
      endMs: (raw.length / RATE) * 1000,
    });
  const trimDefaultOurs = (raw) =>
    ourAudio.processSamples(raw, (ourAudio.soundStart(raw) / RATE) * 1000, (raw.length / RATE) * 1000);

  const pakCases = [
    {
      label: "builtin:tick+ping(0dB,1x)",
      origBody: trimDefaultOrig(tickRawOrig),
      ourBody: trimDefaultOurs(tickRawOurs),
      bodySet: { db: 0, pitch: 1 },
      origHead: trimDefaultOrig(pingRawOrig),
      ourHead: trimDefaultOurs(pingRawOurs),
      headSet: { db: 0, pitch: 1 },
    },
    {
      label: "builtin:tick+ping(-2.5dB/0.85x,+3.5dB/1.25x)",
      origBody: trimDefaultOrig(tickRawOrig),
      ourBody: trimDefaultOurs(tickRawOurs),
      bodySet: { db: -2.5, pitch: 0.85 },
      origHead: trimDefaultOrig(pingRawOrig),
      ourHead: trimDefaultOurs(pingRawOurs),
      headSet: { db: 3.5, pitch: 1.25 },
    },
    {
      label: "builtin:mid-trimmed(5..45ms,10..90ms)",
      origBody: origHs.HS.processSamples(tickRawOrig, { startMs: 5, endMs: 45 }),
      ourBody: ourAudio.processSamples(tickRawOurs, 5, 45),
      bodySet: { db: -1.5, pitch: 1.05 },
      origHead: origHs.HS.processSamples(pingRawOrig, { startMs: 10, endMs: 90 }),
      ourHead: ourAudio.processSamples(pingRawOurs, 10, 90),
      headSet: { db: 2.0, pitch: 1.15 },
    },
  ];

  // Pair all 12 bundled presets into 6 buildPak cases
  for (let i = 0; i + 1 < bundled.length; i += 2) {
    const bItem = bundled[i];
    const hItem = bundled[i + 1];
    const bSlug = slugifyPresetName(bItem.name);
    const hSlug = slugifyPresetName(hItem.name);
    const bBytes = fs.readFileSync(path.join(presetsDir, `${bSlug}.pcm`));
    const hBytes = fs.readFileSync(path.join(presetsDir, `${hSlug}.pcm`));

    const bOrigRaw = (() => {
      const u = Buffer.from(bItem.pcm16, "base64");
      const i16 = new Int16Array(u.buffer, u.byteOffset, u.length >> 1);
      const f = new Float32Array(i16.length);
      for (let k = 0; k < i16.length; k += 1) f[k] = i16[k] / 32768;
      return f;
    })();
    const hOrigRaw = (() => {
      const u = Buffer.from(hItem.pcm16, "base64");
      const i16 = new Int16Array(u.buffer, u.byteOffset, u.length >> 1);
      const f = new Float32Array(i16.length);
      for (let k = 0; k < i16.length; k += 1) f[k] = i16[k] / 32768;
      return f;
    })();
    const bOurRaw = ourAudio.fromPcm16(new Uint8Array(bBytes));
    const hOurRaw = ourAudio.fromPcm16(new Uint8Array(hBytes));

    pakCases.push({
      label: `presets:${bSlug}+${hSlug}`,
      origBody: trimDefaultOrig(bOrigRaw),
      ourBody: trimDefaultOurs(bOurRaw),
      bodySet: { db: 0, pitch: 1 },
      origHead: trimDefaultOrig(hOrigRaw),
      ourHead: trimDefaultOurs(hOurRaw),
      headSet: { db: 0, pitch: 1 },
    });
  }

  for (const tc of pakCases) {
    const origPak = origHs.HS.buildPak(tc.origBody, tc.bodySet, tc.origHead, tc.headSet);
    const ourPak = ourVpk.buildPak(tc.ourBody, tc.bodySet, tc.ourHead, tc.headSet, ourTpl);
    const origBuf = toBuf(origPak.vpk);
    const ourBuf = toBuf(ourPak.vpk);
    const diff = firstDiffOffset(origBuf, ourBuf);
    if (diff === null) {
      checks.push(
        makeCheck(
          `buildPak(${tc.label})`,
          true,
          `${origBuf.length} bytes (${sha256(origBuf).slice(0, 12)})`,
        ),
      );
    } else {
      const diag = diagnoseHitsoundMismatch({
        origHs,
        ourVpk,
        ourTpl,
        bodySamples: tc.ourBody,
        bodySet: tc.bodySet,
        headSamples: tc.ourHead,
        headSet: tc.headSet,
        origPak,
        ourPak,
      });
      const failingStages = Object.entries(diag.stages)
        .filter(([, s]) => !s.identical)
        .map(([k, s]) => `${k}@byte:${s.firstDiffByte}`);
      checks.push(
        makeCheck(
          `buildPak(${tc.label})`,
          false,
          `mismatch at VPK byte ${diff} (orig=${origBuf.length}B ${sha256(origBuf).slice(0, 12)}, ours=${ourBuf.length}B ${sha256(ourBuf).slice(0, 12)}); diverging stages: ${failingStages.join(", ")}`,
          diag,
        ),
      );
    }
  }

  // Also explicitly verify buildEvents matches with exact identical durations
  const evOrig = toBuf(
    origHs.HS.buildEvents(
      { db: -1.5, pitch: 1.05, duration: 0.123 },
      { db: 2.0, pitch: 1.15, duration: 0.234 },
    ),
  );
  const evOurs = toBuf(
    ourVpk.buildEvents(
      { db: -1.5, pitch: 1.05, duration: 0.123 },
      { db: 2.0, pitch: 1.15, duration: 0.234 },
      ourTpl.events,
    ),
  );
  const evDiff = firstDiffOffset(evOrig, evOurs);
  checks.push(
    makeCheck(
      "buildEvents(fixed durations) matches",
      evDiff === null,
      evDiff === null ? `${evOrig.length} bytes` : `differs at byte ${evDiff}`,
    ),
  );

  return summarizeGroup("hitsound", checks);
}

function buildExpectedMirrorPackData(rawPack, mirrorRepo, releaseTag) {
  const cloned = structuredClone(rawPack);
  const base = `https://github.com/${mirrorRepo}/releases/download/${releaseTag}`;
  for (const pakObj of Object.values(cloned.files ?? {})) {
    for (const part of pakObj.parts ?? []) {
      if (typeof part.url === "string") {
        const filename = part.url.split("/").pop();
        part.url = `${base}/${filename}`;
      } else if (Array.isArray(part.url)) {
        part.url = part.url.map((u) => `${base}/${u.split("/").pop()}`);
      }
    }
  }
  return cloned;
}

/**
 * Check data/ files against pinned Ed25519 signature, pack-data feed (or site/index.html offline),
 * and live site/ mirror when --live.
 */
export async function checkData({ repoDir, live = false }) {
  const checks = [];
  const dataDir = path.join(repoDir, "data");

  const ourPubKeyText = fs.readFileSync(path.join(dataDir, "public-key.txt"), "utf8").trim();
  checks.push(
    makeCheck(
      "data/public-key.txt matches pinned public key",
      ourPubKeyText === PINNED_PUBLIC_KEY_B64,
      ourPubKeyText === PINNED_PUBLIC_KEY_B64
        ? PINNED_PUBLIC_KEY_B64
        : `got ${ourPubKeyText}`,
    ),
  );

  const ourPackBuf = fs.readFileSync(path.join(dataDir, "pack-data.json"));
  const ourPackObj = JSON.parse(ourPackBuf.toString("utf8"));
  const ourSigPath = path.join(dataDir, "pack-data.json.sig");
  const ourSigText = fs.existsSync(ourSigPath) ? fs.readFileSync(ourSigPath, "utf8") : "";
  const localSigOk = Boolean(ourSigText) && verifyPackSignature(ourPackBuf, ourSigText, PINNED_PUBLIC_KEY_B64);
  checks.push(
    makeCheck(
      "data/pack-data.json.sig verifies data/pack-data.json (Ed25519)",
      localSigOk,
      localSigOk ? "valid signature" : "missing or invalid Ed25519 signature",
    ),
  );

  const meta = JSON.parse(fs.readFileSync(path.join(dataDir, "meta.json"), "utf8"));
  const manifest = JSON.parse(fs.readFileSync(path.join(dataDir, "manifest.json"), "utf8"));
  const revOk = Number.isInteger(ourPackObj.revision) && ourPackObj.revision > 0;
  const ourPackSha = sha256(ourPackBuf);
  const metaRevOk =
    revOk &&
    meta.revision === ourPackObj.revision &&
    manifest.revision === ourPackObj.revision &&
    meta.source_sha256 === ourPackSha &&
    manifest.source_sha256 === ourPackSha;
  checks.push(
    makeCheck(
      "data/meta.json and manifest.json match revision and source_sha256",
      metaRevOk,
      metaRevOk
        ? `revision=${ourPackObj.revision} (${ourPackSha.slice(0, 12)})`
        : `revision/hash mismatch (pack=${ourPackObj.revision}, meta=${meta.revision}, manifest=${manifest.revision})`,
    ),
  );

  if (!live) {
    const homeHtml = fs.readFileSync(path.join(repoDir, "site/index.html"), "utf8");
    const packMatch = homeHtml.match(PACK_DATA_RE);
    if (!packMatch) {
      throw new Error("Homepage contains no <script id='pack-data'> element");
    }
    const homePackObj = JSON.parse(packMatch[1]);
    const ourPackNoRev = { ...ourPackObj };
    delete ourPackNoRev.revision;
    const homeMatch = deepEqual(homePackObj, ourPackNoRev);
    checks.push(
      makeCheck(
        "data/pack-data.json matches <script id='pack-data'> (excluding revision)",
        homeMatch,
        homeMatch ? `${ourPackBuf.length} bytes (${ourPackSha.slice(0, 12)})` : "differs from homepage pack-data",
      ),
    );
  } else {
    const [liveFeedBuf, liveSigBuf, livePubKeyText] = await Promise.all([
      fetchBytes(`${LIVE_ORIGIN}${PACK_FEED_PATH}`),
      fetchBytes(`${LIVE_ORIGIN}${PACK_SIG_PATH}`),
      fetchText(`${LIVE_ORIGIN}${PACK_PUBKEY_PATH}`),
    ]);
    const livePubTrimmed = livePubKeyText.trim();
    checks.push(
      makeCheck(
        `live ${PACK_PUBKEY_PATH} matches pinned public key`,
        livePubTrimmed === PINNED_PUBLIC_KEY_B64,
        livePubTrimmed === PINNED_PUBLIC_KEY_B64
          ? PINNED_PUBLIC_KEY_B64
          : `got ${livePubTrimmed}`,
      ),
    );
    const liveSigOk = verifyPackSignature(liveFeedBuf, liveSigBuf.toString("utf8"), PINNED_PUBLIC_KEY_B64);
    checks.push(
      makeCheck(
        `live ${PACK_SIG_PATH} verifies live ${PACK_FEED_PATH} (Ed25519)`,
        liveSigOk,
        liveSigOk ? "valid signature" : "invalid live Ed25519 signature",
      ),
    );
    const feedDiff = firstDiffOffset(liveFeedBuf, ourPackBuf);
    checks.push(
      makeCheck(
        `data/pack-data.json matches live ${PACK_FEED_PATH}`,
        feedDiff === null,
        feedDiff === null
          ? `${liveFeedBuf.length} bytes (${sha256(liveFeedBuf).slice(0, 12)})`
          : `differs at byte ${feedDiff}`,
      ),
    );
    const ourSigBuf = fs.existsSync(ourSigPath) ? fs.readFileSync(ourSigPath) : Buffer.alloc(0);
    const sigDiff = firstDiffOffset(liveSigBuf, ourSigBuf);
    checks.push(
      makeCheck(
        `data/pack-data.json.sig matches live ${PACK_SIG_PATH}`,
        sigDiff === null,
        sigDiff === null ? `${liveSigBuf.length} bytes` : `differs at byte ${sigDiff}`,
      ),
    );
  }

  const origGameinfoBuf = Buffer.from(ourPackObj.gameinfo, "utf8");
  const ourGameinfoBuf = fs.readFileSync(path.join(dataDir, "gameinfo.gi"));
  const giDiff = firstDiffOffset(origGameinfoBuf, ourGameinfoBuf);
  checks.push(
    makeCheck(
      "data/gameinfo.gi matches pack-data.gameinfo",
      giDiff === null,
      giDiff === null ? `${origGameinfoBuf.length} bytes` : `differs at byte ${giDiff}`,
    ),
  );

  const expectedOptions = { ...ourPackObj };
  delete expectedOptions.gameinfo;
  const ourOptions = JSON.parse(fs.readFileSync(path.join(dataDir, "options.json"), "utf8"));
  const optOk = deepEqual(expectedOptions, ourOptions);
  checks.push(
    makeCheck(
      "data/options.json matches pack-data without gameinfo",
      optOk,
      optOk ? "" : "options.json differs from expected pack-data without gameinfo",
    ),
  );

  const expectedMirror = buildExpectedMirrorPackData(
    ourPackObj,
    String(manifest.mirror_repo),
    String(manifest.release_tag),
  );
  const ourMirror = JSON.parse(fs.readFileSync(path.join(dataDir, "pack-data.mirror.json"), "utf8"));
  const mirrorOk = deepEqual(expectedMirror, ourMirror);
  checks.push(
    makeCheck(
      "data/pack-data.mirror.json matches rewritten part URLs",
      mirrorOk,
      mirrorOk ? "" : "pack-data.mirror.json differs from expected release URL rewrite",
    ),
  );

  if (live) {
    const liveMirrorTargets = [
      { urlPath: "/", relPath: "site/index.html", isHtml: true },
      { urlPath: "/docs/hpbars/hpbars.js", relPath: "site/docs/hpbars/hpbars.js", isHtml: false },
      {
        urlPath: "/dl/game/citadel/addons/hpbars.vpk",
        relPath: "site/dl/game/citadel/addons/hpbars.vpk",
        isHtml: false,
      },
      { urlPath: "/docs/hpbars/scene.js", relPath: "site/docs/hpbars/scene.js", isHtml: false },
      { urlPath: "/docs/hitsound/", relPath: "site/docs/hitsound/index.html", isHtml: true },
    ];
    for (const target of liveMirrorTargets) {
      const liveBytes = target.isHtml
        ? Buffer.from(normalizeHtml(await fetchText(`${LIVE_ORIGIN}${target.urlPath}`)), "utf8")
        : await fetchBytes(`${LIVE_ORIGIN}${target.urlPath}`);
      const localBytes = fs.readFileSync(path.join(repoDir, target.relPath));
      const diff = firstDiffOffset(liveBytes, localBytes);
      checks.push(
        makeCheck(
          `live mirror ${target.relPath} matches ${LIVE_ORIGIN}${target.urlPath}`,
          diff === null,
          diff === null
            ? `${liveBytes.length} bytes (${sha256(liveBytes).slice(0, 12)})`
            : `differs at byte ${diff} (live=${liveBytes.length}B, local=${localBytes.length}B)`,
        ),
      );
    }
  }

  return summarizeGroup("data", checks);
}

function listFilesRecursive(dirPath) {
  const out = [];
  if (!fs.existsSync(dirPath)) return out;
  function walk(curr) {
    const entries = fs.readdirSync(curr, { withFileTypes: true }).sort((a, b) =>
      a.name < b.name ? -1 : a.name > b.name ? 1 : 0,
    );
    for (const ent of entries) {
      const full = path.join(curr, ent.name);
      if (ent.isDirectory()) walk(full);
      else if (ent.isFile()) out.push(path.relative(dirPath, full).split(path.sep).join("/"));
    }
  }
  walk(dirPath);
  return out;
}

function compareTrees(label, srcDir, dstDir) {
  const srcFiles = listFilesRecursive(srcDir);
  const dstFiles = listFilesRecursive(dstDir);
  const srcSet = new Set(srcFiles);
  const dstSet = new Set(dstFiles);
  const missing = srcFiles.filter((f) => !dstSet.has(f));
  const extra = dstFiles.filter((f) => !srcSet.has(f));
  const modified = [];

  for (const rel of srcFiles) {
    if (!dstSet.has(rel)) continue;
    const a = fs.readFileSync(path.join(srcDir, rel));
    const b = fs.readFileSync(path.join(dstDir, rel));
    const diff = firstDiffOffset(a, b);
    if (diff !== null) {
      modified.push(`${rel}@byte:${diff}`);
    }
  }

  const ok = missing.length === 0 && extra.length === 0 && modified.length === 0;
  const parts = [];
  if (missing.length) parts.push(`missing=${missing.join(",")}`);
  if (extra.length) parts.push(`extra=${extra.join(",")}`);
  if (modified.length) parts.push(`modified=${modified.join(",")}`);
  return makeCheck(
    label,
    ok,
    ok ? `${srcFiles.length} files match` : parts.join("; "),
  );
}

/**
 * Check staged _site/ output against mirrored data/ and site/ sources.
 */
export async function checkStagedSite({ repoDir, siteDir, explicit = false }) {
  const resolvedSiteDir = path.resolve(siteDir ?? path.join(repoDir, "_site"));
  if (!fs.existsSync(resolvedSiteDir)) {
    if (explicit) {
      return summarizeGroup("site", [
        makeCheck(
          `staged site directory exists (${resolvedSiteDir})`,
          false,
          `Missing ${resolvedSiteDir}; run build_pages.py first`,
        ),
      ]);
    }
    return summarizeGroup("site", [], {
      skipped: true,
      skipReason: `Staged directory ${resolvedSiteDir} not present (run build_pages.py or pass --only site to require it)`,
    });
  }

  const checks = [];
  const dataDir = path.join(repoDir, "data");
  const mirrorSiteDir = path.join(repoDir, "site");

  const stagedDataFiles = ["pack-data.json", "public-key.txt", "gameinfo.gi", "options.json"];
  if (fs.existsSync(path.join(dataDir, "pack-data.json.sig"))) {
    stagedDataFiles.push("pack-data.json.sig");
  }
  for (const fname of stagedDataFiles) {
    const src = fs.readFileSync(path.join(dataDir, fname));
    const dstPath = path.join(resolvedSiteDir, fname);
    if (!fs.existsSync(dstPath)) {
      checks.push(makeCheck(`_site/${fname} matches data/${fname}`, false, `Missing ${dstPath}`));
      continue;
    }
    const dst = fs.readFileSync(dstPath);
    const diff = firstDiffOffset(src, dst);
    checks.push(
      makeCheck(
        `_site/${fname} matches data/${fname}`,
        diff === null,
        diff === null ? `${src.length} bytes` : `differs at byte ${diff}`,
      ),
    );
  }

  // _site/index.html embeds exact <script id="pack-data"> bytes from data/pack-data.json
  const siteIndexPath = path.join(resolvedSiteDir, "index.html");
  if (!fs.existsSync(siteIndexPath)) {
    checks.push(makeCheck("_site/index.html embeds exact pack-data.json", false, "Missing index.html"));
  } else {
    const indexHtml = fs.readFileSync(siteIndexPath, "utf8");
    const m = indexHtml.match(PACK_DATA_RE);
    if (!m) {
      checks.push(
        makeCheck(
          "_site/index.html embeds exact pack-data.json",
          false,
          "Missing <script id='pack-data'> in _site/index.html",
        ),
      );
    } else {
      const embedded = Buffer.from(m[1], "utf8");
      const rawPack = fs.readFileSync(path.join(dataDir, "pack-data.json"));
      const diff = firstDiffOffset(rawPack, embedded);
      checks.push(
        makeCheck(
          "_site/index.html embeds exact pack-data.json",
          diff === null,
          diff === null ? `${rawPack.length} bytes` : `differs at byte ${diff}`,
        ),
      );
    }
  }

  // _site/hpbars/base.vpk matches site/dl/game/citadel/addons/hpbars.vpk
  const origBaseVpkPath = path.join(mirrorSiteDir, "dl/game/citadel/addons/hpbars.vpk");
  const stagedBaseVpkPath = path.join(resolvedSiteDir, "hpbars/base.vpk");
  if (!fs.existsSync(stagedBaseVpkPath)) {
    checks.push(makeCheck("_site/hpbars/base.vpk matches hpbars.vpk", false, `Missing ${stagedBaseVpkPath}`));
  } else {
    const a = fs.readFileSync(origBaseVpkPath);
    const b = fs.readFileSync(stagedBaseVpkPath);
    const diff = firstDiffOffset(a, b);
    checks.push(
      makeCheck(
        "_site/hpbars/base.vpk matches site/dl/game/citadel/addons/hpbars.vpk",
        diff === null,
        diff === null ? `${a.length} bytes` : `differs at byte ${diff}`,
      ),
    );
  }

  // _site/hpbars/scene/ matches site/docs/hpbars/scene/
  checks.push(
    compareTrees(
      "_site/hpbars/scene/ matches site/docs/hpbars/scene/",
      path.join(mirrorSiteDir, "docs/hpbars/scene"),
      path.join(resolvedSiteDir, "hpbars/scene"),
    ),
  );

  // _site/docs/img/ matches site/docs/img/
  checks.push(
    compareTrees(
      "_site/docs/img/ matches site/docs/img/",
      path.join(mirrorSiteDir, "docs/img"),
      path.join(resolvedSiteDir, "docs/img"),
    ),
  );

  // _site/hitsound/{templates.json,presets.json,presets/*.pcm} match data/hitsound/
  for (const fname of ["templates.json", "presets.json"]) {
    const src = fs.readFileSync(path.join(dataDir, "hitsound", fname));
    const dstPath = path.join(resolvedSiteDir, "hitsound", fname);
    if (!fs.existsSync(dstPath)) {
      checks.push(
        makeCheck(`_site/hitsound/${fname} matches data/hitsound/${fname}`, false, `Missing ${dstPath}`),
      );
      continue;
    }
    const dst = fs.readFileSync(dstPath);
    const diff = firstDiffOffset(src, dst);
    checks.push(
      makeCheck(
        `_site/hitsound/${fname} matches data/hitsound/${fname}`,
        diff === null,
        diff === null ? `${src.length} bytes` : `differs at byte ${diff}`,
      ),
    );
  }
  checks.push(
    compareTrees(
      "_site/hitsound/presets/ matches data/hitsound/presets/",
      path.join(dataDir, "hitsound/presets"),
      path.join(resolvedSiteDir, "hitsound/presets"),
    ),
  );

  return summarizeGroup("site", checks);
}

const CRC32_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let i = 0; i < 256; i += 1) {
    let c = i;
    for (let k = 0; k < 8; k += 1) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    t[i] = c >>> 0;
  }
  return t;
})();

function crc32Update(buf, crc = 0) {
  let c = (crc ^ 0xffffffff) >>> 0;
  for (let i = 0; i < buf.length; i += 1) {
    c = (CRC32_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8)) >>> 0;
  }
  return (c ^ 0xffffffff) >>> 0;
}

function urlShaPrefix(url) {
  if (typeof url !== "string" || !url.endsWith(".z")) return null;
  const stem = url.slice(0, -2);
  const dot = stem.lastIndexOf(".");
  if (dot < 0) return null;
  const body = stem.slice(0, dot);
  const tail = stem.slice(dot + 1);
  const isHex = (s) => s.length >= 6 && /^[0-9a-f]+$/.test(s);
  if (isHex(tail)) return tail;
  if (!/^\d+$/.test(tail)) return null;
  const dot2 = body.lastIndexOf(".");
  if (dot2 < 0) return null;
  const hexPart = body.slice(dot2 + 1);
  return isHex(hexPart) ? hexPart : null;
}

function parseSha256Sums(sumsText) {
  const map = new Map();
  for (const rawLine of sumsText.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) continue;
    const sep = rawLine.indexOf("  ");
    if (sep !== 64) {
      throw new Error(`Malformed SHA256SUMS line: ${rawLine}`);
    }
    map.set(rawLine.slice(sep + 2), rawLine.slice(0, 64));
  }
  return map;
}

function hasActivePakPatches(patchesDir) {
  if (!fs.existsSync(patchesDir)) return false;
  for (const ent of fs.readdirSync(patchesDir, { withFileTypes: true })) {
    if (!ent.isDirectory() || ent.name === "hud_enhanced") continue;
    const pakDir = path.join(patchesDir, ent.name);
    const overlayDir = path.join(pakDir, "overlay");
    if (fs.existsSync(overlayDir) && listFilesRecursive(overlayDir).length > 0) return true;
    const removePath = path.join(pakDir, "remove.txt");
    if (fs.existsSync(removePath)) {
      const active = fs
        .readFileSync(removePath, "utf8")
        .split(/\r?\n/)
        .some((l) => l.trim() && !l.trim().startsWith("#"));
      if (active) return true;
    }
    if (fs.existsSync(path.join(pakDir, "patch.py"))) return true;
  }
  return false;
}

/**
 * Match scripts/vpk_patch.py:compute_patch_dir_sha256 byte-for-byte.
 */
export function computePatchDirSha256(patchDir) {
  const h = crypto.createHash("sha256");
  if (!fs.existsSync(patchDir)) return h.digest("hex");
  const files = listFilesRecursive(patchDir).filter(
    (rel) => !rel.split("/").includes("__pycache__") && !rel.endsWith(".pyc"),
  );
  for (const rel of files.sort()) {
    const data = fs.readFileSync(path.join(patchDir, rel));
    h.update(Buffer.from(`${rel}:${data.length}\n`, "utf8"));
    h.update(data);
  }
  return h.digest("hex");
}

async function streamUrlMeta(url) {
  const resp = await fetch(url, {
    headers: { "User-Agent": USER_AGENT },
  });
  if (!resp.ok || !resp.body) {
    throw new Error(`HTTP ${resp.status} fetching ${url}`);
  }
  const h = crypto.createHash("sha256");
  let size = 0;
  for await (const chunk of resp.body) {
    const buf = Buffer.from(chunk.buffer, chunk.byteOffset, chunk.byteLength);
    size += buf.length;
    h.update(buf);
  }
  return { size, sha256: h.digest("hex") };
}

async function openUrlStream(url) {
  const resp = await fetch(url, {
    headers: { "User-Agent": USER_AGENT },
  });
  if (!resp.ok || !resp.body) {
    throw new Error(`HTTP ${resp.status} fetching ${url}`);
  }
  return resp.body;
}

async function verifyCompressedPartPieces(sources, expected) {
  const inflator = zlib.createInflateRaw();
  let uncompressedSize = 0;
  let crc = 0;
  const uncompressedSha = crypto.createHash("sha256");
  const head = [];
  const pieceStats = [];

  const done = new Promise((resolve, reject) => {
    inflator.on("data", (chunk) => {
      for (let i = 0; i < chunk.length && head.length < 4; i += 1) {
        head.push(chunk[i]);
      }
      uncompressedSize += chunk.length;
      crc = crc32Update(chunk, crc);
      uncompressedSha.update(chunk);
    });
    inflator.once("error", reject);
    inflator.once("end", resolve);
  });

  try {
    for (const src of sources) {
      const pieceHash = crypto.createHash("sha256");
      let pieceSize = 0;
      const iterable = await src.open();
      for await (const rawChunk of iterable) {
        const buf = Buffer.from(rawChunk.buffer, rawChunk.byteOffset, rawChunk.byteLength);
        pieceSize += buf.length;
        pieceHash.update(buf);
        if (!inflator.write(buf)) {
          await once(inflator, "drain");
        }
      }
      pieceStats.push({
        label: src.label,
        size: pieceSize,
        sha256: pieceHash.digest("hex"),
      });
    }
    inflator.end();
    await done;
  } catch (err) {
    inflator.destroy();
    throw err;
  }

  const totalCompressed = pieceStats.reduce((acc, p) => acc + p.size, 0);
  const magic = head.length === 4 ? Buffer.from(head).readUInt32LE(0) : 0;
  const uncompressedShaHex = uncompressedSha.digest("hex");

  if (totalCompressed !== expected.csize) {
    throw new Error(`compressed size mismatch: got ${totalCompressed}, expected ${expected.csize}`);
  }
  if (magic !== VPK_MAGIC_U32) {
    throw new Error(`decompressed stream lacks VPK magic (got 0x${magic.toString(16)})`);
  }
  if (uncompressedSize !== expected.size) {
    throw new Error(`uncompressed size mismatch: got ${uncompressedSize}, expected ${expected.size}`);
  }
  if (crc !== expected.crc) {
    throw new Error(`CRC32 mismatch: got ${crc}, expected ${expected.crc}`);
  }
  if (expected.uncompressedSha256 && uncompressedShaHex !== expected.uncompressedSha256) {
    throw new Error(
      `uncompressed SHA-256 mismatch: got ${uncompressedShaHex}, expected ${expected.uncompressedSha256}`,
    );
  }
  const wantPrefix = urlShaPrefix(expected.firstUrl);
  if (wantPrefix && !uncompressedShaHex.startsWith(wantPrefix)) {
    throw new Error(`uncompressed SHA-256 ${uncompressedShaHex} does not start with ${wantPrefix}`);
  }

  return { pieceStats, uncompressedSize, crc, uncompressedSha256: uncompressedShaHex };
}

/**
 * Check standard mirrored CompLock paks (data/manifest.json) against pack-data, SHA256SUMS,
 * optional local --parts-dir, and (in --live mode) deadlockconfig.com + GitHub Releases.
 */
export async function checkPaks({ repoDir, live = false, partsDir = null, skipLarge = false }) {
  const checks = [];
  const dataDir = path.join(repoDir, "data");
  const manifest = JSON.parse(fs.readFileSync(path.join(dataDir, "manifest.json"), "utf8"));
  const packData = JSON.parse(fs.readFileSync(path.join(dataDir, "pack-data.json"), "utf8"));
  const mirrorPack = JSON.parse(fs.readFileSync(path.join(dataDir, "pack-data.mirror.json"), "utf8"));
  const sumsMap = parseSha256Sums(fs.readFileSync(path.join(dataDir, "SHA256SUMS"), "utf8"));

  const patchesActive = hasActivePakPatches(path.join(repoDir, "patches"));
  checks.push(
    makeCheck(
      "patches/ has no active per-pak overrides on standard paks",
      !patchesActive,
      patchesActive ? "Found active patch outside patches/hud_enhanced" : "",
    ),
  );

  for (const part of manifest.parts ?? []) {
    const pakFile = packData.files?.[part.pak];
    const mirrorFile = mirrorPack.files?.[part.pak];
    const rawPart = pakFile?.parts?.find((p) => p.name === part.name);
    const mirPart = mirrorFile?.parts?.find((p) => p.name === part.name);

    const rawUrls = rawPart ? (Array.isArray(rawPart.url) ? rawPart.url : [rawPart.url]) : [];
    const mirUrls = mirPart ? (Array.isArray(mirPart.url) ? mirPart.url : [mirPart.url]) : [];
    const pieces = part.pieces ?? [];

    const metaOk =
      Boolean(rawPart && mirPart) &&
      rawPart.size === part.size &&
      rawPart.csize === part.csize &&
      rawPart.crc === part.crc &&
      rawPart.sha256 === part.uncompressed_sha256 &&
      mirPart.size === part.size &&
      mirPart.csize === part.csize &&
      mirPart.crc === part.crc &&
      mirPart.sha256 === part.uncompressed_sha256 &&
      deepEqual(
        rawUrls,
        pieces.map((pc) => pc.source_url),
      ) &&
      deepEqual(
        mirUrls,
        pieces.map((pc) => pc.release_url),
      ) &&
      pieces.every((pc) => sumsMap.get(pc.filename) === pc.sha256) &&
      (() => {
        const prefix = urlShaPrefix(pieces[0]?.source_url);
        return !prefix || String(part.uncompressed_sha256).startsWith(prefix);
      })();

    checks.push(
      makeCheck(
        `manifest metadata & SHA256SUMS match for ${part.pak}`,
        metaOk,
        metaOk
          ? `${pieces.length} piece(s), csize=${part.csize}, size=${part.size}`
          : `metadata/checksum mismatch for ${part.pak}`,
      ),
    );

    if (partsDir) {
      const resolvedPartsDir = path.resolve(partsDir);
      try {
        for (const pc of pieces) {
          const p = path.join(resolvedPartsDir, pc.filename);
          if (!fs.existsSync(p)) {
            throw new Error(`Missing local part file ${p}`);
          }
        }
        const res = await verifyCompressedPartPieces(
          pieces.map((pc) => ({
            label: pc.filename,
            open: () => fs.createReadStream(path.join(resolvedPartsDir, pc.filename)),
          })),
          {
            size: part.size,
            csize: part.csize,
            crc: part.crc,
            uncompressedSha256: part.uncompressed_sha256,
            firstUrl: pieces[0]?.source_url,
          },
        );
        for (let i = 0; i < pieces.length; i += 1) {
          if (res.pieceStats[i].sha256 !== pieces[i].sha256 || res.pieceStats[i].size !== pieces[i].size) {
            throw new Error(`Compressed piece mismatch for ${pieces[i].filename}`);
          }
        }
        checks.push(
          makeCheck(
            `local .z parts verified for ${part.pak}`,
            true,
            `${part.csize} -> ${part.size} bytes (${part.uncompressed_sha256.slice(0, 12)})`,
          ),
        );
      } catch (err) {
        checks.push(
          makeCheck(
            `local .z parts verified for ${part.pak}`,
            false,
            err instanceof Error ? err.message : String(err),
          ),
        );
      }
    }

    if (live) {
      const isLarge = part.csize > LARGE_PIECE_BYTES || pieces.some((pc) => pc.size > LARGE_PIECE_BYTES);
      if (skipLarge && isLarge) {
        checks.push(
          makeCheck(
            `live .z parity (${part.pak})`,
            true,
            `[SKIP] skipped >20 MB pak (${(part.csize / (1024 * 1024)).toFixed(1)} MB) due to --skip-large`,
          ),
        );
        continue;
      }

      try {
        const upstreamStats = [];
        for (const pc of pieces) {
          const st = await streamUrlMeta(`${LIVE_ORIGIN}${pc.source_url}`);
          if (st.size !== pc.size || st.sha256 !== pc.sha256) {
            throw new Error(
              `Upstream ${pc.source_url} differs from manifest: got ${st.size}B (${st.sha256.slice(0, 12)}), manifest ${pc.size}B (${pc.sha256.slice(0, 12)})`,
            );
          }
          upstreamStats.push(st);
        }

        const relVerified = await verifyCompressedPartPieces(
          pieces.map((pc) => ({
            label: pc.filename,
            open: () => openUrlStream(pc.release_url),
          })),
          {
            size: part.size,
            csize: part.csize,
            crc: part.crc,
            uncompressedSha256: part.uncompressed_sha256,
            firstUrl: pieces[0]?.source_url,
          },
        );
        for (let i = 0; i < pieces.length; i += 1) {
          const relSt = relVerified.pieceStats[i];
          const upSt = upstreamStats[i];
          if (relSt.size !== upSt.size || relSt.sha256 !== upSt.sha256) {
            throw new Error(
              `Release ${pieces[i].filename} differs from upstream: release=${relSt.sha256.slice(0, 12)}, upstream=${upSt.sha256.slice(0, 12)}`,
            );
          }
        }
        checks.push(
          makeCheck(
            `live .z parity (${part.pak}: deadlockconfig.com == GitHub Release)`,
            true,
            `${pieces.length} piece(s), ${part.csize} -> ${part.size} bytes (${part.uncompressed_sha256.slice(0, 12)})`,
          ),
        );
      } catch (err) {
        checks.push(
          makeCheck(
            `live .z parity (${part.pak}: deadlockconfig.com == GitHub Release)`,
            false,
            err instanceof Error ? err.message : String(err),
          ),
        );
      }
    }
  }

  return summarizeGroup("paks", checks);
}

/**
 * Check HUD++ Enhanced catalog (data/enhanced.json), patch hash, optional local parts,
 * and (in --live mode) verify every non-enhanced entry inside all 3 HUD++ Enhanced VPKs
 * is 100% byte-identical to deadlockconfig.com.
 */
export async function checkEnhanced({ repoDir, live = false, partsDir = null }) {
  const checks = [];
  const dataDir = path.join(repoDir, "data");
  const enhancedPath = path.join(dataDir, "enhanced.json");
  if (!fs.existsSync(enhancedPath)) {
    return summarizeGroup("enhanced", [
      makeCheck("data/enhanced.json exists", false, `Missing ${enhancedPath}`),
    ]);
  }

  const enhanced = JSON.parse(fs.readFileSync(enhancedPath, "utf8"));
  const manifest = JSON.parse(fs.readFileSync(path.join(dataDir, "manifest.json"), "utf8"));
  const packData = JSON.parse(fs.readFileSync(path.join(dataDir, "pack-data.json"), "utf8"));
  const sumsMap = parseSha256Sums(fs.readFileSync(path.join(dataDir, "SHA256SUMS"), "utf8"));

  const enhancedSha = sha256(fs.readFileSync(enhancedPath));
  const metaMatches =
    enhanced.game === manifest.game &&
    enhanced.release_tag === manifest.release_tag &&
    enhanced.mirror_repo === manifest.mirror_repo &&
    sumsMap.get("enhanced.json") === enhancedSha;
  checks.push(
    makeCheck(
      "data/enhanced.json aligns with manifest.json & SHA256SUMS",
      metaMatches,
      metaMatches ? `release_tag=${enhanced.release_tag}` : "enhanced.json metadata or SHA256SUMS mismatch",
    ),
  );

  const actualPatchSha = computePatchDirSha256(path.join(repoDir, "patches/hud_enhanced"));
  const patchShaOk = enhanced.patches_sha256 === actualPatchSha;
  checks.push(
    makeCheck(
      "data/enhanced.json patches_sha256 matches patches/hud_enhanced",
      patchShaOk,
      patchShaOk
        ? `${actualPatchSha.slice(0, 12)}`
        : `got ${enhanced.patches_sha256}, expected ${actualPatchSha}`,
    ),
  );

  const hudBase = (packData.base ?? []).find((b) => b && b.id === "hud");
  const expectedEntries = [];
  if (hudBase) {
    expectedEntries.push({ key: "default", expectedPak: hudBase.pak, entry: enhanced.hud?.default });
    for (const [flag, pakName] of Object.entries(hudBase.variants ?? {})) {
      expectedEntries.push({
        key: `variant:${flag}`,
        expectedPak: pakName,
        entry: enhanced.hud?.variants?.[flag],
      });
    }
  }

  const catalogOk =
    Boolean(hudBase) &&
    expectedEntries.length > 0 &&
    Object.keys(enhanced.hud?.variants ?? {}).sort().join(",") ===
      Object.keys(hudBase.variants ?? {}).sort().join(",");
  checks.push(
    makeCheck(
      "data/enhanced.json covers all pack-data HUD variants",
      catalogOk,
      catalogOk ? `${expectedEntries.length} HUD++ variants` : "HUD variant mismatch with pack-data.json",
    ),
  );

  for (const item of expectedEntries) {
    const entry = item.entry;
    const part = entry?.parts?.[0];
    const piece = part?.pieces?.[0];
    const upstreamPart = packData.files?.[item.expectedPak]?.parts?.[0];
    const entryOk =
      Boolean(entry && part && piece && upstreamPart) &&
      entry.upstream_pak === item.expectedPak &&
      entry.upstream_crc === upstreamPart.crc &&
      sumsMap.get(piece.filename) === piece.sha256 &&
      String(part.uncompressed_sha256).startsWith(urlShaPrefix(piece.source_url) ?? "");
    checks.push(
      makeCheck(
        `enhanced catalog (${item.key}: ${item.expectedPak})`,
        entryOk,
        entryOk
          ? `${piece.filename} (${part.csize} -> ${part.size}B)`
          : `invalid enhanced catalog/checksum for ${item.key}`,
      ),
    );

    if (partsDir && piece) {
      const resolvedPartsDir = path.resolve(partsDir);
      const localPath = path.join(resolvedPartsDir, piece.filename);
      try {
        if (!fs.existsSync(localPath)) {
          throw new Error(`Missing local enhanced part ${localPath}`);
        }
        const res = await verifyCompressedPartPieces(
          [{ label: piece.filename, open: () => fs.createReadStream(localPath) }],
          {
            size: part.size,
            csize: part.csize,
            crc: part.crc,
            uncompressedSha256: part.uncompressed_sha256,
            firstUrl: piece.source_url,
          },
        );
        if (res.pieceStats[0].sha256 !== piece.sha256) {
          throw new Error(`Compressed SHA-256 mismatch for ${piece.filename}`);
        }
        checks.push(
          makeCheck(
            `local enhanced .z verified (${item.key})`,
            true,
            `${part.csize} -> ${part.size} bytes`,
          ),
        );
      } catch (err) {
        checks.push(
          makeCheck(
            `local enhanced .z verified (${item.key})`,
            false,
            err instanceof Error ? err.message : String(err),
          ),
        );
      }
    }

    if (live && entryOk) {
      try {
        const upUrlPath = Array.isArray(upstreamPart.url) ? upstreamPart.url[0] : upstreamPart.url;
        const [upZ, enhZ] = await Promise.all([
          fetchBytes(`${LIVE_ORIGIN}${upUrlPath}`),
          fetchBytes(piece.release_url),
        ]);
        if (enhZ.length !== part.csize || sha256(enhZ) !== piece.sha256) {
          throw new Error(
            `Release ${piece.filename} compressed mismatch: got ${enhZ.length}B (${sha256(enhZ).slice(0, 12)}), expected ${part.csize}B (${piece.sha256.slice(0, 12)})`,
          );
        }
        const upVpk = zlib.inflateRawSync(upZ);
        const enhVpk = zlib.inflateRawSync(enhZ);
        if (enhVpk.length !== part.size) {
          throw new Error(`Enhanced VPK uncompressed size mismatch: ${enhVpk.length} != ${part.size}`);
        }
        if (crc32Update(enhVpk) !== part.crc) {
          throw new Error(`Enhanced VPK CRC32 mismatch`);
        }
        if (sha256(enhVpk) !== part.uncompressed_sha256) {
          throw new Error(`Enhanced VPK uncompressed SHA-256 mismatch`);
        }
        const diff = diffVpk(upVpk, enhVpk);
        const modifiedPaths = diff.modifiedEntries.map((e) => e.path).sort();
        const expectedSorted = [...EXPECTED_HUD_ENHANCED_PATHS].sort();
        const exactPatchSet =
          diff.missingInOurs.length === 0 &&
          diff.extraInOurs.length === 0 &&
          deepEqual(modifiedPaths, expectedSorted);
        checks.push(
          makeCheck(
            `live HUD++ Enhanced VPK diff (${item.key}: ${item.expectedPak})`,
            exactPatchSet,
            exactPatchSet
              ? `only the 8 expected Panorama files modified; all other entries identical`
              : `unexpected VPK diff: missing=${diff.missingInOurs.join(",")}, extra=${diff.extraInOurs.join(",")}, modified=${modifiedPaths.join(",")}`,
          ),
        );
      } catch (err) {
        checks.push(
          makeCheck(
            `live HUD++ Enhanced VPK diff (${item.key}: ${item.expectedPak})`,
            false,
            err instanceof Error ? err.message : String(err),
          ),
        );
      }
    }
  }

  return summarizeGroup("enhanced", checks);
}

/**
 * Run selected parity checks and return structured summary.
 */
export async function runParityCheck({
  repoDir,
  live = false,
  only = VALID_GROUPS,
  siteDir = null,
  explicitSite = false,
  partsDir = null,
  skipLarge = false,
}) {
  const resolvedRepo = path.resolve(repoDir);
  const groups = [];
  for (const group of only) {
    if (group === "hpbars") {
      groups.push(await checkHpBars({ repoDir: resolvedRepo, live }));
    } else if (group === "hitsound") {
      groups.push(await checkHitsound({ repoDir: resolvedRepo, live }));
    } else if (group === "data") {
      groups.push(await checkData({ repoDir: resolvedRepo, live }));
    } else if (group === "paks") {
      groups.push(await checkPaks({ repoDir: resolvedRepo, live, partsDir, skipLarge }));
    } else if (group === "enhanced") {
      groups.push(await checkEnhanced({ repoDir: resolvedRepo, live, partsDir }));
    } else if (group === "site") {
      groups.push(
        await checkStagedSite({
          repoDir: resolvedRepo,
          siteDir: siteDir ?? path.join(resolvedRepo, "_site"),
          explicit: explicitSite,
        }),
      );
    } else {
      throw new Error(`Unknown check group: ${group}`);
    }
  }
  const ok = groups.every((g) => g.ok);
  return {
    ok,
    mode: live ? "live" : "offline",
    repoDir: resolvedRepo,
    groups,
  };
}

function printHumanReport(report, verbose) {
  console.log(`CompLock Parity Check (${report.mode}) - repo: ${report.repoDir}`);
  for (const g of report.groups) {
    if (g.skipped) {
      console.log(`[SKIP] ${g.name}: ${g.skipReason}`);
      continue;
    }
    const tag = g.ok ? "PASS" : "FAIL";
    console.log(`[${tag}] ${g.name}: ${g.passed}/${g.total} checks passed`);
    for (const c of g.checks) {
      if (!c.ok || verbose || c.detail?.includes("[SKIP]")) {
        console.log(`  ${c.ok ? "ok  " : "FAIL"} ${c.name}${c.detail ? ` -- ${c.detail}` : ""}`);
      }
      if (!c.ok && c.diagnostics?.vpkDiff?.modifiedEntries?.length) {
        for (const entry of c.diagnostics.vpkDiff.modifiedEntries) {
          console.log(
            `       entry ${entry.path}: orig=${entry.origSize}B (${entry.origSha256.slice(0, 12)}), ours=${entry.ourSize}B (${entry.ourSha256.slice(0, 12)}), firstDiffByte=${entry.firstDiffByte}`,
          );
          if (entry.cssDiff) {
            console.log(
              `       cssDiff@${entry.cssDiff.index}: orig=${JSON.stringify(entry.cssDiff.origSnippet)} ours=${JSON.stringify(entry.cssDiff.ourSnippet)}`,
            );
          }
        }
      }
    }
  }
  console.log(report.ok ? "OVERALL: PASS" : "OVERALL: FAIL");
}

function usageText() {
  return `Usage: check_parity.mjs [options]

Compare files produced by complock against original deadlockconfig.com files.

Options:
  --repo-dir <path>             Repository root (default: parent of scripts/)
  --live                        Fetch original references live from deadlockconfig.com / GitHub Releases
  --only <csv>                  Comma-separated groups: ${VALID_GROUPS.join(",")}
  --site-dir <path>             Staged _site directory (default: <repo-dir>/_site)
  --parts-dir <path>            Local directory of .z parts to verify offline
  --skip-large                  In --live mode, skip .z pieces larger than 20 MB (e.g. nocloth_dir)
  --diff-vpk <orig> <ours>      Compare two .vpk files directly entry-by-entry
  --json                        Output JSON report
  --verbose                     Print every individual passing check
  -h, --help                    Show this help text
`;
}

export function parseArgs(argv, defaultRepoDir) {
  const opts = {
    repoDir: defaultRepoDir,
    live: false,
    only: [...VALID_GROUPS],
    explicitSite: false,
    siteDir: null,
    partsDir: null,
    skipLarge: false,
    diffVpkPaths: null,
    json: false,
    verbose: false,
    help: false,
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "-h" || arg === "--help") {
      opts.help = true;
    } else if (arg === "--live") {
      opts.live = true;
    } else if (arg === "--skip-large") {
      opts.skipLarge = true;
    } else if (arg === "--json") {
      opts.json = true;
    } else if (arg === "--verbose") {
      opts.verbose = true;
    } else if (arg === "--repo-dir") {
      const val = argv[++i];
      if (!val) throw new Error("--repo-dir requires a path");
      opts.repoDir = val;
    } else if (arg === "--site-dir") {
      const val = argv[++i];
      if (!val) throw new Error("--site-dir requires a path");
      opts.siteDir = val;
    } else if (arg === "--parts-dir") {
      const val = argv[++i];
      if (!val) throw new Error("--parts-dir requires a path");
      opts.partsDir = val;
    } else if (arg === "--only") {
      const val = argv[++i];
      if (!val) throw new Error("--only requires a comma-separated list");
      const list = val
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
      if (list.length === 0) throw new Error("--only list cannot be empty");
      for (const item of list) {
        if (!VALID_GROUPS.includes(item)) {
          throw new Error(`Invalid --only group "${item}" (valid: ${VALID_GROUPS.join(", ")})`);
        }
      }
      opts.only = list;
      opts.explicitSite = list.includes("site");
    } else if (arg === "--diff-vpk") {
      const origPath = argv[++i];
      const ourPath = argv[++i];
      if (!origPath || !ourPath) {
        throw new Error("--diff-vpk requires two file paths: <orig.vpk> <ours.vpk>");
      }
      opts.diffVpkPaths = [origPath, ourPath];
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }
  return opts;
}

export async function main(argv = process.argv.slice(2)) {
  const defaultRepoDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
  let opts;
  try {
    opts = parseArgs(argv, defaultRepoDir);
  } catch (err) {
    console.error(`error: ${err.message}`);
    return 2;
  }

  if (opts.help) {
    console.log(usageText());
    return 0;
  }

  try {
    if (opts.diffVpkPaths) {
      const [origPath, ourPath] = opts.diffVpkPaths;
      const diff = diffVpk(fs.readFileSync(origPath), fs.readFileSync(ourPath));
      if (opts.json) {
        console.log(JSON.stringify(diff, null, 2));
      } else if (diff.identical) {
        console.log(
          `IDENTICAL: ${origPath} == ${ourPath} (${diff.origSize} bytes, sha256=${diff.origSha256})`,
        );
      } else {
        console.log(
          `MISMATCH: orig=${diff.origSize}B (${diff.origSha256.slice(0, 12)}) vs ours=${diff.ourSize}B (${diff.ourSha256.slice(0, 12)}), firstDiffByte=${diff.firstDiffByte}`,
        );
        if (diff.missingInOurs.length) console.log(`  missingInOurs: ${diff.missingInOurs.join(", ")}`);
        if (diff.extraInOurs.length) console.log(`  extraInOurs: ${diff.extraInOurs.join(", ")}`);
        for (const entry of diff.modifiedEntries) {
          console.log(
            `  modified ${entry.path}: orig=${entry.origSize}B (${entry.origSha256.slice(0, 12)}), ours=${entry.ourSize}B (${entry.ourSha256.slice(0, 12)}), firstDiffByte=${entry.firstDiffByte}`,
          );
          if (entry.cssDiff) {
            console.log(
              `    cssDiff@${entry.cssDiff.index}: orig=${JSON.stringify(entry.cssDiff.origSnippet)} ours=${JSON.stringify(entry.cssDiff.ourSnippet)}`,
            );
          }
        }
      }
      return diff.identical ? 0 : 1;
    }

    const report = await runParityCheck({
      repoDir: opts.repoDir,
      live: opts.live,
      only: opts.only,
      siteDir: opts.siteDir,
      explicitSite: opts.explicitSite,
      partsDir: opts.partsDir,
      skipLarge: opts.skipLarge,
    });
    if (opts.json) {
      console.log(JSON.stringify(report, null, 2));
    } else {
      printHumanReport(report, opts.verbose);
    }
    return report.ok ? 0 : 1;
  } catch (err) {
    if (opts.json) {
      console.log(JSON.stringify({ ok: false, error: err instanceof Error ? err.message : String(err) }, null, 2));
    } else {
      console.error(`error: ${err instanceof Error ? err.message : String(err)}`);
    }
    return 1;
  }
}

const isEntrypoint =
  process.argv[1] &&
  fs.realpathSync(fileURLToPath(import.meta.url)) === fs.realpathSync(path.resolve(process.argv[1]));

if (isEntrypoint) {
  main().then((code) => {
    process.exitCode = code;
  });
}
