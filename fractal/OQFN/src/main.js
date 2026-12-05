/**
 * ABYSSAL — Infinite Zoom Fractal Studio Main Controller
 */

import {
  requiredBits,
  rescale,
  fromNumber,
  toNumber,
  fromDecimal,
  toDecimal,
  addOffsetFromScreen,
  diffToFloatExp,
  zoomToScale,
} from './math/bigfixed.js';
import { compileExpression } from './math/expr-compiler.js';
import { FORMULA_META } from './math/perturbation.js';
import { WebGLFractalEngine, BUILTIN_GLSL_EXPR } from './renderer/webgl-engine.js';
import { JuliaPortalRenderer } from './renderer/julia-portal.js';
import { BUILTIN_PALETTES, buildPaletteLUT } from './features/palettes.js';
import { OrbitWebOverlay } from './features/orbit-web.js';
import { FractalSoundscape } from './features/soundscape.js';
import { BeautySeeker } from './features/beauty-seeker.js';
import { computeFieldStats, drawHistogram } from './features/telemetry.js';
import { BookmarkStore, KeyframeTimeline, VideoRecorder } from './features/cinema.js';
import { initControls } from './ui/controls.js';

const MORPH_GLSL_TARGETS = {
  mandelbrot: 'cmul(z, z) + c',
  burning_ship: 'cmul(abs(z), abs(z)) + c',
  tricorn: 'cmul(cconj(z), cconj(z)) + c',
  cubic: 'cmul(cmul(z, z), z) + c',
  celtic: 'vec2(abs(z.x * z.x - z.y * z.y), 2.0 * z.x * z.y) + c',
  sin: 'csin(z) + c',
};

class AbyssalApp {
  constructor() {
    this.canvas = document.getElementById('fractal-canvas');
    this.orbitCanvas = document.getElementById('orbit-overlay');
    this.juliaCanvas = document.getElementById('julia-canvas');

    this.engine = new WebGLFractalEngine(this.canvas);
    this.juliaPortal = new JuliaPortalRenderer(this.juliaCanvas);
    this.orbitWeb = new OrbitWebOverlay(this.orbitCanvas);
    this.soundscape = new FractalSoundscape();
    this.beautySeeker = new BeautySeeker();
    this.timeline = new KeyframeTimeline();
    this.recorder = new VideoRecorder(this.canvas);
    this.bookmarks = BookmarkStore.load();

    const initialPal = BUILTIN_PALETTES[0];
    const initialPalB = BUILTIN_PALETTES[1];

    this.state = {
      formula: 'mandelbrot',
      cxBig: fromNumber(-0.5, 128),
      cyBig: fromNumber(0, 128),
      bits: 128,
      log2Zoom: 0,
      maxIter: 256,
      autoIter: true,
      paramP: -0.5,
      phoenixP: -0.5,

      juliaMode: false,
      jxBig: fromNumber(-0.745, 128),
      jyBig: fromNumber(0.186, 128),
      juliaPortalVisible: true,
      juliaSeedLocked: false,
      portalSeedX: -0.745,
      portalSeedY: 0.186,

      customMode: false,
      customExpr: 'sin(z) + c',
      customGlsl: 'csin(z) + c',
      customEval: compileExpression('sin(z) + c').evaluate,
      customPowerHint: 2,
      isConvergent: false,

      morphTarget: 'burning_ship',
      morphT: 0,

      paletteId: initialPal.id,
      paletteStops: initialPal.stops.map((s) => ({ ...s })),
      paletteIdB: initialPalB.id,
      palettePhase: 0,
      paletteFreq: 1.0,
      paletteCycle: false,
      histEq: true,
      audioColor: false,

      reliefOn: false,
      lightX: 0.35,
      lightY: 0.72,
      lightZ: 0.45,
      bumpStrength: 3.5,
      gloss: 0.55,

      trapType: 0,
      trapMix: 0.65,
      trapScale: 1.0,
      trapAngle: 0,

      opticsMode: 0,
      opticsParam: 0.5,

      splitOn: false,
      splitX: 0.5,

      nebulaMode: 0,
      nebulaGain: 1.8,

      orbitWebOn: false,
      autoDive: false,
      diveSpeed: 0.7,
      flythroughPlaying: false,
      flythroughT: 0,
    };

    // Perturbation reference state
    this.ref = {
      rxBig: fromNumber(-0.5, 128),
      ryBig: fromNumber(0, 128),
      bits: 128,
      orbitLen: 0,
      escaped: true,
      finalIter: 0,
      formula: 'mandelbrot',
      juliaMode: false,
      phoenixP: -0.5,
    };

    this.hoverOrbit = null;
    this.pinnedOrbits = [];
    this.orbitJobId = 0;
    this.orbitInFlight = false;
    this.orbitPending = false;
    this.gpuAnchorHint = null;
    this.hintDispatchedForJob = -1;
    this.lastStatsTime = 0;
    this.lastFrameTime = performance.now();
    this.needsRender = true;
    this.lastPointer = { normX: 0, normY: 0, clientX: 0, clientY: 0 };

    // Workers
    this.orbitWorker = new Worker(new URL('./workers/orbit-worker.js', import.meta.url), {
      type: 'module',
    });
    this.orbitWorker.onmessage = (e) => this._onOrbitMessage(e.data);

    this.nebulaWorker = new Worker(new URL('./workers/nebula-worker.js', import.meta.url), {
      type: 'module',
    });
    this.nebulaWorker.onmessage = (e) => this._onNebulaMessage(e.data);
    this.nebulaWorker.postMessage({ type: 'pause' });

    // Upload initial palettes
    this.applyPaletteStops();
    this.setPaletteBById(this.state.paletteIdB);

    this.ui = initControls(this);
    this._bindViewportEvents();
    this._handleResize();
    window.addEventListener('resize', () => this._handleResize());

    // Restore from URL hash if present
    if (location.hash && location.hash.includes('abyssal=')) {
      const decoded = BookmarkStore.decodeShareHash(location.hash);
      if (decoded) this.loadStateSnapshot(decoded);
    }

    this.scheduleOrbitCompute(true);
    this._loop();
  }

  _handleResize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.max(1, Math.floor(window.innerWidth * dpr));
    const h = Math.max(1, Math.floor(window.innerHeight * dpr));
    this.engine.resize(w, h);
    this.orbitCanvas.width = window.innerWidth;
    this.orbitCanvas.height = window.innerHeight;
    this.needsRender = true;
    if (this.state.nebulaMode > 0) {
      this._resetNebulaWorker();
    }
  }

  _ensurePrecision(log2Zoom) {
    const needed = requiredBits(log2Zoom);
    if (needed !== this.state.bits) {
      this.state.cxBig = rescale(this.state.cxBig, this.state.bits, needed);
      this.state.cyBig = rescale(this.state.cyBig, this.state.bits, needed);
      this.state.jxBig = rescale(this.state.jxBig, this.state.bits, needed);
      this.state.jyBig = rescale(this.state.jyBig, this.state.bits, needed);
      this.state.bits = needed;
    }
    if (this.state.autoIter) {
      const z = Math.max(0, log2Zoom);
      const base = this.state.customMode ? 220 : 256;
      const target = Math.min(
        16000,
        Math.max(128, Math.round(base + z * 28 + Math.pow(z, 1.35) * 2.5))
      );
      this.state.maxIter = target;
    }
  }

  _isRefStillValid() {
    const r = this.ref;
    const s = this.state;
    if (r.orbitLen <= 0 || r.escaped || r.orbitLen < s.maxIter) return false;
    if (r.formula !== s.formula || r.juliaMode !== s.juliaMode || r.phoenixP !== s.phoenixP) {
      return false;
    }
    const sharedBits = Math.max(s.bits, r.bits);
    const cxR = rescale(s.cxBig, s.bits, sharedBits);
    const cyR = rescale(s.cyBig, s.bits, sharedBits);
    const rxR = rescale(r.rxBig, r.bits, sharedBits);
    const ryR = rescale(r.ryBig, r.bits, sharedBits);
    const offX = diffToFloatExp(cxR, rxR, sharedBits);
    const offY = diffToFloatExp(cyR, ryR, sharedBits);
    const scale = zoomToScale(s.log2Zoom);
    const maxOffExp = Math.max(
      offX.m === 0 ? -100000 : offX.e,
      offY.m === 0 ? -100000 : offY.e
    );
    return maxOffExp <= scale.exp + 2;
  }

  scheduleOrbitCompute(force = false) {
    if (this.state.customMode || this.state.morphT > 0.001) return;
    if (!force && this._isRefStillValid()) {
      return;
    }
    if (this.orbitInFlight) {
      this.orbitPending = true;
      return;
    }

    this.orbitInFlight = true;
    this.orbitPending = false;
    const jobId = ++this.orbitJobId;
    this.ui.els.badgeOrbitStatus.classList.remove('hidden');
    const aspect = this.engine.width / Math.max(1, this.engine.height);

    const payload = {
      jobId,
      formula: this.state.formula,
      cxStr: this.state.cxBig.toString(),
      cyStr: this.state.cyBig.toString(),
      bits: this.state.bits,
      log2Zoom: this.state.log2Zoom,
      aspect,
      maxIter: this.state.maxIter,
      juliaMode: this.state.juliaMode,
      jxStr: this.state.jxBig.toString(),
      jyStr: this.state.jyBig.toString(),
      phoenixP: this.state.phoenixP,
    };

    if (this.gpuAnchorHint && this.gpuAnchorHint.bits === this.state.bits) {
      payload.hintXStr = this.gpuAnchorHint.x.toString();
      payload.hintYStr = this.gpuAnchorHint.y.toString();
    }
    if (this.ref.orbitLen > 0 && !this.ref.escaped) {
      payload.prevRxStr = rescale(this.ref.rxBig, this.ref.bits, this.state.bits).toString();
      payload.prevRyStr = rescale(this.ref.ryBig, this.ref.bits, this.state.bits).toString();
    }

    this.orbitWorker.postMessage(payload);
  }

  _onOrbitMessage(data) {
    this.orbitInFlight = false;
    if (data && !data.error && data.jobId >= this.orbitJobId) {
      this.ui.els.badgeOrbitStatus.classList.add('hidden');
      this.ref.rxBig = BigInt(data.rxStr);
      this.ref.ryBig = BigInt(data.ryStr);
      this.ref.bits = data.bits;
      this.ref.orbitLen = data.orbitLen;
      this.ref.escaped = !!data.escaped;
      this.ref.finalIter = data.finalIter ?? 0;
      this.ref.formula = this.state.formula;
      this.ref.juliaMode = this.state.juliaMode;
      this.ref.phoenixP = this.state.phoenixP;
      this.engine.uploadOrbit(data.orbitData, data.orbitLen);
      this.needsRender = true;
      this.lastStatsTime = 0; // refresh telemetry on new orbit
    }
    if (this.orbitPending) {
      this.orbitPending = false;
      this.scheduleOrbitCompute(false);
    }
  }

  _onNebulaMessage(data) {
    if (!data || data.type !== 'frame') return;
    this.engine.uploadNebula(data.density, data.width, data.height);
    if (this.ui?.els?.nebulaSamples) {
      this.ui.els.nebulaSamples.textContent = `${data.samples.toLocaleString('en-US')} samples`;
    }
    this.needsRender = true;
  }

  _resetNebulaWorker() {
    if (this.state.nebulaMode === 0) {
      this.nebulaWorker.postMessage({ type: 'pause' });
      return;
    }
    const scale = zoomToScale(this.state.log2Zoom);
    const halfHeight = scale.mant * Math.pow(2, scale.exp);
    const aspect = this.engine.width / Math.max(1, this.engine.height);
    const w = 360;
    const h = Math.max(120, Math.round(w / aspect));
    this.nebulaWorker.postMessage({
      type: 'reset',
      width: w,
      height: h,
      aspect,
      formula: this.state.formula,
      cx: toNumber(this.state.cxBig, this.state.bits),
      cy: toNumber(this.state.cyBig, this.state.bits),
      halfHeight,
      maxIter: Math.min(600, this.state.maxIter),
      juliaMode: this.state.juliaMode,
      jx: toNumber(this.state.jxBig, this.state.bits),
      jy: toNumber(this.state.jyBig, this.state.bits),
      phoenixP: this.state.phoenixP,
      paused: false,
    });
  }

  onCameraOrFormulaChanged(recomputeOrbit = true) {
    this._ensurePrecision(this.state.log2Zoom);
    this.ui.syncReadouts();
    this.needsRender = true;
    if (recomputeOrbit) this.scheduleOrbitCompute(false);
    if (this.state.nebulaMode > 0) this._resetNebulaWorker();
  }

  requestRender() {
    this.needsRender = true;
  }

  // --- User Actions ---
  setFormula(formulaId) {
    this.state.formula = formulaId;
    this.state.customMode = false;
    this.state.morphT = 0;
    this.state.juliaMode = false;
    const meta = FORMULA_META[formulaId];
    if (meta) {
      this.state.log2Zoom = meta.defaultZoom;
      this._ensurePrecision(this.state.log2Zoom);
      this.state.cxBig = fromNumber(meta.defaultCx, this.state.bits);
      this.state.cyBig = fromNumber(meta.defaultCy, this.state.bits);
    }
    this.gpuAnchorHint = null;
    this.onCameraOrFormulaChanged(false);
    this.scheduleOrbitCompute(true);
  }

  applyCustomExpression(exprStr, isConvergent, presetMeta = null) {
    const compiled = compileExpression(exprStr);
    if (!compiled.ok) {
      this.ui.els.exprStatus.textContent = compiled.error;
      this.ui.els.exprStatus.className = 'status-msg err';
      return false;
    }
    // Also test WebGL program compilation before committing
    const progRes = this.engine.getOrCompileDirectProgram(
      compiled.glsl,
      MORPH_GLSL_TARGETS[this.state.morphTarget] || compiled.glsl,
      isConvergent
    );
    if (!progRes.ok) {
      this.ui.els.exprStatus.textContent = `GLSL: ${progRes.error.slice(0, 90)}`;
      this.ui.els.exprStatus.className = 'status-msg err';
      return false;
    }
    this.state.customMode = true;
    this.state.customExpr = exprStr;
    this.state.customGlsl = compiled.glsl;
    this.state.customEval = compiled.evaluate;
    this.state.customPowerHint = compiled.powerHint || 2;
    this.state.isConvergent = !!isConvergent;
    if (presetMeta) {
      this.state.log2Zoom = presetMeta.defaultZoom ?? 0;
      this._ensurePrecision(this.state.log2Zoom);
      this.state.cxBig = fromNumber(presetMeta.defaultCx ?? 0, this.state.bits);
      this.state.cyBig = fromNumber(presetMeta.defaultCy ?? 0, this.state.bits);
    }
    this.ui.els.exprStatus.textContent = 'Compiled cleanly ✓';
    this.ui.els.exprStatus.className = 'status-msg ok';
    this.onCameraOrFormulaChanged(false);
    return true;
  }

  setPaletteById(id) {
    const pal = BUILTIN_PALETTES.find((p) => p.id === id);
    if (!pal) return;
    this.state.paletteId = id;
    this.state.paletteStops = pal.stops.map((s) => ({ ...s }));
    this.applyPaletteStops();
  }

  setPaletteBById(id) {
    const pal = BUILTIN_PALETTES.find((p) => p.id === id);
    if (!pal) return;
    this.state.paletteIdB = id;
    const lut = buildPaletteLUT(pal.stops, 256);
    this.engine.uploadPalette(lut, 'B');
    this.needsRender = true;
  }

  applyPaletteStops() {
    const lut = buildPaletteLUT(this.state.paletteStops, 256);
    this.engine.uploadPalette(lut, 'A');
    this.juliaPortal.uploadPalette(lut);
    this.needsRender = true;
  }

  resetView() {
    this.state.autoDive = false;
    this.state.flythroughPlaying = false;
    this.state.juliaMode = false;
    this.state.autoIter = true;
    this.state.morphT = 0;
    this.state.opticsMode = 0;
    this.state.trapType = 0;
    this.state.reliefOn = false;
    this.state.splitOn = false;
    this.state.nebulaMode = 0;
    this.state.orbitWebOn = false;
    this.nebulaWorker.postMessage({ type: 'pause' });
    this.orbitCanvas.getContext('2d')?.clearRect(0, 0, this.orbitCanvas.width, this.orbitCanvas.height);
    this.setFormula(this.state.formula);
    this.ui.syncToggleButtons();
  }

  loadWonder(w) {
    this.state.autoDive = false;
    this.state.flythroughPlaying = false;
    this.state.customMode = false;
    this.state.morphT = 0;
    this.state.juliaMode = false;
    this.state.formula = w.formula;
    this.state.log2Zoom = w.log2Zoom;
    this._ensurePrecision(w.log2Zoom);
    this.state.cxBig = fromDecimal(w.cxStr, this.state.bits);
    this.state.cyBig = fromDecimal(w.cyStr, this.state.bits);
    if (w.maxIter) {
      this.state.autoIter = false;
      this.state.maxIter = w.maxIter;
    }
    if (Number.isFinite(w.phoenixP)) {
      this.state.phoenixP = w.phoenixP;
      this.state.paramP = w.phoenixP;
    }
    if (w.paletteId) this.setPaletteById(w.paletteId);
    this.state.trapType = w.trapType ?? 0;
    this.state.trapMix = w.trapMix ?? 0.5;
    this.state.reliefOn = !!w.reliefEnabled;
    this.beautySeeker.reset();
    this.ui.renderGradientEditor();
    this.ui.syncToggleButtons();
    this.gpuAnchorHint = null;
    this.onCameraOrFormulaChanged(false);
    this.scheduleOrbitCompute(true);
  }

  jumpToDecimal(cxStr, cyStr, log2Zoom) {
    const z = Number.isFinite(log2Zoom) ? Math.max(-4, log2Zoom) : this.state.log2Zoom;
    this.state.log2Zoom = z;
    this._ensurePrecision(z);
    this.state.cxBig = fromDecimal(cxStr, this.state.bits);
    this.state.cyBig = fromDecimal(cyStr, this.state.bits);
    this.gpuAnchorHint = null;
    this.onCameraOrFormulaChanged(false);
    this.scheduleOrbitCompute(true);
  }

  toggleAutoDive() {
    this.state.autoDive = !this.state.autoDive;
    if (this.state.autoDive) {
      this.beautySeeker.reset();
      this.ui.showToast('Beauty-Seeker Autopilot engaged');
    }
    this.ui.syncToggleButtons();
  }

  toggleSoundscape() {
    if (this.soundscape.running) {
      this.soundscape.stop();
    } else {
      this.soundscape.start();
      this._updateHoverOrbitAt(this.lastPointer.normX, this.lastPointer.normY, true);
      this.ui.showToast('Fractal Soundscape active — move cursor to play orbits');
    }
    this.ui.syncToggleButtons();
  }

  toggleJuliaPortal() {
    this.state.juliaPortalVisible = !this.state.juliaPortalVisible;
    this.ui.syncToggleButtons();
  }

  toggleJuliaLock() {
    this.state.juliaSeedLocked = !this.state.juliaSeedLocked;
    this.ui.syncToggleButtons();
  }

  enterJuliaFromPortal() {
    this.state.juliaMode = true;
    this.state.jxBig = fromNumber(this.state.portalSeedX, this.state.bits);
    this.state.jyBig = fromNumber(this.state.portalSeedY, this.state.bits);
    this.state.log2Zoom = -0.35;
    this._ensurePrecision(this.state.log2Zoom);
    this.state.cxBig = 0n;
    this.state.cyBig = 0n;
    this.gpuAnchorHint = null;
    this.onCameraOrFormulaChanged(false);
    this.scheduleOrbitCompute(true);
    this.ui.showToast('Entered Julia Set');
  }

  exitJuliaMode() {
    if (!this.state.juliaMode) return;
    this.state.juliaMode = false;
    this.setFormula(this.state.formula);
  }

  toggleOrbitWeb() {
    this.state.orbitWebOn = !this.state.orbitWebOn;
    if (!this.state.orbitWebOn) {
      const ctx = this.orbitCanvas.getContext('2d');
      ctx?.clearRect(0, 0, this.orbitCanvas.width, this.orbitCanvas.height);
    } else {
      this._updateHoverOrbitAt(this.lastPointer.normX, this.lastPointer.normY, true);
    }
    this.ui.syncToggleButtons();
  }

  toggleRelief() {
    this.state.reliefOn = !this.state.reliefOn;
    this.ui.syncToggleButtons();
    this.needsRender = true;
  }

  toggleSplitView() {
    this.state.splitOn = !this.state.splitOn;
    this.ui.syncToggleButtons();
    this.needsRender = true;
  }

  setNebulaMode(mode) {
    this.state.nebulaMode = mode;
    this.ui.syncToggleButtons();
    this._resetNebulaWorker();
    this.needsRender = true;
  }

  async export4K() {
    this.ui.showToast('Rendering 4K PNG (3840×2160)…', 4000);
    const { passA, passB, compOpts } = this._buildRenderParams();
    const blob = await this.engine.exportHighResPNG(3840, 2160, passA, passB, compOpts);
    if (!blob) return;
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `abyssal-${this.state.formula}-z${Math.round(this.state.log2Zoom)}.png`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  }

  async toggleRecording() {
    if (this.recorder.isRecording) {
      const url = await this.recorder.stop();
      this.ui.syncToggleButtons();
      if (url) {
        const a = document.createElement('a');
        a.href = url;
        a.download = `abyssal-capture-${Date.now()}.webm`;
        a.click();
        this.ui.showToast('WebM recording downloaded');
        setTimeout(() => URL.revokeObjectURL(url), 10000);
      }
    } else {
      try {
        this.recorder.start();
        this.ui.syncToggleButtons();
        this.ui.showToast('Recording 30 FPS WebM…');
      } catch (err) {
        this.ui.showToast(err.message);
      }
    }
  }

  saveCurrentBookmark() {
    const digits = Math.max(24, Math.ceil(this.state.log2Zoom * Math.LOG10E) + 18);
    const entry = {
      name: `${FORMULA_META[this.state.formula]?.name || 'Custom'} @ ${Math.round(this.state.log2Zoom)}b`,
      cxDec: toDecimal(this.state.cxBig, this.state.bits, digits),
      cyDec: toDecimal(this.state.cyBig, this.state.bits, digits),
      log2Zoom: this.state.log2Zoom,
      formula: this.state.formula,
      paletteId: this.state.paletteId,
      maxIter: this.state.maxIter,
      juliaMode: this.state.juliaMode,
      jx: toNumber(this.state.jxBig, this.state.bits),
      jy: toNumber(this.state.jyBig, this.state.bits),
      phoenixP: this.state.phoenixP,
      trapType: this.state.trapType,
      trapMix: this.state.trapMix,
      reliefEnabled: this.state.reliefOn,
      customExpr: this.state.customMode ? this.state.customExpr : undefined,
      morphT: this.state.morphT,
      paramP: this.state.paramP,
    };
    this.bookmarks.unshift(entry);
    BookmarkStore.save(this.bookmarks);
  }

  deleteBookmark(idx) {
    this.bookmarks.splice(idx, 1);
    BookmarkStore.save(this.bookmarks);
  }

  getShareHash() {
    return BookmarkStore.encodeShareHash({
      cxBig: this.state.cxBig,
      cyBig: this.state.cyBig,
      bits: this.state.bits,
      log2Zoom: this.state.log2Zoom,
      formula: this.state.formula,
      paletteId: this.state.paletteId,
      maxIter: this.state.maxIter,
      juliaMode: this.state.juliaMode,
      jx: toNumber(this.state.jxBig, this.state.bits),
      jy: toNumber(this.state.jyBig, this.state.bits),
      phoenixP: this.state.phoenixP,
      trapType: this.state.trapType,
      trapMix: this.state.trapMix,
      reliefEnabled: this.state.reliefOn,
      customExpr: this.state.customMode ? this.state.customExpr : undefined,
      morphT: this.state.morphT,
      paramP: this.state.paramP,
    });
  }

  loadStateSnapshot(snap) {
    this.state.formula = snap.formula || 'mandelbrot';
    this.state.log2Zoom = Number(snap.log2Zoom) || 0;
    this._ensurePrecision(this.state.log2Zoom);
    this.state.cxBig = fromDecimal(snap.cxDec || '0', this.state.bits);
    this.state.cyBig = fromDecimal(snap.cyDec || '0', this.state.bits);
    if (snap.maxIter) {
      this.state.autoIter = false;
      this.state.maxIter = Number(snap.maxIter);
    }
    if (snap.paletteId) this.setPaletteById(snap.paletteId);
    this.state.juliaMode = !!snap.juliaMode;
    if (snap.juliaMode) {
      this.state.jxBig = fromNumber(snap.jx || 0, this.state.bits);
      this.state.jyBig = fromNumber(snap.jy || 0, this.state.bits);
    }
    if (Number.isFinite(snap.phoenixP)) this.state.phoenixP = snap.phoenixP;
    if (Number.isFinite(snap.paramP)) this.state.paramP = snap.paramP;
    this.state.trapType = snap.trapType || 0;
    this.state.trapMix = snap.trapMix ?? 0.5;
    this.state.reliefOn = !!snap.reliefEnabled;
    this.state.morphT = snap.morphT || 0;
    if (snap.customExpr) {
      this.ui.els.inputCustomExpr.value = snap.customExpr;
      this.applyCustomExpression(snap.customExpr, false);
    }
    this.ui.renderGradientEditor();
    this.ui.syncToggleButtons();
    this.gpuAnchorHint = null;
    this.onCameraOrFormulaChanged(false);
    this.scheduleOrbitCompute(true);
  }

  addKeyframe() {
    this.timeline.addKeyframe({
      cxBig: this.state.cxBig,
      cyBig: this.state.cyBig,
      bits: this.state.bits,
      log2Zoom: this.state.log2Zoom,
      palettePhase: this.state.palettePhase,
      morphT: this.state.morphT,
      durationSec: 3.0,
    });
  }

  toggleFlythrough() {
    if (this.timeline.keyframes.length < 2) {
      this.ui.showToast('Add at least 2 keyframes first');
      return;
    }
    this.state.flythroughPlaying = !this.state.flythroughPlaying;
    this.state.flythroughT = 0;
    this.ui.els.btnPlayFlythrough.textContent = this.state.flythroughPlaying ? 'Stop' : 'Play';
  }

  // --- Pointer Navigation ---
  _clientToNorm(clientX, clientY) {
    const w = Math.max(1, window.innerWidth);
    const h = Math.max(1, window.innerHeight);
    const aspect = w / h;
    // Match shader: ndc.y is +1 at top, -1 at bottom
    const normX = ((clientX / w) * 2 - 1) * aspect;
    const normY = (1 - (clientY / h) * 2);
    return { normX, normY };
  }

  _bindViewportEvents() {
    let dragging = false;
    let lastX = 0;
    let lastY = 0;
    let movedDist = 0;

    this.canvas.addEventListener('pointerdown', (e) => {
      dragging = true;
      lastX = e.clientX;
      lastY = e.clientY;
      movedDist = 0;
      this.canvas.setPointerCapture(e.pointerId);
    });

    this.canvas.addEventListener('pointermove', (e) => {
      const { normX, normY } = this._clientToNorm(e.clientX, e.clientY);
      this.lastPointer = { normX, normY, clientX: e.clientX, clientY: e.clientY };

      if (dragging) {
        const dx = e.clientX - lastX;
        const dy = e.clientY - lastY;
        movedDist += Math.hypot(dx, dy);
        lastX = e.clientX;
        lastY = e.clientY;

        if (e.shiftKey && this.state.reliefOn) {
          // Shift+Drag moves 3D Relief light orb directly
          this.state.lightX = Math.max(0, Math.min(1, e.clientX / window.innerWidth));
          this.state.lightY = Math.max(0, Math.min(1, 1 - e.clientY / window.innerHeight));
          this.needsRender = true;
          return;
        }

        const scale = zoomToScale(this.state.log2Zoom);
        const h = Math.max(1, window.innerHeight);
        // Dragging canvas right moves camera center left (-dx)
        const dNormX = (-dx / h) * 2;
        const dNormY = (dy / h) * 2;
        this.state.cxBig = addOffsetFromScreen(this.state.cxBig, dNormX, scale.mant, scale.exp, this.state.bits);
        this.state.cyBig = addOffsetFromScreen(this.state.cyBig, dNormY, scale.mant, scale.exp, this.state.bits);
        this.onCameraOrFormulaChanged(true);
      } else {
        this._updateHoverOrbitAt(normX, normY, false);
      }
    });

    this.canvas.addEventListener('pointerup', (e) => {
      if (!dragging) return;
      dragging = false;
      if (movedDist < 4 && this.state.orbitWebOn) {
        // Click pins an orbit comparison node
        const { normX, normY } = this._clientToNorm(e.clientX, e.clientY);
        this._updateHoverOrbitAt(normX, normY, true, true);
      }
    });

    this.canvas.addEventListener('wheel', (e) => {
      e.preventDefault();
      const { normX, normY } = this._clientToNorm(e.clientX, e.clientY);
      const deltaLog2 = -e.deltaY * 0.0022;
      this.zoomAround(normX, normY, deltaLog2);
    }, { passive: false });

    this.canvas.addEventListener('dblclick', (e) => {
      const { normX, normY } = this._clientToNorm(e.clientX, e.clientY);
      this.zoomAround(normX, normY, 1.5);
    });
  }

  zoomAround(normX, normY, deltaLog2) {
    const oldScale = zoomToScale(this.state.log2Zoom);
    const newLog2 = Math.max(-4, this.state.log2Zoom + deltaLog2);
    this.state.log2Zoom = newLog2;
    this._ensurePrecision(newLog2);
    const newScale = zoomToScale(newLog2);

    // Preserve exact complex point under pointer:
    // newCenter = oldCenter + norm * (oldScale - newScale)
    this.state.cxBig = addOffsetFromScreen(this.state.cxBig, normX, oldScale.mant, oldScale.exp, this.state.bits);
    this.state.cxBig = addOffsetFromScreen(this.state.cxBig, -normX, newScale.mant, newScale.exp, this.state.bits);
    this.state.cyBig = addOffsetFromScreen(this.state.cyBig, normY, oldScale.mant, oldScale.exp, this.state.bits);
    this.state.cyBig = addOffsetFromScreen(this.state.cyBig, -normY, newScale.mant, newScale.exp, this.state.bits);

    this.onCameraOrFormulaChanged(true);
  }

  _updateHoverOrbitAt(normX, normY, forceCompute, pin = false) {
    const scale = zoomToScale(this.state.log2Zoom);
    const halfHeight = scale.mant * Math.pow(2, scale.exp);
    const cxNum = toNumber(this.state.cxBig, this.state.bits);
    const cyNum = toNumber(this.state.cyBig, this.state.bits);
    const px = cxNum + normX * halfHeight;
    const py = cyNum + normY * halfHeight;

    if (!this.state.juliaSeedLocked && !this.state.juliaMode) {
      this.state.portalSeedX = px;
      this.state.portalSeedY = py;
    }

    if (this.state.orbitWebOn || this.soundscape.running || forceCompute) {
      const orb = this.orbitWeb.computeOrbit({
        formula: this.state.formula,
        cr: px,
        ci: py,
        maxSteps: 160,
        juliaMode: this.state.juliaMode,
        jx: toNumber(this.state.jxBig, this.state.bits),
        jy: toNumber(this.state.jyBig, this.state.bits),
        phoenixP: this.state.phoenixP,
        customEval: this.state.customMode ? this.state.customEval : null,
        paramP: this.state.paramP,
      });
      this.hoverOrbit = orb;
      if (pin) {
        this.pinnedOrbits.push(orb);
        if (this.pinnedOrbits.length > 5) this.pinnedOrbits.shift();
      }
      if (this.soundscape.running) {
        this.soundscape.setOrbit(orb.points);
      }
      if (this.ui?.els?.teleOrbitInfo) {
        const per = orb.period ? `P-${orb.period}` : orb.escaped ? 'Esc' : 'Chaos';
        this.ui.els.teleOrbitInfo.textContent = `${per} · λ=${orb.lyapunov.toFixed(2)}`;
      }
    }
  }

  _buildRenderParams() {
    const s = this.state;
    const scale = zoomToScale(s.log2Zoom);
    const halfHeight = scale.mant * Math.pow(2, scale.exp);
    const cxNum = toNumber(s.cxBig, s.bits);
    const cyNum = toNumber(s.cyBig, s.bits);
    const jxNum = toNumber(s.jxBig, s.bits);
    const jyNum = toNumber(s.jyBig, s.bits);

    // Rescale center/ref to shared bits for difference
    const sharedBits = Math.max(s.bits, this.ref.bits);
    const cxR = rescale(s.cxBig, s.bits, sharedBits);
    const cyR = rescale(s.cyBig, s.bits, sharedBits);
    const rxR = rescale(this.ref.rxBig, this.ref.bits, sharedBits);
    const ryR = rescale(this.ref.ryBig, this.ref.bits, sharedBits);

    const refOffX = diffToFloatExp(cxR, rxR, sharedBits);
    const refOffY = diffToFloatExp(cyR, ryR, sharedBits);

    const exprA = s.customMode ? s.customGlsl : BUILTIN_GLSL_EXPR[s.formula] || 'cmul(z, z) + c';
    const exprB = MORPH_GLSL_TARGETS[s.morphTarget] || exprA;
    const usePerturb = !s.customMode && s.morphT <= 0.001 && this.ref.orbitLen > 0;

    const passA = {
      usePerturb,
      formula: s.formula,
      maxIter: s.maxIter,
      scaleMant: scale.mant,
      scaleExp: scale.exp,
      refOffX,
      refOffY,
      juliaMode: s.juliaMode,
      phoenixP: s.phoenixP,
      opticsMode: s.opticsMode,
      opticsParam: s.opticsParam,
      trapType: s.trapType,
      trapScale: s.trapScale,
      trapAngle: s.trapAngle,
      exprA,
      exprB,
      isConvergent: s.customMode && s.isConvergent,
      cxNum,
      cyNum,
      halfHeight,
      morphT: s.morphT,
      paramP: s.paramP,
      jxNum,
      jyNum,
      powerHint: s.customMode ? s.customPowerHint : FORMULA_META[s.formula]?.power || 2,
    };

    const passB = s.splitOn
      ? {
          ...passA,
          usePerturb: false,
          exprA: exprB,
          exprB,
          morphT: 0,
        }
      : null;

    let effPhase = s.palettePhase;
    if (s.audioColor && this.soundscape.running) {
      effPhase = (effPhase + this.soundscape.getAudioEnergy() * 0.25) % 1;
    }

    const compOpts = {
      palettePhase: effPhase,
      paletteFreq: s.paletteFreq,
      trapMix: s.trapMix,
      histEq: s.histEq,
      reliefOn: s.reliefOn,
      lightX: s.lightX,
      lightY: s.lightY,
      lightZ: s.lightZ,
      bumpStrength: s.bumpStrength,
      gloss: s.gloss,
      splitOn: s.splitOn,
      splitX: s.splitX,
      nebulaMode: s.nebulaMode,
      nebulaGain: s.nebulaGain,
    };

    return { passA, passB, compOpts, cxNum, cyNum, halfHeight, exprA };
  }

  _loop() {
    const now = performance.now();
    const dt = Math.min(0.1, (now - this.lastFrameTime) / 1000);
    this.lastFrameTime = now;

    // Palette color cycling
    if (this.state.paletteCycle) {
      this.state.palettePhase = (this.state.palettePhase + dt * 0.14) % 1;
      this.needsRender = true;
    }

    // Audio-reactive drift
    if (this.state.audioColor && this.soundscape.running) {
      this.needsRender = true;
    }

    // Keyframe flythrough
    if (this.state.flythroughPlaying) {
      this.state.flythroughT += dt;
      const sample = this.timeline.sampleAt(this.state.flythroughT);
      if (sample) {
        this.state.cxBig = sample.cxBig;
        this.state.cyBig = sample.cyBig;
        this.state.bits = sample.bits;
        this.state.log2Zoom = sample.log2Zoom;
        this.state.palettePhase = sample.palettePhase;
        this.state.morphT = sample.morphT;
        this.onCameraOrFormulaChanged(true);
        if (sample.done) {
          this.state.flythroughPlaying = false;
          this.ui.els.btnPlayFlythrough.textContent = 'Play';
        }
      }
    }

    // Autopilot Beauty-Seeker
    if (this.state.autoDive) {
      const target = this.beautySeeker;
      const scale = zoomToScale(this.state.log2Zoom);
      const aspect = this.engine.width / Math.max(1, this.engine.height);
      // Gently steer toward beauty target and exponentially zoom in
      const steer = dt * 2.4;
      this.state.cxBig = addOffsetFromScreen(
        this.state.cxBig,
        target.targetNx * 2 * aspect * steer,
        scale.mant,
        scale.exp,
        this.state.bits
      );
      this.state.cyBig = addOffsetFromScreen(
        this.state.cyBig,
        target.targetNy * 2 * steer,
        scale.mant,
        scale.exp,
        this.state.bits
      );
      this.state.log2Zoom += dt * this.state.diveSpeed;
      this.onCameraOrFormulaChanged(true);
    }

    const { passA, passB, compOpts, cxNum, cyNum, halfHeight, exprA } = this._buildRenderParams();

    if (this.needsRender) {
      this.engine.render(passA, passB, compOpts);
      this.needsRender = false;
    }

    // Telemetry + Beauty-Seeker downsampled analysis (~8 Hz)
    if (now - this.lastStatsTime > 125 && this.engine.hasFloatFBO) {
      this.lastStatsTime = now;
      const field = this.engine.readDownsampledField(passA);
      if (field) {
        const stats = computeFieldStats(field, 64, 64, this.state.maxIter);
        this.engine.uploadCdf(stats.cdfLut);
        drawHistogram(this.ui.els.histCanvas, stats.bins);
        this.ui.els.teleDimension.textContent = `D = ${stats.dimension.toFixed(2)}`;
        this.ui.els.teleInterior.textContent = `Interior: ${stats.interiorPct.toFixed(1)}%`;
        if (this.state.autoDive) {
          this.beautySeeker.pickTarget(field, 64, 64);
        }

        // GPU-guided self-healing anchor discovery for deep perturbation
        if (!this.state.customMode && this.state.morphT <= 0.001) {
          let bestIdx = -1;
          let bestDist = Infinity;
          let bestIter = -1;
          let foundInterior = false;
          for (let gy = 2; gy < 62; gy++) {
            for (let gx = 2; gx < 62; gx++) {
              const sm = field[(gy * 64 + gx) * 4];
              const dist = (gx - 31.5) * (gx - 31.5) + (gy - 31.5) * (gy - 31.5);
              if (sm < 0) {
                if (!foundInterior || dist < bestDist) {
                  foundInterior = true;
                  bestDist = dist;
                  bestIdx = gy * 64 + gx;
                  bestIter = this.state.maxIter;
                }
              } else if (!foundInterior && sm > bestIter) {
                bestIter = sm;
                bestIdx = gy * 64 + gx;
              }
            }
          }
          if (bestIdx >= 0) {
            const gx = bestIdx % 64;
            const gy = (bestIdx - gx) / 64;
            const aspect = this.engine.width / Math.max(1, this.engine.height);
            const scale = zoomToScale(this.state.log2Zoom);
            const normX = (((gx + 0.5) / 64) * 2 - 1) * aspect;
            const normY = ((gy + 0.5) / 64) * 2 - 1;
            const hx = addOffsetFromScreen(this.state.cxBig, normX, scale.mant, scale.exp, this.state.bits);
            const hy = addOffsetFromScreen(this.state.cyBig, normY, scale.mant, scale.exp, this.state.bits);
            this.gpuAnchorHint = { x: hx, y: hy, bits: this.state.bits, iter: bestIter, isInterior: foundInterior };

            const needBetterRef =
              (this.ref.escaped || this.ref.orbitLen < this.state.maxIter) &&
              (foundInterior || bestIter > this.ref.finalIter + 16);
            if (needBetterRef && !this.orbitInFlight && this.hintDispatchedForJob !== this.orbitJobId) {
              this.hintDispatchedForJob = this.orbitJobId;
              this.scheduleOrbitCompute(true);
            }
          }
        }

        if (this.state.histEq) {
          this.engine.render(passA, passB, compOpts);
        }
      }
    }

    // Live Julia Portal
    if (this.state.juliaPortalVisible) {
      this.juliaPortal.render({
        exprGlsl: exprA,
        isConvergent: this.state.customMode && this.state.isConvergent,
        seedX: this.state.portalSeedX,
        seedY: this.state.portalSeedY,
        paramP: this.state.paramP,
        maxIter: this.state.maxIter,
        palettePhase: compOpts.palettePhase,
        paletteFreq: compOpts.paletteFreq,
      });
      this.ui.els.juliaSeedReadout.textContent = `c = ${this.state.portalSeedX.toFixed(4)} ${this.state.portalSeedY < 0 ? '-' : '+'} ${Math.abs(this.state.portalSeedY).toFixed(4)}i`;
    }

    // Orbit Web Overlay
    if (this.state.orbitWebOn) {
      this.orbitWeb.setViewport({
        cxNum,
        cyNum,
        halfHeight,
        width: this.orbitCanvas.width,
        height: this.orbitCanvas.height,
      });
      this.orbitWeb.render({
        hoverOrbit: this.hoverOrbit,
        pinnedOrbits: this.pinnedOrbits,
        isDeepZoom: this.state.log2Zoom > 16,
      });
    }

    requestAnimationFrame(() => this._loop());
  }
}

window.abyssalApp = new AbyssalApp();
