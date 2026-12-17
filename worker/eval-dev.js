// Alleen voor de meting op de eigen laptop (src/app/scripts/eval-ai.mjs). Wordt nooit gedeployed:
// de echte Worker is worker/index.js en heeft dit pad niet.
//
// Waarom een eigen Worker'tje: het pad /api/gsm/ai heeft een dagmaximum per gsm, en de meting moet
// tientallen zinnen bij meerdere modellen proberen. Hier kiest de meting zelf het model.
import { understand } from "./ai.js";

const LOCAL = new Set(["localhost", "127.0.0.1", "[::1]"]);

export default {
  async fetch(request, env) {
    // Zou dit ooit toch online staan, dan doet het niets: anders kan iedereen onze Neurons opmaken.
    if (!LOCAL.has(new URL(request.url).hostname)) return new Response("alleen lokaal", { status: 403 });
    if (request.method !== "POST") return new Response("alleen POST", { status: 405 });
    const { model, zin } = await request.json();
    const started = Date.now();
    try {
      const result = await understand(env.AI, model, zin);
      return Response.json({ ...result, ms: Date.now() - started });
    } catch (err) {
      return Response.json({ fout: String(err?.message ?? err), ms: Date.now() - started }, { status: 502 });
    }
  },
};
