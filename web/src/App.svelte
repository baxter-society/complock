<script lang="ts">
  import { Button } from "@ui-sdk/svelte/button";
  import { Field, FieldError, FieldLabel } from "@ui-sdk/svelte/field";
  import {
    createFileInputController,
    FileInput,
    FileInputDropzone,
    FileInputTrigger,
  } from "@ui-sdk/svelte/file-input";
  import { Input } from "@ui-sdk/svelte/input";
  import { onMount } from "svelte";
  import SlotCard, { type SlotConfig } from "./components/SlotCard.svelte";
  import {
    decodeAny,
    fromPcm16,
    processSamples,
    RATE,
    soundStart,
    synth,
  } from "./lib/audio";
  import { buildPak, type HitsoundTemplates } from "./lib/vpk";
  import { withBase } from "./lib/baseUrl";
  import {
    probeShiv,
    readShivSession,
    sendPakToShiv,
    type ShivSession,
  } from "./lib/shivBridge";

  interface PresetManifestEntry {
    id: string;
    name: string;
    file: string;
    bytes: number;
    durationMs: number;
    sha256: string;
  }

  interface SoundEntry {
    id: string;
    name: string;
    fileUrl?: string;
    durationMs: number | null;
    raw: Float32Array | null;
    loading: boolean;
    error: string | null;
  }

  const tickRaw = synth("tick");
  const pingRaw = synth("ping");

  let library = $state<SoundEntry[]>([
    {
      id: "tick",
      name: "Built-in tick",
      durationMs: Math.round((tickRaw.length / RATE) * 1000),
      raw: tickRaw,
      loading: false,
      error: null,
    },
    {
      id: "ping",
      name: "Built-in ping",
      durationMs: Math.round((pingRaw.length / RATE) * 1000),
      raw: pingRaw,
      loading: false,
      error: null,
    },
  ]);

  let bodySlot = $state<SlotConfig>({
    key: "body",
    title: "Body shot",
    hint: "Plays when you hit a hero's body.",
    sourceId: "tick",
    db: 0,
    pitch: 1,
    startMs: (soundStart(tickRaw) / RATE) * 1000,
    endMs: (tickRaw.length / RATE) * 1000,
  });

  let headSlot = $state<SlotConfig>({
    key: "head",
    title: "Headshot",
    hint: "Plays when you land a headshot.",
    sourceId: "ping",
    db: 0,
    pitch: 1,
    startMs: (soundStart(pingRaw) / RATE) * 1000,
    endMs: (pingRaw.length / RATE) * 1000,
  });

  let playPos = $state<{ body: number | null; head: number | null }>({
    body: null,
    head: null,
  });

  let pakName = $state("pak15_dir.vpk");
  let statusMsg = $state("");
  let statusKind = $state<"" | "ok" | "bad">("");
  let presetsError = $state("");
  let templatesCache: HitsoundTemplates | null = null;
  let shivSession = $state<ShivSession | null>(null);
  let shivConnected = $state(false);
  let shivSending = $state(false);
  let audioCtx: AudioContext | null = null;
  const animHandles = { body: 0, head: 0 };
  const inflightLoads = new Map<string, Promise<Float32Array>>();
  const processedFiles = new WeakSet<File>();
  const fileController = createFileInputController();

  onMount(async () => {
    const session = readShivSession();
    shivSession = session;
    if (session) {
      void probeShiv(session).then((ok) => {
        shivConnected = ok;
      });
    }

    try {
      const resp = await fetch(withBase("/hitsound/presets.json"));
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      const items = (await resp.json()) as PresetManifestEntry[];
      const remoteEntries: SoundEntry[] = items.map((item) => ({
        id: item.id,
        name: item.name,
        fileUrl: withBase(item.file),
        durationMs: item.durationMs,
        raw: null,
        loading: false,
        error: null,
      }));
      library = [...remoteEntries, ...library];
    } catch (err) {
      presetsError = `Could not load preset index (${err instanceof Error ? err.message : String(err)}). Built-in and custom audio still work.`;
    }
  });

  function findSound(id: string): SoundEntry {
    return library.find((x) => x.id === id) ?? library[0]!;
  }

  async function ensureSoundLoaded(id: string): Promise<Float32Array> {
    const entry = findSound(id);
    if (entry.raw) return entry.raw;
    if (!entry.fileUrl) {
      throw new Error("Sound has no audio source.");
    }
    const existing = inflightLoads.get(id);
    if (existing) return existing;

    entry.loading = true;
    entry.error = null;

    const promise = (async () => {
      try {
        const resp = await fetch(entry.fileUrl!);
        if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
        const bytes = new Uint8Array(await resp.arrayBuffer());
        const decoded = fromPcm16(bytes);
        entry.raw = decoded;
        entry.durationMs = Math.round((decoded.length / RATE) * 1000);
        return decoded;
      } catch (err) {
        entry.error = `Download failed (${err instanceof Error ? err.message : String(err)})`;
        throw err;
      } finally {
        entry.loading = false;
        inflightLoads.delete(id);
      }
    })();

    inflightLoads.set(id, promise);
    return promise;
  }

  function playSamples(samples: Float32Array, db: number, pitch: number): { at: number; length: number } {
    audioCtx = audioCtx ?? new AudioContext();
    if (audioCtx.state === "suspended") {
      void audioCtx.resume();
    }
    const buf = audioCtx.createBuffer(1, samples.length, RATE);
    buf.copyToChannel(new Float32Array(samples), 0);
    const src = audioCtx.createBufferSource();
    src.buffer = buf;
    src.playbackRate.value = pitch;
    const gain = audioCtx.createGain();
    gain.gain.value = Math.pow(10, db / 20);
    src.connect(gain).connect(audioCtx.destination);
    const at = audioCtx.currentTime + 0.015;
    src.start(at);
    return { at, length: samples.length / RATE / pitch };
  }

  async function previewLibraryItem(entry: SoundEntry) {
    try {
      const raw = await ensureSoundLoaded(entry.id);
      const start = soundStart(raw);
      playSamples(raw.subarray(start), 0, 1);
    } catch {
      // Error already surfaced inline on entry.error.
    }
  }

  async function assignToSlot(slotKey: "body" | "head", entry: SoundEntry) {
    try {
      const raw = await ensureSoundLoaded(entry.id);
      const startMs = (soundStart(raw) / RATE) * 1000;
      const endMs = (raw.length / RATE) * 1000;
      if (slotKey === "body") {
        bodySlot = { ...bodySlot, sourceId: entry.id, startMs, endMs };
      } else {
        headSlot = { ...headSlot, sourceId: entry.id, startMs, endMs };
      }
    } catch {
      // Error surfaced on entry.error.
    }
  }

  function playSlot(slotKey: "body" | "head") {
    const slot = slotKey === "body" ? bodySlot : headSlot;
    const src = findSound(slot.sourceId);
    if (!src.raw || !audioCtx && typeof AudioContext === "undefined") return;
    const trimmed = processSamples(src.raw, slot.startMs, slot.endMs);
    const playback = playSamples(trimmed, slot.db, slot.pitch);
    const from = slot.startMs;
    const span = slot.endMs - slot.startMs;

    cancelAnimationFrame(animHandles[slotKey]);
    const tick = () => {
      if (!audioCtx) return;
      const t = (audioCtx.currentTime - playback.at) / playback.length;
      if (t >= 1) {
        playPos = { ...playPos, [slotKey]: null };
        return;
      }
      playPos = { ...playPos, [slotKey]: t < 0 ? from : from + t * span };
      animHandles[slotKey] = requestAnimationFrame(tick);
    };
    animHandles[slotKey] = requestAnimationFrame(tick);
  }

  async function handleCustomFiles(files: File[]) {
    const fresh = files.filter((f) => !processedFiles.has(f));
    if (fresh.length === 0) return;

    for (const file of fresh) {
      processedFiles.add(file);
      const id = `custom-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      const item: SoundEntry = {
        id,
        name: file.name,
        durationMs: null,
        raw: null,
        loading: true,
        error: null,
      };
      library = [item, ...library];
      const target = findSound(id);
      try {
        const decoded = await decodeAny(await file.arrayBuffer());
        target.raw = decoded;
        target.durationMs = Math.round((decoded.length / RATE) * 1000);
      } catch {
        target.error = "Couldn't read this file. Try a 16-bit WAV or standard MP3/OGG.";
      } finally {
        target.loading = false;
      }
    }
    fileController.clear();
  }

  const pakValid = $derived(/^pak\d{2}_dir\.vpk$/i.test(pakName.trim()));

  async function buildVpkBytes(): Promise<Uint8Array> {
    if (!templatesCache) {
      const resp = await fetch(withBase("/hitsound/templates.json"));
      if (!resp.ok) throw new Error(`Failed loading templates.json (HTTP ${resp.status})`);
      templatesCache = (await resp.json()) as HitsoundTemplates;
    }
    const [bodyRaw, headRaw] = await Promise.all([
      ensureSoundLoaded(bodySlot.sourceId),
      ensureSoundLoaded(headSlot.sourceId),
    ]);
    const bodySamples = processSamples(bodyRaw, bodySlot.startMs, bodySlot.endMs);
    const headSamples = processSamples(headRaw, headSlot.startMs, headSlot.endMs);

    const { vpk } = buildPak(
      bodySamples,
      { db: bodySlot.db, pitch: bodySlot.pitch },
      headSamples,
      { db: headSlot.db, pitch: headSlot.pitch },
      templatesCache,
    );
    return vpk;
  }

  async function buildAndDownload() {
    const cleanName = pakName.trim().toLowerCase();
    if (!/^pak\d{2}_dir\.vpk$/.test(cleanName)) {
      statusKind = "bad";
      statusMsg = 'Use a name like pak15_dir.vpk: "pak", two digits, then "_dir.vpk".';
      return;
    }

    statusKind = "";
    statusMsg = "Loading templates and encoding MP3/VPK…";

    try {
      const vpk = await buildVpkBytes();

      const copy = new Uint8Array(vpk.byteLength);
      copy.set(vpk);
      const blob = new Blob([copy], { type: "application/octet-stream" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = cleanName;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);

      statusKind = "ok";
      statusMsg = `Built ${cleanName} (${(vpk.byteLength / 1024).toFixed(1)} KB). Drop it into Deadlock\\game\\citadel\\addons or Shiv.`;
    } catch (err) {
      statusKind = "bad";
      statusMsg = `Build failed: ${err instanceof Error ? err.message : String(err)}`;
    }
  }

  async function buildAndSendToShiv() {
    if (!shivSession) return;
    shivSending = true;
    statusKind = "";
    statusMsg = "Encoding MP3/VPK and sending to Shiv…";
    try {
      const vpk = await buildVpkBytes();
      const res = await sendPakToShiv(shivSession, "hitsound", vpk);
      if (res.ok) {
        shivConnected = true;
        const verb = res.action === "updated" ? "Updated" : "Installed";
        const where = res.pak ? ` (${res.pak})` : "";
        statusKind = "ok";
        statusMsg = `${verb} ${res.name ?? "Hitsound"}${where} directly in Shiv.`;
      } else {
        statusKind = "bad";
        statusMsg = res.error ?? "Failed sending pak to Shiv.";
      }
    } catch (err) {
      statusKind = "bad";
      statusMsg = `Build failed: ${err instanceof Error ? err.message : String(err)}`;
    } finally {
      shivSending = false;
    }
  }

  const bodySource = $derived(findSound(bodySlot.sourceId));
  const headSource = $derived(findSound(headSlot.sourceId));
</script>

<main class="page">
  <header class="topbar">
    <div class="brand">
      <span class="kicker">CompLock Mirror · Svelte 5 + ui-sdk</span>
      <h1>Hitsound Builder</h1>
      <p class="sub">
        Pick a preset (downloaded on demand) or drop any audio file, trim and tune body/headshot
        levels, and export a ready <code>pakXX_dir.vpk</code> directly in your browser.
      </p>
    </div>
    <nav class="nav-links" aria-label="Mirror endpoints">
      <a href={withBase("/hpbars/")}>HP Bar Builder</a>
      <a href={withBase("/pack-data.json")}>pack-data.json</a>
      <a href={withBase("/meta.json")}>meta.json</a>
      <a href={withBase("/hitsound/presets.json")}>presets.json</a>
    </nav>
  </header>

  <div class="workbench">
    <aside class="panel" aria-labelledby="lib-heading">
      <h2 id="lib-heading">Sound Library</h2>
      <p class="note">
        Presets download only when you play or assign them. Drop custom WAV, MP3, OGG, or FLAC
        files below.
      </p>

      <FileInput
        multiple
        controller={fileController}
        accept={["audio/*", ".wav", ".mp3", ".ogg", ".flac", ".m4a", ".opus", ".aac"]}
        onValueChange={handleCustomFiles}
      >
        <FileInputDropzone>
          <p><strong>Drop audio files here</strong> or paste from clipboard</p>
          <FileInputTrigger>Browse Audio Files</FileInputTrigger>
        </FileInputDropzone>
      </FileInput>

      {#if presetsError}
        <p class="status bad">{presetsError}</p>
      {/if}

      <div class="lib-head">
        <span class="label">Sounds ({library.length})</span>
        <span class="label">On-demand R2</span>
      </div>

      <ul class="lib">
        {#each library as entry (entry.id)}
          <li>
            <Button
              class="btn-compact"
              aria-label={`Play ${entry.name}`}
              disabled={entry.loading}
              onclick={() => previewLibraryItem(entry)}
            >
              {entry.loading ? "…" : "▶"}
            </Button>
            <div class="lib-info">
              <span class="lib-name" title={entry.name}>{entry.name}</span>
              <span class="lib-meta">
                {#if entry.loading}
                  downloading…
                {:else if entry.durationMs != null}
                  {entry.durationMs} ms{entry.raw ? "" : " · remote"}
                {:else}
                  custom
                {/if}
              </span>
            </div>
            <div class="lib-use">
              <Button
                class={`btn-compact ${bodySlot.sourceId === entry.id ? "btn-active" : ""}`}
                aria-label={`Use ${entry.name} for Body`}
                aria-pressed={bodySlot.sourceId === entry.id}
                disabled={entry.loading || !!entry.error}
                onclick={() => assignToSlot("body", entry)}
              >
                Body
              </Button>
              <Button
                class={`btn-compact ${headSlot.sourceId === entry.id ? "btn-active" : ""}`}
                aria-label={`Use ${entry.name} for Head`}
                aria-pressed={headSlot.sourceId === entry.id}
                disabled={entry.loading || !!entry.error}
                onclick={() => assignToSlot("head", entry)}
              >
                Head
              </Button>
            </div>
            {#if entry.error}
              <div class="lib-err">{entry.error}</div>
            {/if}
          </li>
        {/each}
      </ul>
    </aside>

    <div class="slots">
      <SlotCard
        slot={bodySlot}
        sourceName={bodySource.name}
        raw={bodySource.raw ?? tickRaw}
        playMs={playPos.body}
        onPlay={() => playSlot("body")}
        onUpdate={(patch) => (bodySlot = { ...bodySlot, ...patch })}
      />

      <SlotCard
        slot={headSlot}
        sourceName={headSource.name}
        raw={headSource.raw ?? pingRaw}
        playMs={playPos.head}
        onPlay={() => playSlot("head")}
        onUpdate={(patch) => (headSlot = { ...headSlot, ...patch })}
      />

      <section class="panel build-panel" aria-labelledby="build-heading">
        <div class="build-head">
          <h2 id="build-heading">Export Mod Pak</h2>
          {#if shivConnected}
            <span class="shiv-pill">Connected to Shiv</span>
          {/if}
        </div>
        <p class="note">
          Place the downloaded <code>.vpk</code> in <code>Deadlock\game\citadel\addons</code>, or
          click <strong>Send to Shiv</strong> when opened from Shiv.
        </p>

        <div class="build-row">
          <Field name="pakname" invalid={!pakValid ? true : undefined}>
            <FieldLabel>Pak filename</FieldLabel>
            <Input
              bind:value={pakName}
              placeholder="pak15_dir.vpk"
              spellcheck={false}
              autocomplete="off"
            />
            {#if !pakValid}
              <FieldError match>Use pakXX_dir.vpk (two digits).</FieldError>
            {/if}
          </Field>

          {#if shivSession}
            <Button
              class="btn-primary"
              disabled={shivSending}
              pendingAnnouncement="Sending hitsound pak to Shiv"
              onclick={buildAndSendToShiv}
            >
              {shivSending ? "Sending…" : "Send to Shiv"}
            </Button>
          {/if}

          <Button
            class={shivSession ? "" : "btn-primary"}
            disabled={!pakValid}
            pendingAnnouncement="Building hitsound pak"
            onclick={buildAndDownload}
          >
            Build &amp; Download .vpk
          </Button>
        </div>

        {#if !shivSession}
          <p class="note subtle">
            Tip: Open Hitsound Builder via CompLock → <em>Click here to generate</em> in Shiv to
            enable one-click <strong>Send to Shiv</strong> updates.
          </p>
        {/if}

        {#if statusMsg}
          <p class={`status ${statusKind}`} role="status">{statusMsg}</p>
        {/if}
      </section>
    </div>
  </div>
</main>
