import { env, exports } from "cloudflare:workers";
import { beforeAll, describe, expect, it } from "vitest";

const SAMPLE_PACK = JSON.stringify({
  game: "6860",
  files: {
    "hpbars.vpk": {
      parts: [{ name: "pak05_dir.vpk", size: 4, crc: 1, csize: 4, url: "/dl/pack/hpbars.2e75dc886a.z" }],
    },
  },
});

const SAMPLE_HTML = `<!doctype html><html><body><script id="pack-data" type="application/json">${SAMPLE_PACK}</script></body></html>\n`;

describe("complock-mirror Worker", () => {
  beforeAll(async () => {
    await env.MIRROR_BUCKET.put("index.html", SAMPLE_HTML, {
      httpMetadata: { contentType: "text/html; charset=utf-8" },
    });
    await env.MIRROR_BUCKET.put("data/meta.json", JSON.stringify({ schema: 1, game: "6860" }), {
      httpMetadata: { contentType: "application/json; charset=utf-8" },
    });
    await env.MIRROR_BUCKET.put("data/pack-data.json", SAMPLE_PACK, {
      httpMetadata: { contentType: "application/json; charset=utf-8" },
    });
    await env.MIRROR_BUCKET.put("data/enhanced.json", JSON.stringify({ schema: 1, game: "6860" }), {
      httpMetadata: { contentType: "application/json; charset=utf-8" },
    });
    await env.MIRROR_BUCKET.put("data/gameinfo.gi", 'GameInfo { ConVars { fps_max "0" } }\n', {
      httpMetadata: { contentType: "text/plain; charset=utf-8" },
    });
    await env.MIRROR_BUCKET.put("dl/pack/hpbars.2e75dc886a.z", new Uint8Array([1, 2, 3, 4]), {
      httpMetadata: { contentType: "application/octet-stream" },
    });
    await env.MIRROR_BUCKET.put("dl/pack/hud_enhanced.abcdef1234.z", new Uint8Array([5, 6, 7, 8]), {
      httpMetadata: { contentType: "application/octet-stream" },
    });
    await env.MIRROR_BUCKET.put("docs/img/hp-bars.webp", new Uint8Array([82, 73, 70, 70]), {
      httpMetadata: { contentType: "image/webp" },
    });
    await env.MIRROR_BUCKET.put(
      "hitsound/presets.json",
      JSON.stringify([{ id: "quake-3", name: "quake 3", file: "/hitsound/presets/quake-3.pcm" }]),
      { httpMetadata: { contentType: "application/json; charset=utf-8" } },
    );
    await env.MIRROR_BUCKET.put("hitsound/templates.json", JSON.stringify({ vsnd: {}, events: {} }), {
      httpMetadata: { contentType: "application/json; charset=utf-8" },
    });
    await env.MIRROR_BUCKET.put("hitsound/presets/quake-3.pcm", new Uint8Array([10, 20, 30, 40]), {
      httpMetadata: { contentType: "application/octet-stream" },
    });
    await env.MIRROR_BUCKET.put("hpbars/base.vpk", new Uint8Array([0x34, 0x12, 0xaa, 0x55]), {
      httpMetadata: { contentType: "application/octet-stream" },
    });
    await env.MIRROR_BUCKET.put("hpbars/scene/hero.e0ebd5b138.bin", new Uint8Array([1, 3, 5, 7]), {
      httpMetadata: { contentType: "application/octet-stream" },
    });
    await env.MIRROR_BUCKET.put("hpbars/scene/digits.35c13dfb74.webp", new Uint8Array([82, 73, 70, 70]), {
      httpMetadata: { contentType: "image/webp" },
    });
  });

  it("returns 200 on /health", async () => {
    const res = await exports.default.fetch("https://example.com/health");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, service: "complock-mirror" });
  });

  it("serves drop-in HTML on / and JSON/text on /meta.json, /pack-data.json, /gameinfo.gi", async () => {
    const home = await exports.default.fetch("https://example.com/");
    expect(home.status).toBe(200);
    expect(home.headers.get("content-type")).toContain("text/html");
    expect(await home.text()).toBe(SAMPLE_HTML);

    const meta = await exports.default.fetch("https://example.com/meta.json");
    expect(meta.status).toBe(200);
    expect(await meta.json()).toEqual({ schema: 1, game: "6860" });

    const pack = await exports.default.fetch("https://example.com/pack-data.json");
    expect(pack.status).toBe(200);
    expect(await pack.text()).toBe(SAMPLE_PACK);

    const enhanced = await exports.default.fetch("https://example.com/enhanced.json");
    expect(enhanced.status).toBe(200);
    expect(enhanced.headers.get("content-type")).toContain("application/json");
    expect(await enhanced.json()).toEqual({ schema: 1, game: "6860" });

    const enhancedPart = await exports.default.fetch(
      "https://example.com/dl/pack/hud_enhanced.abcdef1234.z",
    );
    expect(enhancedPart.status).toBe(200);
    expect(enhancedPart.headers.get("cache-control")).toContain("immutable");
    expect(new Uint8Array(await enhancedPart.arrayBuffer())).toEqual(new Uint8Array([5, 6, 7, 8]));

    const gi = await exports.default.fetch("https://example.com/gameinfo.gi");
    expect(gi.status).toBe(200);
    expect(await gi.text()).toContain("fps_max");
  });

  it("streams .z parts with 200 OK (no redirect) and supports HEAD + 304 ETag", async () => {
    const res = await exports.default.fetch("https://example.com/dl/pack/hpbars.2e75dc886a.z");
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("application/octet-stream");
    expect(res.headers.get("cache-control")).toContain("immutable");
    const etag = res.headers.get("etag");
    expect(etag).toBeTruthy();
    expect(new Uint8Array(await res.arrayBuffer())).toEqual(new Uint8Array([1, 2, 3, 4]));

    const head = await exports.default.fetch("https://example.com/dl/pack/hpbars.2e75dc886a.z", {
      method: "HEAD",
    });
    expect(head.status).toBe(200);
    expect(head.headers.get("content-length")).toBe("4");
    expect(await head.text()).toBe("");

    const notModified = await exports.default.fetch(
      "https://example.com/dl/pack/hpbars.2e75dc886a.z",
      { headers: { "If-None-Match": etag! } },
    );
    expect(notModified.status).toBe(304);
  });

  it("serves /docs/img/* ignoring ?v= cache-buster query string", async () => {
    const res = await exports.default.fetch("https://example.com/docs/img/hp-bars.webp?v=e5691797a7");
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("image/webp");
    expect(new Uint8Array(await res.arrayBuffer())).toEqual(new Uint8Array([82, 73, 70, 70]));
  });

  it("handles OPTIONS CORS, rejects traversal with 400, unknown routes/missing objects with 404, and POST with 405", async () => {
    const opts = await exports.default.fetch("https://example.com/", { method: "OPTIONS" });
    expect(opts.status).toBe(204);
    expect(opts.headers.get("access-control-allow-origin")).toBe("*");

    const post = await exports.default.fetch("https://example.com/", { method: "POST" });
    expect(post.status).toBe(405);

    const traversal = await exports.default.fetch("https://example.com/dl/pack/..%2fsecret.z");
    expect(traversal.status).toBe(400);

    const badExt = await exports.default.fetch("https://example.com/dl/pack/bad.txt");
    expect(badExt.status).toBe(404);

    const missing = await exports.default.fetch("https://example.com/dl/pack/missing.123456.z");
    expect(missing.status).toBe(404);
  });

  it("serves hitsound R2 presets/templates, /hitsound redirect, and static Svelte app at /hitsound/", async () => {
    const redir = await exports.default.fetch("https://example.com/hitsound", {
      redirect: "manual",
    });
    expect(redir.status).toBe(301);
    expect(redir.headers.get("location")).toBe("https://example.com/hitsound/");

    const page = await exports.default.fetch("https://example.com/hitsound/");
    expect(page.status).toBe(200);
    expect(page.headers.get("content-type")).toContain("text/html");
    expect(await page.text()).toContain("Hitsound Builder");

    const presets = await exports.default.fetch("https://example.com/hitsound/presets.json");
    expect(presets.status).toBe(200);
    expect(await presets.json()).toEqual([
      { id: "quake-3", name: "quake 3", file: "/hitsound/presets/quake-3.pcm" },
    ]);

    const templates = await exports.default.fetch("https://example.com/hitsound/templates.json");
    expect(templates.status).toBe(200);
    expect(await templates.json()).toEqual({ vsnd: {}, events: {} });

    const pcm = await exports.default.fetch("https://example.com/hitsound/presets/quake-3.pcm");
    expect(pcm.status).toBe(200);
    expect(pcm.headers.get("cache-control")).toContain("immutable");
    expect(new Uint8Array(await pcm.arrayBuffer())).toEqual(new Uint8Array([10, 20, 30, 40]));
  });

  it("serves hpbars redirect, Svelte app at /hpbars/, shared /assets/* bundles, base.vpk, and scene/* from R2", async () => {
    const redir = await exports.default.fetch("https://example.com/hpbars", {
      redirect: "manual",
    });
    expect(redir.status).toBe(301);
    expect(redir.headers.get("location")).toBe("https://example.com/hpbars/");

    const page = await exports.default.fetch("https://example.com/hpbars/");
    expect(page.status).toBe(200);
    expect(page.headers.get("content-type")).toContain("text/html");
    const html = await page.text();
    expect(html).toContain("HP Bar Builder");

    const scriptMatch = /src="(\/assets\/[^"]+\.js)"/.exec(html);
    expect(scriptMatch?.[1]).toBeTruthy();
    const assetRes = await exports.default.fetch(`https://example.com${scriptMatch![1]}`);
    expect(assetRes.status).toBe(200);

    const baseVpk = await exports.default.fetch("https://example.com/hpbars/base.vpk");
    expect(baseVpk.status).toBe(200);
    expect(baseVpk.headers.get("content-type")).toBe("application/octet-stream");
    expect(new Uint8Array(await baseVpk.arrayBuffer())).toEqual(new Uint8Array([0x34, 0x12, 0xaa, 0x55]));

    const bin = await exports.default.fetch("https://example.com/hpbars/scene/hero.e0ebd5b138.bin");
    expect(bin.status).toBe(200);
    expect(bin.headers.get("content-type")).toBe("application/octet-stream");
    expect(bin.headers.get("cache-control")).toContain("immutable");
    expect(new Uint8Array(await bin.arrayBuffer())).toEqual(new Uint8Array([1, 3, 5, 7]));

    const webp = await exports.default.fetch("https://example.com/hpbars/scene/digits.35c13dfb74.webp");
    expect(webp.status).toBe(200);
    expect(webp.headers.get("content-type")).toBe("image/webp");
    expect(webp.headers.get("cache-control")).toContain("immutable");

    const invalidScene = await exports.default.fetch("https://example.com/hpbars/scene/evil.js");
    expect(invalidScene.status).toBe(404);
  });
});
