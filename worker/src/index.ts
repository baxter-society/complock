interface RouteTarget {
  r2Key: string;
  contentType: string;
  cacheControl: string;
}

const SHORT_CACHE = "public, max-age=300";
const IMMUTABLE_CACHE = "public, max-age=31536000, immutable";

const STATIC_ROUTES: Record<string, RouteTarget> = {
  "/": {
    r2Key: "index.html",
    contentType: "text/html; charset=utf-8",
    cacheControl: SHORT_CACHE,
  },
  "/index.html": {
    r2Key: "index.html",
    contentType: "text/html; charset=utf-8",
    cacheControl: SHORT_CACHE,
  },
  "/meta.json": {
    r2Key: "data/meta.json",
    contentType: "application/json; charset=utf-8",
    cacheControl: SHORT_CACHE,
  },
  "/pack-data.json": {
    r2Key: "data/pack-data.json",
    contentType: "application/json; charset=utf-8",
    cacheControl: SHORT_CACHE,
  },
  "/pack-data.mirror.json": {
    r2Key: "data/pack-data.mirror.json",
    contentType: "application/json; charset=utf-8",
    cacheControl: SHORT_CACHE,
  },
  "/options.json": {
    r2Key: "data/options.json",
    contentType: "application/json; charset=utf-8",
    cacheControl: SHORT_CACHE,
  },
  "/manifest.json": {
    r2Key: "data/manifest.json",
    contentType: "application/json; charset=utf-8",
    cacheControl: SHORT_CACHE,
  },
  "/enhanced.json": {
    r2Key: "data/enhanced.json",
    contentType: "application/json; charset=utf-8",
    cacheControl: SHORT_CACHE,
  },
  "/gameinfo.gi": {
    r2Key: "data/gameinfo.gi",
    contentType: "text/plain; charset=utf-8",
    cacheControl: SHORT_CACHE,
  },
  "/SHA256SUMS": {
    r2Key: "data/SHA256SUMS",
    contentType: "text/plain; charset=utf-8",
    cacheControl: SHORT_CACHE,
  },
  "/hitsound/presets.json": {
    r2Key: "hitsound/presets.json",
    contentType: "application/json; charset=utf-8",
    cacheControl: SHORT_CACHE,
  },
  "/hitsound/templates.json": {
    r2Key: "hitsound/templates.json",
    contentType: "application/json; charset=utf-8",
    cacheControl: SHORT_CACHE,
  },
  "/hpbars/base.vpk": {
    r2Key: "hpbars/base.vpk",
    contentType: "application/octet-stream",
    cacheControl: SHORT_CACHE,
  },
  "/dl/game/citadel/addons/hpbars.vpk": {
    r2Key: "hpbars/base.vpk",
    contentType: "application/octet-stream",
    cacheControl: SHORT_CACHE,
  },
};

const MEDIA_CONTENT_TYPES: Record<string, string> = {
  ".webp": "image/webp",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".svg": "image/svg+xml",
  ".mp4": "video/mp4",
  ".webm": "video/webm",
};

function baseSecurityHeaders(headers: Headers): Headers {
  headers.set("Access-Control-Allow-Origin", "*");
  headers.set("Access-Control-Allow-Methods", "GET, HEAD, OPTIONS");
  headers.set("Access-Control-Allow-Headers", "If-None-Match, Range");
  headers.set("X-Content-Type-Options", "nosniff");
  return headers;
}

function jsonError(status: number, message: string): Response {
  const headers = baseSecurityHeaders(
    new Headers({
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
    }),
  );
  return new Response(JSON.stringify({ error: message }), { status, headers });
}

function validateAndDecodePath(rawPathname: string): string | null {
  if (rawPathname.includes("//") || rawPathname.includes("\\")) {
    return null;
  }
  let decoded: string;
  try {
    decoded = decodeURIComponent(rawPathname);
  } catch {
    return null;
  }
  if (!decoded.startsWith("/") || decoded.includes("//") || decoded.includes("\\")) {
    return null;
  }
  for (let i = 0; i < decoded.length; i += 1) {
    const code = decoded.charCodeAt(i);
    if (code < 0x20 || code === 0x7f) {
      return null;
    }
  }
  const segments = decoded.split("/").filter((s) => s.length > 0);
  if (segments.some((seg) => seg === "." || seg === "..")) {
    return null;
  }
  return decoded;
}

function inferMediaType(pathname: string): string | null {
  const dot = pathname.lastIndexOf(".");
  if (dot < 0) {
    return null;
  }
  const ext = pathname.slice(dot).toLowerCase();
  return MEDIA_CONTENT_TYPES[ext] ?? null;
}

function resolveRoute(pathname: string): RouteTarget | null {
  const exact = STATIC_ROUTES[pathname];
  if (exact) {
    return exact;
  }

  if (pathname.startsWith("/dl/pack/")) {
    const filename = pathname.slice("/dl/pack/".length);
    if (
      !filename ||
      filename.includes("/") ||
      !filename.endsWith(".z") ||
      !/^[A-Za-z0-9._-]+\.z$/.test(filename)
    ) {
      return null;
    }
    return {
      r2Key: `dl/pack/${filename}`,
      contentType: "application/octet-stream",
      cacheControl: IMMUTABLE_CACHE,
    };
  }

  if (pathname.startsWith("/hitsound/presets/")) {
    const filename = pathname.slice("/hitsound/presets/".length);
    if (!filename || filename.includes("/") || !/^[a-z0-9-]+\.pcm$/.test(filename)) {
      return null;
    }
    return {
      r2Key: `hitsound/presets/${filename}`,
      contentType: "application/octet-stream",
      cacheControl: IMMUTABLE_CACHE,
    };
  }

  if (pathname.startsWith("/hpbars/scene/")) {
    const filename = pathname.slice("/hpbars/scene/".length);
    if (!filename || filename.includes("/") || !/^[A-Za-z0-9._-]+\.(webp|bin)$/.test(filename)) {
      return null;
    }
    return {
      r2Key: `hpbars/scene/${filename}`,
      contentType: filename.endsWith(".webp") ? "image/webp" : "application/octet-stream",
      cacheControl: IMMUTABLE_CACHE,
    };
  }

  if (pathname.startsWith("/docs/img/")) {
    const rel = pathname.slice("/docs/img/".length);
    if (!rel || rel.endsWith("/")) {
      return null;
    }
    const contentType = inferMediaType(rel);
    if (!contentType) {
      return null;
    }
    return {
      r2Key: `docs/img/${rel}`,
      contentType,
      cacheControl: IMMUTABLE_CACHE,
    };
  }

  return null;
}

function objectHeaders(object: R2Object, target: RouteTarget): Headers {
  const headers = baseSecurityHeaders(new Headers());
  headers.set(
    "Content-Type",
    object.httpMetadata?.contentType ?? target.contentType,
  );
  headers.set("Cache-Control", object.httpMetadata?.cacheControl ?? target.cacheControl);
  headers.set("Content-Length", String(object.size));
  headers.set("ETag", object.httpEtag);
  return headers;
}

async function serveFromR2(
  request: Request,
  env: Env,
  target: RouteTarget,
): Promise<Response> {
  if (request.method === "HEAD") {
    const headObj = await env.MIRROR_BUCKET.head(target.r2Key);
    if (!headObj) {
      return jsonError(404, "Object not found");
    }
    return new Response(null, { status: 200, headers: objectHeaders(headObj, target) });
  }

  const object = await env.MIRROR_BUCKET.get(target.r2Key, {
    onlyIf: request.headers,
  });
  if (!object) {
    return jsonError(404, "Object not found");
  }

  const headers = objectHeaders(object, target);
  if (!("body" in object) || !object.body) {
    return new Response(null, { status: 304, headers });
  }

  return new Response(object.body, { status: 200, headers });
}

export default {
  async fetch(request: Request, env: Env, _ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);
    try {
      if (request.method === "OPTIONS") {
        return new Response(null, {
          status: 204,
          headers: baseSecurityHeaders(new Headers({ "Cache-Control": "public, max-age=86400" })),
        });
      }
      if (request.method !== "GET" && request.method !== "HEAD") {
        return jsonError(405, "Method not allowed");
      }

      const safePath = validateAndDecodePath(url.pathname);
      if (!safePath) {
        return jsonError(400, "Invalid path");
      }

      if (safePath === "/health") {
        const headers = baseSecurityHeaders(
          new Headers({
            "Content-Type": "application/json; charset=utf-8",
            "Cache-Control": "no-store",
          }),
        );
        const body = request.method === "HEAD" ? null : JSON.stringify({ ok: true, service: "complock-mirror" });
        return new Response(body, { status: 200, headers });
      }

      if (safePath === "/hitsound") {
        const redirectUrl = new URL(url.toString());
        redirectUrl.pathname = "/hitsound/";
        return Response.redirect(redirectUrl.toString(), 301);
      }

      if (safePath === "/hpbars") {
        const redirectUrl = new URL(url.toString());
        redirectUrl.pathname = "/hpbars/";
        return Response.redirect(redirectUrl.toString(), 301);
      }

      const target = resolveRoute(safePath);
      if (target) {
        const response = await serveFromR2(request, env, target);
        console.log(
          JSON.stringify({
            message: "served",
            method: request.method,
            path: safePath,
            r2Key: target.r2Key,
            status: response.status,
          }),
        );
        return response;
      }

      if (
        safePath.startsWith("/hitsound/") ||
        safePath.startsWith("/hpbars/") ||
        safePath.startsWith("/assets/")
      ) {
        const assetRes = await env.ASSETS.fetch(request);
        console.log(
          JSON.stringify({
            message: "served-asset",
            method: request.method,
            path: safePath,
            status: assetRes.status,
          }),
        );
        return assetRes;
      }

      return jsonError(404, "Not found");
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      console.error(
        JSON.stringify({
          message: "unhandled error",
          method: request.method,
          path: url.pathname,
          error: message,
        }),
      );
      return jsonError(500, "Internal server error");
    }
  },
} satisfies ExportedHandler<Env>;
