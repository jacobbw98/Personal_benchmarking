/**
 * Feature 12: Chroma Alchemy + Multi-Stop Gradient Editor
 * Curated palettes, smooth RGBA LUT builder, color harmony generator,
 * and deterministic k-means++ image palette extractor.
 */

export const BUILTIN_PALETTES = [
  {
    id: 'abyssal',
    name: 'Abyssal Biolume',
    stops: [
      { pos: 0.0, color: '#030612' },
      { pos: 0.22, color: '#072448' },
      { pos: 0.48, color: '#0d7377' },
      { pos: 0.72, color: '#14ffec' },
      { pos: 0.88, color: '#7b2cbf' },
      { pos: 1.0, color: '#f4f9ff' },
    ],
  },
  {
    id: 'magma',
    name: 'Magma Core',
    stops: [
      { pos: 0.0, color: '#090206' },
      { pos: 0.25, color: '#450920' },
      { pos: 0.5, color: '#a51c30' },
      { pos: 0.74, color: '#f97316' },
      { pos: 0.9, color: '#fde047' },
      { pos: 1.0, color: '#fffbeb' },
    ],
  },
  {
    id: 'solarized',
    name: 'Solarized Gold',
    stops: [
      { pos: 0.0, color: '#001b24' },
      { pos: 0.24, color: '#073642' },
      { pos: 0.48, color: '#2aa198' },
      { pos: 0.72, color: '#b58900' },
      { pos: 0.88, color: '#cb4b16' },
      { pos: 1.0, color: '#fdf6e3' },
    ],
  },
  {
    id: 'cyber',
    name: 'Cyber Neon',
    stops: [
      { pos: 0.0, color: '#060314' },
      { pos: 0.22, color: '#2b0b4d' },
      { pos: 0.46, color: '#ff007f' },
      { pos: 0.7, color: '#00f5d4' },
      { pos: 0.88, color: '#38bdf8' },
      { pos: 1.0, color: '#f8fafc' },
    ],
  },
  {
    id: 'ocean',
    name: 'Deep Ocean',
    stops: [
      { pos: 0.0, color: '#010a17' },
      { pos: 0.25, color: '#042a4f' },
      { pos: 0.52, color: '#026894' },
      { pos: 0.76, color: '#22d3ee' },
      { pos: 0.92, color: '#a5f3fc' },
      { pos: 1.0, color: '#ecfeff' },
    ],
  },
  {
    id: 'ultraviolet',
    name: 'Ultraviolet',
    stops: [
      { pos: 0.0, color: '#080312' },
      { pos: 0.24, color: '#240046' },
      { pos: 0.48, color: '#5a189a' },
      { pos: 0.72, color: '#c77dff' },
      { pos: 0.9, color: '#ff70a6' },
      { pos: 1.0, color: '#fff0f6' },
    ],
  },
  {
    id: 'obsidian',
    name: 'Obsidian Mono',
    stops: [
      { pos: 0.0, color: '#050507' },
      { pos: 0.25, color: '#1b1d24' },
      { pos: 0.5, color: '#525866' },
      { pos: 0.75, color: '#a3acb9' },
      { pos: 0.9, color: '#e2e8f0' },
      { pos: 1.0, color: '#ffffff' },
    ],
  },
  {
    id: 'aurora',
    name: 'Aurora Borealis',
    stops: [
      { pos: 0.0, color: '#020b10' },
      { pos: 0.22, color: '#064e3b' },
      { pos: 0.46, color: '#10b981' },
      { pos: 0.68, color: '#38bdf8' },
      { pos: 0.86, color: '#a855f7' },
      { pos: 1.0, color: '#f0fdf4' },
    ],
  },
  {
    id: 'pastel',
    name: 'Pastel Dream',
    stops: [
      { pos: 0.0, color: '#1b1629' },
      { pos: 0.25, color: '#6b5b95' },
      { pos: 0.5, color: '#f7a1c4' },
      { pos: 0.72, color: '#a0e7e5' },
      { pos: 0.88, color: '#fef08a' },
      { pos: 1.0, color: '#ffffff' },
    ],
  },
  {
    id: 'inferno',
    name: 'Inferno',
    stops: [
      { pos: 0.0, color: '#000004' },
      { pos: 0.22, color: '#3b0f70' },
      { pos: 0.45, color: '#8c2981' },
      { pos: 0.68, color: '#de4968' },
      { pos: 0.86, color: '#fe9f6d' },
      { pos: 1.0, color: '#fcfdbf' },
    ],
  },
];

function clampByte(n) {
  return Math.max(0, Math.min(255, Math.round(n)));
}

/**
 * Parse a #rgb or #rrggbb hex color string into [r, g, b] in 0..255.
 * @param {string} hex
 * @returns {[number, number, number]}
 */
export function hexToRgb(hex) {
  const clean = String(hex || '').trim().replace(/^#/, '');
  if (clean.length === 3) {
    const r = parseInt(clean[0] + clean[0], 16);
    const g = parseInt(clean[1] + clean[1], 16);
    const b = parseInt(clean[2] + clean[2], 16);
    return Number.isNaN(r + g + b) ? [0, 0, 0] : [r, g, b];
  }
  if (clean.length >= 6) {
    const r = parseInt(clean.slice(0, 2), 16);
    const g = parseInt(clean.slice(2, 4), 16);
    const b = parseInt(clean.slice(4, 6), 16);
    return Number.isNaN(r + g + b) ? [0, 0, 0] : [r, g, b];
  }
  return [0, 0, 0];
}

/**
 * Convert RGB channels (0..255) to #rrggbb.
 * @param {number} r
 * @param {number} g
 * @param {number} b
 * @returns {string}
 */
export function rgbToHex(r, g, b) {
  const hr = clampByte(r).toString(16).padStart(2, '0');
  const hg = clampByte(g).toString(16).padStart(2, '0');
  const hb = clampByte(b).toString(16).padStart(2, '0');
  return `#${hr}${hg}${hb}`;
}

/**
 * Convert HSL (h in degrees, s and l in 0..100) to #rrggbb.
 * @param {number} h
 * @param {number} s
 * @param {number} l
 * @returns {string}
 */
export function hslToHex(h, s, l) {
  const hue = ((h % 360) + 360) % 360;
  const sat = Math.max(0, Math.min(100, s)) / 100;
  const lit = Math.max(0, Math.min(100, l)) / 100;

  const c = (1 - Math.abs(2 * lit - 1)) * sat;
  const x = c * (1 - Math.abs(((hue / 60) % 2) - 1));
  const m = lit - c / 2;

  let r1 = 0;
  let g1 = 0;
  let b1 = 0;
  if (hue < 60) [r1, g1, b1] = [c, x, 0];
  else if (hue < 120) [r1, g1, b1] = [x, c, 0];
  else if (hue < 180) [r1, g1, b1] = [0, c, x];
  else if (hue < 240) [r1, g1, b1] = [0, x, c];
  else if (hue < 300) [r1, g1, b1] = [x, 0, c];
  else [r1, g1, b1] = [c, 0, x];

  return rgbToHex((r1 + m) * 255, (g1 + m) * 255, (b1 + m) * 255);
}

/**
 * Build an RGBA Uint8Array lookup table from gradient stops using smooth cosine interpolation.
 * @param {Array<{pos: number, color: string}>} stops
 * @param {number} [size=256]
 * @returns {Uint8Array}
 */
export function buildPaletteLUT(stops, size = 256) {
  const lut = new Uint8Array(size * 4);
  const sorted = (Array.isArray(stops) && stops.length > 0
    ? stops
    : [
        { pos: 0, color: '#000000' },
        { pos: 1, color: '#ffffff' },
      ]
  )
    .map((s) => ({
      pos: Math.max(0, Math.min(1, Number(s.pos) || 0)),
      rgb: hexToRgb(s.color),
    }))
    .sort((a, b) => a.pos - b.pos);

  if (sorted.length === 1) {
    const [r, g, b] = sorted[0].rgb;
    for (let i = 0; i < size; i++) {
      const idx = i * 4;
      lut[idx] = r;
      lut[idx + 1] = g;
      lut[idx + 2] = b;
      lut[idx + 3] = 255;
    }
    return lut;
  }

  let seg = 0;
  const denom = size > 1 ? size - 1 : 1;

  for (let i = 0; i < size; i++) {
    const u = i / denom;
    while (seg < sorted.length - 2 && u > sorted[seg + 1].pos) {
      seg++;
    }
    const a = sorted[seg];
    const b = sorted[seg + 1];

    let t = 0;
    if (u <= a.pos) {
      t = 0;
    } else if (u >= b.pos || b.pos <= a.pos) {
      t = u >= b.pos ? 1 : 0;
    } else {
      const linear = (u - a.pos) / (b.pos - a.pos);
      // Cosine ease for seamless C1 color transitions
      t = 0.5 * (1 - Math.cos(linear * Math.PI));
    }

    const idx = i * 4;
    lut[idx] = clampByte(a.rgb[0] + (b.rgb[0] - a.rgb[0]) * t);
    lut[idx + 1] = clampByte(a.rgb[1] + (b.rgb[1] - a.rgb[1]) * t);
    lut[idx + 2] = clampByte(a.rgb[2] + (b.rgb[2] - a.rgb[2]) * t);
    lut[idx + 3] = 255;
  }

  return lut;
}

/**
 * Generate a 5-stop harmonic fractal palette from a base hue and harmony mode.
 * @param {number} baseHueDeg
 * @param {'analogous'|'triadic'|'split'|'tetradic'|'cyberpunk'|'bioluminescent'} mode
 * @returns {Array<{pos: number, color: string}>}
 */
export function generateHarmonyPalette(baseHueDeg, mode = 'analogous') {
  const h = ((Number(baseHueDeg) || 0) % 360 + 360) % 360;
  let hues;
  let sats;
  let lits;

  switch (mode) {
    case 'triadic':
      hues = [h, h, h + 120, h + 240, h + 240];
      sats = [65, 82, 86, 88, 70];
      lits = [7, 26, 54, 68, 92];
      break;
    case 'split':
      hues = [h, h + 15, h + 150, h + 210, h + 180];
      sats = [60, 80, 88, 86, 75];
      lits = [8, 28, 52, 70, 92];
      break;
    case 'tetradic':
      hues = [h, h + 90, h + 180, h + 270, h + 30];
      sats = [68, 82, 85, 85, 72];
      lits = [8, 28, 50, 72, 93];
      break;
    case 'cyberpunk':
      hues = [h, h + 35, 322, 178, 195];
      sats = [75, 92, 96, 95, 80];
      lits = [6, 24, 54, 66, 92];
      break;
    case 'bioluminescent':
      hues = [225, 200, h, (h + 150) % 360, 172];
      sats = [72, 84, 92, 90, 88];
      lits = [5, 18, 48, 68, 91];
      break;
    case 'analogous':
    default:
      hues = [h - 30, h - 10, h + 12, h + 34, h + 52];
      sats = [65, 80, 88, 85, 72];
      lits = [7, 25, 50, 72, 92];
      break;
  }

  const positions = [0.0, 0.25, 0.5, 0.75, 1.0];
  return positions.map((pos, i) => ({
    pos,
    color: hslToHex(hues[i], sats[i], lits[i]),
  }));
}

/**
 * Extract k dominant colors from an HTMLImageElement / HTMLCanvasElement / ImageBitmap
 * using deterministic k-means++ (12 iterations) on a 64x64 offscreen sample.
 * @param {HTMLImageElement|HTMLCanvasElement|ImageBitmap} imgOrCanvas
 * @param {number} [k=5]
 * @returns {{ stops: Array<{pos: number, color: string}>, swatches: string[] }}
 */
export function extractPaletteFromImage(imgOrCanvas, k = 5) {
  const count = Math.max(2, Math.min(12, Math.round(k) || 5));
  const size = 64;

  const canvas =
    typeof document !== 'undefined'
      ? document.createElement('canvas')
      : typeof OffscreenCanvas !== 'undefined'
        ? new OffscreenCanvas(size, size)
        : null;

  if (!canvas) {
    const fallback = BUILTIN_PALETTES[0].stops.slice(0, count);
    return { stops: fallback, swatches: fallback.map((s) => s.color) };
  }

  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.clearRect(0, 0, size, size);
  ctx.drawImage(imgOrCanvas, 0, 0, size, size);

  const { data } = ctx.getImageData(0, 0, size, size);
  const pixels = [];
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] >= 16) {
      pixels.push([data[i], data[i + 1], data[i + 2]]);
    }
  }
  if (pixels.length === 0) {
    for (let i = 0; i < data.length; i += 4) {
      pixels.push([data[i], data[i + 1], data[i + 2]]);
    }
  }

  // Deterministic PRNG (Mulberry32) for reproducible k-means++ seeding
  let seed = 0x9e3779b9;
  const nextRand = () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };

  const distSq = (a, b) => {
    const dr = a[0] - b[0];
    const dg = a[1] - b[1];
    const db = a[2] - b[2];
    return dr * dr + dg * dg + db * db;
  };

  // Pick initial centroid deterministically (darkest pixel anchors low end cleanly)
  let firstIdx = 0;
  let minLum = Infinity;
  for (let i = 0; i < pixels.length; i++) {
    const p = pixels[i];
    const lum = 0.2126 * p[0] + 0.7152 * p[1] + 0.0722 * p[2];
    if (lum < minLum) {
      minLum = lum;
      firstIdx = i;
    }
  }

  const centroids = [pixels[firstIdx].slice()];
  const minD2 = new Float64Array(pixels.length);
  minD2.fill(Infinity);

  while (centroids.length < count) {
    const latest = centroids[centroids.length - 1];
    let totalD2 = 0;
    for (let i = 0; i < pixels.length; i++) {
      const d = distSq(pixels[i], latest);
      if (d < minD2[i]) minD2[i] = d;
      totalD2 += minD2[i];
    }

    if (totalD2 <= 0) {
      const fallbackPx = pixels[(centroids.length * 97) % pixels.length];
      centroids.push(fallbackPx.slice());
      continue;
    }

    let threshold = nextRand() * totalD2;
    let chosen = pixels.length - 1;
    for (let i = 0; i < pixels.length; i++) {
      threshold -= minD2[i];
      if (threshold <= 0) {
        chosen = i;
        break;
      }
    }
    centroids.push(pixels[chosen].slice());
  }

  // 12 Lloyd iterations
  const assignments = new Int32Array(pixels.length);
  const sumR = new Float64Array(count);
  const sumG = new Float64Array(count);
  const sumB = new Float64Array(count);
  const counts = new Int32Array(count);

  for (let iter = 0; iter < 12; iter++) {
    sumR.fill(0);
    sumG.fill(0);
    sumB.fill(0);
    counts.fill(0);

    for (let i = 0; i < pixels.length; i++) {
      const p = pixels[i];
      let bestK = 0;
      let bestD = Infinity;
      for (let c = 0; c < count; c++) {
        const d = distSq(p, centroids[c]);
        if (d < bestD) {
          bestD = d;
          bestK = c;
        }
      }
      assignments[i] = bestK;
      sumR[bestK] += p[0];
      sumG[bestK] += p[1];
      sumB[bestK] += p[2];
      counts[bestK]++;
    }

    for (let c = 0; c < count; c++) {
      if (counts[c] > 0) {
        centroids[c][0] = sumR[c] / counts[c];
        centroids[c][1] = sumG[c] / counts[c];
        centroids[c][2] = sumB[c] / counts[c];
      }
    }
  }

  // Sort by perceptual luminance from darkest to brightest
  centroids.sort((a, b) => {
    const la = 0.2126 * a[0] + 0.7152 * a[1] + 0.0722 * a[2];
    const lb = 0.2126 * b[0] + 0.7152 * b[1] + 0.0722 * b[2];
    return la - lb;
  });

  const swatches = centroids.map((c) => rgbToHex(c[0], c[1], c[2]));
  const stops = swatches.map((color, i) => ({
    pos: count > 1 ? i / (count - 1) : 0,
    color,
  }));

  return { stops, swatches };
}
