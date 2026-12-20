import sharp from 'sharp';
import { mixHex } from './svg.mjs';

const SIZE = 40;

function luminance(r, g, b) {
  return 0.299 * r + 0.587 * g + 0.114 * b;
}

function colorDist(a, b) {
  const dr = a[0] - b[0];
  const dg = a[1] - b[1];
  const db = a[2] - b[2];
  return Math.sqrt(dr * dr + dg * dg + db * db);
}

function saturation(r, g, b) {
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  if (max === 0) return 0;
  return (max - min) / max;
}

/**
 * Builds 7 accent shades for the portrait from the configured theme colors.
 * Light mode: index 0 = brightest skin (lightest accent), index 6 = darkest hair/eyes (deepest accent).
 * Dark mode: index 0 = darkest hair/eyes (deep wine), index 6 = brightest skin (bright coral-red).
 * That way the portrait flips cleanly between modes and always reads naturally as a face.
 */
export function buildPortraitShades(colors) {
  const light = [
    mixHex(colors.light.squares[0], colors.light.squares[1], 0.55), // soft blush highlight
    colors.light.squares[1], // #F7C6BF
    mixHex(colors.light.squares[1], colors.light.squares[2], 0.55),
    colors.light.squares[2], // #F08A80
    colors.light.squares[3], // #E1141A
    colors.light.squares[4], // #9A0B10
    mixHex(colors.light.squares[4], '#3A0306', 0.48), // crisp hair/eyes depth
  ];

  const dark = [
    mixHex(colors.dark.squares[0], colors.dark.squares[1], 0.45), // deep wine hair/shadow
    colors.dark.squares[1], // #5A0D12
    mixHex(colors.dark.squares[1], colors.dark.squares[2], 0.5),
    colors.dark.squares[2], // #9A1218
    colors.dark.squares[3], // #E1141A
    colors.dark.squares[4], // #FF5A5E
    mixHex(colors.dark.squares[4], '#FFD2D0', 0.38), // bright skin highlight
  ];

  return {
    lightEmpty: colors.light.squares[0],
    darkEmpty: colors.dark.squares[0],
    light,
    dark,
  };
}

/**
 * Reads the user photo, crops to the face, removes plain room background into empty shade 0,
 * and quantizes the foreground into 7 luminance levels (1..7) where:
 *   level 1 = darkest foreground (hair, pupils, brows, collar)
 *   level 7 = brightest foreground (lit skin highlights)
 */
export async function generatePortraitGrid(imagePath, crop) {
  const meta = await sharp(imagePath).metadata();
  const imgW = meta.width || 1500;
  const imgH = meta.height || 2000;

  let left = Math.round(crop?.left ?? imgW * 0.153);
  let top = Math.round(crop?.top ?? imgH * 0.29);
  let width = Math.round(crop?.width ?? imgW * 0.693);
  let height = Math.round(crop?.height ?? width);

  width = Math.min(width, imgW);
  height = Math.min(height, imgH);
  left = Math.max(0, Math.min(left, imgW - width));
  top = Math.max(0, Math.min(top, imgH - height));

  const { data } = await sharp(imagePath)
    .extract({ left, top, width, height })
    .resize(SIZE, SIZE, { fit: 'cover', position: 'centre', kernel: 'lanczos3' })
    .sharpen({ sigma: 0.85, m1: 1.1, m2: 2.2 })
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });

  const rgb = (x, y) => {
    const i = (y * SIZE + x) * 3;
    return [data[i], data[i + 1], data[i + 2]];
  };

  // Sample plain wall color from left and right outer areas beside the head
  const wallSamples = [];
  for (let y = 11; y < 19; y++) {
    for (let x = 0; x < 7; x++) wallSamples.push(rgb(x, y));
    for (let x = SIZE - 7; x < SIZE; x++) wallSamples.push(rgb(x, y));
  }
  const avgWall = wallSamples.reduce(
    (acc, c) => [acc[0] + c[0] / wallSamples.length, acc[1] + c[1] / wallSamples.length, acc[2] + c[2] / wallSamples.length],
    [0, 0, 0],
  );

  // Full head-and-shoulders silhouette: keeps both shoulders (full width at bottom)
  // up through jacket collar, ears, face, and full hair top with clean headroom above.
  const isInsideHead = (x, y) => {
    const hx = (x - 18.8) / 8.8;
    const hy = (y - 16.5) / 11.7;
    return hx * hx + hy * hy <= 1.0 && y >= 5;
  };

  const isInsideShoulders = (x, y) => {
    if (y < 23) return false;
    // Left jacket/collar contour rises from (0, 27) to (11, 23)
    const leftEdge = y <= 27 ? 11 - (y - 23) * 2.75 : 0;
    // Right jacket/collar contour hugs the sleeve cleanly, excluding the bright door/wall edge
    const rightEdge = y <= 29 ? 26 + (y - 23) * 1.17 : Math.min(39, 33 + (y - 29));
    return x >= leftEdge && x <= rightEdge;
  };

  const isProtectedCore = (x, y) => {
    const nx = (x - 18.8) / 7.8;
    const ny = (y - 17.5) / 10.2;
    const rightGuard = y <= 29 ? 26 + (y - 23) * 1.17 : Math.min(39, 33 + (y - 29));
    return (nx * nx + ny * ny <= 1.0 && y >= 6) || (y >= 28 && x >= Math.max(0, 3 - (y - 28)) && x <= rightGuard);
  };

  const isInsideSilhouette = (x, y) => isInsideHead(x, y) || isInsideShoulders(x, y);

  // Flood-fill plain background from top & side borders
  const isBg = new Uint8Array(SIZE * SIZE);
  const visited = new Uint8Array(SIZE * SIZE);
  const queue = [];

  const push = (x, y) => {
    if (x < 0 || x >= SIZE || y < 0 || y >= SIZE) return;
    const idx = y * SIZE + x;
    if (visited[idx]) return;
    visited[idx] = 1;
    queue.push([x, y]);
  };

  for (let x = 0; x < SIZE; x++) {
    push(x, 0);
  }
  for (let y = 0; y < 27; y++) {
    push(0, y);
    push(SIZE - 1, y);
  }

  while (queue.length > 0) {
    const [x, y] = queue.shift();
    if (isProtectedCore(x, y)) continue;
    const c = rgb(x, y);
    const lum = luminance(c[0], c[1], c[2]);
    const sat = saturation(c[0], c[1], c[2]);
    const dWall = colorDist(c, avgWall);
    const outsideSil = !isInsideSilhouette(x, y);

    const looksLikePlainWall = dWall < 48 || (lum > 188 && sat < 0.24);
    if (outsideSil || looksLikePlainWall) {
      isBg[y * SIZE + x] = 1;
      push(x + 1, y);
      push(x - 1, y);
      push(x, y + 1);
      push(x, y - 1);
    }
  }

  // Also ensure pixels strictly outside the head-and-shoulders silhouette are cleared to empty bg
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      if (!isInsideSilhouette(x, y) && !isProtectedCore(x, y)) {
        isBg[y * SIZE + x] = 1;
      }
    }
  }

  // Compute foreground luminance values with balanced range so both dark jacket folds
  // and bright facial features retain crisp tonal separation across 7 accent shades.
  const fgLums = [];
  const rawLum = new Float32Array(SIZE * SIZE);
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      const idx = y * SIZE + x;
      const [r, g, b] = rgb(x, y);
      const l = luminance(r, g, b);
      rawLum[idx] = l;
      if (!isBg[idx]) fgLums.push(l);
    }
  }

  fgLums.sort((a, b) => a - b);
  const low = fgLums[Math.floor(fgLums.length * 0.03)] ?? 20;
  const high = fgLums[Math.floor(fgLums.length * 0.98)] ?? 220;
  const span = Math.max(40, high - low);

  // Build 40x40 grid: 0 = empty background, 1 = darkest foreground, 7 = brightest foreground
  const grid = Array.from({ length: SIZE }, () => Array(SIZE).fill(0));
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      const idx = y * SIZE + x;
      if (isBg[idx]) {
        grid[y][x] = 0;
        continue;
      }
      const norm = Math.max(0, Math.min(1, (rawLum[idx] - low) / span));
      const gamma = Math.pow(norm, 0.95);
      const level = Math.max(1, Math.min(7, Math.floor(gamma * 7) + 1));
      grid[y][x] = level;
    }
  }

  return { size: SIZE, grid };
}
