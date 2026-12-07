import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { RATE, fromPcm16, parseWav, processSamples, soundStart, synth } from "./audio";
import { buildPak, crc32, encodeMp3, scanMp3, withInfoTag, type HitsoundTemplates } from "./vpk";

function makeWav(samples: Int16Array, rate = RATE): ArrayBuffer {
  const buf = new ArrayBuffer(44 + samples.byteLength);
  const dv = new DataView(buf);
  const u8 = new Uint8Array(buf);
  u8.set([82, 73, 70, 70], 0); // RIFF
  dv.setUint32(4, 36 + samples.byteLength, true);
  u8.set([87, 65, 86, 69], 8); // WAVE
  u8.set([102, 109, 116, 32], 12); // fmt
  dv.setUint32(16, 16, true);
  dv.setUint16(20, 1, true);
  dv.setUint16(22, 1, true);
  dv.setUint32(24, rate, true);
  dv.setUint32(28, rate * 2, true);
  dv.setUint16(32, 2, true);
  dv.setUint16(34, 16, true);
  u8.set([100, 97, 116, 97], 36); // data
  dv.setUint32(40, samples.byteLength, true);
  for (let i = 0; i < samples.length; i += 1) {
    dv.setInt16(44 + i * 2, samples[i] ?? 0, true);
  }
  return buf;
}

function parseVpkEntries(vpk: Uint8Array): Map<string, Uint8Array> {
  const dv = new DataView(vpk.buffer, vpk.byteOffset, vpk.byteLength);
  expect(dv.getUint32(0, true)).toBe(0x55aa1234);
  expect(dv.getUint32(4, true)).toBe(1);
  const treeLen = dv.getUint32(8, true);
  const dataStart = 12 + treeLen;
  const dec = new TextDecoder();
  const entries = new Map<string, Uint8Array>();

  let pos = 12;
  const readStr = () => {
    const end = vpk.indexOf(0, pos);
    expect(end).toBeGreaterThanOrEqual(pos);
    const s = dec.decode(vpk.subarray(pos, end));
    pos = end + 1;
    return s;
  };

  while (pos < dataStart) {
    const ext = readStr();
    if (!ext) break;
    while (pos < dataStart) {
      const dir = readStr();
      if (!dir) break;
      while (pos < dataStart) {
        const name = readStr();
        if (!name) break;
        const entryCrc = dv.getUint32(pos, true);
        const arch = dv.getUint16(pos + 6, true);
        const offset = dv.getUint32(pos + 8, true);
        const length = dv.getUint32(pos + 12, true);
        const term = dv.getUint16(pos + 16, true);
        pos += 18;
        expect(arch).toBe(0x7fff);
        expect(term).toBe(0xffff);
        const payload = vpk.subarray(dataStart + offset, dataStart + offset + length);
        expect(crc32(payload)).toBe(entryCrc);
        entries.set(`${dir}/${name}.${ext}`, payload);
      }
    }
  }
  expect(pos).toBe(dataStart);
  return entries;
}

describe("hitsound audio + VPK builder", () => {
  it("parses PCM16 WAV, detects soundStart, and trims cleanly", () => {
    const pcm = new Int16Array(500);
    for (let i = 200; i < 500; i += 1) pcm[i] = 12000;
    const parsed = parseWav(makeWav(pcm));
    expect(parsed).not.toBeNull();
    expect(parsed!.rate).toBe(RATE);
    const startIdx = soundStart(parsed!.channels[0]!);
    expect(startIdx).toBe(156);
    const trimmed = processSamples(parsed!.channels[0]!, 4, 10);
    expect(trimmed.length).toBeGreaterThan(0);
    expect(trimmed[0]).toBe(0);
  });

  it("encodes MP3 with LAME Info tag and builds valid 13-entry VPK from templates.json", () => {
    const tplPath = path.resolve(process.cwd(), "../data/hitsound/templates.json");
    const tpl = JSON.parse(fs.readFileSync(tplPath, "utf-8")) as HitsoundTemplates;
    const pcmPath = path.resolve(process.cwd(), "../data/hitsound/presets/quake-3.pcm");
    const bodySamples = fromPcm16(new Uint8Array(fs.readFileSync(pcmPath)));
    const headSamples = synth("ping");

    const rawMp3 = scanMp3(encodeMp3(bodySamples));
    const tagged = withInfoTag(rawMp3, bodySamples.length);
    expect(tagged.samples).toBe(bodySamples.length);

    const pak = buildPak(
      bodySamples,
      { db: -1.5, pitch: 1.05 },
      headSamples,
      { db: 2.0, pitch: 1.15 },
      tpl,
    );
    const entries = parseVpkEntries(pak.vpk);
    expect(entries.size).toBe(13);
    for (let i = 1; i <= 6; i += 1) {
      expect(entries.has(`sounds/hit_indicators/damage_send_default_0${i}.vsnd_c`)).toBe(true);
      expect(entries.has(`sounds/hit_indicators/damage_send_crit_0${i}.vsnd_c`)).toBe(true);
    }
    expect(entries.has("soundevents/damage.vsndevts_c")).toBe(true);
  });
});
