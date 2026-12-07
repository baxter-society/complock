<script lang="ts">
  import { RATE } from "../lib/audio";

  interface Props {
    raw: Float32Array;
    name: string;
    startMs: number;
    endMs: number;
    playMs: number | null;
    onChangeRegion: (startMs: number | null, endMs: number | null) => void;
  }

  let { raw, name, startMs, endMs, playMs, onChangeRegion }: Props = $props();

  let canvas: HTMLCanvasElement | undefined = $state();
  let width = $state(0);
  let drag: "start" | "end" | null = null;

  const totalMs = $derived((raw.length / RATE) * 1000);

  function paint() {
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const w = Math.round(rect.width);
    const h = Math.round(rect.height);
    if (w <= 0 || h <= 0) return;

    const dpr = Math.max(1, window.devicePixelRatio || 1);
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
    }
    const g = canvas.getContext("2d");
    if (!g) return;

    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, w, h);

    const css = getComputedStyle(document.documentElement);
    const col = (token: string, fallback: string) => css.getPropertyValue(token).trim() || fallback;
    const waveCol = col("--wave", "#f1f1ee");
    const dimCol = col("--wave-dim", "#363e4b");
    const accentCol = col("--accent", "#ff7a33");
    const panelCol = col("--panel", "#161a20");
    const fgCol = col("--ui-foreground", "#f1f1ee");

    const xOf = (ms: number) => (totalMs > 0 ? (ms / totalMs) * w : 0);
    const sx = xOf(startMs);
    const ex = xOf(endMs);

    g.fillStyle = panelCol;
    g.globalAlpha = 0.65;
    g.fillRect(sx, 0, Math.max(0, ex - sx), h);
    g.globalAlpha = 1;

    for (let x = 0; x < w; x += 1) {
      const a = Math.floor((x / w) * raw.length);
      const b = Math.max(a + 1, Math.floor(((x + 1) / w) * raw.length));
      let peak = 0;
      for (let i = a; i < b && i < raw.length; i += 1) {
        const abs = Math.abs(raw[i] ?? 0);
        if (abs > peak) peak = abs;
      }
      const hh = Math.max(1, peak * (h - 14));
      g.fillStyle = x >= sx && x < ex ? waveCol : dimCol;
      g.fillRect(x, (h - hh) / 2, 1, hh);
    }

    g.fillStyle = accentCol;
    for (const [x, dir] of [
      [sx, 1],
      [ex, -1],
    ] as const) {
      const cx = Math.max(1, Math.min(w - 1, x));
      g.fillRect(cx - 1, 0, 2, h);
      g.beginPath();
      g.moveTo(cx, 0);
      g.lineTo(cx + 9 * dir, 0);
      g.lineTo(cx, 11);
      g.closePath();
      g.fill();
      g.beginPath();
      g.moveTo(cx, h);
      g.lineTo(cx + 9 * dir, h);
      g.lineTo(cx, h - 11);
      g.closePath();
      g.fill();
    }

    if (playMs != null) {
      g.fillStyle = fgCol;
      g.fillRect(Math.round(xOf(playMs)), 0, 1, h);
    }
  }

  $effect(() => {
    void raw;
    void startMs;
    void endMs;
    void playMs;
    void width;
    paint();
  });

  $effect(() => {
    if (!canvas) return;
    const observer = new ResizeObserver(() => {
      if (canvas) width = canvas.clientWidth;
    });
    observer.observe(canvas);
    return () => observer.disconnect();
  });

  function msAt(event: PointerEvent): number {
    if (!canvas || totalMs <= 0) return 0;
    const rect = canvas.getBoundingClientRect();
    return Math.max(0, Math.min(totalMs, ((event.clientX - rect.left) / rect.width) * totalMs));
  }

  function pxPerMs(): number {
    if (!canvas || totalMs <= 0) return 1;
    return canvas.getBoundingClientRect().width / totalMs;
  }

  function onPointerDown(event: PointerEvent) {
    if (!canvas) return;
    const ms = msAt(event);
    const ds = Math.abs(ms - startMs);
    const de = Math.abs(ms - endMs);
    drag = ds < de || (ds === de && ms < startMs) ? "start" : "end";
    if (Math.min(ds, de) * pxPerMs() > 12) {
      onChangeRegion(drag === "start" ? ms : null, drag === "end" ? ms : null);
    }
    canvas.setPointerCapture(event.pointerId);
    event.preventDefault();
  }

  function onPointerMove(event: PointerEvent) {
    if (!canvas) return;
    const ms = msAt(event);
    if (drag) {
      onChangeRegion(drag === "start" ? ms : null, drag === "end" ? ms : null);
      return;
    }
    canvas.style.cursor =
      Math.min(Math.abs(ms - startMs), Math.abs(ms - endMs)) * pxPerMs() <= 12
        ? "ew-resize"
        : "pointer";
  }

  function stopDrag() {
    drag = null;
  }
</script>

<div class="wave-wrap" role="region" aria-label={`Waveform of ${name}. Drag markers or use Start and End sliders to trim.`}>
  <canvas
    bind:this={canvas}
    class="wave-canvas"
    onpointerdown={onPointerDown}
    onpointermove={onPointerMove}
    onpointerup={stopDrag}
    onpointercancel={stopDrag}
  ></canvas>
</div>
