/// <reference types="vite/client" />

export function withBase(path: string): string {
  const raw = import.meta.env.BASE_URL || "/";
  const base = raw.endsWith("/") ? raw : `${raw}/`;
  const rel = path.startsWith("/") ? path.slice(1) : path;
  return `${base}${rel}`;
}
