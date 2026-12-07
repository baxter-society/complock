<script lang="ts">
  import { Button } from "@ui-sdk/svelte/button";
  import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from "@ui-sdk/svelte/collapsible";
  import { Field, FieldLabel } from "@ui-sdk/svelte/field";
  import { Input } from "@ui-sdk/svelte/input";
  import {
    Popover,
    PopoverClose,
    PopoverContent,
    PopoverTitle,
    PopoverTrigger,
  } from "@ui-sdk/svelte/popover";
  import { BASE_PAK, buildPak, rules, type HpBarStyle } from "../lib/hpbars";
  import { toHash, validatePakName } from "../lib/controls";
  import { cleanSearchParams, type ShivSession } from "../../lib/shivBridge";

  interface Props {
    open: boolean;
    style: HpBarStyle;
    shivSession: ShivSession | null;
    shivConnected: boolean;
    shivSending: boolean;
    onOpenChange: (open: boolean) => void;
    onSendToShiv: () => Promise<string | null>;
  }

  let {
    open,
    style,
    shivSession,
    shivConnected,
    shivSending,
    onOpenChange,
    onSendToShiv,
  }: Props = $props();

  let pakName = $state("pak05_dir.vpk");
  let statusMsg = $state("");
  let statusKind = $state<"" | "ok" | "bad">("");
  let rulesOpen = $state(false);
  let basePakCache: Uint8Array | null = null;
  let building = $state(false);

  const formattedRules = $derived.by(() => {
    const r = rules(style);
    return r ? r.replace(/\}/g, "}\n").replace(/\*\//, "*/\n") : "None: this style adds no rules.";
  });

  function shareLink(): string {
    const hash = toHash(style);
    const search = cleanSearchParams(location.search);
    return `${location.origin}${location.pathname}${search}${hash ? `#${hash}` : ""}`;
  }

  async function handleSend() {
    statusKind = "";
    statusMsg = "Building and sending to Shiv…";
    const msg = await onSendToShiv();
    if (msg) {
      statusKind = msg.startsWith("Updated") || msg.startsWith("Installed") ? "ok" : "bad";
      statusMsg = msg;
    }
  }

  async function ensureBasePak(): Promise<Uint8Array> {
    if (basePakCache) return basePakCache;
    const resp = await fetch(BASE_PAK);
    if (!resp.ok) throw new Error(`base.vpk didn't load (${resp.status})`);
    basePakCache = new Uint8Array(await resp.arrayBuffer());
    return basePakCache;
  }

  async function handleDownload() {
    const name = pakName.trim().toLowerCase();
    if (!validatePakName(name)) {
      statusKind = "bad";
      statusMsg = 'Use a name like pak05_dir.vpk: "pak", two digits, then "_dir.vpk".';
      return;
    }
    building = true;
    statusKind = "";
    statusMsg = "Building…";
    try {
      const base = await ensureBasePak();
      const out = buildPak(base, style);
      const copy = new Uint8Array(out.byteLength);
      copy.set(out);
      const blob = new Blob([copy], { type: "application/octet-stream" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = name;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
      statusKind = "ok";
      statusMsg = `Built ${name} (${(out.byteLength / 1024).toFixed(1)} KB). Put it in addons and restart Deadlock.`;
    } catch (err) {
      statusKind = "bad";
      statusMsg = err instanceof Error ? err.message : String(err);
    } finally {
      building = false;
    }
  }

  async function handleCopyLink() {
    const url = shareLink();
    try {
      await navigator.clipboard.writeText(url);
      statusKind = "ok";
      statusMsg = "Link copied.";
    } catch {
      statusKind = "";
      statusMsg = url;
    }
  }
</script>

<Popover bind:open={() => open, onOpenChange}>
  <PopoverTrigger class={shivSession ? "hb-quiet" : "hb-primary"}>Download</PopoverTrigger>
  <PopoverContent class="hb-get-pop" side="bottom" align="end" sideOffset={10}>
    <div class="hb-get-head">
      <div class="hb-get-title">
        <PopoverTitle>Download</PopoverTitle>
        {#if shivConnected}
          <span class="hb-shiv-pill">Connected to Shiv</span>
        {/if}
      </div>
      <PopoverClose class="hb-x" aria-label="Close download panel">&#215;</PopoverClose>
    </div>
    <div class="hb-rows">
      <Field class="hb-field">
        <FieldLabel>Addon file name</FieldLabel>
        <Input
          value={pakName}
          spellcheck={false}
          autocomplete="off"
          oninput={(e) => (pakName = e.currentTarget.value)}
        />
      </Field>

      <div class="hb-buttons">
        {#if shivSession}
          <Button class="hb-primary" disabled={shivSending} onclick={handleSend}>
            {shivSending ? "Sending…" : "Send to Shiv"}
          </Button>
        {/if}
        <Button class={shivSession ? "hb-quiet" : "hb-primary"} disabled={building} onclick={handleDownload}>
          {building ? "Building…" : "Download pak"}
        </Button>
        <Button class="hb-quiet" onclick={handleCopyLink}>Copy link</Button>
      </div>

      <p class={`hb-status ${statusKind}`} role="status">{statusMsg}</p>

      <ol class="hb-steps">
        <li>Put the <code>.vpk</code> in <code>Deadlock\game\citadel\addons</code>.</li>
        <li>Use your current HP Bars pak's name to replace it, or a free <code>pakNN</code> number.</li>
        <li>Restart Deadlock.</li>
      </ol>

      <Collapsible bind:open={rulesOpen}>
        <CollapsibleTrigger class="hb-rules-trigger">
          {rulesOpen ? "▾" : "▸"} Rules this style adds
        </CollapsibleTrigger>
        <CollapsiblePanel>
          <pre class="hb-rules-pre">{formattedRules}</pre>
        </CollapsiblePanel>
      </Collapsible>
    </div>
  </PopoverContent>
</Popover>
