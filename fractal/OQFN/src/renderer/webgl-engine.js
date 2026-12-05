/**
 * WebGL2 Two-Pass Infinite-Zoom Fractal Engine.
 * - Pass 1: Computes floating-point or arbitrary-precision Perturbation fields into RGBA32F FBOs.
 * - Pass 2: Applies Palette LUT, Histogram Equalization CDF, Orbit Traps, 3D Sobel Relief Lighting,
 *           Nebulabrot overlay, and Split-View comparison.
 */

import { FULLSCREEN_VS, PERTURBATION_FS, buildDirectShader, COMPOSITE_FS } from './shaders.js';

export const FORMULA_INDEX = {
  mandelbrot: 0,
  burning_ship: 1,
  tricorn: 2,
  cubic: 3,
  quartic: 4,
  celtic: 5,
  perp_ship: 6,
  phoenix: 7,
};

export const BUILTIN_GLSL_EXPR = {
  mandelbrot: 'cmul(z, z) + c',
  burning_ship: 'cmul(abs(z), abs(z)) + c',
  tricorn: 'cmul(cconj(z), cconj(z)) + c',
  cubic: 'cmul(cmul(z, z), z) + c',
  quartic: 'cmul(cmul(z, z), cmul(z, z)) + c',
  celtic: 'vec2(abs(z.x * z.x - z.y * z.y), 2.0 * z.x * z.y) + c',
  perp_ship: 'cmul(vec2(z.x, -abs(z.y)), vec2(z.x, -abs(z.y))) + c',
  phoenix: 'cmul(z, z) + c',
};

function compileShader(gl, type, source) {
  const shader = gl.createShader(type);
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    const log = gl.getShaderInfoLog(shader) || 'Unknown shader compile error';
    gl.deleteShader(shader);
    throw new Error(log);
  }
  return shader;
}

function createProgram(gl, vsSrc, fsSrc) {
  const vs = compileShader(gl, gl.VERTEX_SHADER, vsSrc);
  const fs = compileShader(gl, gl.FRAGMENT_SHADER, fsSrc);
  const prog = gl.createProgram();
  gl.attachShader(prog, vs);
  gl.attachShader(prog, fs);
  gl.linkProgram(prog);
  gl.deleteShader(vs);
  gl.deleteShader(fs);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
    const log = gl.getProgramInfoLog(prog) || 'Unknown program link error';
    gl.deleteProgram(prog);
    throw new Error(log);
  }
  return prog;
}

export class WebGLFractalEngine {
  /**
   * @param {HTMLCanvasElement} canvas
   */
  constructor(canvas) {
    this.canvas = canvas;
    const gl = canvas.getContext('webgl2', {
      alpha: false,
      antialias: false,
      depth: false,
      stencil: false,
      preserveDrawingBuffer: true,
      powerPreference: 'high-performance',
    });
    if (!gl) {
      throw new Error('WebGL2 is required but unavailable in this browser.');
    }
    this.gl = gl;

    // Extensions for float FBO rendering & linear filtering on float textures
    this.hasFloatFBO = !!gl.getExtension('EXT_color_buffer_float');
    this.hasHalfFloatFBO = !!gl.getExtension('EXT_color_buffer_half_float');
    this.hasFloatLinear = !!gl.getExtension('OES_texture_float_linear');

    // Empty VAO required by WebGL2 core profile for gl_VertexID fullscreen triangle
    this.vao = gl.createVertexArray();
    gl.bindVertexArray(this.vao);

    // Core programs
    this.perturbProgram = createProgram(gl, FULLSCREEN_VS, PERTURBATION_FS);
    this.compositeProgram = createProgram(gl, FULLSCREEN_VS, COMPOSITE_FS);
    this.directPrograms = new Map();
    this.defaultDirectKey = 'cmul(z, z) + c|cmul(z, z) + c|0';
    this.directPrograms.set(
      this.defaultDirectKey,
      createProgram(gl, FULLSCREEN_VS, buildDirectShader({ exprA: 'cmul(z, z) + c', exprB: 'cmul(z, z) + c', isConvergent: false }))
    );

    // Uniform location caches
    this._uniformCache = new WeakMap();

    // Textures
    this.orbitTex = this._createDataTexture(1024, 1, gl.RGBA32F, gl.RGBA, gl.FLOAT, new Float32Array(1024 * 4));
    this.orbitHeight = 1;

    this.paletteTexA = this._createPaletteTexture();
    this.paletteTexB = this._createPaletteTexture();
    this.cdfTex = this._createCdfTexture();
    this.nebulaTex = this._createDataTexture(1, 1, gl.RGBA32F, gl.RGBA, gl.FLOAT, new Float32Array([0, 0, 0, 1]), true);

    // FBOs for Pass 1 (A, B for split-view, plus downsampled 64x64 field for telemetry/beauty-seeker)
    this.width = Math.max(1, canvas.width || 800);
    this.height = Math.max(1, canvas.height || 600);
    this.fboA = this._createFieldFBO(this.width, this.height);
    this.fboB = this._createFieldFBO(this.width, this.height);
    this.sampleFbo = this._createFieldFBO(64, 64);
    this.sampleBuffer = new Float32Array(64 * 64 * 4);
  }

  _getUniform(prog, name) {
    let map = this._uniformCache.get(prog);
    if (!map) {
      map = new Map();
      this._uniformCache.set(prog, map);
    }
    if (!map.has(name)) {
      map.set(name, this.gl.getUniformLocation(prog, name));
    }
    return map.get(name);
  }

  _createDataTexture(w, h, internalFormat, format, type, data, linear = false) {
    const gl = this.gl;
    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    const filter = linear && (type !== gl.FLOAT || this.hasFloatLinear) ? gl.LINEAR : gl.NEAREST;
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D, 0, internalFormat, w, h, 0, format, type, data);
    return tex;
  }

  _createPaletteTexture() {
    const gl = this.gl;
    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    const init = new Uint8Array(256 * 4);
    for (let i = 0; i < 256; i++) {
      init[i * 4 + 0] = i;
      init[i * 4 + 1] = i;
      init[i * 4 + 2] = i;
      init[i * 4 + 3] = 255;
    }
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, 256, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, init);
    return tex;
  }

  _createCdfTexture() {
    const gl = this.gl;
    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    const init = new Uint8Array(256);
    for (let i = 0; i < 256; i++) init[i] = i;
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, 256, 1, 0, gl.RED, gl.UNSIGNED_BYTE, init);
    return tex;
  }

  _createFieldFBO(w, h) {
    const gl = this.gl;
    const fbo = gl.createFramebuffer();
    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    const filter = this.hasFloatLinear || !this.hasFloatFBO ? gl.LINEAR : gl.NEAREST;
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

    if (this.hasFloatFBO) {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, w, h, 0, gl.RGBA, gl.FLOAT, null);
    } else if (this.hasHalfFloatFBO) {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, w, h, 0, gl.RGBA, gl.HALF_FLOAT, null);
    } else {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    }

    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return { fbo, tex, w, h };
  }

  resize(width, height) {
    const w = Math.max(1, Math.floor(width));
    const h = Math.max(1, Math.floor(height));
    if (w === this.width && h === this.height) return;
    this.width = w;
    this.height = h;
    this.canvas.width = w;
    this.canvas.height = h;
    this._resizeFBO(this.fboA, w, h);
    this._resizeFBO(this.fboB, w, h);
  }

  _resizeFBO(entry, w, h) {
    const gl = this.gl;
    entry.w = w;
    entry.h = h;
    gl.bindTexture(gl.TEXTURE_2D, entry.tex);
    if (this.hasFloatFBO) {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, w, h, 0, gl.RGBA, gl.FLOAT, null);
    } else if (this.hasHalfFloatFBO) {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, w, h, 0, gl.RGBA, gl.HALF_FLOAT, null);
    } else {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    }
  }

  uploadOrbit(orbitData, orbitLen) {
    const gl = this.gl;
    const width = 1024;
    const height = Math.max(1, Math.ceil(orbitLen / width));
    const needed = width * height * 4;
    const padded = orbitData.length === needed ? orbitData : new Float32Array(needed);
    if (padded !== orbitData) {
      padded.set(orbitData.subarray(0, Math.min(orbitData.length, needed)));
    }
    gl.bindTexture(gl.TEXTURE_2D, this.orbitTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, width, height, 0, gl.RGBA, gl.FLOAT, padded);
    this.orbitHeight = height;
    this.orbitLen = orbitLen;
  }

  uploadPalette(lutUint8, slot = 'A') {
    const gl = this.gl;
    const tex = slot === 'B' ? this.paletteTexB : this.paletteTexA;
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 256, 1, gl.RGBA, gl.UNSIGNED_BYTE, lutUint8);
  }

  uploadCdf(cdfUint8) {
    const gl = this.gl;
    gl.bindTexture(gl.TEXTURE_2D, this.cdfTex);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 256, 1, gl.RED, gl.UNSIGNED_BYTE, cdfUint8);
  }

  uploadNebula(densityRGB, w, h) {
    const gl = this.gl;
    const n = w * h;
    let maxR = 1, maxG = 1, maxB = 1;
    for (let i = 0; i < n; i++) {
      const r = densityRGB[i * 3 + 0];
      const g = densityRGB[i * 3 + 1];
      const b = densityRGB[i * 3 + 2];
      if (r > maxR) maxR = r;
      if (g > maxG) maxG = g;
      if (b > maxB) maxB = b;
    }
    // Log-compressed HDR normalization prevents cardioid saturation into solid white
    const denR = Math.log1p(maxR * 0.45);
    const denG = Math.log1p(maxG * 0.45);
    const denB = Math.log1p(maxB * 0.45);
    const rgba = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) {
      rgba[i * 4 + 0] = Math.log1p(densityRGB[i * 3 + 0]) / denR;
      rgba[i * 4 + 1] = Math.log1p(densityRGB[i * 3 + 1]) / denG;
      rgba[i * 4 + 2] = Math.log1p(densityRGB[i * 3 + 2]) / denB;
      rgba[i * 4 + 3] = 1.0;
    }
    gl.bindTexture(gl.TEXTURE_2D, this.nebulaTex);
    const filter = this.hasFloatLinear ? gl.LINEAR : gl.NEAREST;
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, w, h, 0, gl.RGBA, gl.FLOAT, rgba);
  }

  getOrCompileDirectProgram(exprA, exprB, isConvergent) {
    const key = `${exprA}|${exprB}|${isConvergent ? 1 : 0}`;
    if (this.directPrograms.has(key)) return { ok: true, program: this.directPrograms.get(key) };
    try {
      const fsSrc = buildDirectShader({ exprA, exprB, isConvergent });
      const prog = createProgram(this.gl, FULLSCREEN_VS, fsSrc);
      // Cap cache size
      if (this.directPrograms.size > 16) {
        const firstKey = this.directPrograms.keys().next().value;
        if (firstKey !== this.defaultDirectKey) {
          this.gl.deleteProgram(this.directPrograms.get(firstKey));
          this.directPrograms.delete(firstKey);
        }
      }
      this.directPrograms.set(key, prog);
      return { ok: true, program: prog };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  }

  /**
   * Render Pass 1 into `targetFbo` (field A or B, or sampleFbo).
   */
  _renderFieldPass(targetFbo, passOpts) {
    const gl = this.gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, targetFbo.fbo);
    gl.viewport(0, 0, targetFbo.w, targetFbo.h);
    gl.bindVertexArray(this.vao);

    const aspect = this.width / Math.max(1, this.height);
    const usePerturb = passOpts.usePerturb && this.orbitLen > 0;

    if (usePerturb) {
      const p = this.perturbProgram;
      gl.useProgram(p);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.orbitTex);
      gl.uniform1i(this._getUniform(p, 'uOrbitTex'), 0);
      gl.uniform1i(this._getUniform(p, 'uOrbitLen'), this.orbitLen);
      gl.uniform1i(this._getUniform(p, 'uFormula'), FORMULA_INDEX[passOpts.formula] ?? 0);
      gl.uniform1i(this._getUniform(p, 'uMaxIter'), passOpts.maxIter);
      gl.uniform1f(this._getUniform(p, 'uAspect'), aspect);
      gl.uniform1f(this._getUniform(p, 'uScaleMant'), passOpts.scaleMant);
      gl.uniform1i(this._getUniform(p, 'uScaleExp'), passOpts.scaleExp);
      gl.uniform2f(this._getUniform(p, 'uRefOffMant'), passOpts.refOffX.m, passOpts.refOffY.m);
      gl.uniform2i(this._getUniform(p, 'uRefOffExp'), passOpts.refOffX.e, passOpts.refOffY.e);
      gl.uniform1i(this._getUniform(p, 'uJuliaMode'), passOpts.juliaMode ? 1 : 0);
      gl.uniform2f(this._getUniform(p, 'uJuliaC'), passOpts.jxNum ?? 0, passOpts.jyNum ?? 0);
      gl.uniform1f(this._getUniform(p, 'uPhoenixP'), passOpts.phoenixP ?? -0.5);
      gl.uniform1i(this._getUniform(p, 'uOpticsMode'), passOpts.opticsMode ?? 0);
      gl.uniform1f(this._getUniform(p, 'uOpticsParam'), passOpts.opticsParam ?? 0.5);
      gl.uniform1i(this._getUniform(p, 'uTrapType'), passOpts.trapType ?? 0);
      gl.uniform1f(this._getUniform(p, 'uTrapScale'), passOpts.trapScale ?? 1.0);
      gl.uniform1f(this._getUniform(p, 'uTrapAngle'), passOpts.trapAngle ?? 0.0);
    } else {
      const compiled = this.getOrCompileDirectProgram(
        passOpts.exprA,
        passOpts.exprB,
        passOpts.isConvergent
      );
      const p = compiled.ok ? compiled.program : this.directPrograms.get(this.defaultDirectKey);
      gl.useProgram(p);
      gl.uniform1i(this._getUniform(p, 'uMaxIter'), passOpts.maxIter);
      gl.uniform1f(this._getUniform(p, 'uAspect'), aspect);
      const cxHi = Math.fround(passOpts.cxNum);
      const cxLo = passOpts.cxNum - cxHi;
      const cyHi = Math.fround(passOpts.cyNum);
      const cyLo = passOpts.cyNum - cyHi;
      const hhHi = Math.fround(passOpts.halfHeight);
      const hhLo = passOpts.halfHeight - hhHi;
      gl.uniform2f(this._getUniform(p, 'uCenterHi'), cxHi, cyHi);
      gl.uniform2f(this._getUniform(p, 'uCenterLo'), cxLo, cyLo);
      gl.uniform2f(this._getUniform(p, 'uHalfHeightDF'), hhHi, hhLo);
      gl.uniform1f(this._getUniform(p, 'uMorphT'), passOpts.morphT ?? 0.0);
      gl.uniform1f(this._getUniform(p, 'uParamP'), passOpts.paramP ?? 1.0);
      gl.uniform1i(this._getUniform(p, 'uJuliaMode'), passOpts.juliaMode ? 1 : 0);
      gl.uniform2f(this._getUniform(p, 'uJuliaC'), passOpts.jxNum ?? 0, passOpts.jyNum ?? 0);
      gl.uniform1f(this._getUniform(p, 'uPowerHint'), passOpts.powerHint ?? 2.0);
      gl.uniform1i(this._getUniform(p, 'uOpticsMode'), passOpts.opticsMode ?? 0);
      gl.uniform1f(this._getUniform(p, 'uOpticsParam'), passOpts.opticsParam ?? 0.5);
      gl.uniform1i(this._getUniform(p, 'uTrapType'), passOpts.trapType ?? 0);
      gl.uniform1f(this._getUniform(p, 'uTrapScale'), passOpts.trapScale ?? 1.0);
      gl.uniform1f(this._getUniform(p, 'uTrapAngle'), passOpts.trapAngle ?? 0.0);
    }

    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  /**
   * Render full two-pass frame to the screen (or default framebuffer).
   */
  render(passA, passB, compOpts) {
    const gl = this.gl;
    this._renderFieldPass(this.fboA, passA);
    if (compOpts.splitOn && passB) {
      this._renderFieldPass(this.fboB, passB);
    }

    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, this.width, this.height);
    gl.bindVertexArray(this.vao);

    const p = this.compositeProgram;
    gl.useProgram(p);

    const bindTex = (unit, uniform, tex) => {
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.uniform1i(this._getUniform(p, uniform), unit);
    };

    bindTex(0, 'uFieldA', this.fboA.tex);
    bindTex(1, 'uFieldB', compOpts.splitOn ? this.fboB.tex : this.fboA.tex);
    bindTex(2, 'uPaletteA', this.paletteTexA);
    bindTex(3, 'uPaletteB', this.paletteTexB);
    bindTex(4, 'uCdfTex', this.cdfTex);
    bindTex(5, 'uNebulaTex', this.nebulaTex);

    gl.uniform2f(this._getUniform(p, 'uResolution'), this.width, this.height);
    gl.uniform1f(this._getUniform(p, 'uMaxIter'), passA.maxIter);
    gl.uniform1f(this._getUniform(p, 'uPalettePhase'), compOpts.palettePhase ?? 0.0);
    gl.uniform1f(this._getUniform(p, 'uPaletteFreq'), compOpts.paletteFreq ?? 1.0);
    gl.uniform1f(this._getUniform(p, 'uTrapMix'), compOpts.trapMix ?? 0.5);
    gl.uniform1i(this._getUniform(p, 'uTrapType'), passA.trapType ?? 0);
    gl.uniform1i(this._getUniform(p, 'uHistEq'), compOpts.histEq ? 1 : 0);

    gl.uniform1i(this._getUniform(p, 'uReliefOn'), compOpts.reliefOn ? 1 : 0);
    gl.uniform2f(this._getUniform(p, 'uLightPos'), compOpts.lightX ?? 0.35, compOpts.lightY ?? 0.72);
    gl.uniform1f(this._getUniform(p, 'uLightHeight'), compOpts.lightZ ?? 0.45);
    gl.uniform1f(this._getUniform(p, 'uBumpStrength'), compOpts.bumpStrength ?? 3.5);
    gl.uniform1f(this._getUniform(p, 'uGloss'), compOpts.gloss ?? 0.55);

    gl.uniform1i(this._getUniform(p, 'uSplitOn'), compOpts.splitOn ? 1 : 0);
    gl.uniform1f(this._getUniform(p, 'uSplitX'), compOpts.splitX ?? 0.5);

    gl.uniform1i(this._getUniform(p, 'uNebulaMode'), compOpts.nebulaMode ?? 0);
    gl.uniform1f(this._getUniform(p, 'uNebulaGain'), compOpts.nebulaGain ?? 1.8);

    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  /**
   * Render a 64x64 field pass and read back Float32Array for Telemetry & Beauty-Seeker.
   */
  readDownsampledField(passA) {
    if (!this.hasFloatFBO) return null;
    const gl = this.gl;
    this._renderFieldPass(this.sampleFbo, passA);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.sampleFbo.fbo);
    gl.readPixels(0, 0, 64, 64, gl.RGBA, gl.FLOAT, this.sampleBuffer);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return this.sampleBuffer;
  }

  /**
   * Render a high-resolution snapshot (e.g. 3840x2160) to a temporary canvas/PNG data URL
   * and restore the interactive viewport dimensions cleanly.
   */
  async exportHighResPNG(width, height, passA, passB, compOpts) {
    const prevW = this.width;
    const prevH = this.height;
    this.resize(width, height);
    this.render(passA, passB, compOpts);
    const blob = await new Promise((resolve) => this.canvas.toBlob(resolve, 'image/png'));
    this.resize(prevW, prevH);
    this.render(passA, passB, compOpts);
    return blob;
  }
}
