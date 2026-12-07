export interface ShivSession {
  port: number;
  token: string;
}

export interface ShivSendResult {
  ok: boolean;
  action?: "installed" | "updated";
  name?: string;
  pak?: string | null;
  error?: string;
}

const STORAGE_KEY = "complock-shiv-bridge";
const TOKEN_RE = /^[a-f0-9]{16,128}$/i;

export function parseShivSession(portRaw: string | null, tokenRaw: string | null): ShivSession | null {
  if (!portRaw || !tokenRaw) return null;
  if (!/^\d+$/.test(portRaw.trim())) return null;
  const port = Number(portRaw.trim());
  if (!Number.isInteger(port) || port < 1024 || port > 65535) return null;
  const token = tokenRaw.trim();
  if (!TOKEN_RE.test(token)) return null;
  return { port, token };
}

export function cleanSearchParams(search: string): string {
  const params = new URLSearchParams(search);
  params.delete("shiv_port");
  params.delete("shiv_token");
  const qs = params.toString();
  return qs ? `?${qs}` : "";
}

export function readShivSession(): ShivSession | null {
  if (typeof window === "undefined") return null;

  const params = new URLSearchParams(window.location.search);
  const fromUrl = parseShivSession(params.get("shiv_port"), params.get("shiv_token"));
  if (fromUrl) {
    try {
      window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify(fromUrl));
    } catch {
      /* ignore private mode storage errors */
    }
    try {
      const nextUrl =
        window.location.pathname + cleanSearchParams(window.location.search) + window.location.hash;
      window.history.replaceState(null, "", nextUrl);
    } catch {
      /* ignore history limits */
    }
    return fromUrl;
  }

  try {
    const raw = window.sessionStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { port?: unknown; token?: unknown };
    return parseShivSession(
      typeof parsed.port === "number" ? String(parsed.port) : null,
      typeof parsed.token === "string" ? parsed.token : null,
    );
  } catch {
    return null;
  }
}

export function clearShivSession(): void {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.removeItem(STORAGE_KEY);
  } catch {
    /* ignore */
  }
}

export async function probeShiv(session: ShivSession, timeoutMs = 2500): Promise<boolean> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(`http://127.0.0.1:${session.port}/v1/health`, {
      method: "GET",
      headers: {
        Authorization: `Bearer ${session.token}`,
      },
      signal: controller.signal,
    });
    if (!res.ok) return false;
    const data = (await res.json()) as { ok?: boolean; service?: string };
    return Boolean(data.ok && data.service === "shiv");
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

export async function sendPakToShiv(
  session: ShivSession,
  kind: "hpbars" | "hitsound",
  vpk: Uint8Array,
): Promise<ShivSendResult> {
  const copy = new Uint8Array(vpk.byteLength);
  copy.set(vpk);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15_000);
  try {
    const res = await fetch(`http://127.0.0.1:${session.port}/v1/builder-pak`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${session.token}`,
        "Content-Type": "application/octet-stream",
        "X-Shiv-Kind": kind,
      },
      body: copy,
      signal: controller.signal,
    });
    const data = (await res.json().catch(() => null)) as ShivSendResult | null;
    if (res.ok && data?.ok) {
      return data;
    }
    return {
      ok: false,
      error: data?.error ?? `Shiv rejected the upload (HTTP ${res.status}).`,
    };
  } catch {
    return {
      ok: false,
      error: "Could not reach Shiv — make sure Shiv is still running, or use Download pak.",
    };
  } finally {
    clearTimeout(timer);
  }
}
