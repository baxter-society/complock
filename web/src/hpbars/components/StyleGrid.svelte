<script lang="ts">
  import { PRESETS, type HpBarStyle } from "../lib/hpbars";
  import { REST, same } from "../lib/controls";
  import { barExtent, drawBar } from "../lib/paint";

  interface Props {
    style: HpBarStyle;
    redrawTick: number;
    onPick: (presetStyle: HpBarStyle) => void;
  }

  let { style, redrawTick, onPick }: Props = $props();

  let canvases: Array<HTMLCanvasElement | undefined> = $state([]);
  let containerEl: HTMLDivElement | undefined = $state();

  function drawAllThumbs() {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    PRESETS.forEach((pr, i) => {
      const c = canvases[i];
      if (!c) return;
      const w = 104;
      const h = 42;
      const e = barExtent(pr.o, "enemy", REST);
      const z = Math.min(w / (e[2] - e[0] + 8), h / (e[3] - e[1] + 6), 1.5);
      const x = c.getContext("2d");
      if (!x) return;
      c.width = Math.round(w * dpr);
      c.height = Math.round(h * dpr);
      x.setTransform(
        z * dpr,
        0,
        0,
        z * dpr,
        (w / 2 - ((e[0] + e[2]) / 2) * z) * dpr,
        (h / 2 - ((e[1] + e[3]) / 2) * z) * dpr,
      );
      drawBar(x, pr.o, "enemy", REST);
    });
  }

  $effect(() => {
    void redrawTick;
    void canvases.length;
    drawAllThumbs();
  });

  $effect(() => {
    if (!containerEl) return;
    const ro = new ResizeObserver(() => drawAllThumbs());
    ro.observe(containerEl);
    return () => ro.disconnect();
  });
</script>

<div class="hb-styles" role="group" aria-label="Styles" bind:this={containerEl}>
  {#each PRESETS as preset, idx (preset.id)}
    <button
      type="button"
      class="hb-style"
      aria-pressed={same(style, preset.o) ? "true" : "false"}
      onclick={() => onPick(preset.o)}
    >
      <canvas bind:this={canvases[idx]} aria-hidden="true"></canvas>
      <span>{preset.title}</span>
    </button>
  {/each}
</div>
