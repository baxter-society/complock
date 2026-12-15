export const RATE = 44100;
export const BASE = { body: 6.3, headSend: 6.3, headRecv: 4.5 } as const;

export interface DecodedAudio {
  rate: number;
  channels: Float32Array[];
}

export function fromPcm16(bytes: Uint8Array): Float32Array {
  const usable = bytes.byteLength - (bytes.byteLength & 1);
  const view = new DataView(bytes.buffer, bytes.byteOffset, usable);
  const count = usable >> 1;
  const out = new Float32Array(count);
  for (let i = 0; i < count; i += 1) {
    out[i] = view.getInt16(i * 2, true) / 32768;
  }
  return out;
}

export function synth(kind: "tick" | "ping"): Float32Array {
  const n = Math.round((kind === "tick" ? 0.07 : 0.16) * RATE);
  const s = new Float32Array(n);
  for (let i = 0; i < n; i += 1) {
    const t = i / RATE;
    s[i] =
      kind === "tick"
        ? 0.8 * Math.exp(-t * 70) * Math.sin(2 * Math.PI * 1500 * t) +
          0.25 * Math.exp(-t * 300) * Math.sin(2 * Math.PI * 3200 * t)
        : 0.7 *
          Math.exp(-t * 26) *
          (Math.sin(2 * Math.PI * 2350 * t) + 0.35 * Math.sin(2 * Math.PI * 4700 * t));
  }
  return s;
}

export function parseWav(buf: ArrayBuffer): DecodedAudio | null {
  const dv = new DataView(buf);
  const u8 = new Uint8Array(buf);
  const tag = (o: number) =>
    String.fromCharCode(u8[o] ?? 0, u8[o + 1] ?? 0, u8[o + 2] ?? 0, u8[o + 3] ?? 0);
  if (buf.byteLength < 12 || tag(0) !== "RIFF" || tag(8) !== "WAVE") return null;

  let fmt: {
    tag: number;
    ch: number;
    rate: number;
    align: number;
    bits: number;
    body: number;
    len: number;
  } | null = null;
  let data: { off: number; len: number } | null = null;

  for (let o = 12; o + 8 <= buf.byteLength; ) {
    const id = tag(o);
    const len = dv.getUint32(o + 4, true);
    const body = o + 8;
    if (id === "fmt " && body + 16 <= buf.byteLength) {
      fmt = {
        tag: dv.getUint16(body, true),
        ch: dv.getUint16(body + 2, true),
        rate: dv.getUint32(body + 4, true),
        align: dv.getUint16(body + 12, true),
        bits: dv.getUint16(body + 14, true),
        body,
        len,
      };
    } else if (id === "data") {
      data = { off: body, len: Math.min(len, buf.byteLength - body) };
    }
    o = body + len + (len & 1);
  }
  if (!fmt || !data || !fmt.ch || !fmt.rate) return null;

  let formatTag = fmt.tag;
  if (formatTag === 0xfffe && fmt.len >= 40 && fmt.body + 26 <= buf.byteLength) {
    formatTag = dv.getUint16(fmt.body + 24, true);
  }
  const ch = fmt.ch;
  const out: Float32Array[] = [];
  if (formatTag === 1 || formatTag === 3) {
    const bps = fmt.bits / 8;
    if (!bps) return null;
    const frames = Math.floor(data.len / (bps * ch));
    for (let c = 0; c < ch; c += 1) out.push(new Float32Array(frames));
    for (let i = 0; i < frames; i += 1) {
      for (let c = 0; c < ch; c += 1) {
        const p = data.off + (i * ch + c) * bps;
        let v: number;
        if (formatTag === 3) {
          v = bps === 8 ? dv.getFloat64(p, true) : dv.getFloat32(p, true);
        } else if (bps === 1) {
          v = ((u8[p] ?? 128) - 128) / 128;
        } else if (bps === 2) {
          v = dv.getInt16(p, true) / 32768;
        } else if (bps === 3) {
          const b0 = u8[p] ?? 0;
          const b1 = u8[p + 1] ?? 0;
          const b2 = u8[p + 2] ?? 0;
          v = (((b0 | (b1 << 8) | (b2 << 16)) << 8) >> 8) / 8388608;
        } else {
          v = dv.getInt32(p, true) / 2147483648;
        }
        const chan = out[c];
        if (chan) chan[i] = v;
      }
    }
    return { rate: fmt.rate, channels: out };
  }
  if (formatTag === 2) return decodeMsAdpcm(dv, fmt, data);
  return null;
}

function decodeMsAdpcm(
  dv: DataView,
  fmt: { ch: number; rate: number; align: number; body: number; len: number },
  data: { off: number; len: number },
): DecodedAudio | null {
  const ADAPT = [230, 230, 230, 230, 307, 409, 512, 614, 768, 614, 512, 409, 307, 230, 230, 230];
  let coefs: [number, number][] = [
    [256, 0],
    [512, -256],
    [0, 0],
    [192, 64],
    [240, 0],
    [460, -208],
    [392, -232],
  ];
  let spb = 0;
  if (fmt.len >= 22) {
    spb = dv.getUint16(fmt.body + 18, true);
    const n = dv.getUint16(fmt.body + 20, true);
    if (n > 0 && fmt.len >= 22 + n * 4) {
      coefs = [];
      for (let i = 0; i < n; i += 1) {
        coefs.push([
          dv.getInt16(fmt.body + 22 + i * 4, true),
          dv.getInt16(fmt.body + 24 + i * 4, true),
        ]);
      }
    }
  }
  const ch = fmt.ch;
  const align = fmt.align;
  if (!align) return null;
  if (!spb) spb = Math.floor(((align - 7 * ch) * 8) / (4 * ch)) + 2;
  const blocks = Math.floor(data.len / align);
  const out: Float32Array[] = [];
  for (let c = 0; c < ch; c += 1) out.push(new Float32Array(blocks * spb));
  const clamp = (v: number) => (v > 32767 ? 32767 : v < -32768 ? -32768 : v);

  for (let b = 0; b < blocks; b += 1) {
    let p = data.off + b * align;
    const st: { co: [number, number]; delta: number; s1: number; s2: number }[] = [];
    for (let c = 0; c < ch; c += 1) {
      const idx = Math.min(dv.getUint8(p + c), coefs.length - 1);
      st.push({ co: coefs[idx] ?? [256, 0], delta: 0, s1: 0, s2: 0 });
    }
    p += ch;
    for (let c = 0; c < ch; c += 1) {
      const state = st[c];
      if (state) state.delta = dv.getInt16(p + c * 2, true);
    }
    p += 2 * ch;
    for (let c = 0; c < ch; c += 1) {
      const state = st[c];
      if (state) state.s1 = dv.getInt16(p + c * 2, true);
    }
    p += 2 * ch;
    for (let c = 0; c < ch; c += 1) {
      const state = st[c];
      if (state) state.s2 = dv.getInt16(p + c * 2, true);
    }
    p += 2 * ch;

    const base = b * spb;
    for (let c = 0; c < ch; c += 1) {
      const chan = out[c];
      const state = st[c];
      if (chan && state) {
        chan[base] = state.s2 / 32768;
        chan[base + 1] = state.s1 / 32768;
      }
    }
    let idx = 2;
    let c = 0;
    const end = data.off + (b + 1) * align;
    const step = (nib: number) => {
      const s = st[c];
      const chan = out[c];
      if (!s || !chan) return;
      const signed = nib >= 8 ? nib - 16 : nib;
      const pred = (s.s1 * s.co[0] + s.s2 * s.co[1]) >> 8;
      const sample = clamp(pred + signed * s.delta);
      s.s2 = s.s1;
      s.s1 = sample;
      s.delta = Math.max(16, (s.delta * (ADAPT[nib] ?? 230)) >> 8);
      chan[base + idx] = sample / 32768;
      c += 1;
      if (c === ch) {
        c = 0;
        idx += 1;
      }
    };
    while (p < end && idx < spb) {
      const byte = dv.getUint8(p++);
      step(byte >> 4);
      if (idx < spb) step(byte & 15);
    }
  }
  return { rate: fmt.rate, channels: out };
}

export function toMono44k(d: DecodedAudio): Float32Array {
  const n = d.channels[0]?.length ?? 0;
  if (d.rate === RATE && d.channels.length === 1 && d.channels[0]) {
    return d.channels[0];
  }
  const mono = new Float32Array(n);
  const k = d.channels.length;
  for (let c = 0; c < k; c += 1) {
    const ch = d.channels[c];
    if (!ch) continue;
    for (let i = 0; i < n; i += 1) {
      mono[i] = (mono[i] ?? 0) + (ch[i] ?? 0) / k;
    }
  }
  if (d.rate === RATE) return mono;
  const ratio = d.rate / RATE;
  const m = Math.max(1, Math.round(n / ratio));
  const out = new Float32Array(m);
  for (let i = 0; i < m; i += 1) {
    const pos = i * ratio;
    const j = Math.floor(pos);
    const f = pos - j;
    const s0 = mono[j] ?? 0;
    const s1 = mono[Math.min(j + 1, n - 1)] ?? s0;
    out[i] = s0 * (1 - f) + s1 * f;
  }
  return out;
}

export async function decodeAny(buf: ArrayBuffer): Promise<Float32Array> {
  let d: DecodedAudio | null = null;
  try {
    d = parseWav(buf);
  } catch {
    d = null;
  }
  if (!d) {
    const ctx = new OfflineAudioContext(1, 1, RATE);
    const ab = await ctx.decodeAudioData(buf.slice(0));
    d = {
      rate: ab.sampleRate,
      channels: Array.from({ length: ab.numberOfChannels }, (_, i) =>
        ab.getChannelData(i).slice(),
      ),
    };
  }
  if (!d.channels[0] || d.channels[0].length === 0) {
    throw new Error("The file has no audio.");
  }
  if (d.rate !== RATE && typeof OfflineAudioContext !== "undefined") {
    const len = d.channels[0].length;
    const outLen = Math.max(1, Math.ceil((len * RATE) / d.rate));
    const ctx = new OfflineAudioContext(1, outLen, RATE);
    const ab = ctx.createBuffer(d.channels.length, len, d.rate);
    d.channels.forEach((c, i) => ab.copyToChannel(new Float32Array(c), i));
    const src = ctx.createBufferSource();
    src.buffer = ab;
    src.connect(ctx.destination);
    src.start();
    return (await ctx.startRendering()).getChannelData(0).slice();
  }
  return toMono44k(d);
}

// First sample louder than -50 dBFS minus 1 ms so leading silence trims without clipping transients.
export function soundStart(raw: Float32Array): number {
  let i = 0;
  while (i < raw.length && Math.abs(raw[i] ?? 0) < 0.00316) i += 1;
  return i >= raw.length ? 0 : Math.max(0, i - 44);
}

export function processSamples(
  raw: Float32Array,
  startMs: number,
  endMs: number | null,
): Float32Array {
  const start = Math.min(raw.length - 1, Math.max(0, Math.round((startMs / 1000) * RATE)));
  const endAt = endMs == null ? raw.length : Math.round((endMs / 1000) * RATE);
  const end = Math.min(raw.length, Math.max(start + 1, endAt));
  const out = raw.slice(start, end);
  if (start > 0) {
    const f = Math.min(out.length, Math.round(0.001 * RATE));
    for (let k = 0; k < f; k += 1) out[k] = (out[k] ?? 0) * (k / f);
  }
  if (end < raw.length) {
    const f = Math.min(out.length, Math.round(0.005 * RATE));
    for (let k = 0; k < f; k += 1) {
      const idx = out.length - 1 - k;
      out[idx] = (out[idx] ?? 0) * (k / f);
    }
  }
  return out;
}
