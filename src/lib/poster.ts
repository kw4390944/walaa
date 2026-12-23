"use client";

import QRCode from "qrcode";
import { STAMP_PATH, WORDMARK_AR } from "@/components/brand-mark";
import { stampWord } from "./counter-text";
import type { Business, Locale } from "./types";

export type PaperSize = "A4" | "A5";
export type PosterLook = "yellow" | "purple";

/** Millimetres, and pixels at 300 dots per inch */
export const PAPER: Record<PaperSize, { w: number; h: number; px: { w: number; h: number } }> = {
  A4: { w: 210, h: 297, px: { w: 2480, h: 3508 } },
  A5: { w: 148, h: 210, px: { w: 1748, h: 2480 } },
};

const INK = "#2a1140";
const YELLOW = "#ffc629";
const LOOK = {
  yellow: { bg: YELLOW, text: INK, soft: "rgba(42, 17, 64, 0.78)", stamp: INK, onStamp: YELLOW, pill: INK, onPill: YELLOW },
  purple: { bg: INK, text: "#ffffff", soft: "#d9c8f2", stamp: YELLOW, onStamp: INK, pill: YELLOW, onPill: INK },
};

/** The page is drawn 1240 units wide, whatever the paper */
const W = 1240;
const GIFT = ["M3 8h18v4H3z", "M12 8v13", "M19 12v7a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2v-7", "M7.5 8a2.5 2.5 0 0 1 0-5A4.8 8 0 0 1 12 8a4.8 8 0 0 1 4.5-5 2.5 2.5 0 0 1 0 5"];

export interface PosterContent {
  business: Business;
  joinUrl: string;
  locale: Locale;
  look: PosterLook;
  size: PaperSize;
}

/** What the shop promises, in one line: "5 أختام = حلاقة مجانية" */
export function posterOffer(b: Business, locale: Locale): { stamps: number | null; line: string | null } {
  if (b.stampMode === "service") {
    const g = [...(b.gifts ?? [])].sort((x, y) => x.cost - y.cost)[0];
    return { stamps: null, line: g ? `${stampWord(g.cost, locale)} = ${g.title}` : null };
  }
  const gift = (locale === "ar" ? b.rewardTitleAr : b.rewardTitle).trim();
  return { stamps: b.stampsRequired, line: gift ? `${stampWord(b.stampsRequired, locale)} = ${gift}` : null };
}

function brandFont(): string {
  const probe = document.createElement("span");
  probe.style.fontFamily = "var(--font-baloo)";
  document.body.append(probe);
  const family = getComputedStyle(probe).fontFamily;
  probe.remove();
  return family || "sans-serif";
}

async function picture(src: string): Promise<HTMLImageElement | null> {
  const img = new Image();
  img.src = src;
  return img.decode().then(() => img, () => null);
}

/** Breaks a text into at most two lines and picks the biggest size that fits. */
function fit(ctx: CanvasRenderingContext2D, font: (px: number) => string, text: string, max: number, min: number, width: number) {
  const words = text.split(/\s+/).filter(Boolean);
  const wide = (s: string) => ctx.measureText(s).width;
  for (let px = max; ; px -= 4) {
    ctx.font = font(px);
    if (wide(text) <= width) return { px, lines: [text] };
    // Two lines only once one line would be clearly smaller
    if (px <= max * 0.78 && words.length > 1) {
      let best: string[] | null = null;
      for (let i = 1; i < words.length; i++) {
        const pair = [words.slice(0, i).join(" "), words.slice(i).join(" ")];
        if (!best || Math.max(...pair.map(wide)) < Math.max(...best.map(wide))) best = pair;
      }
      if (best && Math.max(...best.map(wide)) <= width) return { px, lines: best };
    }
    if (px <= min) {
      let cut = text;
      while (cut.length > 1 && wide(`${cut}…`) > width) cut = cut.slice(0, -1);
      return { px, lines: [`${cut.trim()}…`] };
    }
  }
}

export async function drawPoster(canvas: HTMLCanvasElement, { business: b, joinUrl, locale, look, size }: PosterContent): Promise<void> {
  const ar = locale === "ar";
  const c = LOOK[look];
  const { px } = PAPER[size];
  const family = brandFont();
  const font = (n: number) => `800 ${n}px ${family}`;
  const name = (ar ? b.nameAr : b.name).trim() || b.nameAr || b.name;
  const offer = posterOffer(b, locale);
  await document.fonts.load(font(60), `${name}${offer.line ?? ""}كل زيارة بختم Aa1`).catch(() => undefined);
  const logo = b.logoUrl ? await picture(b.logoUrl) : null;

  canvas.width = px.w;
  canvas.height = px.h;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("NO_CANVAS");
  const k = px.w / W;
  const H = px.h / k;
  ctx.setTransform(k, 0, 0, k, 0, 0);
  ctx.fillStyle = c.bg;
  ctx.fillRect(0, 0, W, H + 1);
  ctx.textAlign = "center";
  ctx.textBaseline = "alphabetic";
  ctx.direction = ar ? "rtl" : "ltr";

  const stampPath = new Path2D(STAMP_PATH);
  const stamp = (x: number, y: number, r: number, color: string) => {
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(r, r);
    ctx.fillStyle = color;
    ctx.fill(stampPath);
    ctx.restore();
  };

  // Big quiet stamps behind everything
  ctx.globalAlpha = look === "yellow" ? 0.09 : 0.07;
  stamp(60, 90, 300, look === "yellow" ? "#ffffff" : "#d9c8f2");
  stamp(W - 40, H - 260, 380, look === "yellow" ? "#ffffff" : "#d9c8f2");
  ctx.globalAlpha = 1;

  // Each block says how tall it is and draws itself; the air between them is shared out
  const blocks: { h: number; draw: (y: number) => void }[] = [];
  const text = (value: string, max: number, min: number, color: string, width = W - 200) => {
    const f = fit(ctx, font, value, max, min, width);
    const lh = f.px * 1.28;
    blocks.push({
      h: lh * f.lines.length,
      draw: (y) => {
        ctx.font = font(f.px);
        ctx.fillStyle = color;
        f.lines.forEach((l, i) => ctx.fillText(l, W / 2, y + lh * i + f.px * 0.98));
      },
    });
  };

  if (logo) {
    const s = 156;
    blocks.push({
      h: s,
      draw: (y) => {
        ctx.save();
        ctx.beginPath();
        ctx.roundRect(W / 2 - s / 2, y, s, s, 38);
        ctx.fillStyle = "#ffffff";
        ctx.fill();
        ctx.clip();
        const z = Math.min(s / logo.naturalWidth, s / logo.naturalHeight);
        const lw = logo.naturalWidth * z;
        const lh = logo.naturalHeight * z;
        ctx.drawImage(logo, W / 2 - lw / 2, y + s / 2 - lh / 2, lw, lh);
        ctx.restore();
      },
    });
  }
  text(name, 132, 68, c.text);
  text(ar ? "كل زيارة بختم" : "A stamp every visit", 66, 54, c.soft);

  if (offer.stamps) {
    const n = offer.stamps;
    const perRow = n <= 7 ? n : Math.ceil(n / 2);
    const rows = Math.ceil(n / perRow);
    const cell = Math.min(rows > 1 ? 122 : 150, (W - 180) / perRow);
    const r = cell * 0.44;
    blocks.push({
      h: cell * rows,
      draw: (y) => {
        for (let i = 0; i < n; i++) {
          const row = Math.floor(i / perRow);
          const inRow = Math.min(perRow, n - row * perRow);
          const at = (i % perRow) - (inRow - 1) / 2;
          const x = W / 2 + (ar ? -at : at) * cell;
          const cy = y + cell * (row + 0.5);
          stamp(x, cy, r, c.stamp);
          if (i === n - 1) {
            const g = (r * 1.05) / 24;
            ctx.save();
            ctx.translate(x - 12 * g, cy - 12 * g);
            ctx.scale(g, g);
            ctx.strokeStyle = c.onStamp;
            ctx.lineWidth = 2;
            ctx.lineCap = ctx.lineJoin = "round";
            GIFT.forEach((d) => ctx.stroke(new Path2D(d)));
            ctx.restore();
          } else {
            ctx.font = font(r * 0.95);
            ctx.fillStyle = c.onStamp;
            ctx.fillText(String(i + 1), x, cy + r * 0.33);
          }
        }
      },
    });
  }

  if (offer.line) {
    const f = fit(ctx, font, offer.line, 74, 40, W - 320);
    const lh = f.px * 1.3;
    const h = lh * f.lines.length + 44;
    const w = Math.max(...f.lines.map((l) => ctx.measureText(l).width)) + 130;
    blocks.push({
      h,
      draw: (y) => {
        ctx.beginPath();
        ctx.roundRect(W / 2 - w / 2, y, w, h, Math.min(h / 2, 70));
        ctx.fillStyle = c.pill;
        ctx.fill();
        ctx.font = font(f.px);
        ctx.fillStyle = c.onPill;
        f.lines.forEach((l, i) => ctx.fillText(l, W / 2, y + 22 + lh * i + f.px * 0.99));
      },
    });
  }

  const qr = QRCode.create(joinUrl, { errorCorrectionLevel: "M" }).modules;
  const markH = 66;
  // The code takes the room the words leave, within what still scans well from a step away
  const words = blocks.reduce((sum, x) => sum + x.h, 0);
  const room = H - 150 - words - markH - 38 * (blocks.length + 1) - 185;
  const target = Math.min(560, Math.max(380, room));
  // Whole pixels per square, so the edges stay sharp
  const unit = Math.max(1, Math.floor((target * k) / qr.size)) / k;
  const side = unit * qr.size;
  const box = side + unit * 5;
  const cardH = box + 24 + 100;
  blocks.push({
    h: cardH,
    draw: (y) => {
      const x = W / 2 - box / 2;
      ctx.beginPath();
      ctx.roundRect(x - 24, y, box + 48, cardH, 56);
      ctx.fillStyle = "#ffffff";
      ctx.fill();
      const ox = Math.round((W / 2 - side / 2) * k);
      const oy = Math.round((y + 24 + unit * 2.5) * k);
      const u = Math.round(unit * k);
      ctx.save();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.fillStyle = INK;
      for (let i = 0; i < qr.size; i++) for (let j = 0; j < qr.size; j++) if (qr.get(i, j)) ctx.fillRect(ox + j * u, oy + i * u, u, u);
      ctx.restore();
      const label = fit(ctx, font, ar ? "صوّر الكود وخد كارتك" : "Scan to get your card", 58, 40, box);
      ctx.font = font(label.px);
      ctx.fillStyle = INK;
      ctx.fillText(label.lines[0], W / 2, y + box + 24 + 42);
    },
  });

  blocks.push({
    h: markH,
    draw: (y) => {
      const z = markH / 836;
      ctx.save();
      ctx.translate(W / 2 - (959 * z) / 2 - 22 * z, y - 8 * z);
      ctx.scale(z, z);
      ctx.fillStyle = c.text;
      ctx.fill(new Path2D(WORDMARK_AR.letters));
      ctx.fillStyle = "#ff5436";
      ctx.fill(new Path2D(WORDMARK_AR.dots));
      ctx.restore();
    },
  });

  const used = blocks.reduce((sum, x) => sum + x.h, 0);
  const gap = Math.min(76, (H - used - 130) / (blocks.length - 1));
  let y = (H - used - gap * (blocks.length - 1)) / 2;
  for (const block of blocks) {
    block.draw(y);
    y += block.h + gap;
  }
}
