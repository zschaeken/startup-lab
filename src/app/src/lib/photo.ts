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
