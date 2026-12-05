/**
 * Feature 2: Live Dual-Space Julia Portal
 * Lightweight dedicated WebGL2 renderer displaying the live Julia set for the
 * cursor's complex coordinate `c` in real time, supporting built-in and custom formulas.
 */

import { FULLSCREEN_VS } from './shaders.js';
import { GLSL_COMPLEX_HELPERS } from '../math/expr-compiler.js';

function buildJuliaFS(exprGlsl, isConvergent) {
  return /* glsl */ `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 fragColor;

uniform sampler2D uPalette;
uniform vec2 uSeedC;
uniform float uParamP;
uniform int uMaxIter;
uniform float uPalettePhase;
uniform float uPaletteFreq;

${GLSL_COMPLEX_HELPERS}

vec2 evalStep(vec2 z, vec2 c) {
  return ${exprGlsl};
}

void main() {
  vec2 z = (vUv * 2.0 - 1.0) * 1.65;
  vec2 c = uSeedC;
  int hit = -1;
  float finalZ2 = 0.0;
  float lastStep2 = 1.0;

  for (int iter = 0; iter < 512; iter++) {
    if (iter >= uMaxIter) break;
    vec2 zn = evalStep(z, c);
    vec2 dz = zn - z;
    lastStep2 = dot(dz, dz);
    z = zn;
    float z2 = dot(z, z);
    ${
      isConvergent
        ? `if (lastStep2 < 1e-7) { hit = iter; finalZ2 = z2; break; }`
        : `if (z2 > 256.0 || isnan(z2) || isinf(z2)) { hit = iter; finalZ2 = min(z2, 1e9); break; }`
    }
  }

  if (hit < 0) {
    fragColor = vec4(0.015, 0.02, 0.035, 1.0);
    return;
  }
  ${
    isConvergent
      ? `float sm = float(hit) + clamp(1.0 - log(max(sqrt(lastStep2), 1e-9)) / log(1e-3), 0.0, 1.0);`
      : `float logZn = 0.5 * log(max(finalZ2, 1.0001));
         float nu = log(max(logZn / log(16.0), 1e-6)) / log(2.0);
         float sm = max(0.0, float(hit) + 1.0 - nu);`
  }
  float t = fract(log(1.0 + sm) * 0.18 * uPaletteFreq + uPalettePhase);
  vec3 col = texture(uPalette, vec2(t, 0.5)).rgb;
  fragColor = vec4(col, 1.0);
}
`;
}

export class JuliaPortalRenderer {
  constructor(canvas) {
    this.canvas = canvas;
    const gl = canvas.getContext('webgl2', { alpha: false, antialias: true });
    this.gl = gl;
    if (!gl) return;

    this.vao = gl.createVertexArray();
    gl.bindVertexArray(this.vao);

    this.paletteTex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, this.paletteTex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, 256, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(256 * 4));

    this.programs = new Map();
    this.defaultKey = 'cmul(z, z) + c|0';
    this._compileProgram('cmul(z, z) + c', false);
  }

  _compileProgram(exprGlsl, isConvergent) {
    const gl = this.gl;
    if (!gl) return null;
    const key = `${exprGlsl}|${isConvergent ? 1 : 0}`;
    if (this.programs.has(key)) return this.programs.get(key);

    try {
      const vs = gl.createShader(gl.VERTEX_SHADER);
      gl.shaderSource(vs, FULLSCREEN_VS);
      gl.compileShader(vs);
      const fs = gl.createShader(gl.FRAGMENT_SHADER);
      gl.shaderSource(fs, buildJuliaFS(exprGlsl, isConvergent));
      gl.compileShader(fs);
      if (!gl.getShaderParameter(fs, gl.COMPILE_STATUS)) {
        gl.deleteShader(vs);
        gl.deleteShader(fs);
        return this.programs.get(this.defaultKey) || null;
      }
      const prog = gl.createProgram();
      gl.attachShader(prog, vs);
      gl.attachShader(prog, fs);
      gl.linkProgram(prog);
      gl.deleteShader(vs);
      gl.deleteShader(fs);
      if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
        gl.deleteProgram(prog);
        return this.programs.get(this.defaultKey) || null;
      }
      this.programs.set(key, prog);
      return prog;
    } catch {
      return this.programs.get(this.defaultKey) || null;
    }
  }

  uploadPalette(lutUint8) {
    const gl = this.gl;
    if (!gl) return;
    gl.bindTexture(gl.TEXTURE_2D, this.paletteTex);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 256, 1, gl.RGBA, gl.UNSIGNED_BYTE, lutUint8);
  }

  render({ exprGlsl, isConvergent, seedX, seedY, paramP = 1.0, maxIter = 160, palettePhase = 0, paletteFreq = 1 }) {
    const gl = this.gl;
    if (!gl) return;
    const prog = this._compileProgram(exprGlsl, isConvergent);
    if (!prog) return;

    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.bindVertexArray(this.vao);
    gl.useProgram(prog);

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.paletteTex);
    gl.uniform1i(gl.getUniformLocation(prog, 'uPalette'), 0);
    gl.uniform2f(gl.getUniformLocation(prog, 'uSeedC'), seedX, seedY);
    gl.uniform1f(gl.getUniformLocation(prog, 'uParamP'), paramP);
    gl.uniform1i(gl.getUniformLocation(prog, 'uMaxIter'), Math.min(240, maxIter));
    gl.uniform1f(gl.getUniformLocation(prog, 'uPalettePhase'), palettePhase);
    gl.uniform1f(gl.getUniformLocation(prog, 'uPaletteFreq'), paletteFreq);

    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
}
