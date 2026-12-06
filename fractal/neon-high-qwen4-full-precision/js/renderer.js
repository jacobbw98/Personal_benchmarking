// WebGL2 Rendering Engine: Auto-Tiered Precision (FP32 -> DF64 -> Floatexp Perturbation),
// 2-Pass Compute/Display Pipeline, Dual Julia Portal, Entropy Grid Downsampler, and 4K Export.

import {
  computeReferenceOrbit,
  fracBitsForZoom,
  rescaleBits,
  subToFloatExp,
  toFloat,
} from './bigint-math.js';
import {
  FULLSCREEN_VERT,
  buildDF64Shader,
  buildDisplayShader,
  buildPerturbShader,
  buildStandardShader,
} from './shaders.js';

export const FORMULA_LIST = [
  { id: 'mandelbrot', index: 0, name: 'Mandelbrot', expr: 'z^2 + c', perturb: true },
  { id: 'burning_ship', index: 1, name: 'Burning Ship', expr: '(|Re z| + i|Im z|)^2 + c', perturb: true },
  { id: 'tricorn', index: 2, name: 'Tricorn (Mandelbar)', expr: 'conj(z)^2 + c', perturb: true },
  { id: 'celtic', index: 3, name: 'Celtic', expr: '|Re(z^2)| + i Im(z^2) + c', perturb: true },
  { id: 'buffalo', index: 4, name: 'Buffalo', expr: '|Re(z^2)| + i|Im(z^2)| + c', perturb: true },
  { id: 'multibrot', index: 5, name: 'Multibrot (z^d)', expr: 'z^d + c', perturb: true },
  { id: 'phoenix', index: 6, name: 'Phoenix', expr: 'z^2 + c - 0.5*z_prev', perturb: false },
  { id: 'nova', index: 7, name: 'Nova (Newton)', expr: 'z - (z^3-1)/(3z^2) + c', perturb: false },
  { id: 'custom', index: 8, name: 'Custom Formula', expr: 'custom(z, c)', perturb: false },
];

export const FORMULA_MAP = Object.fromEntries(FORMULA_LIST.map((f) => [f.id, f]));

export const PALETTES = [
  { id: 'nebula', name: 'Solar Nebula', a: [0.5, 0.5, 0.5], b: [0.5, 0.5, 0.5], c: [1.0, 1.0, 1.0], d: [0.00, 0.10, 0.20] },
  { id: 'aurora', name: 'Arctic Aurora', a: [0.5, 0.5, 0.5], b: [0.5, 0.5, 0.5], c: [1.0, 1.0, 0.5], d: [0.80, 0.90, 0.30] },
  { id: 'magma', name: 'Volcanic Magma', a: [0.5, 0.35, 0.25], b: [0.5, 0.45, 0.35], c: [1.0, 1.0, 1.0], d: [0.00, 0.25, 0.55] },
  { id: 'electric', name: 'Electric Prism', a: [0.5, 0.5, 0.5], b: [0.5, 0.5, 0.5], c: [2.0, 1.0, 0.0], d: [0.50, 0.20, 0.25] },
  { id: 'biolum', name: 'Bioluminescence', a: [0.35, 0.52, 0.58], b: [0.45, 0.45, 0.42], c: [1.0, 1.0, 1.0], d: [0.55, 0.72, 0.15] },
  { id: 'gold', name: 'Imperial Gold', a: [0.55, 0.45, 0.30], b: [0.45, 0.40, 0.35], c: [1.0, 1.0, 1.0], d: [0.05, 0.12, 0.28] },
  { id: 'cyber', name: 'Cyber Neon', a: [0.52, 0.42, 0.58], b: [0.48, 0.48, 0.42], c: [1.0, 1.0, 1.0], d: [0.85, 0.10, 0.55] },
  { id: 'pastel', name: 'Silk Pastel', a: [0.72, 0.68, 0.74], b: [0.28, 0.30, 0.25], c: [1.0, 1.0, 1.0], d: [0.15, 0.42, 0.70] },
  { id: 'monochrome', name: 'Obsidian Silver', a: [0.48, 0.50, 0.54], b: [0.48, 0.48, 0.50], c: [1.0, 1.0, 1.0], d: [0.00, 0.02, 0.05] },
  { id: 'crimson', name: 'Crimson Tide', a: [0.45, 0.25, 0.35], b: [0.50, 0.35, 0.45], c: [1.0, 1.0, 1.0], d: [0.00, 0.33, 0.67] },
];

export const WARP_MODES = [
  { id: 0, name: 'Euclidean Plane' },
  { id: 1, name: 'Riemann Sphere 3D' },
  { id: 2, name: 'Droste Spiral' },
  { id: 3, name: 'N-Fold Kaleidoscope' },
];

export const TRAP_MODES = [
  { id: 0, name: 'Off' },
  { id: 1, name: 'Crosshair' },
  { id: 2, name: 'Unit Circle' },
  { id: 3, name: 'Golden Spiral' },
  { id: 4, name: '5-Point Star' },
  { id: 5, name: 'Pickover Stalks' },
  { id: 6, name: 'Custom Sketch' },
];

export const SHADING_MODES = [
  { id: 0, name: 'Smooth Escape' },
  { id: 1, name: 'Orbit Trap' },
  { id: 2, name: 'Stripe Average' },
  { id: 3, name: 'Conformal Phase' },
  { id: 4, name: 'Lyapunov Chaos' },
  { id: 5, name: 'Hybrid Trap + Escape' },
];

function compileShader(gl, type, src) {
  const sh = gl.createShader(type);
  gl.shaderSource(sh, src);
  gl.compileShader(sh);
  if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
    const info = gl.getShaderInfoLog(sh) || 'Unknown shader compile error';
    gl.deleteShader(sh);
    throw new Error(info);
  }
  return sh;
}

function createProgram(gl, vertSrc, fragSrc) {
  const vs = compileShader(gl, gl.VERTEX_SHADER, vertSrc);
  const fs = compileShader(gl, gl.FRAGMENT_SHADER, fragSrc);
  const prog = gl.createProgram();
  gl.attachShader(prog, vs);
  gl.attachShader(prog, fs);
  gl.linkProgram(prog);
  gl.deleteShader(vs);
  gl.deleteShader(fs);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
    const info = gl.getProgramInfoLog(prog) || 'Unknown program link error';
    gl.deleteProgram(prog);
    throw new Error(info);
  }
  const uniforms = {};
  const count = gl.getProgramParameter(prog, gl.ACTIVE_UNIFORMS);
  for (let i = 0; i < count; i++) {
    const info = gl.getActiveUniform(prog, i);
    if (!info) continue;
    const baseName = info.name.replace(/\[0\]$/, '');
    uniforms[baseName] = gl.getUniformLocation(prog, baseName);
  }
  return { prog, uniforms };
}

function createFullscreenQuad(gl) {
  const vao = gl.createVertexArray();
  gl.bindVertexArray(vao);
  const vbo = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
  gl.bufferData(
    gl.ARRAY_BUFFER,
    new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]),
    gl.STATIC_DRAW
  );
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  gl.bindVertexArray(null);
  return { vao, vbo };
}

function splitDF64(val) {
  const hi = Math.fround(val);
  const lo = Math.fround(val - hi);
  return [hi, lo];
}

export class FractalRenderer {
  constructor(canvas) {
    this.canvas = canvas;
    const gl = canvas.getContext('webgl2', {
      antialias: false,
      alpha: false,
      depth: false,
      stencil: false,
      preserveDrawingBuffer: true,
      powerPreference: 'high-performance',
    });
    if (!gl) {
      throw new Error('WebGL2 is required for the Infinite Zoom Fractal Observatory.');
    }
    this.gl = gl;
    this.extFloat = gl.getExtension('EXT_color_buffer_float');
    this.extHalfFloat = gl.getExtension('EXT_color_buffer_half_float');
    this.extLinear = gl.getExtension('OES_texture_float_linear');

    this.quad = createFullscreenQuad(gl);
    this.customGlsl = 'cmul(z, z) + c';

    this.progStandard = createProgram(gl, FULLSCREEN_VERT, buildStandardShader(this.customGlsl));
    this.progDF64 = createProgram(gl, FULLSCREEN_VERT, buildDF64Shader());
    this.progPerturb = createProgram(gl, FULLSCREEN_VERT, buildPerturbShader());
    this.progDisplay = createProgram(gl, FULLSCREEN_VERT, buildDisplayShader());

    this.fbo = null;
    this.fieldTex = null;
    this.fboW = 0;
    this.fboH = 0;
    this.useHalfFloat = false;

    this.entropyCols = 24;
    this.entropyRows = 16;
    this.entropyFbo = null;
    this.entropyTex = null;
    this._initEntropyFbo();

    this.refTex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, this.refTex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.bindTexture(gl.TEXTURE_2D, null);

    this.refCache = null;
    this.lastTier = 'fp32';
  }

  _initEntropyFbo() {
    const gl = this.gl;
    this.entropyTex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, this.entropyTex);
    const useHalf = !this.extFloat && !!this.extHalfFloat;
    const internalFmt = useHalf ? gl.RGBA16F : gl.RGBA32F;
    const type = useHalf ? gl.HALF_FLOAT : gl.FLOAT;
    gl.texImage2D(gl.TEXTURE_2D, 0, internalFmt, this.entropyCols, this.entropyRows, 0, gl.RGBA, type, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

    this.entropyFbo = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.entropyFbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.entropyTex, 0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.bindTexture(gl.TEXTURE_2D, null);
  }

  ensureFieldFBO(width, height) {
    const gl = this.gl;
    if (this.fbo && this.fboW === width && this.fboH === height) return;

    if (this.fbo) gl.deleteFramebuffer(this.fbo);
    if (this.fieldTex) gl.deleteTexture(this.fieldTex);

    this.fieldTex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, this.fieldTex);

    // Prefer RGBA32F, fallback to RGBA16F if EXT_color_buffer_float unavailable
    let internalFmt = gl.RGBA32F;
    let type = gl.FLOAT;
    this.useHalfFloat = false;
    if (!this.extFloat && this.extHalfFloat) {
      internalFmt = gl.RGBA16F;
      type = gl.HALF_FLOAT;
      this.useHalfFloat = true;
    }

    gl.texImage2D(gl.TEXTURE_2D, 0, internalFmt, width, height, 0, gl.RGBA, type, null);
    const filter = this.extLinear ? gl.LINEAR : gl.NEAREST;
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

    this.fbo = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.fieldTex, 0);

    const status = gl.checkFramebufferStatus(gl.FRAMEBUFFER);
    if (status !== gl.FRAMEBUFFER_COMPLETE && !this.useHalfFloat && this.extHalfFloat) {
      internalFmt = gl.RGBA16F;
      type = gl.HALF_FLOAT;
      this.useHalfFloat = true;
      gl.texImage2D(gl.TEXTURE_2D, 0, internalFmt, width, height, 0, gl.RGBA, type, null);
    }

    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.bindTexture(gl.TEXTURE_2D, null);
    this.fboW = width;
    this.fboH = height;
  }

  setCustomFormulaGLSL(glslExpr) {
    if (glslExpr === this.customGlsl) return true;
    const gl = this.gl;
    const nextProg = createProgram(gl, FULLSCREEN_VERT, buildStandardShader(glslExpr));
    gl.deleteProgram(this.progStandard.prog);
    this.progStandard = nextProg;
    this.customGlsl = glslExpr;
    return true;
  }

  selectTier(state) {
    const fInfo = FORMULA_MAP[state.formula] || FORMULA_LIST[0];
    const isIntPower = Math.abs(state.power - Math.round(state.power)) < 0.01 && state.power >= 2 && state.power <= 6;
    const canPerturb =
      !state.juliaMode &&
      state.morphLambda <= 0.001 &&
      fInfo.perturb &&
      (state.formula !== 'multibrot' || isIntPower);
    const canDF64 = state.formula !== 'custom';

    const ov = state.precisionOverride || 'auto';
    if (ov === 'fp32') return 'fp32';
    if (ov === 'df64') return canDF64 ? 'df64' : 'fp32';
    if (ov === 'perturb') return canPerturb ? 'perturb' : (canDF64 ? 'df64' : 'fp32');

    if (state.log2Zoom < 16) return 'fp32';
    if (state.log2Zoom < 43) return canDF64 ? 'df64' : 'fp32';
    return canPerturb ? 'perturb' : (canDF64 ? 'df64' : 'fp32');
  }

  _uploadRefOrbit(orbitData, len) {
    const gl = this.gl;
    const width = 2048;
    const rows = Math.max(1, Math.ceil(len / width));
    const padded = new Float32Array(width * rows * 4);
    padded.set(orbitData);
    gl.bindTexture(gl.TEXTURE_2D, this.refTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, width, rows, 0, gl.RGBA, gl.FLOAT, padded);
    gl.bindTexture(gl.TEXTURE_2D, null);
  }

  _ensureRefOrbit(state) {
    const log2Scale = Math.log2(1.5) - state.log2Zoom;
    const k = Math.floor(log2Scale);
    const scaleM = Math.pow(2, log2Scale - k);
    const scaleE = k;

    const neededBits = fracBitsForZoom(state.log2Zoom);
    const center = rescaleBits(state.center, neededBits);
    const powerKey = state.formula === 'multibrot' ? Math.round(state.power) : 2;

    let needRecompute = !this.refCache ||
      this.refCache.formula !== state.formula ||
      this.refCache.powerKey !== powerKey ||
      this.refCache.maxIter < state.maxIter ||
      this.refCache.bits < neededBits;

    let offset = { mx: 0, my: 0, exp: 0 };
    if (!needRecompute) {
      offset = subToFloatExp(center, this.refCache.refCoord);
      const relExp = offset.exp - scaleE;
      const distScreen = relExp < -60 ? 0 : Math.hypot(offset.mx, offset.my) * Math.pow(2, relExp);
      if (distScreen > 0.38) {
        needRecompute = true;
      }
    }

    let recomputed = false;
    if (needRecompute) {
      const res = computeReferenceOrbit(
        center,
        state.formula,
        powerKey,
        state.maxIter,
        state.bailout2 || 256,
        scaleE - 2
      );
      this._uploadRefOrbit(res.orbitData, res.length);
      this.refCache = {
        formula: state.formula,
        powerKey,
        maxIter: state.maxIter,
        bits: neededBits,
        refCoord: res.refCoord,
        length: res.length,
        escaped: res.escaped,
      };
      offset = subToFloatExp(center, res.refCoord);
      recomputed = true;
    }

    return { offset, scaleM, scaleE, recomputed, refLen: this.refCache.length, bits: neededBits };
  }

  _setSharedComputeUniforms(gl, u, state, width, height) {
    const fInfo = FORMULA_MAP[state.formula] || FORMULA_LIST[0];
    const mInfo = FORMULA_MAP[state.morphTarget] || FORMULA_LIST[0];
    if (u.uResolution) gl.uniform2f(u.uResolution, width, height);
    if (u.uMaxIter) gl.uniform1i(u.uMaxIter, state.maxIter);
    if (u.uBailout2) gl.uniform1f(u.uBailout2, state.bailout2 || 256.0);
    if (u.uFormula) gl.uniform1i(u.uFormula, fInfo.index);
    if (u.uMorphTarget) gl.uniform1i(u.uMorphTarget, mInfo.index);
    if (u.uMorphLambda) gl.uniform1f(u.uMorphLambda, state.morphLambda || 0.0);
    if (u.uPower) gl.uniform1f(u.uPower, state.power || 2.0);
    if (u.uJuliaMode) gl.uniform1i(u.uJuliaMode, state.juliaMode ? 1 : 0);

    if (u.uWarpMode) gl.uniform1i(u.uWarpMode, state.warpMode || 0);
    if (u.uSphereYaw) gl.uniform1f(u.uSphereYaw, state.sphereYaw || 0.0);
    if (u.uSpherePitch) gl.uniform1f(u.uSpherePitch, state.spherePitch || 0.0);
    if (u.uKaleidoN) gl.uniform1f(u.uKaleidoN, state.kaleidoN || 6.0);
    if (u.uDrosteTwist) gl.uniform1f(u.uDrosteTwist, state.drosteTwist || 0.0);

    if (u.uTrapMode) gl.uniform1i(u.uTrapMode, state.trapMode || 0);
    if (u.uStripeFreq) gl.uniform1f(u.uStripeFreq, state.stripeFreq || 6.0);
    if (u.uTrapCount) {
      const pts = state.customTrapPts || [];
      const count = Math.min(32, pts.length);
      gl.uniform1i(u.uTrapCount, count);
      if (count > 0 && u.uTrapPts) {
        const flat = new Float32Array(64);
        for (let i = 0; i < count; i++) {
          flat[i * 2] = pts[i][0];
          flat[i * 2 + 1] = pts[i][1];
        }
        gl.uniform2fv(u.uTrapPts, flat);
      }
    }
  }

  renderCompute(state, width = this.canvas.width, height = this.canvas.height) {
    const gl = this.gl;
    this.ensureFieldFBO(width, height);

    const tier = this.selectTier(state);
    this.lastTier = tier;

    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbo);
    gl.viewport(0, 0, width, height);
    gl.bindVertexArray(this.quad.vao);

    let refRecomputed = false;
    let refLen = 0;
    let effectiveBits = state.center.bits;

    if (tier === 'perturb') {
      const info = this._ensureRefOrbit(state);
      refRecomputed = info.recomputed;
      refLen = info.refLen;
      effectiveBits = info.bits;

      const { prog, uniforms: u } = this.progPerturb;
      gl.useProgram(prog);
      this._setSharedComputeUniforms(gl, u, state, width, height);

      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.refTex);
      gl.uniform1i(u.uRefOrbit, 0);
      gl.uniform1i(u.uRefLen, info.refLen);
      gl.uniform3f(u.uRefOffset, info.offset.mx, info.offset.my, info.offset.exp);
      gl.uniform1f(u.uScaleM, info.scaleM);
      gl.uniform1f(u.uScaleE, info.scaleE);
    } else if (tier === 'df64') {
      const { prog, uniforms: u } = this.progDF64;
      gl.useProgram(prog);
      this._setSharedComputeUniforms(gl, u, state, width, height);
      const cf = toFloat(state.center);
      const [hx, lx] = splitDF64(cf.re);
      const [hy, ly] = splitDF64(cf.im);
      const [jhx, jlx] = splitDF64(state.juliaC.re);
      const [jhy, jly] = splitDF64(state.juliaC.im);
      gl.uniform2f(u.uCenterHi, hx, hy);
      gl.uniform2f(u.uCenterLo, lx, ly);
      gl.uniform1f(u.uScale, 1.5 * Math.pow(2, -state.log2Zoom));
      gl.uniform1f(u.uZero, 0.0);
      if (u.uJuliaCHi) gl.uniform2f(u.uJuliaCHi, jhx, jhy);
      if (u.uJuliaCLo) gl.uniform2f(u.uJuliaCLo, jlx, jly);
      effectiveBits = 48;
    } else {
      const { prog, uniforms: u } = this.progStandard;
      gl.useProgram(prog);
      this._setSharedComputeUniforms(gl, u, state, width, height);
      const cf = toFloat(state.center);
      gl.uniform2f(u.uCenter, cf.re, cf.im);
      gl.uniform1f(u.uScale, 1.5 * Math.pow(2, -state.log2Zoom));
      if (u.uJuliaC) gl.uniform2f(u.uJuliaC, state.juliaC.re, state.juliaC.im);
      effectiveBits = 24;
    }

    gl.drawArrays(gl.TRIANGLES, 0, 6);
    gl.bindVertexArray(null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);

    return { tier, refRecomputed, refLen, effectiveBits };
  }

  renderDisplay(state, width = this.canvas.width, height = this.canvas.height) {
    const gl = this.gl;
    const { prog, uniforms: u } = this.progDisplay;

    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, width, height);
    gl.useProgram(prog);
    gl.bindVertexArray(this.quad.vao);

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.fieldTex);
    gl.uniform1i(u.uFieldTex, 0);
    gl.uniform2f(u.uResolution, width, height);

    const palA = state.customPalette || PALETTES[state.paletteIndex] || PALETTES[0];
    gl.uniform1i(u.uShadingA, state.shadingMode || 0);
    gl.uniform3fv(u.uPalA_a, palA.a);
    gl.uniform3fv(u.uPalA_b, palA.b);
    gl.uniform3fv(u.uPalA_c, palA.c);
    gl.uniform3fv(u.uPalA_d, palA.d);
    gl.uniform1f(u.uPalOffsetA, state.paletteOffset || 0.0);
    gl.uniform1f(u.uPalScaleA, state.paletteScale || 1.0);
    gl.uniform1f(u.uReliefA, state.relief || 0.0);
    gl.uniform1f(u.uSpecularA, state.specular || 0.4);
    gl.uniform1f(u.uLightAzA, state.lightAzimuth || 0.8);
    gl.uniform1f(u.uLightElA, state.lightElevation || 0.7);
    gl.uniform1i(u.uInteriorMode, state.interiorMode || 0);

    gl.uniform1i(u.uSplitEnabled, state.splitEnabled ? 1 : 0);
    gl.uniform1f(u.uSplitX, state.splitX ?? 0.5);
    const palB = PALETTES[state.splitPaletteIndex ?? 3] || PALETTES[3];
    gl.uniform1i(u.uShadingB, state.splitShadingMode ?? 1);
    gl.uniform3fv(u.uPalB_a, palB.a);
    gl.uniform3fv(u.uPalB_b, palB.b);
    gl.uniform3fv(u.uPalB_c, palB.c);
    gl.uniform3fv(u.uPalB_d, palB.d);
    gl.uniform1f(u.uPalOffsetB, state.paletteOffset || 0.0);
    gl.uniform1f(u.uPalScaleB, state.paletteScale || 1.0);
    gl.uniform1f(u.uReliefB, state.splitRelief ?? 0.9);
    gl.uniform1f(u.uSpecularB, state.specular || 0.4);
    gl.uniform1f(u.uLightAzB, state.lightAzimuth || 0.8);
    gl.uniform1f(u.uLightElB, state.lightElevation || 0.7);

    gl.drawArrays(gl.TRIANGLES, 0, 6);
    gl.bindVertexArray(null);
  }

  /**
   * Downsamples Pass 1 FBO to 24x16 float buffer for fast Entropy Hunter scoring.
   */
  readEntropyGrid() {
    const gl = this.gl;
    if (!this.fbo) return null;
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, this.fbo);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, this.entropyFbo);
    gl.blitFramebuffer(
      0, 0, this.fboW, this.fboH,
      0, 0, this.entropyCols, this.entropyRows,
      gl.COLOR_BUFFER_BIT,
      gl.NEAREST
    );
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, this.entropyFbo);
    const buf = new Float32Array(this.entropyCols * this.entropyRows * 4);
    gl.readPixels(0, 0, this.entropyCols, this.entropyRows, gl.RGBA, gl.FLOAT, buf);
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, null);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, null);
    return { cols: this.entropyCols, rows: this.entropyRows, data: buf };
  }

  /**
   * Render an offscreen high-res snapshot (e.g. 3840x2160) and return a PNG Blob.
   */
  async exportPNG(state, targetW = 3840, targetH = 2160) {
    const prevW = this.canvas.width;
    const prevH = this.canvas.height;
    this.canvas.width = targetW;
    this.canvas.height = targetH;
    this.renderCompute(state, targetW, targetH);
    this.renderDisplay(state, targetW, targetH);

    const blob = await new Promise((resolve) => this.canvas.toBlob(resolve, 'image/png'));

    this.canvas.width = prevW;
    this.canvas.height = prevH;
    this.renderCompute(state, prevW, prevH);
    this.renderDisplay(state, prevW, prevH);
    return blob;
  }
}

/**
 * Lightweight Secondary WebGL2 Renderer for the Floating Dual Julia Portal.
 */
export class JuliaPortalRenderer {
  constructor(canvas) {
    this.canvas = canvas;
    const gl = canvas.getContext('webgl2', { antialias: false, alpha: false, depth: false });
    if (!gl) {
      this.gl = null;
      return;
    }
    this.gl = gl;
    this.quad = createFullscreenQuad(gl);
    this.customGlsl = 'cmul(z, z) + c';
    this.progCompute = createProgram(gl, FULLSCREEN_VERT, buildStandardShader(this.customGlsl));
    this.progDisplay = createProgram(gl, FULLSCREEN_VERT, buildDisplayShader());
    this.extFloat = gl.getExtension('EXT_color_buffer_float');
    this.extHalfFloat = gl.getExtension('EXT_color_buffer_half_float');
    this.fbo = null;
    this.fieldTex = null;
    this.fboW = 0;
    this.fboH = 0;
  }

  setCustomFormulaGLSL(glslExpr) {
    if (!this.gl || glslExpr === this.customGlsl) return;
    const next = createProgram(this.gl, FULLSCREEN_VERT, buildStandardShader(glslExpr));
    this.gl.deleteProgram(this.progCompute.prog);
    this.progCompute = next;
    this.customGlsl = glslExpr;
  }

  _ensureFbo(w, h) {
    const gl = this.gl;
    if (this.fbo && this.fboW === w && this.fboH === h) return;
    if (this.fbo) gl.deleteFramebuffer(this.fbo);
    if (this.fieldTex) gl.deleteTexture(this.fieldTex);
    this.fieldTex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, this.fieldTex);
    const useHalf = !this.extFloat && !!this.extHalfFloat;
    gl.texImage2D(gl.TEXTURE_2D, 0, useHalf ? gl.RGBA16F : gl.RGBA32F, w, h, 0, gl.RGBA, useHalf ? gl.HALF_FLOAT : gl.FLOAT, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    this.fbo = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.fieldTex, 0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    this.fboW = w;
    this.fboH = h;
  }

  render(state, portalState) {
    const gl = this.gl;
    if (!gl) return;
    const w = this.canvas.width;
    const h = this.canvas.height;
    this._ensureFbo(w, h);

    // Pass 1: Julia compute
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbo);
    gl.viewport(0, 0, w, h);
    gl.useProgram(this.progCompute.prog);
    gl.bindVertexArray(this.quad.vao);
    const uc = this.progCompute.uniforms;
    const fInfo = FORMULA_MAP[state.formula] || FORMULA_LIST[0];
    const mInfo = FORMULA_MAP[state.morphTarget] || FORMULA_LIST[0];
    gl.uniform2f(uc.uResolution, w, h);
    gl.uniform2f(uc.uCenter, portalState.centerX, portalState.centerY);
    gl.uniform1f(uc.uScale, 1.65 * Math.pow(2, -portalState.log2Zoom));
    gl.uniform1i(uc.uMaxIter, Math.min(state.maxIter, 300));
    gl.uniform1f(uc.uBailout2, state.bailout2 || 256.0);
    gl.uniform1i(uc.uFormula, fInfo.index);
    gl.uniform1i(uc.uMorphTarget, mInfo.index);
    gl.uniform1f(uc.uMorphLambda, state.morphLambda || 0.0);
    gl.uniform1f(uc.uPower, state.power || 2.0);
    gl.uniform1i(uc.uJuliaMode, 1);
    gl.uniform2f(uc.uJuliaC, portalState.cRe, portalState.cIm);
    gl.uniform1i(uc.uWarpMode, 0);
    gl.uniform1i(uc.uTrapMode, state.trapMode || 0);
    gl.uniform1f(uc.uStripeFreq, state.stripeFreq || 6.0);
    gl.drawArrays(gl.TRIANGLES, 0, 6);

    // Pass 2: Display
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, w, h);
    gl.useProgram(this.progDisplay.prog);
    const ud = this.progDisplay.uniforms;
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.fieldTex);
    gl.uniform1i(ud.uFieldTex, 0);
    gl.uniform2f(ud.uResolution, w, h);
    const pal = state.customPalette || PALETTES[state.paletteIndex] || PALETTES[0];
    gl.uniform1i(ud.uShadingA, state.shadingMode || 0);
    gl.uniform3fv(ud.uPalA_a, pal.a);
    gl.uniform3fv(ud.uPalA_b, pal.b);
    gl.uniform3fv(ud.uPalA_c, pal.c);
    gl.uniform3fv(ud.uPalA_d, pal.d);
    gl.uniform1f(ud.uPalOffsetA, state.paletteOffset || 0.0);
    gl.uniform1f(ud.uPalScaleA, state.paletteScale || 1.0);
    gl.uniform1f(ud.uReliefA, (state.relief || 0.0) * 0.6);
    gl.uniform1f(ud.uSpecularA, state.specular || 0.4);
    gl.uniform1f(ud.uLightAzA, state.lightAzimuth || 0.8);
    gl.uniform1f(ud.uLightElA, state.lightElevation || 0.7);
    gl.uniform1i(ud.uInteriorMode, state.interiorMode || 0);
    gl.uniform1i(ud.uSplitEnabled, 0);
    gl.drawArrays(gl.TRIANGLES, 0, 6);
    gl.bindVertexArray(null);
  }
}
