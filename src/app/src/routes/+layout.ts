// Tauri doesn't have a Node.js server to do proper SSR
// so we use adapter-static with a fallback to index.html to put the site in SPA mode
// See: https://svelte.dev/docs/kit/single-page-apps
// See: https://v2.tauri.app/start/frontend/sveltekit/ for more info
export const ssr = false;

// `npm run dev` in een gewone browser heeft geen Tauri. Dan laden we verzonnen demo-data,
// zodat je schermen kan nakijken zonder Rust-build. In de echte app bestaat
// __TAURI_INTERNALS__ al, en in een release-build is DEV false: dan valt dit stuk weg.
export async function load() {
  if (import.meta.env.DEV && !("__TAURI_INTERNALS__" in window)) {
    const { installMock } = await import("#lib/dev/mock.ts");
    installMock();
  }
}
