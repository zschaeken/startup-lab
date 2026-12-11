// Start een onzichtbare Edge en geeft een paar hulpjes om een pagina te besturen en te fotograferen.
import { spawn } from "node:child_process";
import { writeFileSync } from "node:fs";
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export async function open(profile, width = 1200, height = 720) {
  const proc = spawn("C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe", ["--headless=new", "--remote-debugging-port=9334", `--user-data-dir=${profile}`, "--no-first-run", "--disable-extensions", "about:blank"], { stdio: "ignore" });
  let list; for (let i = 0; i < 60; i++) { try { list = await (await fetch("http://127.0.0.1:9334/json")).json(); if (list.length) break; } catch {} await sleep(250); }
  const ws = new WebSocket(list.find((p) => p.type === "page").webSocketDebuggerUrl);
  let id = 0; const pending = new Map();
  const send = (method, params = {}) => new Promise((res) => { const i = ++id; pending.set(i, res); ws.send(JSON.stringify({ id: i, method, params })); });
  ws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.id && pending.has(d.id)) { pending.get(d.id)(d); pending.delete(d.id); } };
  await new Promise((r) => (ws.onopen = r));
  await send("Page.enable"); await send("Runtime.enable");
  const ev = async (expression) => { const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }); if (r.result?.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description ?? JSON.stringify(r.result.exceptionDetails)); return r.result?.result?.value; };
  const size = (w, h) => send("Emulation.setDeviceMetricsOverride", { width: w, height: h, deviceScaleFactor: 2, mobile: false });
  await size(width, height);
  const go = async (url, ready = ".grid .card") => { await send("Page.navigate", { url }); for (let i = 0; i < 80; i++) { await sleep(250); if (await ev(`!!document.querySelector(${JSON.stringify(ready)})`).catch(() => false)) break; } await sleep(900); };
  const shot = async (file, clip) => { const r = await send("Page.captureScreenshot", { format: "png", ...(clip ? { clip: { ...clip, scale: 1 } } : {}) }); writeFileSync(file, Buffer.from(r.result.data, "base64")); };
  const mouse = (type, x, y, extra = {}) => send("Input.dispatchMouseEvent", { type, x, y, pointerType: "mouse", ...extra });
  const press = (x, y) => mouse("mousePressed", x, y, { button: "left", buttons: 1, clickCount: 1 });
  const release = (x, y) => mouse("mouseReleased", x, y, { button: "left", buttons: 0, clickCount: 1 });
  const drag = async (x, y) => mouse("mouseMoved", x, y, { button: "left", buttons: 1 });
  const click = async (x, y) => { await mouse("mouseMoved", x, y); await press(x, y); await release(x, y); };
  const rect = (selector) => ev(`(() => { const el = document.querySelector(${JSON.stringify(selector)}); if (!el) return null; const b = el.getBoundingClientRect(); return { x: b.x, y: b.y, w: b.width, h: b.height, cx: b.x + b.width / 2, cy: b.y + b.height / 2 }; })()`);
  const close = async () => { await send("Browser.close").catch(() => {}); ws.close(); proc.kill(); };
  return { send, ev, size, go, shot, mouse, press, release, drag, click, rect, close };
}
