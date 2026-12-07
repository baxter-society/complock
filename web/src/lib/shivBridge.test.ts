import { afterEach, describe, expect, it, vi } from "vitest";
import {
  cleanSearchParams,
  parseShivSession,
  probeShiv,
  sendPakToShiv,
} from "./shivBridge";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("shivBridge", () => {
  it("validates port and bearer token parameters cleanly", () => {
    const valid = parseShivSession("54321", "0123456789abcdef0123456789abcdef");
    expect(valid).toEqual({
      port: 54321,
      token: "0123456789abcdef0123456789abcdef",
    });

    expect(parseShivSession("80", "0123456789abcdef0123456789abcdef")).toBeNull();
    expect(parseShivSession("70000", "0123456789abcdef0123456789abcdef")).toBeNull();
    expect(parseShivSession("54321", "short")).toBeNull();
    expect(parseShivSession("54321", "not-hex-zzzzzzzzzzzzzzzz")).toBeNull();
    expect(parseShivSession(null, "0123456789abcdef0123456789abcdef")).toBeNull();
  });

  it("strips only shiv query parameters while preserving others", () => {
    expect(cleanSearchParams("?shiv_port=51234&shiv_token=abcdef")).toBe("");
    expect(cleanSearchParams("?spot=2&shiv_port=51234&shiv_token=abcdef")).toBe("?spot=2");
  });

  it("probes /v1/health with Authorization header", async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ ok: true, service: "shiv" }),
    });
    vi.stubGlobal("fetch", fetchMock);

    const ok = await probeShiv({ port: 41234, token: "0123456789abcdef0123456789abcdef" });
    expect(ok).toBe(true);
    expect(fetchMock).toHaveBeenCalledWith(
      "http://127.0.0.1:41234/v1/health",
      expect.objectContaining({
        method: "GET",
        headers: {
          Authorization: "Bearer 0123456789abcdef0123456789abcdef",
        },
      }),
    );
  });

  it("posts builder VPK with X-Shiv-Kind and reports structured success and offline errors", async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        ok: true,
        action: "updated",
        name: "CompLock Custom HP Bars",
        pak: "pak05_dir.vpk",
      }),
    });
    vi.stubGlobal("fetch", fetchMock);

    const vpk = new Uint8Array([0x34, 0x12, 0xaa, 0x55]);
    const res = await sendPakToShiv(
      { port: 41234, token: "0123456789abcdef0123456789abcdef" },
      "hpbars",
      vpk,
    );
    expect(res).toEqual({
      ok: true,
      action: "updated",
      name: "CompLock Custom HP Bars",
      pak: "pak05_dir.vpk",
    });
    expect(fetchMock).toHaveBeenCalledWith(
      "http://127.0.0.1:41234/v1/builder-pak",
      expect.objectContaining({
        method: "POST",
        headers: {
          Authorization: "Bearer 0123456789abcdef0123456789abcdef",
          "Content-Type": "application/octet-stream",
          "X-Shiv-Kind": "hpbars",
        },
      }),
    );

    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("Failed to fetch")));
    const offline = await sendPakToShiv(
      { port: 41234, token: "0123456789abcdef0123456789abcdef" },
      "hitsound",
      vpk,
    );
    expect(offline.ok).toBe(false);
    expect(offline.error).toContain("Could not reach Shiv");
  });
});
