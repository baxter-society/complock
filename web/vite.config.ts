import { resolve } from "node:path";
import { svelte } from "@sveltejs/vite-plugin-svelte";
import { defineConfig } from "vite";

const WORKER_ORIGIN = "https://complock-mirror.luxus-1e2.workers.dev";

export default defineConfig({
  base: "/",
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
      "/hitsound/presets.json": {
        target: WORKER_ORIGIN,
        changeOrigin: true,
      },
      "/hitsound/templates.json": {
        target: WORKER_ORIGIN,
        changeOrigin: true,
      },
      "/hitsound/presets": {
        target: WORKER_ORIGIN,
        changeOrigin: true,
      },
      "/hpbars/base.vpk": {
        target: WORKER_ORIGIN,
        changeOrigin: true,
      },
      "/hpbars/scene": {
        target: WORKER_ORIGIN,
        changeOrigin: true,
      },
    },
  },
});
