<script lang="ts">
  import {
    SegmentedControl,
    SegmentedControlIndicator,
    SegmentedControlItem,
  } from "@ui-sdk/svelte/segmented-control";
  import {
    Slider,
    SliderControl,
    SliderIndicator,
    SliderThumb,
    SliderTrack,
  } from "@ui-sdk/svelte/slider";
  import { Switch, SwitchThumb } from "@ui-sdk/svelte/switch";
  import type { HpBarOptions } from "../lib/hpbars";
  import {
    COLORS,
    MOVE,
    away,
    eq,
    moved,
    reach,
    type ControlRowDef,
    type MovePartId,
  } from "../lib/controls";

  interface Props {
    row: ControlRowDef;
    resolved: HpBarOptions;
    maxHealth: number;
    onSet: (key: keyof HpBarOptions, val: unknown) => void;
    onSetAll: (vals: Partial<HpBarOptions>) => void;
    onMoveTo: (part: MovePartId, x: number, y: number) => void;
    onSetMaxHealth: (max: number) => void;
  }

  let { row, resolved, maxHealth, onSet, onSetAll, onMoveTo, onSetMaxHealth }: Props = $props();

  const asNumber = (v: number | number[]) => (Array.isArray(v) ? (v[0] ?? 0) : v);

  const visible = $derived.by(() => {
    if (!("when" in row) || !row.when) return true;
    return row.when(resolved);
  });

  function updateSeg(val: string | null) {
    if (val === null || row.type !== "seg") return;
    if (row.state === "max") {
      onSetMaxHealth(Number(val));
      return;
    }
    if (!row.key) return;
    if (row.key === "num") {
      onSetAll({ num: val as HpBarOptions["num"], numX: 0, numY: 0 });
      return;
    }
    onSet(row.key, val);
  }
</script>

{#if visible}
  {#if row.type === "note"}
    <p class="hb-note">{row.text}</p>
  {:else if row.type === "check"}
    <div class="hb-row">
      <label class="hb-toggle">
        <span>{row.label}</span>
        <Switch
          checked={Boolean(resolved[row.key])}
          onCheckedChange={(checked) => onSet(row.key, checked)}
        >
          <SwitchThumb />
        </Switch>
      </label>
    </div>
  {:else if row.type === "move"}
    {@const keys = MOVE[row.part]}
    {@const limX = reach(row.part)[0]}
    {@const limY = reach(row.part)[1]}
    {@const curX = Number(resolved[keys[0]])}
    {@const curY = Number(resolved[keys[1]])}
    <div class="hb-row hb-move">
      <div class="hb-label">
        <span>{row.label}</span>
        {#if moved(resolved, row.part)}
          <button type="button" class="hb-reset" onclick={() => onMoveTo(row.part, 0, 0)}>
            Reset
          </button>
        {/if}
      </div>

      <div class="hb-axis">
        <span aria-hidden="true">&#x2194;</span>
        <Slider
          value={curX}
          min={-limX}
          max={limX}
          step={0.5}
          onValueChange={(v) => onMoveTo(row.part, asNumber(v), curY)}
        >
          <SliderControl>
            <SliderTrack>
              <SliderIndicator />
              <SliderThumb aria-label={`${row.label} left or right`} />
            </SliderTrack>
          </SliderControl>
        </Slider>
        <output>{away(curX, 0)}</output>
      </div>

      <div class="hb-axis">
        <span aria-hidden="true">&#x2195;</span>
        <Slider
          value={-curY}
          min={-limY}
          max={limY}
          step={0.5}
          onValueChange={(v) => onMoveTo(row.part, curX, -asNumber(v))}
        >
          <SliderControl>
            <SliderTrack>
              <SliderIndicator />
              <SliderThumb aria-label={`${row.label} down or up`} />
            </SliderTrack>
          </SliderControl>
        </Slider>
        <output>{away(curY, 1)}</output>
      </div>
    </div>
  {:else if row.type === "seg"}
    {@const currentVal = row.state === "max" ? String(maxHealth) : String(resolved[row.key!])}
    <div class="hb-row">
      <div class="hb-label"><span>{row.label}</span></div>
      <SegmentedControl
        class="hb-seg-grid"
        aria-label={row.label}
        value={currentVal}
        onValueChange={updateSeg}
      >
        <SegmentedControlIndicator />
        {#each row.options as [opVal, opLabel] (String(opVal))}
          <SegmentedControlItem value={String(opVal)}>{opLabel}</SegmentedControlItem>
        {/each}
      </SegmentedControl>
    </div>
  {:else if row.type === "color"}
    {@const curHex = String(resolved[row.key]).toUpperCase()}
    {@const isListed = COLORS.some((c) => eq(c, curHex))}
    <div class="hb-row">
      <div class="hb-label"><span>{row.label}</span></div>
      <div class="hb-swatches" role="group" aria-label={row.label}>
        {#each COLORS as colorHex (colorHex)}
          <button
            type="button"
            aria-label={colorHex}
            aria-pressed={eq(colorHex, curHex) ? "true" : "false"}
            style={`--c:${colorHex}`}
            onclick={() => onSet(row.key, colorHex)}
          ></button>
        {/each}
        <label class:on={!isListed} style={`--c:${curHex}`}>
          <input
            type="color"
            aria-label={`${row.label}: any color`}
            value={curHex.toLowerCase()}
            oninput={(e) => onSet(row.key, e.currentTarget.value.toUpperCase())}
          />
        </label>
      </div>
    </div>
  {:else}
    {@const numVal = Number(resolved[row.key])}
    <div class="hb-row">
      <div class="hb-label">
        <span>{row.label}</span>
        <output>{Math.round(numVal * 100) / 100}{row.unit === undefined ? " px" : row.unit}</output>
      </div>
      <Slider
        value={numVal}
        min={row.min}
        max={row.max}
        step={row.step}
        onValueChange={(v) => onSet(row.key, asNumber(v))}
      >
        <SliderControl>
          <SliderTrack>
            <SliderIndicator />
            <SliderThumb aria-label={row.label} />
          </SliderTrack>
        </SliderControl>
      </Slider>
    </div>
  {/if}
{/if}
