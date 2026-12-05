/**
 * Studio UI controller: binds DOM controls, drawer tabs, Wonders Atlas,
 * Multi-Stop Gradient Editor, Chroma Alchemy, Split-View divider, and hotkeys.
 */

import { BUILTIN_PALETTES, generateHarmonyPalette, extractPaletteFromImage } from '../features/palettes.js';
import { CUSTOM_PRESETS } from '../math/expr-compiler.js';
import { FORMULA_META } from '../math/perturbation.js';
import { WONDERS_ATLAS } from '../features/cinema.js';
import { formatZoom, toDecimal, toNumber } from '../math/bigfixed.js';

export function initControls(app) {
  const $ = (id) => document.getElementById(id);

  const els = {
    badgeFormula: $('badge-formula'),
    badgePrecision: $('badge-precision'),
    badgeOrbitStatus: $('badge-orbit-status'),
    readoutZoom: $('readout-zoom'),
    readoutIter: $('readout-iter'),
    readoutCenter: $('readout-center'),
    teleDimension: $('tele-dimension'),
    teleInterior: $('tele-interior'),
    teleOrbitInfo: $('tele-orbit-info'),
    histCanvas: $('histogram-canvas'),
    juliaCard: $('hud-julia'),
    juliaSeedReadout: $('julia-seed-readout'),
    juliaModeStatus: $('julia-mode-status'),
    drawer: $('studio-drawer'),
    splitDivider: $('split-divider'),
    toast: $('toast'),

    btnAutodive: $('btn-autodive'),
    btnAutodivePanel: $('btn-autodive-panel'),
    btnSound: $('btn-sound'),
    btnJulia: $('btn-julia'),
    btnJuliaLock: $('btn-julia-lock'),
    btnJuliaTeleport: $('btn-julia-teleport'),
    btnExitJulia: $('btn-exit-julia'),
    btnOrbitWeb: $('btn-orbit-web'),
    btnRelief: $('btn-relief'),
    btnSplit: $('btn-split'),
    btnNebula: $('btn-nebula'),
    btnSnapshot: $('btn-snapshot'),
    btnRecord: $('btn-record'),
    btnReset: $('btn-reset'),
    btnToggleDrawer: $('btn-toggle-drawer'),
    btnHideHud: $('btn-hide-hud'),

    selectFormula: $('select-formula'),
    rangeMaxIter: $('range-max-iter'),
    valMaxIter: $('val-max-iter'),
    chkAutoIter: $('chk-auto-iter'),
    rangeParamP: $('range-param-p'),
    valParamP: $('val-param-p'),
    chkCustomMode: $('chk-custom-mode'),
    selectCustomPreset: $('select-custom-preset'),
    inputCustomExpr: $('input-custom-expr'),
    btnApplyExpr: $('btn-apply-expr'),
    chkConvergent: $('chk-convergent'),
    exprStatus: $('expr-status'),
    selectMorphTarget: $('select-morph-target'),
    rangeMorphT: $('range-morph-t'),
    valMorphT: $('val-morph-t'),

    selectPalette: $('select-palette'),
    selectPaletteB: $('select-palette-b'),
    rangePalPhase: $('range-pal-phase'),
    valPalPhase: $('val-pal-phase'),
    rangePalFreq: $('range-pal-freq'),
    valPalFreq: $('val-pal-freq'),
    chkPalCycle: $('chk-pal-cycle'),
    chkHistEq: $('chk-hist-eq'),
    chkAudioColor: $('chk-audio-color'),
    gradientPreview: $('gradient-preview'),
    gradientStops: $('gradient-stops'),
    btnAddStop: $('btn-add-stop'),
    selectHarmonyMode: $('select-harmony-mode'),
    btnGenHarmony: $('btn-gen-harmony'),
    inputPaletteImage: $('input-palette-image'),

    chkRelief: $('chk-relief'),
    rangeLightX: $('range-light-x'),
    valLightX: $('val-light-x'),
    rangeLightY: $('range-light-y'),
    valLightY: $('val-light-y'),
    rangeBump: $('range-bump'),
    valBump: $('val-bump'),
    rangeGloss: $('range-gloss'),
    valGloss: $('val-gloss'),
    selectTrap: $('select-trap'),
    rangeTrapMix: $('range-trap-mix'),
    valTrapMix: $('val-trap-mix'),
    rangeTrapScale: $('range-trap-scale'),
    valTrapScale: $('val-trap-scale'),
    selectOptics: $('select-optics'),
    rangeOpticsParam: $('range-optics-param'),
    valOpticsParam: $('val-optics-param'),
    selectNebulaMode: $('select-nebula-mode'),
    rangeNebulaGain: $('range-nebula-gain'),
    valNebulaGain: $('val-nebula-gain'),
    nebulaSamples: $('nebula-samples'),

    rangeDiveSpeed: $('range-dive-speed'),
    valDiveSpeed: $('val-dive-speed'),
    selectScale: $('select-scale'),
    rangeVolume: $('range-volume'),
    wondersList: $('wonders-list'),

    inputCoordCx: $('input-coord-cx'),
    inputCoordCy: $('input-coord-cy'),
    inputCoordZoom: $('input-coord-zoom'),
    btnJumpCoords: $('btn-jump-coords'),
    btnSaveBookmark: $('btn-save-bookmark'),
    btnCopyShare: $('btn-copy-share'),
    bookmarksList: $('bookmarks-list'),
    btnAddKeyframe: $('btn-add-keyframe'),
    btnPlayFlythrough: $('btn-play-flythrough'),
    btnClearKeyframes: $('btn-clear-keyframes'),
    keyframesList: $('keyframes-list'),
  };

  let toastTimer = null;
  function showToast(msg, duration = 2400) {
    els.toast.textContent = msg;
    els.toast.classList.remove('hidden');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => els.toast.classList.add('hidden'), duration);
  }

  // Populate palette dropdowns
  for (const pal of BUILTIN_PALETTES) {
    const optA = new Option(pal.name, pal.id);
    const optB = new Option(pal.name, pal.id);
    els.selectPalette.add(optA);
    els.selectPaletteB.add(optB);
  }
  els.selectPalette.value = app.state.paletteId;
  els.selectPaletteB.value = app.state.paletteIdB;

  // Populate custom presets
  for (let i = 0; i < CUSTOM_PRESETS.length; i++) {
    const p = CUSTOM_PRESETS[i];
    els.selectCustomPreset.add(new Option(`${p.name} — ${p.expr}`, String(i)));
  }

  // Populate Wonders Atlas
  function renderWonders() {
    els.wondersList.innerHTML = '';
    for (const w of WONDERS_ATLAS) {
      const card = document.createElement('div');
      card.className = 'wonder-card';
      card.innerHTML = `
        <div class="wonder-title"><span>${w.name}</span><span class="badge badge-cyan">${formatZoom(w.log2Zoom)}</span></div>
        <div class="wonder-sub">${w.subtitle}</div>
      `;
      card.addEventListener('click', () => {
        app.loadWonder(w);
        showToast(`Teleported to ${w.name}`);
      });
      els.wondersList.appendChild(card);
    }
  }
  renderWonders();

  // Render Multi-Stop Gradient Editor
  function renderGradientEditor() {
    const stops = app.state.paletteStops;
    const sorted = [...stops].sort((a, b) => a.pos - b.pos);
    const cssStops = sorted.map((s) => `${s.color} ${(s.pos * 100).toFixed(1)}%`).join(', ');
    els.gradientPreview.style.background = `linear-gradient(90deg, ${cssStops})`;

    els.gradientStops.innerHTML = '';
    stops.forEach((stop, idx) => {
      const row = document.createElement('div');
      row.className = 'stop-item';

      const colorIn = document.createElement('input');
      colorIn.type = 'color';
      colorIn.value = stop.color;
      colorIn.addEventListener('input', () => {
        stop.color = colorIn.value;
        app.applyPaletteStops();
        const s2 = [...stops].sort((a, b) => a.pos - b.pos);
        els.gradientPreview.style.background = `linear-gradient(90deg, ${s2.map((s) => `${s.color} ${(s.pos * 100).toFixed(1)}%`).join(', ')})`;
      });

      const posIn = document.createElement('input');
      posIn.type = 'range';
      posIn.min = '0';
      posIn.max = '1';
      posIn.step = '0.01';
      posIn.value = String(stop.pos);
      posIn.addEventListener('input', () => {
        stop.pos = Number(posIn.value);
        app.applyPaletteStops();
        const s2 = [...stops].sort((a, b) => a.pos - b.pos);
        els.gradientPreview.style.background = `linear-gradient(90deg, ${s2.map((s) => `${s.color} ${(s.pos * 100).toFixed(1)}%`).join(', ')})`;
      });

      const delBtn = document.createElement('button');
      delBtn.className = 'mini-btn';
      delBtn.textContent = '×';
      delBtn.disabled = stops.length <= 2;
      delBtn.addEventListener('click', () => {
        if (stops.length <= 2) return;
        stops.splice(idx, 1);
        app.applyPaletteStops();
        renderGradientEditor();
      });

      row.append(colorIn, posIn, delBtn);
      els.gradientStops.appendChild(row);
    });
  }

  function renderBookmarks() {
    const list = app.bookmarks;
    els.bookmarksList.innerHTML = '';
    if (!list.length) {
      els.bookmarksList.innerHTML = '<div class="hint">No saved bookmarks yet.</div>';
      return;
    }
    list.forEach((bm, idx) => {
      const item = document.createElement('div');
      item.className = 'bookmark-item';
      item.innerHTML = `
        <div class="wonder-title">
          <span>${bm.name}</span>
          <button class="mini-btn" data-del="${idx}">×</button>
        </div>
        <div class="wonder-sub">${bm.formula} · ${formatZoom(bm.log2Zoom)}</div>
      `;
      item.addEventListener('click', (e) => {
        if (e.target && e.target.dataset && e.target.dataset.del !== undefined) {
          app.deleteBookmark(Number(e.target.dataset.del));
          renderBookmarks();
          return;
        }
        app.loadStateSnapshot(bm);
        showToast(`Loaded "${bm.name}"`);
      });
      els.bookmarksList.appendChild(item);
    });
  }

  function renderKeyframes() {
    const kfs = app.timeline.keyframes;
    if (!kfs.length) {
      els.keyframesList.textContent = '0 keyframes added. Navigate & click + Keyframe.';
      return;
    }
    els.keyframesList.innerHTML = kfs
      .map((k, idx) => `#${idx + 1}: ${formatZoom(k.log2Zoom)}`)
      .join(' → ');
  }

  // Tabs
  document.querySelectorAll('.tab-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const tab = btn.dataset.tab;
      document.querySelectorAll('.tab-btn').forEach((b) => b.classList.toggle('active', b === btn));
      document.querySelectorAll('.tab-pane').forEach((p) => p.classList.toggle('active', p.dataset.pane === tab));
    });
  });

  // Top-right Quick Bar
  els.btnToggleDrawer.addEventListener('click', () => {
    els.drawer.classList.toggle('collapsed');
  });
  els.btnHideHud.addEventListener('click', () => {
    document.body.classList.toggle('hud-hidden');
  });
  els.btnReset.addEventListener('click', () => app.resetView());
  els.btnAutodive.addEventListener('click', () => app.toggleAutoDive());
  els.btnAutodivePanel.addEventListener('click', () => app.toggleAutoDive());
  els.btnSound.addEventListener('click', () => app.toggleSoundscape());
  els.btnJulia.addEventListener('click', () => app.toggleJuliaPortal());
  els.btnJuliaLock.addEventListener('click', () => app.toggleJuliaLock());
  els.btnJuliaTeleport.addEventListener('click', () => app.enterJuliaFromPortal());
  els.btnExitJulia.addEventListener('click', () => app.exitJuliaMode());
  els.btnOrbitWeb.addEventListener('click', () => app.toggleOrbitWeb());
  els.btnRelief.addEventListener('click', () => app.toggleRelief());
  els.btnSplit.addEventListener('click', () => app.toggleSplitView());
  els.btnNebula.addEventListener('click', () => {
    const next = app.state.nebulaMode === 0 ? 1 : 0;
    app.setNebulaMode(next);
  });
  els.btnSnapshot.addEventListener('click', () => app.export4K());
  els.btnRecord.addEventListener('click', () => app.toggleRecording());

  // Formula & Morph controls
  els.selectFormula.addEventListener('change', () => {
    app.setFormula(els.selectFormula.value);
  });
  els.rangeMaxIter.addEventListener('input', () => {
    app.state.autoIter = false;
    els.chkAutoIter.checked = false;
    app.state.maxIter = Number(els.rangeMaxIter.value);
    els.valMaxIter.textContent = String(app.state.maxIter);
    app.onCameraOrFormulaChanged(true);
  });
  els.chkAutoIter.addEventListener('change', () => {
    app.state.autoIter = els.chkAutoIter.checked;
    app.onCameraOrFormulaChanged(true);
  });
  els.rangeParamP.addEventListener('input', () => {
    const val = Number(els.rangeParamP.value);
    app.state.paramP = val;
    app.state.phoenixP = val;
    els.valParamP.textContent = val.toFixed(2);
    app.onCameraOrFormulaChanged(true);
  });

  els.selectCustomPreset.addEventListener('change', () => {
    const idx = els.selectCustomPreset.value;
    if (idx === '') return;
    const preset = CUSTOM_PRESETS[Number(idx)];
    if (!preset) return;
    els.inputCustomExpr.value = preset.expr;
    els.chkConvergent.checked = !!preset.isConvergent;
    els.chkCustomMode.checked = true;
    app.applyCustomExpression(preset.expr, !!preset.isConvergent, preset);
  });

  els.btnApplyExpr.addEventListener('click', () => {
    els.chkCustomMode.checked = true;
    app.applyCustomExpression(els.inputCustomExpr.value, els.chkConvergent.checked);
  });
  els.chkCustomMode.addEventListener('change', () => {
    app.state.customMode = els.chkCustomMode.checked;
    if (app.state.customMode) {
      app.applyCustomExpression(els.inputCustomExpr.value, els.chkConvergent.checked);
    } else {
      app.onCameraOrFormulaChanged(true);
    }
  });
  els.chkConvergent.addEventListener('change', () => {
    if (app.state.customMode) {
      app.applyCustomExpression(els.inputCustomExpr.value, els.chkConvergent.checked);
    }
  });

  els.selectMorphTarget.addEventListener('change', () => {
    app.state.morphTarget = els.selectMorphTarget.value;
    app.requestRender();
  });
  els.rangeMorphT.addEventListener('input', () => {
    app.state.morphT = Number(els.rangeMorphT.value);
    els.valMorphT.textContent = `${Math.round(app.state.morphT * 100)}%`;
    app.requestRender();
  });

  // Color controls
  els.selectPalette.addEventListener('change', () => {
    app.setPaletteById(els.selectPalette.value);
    renderGradientEditor();
  });
  els.selectPaletteB.addEventListener('change', () => {
    app.setPaletteBById(els.selectPaletteB.value);
  });
  els.rangePalPhase.addEventListener('input', () => {
    app.state.palettePhase = Number(els.rangePalPhase.value);
    els.valPalPhase.textContent = app.state.palettePhase.toFixed(2);
    app.requestRender();
  });
  els.rangePalFreq.addEventListener('input', () => {
    app.state.paletteFreq = Number(els.rangePalFreq.value);
    els.valPalFreq.textContent = app.state.paletteFreq.toFixed(2);
    app.requestRender();
  });
  els.chkPalCycle.addEventListener('change', () => {
    app.state.paletteCycle = els.chkPalCycle.checked;
  });
  els.chkHistEq.addEventListener('change', () => {
    app.state.histEq = els.chkHistEq.checked;
    app.requestRender();
  });
  els.chkAudioColor.addEventListener('change', () => {
    app.state.audioColor = els.chkAudioColor.checked;
  });
  els.btnAddStop.addEventListener('click', () => {
    app.state.paletteStops.push({ pos: 0.5, color: '#38bdf8' });
    app.applyPaletteStops();
    renderGradientEditor();
  });
  els.btnGenHarmony.addEventListener('click', () => {
    const hue = Math.floor(Math.random() * 360);
    const stops = generateHarmonyPalette(hue, els.selectHarmonyMode.value);
    app.state.paletteStops = stops;
    app.applyPaletteStops();
    renderGradientEditor();
    showToast(`Generated ${els.selectHarmonyMode.value} palette`);
  });
  els.inputPaletteImage.addEventListener('change', (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const { stops } = extractPaletteFromImage(img, 5);
      app.state.paletteStops = stops;
      app.applyPaletteStops();
      renderGradientEditor();
      URL.revokeObjectURL(url);
      showToast('Extracted palette via K-Means++');
    };
    img.src = url;
  });

  // FX & Optics
  els.chkRelief.addEventListener('change', () => {
    app.state.reliefOn = els.chkRelief.checked;
    syncToggleButtons();
    app.requestRender();
  });
  els.rangeLightX.addEventListener('input', () => {
    app.state.lightX = Number(els.rangeLightX.value);
    els.valLightX.textContent = app.state.lightX.toFixed(2);
    app.requestRender();
  });
  els.rangeLightY.addEventListener('input', () => {
    app.state.lightY = Number(els.rangeLightY.value);
    els.valLightY.textContent = app.state.lightY.toFixed(2);
    app.requestRender();
  });
  els.rangeBump.addEventListener('input', () => {
    app.state.bumpStrength = Number(els.rangeBump.value);
    els.valBump.textContent = app.state.bumpStrength.toFixed(1);
    app.requestRender();
  });
  els.rangeGloss.addEventListener('input', () => {
    app.state.gloss = Number(els.rangeGloss.value);
    els.valGloss.textContent = app.state.gloss.toFixed(2);
    app.requestRender();
  });

  els.selectTrap.addEventListener('change', () => {
    app.state.trapType = Number(els.selectTrap.value);
    app.requestRender();
  });
  els.rangeTrapMix.addEventListener('input', () => {
    app.state.trapMix = Number(els.rangeTrapMix.value);
    els.valTrapMix.textContent = app.state.trapMix.toFixed(2);
    app.requestRender();
  });
  els.rangeTrapScale.addEventListener('input', () => {
    app.state.trapScale = Number(els.rangeTrapScale.value);
    els.valTrapScale.textContent = app.state.trapScale.toFixed(2);
    app.requestRender();
  });

  els.selectOptics.addEventListener('change', () => {
    app.state.opticsMode = Number(els.selectOptics.value);
    app.requestRender();
  });
  els.rangeOpticsParam.addEventListener('input', () => {
    app.state.opticsParam = Number(els.rangeOpticsParam.value);
    els.valOpticsParam.textContent = app.state.opticsParam.toFixed(2);
    app.requestRender();
  });

  els.selectNebulaMode.addEventListener('change', () => {
    app.setNebulaMode(Number(els.selectNebulaMode.value));
  });
  els.rangeNebulaGain.addEventListener('input', () => {
    app.state.nebulaGain = Number(els.rangeNebulaGain.value);
    els.valNebulaGain.textContent = app.state.nebulaGain.toFixed(1);
    app.requestRender();
  });

  // Explore
  els.rangeDiveSpeed.addEventListener('input', () => {
    app.state.diveSpeed = Number(els.rangeDiveSpeed.value);
    els.valDiveSpeed.textContent = app.state.diveSpeed.toFixed(2);
  });
  els.selectScale.addEventListener('change', () => {
    app.soundscape.setScale(els.selectScale.value);
  });
  els.rangeVolume.addEventListener('input', () => {
    app.soundscape.setVolume(Number(els.rangeVolume.value));
  });

  // Studio
  els.btnJumpCoords.addEventListener('click', () => {
    app.jumpToDecimal(els.inputCoordCx.value, els.inputCoordCy.value, Number(els.inputCoordZoom.value));
  });
  els.btnSaveBookmark.addEventListener('click', () => {
    app.saveCurrentBookmark();
    renderBookmarks();
    showToast('Bookmark saved');
  });
  els.btnCopyShare.addEventListener('click', async () => {
    const hash = app.getShareHash();
    const url = `${location.origin}${location.pathname}${hash}`;
    try {
      await navigator.clipboard.writeText(url);
      showToast('Shareable deep-zoom URL copied!');
    } catch {
      location.hash = hash;
      showToast('URL hash updated in address bar');
    }
  });
  els.btnAddKeyframe.addEventListener('click', () => {
    app.addKeyframe();
    renderKeyframes();
    showToast(`Keyframe #${app.timeline.keyframes.length} captured`);
  });
  els.btnPlayFlythrough.addEventListener('click', () => {
    app.toggleFlythrough();
  });
  els.btnClearKeyframes.addEventListener('click', () => {
    app.timeline.clear();
    renderKeyframes();
  });

  // Split-View Divider Dragging
  let draggingSplit = false;
  els.splitDivider.addEventListener('pointerdown', (e) => {
    draggingSplit = true;
    els.splitDivider.setPointerCapture(e.pointerId);
    e.stopPropagation();
  });
  window.addEventListener('pointermove', (e) => {
    if (!draggingSplit) return;
    const x = Math.max(0.05, Math.min(0.95, e.clientX / Math.max(1, window.innerWidth)));
    app.state.splitX = x;
    els.splitDivider.style.left = `${x * 100}%`;
    app.requestRender();
  });
  window.addEventListener('pointerup', () => {
    draggingSplit = false;
  });

  // Keyboard shortcuts
  window.addEventListener('keydown', (e) => {
    if (e.target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(e.target.tagName)) return;
    if (e.code === 'Space') {
      e.preventDefault();
      app.toggleAutoDive();
    } else if (e.key === 'j' || e.key === 'J') {
      app.toggleJuliaPortal();
    } else if (e.key === 'o' || e.key === 'O') {
      app.toggleOrbitWeb();
    } else if (e.key === '3') {
      app.toggleRelief();
    } else if (e.key === 's' || e.key === 'S') {
      app.toggleSplitView();
    } else if (e.key === 'h' || e.key === 'H') {
      document.body.classList.toggle('hud-hidden');
    } else if (e.key === 'r' || e.key === 'R') {
      app.resetView();
    }
  });

  function syncToggleButtons() {
    const s = app.state;
    els.btnAutodive.classList.toggle('active', s.autoDive);
    els.btnSound.classList.toggle('active', app.soundscape.running);
    els.btnJulia.classList.toggle('active', s.juliaPortalVisible);
    els.juliaCard.classList.toggle('hidden', !s.juliaPortalVisible);
    els.btnJuliaLock.textContent = s.juliaSeedLocked ? 'Unlock' : 'Lock';
    els.btnJuliaLock.classList.toggle('accent', s.juliaSeedLocked);
    els.btnOrbitWeb.classList.toggle('active', s.orbitWebOn);
    els.btnRelief.classList.toggle('active', s.reliefOn);
    els.chkRelief.checked = s.reliefOn;
    els.btnSplit.classList.toggle('active', s.splitOn);
    els.splitDivider.classList.toggle('hidden', !s.splitOn);
    els.btnNebula.classList.toggle('active', s.nebulaMode > 0);
    els.selectNebulaMode.value = String(s.nebulaMode);
    els.btnRecord.classList.toggle('recording', app.recorder.isRecording);
    els.btnRecord.textContent = app.recorder.isRecording ? 'Stop Rec' : 'Rec';
  }

  function syncReadouts() {
    const s = app.state;
    const formulaLabel = s.customMode
      ? 'Custom'
      : (FORMULA_META[s.formula]?.name || s.formula);
    els.badgeFormula.textContent = s.juliaMode ? `${formulaLabel} (Julia)` : formulaLabel;
    els.badgePrecision.textContent =
      s.customMode || s.morphT > 0 ? 'Float32' : `${s.bits}-bit`;
    els.readoutZoom.textContent = formatZoom(s.log2Zoom);
    els.readoutIter.textContent = String(s.maxIter);

    const digits = Math.min(40, Math.max(6, Math.ceil(s.log2Zoom * Math.LOG10E) + 4));
    const cxDec = toDecimal(s.cxBig, s.bits, digits);
    const cyDec = toDecimal(s.cyBig, s.bits, digits);
    els.readoutCenter.textContent = `${cxDec} ${cyDec.startsWith('-') ? '-' : '+'} ${cyDec.replace('-', '')}i`;

    // Sync inspector only when user isn't typing in it
    if (document.activeElement !== els.inputCoordCx) els.inputCoordCx.value = toDecimal(s.cxBig, s.bits, Math.max(24, digits));
    if (document.activeElement !== els.inputCoordCy) els.inputCoordCy.value = toDecimal(s.cyBig, s.bits, Math.max(24, digits));
    if (document.activeElement !== els.inputCoordZoom) els.inputCoordZoom.value = s.log2Zoom.toFixed(2);

    els.selectFormula.value = s.formula;
    els.chkCustomMode.checked = s.customMode;
    els.rangeMaxIter.value = String(s.maxIter);
    els.valMaxIter.textContent = String(s.maxIter);
    els.chkAutoIter.checked = s.autoIter;
    els.rangeMorphT.value = String(s.morphT);
    els.valMorphT.textContent = `${Math.round(s.morphT * 100)}%`;
    els.selectTrap.value = String(s.trapType);
    els.rangeTrapMix.value = String(s.trapMix);
    els.valTrapMix.textContent = s.trapMix.toFixed(2);
    els.selectPalette.value = s.paletteId;
    els.juliaModeStatus.textContent = s.juliaMode
      ? `Julia Mode active (c = ${toNumber(s.jxBig, s.bits).toFixed(5)} + ${toNumber(s.jyBig, s.bits).toFixed(5)}i)`
      : 'Parameter Space (M-Set). Click "Enter" on Julia Portal to dive into a Julia set.';
  }

  renderGradientEditor();
  renderBookmarks();
  renderKeyframes();
  syncToggleButtons();
  syncReadouts();

  return {
    els,
    showToast,
    syncToggleButtons,
    syncReadouts,
    renderGradientEditor,
    renderBookmarks,
    renderKeyframes,
  };
}
