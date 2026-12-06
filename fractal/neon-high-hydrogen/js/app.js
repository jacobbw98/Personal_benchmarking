(function (global) {
  'use strict';

  const FractalApp = (global.FractalApp = global.FractalApp || {});
  const BigFloat = FractalApp.BigFloat;
  const computeReferenceOrbit = FractalApp.computeReferenceOrbit;
  const Palettes = FractalApp.Palettes;
  const Formulas = FractalApp.Formulas;
  const FractalRenderer = FractalApp.FractalRenderer;
  const OrbitSynth = FractalApp.OrbitSynth;
  const Features = FractalApp.Features;

  const PALETTE_ALIAS = {
    gold: 'gold_obsidian',
    aurora: 'biolum',
    cosmic: 'twilight',
    crimson: 'crimson_ice',
    ember: 'inferno',
    ocean: 'biolum'
  };

  function clamp(v, min, max) {
    if (!Number.isFinite(v)) return min;
    return v < min ? min : v > max ? max : v;
  }

  function scaleBfFromZoom(zoomLog10, precBits) {
    const negZoom = -zoomLog10;
    const expInt = Math.floor(negZoom);
    const frac = negZoom - expInt;
    const mant = 1.5 * Math.pow(10, frac);
    const str = mant.toFixed(14) + 'e' + expInt;
    return BigFloat.fromString(str, precBits);
  }

  function formatZoomLabel(zoomLog10) {
    if (!Number.isFinite(zoomLog10)) return '1.00e+0×';
    if (zoomLog10 < 4 && zoomLog10 >= -1) {
      const z = Math.pow(10, zoomLog10);
      return z.toFixed(2) + '×';
    }
    const exp = Math.floor(zoomLog10);
    const mant = Math.pow(10, zoomLog10 - exp);
    const sign = exp >= 0 ? '+' : '';
    return mant.toFixed(2) + 'e' + sign + exp + '×';
  }

  function formatComplexShort(reBf, imBf) {
    const reStr = BigFloat.toString(reBf, 10);
    const imAbsBf = BigFloat.abs(imBf);
    const imStr = BigFloat.toString(imAbsBf, 10);
    const sign = imBf && imBf.m < 0n ? ' - ' : ' + ';
    return reStr + sign + imStr + 'i';
  }

  function getEl(id) {
    return document.getElementById(id);
  }

  function showToast(msg, durationMs) {
    const toast = getEl('toast');
    if (!toast) return;
    toast.textContent = msg;
    toast.classList.remove('hidden');
    clearTimeout(showToast._timer);
    showToast._timer = setTimeout(function () {
      toast.classList.add('hidden');
    }, durationMs || 2400);
  }

  document.addEventListener('DOMContentLoaded', function () {
    const stage = getEl('stage');
    const fractalCanvas = getEl('fractal-canvas');
    const nebulaCanvas = getEl('nebula-canvas');
    const orbitCanvas = getEl('orbit-canvas');
    const juliaCanvas = getEl('julia-canvas');
    const sunPadCanvas = getEl('sun-pad');
    const audioScopeCanvas = getEl('audio-scope');

    let mainRenderer = null;
    let juliaRenderer = null;
    let webglError = null;

    try {
      mainRenderer = new FractalRenderer(fractalCanvas);
    } catch (err) {
      webglError = err;
      showToast('WebGL2 initialization failed: ' + err.message, 5000);
    }

    try {
      juliaRenderer = new FractalRenderer(juliaCanvas);
    } catch (_err) {
      juliaRenderer = null;
    }

    const orbitOverlay = new Features.OrbitOverlay(orbitCanvas);
    const autopilot = new Features.ZoomAutopilot();
    const nebula = new Features.NebulabrotEngine(nebulaCanvas);
    const sequencer = new Features.CinemaSequencer();

    // Application state
    const state = {
      formulaId: 'mandelbrot',
      customExpr: 'z^2 + c',
      customGlsl: '',
      param: 0,
      morphFormulaId: 'burning_ship',
      morphAlpha: 0,
      morphAnimate: false,

      centerRe: BigFloat.fromString('-0.5', 80),
      centerIm: BigFloat.fromString('0', 80),
      zoomLog10: 0,
      precBits: 80,
      maxIter: 256,
      autoIter: true,
      bailout: 16,

      isJulia: false,
      juliaRe: BigFloat.fromString('-0.7', 80),
      juliaIm: BigFloat.fromString('0.27015', 80),

      paletteId: 'ultra',
      customStops: Palettes.getDefaultCustomStops(),
      cosineParams: Palettes.getDefaultCosineParams(),
      colorMode: 0,
      stripeAmt: 0,
      paletteScale: 1.0,
      cycleSpeed: 0.0,
      paletteOffset: 0.0,

      lightStrength: 0.0,
      lightAzimuth: 0.785398,
      lightElevation: 0.785398,
      lightGloss: 0.5,
      lightRelief: 1.0,
      lightAuto: false,

      trapType: 0,
      trapScale: 1.0,
      trapRotate: 0.0,
      trapBlend: 0.55,

      warpMode: 0,
      warpParam: 3.0,

      nebulaEnabled: false,
      nebulaOpacity: 0.75,
      nebulaBlend: 'screen',

      autopilot: false,
      juliaPortalOpen: false,
      orbitEnabled: false,
      orbitPinned: false,
      pinnedRe: -0.5,
      pinnedIm: 0.0,
      hoverRe: -0.7,
      hoverIm: 0.27015,
      portalRe: -0.7,
      portalIm: 0.27015,
      hasHover: false,

      hudHidden: false,
      drawerOpen: true,
      time: 0,
      needsRender: true,
      needsPaletteUpload: true
    };

    const refCache = {
      valid: false,
      formulaId: '',
      isJulia: false,
      juliaReStr: '',
      juliaImStr: '',
      maxIter: 0,
      precBits: 0,
      refRe: null,
      refIm: null,
      length: 0,
      escaped: false
    };

    // Cached DOM elements
    const dom = {
      hudFormula: getEl('hud-formula'),
      hudZoom: getEl('hud-zoom'),
      hudEngine: getEl('hud-engine'),
      hudPrec: getEl('hud-prec'),
      hudIter: getEl('hud-iter'),
      hudFps: getEl('hud-fps'),
      hudCoords: getEl('hud-coords'),

      juliaPortal: getEl('julia-portal'),
      juliaPortalHeader: getEl('julia-portal-header'),
      juliaCoords: getEl('julia-coords'),
      btnJuliaClose: getEl('btn-julia-close'),
      btnJuliaDive: getEl('btn-julia-dive'),

      btnAutopilot: getEl('btn-autopilot'),
      btnSurprise: getEl('btn-surprise'),
      btnJuliaPortal: getEl('btn-julia-portal'),
      btnOrbit: getEl('btn-orbit'),
      btnAudio: getEl('btn-audio'),
      btnNebula: getEl('btn-nebula'),
      btnScreenshot: getEl('btn-screenshot'),
      btnRecord: getEl('btn-record'),
      btnReset: getEl('btn-reset'),
      btnHideHud: getEl('btn-hide-hud'),
      btnShowHud: getEl('btn-show-hud'),
      btnDrawerToggle: getEl('btn-drawer-toggle'),
      inspectorDrawer: getEl('inspector-drawer'),

      presetGrid: getEl('preset-grid'),
      customExpr: getEl('custom-expr'),
      btnCompileCustom: getEl('btn-compile-custom'),
      customStatus: getEl('custom-status'),
      paramP: getEl('param-p'),
      valParamP: getEl('val-param-p'),
      maxIter: getEl('max-iter'),
      valMaxIter: getEl('val-max-iter'),
      autoIter: getEl('auto-iter'),
      morphFormula: getEl('morph-formula'),
      morphAlpha: getEl('morph-alpha'),
      valMorphAlpha: getEl('val-morph-alpha'),
      morphAnimate: getEl('morph-animate'),
      juliaMode: getEl('julia-mode'),
      juliaReInput: getEl('julia-re-input'),
      juliaImInput: getEl('julia-im-input'),
      btnApplyJulia: getEl('btn-apply-julia'),

      paletteGrid: getEl('palette-grid'),
      colorMode: getEl('color-mode'),
      stripeAmt: getEl('stripe-amt'),
      valStripeAmt: getEl('val-stripe-amt'),
      paletteScale: getEl('palette-scale'),
      cycleSpeed: getEl('cycle-speed'),
      customStopsPanel: getEl('custom-stops-panel'),
      cosinePanel: getEl('cosine-panel'),
      cosRD: getEl('cos-r-d'),
      cosGD: getEl('cos-g-d'),
      cosBD: getEl('cos-b-d'),
      cosFreq: getEl('cos-freq'),

      lightStrength: getEl('light-strength'),
      lightRelief: getEl('light-relief'),
      lightGloss: getEl('light-gloss'),
      lightAuto: getEl('light-auto'),
      trapType: getEl('trap-type'),
      trapScale: getEl('trap-scale'),
      trapRotate: getEl('trap-rotate'),
      trapBlend: getEl('trap-blend'),
      warpMode: getEl('warp-mode'),
      warpParam: getEl('warp-param'),
      nebulaOpacity: getEl('nebula-opacity'),
      nebulaBlend: getEl('nebula-blend'),
      btnNebulaReset: getEl('btn-nebula-reset'),
      nebulaSamples: getEl('nebula-samples'),
      audioScale: getEl('audio-scale'),
      audioVolume: getEl('audio-volume'),
      audioTempo: getEl('audio-tempo'),

      landmarksList: getEl('landmarks-list'),
      btnKfAdd: getEl('btn-kf-add'),
      btnKfPlay: getEl('btn-kf-play'),
      btnKfClear: getEl('btn-kf-clear'),
      tourDuration: getEl('tour-duration'),
      kfList: getEl('kf-list'),
      btnCopyUrl: getEl('btn-copy-url'),
      btnExport4k: getEl('btn-export-4k'),
      btnSelfTest: getEl('btn-self-test'),
      selfTestOutput: getEl('self-test-output')
    };

    const stopInputs = [0, 1, 2, 3, 4].map(function (idx) {
      return getEl('stop-' + idx);
    });

    // -------------------------------------------------------------------------
    // Precision & Viewport Geometry Helpers
    // -------------------------------------------------------------------------
    function syncPrecision() {
      const needed = Math.min(1400, Math.max(80, BigFloat.requiredBits(state.zoomLog10)));
      if (needed !== state.precBits) {
        state.precBits = needed;
        state.centerRe = BigFloat.normalize(state.centerRe.m, state.centerRe.e, needed);
        state.centerIm = BigFloat.normalize(state.centerIm.m, state.centerIm.e, needed);
        state.juliaRe = BigFloat.normalize(state.juliaRe.m, state.juliaRe.e, needed);
        state.juliaIm = BigFloat.normalize(state.juliaIm.m, state.juliaIm.e, needed);
      }
    }

    function viewHalfHeightBf() {
      return scaleBfFromZoom(state.zoomLog10, state.precBits);
    }

    function getStageDimensions() {
      const rect = stage.getBoundingClientRect();
      const w = Math.max(1, rect.width || global.innerWidth || 800);
      const h = Math.max(1, rect.height || global.innerHeight || 600);
      return { w, h, left: rect.left, top: rect.top };
    }

    function screenToNorm(clientX, clientY) {
      const d = getStageDimensions();
      const minDim = Math.max(1, Math.min(d.w, d.h));
      const nx = (clientX - d.left - 0.5 * d.w) / (0.5 * minDim);
      const ny = (0.5 * d.h - (clientY - d.top)) / (0.5 * minDim);
      return [nx, ny];
    }

    function effectiveViewHalfHeightFloat() {
      const d = getStageDimensions();
      const baseScale = BigFloat.toNumber(viewHalfHeightBf());
      return d.w < d.h ? baseScale * (d.h / d.w) : baseScale;
    }

    function screenToComplexFloat(clientX, clientY) {
      const [nx, ny] = screenToNorm(clientX, clientY);
      const scaleNum = BigFloat.toNumber(viewHalfHeightBf());
      const cRe = BigFloat.toNumber(state.centerRe);
      const cIm = BigFloat.toNumber(state.centerIm);
      return [cRe + nx * scaleNum, cIm + ny * scaleNum];
    }

    function invalidateNebula() {
      if (!state.nebulaEnabled) return;
      nebula.reset({
        centerRe: BigFloat.toNumber(state.centerRe),
        centerIm: BigFloat.toNumber(state.centerIm),
        viewHalfHeight: effectiveViewHalfHeightFloat(),
        formulaId: state.formulaId
      });
    }

    function applyAutoIterations() {
      if (!state.autoIter) return;
      const target = Math.round(clamp(220 + Math.max(0, state.zoomLog10) * 44, 180, 4000));
      if (target !== state.maxIter) {
        state.maxIter = target;
        if (dom.maxIter) dom.maxIter.value = String(target);
        if (dom.valMaxIter) dom.valMaxIter.textContent = String(target);
      }
    }

    // -------------------------------------------------------------------------
    // Palette Upload & Sun Pad Drawing
    // -------------------------------------------------------------------------
    function uploadPalette() {
      const texData = Palettes.buildPaletteTextureData(
        state.paletteId,
        state.customStops,
        state.cosineParams,
        1024
      );
      if (mainRenderer) mainRenderer.setPaletteTexture(texData);
      if (juliaRenderer) juliaRenderer.setPaletteTexture(texData);
      state.needsPaletteUpload = false;
    }

    function drawSunPad() {
      if (!sunPadCanvas) return;
      const ctx = sunPadCanvas.getContext('2d');
      const w = sunPadCanvas.width;
      const h = sunPadCanvas.height;
      const cx = w * 0.5;
      const cy = h * 0.5;
      const r = Math.min(cx, cy) - 10;

      ctx.clearRect(0, 0, w, h);

      ctx.strokeStyle = 'rgba(148, 163, 184, 0.22)';
      ctx.lineWidth = 1;
      [0.33, 0.66, 1.0].forEach(function (frac) {
        ctx.beginPath();
        ctx.arc(cx, cy, r * frac, 0, Math.PI * 2);
        ctx.stroke();
      });

      ctx.beginPath();
      ctx.moveTo(cx - r, cy);
      ctx.lineTo(cx + r, cy);
      ctx.moveTo(cx, cy - r);
      ctx.lineTo(cx, cy + r);
      ctx.stroke();

      const proj = Math.cos(clamp(state.lightElevation, 0.05, Math.PI * 0.5)) * r;
      const sx = cx + Math.cos(state.lightAzimuth) * proj;
      const sy = cy - Math.sin(state.lightAzimuth) * proj;

      ctx.strokeStyle = 'rgba(245, 158, 11, 0.5)';
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(sx, sy);
      ctx.stroke();

      const grad = ctx.createRadialGradient(sx, sy, 1, sx, sy, 12);
      grad.addColorStop(0, '#fff7cc');
      grad.addColorStop(0.45, '#f59e0b');
      grad.addColorStop(1, 'rgba(245, 158, 11, 0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(sx, sy, 12, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#fef08a';
      ctx.beginPath();
      ctx.arc(sx, sy, 4.2, 0, Math.PI * 2);
      ctx.fill();
    }

    function drawAudioScope() {
      if (!audioScopeCanvas) return;
      const ctx = audioScopeCanvas.getContext('2d');
      const w = audioScopeCanvas.width;
      const h = audioScopeCanvas.height;
      ctx.clearRect(0, 0, w, h);

      const enabled = OrbitSynth.isEnabled();
      ctx.strokeStyle = enabled ? '#38bdf8' : 'rgba(148, 163, 184, 0.35)';
      ctx.lineWidth = 1.4;
      ctx.beginPath();

      if (!enabled) {
        ctx.moveTo(0, h * 0.5);
        ctx.lineTo(w, h * 0.5);
        ctx.stroke();
        return;
      }

      if (!drawAudioScope._buf) {
        drawAudioScope._buf = new Uint8Array(128);
      }
      const buf = drawAudioScope._buf;
      OrbitSynth.getWaveformData(buf);
      for (let i = 0; i < buf.length; i++) {
        const x = (i / (buf.length - 1)) * w;
        const y = ((buf[i] - 128) / 128) * (h * 0.42) + h * 0.5;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
    }

    // -------------------------------------------------------------------------
    // Perturbation Reference Orbit & Render State Construction
    // -------------------------------------------------------------------------
    function ensurePerturbation() {
      syncPrecision();
      const preset = Formulas.getPreset(state.formulaId);
      const morphActive = state.morphAlpha > 0.0001;
      const canPerturb = Boolean(preset && preset.perturbation && !morphActive);
      const usePerturbation = canPerturb && state.zoomLog10 >= 5.5;

      const scaleBf = viewHalfHeightBf();
      const scaleNum = BigFloat.toNumber(scaleBf);
      const scaleScaled = BigFloat.toScaledFloat(scaleBf);

      if (!usePerturbation) {
        return {
          usePerturbation: false,
          scaleNum: scaleNum,
          scaleScaled: scaleScaled,
          refOffset: [0, 0],
          refOffsetScaled: [
            { mant: 0, exp: 0 },
            { mant: 0, exp: 0 }
          ]
        };
      }

      const jReStr = BigFloat.toString(state.juliaRe, 30);
      const jImStr = BigFloat.toString(state.juliaIm, 30);

      let needRecompute =
        !refCache.valid ||
        refCache.formulaId !== state.formulaId ||
        refCache.isJulia !== state.isJulia ||
        refCache.maxIter !== state.maxIter ||
        refCache.precBits < state.precBits ||
        (state.isJulia && (refCache.juliaReStr !== jReStr || refCache.juliaImStr !== jImStr));

      let offReBf = null;
      let offImBf = null;
      if (!needRecompute) {
        offReBf = BigFloat.sub(state.centerRe, refCache.refRe, state.precBits);
        offImBf = BigFloat.sub(state.centerIm, refCache.refIm, state.precBits);
        const maxDriftLog10 = -state.zoomLog10 - 0.125; // ~0.75 * viewHalfHeight
        const offReLog = BigFloat.log10(offReBf);
        const offImLog = BigFloat.log10(offImBf);
        if (offReLog > maxDriftLog10 || offImLog > maxDriftLog10) {
          needRecompute = true;
        }
      }

      if (needRecompute) {
        const orbit = computeReferenceOrbit({
          formulaId: state.formulaId,
          maxIter: state.maxIter,
          precBits: state.precBits,
          isJulia: state.isJulia,
          centerRe: state.centerRe,
          centerIm: state.centerIm,
          viewHalfHeight: scaleBf,
          juliaRe: state.juliaRe,
          juliaIm: state.juliaIm
        });

        if (mainRenderer) {
          mainRenderer.setReferenceOrbit(orbit.data, orbit.length);
        }

        refCache.valid = true;
        refCache.formulaId = state.formulaId;
        refCache.isJulia = state.isJulia;
        refCache.juliaReStr = jReStr;
        refCache.juliaImStr = jImStr;
        refCache.maxIter = state.maxIter;
        refCache.precBits = state.precBits;
        refCache.refRe = orbit.refRe;
        refCache.refIm = orbit.refIm;
        refCache.length = orbit.length;
        refCache.escaped = orbit.escaped;

        offReBf = BigFloat.sub(state.centerRe, refCache.refRe, state.precBits);
        offImBf = BigFloat.sub(state.centerIm, refCache.refIm, state.precBits);
      }

      return {
        usePerturbation: true,
        scaleNum: scaleNum,
        scaleScaled: scaleScaled,
        refOffset: [BigFloat.toNumber(offReBf), BigFloat.toNumber(offImBf)],
        refOffsetScaled: [
          BigFloat.toScaledFloat(offReBf),
          BigFloat.toScaledFloat(offImBf)
        ]
      };
    }

    function buildRenderState(perturbInfo) {
      return {
        formulaId: state.formulaId,
        morphFormulaId: state.morphFormulaId,
        morphAlpha: state.morphAlpha,
        customExpr: state.customExpr,
        customGlsl: state.customGlsl,
        usePerturbation: perturbInfo.usePerturbation,
        center: [BigFloat.toNumber(state.centerRe), BigFloat.toNumber(state.centerIm)],
        refOffset: perturbInfo.refOffset,
        refOffsetScaled: perturbInfo.refOffsetScaled,
        scale: perturbInfo.scaleNum,
        scaleScaled: perturbInfo.scaleScaled,
        zoom: Math.pow(10, clamp(state.zoomLog10, -10, 300)),
        maxIter: state.maxIter,
        bailout: state.bailout,
        isJulia: state.isJulia,
        juliaC: [BigFloat.toNumber(state.juliaRe), BigFloat.toNumber(state.juliaIm)],
        param: state.param,
        time: state.time,
        colorMode: state.colorMode,
        paletteOffset: state.paletteOffset,
        paletteScale: state.paletteScale,
        stripeAmt: state.stripeAmt,
        warpMode: state.warpMode,
        warpParam: state.warpParam,
        trapType: state.trapType,
        trapScale: state.trapScale,
        trapRotate: state.trapRotate,
        trapBlend: state.trapBlend,
        lightStrength: state.lightStrength,
        lightAzimuth: state.lightAzimuth,
        lightElevation: state.lightElevation,
        lightGloss: state.lightGloss,
        lightRelief: state.lightRelief
      };
    }

    // -------------------------------------------------------------------------
    // UI Sync & Population
    // -------------------------------------------------------------------------
    function populatePresets() {
      const presets = Formulas.getPresetList();
      dom.presetGrid.innerHTML = '';
      dom.morphFormula.innerHTML = '';

      presets.forEach(function (p) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'preset-btn' + (p.id === state.formulaId ? ' active' : '');
        btn.dataset.formulaId = p.id;
        btn.innerHTML =
          '<span class="preset-name"></span><span class="preset-formula"></span>';
        btn.querySelector('.preset-name').textContent = p.name;
        btn.querySelector('.preset-formula').textContent = p.formula;
        btn.addEventListener('click', function () {
          selectFormula(p.id, true);
        });
        dom.presetGrid.appendChild(btn);

        if (p.id !== 'custom') {
          const opt = document.createElement('option');
          opt.value = p.id;
          opt.textContent = p.name;
          dom.morphFormula.appendChild(opt);
        }
      });
      dom.morphFormula.value = state.morphFormulaId;
    }

    function populatePalettes() {
      const list = Palettes.getPaletteList();
      dom.paletteGrid.innerHTML = '';

      function makePaletteButton(id, name, stops) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'palette-btn' + (id === state.paletteId ? ' active' : '');
        btn.dataset.paletteId = id;

        const swatch = document.createElement('div');
        swatch.className = 'palette-swatch';
        swatch.style.background = 'linear-gradient(90deg, ' + stops.join(', ') + ')';

        const label = document.createElement('span');
        label.textContent = name;

        btn.appendChild(swatch);
        btn.appendChild(label);
        btn.addEventListener('click', function () {
          setPalette(id);
        });
        dom.paletteGrid.appendChild(btn);
      }

      list.forEach(function (pal) {
        makePaletteButton(pal.id, pal.name, pal.previewStops);
      });
      makePaletteButton('custom', 'Custom 5-Stop', state.customStops);
      makePaletteButton('cosine', 'Cosine Wave', [
        '#38bdf8',
        '#a855f7',
        '#f43f5e',
        '#f59e0b',
        '#22d3ee'
      ]);
    }

    function populateAudioScales() {
      const scales = OrbitSynth.getScaleList();
      dom.audioScale.innerHTML = '';
      scales.forEach(function (sc) {
        const opt = document.createElement('option');
        opt.value = sc.id;
        opt.textContent = sc.name;
        dom.audioScale.appendChild(opt);
      });
      dom.audioScale.value = 'pentatonic';
    }

    function populateLandmarks() {
      dom.landmarksList.innerHTML = '';
      Features.LANDMARKS.forEach(function (lm) {
        const card = document.createElement('button');
        card.type = 'button';
        card.className = 'landmark-card';
        card.innerHTML =
          '<div class="landmark-head"><span class="landmark-title"></span><span class="landmark-zoom"></span></div><div class="landmark-desc"></div>';
        card.querySelector('.landmark-title').textContent = lm.name;
        card.querySelector('.landmark-zoom').textContent = formatZoomLabel(lm.zoomLog10);
        card.querySelector('.landmark-desc').textContent = lm.description;
        card.addEventListener('click', function () {
          jumpToLandmark(lm);
        });
        dom.landmarksList.appendChild(card);
      });
    }

    function renderKeyframeList() {
      const kfs = sequencer.getKeyframes();
      dom.kfList.innerHTML = '';
      if (kfs.length === 0) {
        const empty = document.createElement('div');
        empty.className = 'kf-meta';
        empty.textContent = 'No keyframes yet. Move around and click + Add Keyframe.';
        dom.kfList.appendChild(empty);
        return;
      }
      kfs.forEach(function (kf, idx) {
        const item = document.createElement('div');
        item.className = 'kf-item';
        const meta = document.createElement('span');
        meta.className = 'kf-meta mono';
        meta.textContent =
          '#' + (idx + 1) + ' · ' + formatZoomLabel(kf.zoomLog10) + ' · Re ' + kf.centerRe.slice(0, 12);
        const del = document.createElement('button');
        del.type = 'button';
        del.className = 'btn btn-danger kf-remove';
        del.textContent = '✕';
        del.addEventListener('click', function () {
          sequencer.removeKeyframe(idx);
          renderKeyframeList();
        });
        item.appendChild(meta);
        item.appendChild(del);
        dom.kfList.appendChild(item);
      });
    }

    function syncActiveButtons() {
      const presetBtns = dom.presetGrid.querySelectorAll('.preset-btn');
      presetBtns.forEach(function (b) {
        b.classList.toggle('active', b.dataset.formulaId === state.formulaId);
      });

      const palBtns = dom.paletteGrid.querySelectorAll('.palette-btn');
      palBtns.forEach(function (b) {
        b.classList.toggle('active', b.dataset.paletteId === state.paletteId);
      });

      dom.btnAutopilot.classList.toggle('active', state.autopilot);
      dom.btnJuliaPortal.classList.toggle('active', state.juliaPortalOpen);
      dom.btnOrbit.classList.toggle('active', state.orbitEnabled);
      dom.btnAudio.classList.toggle('active', OrbitSynth.isEnabled());
      dom.btnNebula.classList.toggle('active', state.nebulaEnabled);
      dom.btnDrawerToggle.classList.toggle('active', state.drawerOpen);

      dom.inspectorDrawer.classList.toggle('collapsed', !state.drawerOpen);
      dom.juliaPortal.classList.toggle('hidden', !state.juliaPortalOpen);
      nebulaCanvas.style.opacity = state.nebulaEnabled ? String(state.nebulaOpacity) : '0';

      if (dom.customStopsPanel) {
        dom.customStopsPanel.style.opacity = state.paletteId === 'custom' ? '1' : '0.65';
      }
      if (dom.cosinePanel) {
        dom.cosinePanel.style.opacity = state.paletteId === 'cosine' ? '1' : '0.65';
      }
    }

    function syncInputsFromState() {
      dom.paramP.value = String(state.param);
      dom.valParamP.textContent = state.param.toFixed(2);
      dom.maxIter.value = String(state.maxIter);
      dom.valMaxIter.textContent = String(state.maxIter);
      dom.autoIter.checked = state.autoIter;
      dom.morphFormula.value = state.morphFormulaId;
      dom.morphAlpha.value = String(state.morphAlpha);
      dom.valMorphAlpha.textContent = state.morphAlpha.toFixed(2);
      dom.morphAnimate.checked = state.morphAnimate;
      dom.juliaMode.checked = state.isJulia;
      dom.juliaReInput.value = BigFloat.toString(state.juliaRe, 12);
      dom.juliaImInput.value = BigFloat.toString(state.juliaIm, 12);
      dom.customExpr.value = state.customExpr;

      dom.colorMode.value = String(state.colorMode);
      dom.stripeAmt.value = String(state.stripeAmt);
      dom.valStripeAmt.textContent = state.stripeAmt.toFixed(2);
      dom.paletteScale.value = String(state.paletteScale);
      dom.cycleSpeed.value = String(state.cycleSpeed);

      dom.lightStrength.value = String(state.lightStrength);
      dom.lightRelief.value = String(state.lightRelief);
      dom.lightGloss.value = String(state.lightGloss);
      dom.lightAuto.checked = state.lightAuto;

      dom.trapType.value = String(state.trapType);
      dom.trapScale.value = String(state.trapScale);
      dom.trapRotate.value = String(state.trapRotate);
      dom.trapBlend.value = String(state.trapBlend);

      dom.warpMode.value = String(state.warpMode);
      dom.warpParam.value = String(state.warpParam);

      dom.nebulaOpacity.value = String(state.nebulaOpacity);
      dom.nebulaBlend.value = state.nebulaBlend;

      drawSunPad();
      syncActiveButtons();
    }

    function updateHud(usePerturbation, fps) {
      const preset = Formulas.getPreset(state.formulaId);
      const label = preset ? preset.name : state.formulaId;
      dom.hudFormula.textContent = state.isJulia ? label + ' · Julia' : label;
      dom.hudZoom.textContent = formatZoomLabel(state.zoomLog10);
      dom.hudEngine.textContent = usePerturbation ? 'Perturbation ∞' : 'GPU Direct';
      dom.hudEngine.className = 'badge ' + (usePerturbation ? 'badge-cyan' : 'badge-gold');
      dom.hudPrec.textContent = state.precBits + '-bit';
      dom.hudIter.textContent = String(state.maxIter);
      if (fps !== undefined) {
        dom.hudFps.textContent = String(Math.round(fps));
      }
      dom.hudCoords.textContent = formatComplexShort(state.centerRe, state.centerIm);
      if (state.nebulaEnabled) {
        dom.nebulaSamples.textContent = nebula.totalSamples.toLocaleString();
      }
    }

    // -------------------------------------------------------------------------
    // Core Actions
    // -------------------------------------------------------------------------
    function setPalette(paletteId) {
      const resolved = PALETTE_ALIAS[paletteId] || paletteId;
      state.paletteId = resolved;
      state.needsPaletteUpload = true;
      state.needsRender = true;
      syncActiveButtons();
    }

    function selectFormula(formulaId, resetView) {
      const preset = Formulas.getPreset(formulaId);
      if (!preset) return;
      state.formulaId = formulaId;
      refCache.valid = false;

      if (formulaId === 'custom') {
        compileAndApplyCustom(dom.customExpr.value, false);
      }

      if (resetView) {
        state.zoomLog10 = Math.log10(Math.max(0.1, preset.defaultZoom || 1));
        syncPrecision();
        const c = preset.defaultCenter || [-0.5, 0];
        state.centerRe = BigFloat.fromNumber(c[0], state.precBits);
        state.centerIm = BigFloat.fromNumber(c[1], state.precBits);
        state.param = preset.defaultParam !== undefined ? preset.defaultParam : 0;
        state.bailout = preset.defaultBailout || 16;
        state.isJulia = false;
        if (state.autoIter) {
          state.maxIter = 256;
        }
      }
      syncInputsFromState();
      invalidateNebula();
      state.needsRender = true;
    }

    function compileAndApplyCustom(exprStr, switchToCustom) {
      const res = Formulas.compileFormula(exprStr);
      if (!res.ok) {
        dom.customStatus.textContent = res.error;
        dom.customStatus.className = 'status-msg err';
        return false;
      }
      state.customExpr = exprStr.trim();
      state.customGlsl = res.glsl;
      if (switchToCustom) {
        state.formulaId = 'custom';
      }
      dom.customStatus.textContent = 'Compiled cleanly to WebGL2';
      dom.customStatus.className = 'status-msg ok';
      refCache.valid = false;
      syncActiveButtons();
      state.needsRender = true;
      return true;
    }

    function jumpToLandmark(lm) {
      if (!lm) return;
      state.autopilot = false;
      sequencer.stop();

      state.formulaId = lm.formulaId || 'mandelbrot';
      state.zoomLog10 = Number.isFinite(lm.zoomLog10) ? lm.zoomLog10 : 0;
      syncPrecision();
      state.centerRe = BigFloat.fromString(lm.re, state.precBits);
      state.centerIm = BigFloat.fromString(lm.im, state.precBits);
      state.isJulia = false;
      state.morphAlpha = 0;
      state.morphAnimate = false;

      const preset = Formulas.getPreset(state.formulaId);
      state.param = preset ? preset.defaultParam : 0;
      state.maxIter = lm.maxIter || 400;
      if (lm.paletteId) {
        setPalette(lm.paletteId);
      }
      refCache.valid = false;
      syncInputsFromState();
      invalidateNebula();
      state.needsRender = true;
      showToast('Teleported to ' + lm.name + ' (' + formatZoomLabel(state.zoomLog10) + ')');
    }

    function resetView() {
      state.autopilot = false;
      sequencer.stop();
      state.morphAlpha = 0;
      state.morphAnimate = false;
      state.warpMode = 0;
      selectFormula(state.formulaId, true);
      showToast('View reset');
    }

    function toggleHud(force) {
      state.hudHidden = typeof force === 'boolean' ? force : !state.hudHidden;
      document.body.classList.toggle('hud-hidden', state.hudHidden);
      dom.btnShowHud.classList.toggle('hidden', !state.hudHidden);
    }

    function toggleJuliaPortal(force) {
      state.juliaPortalOpen = typeof force === 'boolean' ? force : !state.juliaPortalOpen;
      if (state.juliaPortalOpen) {
        state.portalRe = state.isJulia ? BigFloat.toNumber(state.juliaRe) : state.hoverRe;
        state.portalIm = state.isJulia ? BigFloat.toNumber(state.juliaIm) : state.hoverIm;
        renderJuliaPortal();
      }
      syncActiveButtons();
    }

    function toggleOrbit(force) {
      state.orbitEnabled = typeof force === 'boolean' ? force : !state.orbitEnabled;
      if (!state.orbitEnabled) {
        const ctx = orbitCanvas.getContext('2d');
        if (ctx) ctx.clearRect(0, 0, orbitCanvas.width, orbitCanvas.height);
      }
      syncActiveButtons();
      state.needsRender = true;
    }

    function toggleAudio(force) {
      const target = typeof force === 'boolean' ? force : !OrbitSynth.isEnabled();
      if (target) {
        const ok = OrbitSynth.enable();
        if (!ok) {
          showToast('Web Audio unavailable in this browser context');
        } else {
          updateOrbitAndAudio(true);
          showToast('Orbit Sonification enabled');
        }
      } else {
        OrbitSynth.disable();
      }
      syncActiveButtons();
    }

    function toggleNebula(force) {
      state.nebulaEnabled = typeof force === 'boolean' ? force : !state.nebulaEnabled;
      if (state.nebulaEnabled) {
        invalidateNebula();
      }
      syncActiveButtons();
    }

    function toggleAutopilot(force) {
      state.autopilot = typeof force === 'boolean' ? force : !state.autopilot;
      if (state.autopilot) {
        sequencer.stop();
      }
      syncActiveButtons();
    }

    // -------------------------------------------------------------------------
    // Julia Portal Renderer & Orbit / Audio Updater
    // -------------------------------------------------------------------------
    function renderJuliaPortal() {
      if (!juliaRenderer || !state.juliaPortalOpen) return;
      if (state.needsPaletteUpload) {
        uploadPalette();
      }
      const cRe = state.portalRe;
      const cIm = state.portalIm;
      if (dom.juliaCoords) {
        const sign = cIm < 0 ? ' - ' : ' + ';
        dom.juliaCoords.textContent =
          'c = ' + cRe.toFixed(5) + sign + Math.abs(cIm).toFixed(5) + 'i';
      }
      juliaRenderer.render({
        formulaId: state.formulaId,
        morphFormulaId: state.morphFormulaId,
        morphAlpha: state.morphAlpha,
        customExpr: state.customExpr,
        customGlsl: state.customGlsl,
        usePerturbation: false,
        center: [0, 0],
        scale: 1.55,
        maxIter: Math.min(state.maxIter, 240),
        bailout: state.bailout,
        isJulia: true,
        juliaC: [cRe, cIm],
        param: state.param,
        time: state.time,
        colorMode: state.colorMode,
        paletteOffset: state.paletteOffset,
        paletteScale: state.paletteScale,
        stripeAmt: state.stripeAmt,
        trapType: state.trapType,
        trapScale: state.trapScale,
        trapRotate: state.trapRotate,
        trapBlend: state.trapBlend,
        lightStrength: state.lightStrength,
        lightAzimuth: state.lightAzimuth,
        lightElevation: state.lightElevation,
        lightGloss: state.lightGloss,
        lightRelief: state.lightRelief
      });
    }

    function updateOrbitAndAudio(forceAudio) {
      const wantOrbit = state.orbitEnabled;
      const wantAudio = OrbitSynth.isEnabled() || forceAudio;
      if (!wantOrbit && !wantAudio) return;

      const sampleRe = state.orbitPinned
        ? state.pinnedRe
        : state.hasHover
        ? state.hoverRe
        : BigFloat.toNumber(state.centerRe);
      const sampleIm = state.orbitPinned
        ? state.pinnedIm
        : state.hasHover
        ? state.hoverIm
        : BigFloat.toNumber(state.centerIm);

      const zr = state.isJulia ? sampleRe : 0;
      const zi = state.isJulia ? sampleIm : 0;
      const cr = state.isJulia ? BigFloat.toNumber(state.juliaRe) : sampleRe;
      const ci = state.isJulia ? BigFloat.toNumber(state.juliaIm) : sampleIm;
      const d = getStageDimensions();

      const res = orbitOverlay.traceAndDraw({
        formulaId: state.formulaId,
        customExpr: state.customExpr,
        morphFormulaId: state.morphFormulaId,
        morphAlpha: state.morphAlpha,
        param: state.param,
        time: state.time,
        zr: zr,
        zi: zi,
        cr: cr,
        ci: ci,
        maxSteps: 96,
        drawOverlay: wantOrbit,
        viewCenterRe: BigFloat.toNumber(state.centerRe),
        viewCenterIm: BigFloat.toNumber(state.centerIm),
        viewHalfHeight: effectiveViewHalfHeightFloat(),
        canvasWidth: d.w,
        canvasHeight: d.h
      });

      if (OrbitSynth.isEnabled()) {
        OrbitSynth.updateOrbit(res.points, res.period, res.escaped, res.lyapunov);
      }
    }

    // -------------------------------------------------------------------------
    // URL Hash State Persistence
    // -------------------------------------------------------------------------
    function exportPlainState() {
      return {
        centerRe: BigFloat.toString(state.centerRe, 80),
        centerIm: BigFloat.toString(state.centerIm, 80),
        zoomLog10: Number(state.zoomLog10.toFixed(5)),
        formulaId: state.formulaId,
        customExpr: state.formulaId === 'custom' ? state.customExpr : '',
        morphFormulaId: state.morphAlpha > 0.0001 ? state.morphFormulaId : '',
        morphAlpha: state.morphAlpha,
        paletteId: state.paletteId,
        colorMode: state.colorMode,
        warpMode: state.warpMode,
        trapType: state.trapType,
        lightStrength: state.lightStrength,
        isJulia: state.isJulia,
        juliaRe: BigFloat.toString(state.juliaRe, 30),
        juliaIm: BigFloat.toString(state.juliaIm, 30),
        param: state.param
      };
    }

    function applyDecodedHash(decoded) {
      if (!decoded) return;
      if (decoded.zoomLog10 !== undefined) {
        state.zoomLog10 = clamp(decoded.zoomLog10, -2, 350);
      }
      syncPrecision();
      if (decoded.centerRe !== undefined) {
        state.centerRe = BigFloat.fromString(decoded.centerRe, state.precBits);
      }
      if (decoded.centerIm !== undefined) {
        state.centerIm = BigFloat.fromString(decoded.centerIm, state.precBits);
      }
      if (decoded.formulaId && Formulas.getPreset(decoded.formulaId)) {
        state.formulaId = decoded.formulaId;
      }
      if (decoded.customExpr) {
        compileAndApplyCustom(decoded.customExpr, state.formulaId === 'custom');
      }
      if (decoded.morphFormulaId) state.morphFormulaId = decoded.morphFormulaId;
      if (decoded.morphAlpha !== undefined) state.morphAlpha = clamp(decoded.morphAlpha, 0, 1);
      if (decoded.paletteId) setPalette(decoded.paletteId);
      if (decoded.colorMode !== undefined) state.colorMode = clamp(Number(decoded.colorMode) || 0, 0, 4);
      if (decoded.warpMode !== undefined) state.warpMode = clamp(Number(decoded.warpMode) || 0, 0, 4);
      if (decoded.trapType !== undefined) state.trapType = clamp(Number(decoded.trapType) || 0, 0, 5);
      if (decoded.lightStrength !== undefined) state.lightStrength = clamp(decoded.lightStrength, 0, 1);
      if (decoded.isJulia !== undefined) state.isJulia = Boolean(decoded.isJulia);
      if (decoded.juliaRe !== undefined) state.juliaRe = BigFloat.fromString(decoded.juliaRe, state.precBits);
      if (decoded.juliaIm !== undefined) state.juliaIm = BigFloat.fromString(decoded.juliaIm, state.precBits);
      if (decoded.param !== undefined) state.param = decoded.param;
      applyAutoIterations();
      refCache.valid = false;
    }

    // -------------------------------------------------------------------------
    // Canvas Sizing
    // -------------------------------------------------------------------------
    function resizeCanvases() {
      const dpr = Math.min(global.devicePixelRatio || 1, 2);
      const d = getStageDimensions();
      const pxW = Math.max(1, Math.round(d.w * dpr));
      const pxH = Math.max(1, Math.round(d.h * dpr));

      if (fractalCanvas.width !== pxW || fractalCanvas.height !== pxH) {
        fractalCanvas.width = pxW;
        fractalCanvas.height = pxH;
      }
      if (orbitCanvas.width !== pxW || orbitCanvas.height !== pxH) {
        orbitCanvas.width = pxW;
        orbitCanvas.height = pxH;
      }
      const nebW = Math.max(1, Math.round(d.w));
      const nebH = Math.max(1, Math.round(d.h));
      if (nebulaCanvas.width !== nebW || nebulaCanvas.height !== nebH) {
        nebulaCanvas.width = nebW;
        nebulaCanvas.height = nebH;
        invalidateNebula();
      }
      state.needsRender = true;
    }

    // -------------------------------------------------------------------------
    // Pointer Pan, Wheel Zoom, Touch Pinch, Double-Click Zoom
    // -------------------------------------------------------------------------
    const activePointers = new Map();
    let isDragging = false;
    let dragMoved = false;
    let dragStartX = 0;
    let dragStartY = 0;
    let lastPinchDist = 0;

    function zoomAtClientPoint(clientX, clientY, deltaLog10) {
      const oldZoom = state.zoomLog10;
      const newZoom = clamp(oldZoom + deltaLog10, -1.5, 350);
      if (Math.abs(newZoom - oldZoom) < 1e-7) return;

      const [nx, ny] = screenToNorm(clientX, clientY);
      state.zoomLog10 = newZoom;
      syncPrecision();

      const oldScaleBf = scaleBfFromZoom(oldZoom, state.precBits);
      const newScaleBf = scaleBfFromZoom(newZoom, state.precBits);
      const diffBf = BigFloat.sub(oldScaleBf, newScaleBf, state.precBits);

      state.centerRe = BigFloat.add(
        state.centerRe,
        BigFloat.mul(BigFloat.fromNumber(nx, state.precBits), diffBf, state.precBits),
        state.precBits
      );
      state.centerIm = BigFloat.add(
        state.centerIm,
        BigFloat.mul(BigFloat.fromNumber(ny, state.precBits), diffBf, state.precBits),
        state.precBits
      );

      applyAutoIterations();
      invalidateNebula();
      state.needsRender = true;
    }

    stage.addEventListener('pointerdown', function (ev) {
      if (ev.button !== 0 && ev.pointerType === 'mouse') return;
      stage.setPointerCapture(ev.pointerId);
      activePointers.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });

      if (activePointers.size === 1) {
        isDragging = true;
        dragMoved = false;
        dragStartX = ev.clientX;
        dragStartY = ev.clientY;
        stage.classList.add('dragging');
      } else if (activePointers.size === 2) {
        const pts = Array.from(activePointers.values());
        lastPinchDist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
      }
    });

    stage.addEventListener('pointermove', function (ev) {
      const [cRe, cIm] = screenToComplexFloat(ev.clientX, ev.clientY);
      state.hoverRe = cRe;
      state.hoverIm = cIm;
      state.hasHover = true;

      if (state.juliaPortalOpen && !state.isJulia && !isDragging) {
        state.portalRe = cRe;
        state.portalIm = cIm;
        renderJuliaPortal();
      }

      if (activePointers.has(ev.pointerId)) {
        const prev = activePointers.get(ev.pointerId);
        const dx = ev.clientX - prev.x;
        const dy = ev.clientY - prev.y;
        activePointers.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });

        if (activePointers.size === 2) {
          const pts = Array.from(activePointers.values());
          const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
          if (lastPinchDist > 10 && dist > 10) {
            const cx = (pts[0].x + pts[1].x) * 0.5;
            const cy = (pts[0].y + pts[1].y) * 0.5;
            zoomAtClientPoint(cx, cy, Math.log10(dist / lastPinchDist));
          }
          lastPinchDist = dist;
          dragMoved = true;
          return;
        }

        if (isDragging) {
          if (Math.hypot(ev.clientX - dragStartX, ev.clientY - dragStartY) > 3) {
            dragMoved = true;
          }
          const d = getStageDimensions();
          const minDim = Math.max(1, Math.min(d.w, d.h));
          const dnx = -dx / (0.5 * minDim);
          const dny = dy / (0.5 * minDim);
          const scaleBf = viewHalfHeightBf();

          state.centerRe = BigFloat.add(
            state.centerRe,
            BigFloat.mul(scaleBf, BigFloat.fromNumber(dnx, state.precBits), state.precBits),
            state.precBits
          );
          state.centerIm = BigFloat.add(
            state.centerIm,
            BigFloat.mul(scaleBf, BigFloat.fromNumber(dny, state.precBits), state.precBits),
            state.precBits
          );
          invalidateNebula();
          state.needsRender = true;
        }
      } else if ((state.orbitEnabled || OrbitSynth.isEnabled()) && !state.orbitPinned) {
        updateOrbitAndAudio(false);
      }
    });

    function endPointer(ev) {
      if (activePointers.has(ev.pointerId)) {
        activePointers.delete(ev.pointerId);
      }
      if (activePointers.size < 2) {
        lastPinchDist = 0;
      }
      if (activePointers.size === 0) {
        if (isDragging && !dragMoved && (state.orbitEnabled || OrbitSynth.isEnabled())) {
          const [cRe, cIm] = screenToComplexFloat(ev.clientX, ev.clientY);
          state.orbitPinned = !state.orbitPinned;
          state.pinnedRe = cRe;
          state.pinnedIm = cIm;
          updateOrbitAndAudio(false);
        }
        isDragging = false;
        stage.classList.remove('dragging');
      }
    }

    stage.addEventListener('pointerup', endPointer);
    stage.addEventListener('pointercancel', endPointer);

    stage.addEventListener(
      'wheel',
      function (ev) {
        ev.preventDefault();
        const delta = -ev.deltaY * 0.0014;
        zoomAtClientPoint(ev.clientX, ev.clientY, clamp(delta, -0.45, 0.45));
      },
      { passive: false }
    );

    stage.addEventListener('dblclick', function (ev) {
      zoomAtClientPoint(ev.clientX, ev.clientY, 0.5);
    });

    // Draggable Julia Portal
    (function setupPortalDrag() {
      let dragging = false;
      let startX = 0;
      let startY = 0;
      let origLeft = 14;
      let origTop = 108;

      dom.juliaPortalHeader.addEventListener('pointerdown', function (ev) {
        if (ev.target === dom.btnJuliaClose) return;
        dragging = true;
        dom.juliaPortalHeader.setPointerCapture(ev.pointerId);
        const rect = dom.juliaPortal.getBoundingClientRect();
        origLeft = rect.left;
        origTop = rect.top;
        startX = ev.clientX;
        startY = ev.clientY;
      });

      dom.juliaPortalHeader.addEventListener('pointermove', function (ev) {
        if (!dragging) return;
        const dx = ev.clientX - startX;
        const dy = ev.clientY - startY;
        const maxLeft = Math.max(8, global.innerWidth - dom.juliaPortal.offsetWidth - 8);
        const maxTop = Math.max(8, global.innerHeight - dom.juliaPortal.offsetHeight - 8);
        dom.juliaPortal.style.left = clamp(origLeft + dx, 8, maxLeft) + 'px';
        dom.juliaPortal.style.top = clamp(origTop + dy, 8, maxTop) + 'px';
      });

      dom.juliaPortalHeader.addEventListener('pointerup', function () {
        dragging = false;
      });
    })();

    // -------------------------------------------------------------------------
    // Sun Pad Drag Interaction
    // -------------------------------------------------------------------------
    (function setupSunPad() {
      let dragging = false;
      function updateFromEvent(ev) {
        const rect = sunPadCanvas.getBoundingClientRect();
        const cx = rect.width * 0.5;
        const cy = rect.height * 0.5;
        const r = Math.min(cx, cy) - 10;
        const dx = ev.clientX - rect.left - cx;
        const dy = cy - (ev.clientY - rect.top);
        const dist = Math.min(r, Math.hypot(dx, dy));
        state.lightAzimuth = Math.atan2(dy, dx);
        state.lightElevation = clamp(Math.acos(clamp(dist / r, 0, 1)), 0.08, Math.PI * 0.5);
        if (state.lightStrength < 0.05) {
          state.lightStrength = 0.65;
          dom.lightStrength.value = '0.65';
        }
        drawSunPad();
        state.needsRender = true;
      }

      sunPadCanvas.addEventListener('pointerdown', function (ev) {
        dragging = true;
        sunPadCanvas.setPointerCapture(ev.pointerId);
        updateFromEvent(ev);
      });
      sunPadCanvas.addEventListener('pointermove', function (ev) {
        if (dragging) updateFromEvent(ev);
      });
      sunPadCanvas.addEventListener('pointerup', function () {
        dragging = false;
      });
    })();

    // -------------------------------------------------------------------------
    // Inspector Tabs & Control Event Wiring
    // -------------------------------------------------------------------------
    document.querySelectorAll('.tab-btn').forEach(function (btn) {
      btn.addEventListener('click', function () {
        const tab = btn.dataset.tab;
        document.querySelectorAll('.tab-btn').forEach(function (b) {
          const active = b.dataset.tab === tab;
          b.classList.toggle('active', active);
          b.setAttribute('aria-selected', active ? 'true' : 'false');
        });
        document.querySelectorAll('.tab-panel').forEach(function (panel) {
          panel.classList.toggle('active', panel.id === 'tab-' + tab);
        });
      });
    });

    // Quick Dock buttons
    dom.btnAutopilot.addEventListener('click', function () {
      toggleAutopilot();
    });
    dom.btnSurprise.addEventListener('click', function () {
      const list = Features.LANDMARKS;
      const idx = Math.floor(Math.random() * list.length);
      jumpToLandmark(list[idx]);
    });
    dom.btnJuliaPortal.addEventListener('click', function () {
      toggleJuliaPortal();
    });
    dom.btnJuliaClose.addEventListener('click', function () {
      toggleJuliaPortal(false);
    });
    dom.btnJuliaDive.addEventListener('click', function () {
      state.isJulia = true;
      state.juliaRe = BigFloat.fromNumber(state.portalRe, state.precBits);
      state.juliaIm = BigFloat.fromNumber(state.portalIm, state.precBits);
      state.centerRe = BigFloat.fromString('0', state.precBits);
      state.centerIm = BigFloat.fromString('0', state.precBits);
      state.zoomLog10 = 0;
      refCache.valid = false;
      syncInputsFromState();
      invalidateNebula();
      state.needsRender = true;
      showToast('Dived into Julia Portal');
    });
    dom.btnOrbit.addEventListener('click', function () {
      toggleOrbit();
    });
    dom.btnAudio.addEventListener('click', function () {
      toggleAudio();
    });
    dom.btnNebula.addEventListener('click', function () {
      toggleNebula();
    });

    function captureSnapshot() {
      const perturb = ensurePerturbation();
      const renderState = buildRenderState(perturb);
      if (mainRenderer) mainRenderer.render(renderState);
      const ok = sequencer.exportSnapshot(
        mainRenderer,
        renderState,
        fractalCanvas.width,
        fractalCanvas.height,
        'fractal-observatory-' + Date.now() + '.png'
      );
      showToast(ok ? 'PNG Snapshot saved' : 'Snapshot export failed');
    }

    dom.btnScreenshot.addEventListener('click', captureSnapshot);

    dom.btnRecord.addEventListener('click', function () {
      if (sequencer.isRecording()) {
        sequencer.stopRecording();
        dom.btnRecord.classList.remove('recording');
        showToast('Video saved as WebM');
      } else {
        const started = sequencer.startRecording(fractalCanvas, function () {
          dom.btnRecord.classList.remove('recording');
        });
        if (started) {
          dom.btnRecord.classList.add('recording');
          showToast('Recording WebM video...');
        } else {
          showToast('MediaRecorder WebM not supported in this browser');
        }
      }
    });

    dom.btnReset.addEventListener('click', resetView);
    dom.btnHideHud.addEventListener('click', function () {
      toggleHud(true);
    });
    dom.btnShowHud.addEventListener('click', function () {
      toggleHud(false);
    });
    dom.btnDrawerToggle.addEventListener('click', function () {
      state.drawerOpen = !state.drawerOpen;
      syncActiveButtons();
    });

    // Formula tab controls
    dom.btnCompileCustom.addEventListener('click', function () {
      compileAndApplyCustom(dom.customExpr.value, true);
    });
    dom.customExpr.addEventListener('keydown', function (ev) {
      if (ev.key === 'Enter') {
        ev.preventDefault();
        compileAndApplyCustom(dom.customExpr.value, true);
      }
    });
    dom.paramP.addEventListener('input', function () {
      state.param = parseFloat(dom.paramP.value) || 0;
      dom.valParamP.textContent = state.param.toFixed(2);
      state.needsRender = true;
    });
    dom.maxIter.addEventListener('input', function () {
      state.maxIter = Math.max(64, parseInt(dom.maxIter.value, 10) || 256);
      dom.valMaxIter.textContent = String(state.maxIter);
      state.autoIter = false;
      dom.autoIter.checked = false;
      state.needsRender = true;
    });
    dom.autoIter.addEventListener('change', function () {
      state.autoIter = dom.autoIter.checked;
      if (state.autoIter) {
        applyAutoIterations();
        state.needsRender = true;
      }
    });
    dom.morphFormula.addEventListener('change', function () {
      state.morphFormulaId = dom.morphFormula.value;
      state.needsRender = true;
    });
    dom.morphAlpha.addEventListener('input', function () {
      state.morphAlpha = parseFloat(dom.morphAlpha.value) || 0;
      dom.valMorphAlpha.textContent = state.morphAlpha.toFixed(2);
      state.needsRender = true;
    });
    dom.morphAnimate.addEventListener('change', function () {
      state.morphAnimate = dom.morphAnimate.checked;
    });
    dom.juliaMode.addEventListener('change', function () {
      state.isJulia = dom.juliaMode.checked;
      refCache.valid = false;
      state.needsRender = true;
    });
    dom.btnApplyJulia.addEventListener('click', function () {
      state.juliaRe = BigFloat.fromString(dom.juliaReInput.value || '0', state.precBits);
      state.juliaIm = BigFloat.fromString(dom.juliaImInput.value || '0', state.precBits);
      state.isJulia = true;
      dom.juliaMode.checked = true;
      refCache.valid = false;
      state.needsRender = true;
      showToast('Synced Julia constant');
    });

    // Colors tab controls
    dom.colorMode.addEventListener('change', function () {
      state.colorMode = parseInt(dom.colorMode.value, 10) || 0;
      state.needsRender = true;
    });
    dom.stripeAmt.addEventListener('input', function () {
      state.stripeAmt = parseFloat(dom.stripeAmt.value) || 0;
      dom.valStripeAmt.textContent = state.stripeAmt.toFixed(2);
      state.needsRender = true;
    });
    dom.paletteScale.addEventListener('input', function () {
      state.paletteScale = parseFloat(dom.paletteScale.value) || 1;
      state.needsRender = true;
    });
    dom.cycleSpeed.addEventListener('input', function () {
      state.cycleSpeed = parseFloat(dom.cycleSpeed.value) || 0;
    });
    stopInputs.forEach(function (inputEl, idx) {
      if (!inputEl) return;
      inputEl.addEventListener('input', function () {
        state.customStops[idx] = inputEl.value;
        state.paletteId = 'custom';
        state.needsPaletteUpload = true;
        state.needsRender = true;
        syncActiveButtons();
      });
    });
    function updateCosineParams() {
      state.cosineParams.d[0] = parseFloat(dom.cosRD.value) || 0;
      state.cosineParams.d[1] = parseFloat(dom.cosGD.value) || 0;
      state.cosineParams.d[2] = parseFloat(dom.cosBD.value) || 0;
      const freq = parseFloat(dom.cosFreq.value) || 1;
      state.cosineParams.c = [freq, freq, freq];
      state.paletteId = 'cosine';
      state.needsPaletteUpload = true;
      state.needsRender = true;
      syncActiveButtons();
    }
    [dom.cosRD, dom.cosGD, dom.cosBD, dom.cosFreq].forEach(function (el) {
      el.addEventListener('input', updateCosineParams);
    });

    // Novel Lab tab controls
    dom.lightStrength.addEventListener('input', function () {
      state.lightStrength = parseFloat(dom.lightStrength.value) || 0;
      state.needsRender = true;
    });
    dom.lightRelief.addEventListener('input', function () {
      state.lightRelief = parseFloat(dom.lightRelief.value) || 1;
      state.needsRender = true;
    });
    dom.lightGloss.addEventListener('input', function () {
      state.lightGloss = parseFloat(dom.lightGloss.value) || 0.5;
      state.needsRender = true;
    });
    dom.lightAuto.addEventListener('change', function () {
      state.lightAuto = dom.lightAuto.checked;
      if (state.lightAuto && state.lightStrength < 0.05) {
        state.lightStrength = 0.7;
        dom.lightStrength.value = '0.7';
      }
    });

    dom.trapType.addEventListener('change', function () {
      state.trapType = parseInt(dom.trapType.value, 10) || 0;
      state.needsRender = true;
    });
    dom.trapScale.addEventListener('input', function () {
      state.trapScale = parseFloat(dom.trapScale.value) || 1;
      state.needsRender = true;
    });
    dom.trapRotate.addEventListener('input', function () {
      state.trapRotate = parseFloat(dom.trapRotate.value) || 0;
      state.needsRender = true;
    });
    dom.trapBlend.addEventListener('input', function () {
      state.trapBlend = parseFloat(dom.trapBlend.value) || 0.5;
      state.needsRender = true;
    });

    dom.warpMode.addEventListener('change', function () {
      state.warpMode = parseInt(dom.warpMode.value, 10) || 0;
      state.needsRender = true;
    });
    dom.warpParam.addEventListener('input', function () {
      state.warpParam = parseFloat(dom.warpParam.value) || 1;
      state.needsRender = true;
    });

    dom.nebulaOpacity.addEventListener('input', function () {
      state.nebulaOpacity = parseFloat(dom.nebulaOpacity.value) || 0;
      nebula.setOpacity(state.nebulaOpacity);
      if (state.nebulaEnabled) {
        nebulaCanvas.style.opacity = String(state.nebulaOpacity);
      }
    });
    dom.nebulaBlend.addEventListener('change', function () {
      state.nebulaBlend = dom.nebulaBlend.value;
      nebula.setBlendMode(state.nebulaBlend);
    });
    dom.btnNebulaReset.addEventListener('click', function () {
      invalidateNebula();
      dom.nebulaSamples.textContent = '0';
    });

    dom.audioScale.addEventListener('change', function () {
      OrbitSynth.setScale(dom.audioScale.value);
      updateOrbitAndAudio(false);
    });
    dom.audioVolume.addEventListener('input', function () {
      OrbitSynth.setVolume(parseFloat(dom.audioVolume.value));
    });
    dom.audioTempo.addEventListener('input', function () {
      OrbitSynth.setTempo(parseFloat(dom.audioTempo.value));
    });

    // Cinema tab controls
    dom.btnKfAdd.addEventListener('click', function () {
      sequencer.addKeyframe({
        centerRe: BigFloat.toString(state.centerRe, 60),
        centerIm: BigFloat.toString(state.centerIm, 60),
        zoomLog10: state.zoomLog10,
        param: state.param,
        morphAlpha: state.morphAlpha,
        lightAzimuth: state.lightAzimuth,
        paletteOffset: state.paletteOffset
      });
      renderKeyframeList();
      showToast('Added keyframe #' + sequencer.getKeyframes().length);
    });

    dom.btnKfPlay.addEventListener('click', function () {
      if (sequencer.isPlaying()) {
        sequencer.stop();
        dom.btnKfPlay.textContent = 'Play Tour';
      } else {
        if (sequencer.getKeyframes().length < 2) {
          showToast('Add at least 2 keyframes to play a tour');
          return;
        }
        state.autopilot = false;
        syncActiveButtons();
        sequencer.setDuration(parseFloat(dom.tourDuration.value) || 12);
        sequencer.play();
        dom.btnKfPlay.textContent = 'Pause Tour';
      }
    });

    dom.btnKfClear.addEventListener('click', function () {
      sequencer.clear();
      dom.btnKfPlay.textContent = 'Play Tour';
      renderKeyframeList();
    });

    dom.tourDuration.addEventListener('input', function () {
      sequencer.setDuration(parseFloat(dom.tourDuration.value) || 12);
    });

    dom.btnCopyUrl.addEventListener('click', function () {
      const hash = sequencer.encodeStateToHash(exportPlainState());
      history.replaceState(null, '', hash);
      const url = global.location.href;
      if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        navigator.clipboard.writeText(url).then(
          function () {
            showToast('Share URL copied to clipboard');
          },
          function () {
            showToast('URL hash updated in address bar');
          }
        );
      } else {
        showToast('URL hash updated in address bar');
      }
    });

    dom.btnExport4k.addEventListener('click', function () {
      if (!mainRenderer) return;
      const perturb = ensurePerturbation();
      const renderState = buildRenderState(perturb);
      showToast('Rendering native 3840×2160 PNG...');
      const ok = sequencer.exportSnapshot(
        mainRenderer,
        renderState,
        3840,
        2160,
        'fractal-4k-' + Date.now() + '.png'
      );
      if (ok) showToast('4K PNG exported');
    });

    // Keyboard shortcuts
    global.addEventListener('keydown', function (ev) {
      const tag = ev.target && ev.target.tagName ? ev.target.tagName.toLowerCase() : '';
      if (tag === 'input' || tag === 'textarea' || tag === 'select') return;
      if (ev.metaKey || ev.ctrlKey || ev.altKey) return;

      const key = ev.key.toLowerCase();
      if (ev.code === 'Space') {
        ev.preventDefault();
        toggleAutopilot();
      } else if (key === 'j') {
        toggleJuliaPortal();
      } else if (key === 'o') {
        toggleOrbit();
      } else if (key === 'm') {
        toggleAudio();
      } else if (key === 'n') {
        toggleNebula();
      } else if (key === 'h') {
        toggleHud();
      } else if (key === 'r') {
        resetView();
      } else if (key === 's') {
        captureSnapshot();
      }
    });

    // -------------------------------------------------------------------------
    // Self-Test Suite
    // -------------------------------------------------------------------------
    function runSelfTests() {
      const results = [];
      function check(name, fn) {
        try {
          const detail = fn();
          results.push({ name: name, ok: true, detail: detail || 'PASS' });
        } catch (err) {
          results.push({
            name: name,
            ok: false,
            detail: err && err.message ? err.message : String(err)
          });
        }
      }
      function assert(cond, msg) {
        if (!cond) throw new Error(msg || 'Assertion failed');
      }

      check('BigFloat arithmetic & 1e100 reference orbit', function () {
        const a = BigFloat.fromString('1.5', 128);
        const b = BigFloat.fromString('2.25', 128);
        const sum = BigFloat.add(a, b, 128);
        assert(Math.abs(BigFloat.toNumber(sum) - 3.75) < 1e-12, 'BigFloat add mismatch');
        const bits = BigFloat.requiredBits(200);
        assert(bits >= 700, 'requiredBits(200) too low: ' + bits);
        const orb = computeReferenceOrbit({
          formulaId: 'mandelbrot',
          maxIter: 120,
          precBits: 400,
          isJulia: false,
          centerRe: BigFloat.fromString('-0.1010963638456221610257854457386225654638', 400),
          centerIm: BigFloat.fromString('0.9562865108091415007710960577299774358098', 400),
          viewHalfHeight: scaleBfFromZoom(100, 400)
        });
        assert(orb && orb.length > 10 && orb.data instanceof Float32Array, 'Invalid orbit');
        return 'length=' + orb.length + ', prec=' + bits;
      });

      check('Palettes sampling & 1024-px texture', function () {
        const list = Palettes.getPaletteList();
        assert(list.length >= 10, 'Expected >=10 palettes');
        const rgb = Palettes.samplePalette('ultra', 0.35);
        assert(rgb.length === 3, 'Invalid samplePalette output');
        const tex = Palettes.buildPaletteTextureData('cosine', null, Palettes.getDefaultCosineParams(), 1024);
        assert(tex.length === 1024 * 4, 'Texture size mismatch');
        return list.length + ' palettes';
      });

      check('Formulas parser, custom GLSL & error handling', function () {
        const okRes = Formulas.compileFormula('sin(z) + c^2 - 0.1*p');
        assert(okRes.ok && okRes.glsl.includes('csin'), 'Custom GLSL compile failed');
        const val = okRes.evalJS(0, 0, 1, 0, 0, 0);
        assert(Math.abs(val[0] - 1) < 1e-9, 'evalJS failed');
        const badRes = Formulas.compileFormula('sin((z)');
        assert(!badRes.ok && badRes.error, 'Bad syntax did not fail cleanly');
        return 'GLSL + JS evaluator verified';
      });

      check('WebGL2 shaders compile across presets, morph & perturbation', function () {
        assert(mainRenderer !== null, webglError ? webglError.message : 'No WebGL2 renderer');
        const presets = Formulas.getPresetList();
        for (let i = 0; i < presets.length; i++) {
          const p = presets[i];
          const res = mainRenderer.testShaderCompile({
            formulaId: p.id,
            customExpr: 'z^3 + c',
            usePerturbation: p.perturbation
          });
          assert(res.ok, p.id + ': ' + res.error);
        }
        const morphRes = mainRenderer.testShaderCompile({
          formulaId: 'mandelbrot',
          morphFormulaId: 'burning_ship',
          morphAlpha: 0.5
        });
        assert(morphRes.ok, 'Morph compile failed: ' + morphRes.error);
        return presets.length + ' presets + morph compiled';
      });

      check('Features: OrbitOverlay, Autopilot & CinemaSequencer', function () {
        const orbRes = orbitOverlay.traceAndDraw({
          formulaId: 'mandelbrot',
          zr: 0,
          zi: 0,
          cr: -0.1,
          ci: 0.1,
          maxSteps: 64,
          drawOverlay: false
        });
        assert(!orbRes.escaped && orbRes.period === 1, 'Expected period-1 fixed point');
        const stepOut = autopilot.step(0.016, {
          formulaId: 'mandelbrot',
          centerRe: -0.75,
          centerIm: 0.1,
          zoomLog10: 2,
          viewHalfHeight: 0.015,
          maxIter: 200
        }, mainRenderer);
        assert(Number.isFinite(stepOut.zoomDeltaLog10), 'Autopilot step invalid');

        const seq = new Features.CinemaSequencer();
        const hash = seq.encodeStateToHash({
          centerRe: '-0.74529',
          centerIm: '0.11307',
          zoomLog10: 3,
          formulaId: 'mandelbrot',
          paletteId: 'electric'
        });
        const decoded = seq.decodeStateFromHash(hash);
        assert(decoded && decoded.centerRe === '-0.74529' && decoded.zoomLog10 === 3, 'Hash round-trip failed');
        return 'period=1, hash round-trip OK';
      });

      check('Audio OrbitSynth scales & sequence update', function () {
        const scales = OrbitSynth.getScaleList();
        assert(scales.length >= 5, 'Expected >=5 scales');
        OrbitSynth.updateOrbit([[0, 0], [0.2, 0.3], [0.1, -0.2]], 2, false, -0.4);
        return scales.length + ' scales';
      });

      const passed = results.filter(function (r) { return r.ok; }).length;
      const failed = results.length - passed;
      const summary = { passed: passed, failed: failed, total: results.length, results: results };
      global.__FRACTAL_TEST_RESULTS__ = summary;

      if (dom.selfTestOutput) {
        const lines = results.map(function (r) {
          return (r.ok ? '[PASS] ' : '[FAIL] ') + r.name + ' (' + r.detail + ')';
        });
        lines.push('Summary: ' + passed + '/' + results.length + ' passed');
        dom.selfTestOutput.textContent = lines.join('\n');
      }
      return summary;
    }

    FractalApp.runSelfTests = runSelfTests;
    dom.btnSelfTest.addEventListener('click', function () {
      const res = runSelfTests();
      showToast('Self-Test: ' + res.passed + '/' + res.total + ' passed');
    });

    // -------------------------------------------------------------------------
    // Main Animation Loop
    // -------------------------------------------------------------------------
    let lastTime = performance.now();
    let fpsAccum = 0;
    let fpsFrames = 0;
    let currentFps = 60;
    let lastHudUpdate = 0;

    function tick(now) {
      const dt = Math.min(0.1, Math.max(0.001, (now - lastTime) / 1000));
      lastTime = now;

      fpsAccum += dt;
      fpsFrames++;
      if (fpsAccum >= 0.4) {
        currentFps = fpsFrames / fpsAccum;
        fpsAccum = 0;
        fpsFrames = 0;
      }

      state.time += dt;

      if (state.cycleSpeed > 0.001) {
        state.paletteOffset = (state.paletteOffset + state.cycleSpeed * dt * 0.45) % 1;
        state.needsRender = true;
      }

      if (state.lightAuto && state.lightStrength > 0.001) {
        state.lightAzimuth = (state.lightAzimuth + dt * 0.75) % (Math.PI * 2);
        drawSunPad();
        state.needsRender = true;
      }

      if (state.morphAnimate) {
        state.morphAlpha = 0.5 - 0.5 * Math.cos(state.time * 0.85);
        dom.morphAlpha.value = state.morphAlpha.toFixed(2);
        dom.valMorphAlpha.textContent = state.morphAlpha.toFixed(2);
        state.needsRender = true;
      }

      if (sequencer.isPlaying()) {
        const kfState = sequencer.step(dt);
        if (kfState) {
          state.zoomLog10 = kfState.zoomLog10;
          syncPrecision();
          state.centerRe = BigFloat.fromString(kfState.centerRe, state.precBits);
          state.centerIm = BigFloat.fromString(kfState.centerIm, state.precBits);
          state.param = kfState.param;
          state.morphAlpha = kfState.morphAlpha;
          state.lightAzimuth = kfState.lightAzimuth;
          state.paletteOffset = kfState.paletteOffset;
          applyAutoIterations();
          state.needsRender = true;
        }
        if (!sequencer.isPlaying()) {
          dom.btnKfPlay.textContent = 'Play Tour';
        }
      } else if (state.autopilot) {
        const apOut = autopilot.step(
          dt,
          {
            formulaId: state.formulaId,
            customExpr: state.customExpr,
            morphFormulaId: state.morphFormulaId,
            morphAlpha: state.morphAlpha,
            param: state.param,
            time: state.time,
            centerRe: BigFloat.toNumber(state.centerRe),
            centerIm: BigFloat.toNumber(state.centerIm),
            zoomLog10: state.zoomLog10,
            viewHalfHeight: BigFloat.toNumber(viewHalfHeightBf()),
            maxIter: Math.min(state.maxIter, 600),
            isJulia: state.isJulia,
            juliaRe: BigFloat.toNumber(state.juliaRe),
            juliaIm: BigFloat.toNumber(state.juliaIm),
            autopilotSpeed: 0.35
          },
          mainRenderer
        );
        const scaleBf = viewHalfHeightBf();
        state.centerRe = BigFloat.add(
          state.centerRe,
          BigFloat.mul(scaleBf, BigFloat.fromNumber(apOut.deltaReFraction, state.precBits), state.precBits),
          state.precBits
        );
        state.centerIm = BigFloat.add(
          state.centerIm,
          BigFloat.mul(scaleBf, BigFloat.fromNumber(apOut.deltaImFraction, state.precBits), state.precBits),
          state.precBits
        );
        state.zoomLog10 = clamp(state.zoomLog10 + apOut.zoomDeltaLog10, -1, 350);
        syncPrecision();
        applyAutoIterations();
        invalidateNebula();
        state.needsRender = true;
      }

      if (state.nebulaEnabled) {
        nebula.stepBatch(3200, true);
      }

      if (state.needsPaletteUpload) {
        uploadPalette();
      }

      let usedPerturbation = false;
      if (state.needsRender && mainRenderer) {
        const perturb = ensurePerturbation();
        usedPerturbation = perturb.usePerturbation;
        const renderState = buildRenderState(perturb);
        mainRenderer.render(renderState);
        state.needsRender = false;
        if (state.orbitEnabled) {
          updateOrbitAndAudio(false);
        }
        if (state.juliaPortalOpen) {
          renderJuliaPortal();
        }
        updateHud(usedPerturbation, currentFps);
        lastHudUpdate = now;
      } else if (now - lastHudUpdate > 250) {
        const preset = Formulas.getPreset(state.formulaId);
        const canPerturb = Boolean(preset && preset.perturbation && state.morphAlpha <= 0.0001);
        updateHud(canPerturb && state.zoomLog10 >= 5.5, currentFps);
        lastHudUpdate = now;
      }

      if (OrbitSynth.isEnabled() || now - (drawAudioScope._lastDraw || 0) > 250) {
        drawAudioScope();
        drawAudioScope._lastDraw = now;
      }

      global.requestAnimationFrame(tick);
    }

    // -------------------------------------------------------------------------
    // Initialize UI, URL Hash, Resize, and Launch
    // -------------------------------------------------------------------------
    populatePresets();
    populatePalettes();
    populateAudioScales();
    populateLandmarks();
    renderKeyframeList();

    if (global.location && global.location.hash) {
      const decoded = sequencer.decodeStateFromHash(global.location.hash);
      if (decoded) applyDecodedHash(decoded);
    }

    syncInputsFromState();
    resizeCanvases();
    uploadPalette();
    drawAudioScope();

    global.addEventListener('resize', resizeCanvases);
    if (typeof ResizeObserver === 'function') {
      const ro = new ResizeObserver(resizeCanvases);
      ro.observe(stage);
    }

    if (global.location && global.location.search && global.location.search.indexOf('test=1') !== -1) {
      runSelfTests();
    }

    global.requestAnimationFrame(tick);
  });
})(window);
