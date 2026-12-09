/**
 * Builds the launcher and notification icons from the BharatDoc logo.
 *
 *   node apps/mobile/scripts/generate-app-icons.mjs
 *
 * Writes into `assets/app-icon/` (referenced from `app.json`):
 *   - icon.png                 1024 px, the logo as drawn (legacy launcher icon, store fallback)
 *   - store-icon-512.png       512 px, opaque square for the Play listing (Play rounds it itself)
 *   - adaptive-foreground.png  the logo's white and coloured art on transparency, shrunk into
 *                              Android's adaptive-icon safe zone so no launcher mask clips it
 *   - adaptive-background.png  the logo's blue gradient, full bleed
 *   - adaptive-monochrome.png  the art in one colour, for Android 13+ themed icons
 *   - notification-icon.png    96 px white silhouette (Android tints it; colour is ignored)
 *
 * The art is separated from the blue tile by how "un-blue" each pixel is. Edge pixels keep a
 * blue tint, which disappears against the matching blue background layer.
 */

import { Buffer } from 'node:buffer';
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const mobile = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SOURCE = path.join(mobile, 'assets/auth/bharatdoc-logo.png');
const OUT = path.join(mobile, 'assets/app-icon');

// The logo's own gradient: sampled near its top-left and bottom-right corners.
const BLUE_TOP_LEFT = '#079DFE';
const BLUE_BOTTOM_RIGHT = '#021DCE';
const SIZE = 1024;
/** Adaptive icons are 108 dp with a 66 dp circle that every launcher mask keeps. */
const SAFE_FRACTION = 62 / 108;

function gradientSvg(size) {
  return Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}">` +
      `<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1">` +
      `<stop offset="0" stop-color="${BLUE_TOP_LEFT}"/><stop offset="1" stop-color="${BLUE_BOTTOM_RIGHT}"/>` +
      `</linearGradient></defs><rect width="100%" height="100%" fill="url(#g)"/></svg>`,
  );
}

const clamp01 = (v) => Math.min(1, Math.max(0, v));

/**
 * Art = high red (white, orange, grey) or green above blue (the green line). The blue tile, its
 * drop shadows and its near-black rim have neither, so they drop out.
 */
function artAlpha(r, g, b, a) {
  if (a < 250) return 0;
  return Math.round(Math.max(clamp01((r - 70) / 110), clamp01((g - b - 20) / 80)) * 255);
}

/** For one-colour icons: only the white shapes, so the document's coloured lines cut through. */
function whiteAlpha(r, g, b, a) {
  if (a < 250) return 0;
  return Math.round(clamp01((Math.min(r, g, b) - 110) / 110) * 255);
}

async function extractArt(alphaOf) {
  const { data, info } = await sharp(SOURCE)
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const out = Buffer.alloc(data.length);
  let minX = info.width;
  let minY = info.height;
  let maxX = 0;
  let maxY = 0;
  for (let y = 0; y < info.height; y += 1) {
    for (let x = 0; x < info.width; x += 1) {
      const i = (y * info.width + x) * 4;
      const alpha = alphaOf(data[i], data[i + 1], data[i + 2], data[i + 3]);
      out[i] = data[i];
      out[i + 1] = data[i + 1];
      out[i + 2] = data[i + 2];
      out[i + 3] = alpha;
      if (alpha > 24) {
        minX = Math.min(minX, x);
        minY = Math.min(minY, y);
        maxX = Math.max(maxX, x);
        maxY = Math.max(maxY, y);
      }
    }
  }
  const box = { left: minX, top: minY, width: maxX - minX + 1, height: maxY - minY + 1 };
  return { art: out, info, box };
}

/** The art cropped to its box and centred on a transparent square, its longer side = `fit`. */
async function placeArt(raw, info, box, canvas, fit, colour) {
  let pixels = raw;
  if (colour) {
    pixels = Buffer.from(raw);
    for (let i = 0; i < pixels.length; i += 4) {
      pixels[i] = colour[0];
      pixels[i + 1] = colour[1];
      pixels[i + 2] = colour[2];
    }
  }
  const scale = fit / Math.max(box.width, box.height);
  const art = await sharp(pixels, { raw: { width: info.width, height: info.height, channels: 4 } })
    .extract(box)
    .resize(Math.round(box.width * scale), Math.round(box.height * scale))
    .png()
    .toBuffer();
  const meta = await sharp(art).metadata();
  return sharp({
    create: {
      width: canvas,
      height: canvas,
      channels: 4,
      background: { r: 0, g: 0, b: 0, alpha: 0 },
    },
  })
    .composite([
      {
        input: art,
        left: Math.round((canvas - (meta.width ?? 0)) / 2),
        top: Math.round((canvas - (meta.height ?? 0)) / 2),
      },
    ])
    .png();
}

async function main() {
  mkdirSync(OUT, { recursive: true });
  const { art, info, box } = await extractArt(artAlpha);
  // The white shapes alone sit inside the full art's box: place them by that box so the
  // one-colour icons line up with the coloured one.
  const { art: white } = await extractArt(whiteAlpha);

  await sharp(SOURCE).resize(SIZE, SIZE).png().toFile(path.join(OUT, 'icon.png'));
  await sharp(gradientSvg(SIZE)).png().toFile(path.join(OUT, 'adaptive-background.png'));

  const foreground = await placeArt(art, info, box, SIZE, SIZE * SAFE_FRACTION);
  await foreground.toFile(path.join(OUT, 'adaptive-foreground.png'));

  const mono = await placeArt(white, info, box, SIZE, SIZE * SAFE_FRACTION, [255, 255, 255]);
  await mono.toFile(path.join(OUT, 'adaptive-monochrome.png'));

  // Notification icons are 24 dp with a 2 dp margin: 96 px at xxxhdpi.
  const notification = await placeArt(white, info, box, 96, 80, [255, 255, 255]);
  await notification.toFile(path.join(OUT, 'notification-icon.png'));

  // Play listing icon: 512 px, opaque, full bleed (Play applies its own corner radius).
  const storeArt = await (await placeArt(art, info, box, 512, 512 * 0.7)).toBuffer();
  await sharp(gradientSvg(512))
    .composite([{ input: storeArt }])
    .flatten()
    .png()
    .toFile(path.join(OUT, 'store-icon-512.png'));

  process.stdout.write(`art box ${JSON.stringify(box)} → ${OUT}
`);
}

await main();
