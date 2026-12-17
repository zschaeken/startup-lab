// Maakt de iconen voor het beginscherm van een gsm uit site/logo.svg (node scripts/phone-icons.mjs).
//
// Waarom een eigen versie: het gewone logo is een tegel met ronde hoeken en een doorzichtige rand.
// iOS kleurt die rand zwart en knipt daarna zelf ronde hoeken uit, dus de tegel leek te klein.
// Android doet hetzelfde met een wit rondje. Een icoon voor het beginscherm moet het hele vlak
// vullen, zonder eigen hoeken: de gsm knipt de vorm zelf.
//
// Het cijfer blijft binnen de veilige zone van Android (een cirkel van 80% in het midden), dat is
// nagerekend voor de vier vlakken van de tekening.
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { open as openEdge, sleep } from "./edge.mjs";

const ROOT = fileURLToPath(new URL("../../../", import.meta.url));
const PHONE = join(ROOT, "src/app/src/phone/public");

// Naam en grootte in pixels. 180 is wat een iPhone vraagt voor het beginscherm.
const ICONS = [
  { file: join(PHONE, "apple-touch-icon.png"), size: 180 },
  { file: join(PHONE, "icon-maskable-512.png"), size: 512 },
  { file: join(ROOT, "site/apple-touch-icon.png"), size: 180 },
];

/** Het logo zonder rand en zonder ronde hoeken: de tegel wordt het hele beeld. */
function fullBleed(svg) {
  const changed = svg.replace('viewBox="0 0 1024 1024"', 'viewBox="64 64 896 896"').replace(' rx="200"', "");
  if (changed === svg || changed.includes("rx=")) throw new Error("site/logo.svg is veranderd: pas fullBleed aan");
  return changed;
}

const svg = fullBleed(readFileSync(join(ROOT, "site/logo.svg"), "utf8"));
const page = `<body style="margin:0"><img style="display:block;width:100vw;height:100vw" src="data:image/svg+xml;base64,${Buffer.from(svg, "utf8").toString("base64")}"></body>`;

const profile = mkdtempSync(join(tmpdir(), "onefold-icons-"));
const edge = await openEdge(profile, 512, 512);
try {
  await edge.go(`data:text/html;base64,${Buffer.from(page, "utf8").toString("base64")}`, "img");
  for (const icon of ICONS) {
    // Schaal 1: een pixel van het beeld is een pixel in het bestand.
    await edge.send("Emulation.setDeviceMetricsOverride", { width: icon.size, height: icon.size, deviceScaleFactor: 1, mobile: false });
    await edge.shot(icon.file, { x: 0, y: 0, width: icon.size, height: icon.size });
    console.log(`ok    ${icon.size} px  ${icon.file}`);
  }
} finally {
  await edge.close();
  // Edge laat zijn map soms nog even vast. Dan blijft ze in de tijdelijke map staan: geen ramp.
  await sleep(1500);
  try {
    rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 });
  } catch {
    console.log(`let op: tijdelijke map niet gewist: ${profile}`);
  }
}
