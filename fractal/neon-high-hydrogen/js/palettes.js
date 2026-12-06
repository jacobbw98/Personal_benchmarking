(function () {
  'use strict';

  const root = typeof window !== 'undefined' ? window : globalThis;
  root.FractalApp = root.FractalApp || {};

  const TWO_PI = Math.PI * 2;

  const CURATED_PALETTES = [
    {
      id: 'ultra',
      name: 'Ultra Classic',
      previewStops: ['#000764', '#206bcb', '#edffff', '#ffaa00', '#310230']
    },
    {
      id: 'inferno',
      name: 'Inferno',
      previewStops: ['#000004', '#420a68', '#932667', '#dd513a', '#fca50a', '#fcffa4', '#781c6d']
    },
    {
      id: 'biolum',
      name: 'Bioluminescent',
      previewStops: ['#020617', '#0a365c', '#00b4d8', '#72efdd', '#e0fbfc', '#3a0ca3']
    },
    {
      id: 'gold_obsidian',
      name: 'Gold & Obsidian',
      previewStops: ['#08080a', '#2b2118', '#9e7226', '#f7d06b', '#fff4cc', '#5c4116']
    },
    {
      id: 'electric',
      name: 'Electric Plasma',
      previewStops: ['#050014', '#3b0086', '#0055ff', '#00f5d4', '#f15bb5', '#7209b7']
    },
    {
      id: 'twilight',
      name: 'Twilight',
      previewStops: ['#141d43', '#625a94', '#c7838a', '#e2d9e2', '#5f76a9', '#25316d']
    },
    {
      id: 'viridis',
      name: 'Viridis',
      previewStops: ['#440154', '#3b528b', '#21918c', '#5ec962', '#fde725', '#2c728e']
    },
    {
      id: 'acid',
      name: 'Acid Neon',
      previewStops: ['#070b07', '#145214', '#39ff14', '#d9ff00', '#ff007f', '#240046']
    },
    {
      id: 'crimson_ice',
      name: 'Crimson & Ice',
      previewStops: ['#0b0914', '#6a040f', '#e63946', '#f1faee', '#a8dadc', '#1d3557']
    },
    {
      id: 'ink',
      name: 'Sumi Ink',
      previewStops: ['#050505', '#2b2d30', '#7a7f87', '#e5e7eb', '#a3a8b0', '#3f4248']
    }
  ];

  const DEFAULT_CUSTOM_STOPS = ['#070b1e', '#1d4ed8', '#38bdf8', '#fde047', '#f43f5e'];

  const DEFAULT_COSINE_PARAMS = {
    a: [0.5, 0.5, 0.5],
    b: [0.5, 0.5, 0.5],
    c: [1.0, 1.0, 1.0],
    d: [0.0, 0.33, 0.67]
  };

  function parseHexColor(hex) {
    if (typeof hex !== 'string') return [0, 0, 0];
    let s = hex.trim();
    if (s.charCodeAt(0) === 35) s = s.slice(1);
    if (s.length === 3) {
      const r = parseInt(s[0] + s[0], 16);
      const g = parseInt(s[1] + s[1], 16);
      const b = parseInt(s[2] + s[2], 16);
      if (Number.isNaN(r) || Number.isNaN(g) || Number.isNaN(b)) return [0, 0, 0];
      return [r, g, b];
    }
    if (s.length >= 6) {
      const r = parseInt(s.slice(0, 2), 16);
      const g = parseInt(s.slice(2, 4), 16);
      const b = parseInt(s.slice(4, 6), 16);
      if (Number.isNaN(r) || Number.isNaN(g) || Number.isNaN(b)) return [0, 0, 0];
      return [r, g, b];
    }
    return [0, 0, 0];
  }

  const PALETTE_RGB_MAP = {};
  for (let i = 0; i < CURATED_PALETTES.length; i++) {
    const p = CURATED_PALETTES[i];
    PALETTE_RGB_MAP[p.id] = p.previewStops.map(parseHexColor);
  }

  function wrapUnit(t) {
    if (!Number.isFinite(t)) return 0;
    const wrapped = t - Math.floor(t);
    return wrapped >= 1 ? 0 : wrapped;
  }

  function clampByte(v) {
    if (v <= 0) return 0;
    if (v >= 255) return 255;
    return Math.round(v);
  }

  function sampleStopsCyclic(rgbStops, t) {
    const n = rgbStops.length;
    if (n === 0) return [0, 0, 0];
    if (n === 1) return [rgbStops[0][0], rgbStops[0][1], rgbStops[0][2]];

    const scaled = t * n;
    const i0 = Math.floor(scaled) % n;
    const i1 = (i0 + 1) % n;
    const frac = scaled - Math.floor(scaled);
    // Smooth cosine easing guarantees C1 continuity across cyclic boundaries without overshoot
    const u = 0.5 - 0.5 * Math.cos(Math.PI * frac);

    const c0 = rgbStops[i0];
    const c1 = rgbStops[i1];
    return [
      clampByte(c0[0] + (c1[0] - c0[0]) * u),
      clampByte(c0[1] + (c1[1] - c0[1]) * u),
      clampByte(c0[2] + (c1[2] - c0[2]) * u)
    ];
  }

  function sampleCosine(cosineParams, t) {
    const p = cosineParams || DEFAULT_COSINE_PARAMS;
    const a = Array.isArray(p.a) && p.a.length >= 3 ? p.a : DEFAULT_COSINE_PARAMS.a;
    const b = Array.isArray(p.b) && p.b.length >= 3 ? p.b : DEFAULT_COSINE_PARAMS.b;
    const c = Array.isArray(p.c) && p.c.length >= 3 ? p.c : DEFAULT_COSINE_PARAMS.c;
    const d = Array.isArray(p.d) && p.d.length >= 3 ? p.d : DEFAULT_COSINE_PARAMS.d;

    const r = a[0] + b[0] * Math.cos(TWO_PI * (c[0] * t + d[0]));
    const g = a[1] + b[1] * Math.cos(TWO_PI * (c[1] * t + d[1]));
    const bl = a[2] + b[2] * Math.cos(TWO_PI * (c[2] * t + d[2]));

    return [
      clampByte(r * 255),
      clampByte(g * 255),
      clampByte(bl * 255)
    ];
  }

  function samplePalette(paletteId, t, customStops, cosineParams) {
    const wrappedT = wrapUnit(t);

    if (paletteId === 'cosine') {
      return sampleCosine(cosineParams, wrappedT);
    }

    if (paletteId === 'custom') {
      const stops = Array.isArray(customStops) && customStops.length > 0
        ? customStops
        : DEFAULT_CUSTOM_STOPS;
      const rgbStops = stops.map(parseHexColor);
      return sampleStopsCyclic(rgbStops, wrappedT);
    }

    const rgbStops = PALETTE_RGB_MAP[paletteId] || PALETTE_RGB_MAP.ultra;
    return sampleStopsCyclic(rgbStops, wrappedT);
  }

  function buildPaletteTextureData(paletteId, customStops, cosineParams, width) {
    const w = width === undefined ? 1024 : Math.max(1, width | 0);
    const data = new Uint8Array(w * 4);

    if (paletteId === 'cosine') {
      for (let i = 0; i < w; i++) {
        const rgb = sampleCosine(cosineParams, i / w);
        const idx = i * 4;
        data[idx] = rgb[0];
        data[idx + 1] = rgb[1];
        data[idx + 2] = rgb[2];
        data[idx + 3] = 255;
      }
      return data;
    }

    const rgbStops = paletteId === 'custom'
      ? (Array.isArray(customStops) && customStops.length > 0 ? customStops : DEFAULT_CUSTOM_STOPS).map(parseHexColor)
      : (PALETTE_RGB_MAP[paletteId] || PALETTE_RGB_MAP.ultra);

    for (let i = 0; i < w; i++) {
      const rgb = sampleStopsCyclic(rgbStops, i / w);
      const idx = i * 4;
      data[idx] = rgb[0];
      data[idx + 1] = rgb[1];
      data[idx + 2] = rgb[2];
      data[idx + 3] = 255;
    }
    return data;
  }

  function getPaletteList() {
    return CURATED_PALETTES.map(function (p) {
      return {
        id: p.id,
        name: p.name,
        previewStops: p.previewStops.slice()
      };
    });
  }

  function getDefaultCosineParams() {
    return {
      a: DEFAULT_COSINE_PARAMS.a.slice(),
      b: DEFAULT_COSINE_PARAMS.b.slice(),
      c: DEFAULT_COSINE_PARAMS.c.slice(),
      d: DEFAULT_COSINE_PARAMS.d.slice()
    };
  }

  function getDefaultCustomStops() {
    return DEFAULT_CUSTOM_STOPS.slice();
  }

  root.FractalApp.Palettes = {
    samplePalette,
    buildPaletteTextureData,
    getPaletteList,
    getDefaultCosineParams,
    getDefaultCustomStops
  };
})();
