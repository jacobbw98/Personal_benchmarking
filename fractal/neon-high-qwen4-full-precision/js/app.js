// Main Application Controller for the Infinite Zoom Fractal Observatory.

import {
  addFloatOffset,
  analyzeOrbit,
  bigIntToDecimal,
  fracBitsForZoom,
  fromFloat,
  rescaleBits,
  stringsToCoord,
  toFloat,
} from './bigint-math.js';
import { CUSTOM_FORMULA_PRESETS, compileFormulaToGLSL } from './formula-compiler.js';
import {
  EntropyHunter,
  FRACTAL_ATLAS,
  FractalAudio,
  JourneyManager,
  OrbitOverlay,
  TrapSketchpad,
} from './features.js';
import {
  FORMULA_LIST,
  FractalRenderer,
  JuliaPortalRenderer,
  PALETTES,
  SHADING_MODES,
  TRAP_MODES,
  WARP_MODES,
} from './renderer.js';

const $ = (id) => document.getElementById(id);

function cosineColorCSS(pal, t) {
  const ch = [0, 1, 2].map((i) => {
    const v = pal.a[i] + pal.b[i] * Math.cos(6.2831853 * (pal.c[i] * t + pal.d[i]));
    return Math.round(Math.max(0, Math.min(1, v)) * 255);
  });
  return `rgb(${ch[0]}, ${ch[1]}, ${ch[2]})`;
}

function paletteGradientCSS(pal) {
  const stops = [];
  for (let i = 0; i <= 8; i++) {
    const t = i / 8;
    stops.push(`${cosineColorCSS(pal, t)} ${(t * 100).toFixed(0)}%`);
  }
  return `linear-gradient(90deg, ${stops.join(', ')})`;
}

function formatMagnification(log2Zoom) {
  const log10 = log2Zoom * Math.LOG10E * Math.LN2;
  if (Math.abs(log10) < 4) {
    const mag = Math.pow(2, log2Zoom);
    return `${mag.toFixed(2)}×`;
  }
  const exp = Math.floor(log10);
  const mant = Math.pow(10, log10 - exp);
  return `${mant.toFixed(2)} × 10^${exp}`;
}

class FractalObservatoryApp {
  constructor() {
    this.glCanvas = $('glCanvas');
    this.overlayCanvas = $('overlayCanvas');
    this.juliaCanvas = $('juliaCanvas');

    this.state = {
      center: fromFloat(-0.5, 0.0, 96),
      log2Zoom: 0.0,
      formula: 'mandelbrot',
      power: 2.0,
      morphTarget: 'burning_ship',
      morphLambda: 0.0,
      morphAnimate: false,
      customExpr: 'z^3 - z + c',
      maxIter: 240,
      autoIter: true,
      bailout2: 256.0,
      precisionOverride: 'auto',

      juliaMode: false,
      juliaC: { re: -0.7269, im: 0.1889 },

      paletteIndex: 0,
      customPalette: structuredClone(PALETTES[0]),
      paletteOffset: 0.0,
      paletteScale: 1.0,
      cycleSpeed: 0.0,
      shadingMode: 0,
      interiorMode: 0,

      relief: 0.65,
      specular: 0.45,
      lightAzimuth: 0.8,
      lightElevation: 0.7,
      showLightOrb: true,

      splitEnabled: false,
      splitX: 0.5,
      splitShadingMode: 1,
      splitPaletteIndex: 3,
      splitRelief: 1.0,

      warpMode: 0,
      sphereYaw: 0.0,
      spherePitch: 0.0,
      kaleidoN: 6,
      drosteTwist: 0.0,

      trapMode: 0,
      customTrapPts: [
        [-0.7, -0.3],
        [0.0, 0.7],
        [0.7, -0.3],
        [-0.7, -0.3],
      ],
      stripeFreq: 6.0,

      showOrbit: false,
      autopilot: false,
      autopilotSpeed: 1.0,
    };

    this.portalState = {
      visible: true,
      locked: false,
      cRe: -0.5,
      cIm: 0.0,
      centerX: 0.0,
      centerY: 0.0,
      log2Zoom: 0.0,
    };

    this.dirtyCompute = true;
    this.dirtyDisplay = true;
    this.dirtyPortal = true;
    this.lastTierInfo = { tier: 'fp32', effectiveBits: 24, refLen: 0 };

    this.renderer = new FractalRenderer(this.glCanvas);
    this.portalRenderer = new JuliaPortalRenderer(this.juliaCanvas);
    this.overlay = new OrbitOverlay(this.overlayCanvas);
    this.audio = new FractalAudio();
    this.entropy = new EntropyHunter();
    this.journey = new JourneyManager();

    this.fpsFrames = 0;
    this.fpsLastMs = performance.now();
    this.fps = 60;
    this.lastFrameMs = performance.now();
    this.lastMouseComplex = { re: -0.5, im: 0.0 };

    this._initUI();
    this._bindCanvasEvents();
    this._bindShortcuts();
    this._loadHashIfPresent();
    this._resize();
    window.addEventListener('resize', () => this._resize());

    requestAnimationFrame((t) => this._frame(t));
  }

  _toast(msg) {
    const el = $('toast');
    el.textContent = msg;
    el.classList.remove('hidden');
    clearTimeout(this._toastTimer);
    this._toastTimer = setTimeout(() => el.classList.add('hidden'), 2400);
  }

  _resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.max(1, Math.floor(window.innerWidth * dpr));
    const h = Math.max(1, Math.floor(window.innerHeight * dpr));
    this.glCanvas.width = w;
    this.glCanvas.height = h;
    this.overlay.resize(window.innerWidth, window.innerHeight);

    const jRect = this.juliaCanvas.getBoundingClientRect();
    if (jRect.width > 0 && jRect.height > 0) {
      this.juliaCanvas.width = Math.round(jRect.width * dpr);
      this.juliaCanvas.height = Math.round(jRect.height * dpr);
    }

    this.dirtyCompute = true;
    this.dirtyDisplay = true;
    this.dirtyPortal = true;
  }

  _screenToComplexFloat(clientX, clientY) {
    const w = window.innerWidth;
    const h = window.innerHeight;
    const aspect = w / Math.max(1, h);
    const nx = (clientX / w * 2 - 1) * aspect;
    const ny = 1 - clientY / h * 2;
    const scale = 1.5 * Math.pow(2, -this.state.log2Zoom);
    const cf = toFloat(this.state.center);
    return { re: cf.re + nx * scale, im: cf.im + ny * scale };
  }

  _autoUpdateMaxIter() {
    if (!this.state.autoIter) return;
    const target = Math.min(3200, Math.round(200 + Math.max(0, this.state.log2Zoom) * 16));
    this.state.maxIter = target;
    $('iterSlider').value = String(target);
    $('iterVal').textContent = String(target);
  }

  _applyZoomAt(clientX, clientY, zoomDelta) {
    const prevLog2 = this.state.log2Zoom;
    const nextLog2 = Math.max(-2, Math.min(1000, prevLog2 + zoomDelta));
    const actualDelta = nextLog2 - prevLog2;
    if (Math.abs(actualDelta) < 1e-6) return;

    const w = window.innerWidth;
    const h = window.innerHeight;
    const aspect = w / Math.max(1, h);
    const nx = (clientX / w * 2 - 1) * aspect;
    const ny = 1 - clientY / h * 2;

    const bits = fracBitsForZoom(nextLog2);
    this.state.center = rescaleBits(this.state.center, bits);

    // Keep complex coordinate under cursor fixed:
    // deltaC = offset * (scaleOld - scaleNew) = offset * 1.5 * 2^(-prevLog2) * (1 - 2^(-actualDelta))
    const factor = 1.5 * (1 - Math.pow(2, -actualDelta));
    this.state.center = addFloatOffset(
      this.state.center,
      nx * factor,
      ny * factor,
      -prevLog2
    );
    this.state.log2Zoom = nextLog2;
    this._autoUpdateMaxIter();
    this.dirtyCompute = true;
  }

  _panByPixels(dx, dy) {
    const w = window.innerWidth;
    const h = window.innerHeight;
    const aspect = w / Math.max(1, h);
    const log2Scale = Math.log2(1.5) - this.state.log2Zoom;
    const normDx = (-dx / w) * 2 * aspect;
    const normDy = (dy / h) * 2;
    this.state.center = addFloatOffset(this.state.center, normDx, normDy, log2Scale);
    this.dirtyCompute = true;
  }

  _initUI() {
    // Tabs
    document.querySelectorAll('.tab').forEach((btn) => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('.tab').forEach((b) => b.classList.remove('active'));
        document.querySelectorAll('.panel').forEach((p) => p.classList.remove('active'));
        btn.classList.add('active');
        document.querySelector(`.panel[data-panel="${btn.dataset.tab}"]`).classList.add('active');
      });
    });

    // Formula buttons
    const fGrid = $('formulaGrid');
    const mSelect = $('morphTargetSelect');
    FORMULA_LIST.forEach((f) => {
      const b = document.createElement('button');
      b.className = 'f-btn' + (f.id === this.state.formula ? ' active' : '');
      b.textContent = f.name.split(' ')[0];
      b.title = `${f.name}: ${f.expr}`;
      b.dataset.fid = f.id;
      b.addEventListener('click', () => this._selectFormula(f.id));
      fGrid.appendChild(b);

      const opt = document.createElement('option');
      opt.value = f.id;
      opt.textContent = `→ ${f.name}`;
      if (f.id === this.state.morphTarget) opt.selected = true;
      mSelect.appendChild(opt);
    });

    // Power
    $('powerSlider').addEventListener('input', (e) => {
      this.state.power = parseFloat(e.target.value);
      $('powerVal').textContent = this.state.power.toFixed(2);
      if (this.state.formula !== 'multibrot') this._selectFormula('multibrot');
      this.dirtyCompute = true;
      this.dirtyPortal = true;
    });

    // Morphing
    mSelect.addEventListener('change', (e) => {
      this.state.morphTarget = e.target.value;
      this.dirtyCompute = true;
      this.dirtyPortal = true;
    });
    $('morphSlider').addEventListener('input', (e) => {
      this.state.morphLambda = parseFloat(e.target.value);
      $('morphVal').textContent = `${Math.round(this.state.morphLambda * 100)}%`;
      this.dirtyCompute = true;
      this.dirtyPortal = true;
    });
    $('morphAnimCheck').addEventListener('change', (e) => {
      this.state.morphAnimate = e.target.checked;
    });

    // Custom formula compiler
    const presetsEl = $('customPresets');
    CUSTOM_FORMULA_PRESETS.forEach((p) => {
      const chip = document.createElement('button');
      chip.className = 'chip';
      chip.textContent = p.expr;
      chip.addEventListener('click', () => {
        $('customExprInput').value = p.expr;
        this._compileCustom(true);
      });
      presetsEl.appendChild(chip);
    });
    $('btnCompileCustom').addEventListener('click', () => this._compileCustom(true));
    $('customExprInput').addEventListener('keydown', (e) => {
      if (e.key === 'Enter') this._compileCustom(true);
    });

    // Iterations & Precision
    $('autoIterCheck').addEventListener('change', (e) => {
      this.state.autoIter = e.target.checked;
      if (this.state.autoIter) {
        this._autoUpdateMaxIter();
        this.dirtyCompute = true;
      }
    });
    $('iterSlider').addEventListener('input', (e) => {
      this.state.autoIter = false;
      $('autoIterCheck').checked = false;
      this.state.maxIter = parseInt(e.target.value, 10);
      $('iterVal').textContent = String(this.state.maxIter);
      this.dirtyCompute = true;
    });
    $('precisionSelect').addEventListener('change', (e) => {
      this.state.precisionOverride = e.target.value;
      this.dirtyCompute = true;
    });

    // Palettes
    const palGrid = $('paletteGrid');
    const splitPalSel = $('splitPaletteSelect');
    PALETTES.forEach((p, idx) => {
      const sw = document.createElement('button');
      sw.className = 'swatch' + (idx === 0 ? ' active' : '');
      sw.dataset.idx = String(idx);
      sw.innerHTML = `<div class="swatch-bar" style="background:${paletteGradientCSS(p)}"></div><div class="swatch-name">${p.name}</div>`;
      sw.addEventListener('click', () => {
        this.state.paletteIndex = idx;
        this.state.customPalette = structuredClone(p);
        this._syncPaletteSliders();
        document.querySelectorAll('.swatch').forEach((s) => s.classList.remove('active'));
        sw.classList.add('active');
        this.dirtyDisplay = true;
        this.dirtyPortal = true;
      });
      palGrid.appendChild(sw);

      const opt = document.createElement('option');
      opt.value = String(idx);
      opt.textContent = p.name;
      if (idx === this.state.splitPaletteIndex) opt.selected = true;
      splitPalSel.appendChild(opt);
    });

    // Cosine-Gradient RGB Sliders
    const bindPalSlider = (id, key, ch) => {
      $(id).addEventListener('input', (e) => {
        this.state.customPalette[key][ch] = parseFloat(e.target.value);
        $('gradientPreview').style.background = paletteGradientCSS(this.state.customPalette);
        this.dirtyDisplay = true;
        this.dirtyPortal = true;
      });
    };
    ['R', 'G', 'B'].forEach((cName, ch) => {
      bindPalSlider(`palA${cName}`, 'a', ch);
      bindPalSlider(`palB${cName}`, 'b', ch);
      bindPalSlider(`palD${cName}`, 'd', ch);
    });
    $('btnResetCustomPal').addEventListener('click', () => {
      this.state.customPalette = structuredClone(PALETTES[this.state.paletteIndex]);
      this._syncPaletteSliders();
      this.dirtyDisplay = true;
    });
    this._syncPaletteSliders();

    $('palScaleSlider').addEventListener('input', (e) => {
      this.state.paletteScale = parseFloat(e.target.value);
      $('palScaleVal').textContent = this.state.paletteScale.toFixed(2);
      this.dirtyDisplay = true;
      this.dirtyPortal = true;
    });
    $('cycleSlider').addEventListener('input', (e) => {
      this.state.cycleSpeed = parseFloat(e.target.value);
      $('cycleVal').textContent = this.state.cycleSpeed.toFixed(2);
    });

    // Shading & 3D Lighting
    const shSel = $('shadingSelect');
    const splitShSel = $('splitShadingSelect');
    SHADING_MODES.forEach((m) => {
      const o1 = new Option(m.name, String(m.id));
      const o2 = new Option(m.name, String(m.id));
      shSel.add(o1);
      splitShSel.add(o2);
    });
    splitShSel.value = String(this.state.splitShadingMode);
    shSel.addEventListener('change', (e) => {
      this.state.shadingMode = parseInt(e.target.value, 10);
      this.dirtyDisplay = true;
      this.dirtyPortal = true;
    });
    $('interiorSelect').addEventListener('change', (e) => {
      this.state.interiorMode = parseInt(e.target.value, 10);
      this.dirtyDisplay = true;
      this.dirtyPortal = true;
    });

    $('reliefSlider').addEventListener('input', (e) => {
      this.state.relief = parseFloat(e.target.value);
      $('reliefVal').textContent = this.state.relief.toFixed(2);
      this.dirtyDisplay = true;
      this.dirtyPortal = true;
    });
    $('specSlider').addEventListener('input', (e) => {
      this.state.specular = parseFloat(e.target.value);
      $('specVal').textContent = this.state.specular.toFixed(2);
      this.dirtyDisplay = true;
      this.dirtyPortal = true;
    });
    const updateLightUI = () => {
      const azDeg = Math.round((this.state.lightAzimuth * 180) / Math.PI);
      const elDeg = Math.round((this.state.lightElevation * 180) / Math.PI);
      $('lightVal').textContent = `${azDeg}° / ${elDeg}°`;
      $('azSlider').value = String(this.state.lightAzimuth);
      $('elSlider').value = String(this.state.lightElevation);
      this.dirtyDisplay = true;
      this.dirtyPortal = true;
    };
    $('azSlider').addEventListener('input', (e) => {
      this.state.lightAzimuth = parseFloat(e.target.value);
      updateLightUI();
    });
    $('elSlider').addEventListener('input', (e) => {
      this.state.lightElevation = parseFloat(e.target.value);
      updateLightUI();
    });
    $('lightOrbCheck').addEventListener('change', (e) => {
      this.state.showLightOrb = e.target.checked;
    });

    // Split Curtain
    const syncSplit = (enabled) => {
      this.state.splitEnabled = enabled;
      $('splitCheck').checked = enabled;
      $('btnSplit').classList.toggle('active', enabled);
      this.dirtyDisplay = true;
    };
    $('splitCheck').addEventListener('change', (e) => syncSplit(e.target.checked));
    $('btnSplit').addEventListener('click', () => syncSplit(!this.state.splitEnabled));
    splitShSel.addEventListener('change', (e) => {
      this.state.splitShadingMode = parseInt(e.target.value, 10);
      this.dirtyDisplay = true;
    });
    splitPalSel.addEventListener('change', (e) => {
      this.state.splitPaletteIndex = parseInt(e.target.value, 10);
      this.dirtyDisplay = true;
    });

    // Novel FX: Orbit Cobweb
    const syncOrbit = (on) => {
      this.state.showOrbit = on;
      $('orbitCheck').checked = on;
      $('btnOrbit').classList.toggle('active', on);
      $('orbitBadge').classList.toggle('hidden', !on);
    };
    $('orbitCheck').addEventListener('change', (e) => syncOrbit(e.target.checked));
    $('btnOrbit').addEventListener('click', () => syncOrbit(!this.state.showOrbit));
    $('btnClearPinned').addEventListener('click', () => {
      this.overlay.pinnedOrbits = [];
    });

    // Novel FX: Audio
    const syncAudio = (on) => {
      if (on) {
        this.audio.start();
        this._toast('Fractal Sonification active — move pointer over boundaries');
      } else {
        this.audio.stop();
      }
      $('audioCheck').checked = on;
      $('btnAudio').classList.toggle('active', on);
    };
    $('audioCheck').addEventListener('change', (e) => syncAudio(e.target.checked));
    $('btnAudio').addEventListener('click', () => syncAudio(!this.audio.enabled));
    $('scaleSelect').addEventListener('change', (e) => this.audio.setScale(e.target.value));
    $('volSlider').addEventListener('input', (e) => this.audio.setVolume(parseFloat(e.target.value)));

    // Novel FX: Warps
    const wSel = $('warpSelect');
    WARP_MODES.forEach((w) => wSel.add(new Option(w.name, String(w.id))));
    wSel.addEventListener('change', (e) => {
      this.state.warpMode = parseInt(e.target.value, 10);
      this.dirtyCompute = true;
    });
    $('warpParamSlider').addEventListener('input', (e) => {
      const v = parseFloat(e.target.value);
      this.state.kaleidoN = v;
      this.state.drosteTwist = v - 6;
      $('warpParamVal').textContent = String(v);
      this.dirtyCompute = true;
    });

    // Novel FX: Orbit Traps + Sketchpad
    const tSel = $('trapSelect');
    TRAP_MODES.forEach((t) => tSel.add(new Option(t.name, String(t.id))));
    tSel.addEventListener('change', (e) => {
      this.state.trapMode = parseInt(e.target.value, 10);
      if (this.state.trapMode > 0 && this.state.shadingMode === 0) {
        this.state.shadingMode = 5;
        $('shadingSelect').value = '5';
        this.dirtyDisplay = true;
      }
      this.dirtyCompute = true;
      this.dirtyPortal = true;
    });
    this.sketchpad = new TrapSketchpad($('sketchCanvas'), (pts) => {
      this.state.customTrapPts = pts;
      if (pts.length >= 2) {
        this.state.trapMode = 6;
        $('trapSelect').value = '6';
        if (this.state.shadingMode === 0) {
          this.state.shadingMode = 5;
          $('shadingSelect').value = '5';
          this.dirtyDisplay = true;
        }
        this.dirtyCompute = true;
      }
    });
    $('btnClearSketch').addEventListener('click', () => this.sketchpad.clear());
    $('stripeSlider').addEventListener('input', (e) => {
      this.state.stripeFreq = parseFloat(e.target.value);
      $('stripeVal').textContent = this.state.stripeFreq.toFixed(1);
      this.dirtyCompute = true;
      this.dirtyPortal = true;
    });

    // Autopilot
    const syncAuto = (on) => {
      this.state.autopilot = on;
      $('autopilotCheck').checked = on;
      $('btnAutopilot').classList.toggle('active', on);
      if (on) {
        this.entropy.reset();
        this._toast('Entropy Hunter Autopilot engaged');
      }
    };
    $('autopilotCheck').addEventListener('change', (e) => syncAuto(e.target.checked));
    $('btnAutopilot').addEventListener('click', () => syncAuto(!this.state.autopilot));
    $('autoSpeedSlider').addEventListener('input', (e) => {
      this.state.autopilotSpeed = parseFloat(e.target.value);
      $('autoSpeedVal').textContent = `${this.state.autopilotSpeed.toFixed(1)}×`;
    });

    // Atlas
    const atlasEl = $('atlasList');
    FRACTAL_ATLAS.forEach((loc) => {
      const card = document.createElement('button');
      card.className = 'atlas-card';
      card.innerHTML = `<div class="atlas-name">${loc.name}</div><div class="atlas-sub">${loc.subtitle}</div>`;
      card.addEventListener('click', () => this._jumpToAtlas(loc));
      atlasEl.appendChild(card);
    });

    // Keyframe Choreography
    $('btnAddKf').addEventListener('click', () => {
      this.journey.captureKeyframe(this.state);
      this._renderKeyframes();
      this._toast('Captured keyframe stop');
    });
    $('btnPlayJourney').addEventListener('click', () => {
      if (this.journey.keyframes.length < 2) {
        this._toast('Capture at least 2 keyframe stops first');
        return;
      }
      const playing = this.journey.togglePlay();
      $('btnPlayJourney').textContent = playing ? 'Pause' : 'Play';
    });
    $('btnClearKf').addEventListener('click', () => {
      this.journey.clear();
      $('btnPlayJourney').textContent = 'Play';
      this._renderKeyframes();
    });

    // Share / Export
    $('btnCopyShare').addEventListener('click', async () => {
      const hash = this.journey.encodeShareHash(this.state);
      history.replaceState(null, '', hash);
      try {
        await navigator.clipboard.writeText(window.location.href);
        this._toast('Shareable deep-zoom URL copied');
      } catch {
        this._toast('URL hash updated in address bar');
      }
    });
    $('btnExportJson').addEventListener('click', () => {
      const json = this.journey.exportStateJSON(this.state);
      const blob = new Blob([json], { type: 'application/json' });
      this._downloadBlob(blob, 'fractal-observatory-state.json');
    });
    $('btnImportJson').addEventListener('click', () => $('jsonFileInput').click());
    $('jsonFileInput').addEventListener('change', async (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      try {
        const data = JSON.parse(await file.text());
        this._applyImportedState(data);
        this._toast('Loaded state JSON');
      } catch (err) {
        this._toast(`Invalid JSON: ${err.message}`);
      }
      e.target.value = '';
    });

    const doSnapshot = async () => {
      this._toast('Rendering 3840×2160 4K PNG...');
      const blob = await this.renderer.exportPNG(this.state, 3840, 2160);
      if (blob) {
        this._downloadBlob(blob, `fractal-10e${Math.round(this.state.log2Zoom * 0.30103)}.png`);
        this._toast('4K PNG exported');
      }
    };
    $('btnSnap').addEventListener('click', doSnapshot);
    $('btnExport4K').addEventListener('click', doSnapshot);

    // Top bar actions
    $('btnReset').addEventListener('click', () => this._resetView());
    $('btnHud').addEventListener('click', () => this._toggleHud());
    $('btnDrawerToggle').addEventListener('click', () => $('drawer').classList.toggle('collapsed'));

    // Julia Portal controls
    const syncJuliaBtn = () => {
      $('btnJulia').classList.toggle('active', this.portalState.visible);
      $('juliaPortal').classList.toggle('hidden', !this.portalState.visible);
    };
    $('btnJulia').addEventListener('click', () => {
      this.portalState.visible = !this.portalState.visible;
      syncJuliaBtn();
    });
    $('btnJuliaClose').addEventListener('click', () => {
      this.portalState.visible = false;
      syncJuliaBtn();
    });
    $('btnJuliaLock').addEventListener('click', () => {
      this.portalState.locked = !this.portalState.locked;
      $('btnJuliaLock').textContent = this.portalState.locked ? 'Locked' : 'Live';
      $('btnJuliaLock').classList.toggle('accent', this.portalState.locked);
    });
    $('btnJuliaStep').addEventListener('click', () => {
      this.state.juliaMode = !this.state.juliaMode;
      if (this.state.juliaMode) {
        this.state.juliaC = { re: this.portalState.cRe, im: this.portalState.cIm };
        this.state.center = fromFloat(0, 0, 96);
        this.state.log2Zoom = 0;
        $('btnJuliaStep').textContent = 'Exit Julia';
        this._toast(`Entered Julia Set for c = ${this.state.juliaC.re.toFixed(4)} + ${this.state.juliaC.im.toFixed(4)}i`);
      } else {
        this.state.center = fromFloat(-0.5, 0, 96);
        this.state.log2Zoom = 0;
        $('btnJuliaStep').textContent = 'Step In';
        this._toast('Returned to parameter plane');
      }
      this.dirtyCompute = true;
    });

    // Make Julia portal draggable by header
    this._bindJuliaPortalInteractions();
  }

  _bindJuliaPortalInteractions() {
    const portal = $('juliaPortal');
    const handle = $('juliaDragHandle');
    let dragWindow = false;
    let wx = 0, wy = 0, origLeft = 0, origTop = 0;

    handle.addEventListener('pointerdown', (e) => {
      if (e.target.tagName === 'BUTTON') return;
      dragWindow = true;
      handle.setPointerCapture(e.pointerId);
      const rect = portal.getBoundingClientRect();
      portal.style.left = `${rect.left}px`;
      portal.style.top = `${rect.top}px`;
      portal.style.bottom = 'auto';
      origLeft = rect.left;
      origTop = rect.top;
      wx = e.clientX;
      wy = e.clientY;
    });
    handle.addEventListener('pointermove', (e) => {
      if (!dragWindow) return;
      portal.style.left = `${Math.max(0, origLeft + e.clientX - wx)}px`;
      portal.style.top = `${Math.max(56, origTop + e.clientY - wy)}px`;
    });
    handle.addEventListener('pointerup', () => { dragWindow = false; });

    // Independent zoom/pan inside Julia canvas
    let panJulia = false;
    let jx = 0, jy = 0;
    this.juliaCanvas.addEventListener('pointerdown', (e) => {
      panJulia = true;
      this.juliaCanvas.setPointerCapture(e.pointerId);
      jx = e.clientX;
      jy = e.clientY;
    });
    this.juliaCanvas.addEventListener('pointermove', (e) => {
      if (!panJulia) return;
      const dx = e.clientX - jx;
      const dy = e.clientY - jy;
      jx = e.clientX;
      jy = e.clientY;
      const rect = this.juliaCanvas.getBoundingClientRect();
      const scale = 1.65 * Math.pow(2, -this.portalState.log2Zoom);
      this.portalState.centerX -= (dx / Math.max(1, rect.width)) * 2 * scale;
      this.portalState.centerY += (dy / Math.max(1, rect.height)) * 2 * scale;
      this.dirtyPortal = true;
    });
    this.juliaCanvas.addEventListener('pointerup', () => { panJulia = false; });
    this.juliaCanvas.addEventListener('wheel', (e) => {
      e.preventDefault();
      this.portalState.log2Zoom = Math.max(-1, Math.min(20, this.portalState.log2Zoom - e.deltaY * 0.002));
      this.dirtyPortal = true;
    }, { passive: false });
  }

  _bindCanvasEvents() {
    let mode = null; // 'pan' | 'split' | 'orb' | 'sphere'
    let lastX = 0;
    let lastY = 0;

    this.glCanvas.addEventListener('contextmenu', (e) => e.preventDefault());

    this.glCanvas.addEventListener('pointerdown', (e) => {
      const w = window.innerWidth;
      const h = window.innerHeight;

      if (e.shiftKey && this.state.showOrbit) {
        const c = this._screenToComplexFloat(e.clientX, e.clientY);
        const orb = analyzeOrbit(
          c.re, c.im, this.state.formula, this.state.power,
          Math.min(256, this.state.maxIter), this.state.juliaMode,
          this.state.juliaC.re, this.state.juliaC.im,
          this.state.morphTarget, this.state.morphLambda
        );
        this.overlay.pinnedOrbits.push(orb);
        if (this.audio.enabled) this.audio.triggerFromOrbit(orb, true);
        return;
      }

      // Check A/B split handle hit
      if (this.state.splitEnabled) {
        const sx = this.state.splitX * w;
        if (Math.abs(e.clientX - sx) < 22) {
          mode = 'split';
          this.glCanvas.setPointerCapture(e.pointerId);
          return;
        }
      }

      // Check 3D light orb hit
      if (this.state.showLightOrb && this.state.relief > 0.05) {
        const ox = w * 0.5 + Math.cos(this.state.lightAzimuth) * Math.cos(this.state.lightElevation) * (Math.min(w, h) * 0.34);
        const oy = h * 0.5 - Math.sin(this.state.lightAzimuth) * Math.cos(this.state.lightElevation) * (Math.min(w, h) * 0.34);
        if (Math.hypot(e.clientX - ox, e.clientY - oy) < 24) {
          mode = 'orb';
          this.glCanvas.setPointerCapture(e.pointerId);
          return;
        }
      }

      // Check Riemann sphere rotation
      if (this.state.warpMode === 1 && (e.altKey || e.button === 2)) {
        mode = 'sphere';
        lastX = e.clientX;
        lastY = e.clientY;
        this.glCanvas.setPointerCapture(e.pointerId);
        return;
      }

      mode = 'pan';
      lastX = e.clientX;
      lastY = e.clientY;
      this.glCanvas.setPointerCapture(e.pointerId);
    });

    this.glCanvas.addEventListener('pointermove', (e) => {
      const w = window.innerWidth;
      const h = window.innerHeight;

      if (mode === 'split') {
        this.state.splitX = Math.max(0.05, Math.min(0.95, e.clientX / Math.max(1, w)));
        this.dirtyDisplay = true;
        return;
      }

      if (mode === 'orb') {
        const dx = e.clientX - w * 0.5;
        const dy = h * 0.5 - e.clientY;
        const radius = Math.min(w, h) * 0.34;
        const dist = Math.min(radius, Math.hypot(dx, dy));
        this.state.lightAzimuth = Math.atan2(dy, dx);
        if (this.state.lightAzimuth < 0) this.state.lightAzimuth += Math.PI * 2;
        this.state.lightElevation = Math.max(0.15, Math.acos(Math.min(0.98, dist / radius)));
        $('azSlider').value = String(this.state.lightAzimuth);
        $('elSlider').value = String(this.state.lightElevation);
        const azDeg = Math.round((this.state.lightAzimuth * 180) / Math.PI);
        const elDeg = Math.round((this.state.lightElevation * 180) / Math.PI);
        $('lightVal').textContent = `${azDeg}° / ${elDeg}°`;
        this.dirtyDisplay = true;
        this.dirtyPortal = true;
        return;
      }

      if (mode === 'sphere') {
        const dx = e.clientX - lastX;
        const dy = e.clientY - lastY;
        lastX = e.clientX;
        lastY = e.clientY;
        this.state.sphereYaw += dx * 0.008;
        this.state.spherePitch = Math.max(-1.4, Math.min(1.4, this.state.spherePitch + dy * 0.008));
        this.dirtyCompute = true;
        return;
      }

      if (mode === 'pan') {
        const dx = e.clientX - lastX;
        const dy = e.clientY - lastY;
        lastX = e.clientX;
        lastY = e.clientY;
        this._panByPixels(dx, dy);
        return;
      }

      // Hover updates: Dual Julia Portal + Orbit Cobweb + Audio
      const c = this._screenToComplexFloat(e.clientX, e.clientY);
      this.lastMouseComplex = c;

      if (this.portalState.visible && !this.portalState.locked && !this.state.juliaMode) {
        this.portalState.cRe = c.re;
        this.portalState.cIm = c.im;
        $('juliaCoordLabel').textContent = `c = ${c.re.toFixed(5)} ${c.im >= 0 ? '+' : '-'} ${Math.abs(c.im).toFixed(5)}i`;
        this.dirtyPortal = true;
      }

      if (this.state.showOrbit || this.audio.enabled) {
        const orb = analyzeOrbit(
          c.re, c.im, this.state.formula, this.state.power,
          Math.min(256, this.state.maxIter), this.state.juliaMode,
          this.state.juliaC.re, this.state.juliaC.im,
          this.state.morphTarget, this.state.morphLambda
        );
        this.overlay.hoverOrbit = orb;
        if (this.state.showOrbit) {
          const pTxt = orb.period > 0 ? `Period-${orb.period}` : (orb.escaped ? `Esc(${orb.escapeIter})` : 'Chaotic');
          $('orbitBadgeText').textContent = `${pTxt} · λ: ${orb.lyapunov.toFixed(2)}`;
        }
        if (this.audio.enabled) {
          this.audio.triggerFromOrbit(orb);
        }
      }
    });

    const endDrag = () => { mode = null; };
    this.glCanvas.addEventListener('pointerup', endDrag);
    this.glCanvas.addEventListener('pointercancel', endDrag);

    this.glCanvas.addEventListener('wheel', (e) => {
      e.preventDefault();
      const delta = -e.deltaY * 0.0022;
      this._applyZoomAt(e.clientX, e.clientY, delta);
    }, { passive: false });

    this.glCanvas.addEventListener('dblclick', (e) => {
      this._applyZoomAt(e.clientX, e.clientY, e.shiftKey ? -1.5 : 1.5);
    });
  }

  _bindShortcuts() {
    window.addEventListener('keydown', (e) => {
      if (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT') return;
      if (e.key === 'h' || e.key === 'H') this._toggleHud();
      else if (e.key === ' ') {
        e.preventDefault();
        $('btnAutopilot').click();
      } else if (e.key === 'a' || e.key === 'A') $('btnAudio').click();
      else if (e.key === 'o' || e.key === 'O') $('btnOrbit').click();
      else if (e.key === 'b' || e.key === 'B') $('btnSplit').click();
      else if (e.key === 'j' || e.key === 'J') $('btnJulia').click();
      else if (e.key === 'p' || e.key === 'P') $('btnSnap').click();
      else if (e.key === 'r' || e.key === 'R') this._resetView();
    });
  }

  _toggleHud() {
    document.body.classList.toggle('hud-hidden');
    const hidden = document.body.classList.contains('hud-hidden');
    $('btnHud').textContent = hidden ? 'Show HUD' : 'Hide HUD';
    if (hidden) this._toast('HUD hidden — press H to restore');
  }

  _selectFormula(fid) {
    this.state.formula = fid;
    document.querySelectorAll('.f-btn').forEach((b) => b.classList.toggle('active', b.dataset.fid === fid));
    if (fid === 'custom') {
      this._compileCustom(false);
    }
    this.dirtyCompute = true;
    this.dirtyPortal = true;
  }

  _compileCustom(activate = true) {
    const expr = $('customExprInput').value;
    const res = compileFormulaToGLSL(expr);
    const status = $('compileStatus');
    if (!res.ok) {
      status.className = 'status-err';
      status.textContent = res.error;
      return false;
    }
    try {
      this.renderer.setCustomFormulaGLSL(res.glslExpr);
      this.portalRenderer.setCustomFormulaGLSL(res.glslExpr);
      this.state.customExpr = expr;
      status.className = 'status-ok';
      status.textContent = `Compiled: ${res.normalized}`;
      if (activate) this._selectFormula('custom');
      this.dirtyCompute = true;
      this.dirtyPortal = true;
      return true;
    } catch (err) {
      status.className = 'status-err';
      status.textContent = `GLSL error: ${err.message}`;
      return false;
    }
  }

  _syncPaletteSliders() {
    const p = this.state.customPalette;
    ['R', 'G', 'B'].forEach((cName, ch) => {
      $(`palA${cName}`).value = String(p.a[ch]);
      $(`palB${cName}`).value = String(p.b[ch]);
      $(`palD${cName}`).value = String(p.d[ch]);
    });
    $('gradientPreview').style.background = paletteGradientCSS(p);
  }

  _resetView() {
    this.state.autopilot = false;
    $('autopilotCheck').checked = false;
    $('btnAutopilot').classList.remove('active');
    this.state.juliaMode = false;
    $('btnJuliaStep').textContent = 'Step In';
    this.state.center = fromFloat(this.state.formula === 'mandelbrot' ? -0.5 : 0.0, 0.0, 96);
    this.state.log2Zoom = 0.0;
    this._autoUpdateMaxIter();
    this.dirtyCompute = true;
  }

  _jumpToAtlas(loc) {
    this.state.autopilot = false;
    $('autopilotCheck').checked = false;
    $('btnAutopilot').classList.remove('active');
    this.state.juliaMode = false;
    $('btnJuliaStep').textContent = 'Step In';

    const bits = fracBitsForZoom(loc.log2Zoom);
    this.state.center = stringsToCoord(loc.re, loc.im, bits);
    this.state.log2Zoom = loc.log2Zoom;
    this.state.formula = loc.formula;
    this.state.power = loc.power || 2;
    this.state.morphLambda = 0;
    this.state.maxIter = loc.maxIter;
    this.state.autoIter = false;
    $('autoIterCheck').checked = false;
    $('iterSlider').value = String(loc.maxIter);
    $('iterVal').textContent = String(loc.maxIter);
    $('morphSlider').value = '0';
    $('morphVal').textContent = '0%';

    if (loc.paletteIndex !== undefined) {
      this.state.paletteIndex = loc.paletteIndex;
      this.state.customPalette = structuredClone(PALETTES[loc.paletteIndex]);
      this._syncPaletteSliders();
      document.querySelectorAll('.swatch').forEach((s) => s.classList.toggle('active', Number(s.dataset.idx) === loc.paletteIndex));
    }
    if (loc.shadingMode !== undefined) {
      this.state.shadingMode = loc.shadingMode;
      $('shadingSelect').value = String(loc.shadingMode);
    }
    if (loc.relief !== undefined) {
      this.state.relief = loc.relief;
      $('reliefSlider').value = String(loc.relief);
      $('reliefVal').textContent = loc.relief.toFixed(2);
    }

    this._selectFormula(loc.formula);
    this.dirtyCompute = true;
    this.dirtyDisplay = true;
    this.dirtyPortal = true;
    this._toast(`Arrived at ${loc.name}`);
  }

  _renderKeyframes() {
    const list = $('kfList');
    list.innerHTML = '';
    $('kfCountVal').textContent = `${this.journey.keyframes.length} stops`;
    this.journey.keyframes.forEach((kf, idx) => {
      const item = document.createElement('div');
      item.className = 'kf-item';
      item.innerHTML = `<span>${kf.label}</span><button class="mini-btn">×</button>`;
      item.querySelector('button').addEventListener('click', () => {
        this.journey.removeKeyframe(idx);
        this._renderKeyframes();
      });
      list.appendChild(item);
    });
  }

  _applyImportedState(data) {
    const log2Zoom = Number(data.log2Zoom) || 0;
    const bits = fracBitsForZoom(log2Zoom);
    if (data.re && data.im) {
      this.state.center = stringsToCoord(data.re, data.im, bits);
    }
    this.state.log2Zoom = log2Zoom;
    if (data.formula) this._selectFormula(data.formula);
    if (data.power) this.state.power = data.power;
    if (data.paletteIndex !== undefined) {
      this.state.paletteIndex = data.paletteIndex;
      this.state.customPalette = structuredClone(PALETTES[data.paletteIndex] || PALETTES[0]);
      this._syncPaletteSliders();
    }
    if (data.shadingMode !== undefined) {
      this.state.shadingMode = data.shadingMode;
      $('shadingSelect').value = String(data.shadingMode);
    }
    if (data.relief !== undefined) this.state.relief = data.relief;
    if (data.maxIter) this.state.maxIter = data.maxIter;
    if (Array.isArray(data.keyframes)) {
      this.journey.keyframes = data.keyframes;
      this._renderKeyframes();
    }
    this.dirtyCompute = true;
    this.dirtyDisplay = true;
    this.dirtyPortal = true;
  }

  _loadHashIfPresent() {
    const decoded = this.journey.decodeShareHash(window.location.hash);
    if (!decoded) return;
    Object.assign(this.state, decoded);
    this.state.customPalette = structuredClone(PALETTES[this.state.paletteIndex] || PALETTES[0]);
    this._syncPaletteSliders();
    this._selectFormula(this.state.formula);
    $('shadingSelect').value = String(this.state.shadingMode);
    $('warpSelect').value = String(this.state.warpMode);
    $('trapSelect').value = String(this.state.trapMode);
    $('iterSlider').value = String(this.state.maxIter);
    $('iterVal').textContent = String(this.state.maxIter);
    this.dirtyCompute = true;
    this.dirtyDisplay = true;
  }

  _downloadBlob(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  _updateTelemetry() {
    $('zoomReadout').textContent = formatMagnification(this.state.log2Zoom);

    const { tier, effectiveBits } = this.lastTierInfo;
    const pill = $('tierReadout');
    pill.className = 'tier-pill' + (tier === 'df64' ? ' df64' : tier === 'perturb' ? ' perturb' : '');
    pill.textContent = tier === 'perturb' ? `PERTURB ${effectiveBits}-bit` : tier.toUpperCase();

    $('perfReadout').textContent = `${this.state.maxIter} · ${this.fps} fps`;

    const digits = Math.min(40, Math.max(6, Math.ceil(this.state.log2Zoom * 0.301) + 5));
    const reStr = bigIntToDecimal(this.state.center.re, this.state.center.bits, digits);
    const imStr = bigIntToDecimal(this.state.center.im, this.state.center.bits, digits);
    const sign = imStr.startsWith('-') ? '-' : '+';
    const imAbs = imStr.startsWith('-') ? imStr.slice(1) : imStr;
    $('coordReadout').textContent = `${reStr} ${sign} ${imAbs}i`;
  }

  _frame(nowMs) {
    const dt = Math.min(0.1, Math.max(0.001, (nowMs - this.lastFrameMs) / 1000));
    this.lastFrameMs = nowMs;

    this.fpsFrames++;
    if (nowMs - this.fpsLastMs >= 500) {
      this.fps = Math.round((this.fpsFrames * 1000) / (nowMs - this.fpsLastMs));
      this.fpsFrames = 0;
      this.fpsLastMs = nowMs;
      this._updateTelemetry();
    }

    // Continuous animations
    if (this.state.cycleSpeed > 0.001) {
      this.state.paletteOffset = (this.state.paletteOffset + this.state.cycleSpeed * dt * 0.35) % 100;
      this.dirtyDisplay = true;
      this.dirtyPortal = true;
    }

    if (this.state.morphAnimate) {
      this.state.morphLambda = 0.5 + 0.5 * Math.sin(nowMs * 0.0012);
      $('morphSlider').value = this.state.morphLambda.toFixed(2);
      $('morphVal').textContent = `${Math.round(this.state.morphLambda * 100)}%`;
      this.dirtyCompute = true;
      this.dirtyPortal = true;
    }

    if (this.state.autopilot) {
      const stepRes = this.entropy.step(this.state, this.renderer, dt);
      this.state.center = stepRes.center;
      this.state.log2Zoom = stepRes.log2Zoom;
      this.overlay.entropyTarget = stepRes.targetNorm;
      this._autoUpdateMaxIter();
      this.dirtyCompute = true;
    }

    if (this.journey.playing) {
      const jStep = this.journey.step(dt, this.state);
      if (jStep) {
        this.state.center = jStep.center;
        this.state.log2Zoom = jStep.log2Zoom;
        this.state.morphLambda = jStep.morphLambda;
        this.state.paletteOffset = jStep.paletteOffset;
        this.state.lightAzimuth = jStep.lightAzimuth;
        this.state.relief = jStep.relief;
        this.state.maxIter = jStep.maxIter;
        if (jStep.formula !== this.state.formula) this._selectFormula(jStep.formula);
        this.dirtyCompute = true;
        this.dirtyDisplay = true;
        if (jStep.done) $('btnPlayJourney').textContent = 'Play';
      }
    }

    if (this.dirtyCompute) {
      this.lastTierInfo = this.renderer.renderCompute(this.state);
      this.dirtyCompute = false;
      this.dirtyDisplay = true;
      this._updateTelemetry();
    }

    if (this.dirtyDisplay) {
      this.renderer.renderDisplay(this.state);
      this.dirtyDisplay = false;
    }

    if (this.dirtyPortal && this.portalState.visible) {
      this.portalRenderer.render(this.state, this.portalState);
      this.dirtyPortal = false;
    }

    this.overlay.render(this.state);
    requestAnimationFrame((t) => this._frame(t));
  }
}

window.addEventListener('DOMContentLoaded', () => {
  window.__observatory = new FractalObservatoryApp();
});
