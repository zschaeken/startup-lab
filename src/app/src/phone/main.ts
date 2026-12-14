// De web-app voor op de gsm (decision 0019). Gebouwd met `npm run build:phone` naar site/gsm/.
import { mount } from "svelte";
import App from "./App.svelte";
import "../lib/theme.css";
import "./phone.css";

mount(App, { target: document.getElementById("app")! });

// De service worker bewaart de bestanden van de app, zodat ze ook zonder internet opent.
// Alleen in de gebouwde versie: in `vite dev` zou hij oude bestanden blijven tonen.
if (import.meta.env.PROD && "serviceWorker" in navigator) {
  navigator.serviceWorker.register("sw.js").catch(() => {
    // Geen service worker (bv. een privévenster): de app werkt, alleen niet zonder internet.
  });
}
