// De web-app voor op de gsm (decision 0019): bron in src/phone/, resultaat in site/gsm/.
// Zelfde Svelte en Vite als de app op de pc, zonder SvelteKit: een gewone pagina.
import { defineConfig } from "vite";
import { svelte, vitePreprocess } from "@sveltejs/vite-plugin-svelte";

export default defineConfig({
  root: "src/phone",
  base: "/gsm/",
  plugins: [svelte({ configFile: false, preprocess: vitePreprocess() })],
  build: {
    outDir: "../../../../site/gsm",
    emptyOutDir: true,
    // Geen bronkaarten online: niemand heeft ze nodig.
    sourcemap: false,
  },
  server: { port: 1430, strictPort: true, host: "127.0.0.1" },
});
