/**
 * Generates crisp PNG icons (192x192, 512x512, 96x96 badge) for the PWA manifest
 * and Android Web Push notifications using built-in Node zlib (no extra deps).
 */
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ICONS_DIR = path.resolve(__dirname, '..', 'public', 'icons');

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    }
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function encodePNG(width, height, rgba) {
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    const rowStart = y * (stride + 1);
    raw[rowStart] = 0; // filter None
    rgba.copy(raw, rowStart + 1, y * stride, (y + 1) * stride);
  }

  const idat = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([
    signature,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', idat),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

function blendPixel(buf, width, x, y, r, g, b, a) {
  if (a <= 0) return;
  const idx = (y * width + x) * 4;
  const alpha = a / 255;
  const inv = 1 - alpha;
  buf[idx] = Math.round(r * alpha + buf[idx] * inv);
  buf[idx + 1] = Math.round(g * alpha + buf[idx + 1] * inv);
  buf[idx + 2] = Math.round(b * alpha + buf[idx + 2] * inv);
  buf[idx + 3] = Math.min(255, Math.round(a + buf[idx + 3] * inv));
}

function roundedRectDist(px, py, cx, cy, halfW, halfH, radius) {
  const dx = Math.max(Math.abs(px - cx) - (halfW - radius), 0);
  const dy = Math.max(Math.abs(py - cy) - (halfH - radius), 0);
  return Math.hypot(dx, dy) - radius;
}

function renderAppIcon(size, badgeOnly = false) {
  const buf = Buffer.alloc(size * size * 4);
  const s = size;

  for (let y = 0; y < s; y++) {
    for (let x = 0; x < s; x++) {
      const nx = x / s;
      const ny = y / s;

      if (!badgeOnly) {
        // Rounded square gradient background (#0F766E -> #059669 -> #10B981)
        const bgDist = roundedRectDist(nx, ny, 0.5, 0.5, 0.48, 0.48, 0.22);
        const bgAlpha = Math.max(0, Math.min(1, 0.5 - bgDist * s));
        if (bgAlpha > 0) {
          const t = Math.min(1, Math.max(0, (nx + ny) * 0.5));
          const r = Math.round(13 + t * (16 - 13));
          const g = Math.round(110 + t * (185 - 110));
          const b = Math.round(110 + t * (129 - 110));
          blendPixel(buf, s, x, y, r, g, b, Math.round(bgAlpha * 255));
        }
      }

      // White chat bubble body (rounded rectangle)
      const bubbleDist = roundedRectDist(nx, ny, 0.5, 0.46, 0.28, 0.21, 0.09);
      // Chat tail triangle at bottom-left
      const inTail =
        nx >= 0.28 &&
        nx <= 0.42 &&
        ny >= 0.62 &&
        ny <= 0.76 &&
        ny - 0.62 <= (0.42 - nx) * 1.15 &&
        nx - 0.28 <= (0.76 - ny) * 1.15 + 0.02;

      const bubbleAlpha = inTail
        ? 1
        : Math.max(0, Math.min(1, 0.5 - bubbleDist * s));

      if (bubbleAlpha > 0) {
        blendPixel(buf, s, x, y, 255, 255, 255, Math.round(bubbleAlpha * 255));
      }

      // Three green chat dots inside the white bubble
      if (!badgeOnly) {
        for (const dotX of [0.39, 0.5, 0.61]) {
          const d = Math.hypot(nx - dotX, ny - 0.46) - 0.038;
          const dotAlpha = Math.max(0, Math.min(1, 0.5 - d * s));
          if (dotAlpha > 0) {
            blendPixel(buf, s, x, y, 16, 150, 114, Math.round(dotAlpha * 255));
          }
        }
      }
    }
  }

  return encodePNG(s, s, buf);
}

fs.mkdirSync(ICONS_DIR, { recursive: true });
fs.writeFileSync(path.join(ICONS_DIR, 'icon-192.png'), renderAppIcon(192, false));
fs.writeFileSync(path.join(ICONS_DIR, 'icon-512.png'), renderAppIcon(512, false));
fs.writeFileSync(path.join(ICONS_DIR, 'badge-96.png'), renderAppIcon(96, true));
console.log('Generated icons in', ICONS_DIR);
