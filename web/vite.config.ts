import { resolve } from "node:path";
import { svelte } from "@sveltejs/vite-plugin-svelte";
import { defineConfig } from "vite";

const PAGES_ORIGIN = "https://baxter-society.github.io";
const BASE = process.env.VITE_BASE ?? "/complock/";

export default defineConfig({
  base: BASE,
  plugins: [svelte()],
  build: {
    outDir: "dist",
    emptyOutDir: true,
    rollupOptions: {
      input: {
        hitsound: resolve(__dirname, "hitsound/index.html"),
        hpbars: resolve(__dirname, "hpbars/index.html"),
      },
    },
  },
  server: {
    proxy: {
      [`${BASE}hitsound/presets.json`]: {
        target: PAGES_ORIGIN,
        changeOrigin: true,
      },
      [`${BASE}hitsound/templates.json`]: {
        target: PAGES_ORIGIN,
        changeOrigin: true,
      },
      [`${BASE}hitsound/presets`]: {
        target: PAGES_ORIGIN,
        changeOrigin: true,
      },
      [`${BASE}hpbars/base.vpk`]: {
        target: PAGES_ORIGIN,
        changeOrigin: true,
      },
      [`${BASE}hpbars/scene`]: {
        target: PAGES_ORIGIN,
        changeOrigin: true,
      },
    },
  },
});
