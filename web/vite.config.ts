import { svelte } from "@sveltejs/vite-plugin-svelte";
import { defineConfig } from "vite";

export default defineConfig({
  base: "/hitsound/",
  plugins: [svelte()],
  build: {
    outDir: "dist/hitsound",
    emptyOutDir: true,
  },
  server: {
    proxy: {
      "/hitsound/presets.json": {
        target: "https://complock-mirror.luxus-1e2.workers.dev",
        changeOrigin: true,
      },
      "/hitsound/templates.json": {
        target: "https://complock-mirror.luxus-1e2.workers.dev",
        changeOrigin: true,
      },
      "/hitsound/presets": {
        target: "https://complock-mirror.luxus-1e2.workers.dev",
        changeOrigin: true,
      },
    },
  },
});
