// Profile photo helpers (Dec 2026): crop geometry and "shrink until it fits".
// The member crops the photo to a square in the photo studio (account.jsx); the crop is drawn on a canvas and saved as
// WebP (JPEG where the browser cannot make WebP), trying smaller sizes and lower quality until the file is at most
// PHOTO_TARGET_BYTES. The API refuses a saved photo over 200 KB (api/app/member/profilePhoto.js); the browser aims a
// little lower because the storage service re-encodes what it receives.
// Pure functions only (no DOM), so tests can import this file directly.

export const PHOTO_MAX_BYTES = 200 * 1024; // the rule (the API checks this)
export const PHOTO_TARGET_BYTES = 150 * 1024; // what the browser aims for
export const SOURCE_MAX_BYTES = 15 * 1024 * 1024; // the photo a member picks (it is shrunk before upload)
export const OUT_SIZES = [512, 448, 384, 320, 256];
export const QUALITIES = [0.88, 0.8, 0.72, 0.64, 0.56];
export const ZOOM_MIN = 1;
export const ZOOM_MAX = 4;

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

// The image fills the square view (`view` CSS px) at zoom 1, like object-fit: cover.
export function coverScale(w, h, view) {
  return view / Math.min(w, h);
}

// Keeps the image covering the whole view: the offset (CSS px, image centre from view centre) can only move as far
// as the image overhangs the view.
export function clampOffset({ w, h, view, zoom, x, y }) {
  const s = coverScale(w, h, view) * clamp(zoom, ZOOM_MIN, ZOOM_MAX);
  const mx = Math.max(0, (w * s - view) / 2);
  const my = Math.max(0, (h * s - view) / 2);
  return { x: clamp(x, -mx, mx) + 0, y: clamp(y, -my, my) + 0 }; // + 0 turns -0 into 0
}

// Zooming around the view centre: the offset scales with the zoom, then is clamped again.
export function zoomTo({ w, h, view, zoom, x, y }, next) {
  const z = clamp(next, ZOOM_MIN, ZOOM_MAX);
  const k = z / clamp(zoom, ZOOM_MIN, ZOOM_MAX);
  return { zoom: z, ...clampOffset({ w, h, view, zoom: z, x: x * k, y: y * k }) };
}

// The square of the original image (natural px) that the view shows.
export function cropRect({ w, h, view, zoom, x, y }) {
  const s = coverScale(w, h, view) * clamp(zoom, ZOOM_MIN, ZOOM_MAX);
  const side = Math.min(view / s, w, h);
  const sx = clamp(w / 2 - x / s - side / 2, 0, w - side);
  const sy = clamp(h / 2 - y / s - side / 2, 0, h - side);
  return { sx, sy, side };
}

// Tries each size (largest first) and quality (best first) until `encode(size, quality)` gives a Blob of at most
// `limit` bytes. Returns that Blob, or null when even the smallest try is too big.
export async function shrinkToLimit(encode, { limit = PHOTO_TARGET_BYTES, sizes = OUT_SIZES, qualities = QUALITIES } = {}) {
  for (const size of sizes) {
    for (const q of qualities) {
      const blob = await encode(size, q);
      if (blob && blob.size > 0 && blob.size <= limit) return blob;
    }
  }
  return null;
}
