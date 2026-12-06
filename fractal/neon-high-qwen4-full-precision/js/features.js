// Novel Interactive Systems for the Infinite Zoom Fractal Observatory:
// 1. OrbitOverlay (Live Cobweb, Periodicity Detector, Lyapunov, Light Orb, Entropy Reticle)
// 2. FractalAudio (Web Audio API Sonification Engine)
// 3. EntropyHunter (Autonomous Deep-Zoom Autopilot)
// 4. TrapSketchpad (Freehand Orbit Trap Drawing -> GPU Uniforms)
// 5. FRACTAL_ATLAS & JourneyManager (Deep Landmarks + Keyframe Choreography + JSON/URL Share)

import {
  addFloatOffset,
  coordToStrings,
  fracBitsForZoom,
  lerpBigCoord,
  rescaleBits,
  stringsToCoord,
  toFloat,
} from './bigint-math.js';

export const FRACTAL_ATLAS = [
  {
    id: 'seahorse',
    name: 'Seahorse Valley',
    subtitle: '10^4x · Spiral Filaments',
    formula: 'mandelbrot',
    power: 2,
    re: '-0.743643887037158704752191506114774',
    im: '0.131825904205311970493132056385139',
    log2Zoom: 14,
    maxIter: 450,
    paletteIndex: 0,
    shadingMode: 2,
    relief: 0.75,
  },
  {
    id: 'elephant',
    name: 'Elephant Valley',
    subtitle: '10^3.6x · Trunk Spirals',
    formula: 'mandelbrot',
    power: 2,
    re: '0.281717921930775',
    im: '0.5771052841488505',
    log2Zoom: 12,
    maxIter: 400,
    paletteIndex: 5,
    shadingMode: 0,
    relief: 0.85,
  },
  {
    id: 'triple_spiral',
    name: 'Triple Spiral',
    subtitle: '10^3.3x · Period-3 Dendrite',
    formula: 'mandelbrot',
    power: 2,
    re: '-0.088',
    im: '0.654',
    log2Zoom: 11,
    maxIter: 380,
    paletteIndex: 1,
    shadingMode: 5,
    relief: 0.65,
  },
  {
    id: 'mini_1e16',
    name: 'Needle Mini-Mandelbrot',
    subtitle: '10^16x · Perturbation Deep',
    formula: 'mandelbrot',
    power: 2,
    re: '-1.76834712080278297247843966033542528748512268066',
    im: '0.002698420042352818292030747215903829783201217651',
    log2Zoom: 53,
    maxIter: 1400,
    paletteIndex: 3,
    shadingMode: 0,
    relief: 0.8,
  },
  {
    id: 'deep_1e32',
    name: 'Seahorse Abyss',
    subtitle: '10^32x · 256-bit Perturb',
    formula: 'mandelbrot',
    power: 2,
    re: '-0.744026624913789516879243488959915730528244154389777128910479051687211',
    im: '0.1318759762628896373365159863273673720706989911404062569147105406642921',
    log2Zoom: 106,
    maxIter: 1800,
    paletteIndex: 4,
    shadingMode: 2,
    relief: 0.7,
  },
  {
    id: 'burning_armada',
    name: 'Burning Ship Armada',
    subtitle: '10^2.3x · Ghost Galleons',
    formula: 'burning_ship',
    power: 2,
    re: '-1.762',
    im: '-0.028',
    log2Zoom: 7.5,
    maxIter: 420,
    paletteIndex: 2,
    shadingMode: 0,
    relief: 0.9,
  },
  {
    id: 'celtic_knot',
    name: 'Celtic Knotwork',
    subtitle: '10^2.1x · Folded Symmetries',
    formula: 'celtic',
    power: 2,
    re: '-0.812',
    im: '0.195',
    log2Zoom: 7.0,
    maxIter: 380,
    paletteIndex: 6,
    shadingMode: 5,
    relief: 0.85,
  },
  {
    id: 'tricorn_vortex',
    name: 'Tricorn Vortex',
    subtitle: '10^1.8x · Anti-Holomorphic',
    formula: 'tricorn',
    power: 2,
    re: '-0.62',
    im: '0.08',
    log2Zoom: 6.0,
    maxIter: 360,
    paletteIndex: 9,
    shadingMode: 3,
    relief: 0.75,
  },
];

// --- 1. Orbit Cobweb, Periodicity & Interactive HUD Overlay ---

export class OrbitOverlay {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.pinnedOrbits = [];
    this.hoverOrbit = null;
    this.entropyTarget = null; // { xNorm, yNorm } in [0,1]
  }

  resize(w, h) {
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
    }
  }

  _drawSingleOrbit(ctx, orbit, state, w, h, color, alpha, isPinned) {
    if (!orbit || !orbit.points || orbit.points.length < 2) return;
    const pts = orbit.points;
    const scale = 1.5 * Math.pow(2, -state.log2Zoom);
    const cf = toFloat(state.center);
    const aspect = w / Math.max(1, h);

    // At shallow zoom (<= 16x), project directly onto the viewport.
    // At deeper zoom, render in a sleek top-left Phase-Space Radar box!
    const useRadar = state.log2Zoom > 4;
    let mapPt;
    if (!useRadar) {
      mapPt = (p) => ({
        sx: ((p.x - cf.re) / (scale * aspect) * 0.5 + 0.5) * w,
        sy: (0.5 - (p.y - cf.im) / scale * 0.5) * h,
      });
    } else {
      const rSize = Math.min(200, Math.round(Math.min(w, h) * 0.28));
      const rx = 20;
      const ry = 76;
      ctx.save();
      ctx.fillStyle = 'rgba(8, 12, 22, 0.72)';
      ctx.strokeStyle = 'rgba(110, 220, 255, 0.35)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.roundRect(rx, ry, rSize, rSize, 10);
      ctx.fill();
      ctx.stroke();

      ctx.strokeStyle = 'rgba(255, 255, 255, 0.1)';
      ctx.beginPath();
      ctx.moveTo(rx, ry + rSize / 2);
      ctx.lineTo(rx + rSize, ry + rSize / 2);
      ctx.moveTo(rx + rSize / 2, ry);
      ctx.lineTo(rx + rSize / 2, ry + rSize);
      ctx.stroke();

      ctx.fillStyle = 'rgba(180, 220, 255, 0.75)';
      ctx.font = '10px ui-monospace, monospace';
      ctx.fillText('ORBIT PHASE SPACE [-2.2, 2.2]', rx + 8, ry + 14);
      ctx.restore();

      mapPt = (p) => ({
        sx: rx + ((p.x / 2.2) * 0.5 + 0.5) * rSize,
        sy: ry + (0.5 - (p.y / 2.2) * 0.5) * rSize,
      });
    }

    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.strokeStyle = color;
    ctx.lineWidth = isPinned ? 1.8 : 1.3;
    ctx.beginPath();
    const limit = Math.min(pts.length, 160);
    for (let i = 0; i < limit; i++) {
      const { sx, sy } = mapPt(pts[i]);
      if (i === 0) ctx.moveTo(sx, sy);
      else ctx.lineTo(sx, sy);
    }
    ctx.stroke();

    // Highlight nodes
    for (let i = 0; i < Math.min(limit, 48); i++) {
      const { sx, sy } = mapPt(pts[i]);
      ctx.fillStyle = i === 0 ? '#ffffff' : color;
      ctx.beginPath();
      ctx.arc(sx, sy, i === 0 ? 3.5 : 2, 0, Math.PI * 2);
      ctx.fill();
    }

    // Highlight periodic attractor cycle if detected
    if (orbit.period > 0 && orbit.period <= 32) {
      const start = Math.max(0, pts.length - orbit.period - 1);
      ctx.strokeStyle = '#ffd166';
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      for (let i = start; i < pts.length; i++) {
        const { sx, sy } = mapPt(pts[i]);
        if (i === start) ctx.moveTo(sx, sy);
        else ctx.lineTo(sx, sy);
      }
      ctx.stroke();
    }

    ctx.restore();
  }

  render(state) {
    const ctx = this.ctx;
    const w = this.canvas.width;
    const h = this.canvas.height;
    ctx.clearRect(0, 0, w, h);

    if (state.showOrbit) {
      for (const orb of this.pinnedOrbits) {
        this._drawSingleOrbit(ctx, orb, state, w, h, '#ff9f1c', 0.85, true);
      }
      if (this.hoverOrbit) {
        this._drawSingleOrbit(ctx, this.hoverOrbit, state, w, h, '#5eead4', 0.9, false);
      }
    }

    // Draw interactive 3D Light Orb handle when relief is active
    if (state.showLightOrb && state.relief > 0.05) {
      const cx = w * 0.5 + Math.cos(state.lightAzimuth) * Math.cos(state.lightElevation) * (Math.min(w, h) * 0.34);
      const cy = h * 0.5 - Math.sin(state.lightAzimuth) * Math.cos(state.lightElevation) * (Math.min(w, h) * 0.34);
      ctx.save();
      const grad = ctx.createRadialGradient(cx, cy, 2, cx, cy, 22);
      grad.addColorStop(0, 'rgba(255, 245, 200, 0.95)');
      grad.addColorStop(0.5, 'rgba(255, 200, 90, 0.45)');
      grad.addColorStop(1, 'rgba(255, 200, 90, 0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(cx, cy, 22, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(255, 230, 150, 0.9)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(cx, cy, 8, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // Draw A/B Split Curtain grab handle
    if (state.splitEnabled) {
      const sx = (state.splitX ?? 0.5) * w;
      ctx.save();
      ctx.fillStyle = 'rgba(12, 22, 36, 0.88)';
      ctx.strokeStyle = '#67e8f9';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.roundRect(sx - 15, h * 0.5 - 22, 30, 44, 14);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#e0f2fe';
      ctx.font = 'bold 11px ui-monospace, monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('A|B', sx, h * 0.5);
      ctx.restore();
    }

    // Draw Entropy Hunter Target Reticle
    if (state.autopilot && this.entropyTarget) {
      const tx = this.entropyTarget.xNorm * w;
      const ty = this.entropyTarget.yNorm * h;
      ctx.save();
      ctx.strokeStyle = 'rgba(103, 232, 249, 0.88)';
      ctx.lineWidth = 1.5;
      ctx.setLineDash([4, 3]);
      ctx.beginPath();
      ctx.arc(tx, ty, 20, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.beginPath();
      ctx.moveTo(tx - 26, ty);
      ctx.lineTo(tx - 10, ty);
      ctx.moveTo(tx + 10, ty);
      ctx.lineTo(tx + 26, ty);
      ctx.moveTo(tx, ty - 26);
      ctx.lineTo(tx, ty - 10);
      ctx.moveTo(tx, ty + 10);
      ctx.lineTo(tx, ty + 26);
      ctx.stroke();
      ctx.fillStyle = 'rgba(103, 232, 249, 0.9)';
      ctx.font = '10px ui-monospace, monospace';
      ctx.fillText('ENTROPY LOCK', tx + 24, ty - 14);
      ctx.restore();
    }
  }
}

// --- 2. Fractal Sonification Engine (Web Audio API) ---

const SCALES = {
  pentatonic: [0, 2, 4, 7, 9, 12, 14, 16, 19, 21, 24],
  lydian: [0, 2, 4, 6, 7, 9, 11, 12, 14, 16, 18],
  harmonic: [0, 2, 3, 5, 7, 8, 11, 12, 14, 15, 19],
  minor: [0, 2, 3, 5, 7, 8, 10, 12, 14, 15, 17],
};

export class FractalAudio {
  constructor() {
    this.ctx = null;
    this.masterGain = null;
    this.filter = null;
    this.enabled = false;
    this.scale = 'pentatonic';
    this.volume = 0.25;
    this.lastTriggerMs = 0;
  }

  start() {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return false;
      this.ctx = new AudioCtx();
      this.filter = this.ctx.createBiquadFilter();
      this.filter.type = 'lowpass';
      this.filter.frequency.value = 1200;
      this.filter.Q.value = 2.5;

      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.volume;

      this.filter.connect(this.masterGain);
      this.masterGain.connect(this.ctx.destination);
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume();
    }
    this.enabled = true;
    return true;
  }

  stop() {
    this.enabled = false;
  }

  setVolume(v) {
    this.volume = Math.max(0, Math.min(1, v));
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(this.volume, this.ctx.currentTime, 0.04);
    }
  }

  setScale(scaleName) {
    if (SCALES[scaleName]) this.scale = scaleName;
  }

  triggerFromOrbit(orbit, force = false) {
    if (!this.enabled || !this.ctx || !orbit || !orbit.points || orbit.points.length < 2) return;
    const nowMs = performance.now();
    if (!force && nowMs - this.lastTriggerMs < 95) return;
    this.lastTriggerMs = nowMs;

    const pts = orbit.points;
    const scaleArr = SCALES[this.scale] || SCALES.pentatonic;
    const baseMidi = orbit.period > 0 ? 48 : 55;

    // Pick 1..3 notes from orbit points
    const stepCount = orbit.period > 0 ? Math.min(3, orbit.period) : 2;
    const t0 = this.ctx.currentTime;

    for (let k = 0; k < stepCount; k++) {
      const idx = Math.min(pts.length - 1, 1 + k * 3);
      const p = pts[idx];
      const angle = Math.atan2(p.y, p.x); // [-pi, pi]
      const normA = (angle + Math.PI) / (2 * Math.PI);
      const degIdx = Math.min(scaleArr.length - 1, Math.floor(normA * scaleArr.length));
      const midi = baseMidi + scaleArr[degIdx];
      const freq = 440 * Math.pow(2, (midi - 69) / 12);

      const radius = Math.min(2.5, Math.hypot(p.x, p.y));
      const cutoff = 350 + radius * 950;
      this.filter.frequency.setTargetAtTime(cutoff, t0, 0.06);

      const osc = this.ctx.createOscillator();
      const env = this.ctx.createGain();
      osc.type = orbit.period > 0 ? 'triangle' : 'sine';
      osc.frequency.setValueAtTime(freq, t0 + k * 0.055);

      const dur = orbit.escaped ? Math.max(0.14, 0.5 - orbit.escapeIter * 0.002) : 0.45;
      const start = t0 + k * 0.055;
      env.gain.setValueAtTime(0.0001, start);
      env.gain.exponentialRampToValueAtTime(0.22 / stepCount, start + 0.02);
      env.gain.exponentialRampToValueAtTime(0.0001, start + dur);

      osc.connect(env);
      env.connect(this.filter);
      osc.start(start);
      osc.stop(start + dur + 0.02);
    }
  }
}

// --- 3. Autonomous Entropy Hunter Autopilot ---

export class EntropyHunter {
  constructor() {
    this.targetOffset = { x: 0, y: 0 }; // in normalized screen offset [-1, 1]
    this.lastScanMs = 0;
  }

  reset() {
    this.targetOffset = { x: 0, y: 0 };
    this.lastScanMs = 0;
  }

  /**
   * Scores 24x16 FBO grid by local boundary gradient + Shannon entropy.
   * Steers BigInt center smoothly toward complex filaments while zooming in.
   */
  step(state, renderer, dt) {
    const now = performance.now();
    if (now - this.lastScanMs > 260) {
      this.lastScanMs = now;
      const grid = renderer.readEntropyGrid();
      if (grid) {
        const { cols, rows, data } = grid;
        let bestScore = -1;
        let bestCol = cols / 2;
        let bestRow = rows / 2;

        const iterAt = (c, r) => data[(r * cols + c) * 4];

        for (let r = 2; r < rows - 2; r++) {
          for (let c = 2; c < cols - 2; c++) {
            let escapedCount = 0;
            let interiorCount = 0;
            let minV = 1e9;
            let maxV = -1e9;
            let gradSum = 0;
            const centerV = iterAt(c, r);

            for (let dr = -1; dr <= 1; dr++) {
              for (let dc = -1; dc <= 1; dc++) {
                const v = iterAt(c + dc, r + dr);
                if (v < -1.5) continue;
                if (v < 0) {
                  interiorCount++;
                } else {
                  escapedCount++;
                  if (v < minV) minV = v;
                  if (v > maxV) maxV = v;
                  if (centerV >= 0) gradSum += Math.abs(v - centerV);
                }
              }
            }

            // Reward mixed boundary (both escaped and interior, or steep iteration gradient)
            const mixBonus = escapedCount > 0 && interiorCount > 0 ? 4.5 : 0;
            const rangeScore = escapedCount > 1 ? Math.log2(1 + Math.max(0, maxV - minV)) : 0;
            const gradScore = Math.log2(1 + gradSum);
            // Slight bias toward center to prevent wild oscillation
            const dx = (c + 0.5) / cols - 0.5;
            const dy = (r + 0.5) / rows - 0.5;
            const centerBias = 1.0 - 0.45 * Math.hypot(dx, dy);

            const score = (mixBonus + rangeScore * 1.4 + gradScore) * centerBias;
            if (score > bestScore) {
              bestScore = score;
              bestCol = c + 0.5;
              bestRow = r + 0.5;
            }
          }
        }

        if (bestScore > 0.2) {
          this.targetOffset = {
            x: bestCol / cols - 0.5,
            y: 0.5 - bestRow / rows, // flip Y to complex plane (+Y up)
          };
        } else {
          this.targetOffset = { x: 0, y: 0 };
        }
      }
    }

    const speed = state.autopilotSpeed || 1.0;
    const zoomDelta = speed * 0.72 * dt;
    const aspect = renderer.canvas.width / Math.max(1, renderer.canvas.height);
    const log2Scale = Math.log2(1.5) - state.log2Zoom;
    const steerGain = Math.min(0.8, dt * 1.6 * speed);

    const newLog2Zoom = state.log2Zoom + zoomDelta;
    const bits = fracBitsForZoom(newLog2Zoom);
    let center = rescaleBits(state.center, bits);
    center = addFloatOffset(
      center,
      this.targetOffset.x * 2 * aspect * steerGain,
      this.targetOffset.y * 2 * steerGain,
      log2Scale
    );

    return {
      center,
      log2Zoom: newLog2Zoom,
      targetNorm: {
        xNorm: 0.5 + this.targetOffset.x,
        yNorm: 0.5 - this.targetOffset.y,
      },
    };
  }
}

// --- 4. Orbit Trap Freehand Sketchpad ---

export class TrapSketchpad {
  constructor(canvas, onChange) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.onChange = onChange;
    this.rawPts = [
      [-0.7, -0.3],
      [0.0, 0.7],
      [0.7, -0.3],
      [-0.7, -0.3],
    ];
    this.drawing = false;
    this._bind();
    this.redraw();
  }

  _toNorm(ev) {
    const rect = this.canvas.getBoundingClientRect();
    const x = ((ev.clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1;
    const y = 1 - ((ev.clientY - rect.top) / Math.max(1, rect.height)) * 2;
    return [x * 1.25, y * 1.25];
  }

  _bind() {
    this.canvas.addEventListener('pointerdown', (e) => {
      this.drawing = true;
      this.canvas.setPointerCapture(e.pointerId);
      this.rawPts = [this._toNorm(e)];
      this.redraw();
      this.emit();
    });
    this.canvas.addEventListener('pointermove', (e) => {
      if (!this.drawing) return;
      const pt = this._toNorm(e);
      const last = this.rawPts[this.rawPts.length - 1];
      if (!last || Math.hypot(pt[0] - last[0], pt[1] - last[1]) > 0.05) {
        this.rawPts.push(pt);
        this.redraw();
        this.emit();
      }
    });
    const end = () => {
      if (this.drawing) {
        this.drawing = false;
        this.emit();
      }
    };
    this.canvas.addEventListener('pointerup', end);
    this.canvas.addEventListener('pointercancel', end);
  }

  clear() {
    this.rawPts = [];
    this.redraw();
    this.emit();
  }

  getResampled() {
    if (this.rawPts.length < 2) return [];
    const n = this.rawPts.length;
    if (n <= 32) return this.rawPts.slice();
    const out = [];
    for (let i = 0; i < 32; i++) {
      const idx = Math.min(n - 1, Math.round((i / 31) * (n - 1)));
      out.push(this.rawPts[idx]);
    }
    return out;
  }

  emit() {
    if (this.onChange) this.onChange(this.getResampled());
  }

  redraw() {
    const ctx = this.ctx;
    const w = this.canvas.width;
    const h = this.canvas.height;
    ctx.clearRect(0, 0, w, h);

    ctx.fillStyle = '#090e1a';
    ctx.fillRect(0, 0, w, h);

    ctx.strokeStyle = 'rgba(148, 163, 184, 0.16)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(w / 2, 0);
    ctx.lineTo(w / 2, h);
    ctx.moveTo(0, h / 2);
    ctx.lineTo(w, h / 2);
    ctx.stroke();

    if (this.rawPts.length >= 2) {
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 2.5;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      for (let i = 0; i < this.rawPts.length; i++) {
        const sx = (this.rawPts[i][0] / 1.25 * 0.5 + 0.5) * w;
        const sy = (0.5 - this.rawPts[i][1] / 1.25 * 0.5) * h;
        if (i === 0) ctx.moveTo(sx, sy);
        else ctx.lineTo(sx, sy);
      }
      ctx.stroke();
    }
  }
}

// --- 5. Keyframe Journey Choreography & URL/JSON Share ---

function easeInOutCubic(t) {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

export class JourneyManager {
  constructor() {
    this.keyframes = [];
    this.playing = false;
    this.elapsed = 0;
    this.segmentDuration = 4.0;
  }

  captureKeyframe(state, label = '') {
    const { re, im } = coordToStrings(state.center, 72);
    this.keyframes.push({
      id: Date.now() + Math.random(),
      label: label || `Stop #${this.keyframes.length + 1} (10^${(state.log2Zoom * Math.LOG10E * Math.LN2).toFixed(1)}x)`,
      re,
      im,
      log2Zoom: state.log2Zoom,
      formula: state.formula,
      morphTarget: state.morphTarget,
      morphLambda: state.morphLambda,
      paletteIndex: state.paletteIndex,
      paletteOffset: state.paletteOffset,
      lightAzimuth: state.lightAzimuth,
      relief: state.relief,
      maxIter: state.maxIter,
    });
    return this.keyframes;
  }

  removeKeyframe(idx) {
    this.keyframes.splice(idx, 1);
    if (this.keyframes.length < 2) this.playing = false;
  }

  clear() {
    this.keyframes = [];
    this.playing = false;
    this.elapsed = 0;
  }

  togglePlay() {
    if (this.keyframes.length < 2) {
      this.playing = false;
      return false;
    }
    this.playing = !this.playing;
    if (this.playing) this.elapsed = 0;
    return this.playing;
  }

  step(dt, state) {
    if (!this.playing || this.keyframes.length < 2) return null;
    this.elapsed += dt;
    const totalDur = (this.keyframes.length - 1) * this.segmentDuration;
    if (this.elapsed >= totalDur) {
      this.elapsed = totalDur;
      this.playing = false;
    }

    const segFloat = Math.min(this.keyframes.length - 1.0001, this.elapsed / this.segmentDuration);
    const idx = Math.floor(segFloat);
    const localT = easeInOutCubic(segFloat - idx);

    const kA = this.keyframes[idx];
    const kB = this.keyframes[idx + 1];

    const log2Zoom = kA.log2Zoom + (kB.log2Zoom - kA.log2Zoom) * localT;
    const bits = fracBitsForZoom(log2Zoom);
    const cA = stringsToCoord(kA.re, kA.im, bits);
    const cB = stringsToCoord(kB.re, kB.im, bits);

    return {
      center: lerpBigCoord(cA, cB, localT),
      log2Zoom,
      morphLambda: (kA.morphLambda || 0) + ((kB.morphLambda || 0) - (kA.morphLambda || 0)) * localT,
      paletteOffset: (kA.paletteOffset || 0) + ((kB.paletteOffset || 0) - (kA.paletteOffset || 0)) * localT,
      lightAzimuth: (kA.lightAzimuth || 0.8) + ((kB.lightAzimuth || 0.8) - (kA.lightAzimuth || 0.8)) * localT,
      relief: (kA.relief ?? 0.6) + ((kB.relief ?? 0.6) - (kA.relief ?? 0.6)) * localT,
      maxIter: Math.round(kA.maxIter + (kB.maxIter - kA.maxIter) * localT),
      formula: localT < 0.5 ? kA.formula : kB.formula,
      paletteIndex: localT < 0.5 ? kA.paletteIndex : kB.paletteIndex,
      done: !this.playing,
    };
  }

  exportStateJSON(state) {
    const { re, im } = coordToStrings(state.center, 72);
    return JSON.stringify(
      {
        version: 1,
        re,
        im,
        log2Zoom: Number(state.log2Zoom.toFixed(4)),
        formula: state.formula,
        power: state.power,
        morphTarget: state.morphTarget,
        morphLambda: state.morphLambda,
        customExpr: state.customExpr,
        paletteIndex: state.paletteIndex,
        shadingMode: state.shadingMode,
        relief: state.relief,
        maxIter: state.maxIter,
        warpMode: state.warpMode,
        trapMode: state.trapMode,
        keyframes: this.keyframes,
      },
      null,
      2
    );
  }

  encodeShareHash(state) {
    const { re, im } = coordToStrings(state.center, 72);
    const params = new URLSearchParams({
      re,
      im,
      z: state.log2Zoom.toFixed(3),
      f: state.formula,
      p: String(state.power),
      pal: String(state.paletteIndex),
      sh: String(state.shadingMode),
      rel: state.relief.toFixed(2),
      it: String(state.maxIter),
      w: String(state.warpMode),
      tr: String(state.trapMode),
    });
    return `#${params.toString()}`;
  }

  decodeShareHash(hashStr) {
    if (!hashStr || hashStr.length < 2) return null;
    try {
      const params = new URLSearchParams(hashStr.replace(/^#/, ''));
      const re = params.get('re');
      const im = params.get('im');
      if (!re || !im) return null;
      const log2Zoom = parseFloat(params.get('z') || '0');
      const bits = fracBitsForZoom(log2Zoom);
      return {
        center: stringsToCoord(re, im, bits),
        log2Zoom: Number.isFinite(log2Zoom) ? log2Zoom : 0,
        formula: params.get('f') || 'mandelbrot',
        power: parseFloat(params.get('p') || '2') || 2,
        paletteIndex: parseInt(params.get('pal') || '0', 10) || 0,
        shadingMode: parseInt(params.get('sh') || '0', 10) || 0,
        relief: parseFloat(params.get('rel') || '0.65'),
        maxIter: parseInt(params.get('it') || '240', 10) || 240,
        warpMode: parseInt(params.get('w') || '0', 10) || 0,
        trapMode: parseInt(params.get('tr') || '0', 10) || 0,
      };
    } catch {
      return null;
    }
  }
}
