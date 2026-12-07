<script lang="ts">
  import { Button } from "@ui-sdk/svelte/button";
  import { Field, FieldLabel } from "@ui-sdk/svelte/field";
  import {
    Slider,
    SliderControl,
    SliderIndicator,
    SliderThumb,
    SliderTrack,
    SliderValue,
  } from "@ui-sdk/svelte/slider";
  import { RATE, soundStart } from "../lib/audio";
  import Waveform from "./Waveform.svelte";

  export interface SlotConfig {
    key: "body" | "head";
    title: string;
    hint: string;
    sourceId: string;
    db: number;
    pitch: number;
    startMs: number;
    endMs: number;
  }

  interface Props {
    slot: SlotConfig;
    sourceName: string;
    raw: Float32Array;
    playMs: number | null;
    onPlay: () => void;
    onUpdate: (patch: Partial<SlotConfig>) => void;
  }

  const MIN_GAP_MS = 5;

  let { slot, sourceName, raw, playMs, onPlay, onUpdate }: Props = $props();

  const totalMs = $derived(Math.max(MIN_GAP_MS, (raw.length / RATE) * 1000));
  const clippedDuration = $derived(Math.max(0, slot.endMs - slot.startMs));

  const asNumber = (v: number | number[]) => (Array.isArray(v) ? (v[0] ?? 0) : v);

  function setRegion(nextStart: number | null, nextEnd: number | null) {
    let s = slot.startMs;
    let e = slot.endMs;
    if (nextStart != null) {
      s = Math.max(0, Math.min(nextStart, e - MIN_GAP_MS));
    }
    if (nextEnd != null) {
      e = Math.min(totalMs, Math.max(nextEnd, s + MIN_GAP_MS));
    }
    onUpdate({ startMs: s, endMs: e });
  }

  function cutLeadingSilence() {
    const ms = (soundStart(raw) / RATE) * 1000;
    const clamped = Math.min(ms, Math.max(0, slot.endMs - MIN_GAP_MS));
    setRegion(clamped, null);
  }

  function resetWholeFile() {
    onUpdate({ startMs: 0, endMs: totalMs });
  }
</script>

<section class="panel" aria-labelledby={`slot-title-${slot.key}`}>
  <div class="slot-head">
    <h2 id={`slot-title-${slot.key}`}>{slot.title}</h2>
    <div class="slot-src">
      {sourceName} · {clippedDuration.toFixed(0)} ms of {totalMs.toFixed(0)} ms
    </div>
  </div>
  <p class="note">
    {slot.hint} Pick a sound with its {slot.key === "body" ? "Body" : "Head"} button, then drag the
    markers to choose where it starts and stops.
  </p>

  <Waveform
    {raw}
    name={sourceName}
    startMs={slot.startMs}
    endMs={slot.endMs}
    {playMs}
    onChangeRegion={setRegion}
  />

  <div class="controls-grid">
    <Field>
      <Slider
        value={slot.startMs}
        min={0}
        max={Math.max(0, slot.endMs - MIN_GAP_MS)}
        step={0.5}
        format={(v) => `${v.toFixed(1)} ms`}
        onValueChange={(v) => setRegion(asNumber(v), null)}
      >
        <div class="slider-row">
          <FieldLabel>{slot.title} Start</FieldLabel>
          <SliderValue />
        </div>
        <SliderControl>
          <SliderTrack>
            <SliderIndicator />
            <SliderThumb aria-label={`${slot.title} Start`} />
          </SliderTrack>
        </SliderControl>
      </Slider>
    </Field>

    <Field>
      <Slider
        value={slot.endMs}
        min={Math.min(totalMs, slot.startMs + MIN_GAP_MS)}
        max={totalMs}
        step={0.5}
        format={(v) => `${v.toFixed(1)} ms`}
        onValueChange={(v) => setRegion(null, asNumber(v))}
      >
        <div class="slider-row">
          <FieldLabel>{slot.title} End</FieldLabel>
          <SliderValue />
        </div>
        <SliderControl>
          <SliderTrack>
            <SliderIndicator />
            <SliderThumb aria-label={`${slot.title} End`} />
          </SliderTrack>
        </SliderControl>
      </Slider>
    </Field>

    <Field>
      <Slider
        value={slot.db}
        min={-12}
        max={12}
        step={0.5}
        format={(v) => `${v > 0 ? "+" : ""}${v.toFixed(1)} dB`}
        onValueChange={(v) => onUpdate({ db: asNumber(v) })}
      >
        <div class="slider-row">
          <FieldLabel>{slot.title} Volume</FieldLabel>
          <SliderValue />
        </div>
        <SliderControl>
          <SliderTrack>
            <SliderIndicator />
            <SliderThumb aria-label={`${slot.title} Volume`} />
          </SliderTrack>
        </SliderControl>
      </Slider>
    </Field>

    <Field>
      <Slider
        value={slot.pitch}
        min={0.5}
        max={1.5}
        step={0.05}
        format={(v) => `${v.toFixed(2)}×`}
        onValueChange={(v) => onUpdate({ pitch: asNumber(v) })}
      >
        <div class="slider-row">
          <FieldLabel>{slot.title} Pitch</FieldLabel>
          <SliderValue />
        </div>
        <SliderControl>
          <SliderTrack>
            <SliderIndicator />
            <SliderThumb aria-label={`${slot.title} Pitch`} />
          </SliderTrack>
        </SliderControl>
      </Slider>
    </Field>
  </div>

  <div class="play-row">
    <Button onclick={onPlay}>▶ Play {slot.title.toLowerCase()}</Button>
    <Button onclick={cutLeadingSilence}>Cut silence ({slot.title.toLowerCase()})</Button>
    <Button onclick={resetWholeFile}>Use whole file ({slot.title.toLowerCase()})</Button>
  </div>
</section>
