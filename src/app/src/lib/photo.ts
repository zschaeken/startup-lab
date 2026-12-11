// De achtergrondfoto kleiner maken voor ze bewaard wordt.
// Een foto van een telefoon is al snel 4000 px breed en 5 MB. Het venster toont ze wazig en
// hoogstens schermbreed: alles boven 1920 px kost alleen geheugen en opstarttijd.

const MAX_SIDE = 1920;
const JPEG_QUALITY = 0.85;

/** De bytes van een foto, in gewoon geheugen (dat wil een Blob). */
export type PhotoBytes = Uint8Array<ArrayBuffer>;

/** Een JPEG begint altijd met de bytes FF D8. */
function isJpeg(bytes: PhotoBytes): boolean {
  return bytes[0] === 0xff && bytes[1] === 0xd8;
}

function toJpeg(canvas: HTMLCanvasElement): Promise<Blob | null> {
  return new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", JPEG_QUALITY));
}

/**
 * Geeft de foto terug als JPEG van hoogstens 1920 px. Een JPEG die al klein genoeg is
 * blijft onaangeroerd, zodat dezelfde foto nooit twee keer kwaliteit verliest.
 * Lukt het verkleinen niet, dan komt het origineel terug: Rust controleert de soort
 * en geeft dan de fout.
 */
export async function shrinkPhoto(original: PhotoBytes): Promise<PhotoBytes> {
  try {
    const bitmap = await createImageBitmap(new Blob([original]));
    const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
    if (scale === 1 && isJpeg(original)) {
      bitmap.close();
      return original;
    }
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    const context = canvas.getContext("2d");
    if (!context) return original;
    // JPEG kent geen doorzichtigheid: zonder wit vlak wordt een doorzichtige PNG zwart.
    context.fillStyle = "#fff";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();
    const blob = await toJpeg(canvas);
    if (!blob || blob.size >= original.byteLength) return original;
    return new Uint8Array(await blob.arrayBuffer());
  } catch {
    return original;
  }
}

// ---- De wazige achtergrond ----
// Vroeger maakte de WebView de foto bij elk beeld opnieuw wazig (backdrop-filter op het hele
// venster). Dat viel soms een fractie van een seconde weg: je zag dan even de scherpe foto.
// Nu maken we de foto een keer wazig, bij het laden, en tonen we dat beeld als gewone
// achtergrond. Wat al wazig is, kan niet meer flikkeren, en het kost per beeld niets.

/** Hoe breed het venster was toen de blur in pixels gekozen werd (40 px en 14 px). */
const REFERENCE_WIDTH = 1200;

type BlurLook = { blur: number; saturate: number; scrim: number; width: number };

// Zelfde waarden als vroeger in theme.css. Hoe sterker de blur, hoe kleiner het beeld mag
// zijn waarop we rekenen: details zijn er toch niet meer.
const LOOKS: Record<"soft" | "clear", BlurLook> = {
  soft: { blur: 40, saturate: 1.25, scrim: 0.2, width: 320 },
  clear: { blur: 14, saturate: 1.2, scrim: 0.1, width: 800 },
};

/** Een keer vegen in een richting: elk punt wordt het gemiddelde van zijn buren. */
function boxPass(from: Float32Array, to: Float32Array, width: number, height: number, radius: number, sideways: boolean) {
  const lines = sideways ? height : width;
  const length = sideways ? width : height;
  const step = sideways ? 4 : width * 4;
  const size = radius * 2 + 1;
  for (let line = 0; line < lines; line++) {
    const start = sideways ? line * width * 4 : line * 4;
    for (let channel = 0; channel < 3; channel++) {
      // Aan de rand tellen we het randpunt meermaals, zodat de rand niet donker wordt.
      let sum = 0;
      for (let offset = -radius; offset <= radius; offset++) {
        const at = Math.min(length - 1, Math.max(0, offset));
        sum += from[start + at * step + channel];
      }
      for (let index = 0; index < length; index++) {
        to[start + index * step + channel] = sum / size;
        const leaving = Math.max(0, index - radius);
        const entering = Math.min(length - 1, index + radius + 1);
        sum += from[start + entering * step + channel] - from[start + leaving * step + channel];
      }
    }
  }
}

/** Kleuren iets voller en een witte waas erover, zoals de oude lagen in theme.css. */
function tone(pixels: Float32Array, out: Uint8ClampedArray, look: BlurLook) {
  for (let index = 0; index < out.length; index += 4) {
    const red = pixels[index];
    const green = pixels[index + 1];
    const blue = pixels[index + 2];
    const light = 0.213 * red + 0.715 * green + 0.072 * blue;
    const keep = 1 - look.scrim;
    out[index] = (light + (red - light) * look.saturate) * keep + 255 * look.scrim;
    out[index + 1] = (light + (green - light) * look.saturate) * keep + 255 * look.scrim;
    out[index + 2] = (light + (blue - light) * look.saturate) * keep + 255 * look.scrim;
    out[index + 3] = 255;
  }
}

/**
 * De foto als wazig beeld voor achter het venster, of null als het niet lukt.
 * Drie keer vegen in elke richting geeft bijna dezelfde zachte blur als CSS `blur()`.
 */
export async function blurPhoto(photo: Blob, style: "soft" | "clear"): Promise<Blob | null> {
  try {
    const look = LOOKS[style];
    const bitmap = await createImageBitmap(photo);
    const width = Math.min(look.width, bitmap.width);
    const height = Math.max(1, Math.round((bitmap.height * width) / bitmap.width));
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d");
    if (!context) return null;
    context.fillStyle = "#fff";
    context.fillRect(0, 0, width, height);
    context.drawImage(bitmap, 0, 0, width, height);
    bitmap.close();

    const image = context.getImageData(0, 0, width, height);
    let current = Float32Array.from(image.data);
    let spare = new Float32Array(current.length);
    const radius = Math.max(1, Math.round((look.blur * width) / REFERENCE_WIDTH));
    for (let pass = 0; pass < 3; pass++) {
      boxPass(current, spare, width, height, radius, true);
      boxPass(spare, current, width, height, radius, false);
    }
    tone(current, image.data, look);
    context.putImageData(image, 0, 0);
    // PNG: de blokjes van JPEG zouden zichtbaar worden als dit kleine beeld het venster vult.
    return await new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
  } catch {
    return null;
  }
}
