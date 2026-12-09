// De kleur van een kaart op Start: uit het logo van de link gehaald, of een van de acht vakkleuren.
// Alles gebeurt lokaal op het logo dat al bewaard is. Er gaat niets naar buiten.
import type { ColorName } from "./types.ts";

/** Dezelfde waarden als --solid in theme.css. Hier nodig om de tekstkleur te berekenen. */
export const COLOR_HEX: Record<ColorName, string> = {
  blue: "#007aff",
  green: "#34c759",
  indigo: "#5856d6",
  purple: "#af52de",
  pink: "#ff2d55",
  orange: "#ff9500",
  teal: "#30b0c7",
  brown: "#a2845e",
};

type Rgb = [number, number, number];

const DARK: Rgb = [28, 28, 30];
const WHITE: Rgb = [255, 255, 255];

function toRgb(hex: string): Rgb {
  const value = parseInt(hex.slice(1), 16);
  return [(value >> 16) & 255, (value >> 8) & 255, value & 255];
}

function toHex([r, g, b]: Rgb): string {
  return `#${[r, g, b].map((part) => Math.round(part).toString(16).padStart(2, "0")).join("")}`;
}

/** Helderheid zoals het oog ze ziet (WCAG), van 0 tot 1. */
function luminance(rgb: Rgb): number {
  const [r, g, b] = rgb.map((part) => {
    const value = part / 255;
    return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: Rgb, b: Rgb): number {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (light + 0.05) / (dark + 0.05);
}

/** Witte of donkere tekst: wat het best leesbaar is op deze kleur. */
export function textOn(hex: string): string {
  const color = toRgb(hex);
  return contrast(color, WHITE) >= contrast(color, DARK) ? "#ffffff" : "#1c1c1e";
}

function saturation([r, g, b]: Rgb): number {
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  return max === 0 ? 0 : (max - min) / max;
}

/** De kleur die een logo typeert, uit de pixels (rgba, zoals een canvas ze geeft).
 *  Kleurige pixels tellen zwaarder dan grijze, wit en doorzichtig tellen niet mee.
 *  Een zwart-wit logo (zoals GitHub) geeft zijn donkerste tint. Null als er niets te zien is. */
export function dominantColor(pixels: ArrayLike<number>): string | null {
  // Twaalf bakjes per kleurtoon. Het volste bakje wint, zo mengen rood en blauw niet tot paars.
  const buckets = Array.from({ length: 12 }, () => ({ weight: 0, sum: [0, 0, 0] as Rgb }));
  const grey = { weight: 0, sum: [0, 0, 0] as Rgb };

  for (let index = 0; index < pixels.length; index += 4) {
    const rgb: Rgb = [pixels[index], pixels[index + 1], pixels[index + 2]];
    if (pixels[index + 3] < 128) continue;
    const light = luminance(rgb);
    if (light > 0.9) continue;
    const sat = saturation(rgb);
    const target = sat > 0.25 && light > 0.02 ? buckets[hueBucket(rgb)] : grey;
    const weight = target === grey ? 1 - light : sat * sat;
    target.weight += weight;
    rgb.forEach((part, channel) => (target.sum[channel] += part * weight));
  }

  const best = buckets.reduce((a, b) => (b.weight > a.weight ? b : a));
  // Een paar gekleurde pixels in een verder zwart logo maken het logo niet gekleurd.
  const winner = best.weight > grey.weight * 0.08 ? best : grey;
  if (winner.weight === 0) return null;
  return toHex(winner.sum.map((part) => part / winner.weight) as Rgb);
}

function hueBucket([r, g, b]: Rgb): number {
  const max = Math.max(r, g, b);
  const delta = max - Math.min(r, g, b);
  let hue = 0;
  if (max === r) hue = ((g - b) / delta) % 6;
  else if (max === g) hue = (b - r) / delta + 2;
  else hue = (r - g) / delta + 4;
  return Math.floor((((hue * 60 + 360) % 360) / 360) * 12) % 12;
}

// Een logo verandert zelden: een keer rekenen per logo is genoeg.
const cache = new Map<string, Promise<string | null>>();
const SAMPLE = 24;

/** De typerende kleur van een logo (data-URL). Null als het logo niet te lezen is. */
export function logoColor(icon: string): Promise<string | null> {
  let result = cache.get(icon);
  if (!result) {
    result = readLogo(icon).catch(() => null);
    cache.set(icon, result);
  }
  return result;
}

async function readLogo(icon: string): Promise<string | null> {
  const image = new Image();
  image.src = icon;
  await image.decode();
  const canvas = document.createElement("canvas");
  canvas.width = SAMPLE;
  canvas.height = SAMPLE;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) return null;
  context.drawImage(image, 0, 0, SAMPLE, SAMPLE);
  return dominantColor(context.getImageData(0, 0, SAMPLE, SAMPLE).data);
}
