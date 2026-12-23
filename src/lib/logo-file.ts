"use client";

const SIDE = 192;
/** The database takes up to 120,000 characters */
const LIMIT = 110_000;

/** The owner's picture as a small square data URL, or null when it isn't a picture this phone can open. */
export async function logoFromFile(file: File): Promise<string | null> {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const w = img.naturalWidth || SIDE;
    const h = img.naturalHeight || SIDE;
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = SIDE;
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;
    const k = Math.min(SIDE / w, SIDE / h);
    const draw = () => ctx.drawImage(img, (SIDE - w * k) / 2, (SIDE - h * k) / 2, w * k, h * k);
    ctx.imageSmoothingQuality = "high";
    draw();
    // A browser that can't write webp answers with png
    let out = canvas.toDataURL("image/webp", 0.9);
    if (out.length > LIMIT) {
      ctx.globalCompositeOperation = "destination-over";
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, SIDE, SIDE);
      out = canvas.toDataURL("image/jpeg", 0.85);
    }
    return out.length <= LIMIT && /^data:image\/(webp|png|jpeg);base64,/.test(out) ? out : null;
  } catch {
    return null;
  } finally {
    URL.revokeObjectURL(url);
  }
}
