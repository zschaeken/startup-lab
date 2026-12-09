// Proeven voor het raster van Start en de kleur uit een logo. Draaien met: npm run test
// Node leest de TypeScript-bestanden zelf (types worden weggelaten), er is geen pakket nodig.
import assert from "node:assert/strict";
import { test } from "node:test";
import { fitColumns, firstFree, moveCard, overlaps, placeAll, resizeCard, rowsUsed, trimRows } from "../src/lib/grid.ts";
import { dominantColor, textOn } from "../src/lib/tone.ts";

const card = (id, x, y, w, h) => ({ id, x, y, w, h });
const noOverlap = (cards) => cards.every((a, i) => cards.every((b, j) => i === j || !overlaps(a, b)));
const find = (cards, id) => cards.find((entry) => entry.id === id);

test("placeAll vult rij per rij, zoals de oude indeling", () => {
  const placed = placeAll([{ id: "a", w: 4, h: 2 }, { id: "b", w: 4, h: 1 }, { id: "c", w: 4, h: 1 }, { id: "d", w: 2, h: 1 }], 12);
  assert.deepEqual(placed.map(({ x, y }) => [x, y]), [[0, 0], [4, 0], [8, 0], [4, 1]]);
});

test("firstFree gaat onder de laatste kaart als er nergens plaats is", () => {
  assert.deepEqual(firstFree([card("a", 0, 0, 12, 2)], 4, 1, 12), { x: 0, y: 2 });
});

test("twee even grote kaarten wisselen van plek", () => {
  const moved = moveCard([card("a", 0, 0, 2, 1), card("b", 2, 0, 2, 1)], "a", 2, 0, 12);
  assert.deepEqual([find(moved, "a").x, find(moved, "b").x], [2, 0]);
});

test("een kaart onder een andere zetten kan, ook als ernaast plaats is", () => {
  const moved = moveCard([card("github", 0, 0, 2, 1), card("canvas", 2, 0, 2, 1)], "canvas", 0, 1, 12);
  assert.deepEqual([find(moved, "canvas").x, find(moved, "canvas").y], [0, 1]);
  assert.deepEqual([find(moved, "github").x, find(moved, "github").y], [0, 0]);
});

test("wat in de weg ligt schuift naar beneden, en niets overlapt", () => {
  const cards = [card("big", 0, 0, 4, 2), card("a", 4, 0, 2, 1), card("b", 4, 1, 4, 2), card("c", 4, 3, 2, 1)];
  const moved = moveCard(cards, "big", 3, 0, 12);
  assert.ok(noOverlap(moved));
  assert.deepEqual([find(moved, "big").x, find(moved, "big").y], [3, 0]);
});

test("een kaart kan niet buiten het raster", () => {
  const moved = moveCard([card("a", 0, 0, 4, 2)], "a", 20, -3, 12);
  assert.deepEqual([find(moved, "a").x, find(moved, "a").y], [8, 0]);
});

test("groter maken duwt de buren weg", () => {
  const sized = resizeCard([card("a", 0, 0, 2, 1), card("b", 2, 0, 2, 1), card("c", 0, 1, 2, 1)], "a", 4, 2, 12);
  assert.ok(noOverlap(sized));
  assert.deepEqual([find(sized, "a").w, find(sized, "a").h], [4, 2]);
});

test("een smaller venster schuift alles binnen beeld, een breder laat alles staan", () => {
  const cards = [card("a", 0, 0, 4, 2), card("b", 4, 0, 4, 2), card("c", 8, 0, 4, 2)];
  assert.equal(fitColumns(cards, 16), cards);
  const narrow = fitColumns(cards, 8);
  assert.ok(noOverlap(narrow));
  assert.ok(narrow.every((entry) => entry.x + entry.w <= 8));
  assert.equal(rowsUsed(narrow), 4);
});

test("lege rijen verdwijnen", () => {
  const trimmed = trimRows([card("a", 0, 1, 2, 1), card("b", 0, 4, 2, 2)]);
  assert.deepEqual(trimmed.map((entry) => entry.y), [0, 1]);
});

const pixels = (...colors) => colors.flatMap(([r, g, b, a = 255, count = 1]) => Array(count).fill([r, g, b, a]).flat());

test("de kleur van een logo: de kleurige pixels winnen van wit en grijs", () => {
  const color = dominantColor(pixels([255, 255, 255, 255, 50], [0, 120, 255, 255, 20], [120, 120, 120, 255, 5]));
  assert.equal(color, "#0078ff");
});

test("een zwart-wit logo geeft een donkere kleur, een leeg logo niets", () => {
  assert.equal(dominantColor(pixels([20, 20, 22, 255, 30], [255, 255, 255, 255, 30])), "#141416");
  assert.equal(dominantColor(pixels([0, 0, 0, 0, 10])), null);
});

test("tekst op een kleur is wit of donker, wat het best leest", () => {
  assert.equal(textOn("#141416"), "#ffffff");
  assert.equal(textOn("#ff9500"), "#1c1c1e");
  assert.equal(textOn("#5856d6"), "#ffffff");
});
