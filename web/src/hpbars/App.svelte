<script lang="ts">
  import { Button } from "@ui-sdk/svelte/button";
  import {
    SegmentedControl,
    SegmentedControlIndicator,
    SegmentedControlItem,
  } from "@ui-sdk/svelte/segmented-control";
  import { onDestroy, onMount, untrack } from "svelte";
  import { withBase } from "../lib/baseUrl";
  import {
    probeShiv,
    readShivSession,
    sendPakToShiv,
    type ShivSession,
  } from "../lib/shivBridge";
  import ControlRow from "./components/ControlRow.svelte";
  import DownloadPopover from "./components/DownloadPopover.svelte";
  import StyleGrid from "./components/StyleGrid.svelte";
  import {
    BY_KEY,
    GRAB,
    LOW,
    MENU,
    MOVE,
    NAMES,
    PART,
    PARTS,
    PART_SWITCH,
    REST,
    clamp,
    eq,
    fromHash,
    isPartOff,
    moveText,
    reach,
    same,
    toHash,
    type MovePartId,
    type PartId,
    type PreviewState,
    type Side,
  } from "./lib/controls";
  import {
    BASE_PAK,
    DEF,
    PRESETS,
    buildPak,
    options,
    type HpBarOptions,
    type HpBarStyle,
  } from "./lib/hpbars";
  import {
    H as BAR_WIN_H,
    W as BAR_WIN_W,
    barExtent,
    barZones,
    drawBar,
    loadDigits,
    onDigitsReady,
    onFlameReady,
    type BarZone,
  } from "./lib/paint";
  import { HP_SCENE } from "./lib/scene";
  import {
    createViewer,
    selectSpot,
    type BarFrame,
    type HpViewerHandle,
  } from "./lib/viewer";

  interface BoxRect {
    x: number;
    y: number;
    w: number;
    h: number;
  }

  interface DragState {
    part: MovePartId;
    x: number;
    y: number;
    s: number;
    v: [number, number];
    home: BarZone;
    box: BoxRect;
    moved: boolean;
    gx: number | null;
    gy: number | null;
  }

  const STEPS = [3, 4, 6, 8, 10, 12, 14, 16];
  const MID = BAR_WIN_W / 2;

  function union(zs: readonly BoxRect[]): BoxRect {
    let x0 = 1e9;
    let y0 = 1e9;
    let x1 = -1e9;
    let y1 = -1e9;
    for (const z of zs) {
      x0 = Math.min(x0, z.x);
      y0 = Math.min(y0, z.y);
      x1 = Math.max(x1, z.x + z.w);
      y1 = Math.max(y1, z.y + z.h);
    }
    return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
  }

  const FRAME: readonly [number, number, number, number] = (() => {
    const u = union(
      barZones(
        { w: 84, h: 14, outline: 3, numSize: 24, pip: 8 },
        "enemy",
        { ...REST, crit: true },
      ),
    );
    return [u.x - 6, u.y - 6, u.x + u.w + 20, u.y + u.h + 6];
  })();
  const BOUNDS: readonly [number, number, number, number] = [
    FRAME[0],
    FRAME[1] - 12,
    FRAME[2],
    FRAME[3] + 12,
  ];

  function seenKey(key: string): boolean {
    try {
      return Boolean(localStorage.getItem(`hb-${key}`));
    } catch {
      return false;
    }
  }

  function markKey(key: string) {
    try {
      localStorage.setItem(`hb-${key}`, "1");
    } catch {
      /* ignore private browsing restrictions */
    }
  }

  function boxStyle(r: BoxRect, f: BarFrame, pad: number): string {
    const tx = f.x + r.x * f.s - pad;
    const ty = f.y + r.y * f.s - pad;
    const w = r.w * f.s + 2 * pad;
    const h = r.h * f.s + 2 * pad;
    return `transform:translate(${tx}px,${ty}px);width:${w}px;height:${h}px;`;
  }

  let style = $state<HpBarStyle>(
    typeof window !== "undefined" ? fromHash(window.location.hash) : {},
  );
  let side = $state<Side>("enemy");
  let editing = $state(false);
  let sel = $state<PartId | null>(null);
  let getOpen = $state(false);
  let maxHealth = $state(3000);
  let thumbsTick = $state(0);

  let shivSession = $state<ShivSession | null>(null);
  let shivConnected = $state(false);
  let shivSending = $state(false);
  let shivToast = $state<{ kind: "ok" | "bad" | ""; text: string } | null>(null);
  let basePakCache: Uint8Array | null = null;
  let toastTimer = 0;

  let tour = $state<0 | 1 | 2>(!seenKey("hint") ? 1 : !seenKey("parts") ? 2 : 0);
  let undimmed = $state(false);
  let ready = $state(false);

  const resolved = $derived(options(style));
  const panelTitle = $derived(sel ? PART[sel].title : "Styles");
  const activePart = $derived(sel ? PART[sel] : null);

  let appEl: HTMLElement | undefined = $state();
  let stageEl: HTMLDivElement | undefined = $state();
  let inspectorEl: HTMLElement | undefined = $state();
  let coachEl: HTMLParagraphElement | undefined = $state();

  let viewer: HpViewerHandle | null = null;
  let barCanvas: HTMLCanvasElement | null = null;
  let barK = 4;
  let barRect: [number, number, number, number] = [0, 0, BAR_WIN_W, BAR_WIN_H];

  let st: PreviewState = { ...REST };
  let animId = 0;
  let loopId = 0;
  let lastHit = 0;
  let lastT = 0;
  let hashTimer = 0;

  let hotZone: BarZone | null = null;
  let mv: DragState | null = null;

  // Declarative overlay state computed after each frame / edit
  let hotBoxStyle = $state<string | null>(null);
  let hotIsOff = $state(false);
  let hotLabel = $state("");
  let selBoxStyles = $state<string[]>([]);
  let ghostBoxStyle = $state<string | null>(null);
  let guideXStyle = $state<string | null>(null);
  let guideYStyle = $state<string | null>(null);
  let handleWStyle = $state<string | null>(null);
  let handleHStyle = $state<string | null>(null);

  let tourStep = $state<0 | 1 | 2>(0);
  let spotStyle = $state("");
  let ringStyle = $state<string | null>(null);
  let zoneStyles = $state<string[]>([]);
  let coachTitle = $state("");
  let coachSub = $state("");
  let coachStyle = $state("");
  let coachHidden = $state(false);

  let inspectorSheet = $state(false);
  let inspectorStyle = $state("");

  function zones(): BarZone[] {
    return barZones(style, side, st);
  }

  function container(): BoxRect {
    return union(zones().filter((z) => z.part === "bar" || z.part === "empty"));
  }

  function shown(): BoxRect {
    return union(zones().filter((z) => !z.off));
  }

  function zoneOf(part: MovePartId, opts?: HpBarStyle): BarZone | undefined {
    const zs = barZones(opts ?? style, side, st);
    if (part === "bar") {
      const u = union(zs.filter((z) => z.part === "bar" || z.part === "empty"));
      return { part: "bar", ...u };
    }
    return zs.find((z) => z.part === part);
  }

  function menuRects(): BarZone[] {
    if (sel === "bar" || sel === "colors") {
      return [{ part: "bar", ...container() }];
    }
    const mine =
      sel === "number"
        ? ["number"]
        : sel === "extras"
          ? ["stamina", "icon"]
          : sel === "critical"
            ? ["crit", "assa"]
            : [];
    return zones().filter((z) => !z.off && mine.includes(z.part));
  }

  function frameOf(): BarFrame | null {
    return viewer?.webgl && viewer.barFrame ? viewer.barFrame() : null;
  }

  function wantK(): number {
    const f = frameOf();
    if (!f) return 4;
    const k = f.s * Math.min(2, window.devicePixelRatio || 1) * 1.1;
    let i = 0;
    while (i < STEPS.length - 1 && (STEPS[i] ?? 16) < k) i++;
    return STEPS[i] ?? 16;
  }

  function paintBar(k?: number) {
    if (!barCanvas) return;
    const e = barExtent(style, side, st);
    const pad = 6 + resolved.glow * 2.6;
    const x0 = Math.floor(e[0] - pad);
    const y0 = Math.floor(e[1] - pad);
    barRect = [x0, y0, Math.ceil(e[2] + pad) - x0, Math.ceil(e[3] + pad) - y0];
    barK = k ?? barK;
    while (barK > 3 && barRect[2] * barK > 4096) barK--;
    barCanvas.width = Math.max(1, Math.ceil(barRect[2] * barK));
    barCanvas.height = Math.max(1, Math.ceil(barRect[3] * barK));
    const c = barCanvas.getContext("2d");
    if (!c) return;
    c.setTransform(barK, 0, 0, barK, -barRect[0] * barK, -barRect[1] * barK);
    st.low = st.low || st.hp < LOW;
    drawBar(c, style, side, st);
    viewer?.setBar(barCanvas, barRect);
  }

  function playHit(now: number) {
    const dt = lastT ? (now - lastT) / 1000 : 0;
    const since = (now - lastHit) / 1000;
    lastT = now;
    if (since > 0.3) st.delta = Math.max(0, st.delta - dt * Math.max(12, st.delta * 3));
    st.hit = since < 0.9 || st.delta > 0;
    paintBar();
    animId = st.hit ? requestAnimationFrame(playHit) : 0;
  }

  function hit() {
    const dmg = 9;
    if (st.hp - dmg <= (loopId ? 12 : 0)) {
      st.hp = loopId ? REST.hp : 100;
      st.delta = 0;
      st.hit = false;
      st.low = false;
      paintBar();
      return;
    }
    st.hp -= dmg;
    st.delta += dmg;
    st.hit = true;
    lastHit = performance.now();
    if (!animId) {
      lastT = 0;
      animId = requestAnimationFrame(playHit);
    }
  }

  function runPreview() {
    if (loopId) {
      clearInterval(loopId);
      loopId = 0;
    }
    st = { ...REST, max: maxHealth };
    if (sel === "colors" || (sel === "number" && resolved.hitNum)) {
      loopId = window.setInterval(hit, 1100);
    }
    if (sel === "critical") {
      Object.assign(st, { crit: true, hp: 18, low: true, streak: true });
    }
    paintBar();
  }

  function setOpt(key: keyof HpBarOptions, v: unknown) {
    setAllOpts({ [key]: v } as Partial<HpBarOptions>);
  }

  function setAllOpts(vals: Partial<HpBarOptions>) {
    const next: Record<string, unknown> = { ...style };
    for (const [k, v] of Object.entries(vals)) {
      const key = k as keyof HpBarOptions;
      if (eq(v, DEF[key])) delete next[key];
      else next[key] = v;
    }
    style = next as HpBarStyle;
    scheduleHashSave();
    paintBar();
    place();
  }

  function moveTo(part: MovePartId, x: number, y: number) {
    const keys = MOVE[part];
    const R = reach(part);
    setAllOpts({
      [keys[0]]: Math.round(clamp(x, -R[0], R[0]) * 100) / 100 || 0,
      [keys[1]]: Math.round(clamp(y, -R[1], R[1]) * 100) / 100 || 0,
    } as Partial<HpBarOptions>);
  }

  function scheduleHashSave() {
    if (hashTimer) clearTimeout(hashTimer);
    hashTimer = window.setTimeout(() => {
      try {
        const hash = toHash(style);
        history.replaceState(
          null,
          "",
          location.pathname + location.search + (hash ? `#${hash}` : ""),
        );
      } catch {
        /* ignore history limits */
      }
    }, 250);
  }

  function endTour() {
    tour = 0;
    markKey("hint");
    markKey("parts");
    place();
  }

  function undim() {
    undimmed = true;
  }

  function selectPart(part: PartId | null) {
    sel = part;
    if (part && tour) endTour();
    runPreview();
    place();
  }

  function enterEdit(part: PartId | null) {
    editing = true;
    if (tour === 1) {
      tour = 2;
      markKey("hint");
    }
    viewer?.edit?.(true, FRAME);
    hotZone = null;
    selectPart(part);
    thumbsTick += 1;
  }

  function leaveEdit() {
    editing = false;
    selectPart(null);
    viewer?.edit?.(false);
    hotZone = null;
    place();
  }

  function pickPreset(presetStyle: HpBarStyle) {
    style = { ...presetStyle };
    scheduleHashSave();
    paintBar();
    place();
  }

  function stepPreset(d: number) {
    const curIdx = PRESETS.findIndex((p) => same(style, p.o));
    const idx = ((curIdx < 0 ? (d > 0 ? -1 : 0) : curIdx) + d + PRESETS.length) % PRESETS.length;
    const preset = PRESETS[idx];
    if (preset) pickPreset(preset.o);
  }

  function zoneAt(w: readonly [number, number], f: BarFrame): BarZone | null {
    const tol = 6 / f.s;
    for (const z of zones()) {
      if (w[0] >= z.x - tol && w[0] <= z.x + z.w + tol && w[1] >= z.y - tol && w[1] <= z.y + z.h + tol) {
        return z;
      }
    }
    return null;
  }

  function onBar(w: readonly [number, number], f: BarFrame): boolean {
    const u = shown();
    const tol = 10 / f.s;
    return (
      w[0] >= u.x - tol &&
      w[0] <= u.x + u.w + tol &&
      w[1] >= u.y - tol &&
      w[1] <= u.y + u.h + tol
    );
  }

  function place() {
    const f = frameOf();
    const moving = Boolean(f && viewer?.moving?.());
    const dragged = mv && mv.moved && f && !moving ? zoneOf(mv.part) ?? null : null;
    if (dragged) hotZone = dragged;

    if (f && hotZone && !moving) {
      hotBoxStyle = boxStyle(hotZone, f, 4);
      hotIsOff = Boolean(hotZone.off);
      if (dragged && mv) {
        hotLabel = moveText(resolved, mv.part);
      } else if (hotZone.part === "all") {
        hotLabel = "Edit";
      } else if (hotZone.off) {
        hotLabel = `Add ${NAMES[hotZone.part].toLowerCase()}`;
      } else {
        hotLabel =
          NAMES[hotZone.part] + (editing && GRAB[hotZone.part] ? " · drag to move" : "");
      }
    } else {
      hotBoxStyle = null;
      hotIsOff = false;
      hotLabel = "";
    }

    if (dragged && mv && f) {
      const keys = MOVE[mv.part];
      const hasMoved = Number(resolved[keys[0]]) !== 0 || Number(resolved[keys[1]]) !== 0;
      ghostBoxStyle = hasMoved ? boxStyle(mv.home, f, 4) : null;
      if (mv.gx !== null || mv.gy !== null) {
        const c0 = container();
        const u0 = union([c0, dragged]);
        guideXStyle =
          mv.gx !== null
            ? `transform:translate(${f.x + mv.gx * f.s}px,${f.y + (u0.y - 3) * f.s}px);height:${(u0.h + 6) * f.s}px;`
            : null;
        guideYStyle =
          mv.gy !== null
            ? `transform:translate(${f.x + (u0.x - 3) * f.s}px,${f.y + mv.gy * f.s}px);width:${(u0.w + 6) * f.s}px;`
            : null;
      } else {
        guideXStyle = null;
        guideYStyle = null;
      }
    } else {
      ghostBoxStyle = null;
      guideXStyle = null;
      guideYStyle = null;
    }

    const mr = f && editing && sel && !moving ? menuRects() : [];
    selBoxStyles = f ? mr.map((r) => boxStyle(r, f, 4)) : [];

    if (f && editing && sel === "bar" && !moving) {
      const c = container();
      handleWStyle = `transform:translate(${f.x + (c.x + c.w) * f.s + 4}px,${f.y + (c.y + c.h / 2) * f.s}px);`;
      handleHStyle = `transform:translate(${f.x + (c.x + c.w / 2) * f.s}px,${f.y + (c.y + c.h) * f.s + 4}px);`;
    } else {
      handleWStyle = null;
      handleHStyle = null;
    }

    const nextStep: 0 | 1 | 2 =
      !f || !ready || moving ? 0 : tour === 1 && !editing ? 1 : tour === 2 && editing && !sel ? 2 : 0;
    tourStep = nextStep;
    if (nextStep && f) {
      const u = shown();
      if (nextStep === 1) {
        ringStyle = boxStyle(u, f, 10);
        const sx = f.x + (u.x + u.w / 2) * f.s;
        const sy = f.y + (u.y + u.h / 2) * f.s;
        const sr = Math.max(u.w, u.h) * f.s * 0.5 + 60;
        spotStyle = `--x:${sx}px;--y:${sy}px;--r:${sr}px;`;
        zoneStyles = [];
        coachTitle = "Click the bar";
        coachSub = "to pick a style and change its parts";
      } else {
        ringStyle = null;
        zoneStyles = zones().map((z) => boxStyle(z, f, 4));
        coachTitle = "Click any part";
        coachSub = "Each one has its own settings";
      }
      coachHidden = Boolean(hotZone && nextStep === 2);
      const cw = coachEl?.offsetWidth ?? 240;
      const ch = coachEl?.offsetHeight ?? 62;
      const cx = Math.round(f.x + (u.x + u.w / 2) * f.s - cw / 2);
      const cy = Math.round(f.y + u.y * f.s - ch - (nextStep === 1 ? 30 : 22));
      coachStyle = `transform:translate(${cx}px,${cy}px);${coachHidden ? "visibility:hidden;" : ""}`;
    } else {
      ringStyle = null;
      zoneStyles = [];
    }

    if (editing && appEl) {
      const W = appEl.clientWidth;
      const Ht = appEl.clientHeight;
      if (!f || W < 760) {
        inspectorSheet = true;
        inspectorStyle = "";
      } else {
        inspectorSheet = false;
        const pw = inspectorEl?.offsetWidth ?? 464;
        const ph = inspectorEl?.offsetHeight ?? 472;
        let x = f.x + FRAME[2] * f.s + 40;
        if (x + pw > W - 14) x = f.x + FRAME[0] * f.s - 40 - pw;
        if (x < 14) x = W - pw - 14;
        const y = clamp(
          f.y + ((FRAME[1] + FRAME[3]) / 2) * f.s - ph / 2,
          76,
          Math.max(76, Ht - ph - 16),
        );
        inspectorStyle = `transform:translate(${Math.round(x)}px,${Math.round(y)}px);`;
      }
    }
  }

  function handleHover(e: PointerEvent | null) {
    const f = frameOf();
    if (!e || !f || viewer?.moving?.()) {
      hotZone = null;
      place();
      return;
    }
    const w = viewer?.toBar?.(e.clientX, e.clientY);
    if (!w) {
      hotZone = null;
      place();
      return;
    }
    if (editing) hotZone = zoneAt(w, f);
    else if (onBar(w, f)) {
      const u = shown();
      hotZone = { part: "all", ...u };
    } else hotZone = null;

    if (viewer?.canvas) {
      viewer.canvas.style.cursor = hotZone
        ? editing && hotZone.part !== "all" && GRAB[hotZone.part] && !hotZone.off
          ? "move"
          : "pointer"
        : !editing && viewer.onHero?.(e)
          ? "crosshair"
          : "";
    }
    place();
  }

  function handleTap(e: PointerEvent) {
    getOpen = false;
    undim();
    const f = frameOf();
    const w = viewer?.toBar?.(e.clientX, e.clientY);
    if (!f || !w) return;
    const z = zoneAt(w, f);
    if (editing) {
      if (z && z.part !== "all") {
        if (z.off) {
          const sw = PART_SWITCH[z.part];
          if (sw) setOpt(sw[0], sw[2]);
        }
        selectPart(MENU[z.part]);
      } else {
        leaveEdit();
      }
    } else if (onBar(w, f)) {
      enterEdit(null);
    } else if (viewer?.onHero?.(e)) {
      hit();
    }
    if (e.pointerType === "mouse") handleHover(e);
    else {
      hotZone = null;
      place();
    }
  }

  function snapPart(part: MovePartId, h: BarZone, x: number, y: number, tol: number) {
    const out: [
      { v: number; g: number | null; d: number },
      { v: number; g: number | null; d: number },
    ] = [
      { v: Math.round(x * 2) / 2, g: null, d: tol },
      { v: Math.round(y * 2) / 2, g: null, d: tol },
    ];
    function near(a: 0 | 1, want: number, at: number, g: number | null) {
      const d = Math.abs(at - want);
      if (d < out[a].d) out[a] = { v: at, g, d };
    }
    near(0, x, 0, null);
    near(1, y, 0, null);
    near(0, x, MID - (h.x + h.w / 2), MID);
    if (part === "bar") return out;
    const c = container();
    const xSnaps: ReadonlyArray<readonly [number, number]> = [
      [c.x, h.x],
      [c.x + c.w / 2, h.x + h.w / 2],
      [c.x + c.w, h.x + h.w],
    ];
    for (const [cx, hx] of xSnaps) near(0, x, cx - hx, cx);
    near(1, y, c.y + c.h / 2 - (h.y + h.h / 2), c.y + c.h / 2);
    return out;
  }

  function handlePress(e: PointerEvent): boolean {
    const f = frameOf();
    const w = viewer?.toBar?.(e.clientX, e.clientY);
    if (!editing || !f || !w || mv) return false;
    const z = zoneAt(w, f);
    const part = z && z.part !== "all" ? GRAB[z.part] : undefined;
    if (!part || !z || z.off) return false;
    const keys = MOVE[part];
    const homeOpts: HpBarStyle = { ...style, [keys[0]]: 0, [keys[1]]: 0 };
    const hz = zoneOf(part, homeOpts);
    if (!hz) return false;
    const box =
      part === "bar"
        ? union(barZones(homeOpts, side, st).filter((q) => !q.off))
        : hz;
    mv = {
      part,
      x: e.clientX,
      y: e.clientY,
      s: f.s,
      v: [Number(resolved[keys[0]]), Number(resolved[keys[1]])],
      home: hz,
      box,
      moved: false,
      gx: null,
      gy: null,
    };
    return true;
  }

  function handleHold(e: PointerEvent) {
    if (!mv) return;
    const dx = e.clientX - mv.x;
    const dy = e.clientY - mv.y;
    if (!mv.moved) {
      if (Math.hypot(dx, dy) < 4) return;
      mv.moved = true;
      getOpen = false;
      undim();
      if (tour) endTour();
      const targetMenu = MENU[mv.part === "bar" ? "bar" : mv.part];
      if (sel !== targetMenu) selectPart(targetMenu);
    }
    const h = mv.box;
    const sn = snapPart(
      mv.part,
      mv.home,
      mv.v[0] + dx / mv.s,
      mv.v[1] + dy / mv.s,
      e.altKey ? 0 : 7 / mv.s,
    );
    const R = reach(mv.part);
    const x = clamp(
      sn[0].v,
      Math.max(-R[0], Math.min(0, BOUNDS[0] - h.x)),
      Math.min(R[0], Math.max(0, BOUNDS[2] - h.x - h.w)),
    );
    const y = clamp(
      sn[1].v,
      Math.max(-R[1], Math.min(0, BOUNDS[1] - h.y)),
      Math.min(R[1], Math.max(0, BOUNDS[3] - h.y - h.h)),
    );
    mv.gx = x === sn[0].v ? sn[0].g : null;
    mv.gy = y === sn[1].v ? sn[1].g : null;
    moveTo(mv.part, x, y);
  }

  function handleRelease(e: PointerEvent) {
    const m = mv;
    mv = null;
    if (!m) return;
    if (!m.moved) {
      if (e.type === "pointerup") handleTap(e);
      return;
    }
    if (e.pointerType === "mouse") handleHover(e);
    else {
      hotZone = null;
      place();
    }
  }

  function bindResizeHandle(
    key: "w" | "h",
    axis: "x" | "y",
    gain: number,
  ) {
    let start: { p: number; v: number; s: number } | null = null;
    return {
      onpointerdown(e: PointerEvent & { currentTarget: HTMLButtonElement }) {
        const f = frameOf();
        if (!f) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        start = { p: axis === "x" ? e.clientX : e.clientY, v: resolved[key], s: f.s };
        e.preventDefault();
      },
      onpointermove(e: PointerEvent) {
        if (!start) return;
        const r = BY_KEY[key];
        const min = r?.min ?? 1;
        const max = r?.max ?? 100;
        const stepSize = r?.step ?? 0.5;
        const delta = ((axis === "x" ? e.clientX : e.clientY) - start.p) / start.s * gain;
        setOpt(key, clamp(Math.round((start.v + delta) / stepSize) * stepSize, min, max));
      },
      onpointerup() {
        start = null;
      },
      onpointercancel() {
        start = null;
      },
    };
  }

  const resizeW = bindResizeHandle("w", "x", 2);
  const resizeH = bindResizeHandle("h", "y", 1);

  function handleSideChange(next: string | null) {
    if (next !== "enemy" && next !== "ally") return;
    side = next;
    paintBar();
    place();
  }

  function handleSetMaxHealth(nextMax: number) {
    maxHealth = nextMax;
    runPreview();
    place();
  }

  function showToast(kind: "ok" | "bad" | "", text: string) {
    shivToast = { kind, text };
    if (toastTimer) clearTimeout(toastTimer);
    if (kind === "ok") {
      toastTimer = window.setTimeout(() => {
        shivToast = null;
      }, 4500);
    }
  }

  async function handleSendToShiv(): Promise<string | null> {
    if (!shivSession) return null;
    shivSending = true;
    showToast("", "Sending custom HP bars to Shiv…");
    try {
      if (!basePakCache) {
        const resp = await fetch(BASE_PAK);
        if (!resp.ok) throw new Error(`base.vpk didn't load (${resp.status})`);
        basePakCache = new Uint8Array(await resp.arrayBuffer());
      }
      const out = buildPak(basePakCache, style);
      const res = await sendPakToShiv(shivSession, "hpbars", out);
      if (res.ok) {
        shivConnected = true;
        const verb = res.action === "updated" ? "Updated" : "Installed";
        const where = res.pak ? ` (${res.pak})` : "";
        const msg = `${verb} ${res.name ?? "HP Bars"} in Shiv${where}.`;
        showToast("ok", msg);
        return msg;
      }
      const errMsg = res.error ?? "Failed sending pak to Shiv.";
      showToast("bad", errMsg);
      return errMsg;
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : String(err);
      showToast("bad", errMsg);
      return errMsg;
    } finally {
      shivSending = false;
    }
  }

  onMount(() => {
    const session = readShivSession();
    shivSession = session;
    if (session) {
      void probeShiv(session).then((ok) => {
        shivConnected = ok;
      });
    }
    barCanvas = document.createElement("canvas");
    const m = /[?&]spot=(\d+)/.exec(location.search);
    const spotScene = selectSpot(HP_SCENE, m ? Number(m[1]) - 1 : 0);

    if (stageEl) {
      viewer = createViewer(stageEl, spotScene, {
        editShift: () => (appEl && appEl.clientWidth < 760 ? 0.34 : 0.16),
        onTap: handleTap,
        onHover: handleHover,
        onFrame: () => {
          const k = wantK();
          if (k !== barK && !viewer?.moving?.()) paintBar(k);
          place();
        },
        onPress: handlePress,
        onHold: handleHold,
        onRelease: handleRelease,
        onZoomIn: () => {
          if (!editing) enterEdit(null);
        },
        onZoomOut: () => {
          if (editing) leaveEdit();
        },
        onReady: () => {
          ready = true;
          place();
        },
        onError: (err) => {
          tour = 0;
          place();
          console.error(err);
        },
      });
      if (!viewer.webgl) enterEdit(null);
      if (viewer.canvas) {
        viewer.canvas.tabIndex = 0;
        viewer.canvas.setAttribute(
          "aria-label",
          "A hero in the hideout practice range with the health bar over their head",
        );
      }
    }

    if (HP_SCENE.digits) {
      loadDigits(HP_SCENE.dir + HP_SCENE.digits.file, HP_SCENE.digits);
    }
    onDigitsReady(() => {
      paintBar();
      thumbsTick += 1;
      place();
    });
    onFlameReady(() => {
      paintBar();
      place();
    });

    paintBar();
    place();

    const ro = appEl ? new ResizeObserver(() => place()) : null;
    if (appEl && ro) ro.observe(appEl);

    const onHash = () => {
      style = fromHash(location.hash);
      paintBar();
      place();
    };
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const typing =
        Boolean(target && /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName)) &&
        (target as HTMLInputElement).type !== "range" &&
        (target as HTMLInputElement).type !== "checkbox";
      if (e.key === "Escape") {
        if (tour) endTour();
        else if (getOpen) getOpen = false;
        else if (editing) leaveEdit();
        return;
      }
      if (typing || e.ctrlKey || e.metaKey || e.altKey) return;
      if ((target as HTMLInputElement | null)?.type === "range" && /^Arrow/.test(e.key)) return;
      if (e.key === "ArrowLeft") {
        stepPreset(-1);
        e.preventDefault();
      } else if (e.key === "ArrowRight") {
        stepPreset(1);
        e.preventDefault();
      } else if (e.key === "e" || e.key === "E") {
        if (editing) leaveEdit();
        else enterEdit(null);
      }
    };

    window.addEventListener("hashchange", onHash);
    document.addEventListener("keydown", onKey);
    stageEl?.addEventListener("pointerdown", undim);

    return () => {
      ro?.disconnect();
      window.removeEventListener("hashchange", onHash);
      document.removeEventListener("keydown", onKey);
      stageEl?.removeEventListener("pointerdown", undim);
    };
  });

  onDestroy(() => {
    untrack(() => {
      if (loopId) clearInterval(loopId);
      if (animId) cancelAnimationFrame(animId);
      if (hashTimer) clearTimeout(hashTimer);
      if (toastTimer) clearTimeout(toastTimer);
      viewer?.destroy();
    });
  });
</script>

<main id="content" class="hb-app" bind:this={appEl}>
  <div class="hb-stage" bind:this={stageEl}></div>
  <div
    class="hb-spot"
    class:off={undimmed}
    hidden={tourStep !== 1}
    style={spotStyle}
  ></div>

  <div class="hb-title">
    <div class="hb-kicker">
      <span>CompLock Mirror · Svelte 5 + ui-sdk</span>
      <a href={withBase("/hitsound/")}>Hitsound Builder</a>
      <a href={withBase("/pack-data.json")}>pack-data.json</a>
    </div>
    <h1>HP Bar Builder</h1>
  </div>

  <div class="hb-actions">
    <SegmentedControl
      aria-label="Whose bar"
      value={side}
      onValueChange={handleSideChange}
    >
      <SegmentedControlIndicator />
      <SegmentedControlItem value="enemy">Enemy</SegmentedControlItem>
      <SegmentedControlItem value="ally">Ally</SegmentedControlItem>
    </SegmentedControl>

    {#if shivSession}
      <Button
        class="hb-primary"
        disabled={shivSending}
        onclick={() => void handleSendToShiv()}
      >
        {shivSending ? "Sending…" : "Send to Shiv"}
      </Button>
    {/if}

    <DownloadPopover
      open={getOpen}
      {style}
      {shivSession}
      {shivConnected}
      {shivSending}
      onOpenChange={(next) => (getOpen = next)}
      onSendToShiv={handleSendToShiv}
    />
  </div>

  {#if shivToast && !getOpen}
    <p class={`hb-toast ${shivToast.kind}`} role="status">{shivToast.text}</p>
  {/if}

  {#if hotBoxStyle}
    <div class="hb-hot" class:off={hotIsOff} style={hotBoxStyle}>
      <span>{hotLabel}</span>
    </div>
  {/if}

  {#each selBoxStyles as sStyle, idx (idx)}
    <div class="hb-sel" style={sStyle}></div>
  {/each}

  {#if ghostBoxStyle}
    <div class="hb-ghost" style={ghostBoxStyle}></div>
  {/if}

  {#if guideXStyle}
    <div class="hb-guide hb-guide-x" style={guideXStyle}></div>
  {/if}

  {#if guideYStyle}
    <div class="hb-guide hb-guide-y" style={guideYStyle}></div>
  {/if}

  {#if handleWStyle}
    <button
      type="button"
      class="hb-handle hb-handle-w"
      aria-label="Drag to change the bar width"
      style={handleWStyle}
      {...resizeW}
    ></button>
  {/if}

  {#if handleHStyle}
    <button
      type="button"
      class="hb-handle hb-handle-h"
      aria-label="Drag to change the bar height"
      style={handleHStyle}
      {...resizeH}
    ></button>
  {/if}

  {#if ringStyle && tourStep === 1}
    <div class="hb-ring" style={ringStyle}></div>
  {/if}

  {#if tourStep === 2}
    <div>
      {#each zoneStyles as zStyle, i (i)}
        <div class="hb-zone" style={`${zStyle}--i:${i};`}></div>
      {/each}
    </div>
  {/if}

  <p
    class="hb-coach"
    bind:this={coachEl}
    hidden={tourStep === 0}
    style={coachStyle}
  >
    <strong>{coachTitle}</strong>
    <span>{coachSub}</span>
  </p>

  <button type="button" class="hb-skip" hidden={tourStep === 0} onclick={endTour}>
    Skip intro
  </button>

  <section
    class="hb-pop hb-inspector"
    class:sheet={inspectorSheet}
    bind:this={inspectorEl}
    aria-labelledby="inspector-h"
    hidden={!editing}
    style={inspectorStyle}
  >
    <nav class="hb-nav" aria-label="What to change">
      <button
        type="button"
        class="hb-chip"
        aria-pressed={sel === null ? "true" : "false"}
        onclick={() => selectPart(null)}
      >
        Styles
      </button>
      {#each PARTS as part (part.id)}
        <button
          type="button"
          class="hb-chip"
          class:off={isPartOff(resolved, part.id)}
          aria-pressed={sel === part.id ? "true" : "false"}
          onclick={() => selectPart(part.id)}
        >
          {part.title}
        </button>
      {/each}
    </nav>

    <div class="hb-body">
      <header>
        <h2 id="inspector-h">{panelTitle}</h2>
        <button type="button" class="hb-x" aria-label="Done editing" onclick={leaveEdit}>
          &#215;
        </button>
      </header>

      {#if sel === null}
        <StyleGrid {style} redrawTick={thumbsTick} onPick={pickPreset} />
      {:else if activePart}
        <div class="hb-rows">
          {#if activePart.note}
            <p class="hb-note">{activePart.note}</p>
          {/if}
          {#each activePart.rows as row, rIdx (`${activePart.id}-${rIdx}`)}
            <ControlRow
              {row}
              {resolved}
              {maxHealth}
              onSet={setOpt}
              onSetAll={setAllOpts}
              onMoveTo={moveTo}
              onSetMaxHealth={handleSetMaxHealth}
            />
          {/each}
        </div>
      {/if}
    </div>
  </section>
</main>
