import { Mp3Encoder } from "@breezystack/lamejs";
import { BASE, RATE } from "./audio";

export interface HitsoundTemplates {
  vsnd: {
    base64: string;
    offsets: {
      samples: number;
      size: number;
      duration: number;
      curve: number;
    };
    rate: number;
    channels: number;
  };
  events: {
    base64: string;
    offsets: {
      "body.volume": number;
      "body.pitch": number;
      "body.duration": number;
      "head.send.volume": number;
      "head.send.pitch": number;
      "head.send.duration": number;
      "head.recv.volume": number;
      "head.recv.pitch": number;
      "head.recv.duration": number;
    };
  };
}

export interface SlotParams {
  db: number;
  pitch: number;
  duration: number;
}

export interface VpkEntryInput {
  path: string;
  data: Uint8Array;
}

const CRC_TABLE = (() => {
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

export function crc32(u8: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < u8.length; i += 1) {
    c = (CRC_TABLE[(c ^ (u8[i] ?? 0)) & 255] ?? 0) ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function concat(parts: Uint8Array[]): Uint8Array {
  let total = 0;
  for (const p of parts) total += p.length;
  const out = new Uint8Array(total);
  let offset = 0;
  for (const p of parts) {
    out.set(p, offset);
    offset += p.length;
  }
  return out;
}

function decodeBase64(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) out[i] = bin.charCodeAt(i);
  return out;
}

export function encodeMp3(samples: Float32Array): Uint8Array {
  const enc = new Mp3Encoder(1, RATE, 128);
  const pcm = new Int16Array(samples.length);
  for (let i = 0; i < samples.length; i += 1) {
    const v = Math.max(-1, Math.min(1, samples[i] ?? 0));
    pcm[i] = v < 0 ? Math.round(v * 32768) : Math.round(v * 32767);
  }
  const parts: Uint8Array[] = [];
  for (let i = 0; i < pcm.length; i += 1152) {
    const chunk = enc.encodeBuffer(pcm.subarray(i, i + 1152));
    if (chunk.length > 0) parts.push(new Uint8Array(chunk));
  }
  const flushed = enc.flush();
  if (flushed.length > 0) parts.push(new Uint8Array(flushed));
  return concat(parts);
}

const KBPS = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320];

export function scanMp3(u8: Uint8Array): { audio: Uint8Array; frames: number; samples: number } {
  let i = 0;
  let frames = 0;
  let start = -1;
  while (i + 4 <= u8.length) {
    const b0 = u8[i] ?? 0;
    const b1 = u8[i + 1] ?? 0;
    const b2 = u8[i + 2] ?? 0;
    if (b0 === 0xff && (b1 & 0xe0) === 0xe0) {
      const ver = (b1 >> 3) & 3;
      const layer = (b1 >> 1) & 3;
      const br = b2 >> 4;
      const sr = (b2 >> 2) & 3;
      const pad = (b2 >> 1) & 1;
      if (ver === 3 && layer === 1 && br > 0 && br < 15 && sr === 0) {
        const len = Math.floor((144000 * (KBPS[br] ?? 0)) / RATE) + pad;
        if (i + len > u8.length) break;
        if (start < 0) start = i;
        frames += 1;
        i += len;
        continue;
      }
    }
    if (start >= 0) break;
    i += 1;
  }
  if (start < 0 || !frames) throw new Error("The MP3 encoder produced no audio frames.");
  return { audio: u8.slice(start, i), frames, samples: frames * 1152 };
}

const ENC_DELAY = 576;

function crc16(u8: Uint8Array, n: number): number {
  let c = 0;
  for (let i = 0; i < n; i += 1) {
    c ^= u8[i] ?? 0;
    for (let k = 0; k < 8; k += 1) {
      c = c & 1 ? (c >>> 1) ^ 0xa001 : c >>> 1;
    }
  }
  return c;
}

export function withInfoTag(
  mp3: { audio: Uint8Array; frames: number; samples: number },
  inputSamples: number,
): { audio: Uint8Array; frames: number; samples: number } {
  const len = Math.floor((144000 * 128) / RATE);
  const f = new Uint8Array(len);
  const dv = new DataView(f.buffer);
  f.set(mp3.audio.subarray(0, 4));
  f[2] = (9 << 4) | ((f[2] ?? 0) & 0x0c);
  const mono = ((f[3] ?? 0) >> 6) === 3;
  const p = 4 + (mono ? 17 : 32);
  const total = len + mp3.audio.length;
  const padding = Math.max(0, mp3.frames * 1152 - ENC_DELAY - inputSamples);

  f.set([73, 110, 102, 111], p);
  dv.setUint32(p + 4, 15);
  dv.setUint32(p + 8, mp3.frames);
  dv.setUint32(p + 12, total);
  for (let i = 0; i < 100; i += 1) f[p + 16 + i] = Math.floor((i * 256) / 100);
  dv.setUint32(p + 116, 0);

  const q = p + 120;
  f.set([76, 65, 77, 69, 51, 46, 49, 48, 48], q);
  f[q + 9] = 0x01;
  f[q + 20] = 128;
  f[q + 21] = ENC_DELAY >> 4;
  f[q + 22] = ((ENC_DELAY & 15) << 4) | (padding >> 8);
  f[q + 23] = padding & 255;
  dv.setUint32(q + 28, total);
  dv.setUint16(q + 34, crc16(f, q + 34));
  return { audio: concat([f, mp3.audio]), frames: mp3.frames + 1, samples: inputSamples };
}

export function buildVsnd(
  mp3: { audio: Uint8Array; samples: number },
  tplVsnd: HitsoundTemplates["vsnd"],
): Uint8Array {
  const t = decodeBase64(tplVsnd.base64);
  const o = tplVsnd.offsets;
  const out = new Uint8Array(t.length + mp3.audio.length);
  out.set(t);
  out.set(mp3.audio, t.length);
  const dv = new DataView(out.buffer);
  const dur = mp3.samples / RATE;
  // Leading resource size stays the template's size because Source 2 counts blocks before the MP3 stream.
  dv.setUint32(o.samples, mp3.samples, true);
  dv.setUint32(o.size, mp3.audio.length, true);
  dv.setFloat64(o.duration, dur, true);
  dv.setFloat32(o.curve, dur, true);
  return out;
}

export function buildEvents(
  body: SlotParams,
  head: SlotParams,
  tplEvents: HitsoundTemplates["events"],
): Uint8Array {
  const out = decodeBase64(tplEvents.base64);
  const o = tplEvents.offsets;
  const dv = new DataView(out.buffer);
  const put = (k: keyof typeof o, v: number) => dv.setFloat64(o[k], v, true);
  put("body.volume", BASE.body + body.db);
  put("body.pitch", body.pitch);
  put("body.duration", body.duration / body.pitch);
  put("head.send.volume", BASE.headSend + head.db);
  put("head.send.pitch", head.pitch);
  put("head.send.duration", head.duration / head.pitch);
  put("head.recv.volume", BASE.headRecv + head.db);
  put("head.recv.pitch", head.pitch);
  put("head.recv.duration", head.duration / head.pitch);
  return out;
}

export function buildVpk(files: VpkEntryInput[]): Uint8Array {
  const enc = new TextEncoder();
  const groups = new Map<string, Map<string, { name: string; data: Uint8Array }[]>>();
  for (const f of files) {
    const slash = f.path.lastIndexOf("/");
    const dot = f.path.lastIndexOf(".");
    const ext = f.path.slice(dot + 1);
    const dir = f.path.slice(0, slash);
    const name = f.path.slice(slash + 1, dot);
    let g = groups.get(ext);
    if (!g) {
      g = new Map();
      groups.set(ext, g);
    }
    let list = g.get(dir);
    if (!list) {
      list = [];
      g.set(dir, list);
    }
    list.push({ name, data: f.data });
  }

  const tree: Uint8Array[] = [];
  const blobs: Uint8Array[] = [];
  let offset = 0;
  const pushStr = (s: string) => {
    tree.push(enc.encode(s), new Uint8Array([0]));
  };

  for (const [ext, dirs] of [...groups].sort((a, b) => (a[0] < b[0] ? -1 : 1))) {
    pushStr(ext);
    for (const [dir, list] of [...dirs].sort((a, b) => (a[0] < b[0] ? -1 : 1))) {
      pushStr(dir);
      for (const f of list.sort((a, b) => (a.name < b.name ? -1 : 1))) {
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
      tree.push(new Uint8Array([0]));
    }
    tree.push(new Uint8Array([0]));
  }
  tree.push(new Uint8Array([0]));

  const t = concat(tree);
  const h = new DataView(new ArrayBuffer(12));
  h.setUint32(0, 0x55aa1234, true);
  h.setUint32(4, 1, true);
  h.setUint32(8, t.length, true);
  return concat([new Uint8Array(h.buffer), t, ...blobs]);
}

export function buildPak(
  bodySamples: Float32Array,
  bodySet: { db: number; pitch: number },
  headSamples: Float32Array,
  headSet: { db: number; pitch: number },
  tpl: HitsoundTemplates,
): { vpk: Uint8Array; bodyDuration: number; headDuration: number } {
  const make = (samples: Float32Array) => {
    const mp3 = withInfoTag(scanMp3(encodeMp3(samples)), samples.length);
    return { vsnd: buildVsnd(mp3, tpl.vsnd), duration: mp3.samples / RATE };
  };
  const b = make(bodySamples);
  const h = make(headSamples);
  const files: VpkEntryInput[] = [];
  for (let i = 1; i <= 6; i += 1) {
    files.push({ path: `sounds/hit_indicators/damage_send_default_0${i}.vsnd_c`, data: b.vsnd });
    files.push({ path: `sounds/hit_indicators/damage_send_crit_0${i}.vsnd_c`, data: h.vsnd });
  }
  files.push({
    path: "soundevents/damage.vsndevts_c",
    data: buildEvents(
      { db: bodySet.db, pitch: bodySet.pitch, duration: b.duration },
      { db: headSet.db, pitch: headSet.pitch, duration: h.duration },
      tpl.events,
    ),
  });
  return { vpk: buildVpk(files), bodyDuration: b.duration, headDuration: h.duration };
}
