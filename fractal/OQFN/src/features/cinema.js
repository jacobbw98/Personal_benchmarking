/**
 * Feature 10: Wonders Atlas, Bookmarks, Keyframe Flythrough & 4K/WebM Studio
 */

import { fromDecimal, toDecimal, rescale, requiredBits } from '../math/bigfixed.js';

export const WONDERS_ATLAS = [
  {
    id: 'classic-overview',
    name: 'Classic Overview',
    subtitle: 'Full Mandelbrot cardioid & period bulbs',
    formula: 'mandelbrot',
    cxStr: '-0.5',
    cyStr: '0',
    log2Zoom: 0,
    maxIter: 256,
    paletteId: 'abyssal',
    trapType: 0,
    trapMix: 0,
    reliefEnabled: false,
  },
  {
    id: 'seahorse-valley',
    name: 'Seahorse Valley',
    subtitle: 'Bioluminescent spiral cascades at 16,384×',
    formula: 'mandelbrot',
    cxStr: '-0.7436438870371587',
    cyStr: '0.13182590420531197',
    log2Zoom: 14,
    maxIter: 512,
    paletteId: 'ocean',
    trapType: 0,
    trapMix: 0,
    reliefEnabled: true,
  },
  {
    id: 'elephant-valley',
    name: 'Elephant Valley',
    subtitle: 'Golden curling trunks along the main cardioid cusp',
    formula: 'mandelbrot',
    cxStr: '0.274905995',
    cyStr: '0.0074195',
    log2Zoom: 13,
    maxIter: 512,
    paletteId: 'solarized',
    trapType: 0,
    trapMix: 0,
    reliefEnabled: true,
  },
  {
    id: 'triple-spiral',
    name: 'Triple Spiral',
    subtitle: 'Three-fold vortex junction in the upper filament',
    formula: 'mandelbrot',
    cxStr: '-0.088',
    cyStr: '0.654',
    log2Zoom: 10,
    maxIter: 512,
    paletteId: 'aurora',
    trapType: 4,
    trapMix: 0.28,
    reliefEnabled: true,
  },
  {
    id: 'deep-minibrot',
    name: 'Deep Minibrot Abyss',
    subtitle: 'Deep perturbation island beyond float64 precision (2^82×)',
    formula: 'mandelbrot',
    cxStr: '-0.743643734040852651203702797140104147587125194007739992230',
    cyStr: '0.1318249021316739293313791688913265290686305242218168132239',
    log2Zoom: 82,
    maxIter: 1400,
    paletteId: 'ultraviolet',
    trapType: 0,
    trapMix: 0,
    reliefEnabled: true,
  },
  {
    id: 'ultra-deep-filament',
    name: 'Ultra-Deep Filament (10^42x)',
    subtitle: 'Extreme Zhuoran rebased abyssal tendrils at 2^138×',
    formula: 'mandelbrot',
    cxStr:
      '-0.743643734040852651203702796285773110941941235997483296661261209426168042',
    cyStr:
      '0.1318249021316739293313791737792174158035815049480929277478825319030056302',
    log2Zoom: 138,
    maxIter: 2000,
    paletteId: 'abyssal',
    trapType: 0,
    trapMix: 0,
    reliefEnabled: true,
  },
  {
    id: 'burning-ship-armada',
    name: 'Burning Ship Armada',
    subtitle: 'Asymmetric mast towers in the western channel',
    formula: 'burning_ship',
    cxStr: '-1.755',
    cyStr: '-0.032',
    log2Zoom: 6,
    maxIter: 400,
    paletteId: 'magma',
    trapType: 0,
    trapMix: 0,
    reliefEnabled: true,
  },
  {
    id: 'tricorn-feather',
    name: 'Tricorn Feather',
    subtitle: 'Anti-holomorphic Mandelbar cusp plumes',
    formula: 'tricorn',
    cxStr: '-0.24',
    cyStr: '0.64',
    log2Zoom: 5,
    maxIter: 400,
    paletteId: 'cyber',
    trapType: 1,
    trapMix: 0.25,
    reliefEnabled: false,
  },
  {
    id: 'celtic-knotwork',
    name: 'Celtic Knotwork',
    subtitle: 'Folded real-part symmetry & braided filigree',
    formula: 'celtic',
    cxStr: '-0.68',
    cyStr: '0.42',
    log2Zoom: 4.5,
    maxIter: 400,
    paletteId: 'inferno',
    trapType: 6,
    trapMix: 0.22,
    reliefEnabled: true,
  },
  {
    id: 'phoenix-firebird',
    name: 'Phoenix Firebird',
    subtitle: 'Memory-coupled recurrence z² + c + p·z_prev',
    formula: 'phoenix',
    cxStr: '0.269',
    cyStr: '0.0',
    log2Zoom: 2.5,
    maxIter: 400,
    paletteId: 'magma',
    trapType: 2,
    trapMix: 0.3,
    reliefEnabled: false,
    phoenixP: -0.5,
  },
];

const BOOKMARKS_STORAGE_KEY = 'abyssal_fractal_bookmarks_v1';

function toBase64Utf8(str) {
  if (typeof TextEncoder !== 'undefined') {
    const bytes = new TextEncoder().encode(str);
    let bin = '';
    for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    return btoa(bin);
  }
  return btoa(unescape(encodeURIComponent(str)));
}

function fromBase64Utf8(b64) {
  const bin = atob(b64);
  if (typeof TextDecoder !== 'undefined') {
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new TextDecoder().decode(bytes);
  }
  return decodeURIComponent(escape(bin));
}

export const BookmarkStore = {
  /**
   * Load saved bookmarks from localStorage.
   * @returns {Array<object>}
   */
  load() {
    try {
      if (typeof localStorage === 'undefined') return [];
      const raw = localStorage.getItem(BOOKMARKS_STORAGE_KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  },

  /**
   * Save bookmark array to localStorage.
   * @param {Array<object>} list
   */
  save(list) {
    try {
      if (typeof localStorage === 'undefined') return;
      localStorage.setItem(BOOKMARKS_STORAGE_KEY, JSON.stringify(list || []));
    } catch {
      // Ignore quota / privacy mode failures
    }
  },

  /**
   * Encode camera & render state into a compact URL hash string.
   * @param {object} state
   * @returns {string}
   */
  encodeShareHash(state) {
    const bits = state.bits || requiredBits(state.log2Zoom || 0);
    const digits = Math.max(24, Math.ceil((state.log2Zoom || 0) * Math.LOG10E) + 18);
    const cxDec =
      state.cxDec ??
      state.cxStr ??
      (typeof state.cxBig === 'bigint' ? toDecimal(state.cxBig, bits, digits) : '0');
    const cyDec =
      state.cyDec ??
      state.cyStr ??
      (typeof state.cyBig === 'bigint' ? toDecimal(state.cyBig, bits, digits) : '0');

    const payload = {
      cxDec,
      cyDec,
      log2Zoom: Number(state.log2Zoom) || 0,
      formula: state.formula || 'mandelbrot',
      paletteId: state.paletteId || 'abyssal',
      maxIter: Number(state.maxIter) || 256,
    };

    if (state.juliaMode) {
      payload.juliaMode = true;
      payload.jx = Number(state.jx) || 0;
      payload.jy = Number(state.jy) || 0;
    }
    if (Number.isFinite(state.phoenixP)) payload.phoenixP = state.phoenixP;
    if (state.trapType) {
      payload.trapType = state.trapType;
      payload.trapMix = Number(state.trapMix) || 0;
    }
    if (state.reliefEnabled) payload.reliefEnabled = true;
    if (state.customExpr) payload.customExpr = state.customExpr;
    if (Number.isFinite(state.morphT) && state.morphT > 0) payload.morphT = state.morphT;
    if (Number.isFinite(state.paramP)) payload.paramP = state.paramP;

    const b64 = toBase64Utf8(JSON.stringify(payload))
      .replace(/\+/g, '-')
      .replace(/\//g, '_')
      .replace(/=+$/, '');
    return `#abyssal=${b64}`;
  },

  /**
   * Decode a URL hash produced by `encodeShareHash`.
   * @param {string} hash
   * @returns {object|null}
   */
  decodeShareHash(hash) {
    try {
      let clean = String(hash || '').trim();
      if (!clean) return null;
      if (clean.startsWith('#')) clean = clean.slice(1);
      if (clean.startsWith('abyssal=')) clean = clean.slice('abyssal='.length);
      if (!clean) return null;

      let b64 = clean.replace(/-/g, '+').replace(/_/g, '/');
      while (b64.length % 4 !== 0) b64 += '=';
      const obj = JSON.parse(fromBase64Utf8(b64));
      if (!obj || typeof obj !== 'object') return null;
      if (typeof obj.cxDec !== 'string' || typeof obj.cyDec !== 'string') return null;
      return obj;
    } catch {
      return null;
    }
  },
};

/**
 * Arbitrary-precision camera & shader parameter keyframe timeline.
 */
export class KeyframeTimeline {
  constructor() {
    /** @type {Array<{ cxBig: bigint, cyBig: bigint, bits: number, log2Zoom: number, palettePhase: number, morphT: number, durationSec: number }>} */
    this.keyframes = [];
  }

  /**
   * Append a keyframe. Accepts `cxBig`/`cyBig` or decimal `cxStr`/`cyStr`.
   * @param {object} kf
   */
  addKeyframe(kf) {
    const log2Zoom = Number(kf.log2Zoom) || 0;
    const bits = Number(kf.bits) || requiredBits(log2Zoom);
    const cxBig =
      typeof kf.cxBig === 'bigint' ? kf.cxBig : fromDecimal(kf.cxStr ?? '0', bits);
    const cyBig =
      typeof kf.cyBig === 'bigint' ? kf.cyBig : fromDecimal(kf.cyStr ?? '0', bits);

    const entry = {
      cxBig,
      cyBig,
      bits,
      log2Zoom,
      palettePhase: Number(kf.palettePhase) || 0,
      morphT: Number(kf.morphT) || 0,
      durationSec: Math.max(0.1, Number(kf.durationSec) || 3.0),
    };
    this.keyframes.push(entry);
    return entry;
  }

  /**
   * Remove keyframe at index.
   * @param {number} index
   */
  removeKeyframe(index) {
    if (index >= 0 && index < this.keyframes.length) {
      this.keyframes.splice(index, 1);
    }
  }

  clear() {
    this.keyframes.length = 0;
  }

  /**
   * Total timeline playback duration in seconds.
   * @returns {number}
   */
  getTotalDuration() {
    if (this.keyframes.length <= 1) return 0;
    let total = 0;
    for (let i = 0; i < this.keyframes.length - 1; i++) {
      total += this.keyframes[i].durationSec;
    }
    return total;
  }

  /**
   * Sample interpolated camera & shader state at time `tSec` using smoothstep easing
   * and BigFixed linear interpolation in the highest shared bit depth.
   * @param {number} tSec
   * @returns {{ cxBig: bigint, cyBig: bigint, bits: number, log2Zoom: number, palettePhase: number, morphT: number, done: boolean }|null}
   */
  sampleAt(tSec) {
    if (this.keyframes.length === 0) return null;
    if (this.keyframes.length === 1) {
      const k = this.keyframes[0];
      return {
        cxBig: k.cxBig,
        cyBig: k.cyBig,
        bits: k.bits,
        log2Zoom: k.log2Zoom,
        palettePhase: k.palettePhase,
        morphT: k.morphT,
        done: true,
      };
    }

    const total = this.getTotalDuration();
    const clampedT = Math.max(0, Math.min(total, Number(tSec) || 0));

    let accum = 0;
    let segIdx = this.keyframes.length - 2;
    let localT = this.keyframes[segIdx].durationSec;

    for (let i = 0; i < this.keyframes.length - 1; i++) {
      const dur = this.keyframes[i].durationSec;
      if (clampedT <= accum + dur || i === this.keyframes.length - 2) {
        segIdx = i;
        localT = clampedT - accum;
        break;
      }
      accum += dur;
    }

    const a = this.keyframes[segIdx];
    const b = this.keyframes[segIdx + 1];
    const rawU = Math.max(0, Math.min(1, localT / Math.max(1e-4, a.durationSec)));
    // Smoothstep easing
    const u = rawU * rawU * (3 - 2 * rawU);

    const bits = Math.max(
      a.bits,
      b.bits,
      requiredBits(Math.max(a.log2Zoom, b.log2Zoom))
    );
    const ax = rescale(a.cxBig, a.bits, bits);
    const bx = rescale(b.cxBig, b.bits, bits);
    const ay = rescale(a.cyBig, a.bits, bits);
    const by = rescale(b.cyBig, b.bits, bits);

    // 48-bit fractional fixed-point lerp so arbitrary BigInt bit depths stay exact
    const FRAC_BITS = 48n;
    const SCALE = 281474976710656; // 2^48
    const uFixed = BigInt(Math.round(u * SCALE));

    const cxBig = ax + (((bx - ax) * uFixed) >> FRAC_BITS);
    const cyBig = ay + (((by - ay) * uFixed) >> FRAC_BITS);

    return {
      cxBig,
      cyBig,
      bits,
      log2Zoom: a.log2Zoom + (b.log2Zoom - a.log2Zoom) * u,
      palettePhase: a.palettePhase + (b.palettePhase - a.palettePhase) * u,
      morphT: a.morphT + (b.morphT - a.morphT) * u,
      done: clampedT >= total,
    };
  }
}

/**
 * WebM video studio recorder wrapping canvas.captureStream(30) + MediaRecorder.
 */
export class VideoRecorder {
  /**
   * @param {HTMLCanvasElement} canvas
   */
  constructor(canvas) {
    this.canvas = canvas;
    this.recorder = null;
    this.chunks = [];
    this.stream = null;
    this.isRecording = false;
  }

  /**
   * Begin recording the canvas stream at 30 FPS.
   */
  start() {
    if (this.isRecording) return;
    if (!this.canvas || typeof this.canvas.captureStream !== 'function') {
      throw new Error('Canvas stream capture is not supported in this browser.');
    }
    if (typeof MediaRecorder === 'undefined') {
      throw new Error('MediaRecorder API is not supported in this browser.');
    }

    this.chunks = [];
    this.stream = this.canvas.captureStream(30);

    const preferred = 'video/webm;codecs=vp9';
    const fallback = 'video/webm';
    const mimeType =
      typeof MediaRecorder.isTypeSupported === 'function' &&
      MediaRecorder.isTypeSupported(preferred)
        ? preferred
        : fallback;

    this.recorder = new MediaRecorder(this.stream, {
      mimeType,
      videoBitsPerSecond: 12_000_000,
    });

    this.recorder.ondataavailable = (ev) => {
      if (ev.data && ev.data.size > 0) {
        this.chunks.push(ev.data);
      }
    };

    this.recorder.start(250);
    this.isRecording = true;
  }

  /**
   * Stop recording and resolve with an Object URL to the WebM Blob.
   * @returns {Promise<string>}
   */
  stop() {
    if (!this.recorder || !this.isRecording) {
      return Promise.resolve('');
    }

    const recorder = this.recorder;
    return new Promise((resolve, reject) => {
      recorder.onstop = () => {
        this.isRecording = false;
        const mimeType = recorder.mimeType || 'video/webm';
        const blob = new Blob(this.chunks, { type: mimeType });
        this.chunks = [];
        if (this.stream) {
          for (const track of this.stream.getTracks()) {
            track.stop();
          }
          this.stream = null;
        }
        this.recorder = null;
        resolve(URL.createObjectURL(blob));
      };
      recorder.onerror = (ev) => {
        this.isRecording = false;
        reject(ev?.error || new Error('MediaRecorder error'));
      };
      recorder.stop();
    });
  }
}
